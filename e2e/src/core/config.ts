import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import yaml from 'js-yaml';
import { assertSafeTargetUrl, E2E_TEST_PREFIX } from './guards';

/**
 * 结合测试运行时配置与零明文凭据装载器：按环境变量 > 本地 .env > 本地忽略 YAML 优先级动态装配连接信息。
 *
 * @author Ateng
 * @since 2026-12-01
 */

export type WebVariantTarget = 'all' | 'admin-web' | 'admin-web-vben';
export type BrowserChannelTarget = 'chrome' | 'msedge' | 'chromium';
export type E2eServerMode = 'monolith' | 'cloud';

export interface E2eRuntimeConfig {
  webTarget: WebVariantTarget;
  serverMode: E2eServerMode;
  adminWebUrl: string;
  vbenWebUrl: string;
  mpWebUrl: string;
  portalWebUrl: string;
  wechatMpMockUrl: string;
  nativeAppSocialMockUrl: string;
  apiBaseUrl: string;
  cloudAuthUrl: string;
  cloudSystemUrl: string;
  browserChannel: BrowserChannelTarget;
  allowRemote: boolean;
  adminUsername: string;
  adminPassword: string;
  testPrefix: string;
  db: {
    url: string;
    username: string;
    password: string;
  };
  redis: {
    host: string;
    port: number;
    password: string;
    database: number;
    keyPrefix: string;
  };
}

export interface LoadE2eConfigOptions {
  env?: Record<string, string | undefined>;
  dotEnvContent?: string;
  localYamlContent?: string;
  skipSafetyCheck?: boolean;
}

const TEMPLATE_PLACEHOLDER_PATTERN = /^YOUR_[A-Z0-9_]+$/;
const PLACEHOLDER_EXPR_PATTERN = /\$\{([A-Za-z0-9_.-]+)(?::([^}]*))?\}/g;
const MAX_PLACEHOLDER_DEPTH = 5;

function getE2eRootDir(): string {
  const currentFile = fileURLToPath(import.meta.url);
  return path.resolve(path.dirname(currentFile), '../..');
}

function readOptionalFile(filePath: string): string {
  try {
    if (fs.existsSync(filePath)) {
      return fs.readFileSync(filePath, 'utf8');
    }
  } catch {
    // 忽略不可读可选文件，由下游缺省校验接管
  }
  return '';
}

/**
 * 解析 Spring 风格 `${ENV_KEY:default}` 占位表达式，并过滤 `YOUR_*` 示例占位符。
 *
 * @param rawValue 原始配置值
 * @param env      环境变量查找表
 * @return 解析后的纯文本配置（模板占位符返回空字符串）
 */
export function resolveSpringPlaceholder(
  rawValue: unknown,
  env: Record<string, string | undefined>,
): string {
  if (rawValue === null || rawValue === undefined) {
    return '';
  }
  let current = String(rawValue).trim();
  if (!current || TEMPLATE_PLACEHOLDER_PATTERN.test(current)) {
    return '';
  }

  for (let depth = 0; depth < MAX_PLACEHOLDER_DEPTH; depth += 1) {
    let changed = false;
    current = current.replace(
      PLACEHOLDER_EXPR_PATTERN,
      (_match, key: string, defaultVal: string | undefined) => {
        changed = true;
        const resolved = env[key];
        if (resolved !== undefined && resolved !== '') {
          return resolved;
        }
        return defaultVal ?? '';
      },
    );
    if (!changed) {
      break;
    }
  }

  current = current.trim();
  return TEMPLATE_PLACEHOLDER_PATTERN.test(current) ? '' : current;
}

/**
 * 解析 `.env` 格式键值对文本（忽略注释与空行）。
 *
 * @param content `.env` 文本内容
 * @return 键值映射对象
 */
export function parseDotEnvContent(content: string): Record<string, string> {
  const result: Record<string, string> = {};
  if (!content) {
    return result;
  }

  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const cleanLine = line.startsWith('export ') ? line.slice('export '.length).trim() : line;
    const eqIndex = cleanLine.indexOf('=');
    if (eqIndex <= 0) {
      continue;
    }
    const key = cleanLine.slice(0, eqIndex).trim();
    let val = cleanLine.slice(eqIndex + 1).trim();
    if (
      val.length >= 2 &&
      ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'")))
    ) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

function readNestedYamlValue(doc: Record<string, unknown>, pathSegments: string[]): unknown {
  let cursor: unknown = doc;
  for (const segment of pathSegments) {
    if (cursor === null || typeof cursor !== 'object' || Array.isArray(cursor)) {
      return undefined;
    }
    cursor = (cursor as Record<string, unknown>)[segment];
  }
  return cursor;
}

function normalizeWebTarget(rawTarget: string): WebVariantTarget {
  const normalized = rawTarget.trim().toLowerCase();
  if (normalized === 'admin-web' || normalized === 'web' || normalized === 'admin') {
    return 'admin-web';
  }
  if (normalized === 'admin-web-vben' || normalized === 'vben' || normalized === 'web-vben') {
    return 'admin-web-vben';
  }
  return 'all';
}

function normalizeBrowserChannel(rawChannel: string): BrowserChannelTarget {
  const normalized = rawChannel.trim().toLowerCase();
  if (normalized === 'msedge' || normalized === 'edge') {
    return 'msedge';
  }
  if (normalized === 'chromium') {
    return 'chromium';
  }
  return 'chrome';
}

function normalizeServerMode(rawMode: string): E2eServerMode {
  return rawMode.trim().toLowerCase() === 'cloud' ? 'cloud' : 'monolith';
}

function parseBooleanFlag(rawVal: string, fallback: boolean): boolean {
  if (!rawVal) {
    return fallback;
  }
  return rawVal.trim().toLowerCase() === 'true';
}

function parseIntOrDefault(rawVal: string, fallback: number): number {
  const parsed = Number.parseInt(rawVal, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

/**
 * 装载 E2E 运行时配置（遵循 `env > e2e/.env.local > bootstrap application-local.yml` 优先级，不在日志输出明文凭据）。
 *
 * @param options 可选测试注入参数（支持内存环境变量、`.env` 与 YAML 字符串注入）
 * @return 标准化运行时配置对象
 * @throws {Error} 目标地址违反本地安全护栏时抛出拦截异常
 */
export function loadE2eConfig(options: LoadE2eConfigOptions = {}): E2eRuntimeConfig {
  const e2eRoot = getE2eRootDir();

  // 1. 收集环境变量与本地可选 .env.local，保留显式 env 最高优先级
  const dotEnvRaw =
    options.dotEnvContent ?? readOptionalFile(path.join(e2eRoot, '.env.local'));
  const dotEnvMap = parseDotEnvContent(dotEnvRaw);
  const baseEnv = options.env ?? process.env;
  const mergedEnv: Record<string, string | undefined> = { ...dotEnvMap };
  for (const [key, val] of Object.entries(baseEnv)) {
    if (val !== undefined && val !== '') {
      mergedEnv[key] = val;
    }
  }

  // 2. 内存读取 gitignored 的后端本地配置作为兜底，避免在 E2E 重复手工抄录密钥
  const localYamlPath = path.resolve(
    e2eRoot,
    '../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application-local.yml',
  );
  const localYamlRaw = options.localYamlContent ?? readOptionalFile(localYamlPath);
  const yamlDoc = (localYamlRaw ? (yaml.load(localYamlRaw) as Record<string, unknown>) : {}) ?? {};

  const pick = (envKeys: string[], yamlPath: string[], fallback = ''): string => {
    for (const key of envKeys) {
      const candidate = resolveSpringPlaceholder(mergedEnv[key], mergedEnv);
      if (candidate !== '') {
        return candidate;
      }
    }
    if (yamlPath.length > 0) {
      const fromYaml = resolveSpringPlaceholder(readNestedYamlValue(yamlDoc, yamlPath), mergedEnv);
      if (fromYaml !== '') {
        return fromYaml;
      }
    }
    return fallback;
  };

  const allowRemote = parseBooleanFlag(pick(['E2E_ALLOW_REMOTE'], []), false);
  const serverMode = normalizeServerMode(pick(['E2E_SERVER_MODE', 'SOLID_SERVER_MODE'], [], 'monolith'));
  const adminWebUrl = pick(['E2E_ADMIN_WEB_URL'], [], 'http://localhost:28000');
  const vbenWebUrl = pick(['E2E_VBEN_WEB_URL'], [], 'http://localhost:28001');
  const mpWebUrl = pick(['E2E_MP_WEB_URL'], [], 'http://localhost:28002').replace(/\/+$/, '');
  const portalWebUrl = pick(['E2E_PORTAL_WEB_URL'], [], 'http://localhost:28004').replace(/\/+$/, '');
  const wechatMpMockUrl = pick(['E2E_WECHAT_MP_MOCK_URL'], [], '').replace(/\/+$/, '');
  const nativeAppSocialMockUrl = pick(['E2E_NATIVE_APP_SOCIAL_MOCK_URL'], [], '').replace(/\/+$/, '');
  const apiBaseUrl = pick(['E2E_API_BASE_URL'], [], 'http://127.0.0.1:28100');
  const cloudAuthUrl = pick(['E2E_CLOUD_AUTH_URL'], [], 'http://127.0.0.1:28101');
  const cloudSystemUrl = pick(['E2E_CLOUD_SYSTEM_URL'], [], 'http://127.0.0.1:28102');

  // 3. 启动前强制检查目标地址，阻断意外指向生产环境
  if (!options.skipSafetyCheck) {
    assertSafeTargetUrl(adminWebUrl, allowRemote);
    assertSafeTargetUrl(vbenWebUrl, allowRemote);
    assertSafeTargetUrl(mpWebUrl, allowRemote);
    assertSafeTargetUrl(portalWebUrl, allowRemote);
    if (wechatMpMockUrl) {
      assertSafeTargetUrl(wechatMpMockUrl, allowRemote);
    }
    if (nativeAppSocialMockUrl) {
      assertSafeTargetUrl(nativeAppSocialMockUrl, allowRemote);
    }
    assertSafeTargetUrl(apiBaseUrl, allowRemote);
    assertSafeTargetUrl(cloudAuthUrl, allowRemote);
    assertSafeTargetUrl(cloudSystemUrl, allowRemote);
  }

  const rawPrefix = pick(
    ['SOLID_REDIS_KEY_PREFIX'],
    ['ateng', 'boot', 'redis', 'key-prefix'],
    'solid:',
  );
  const keyPrefix = rawPrefix.endsWith(':') ? rawPrefix : `${rawPrefix}:`;

  return {
    webTarget: normalizeWebTarget(pick(['E2E_WEB_TARGET'], [], 'all')),
    serverMode,
    adminWebUrl,
    vbenWebUrl,
    mpWebUrl,
    portalWebUrl,
    wechatMpMockUrl,
    nativeAppSocialMockUrl,
    apiBaseUrl,
    cloudAuthUrl,
    cloudSystemUrl,
    browserChannel: normalizeBrowserChannel(
      pick(['E2E_BROWSER_CHANNEL'], [], process.platform === 'win32' ? 'chrome' : 'chromium'),
    ),
    allowRemote,
    adminUsername: pick(
      ['E2E_ADMIN_USERNAME', 'SOLID_INIT_SUPER_ADMIN_USERNAME'],
      ['ateng', 'solid', 'init', 'super-admin-username'],
      'superadmin',
    ),
    adminPassword: pick(
      ['E2E_ADMIN_PASSWORD', 'SOLID_INIT_SUPER_ADMIN_PASSWORD'],
      ['ateng', 'solid', 'init', 'super-admin-password'],
      '',
    ),
    testPrefix: E2E_TEST_PREFIX,
    db: {
      url: pick(['SOLID_DB_URL'], ['spring', 'datasource', 'url'], ''),
      username: pick(['SOLID_DB_USERNAME'], ['spring', 'datasource', 'username'], ''),
      password: pick(['SOLID_DB_PASSWORD'], ['spring', 'datasource', 'password'], ''),
    },
    redis: {
      host: pick(['SOLID_REDIS_HOST'], ['spring', 'data', 'redis', 'host'], '127.0.0.1'),
      port: parseIntOrDefault(
        pick(['SOLID_REDIS_PORT'], ['spring', 'data', 'redis', 'port'], '6379'),
        6379,
      ),
      password: pick(['SOLID_REDIS_PASSWORD'], ['spring', 'data', 'redis', 'password'], ''),
      database: parseIntOrDefault(
        pick(['SOLID_REDIS_DATABASE'], ['spring', 'data', 'redis', 'database'], '0'),
        0,
      ),
      keyPrefix,
    },
  };
}
