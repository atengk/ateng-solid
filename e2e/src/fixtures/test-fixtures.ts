import { test as base, type BrowserContext, type Page } from '@playwright/test';
import { SolidApiClient } from '../clients/api-client';
import { loadE2eConfig, type E2eRuntimeConfig } from '../core/config';
import { RuntimeInvariantTracker } from '../core/invariants';
import type { AdminWebVariant } from '../pages/admin-actions';
import { createDbProbe, type DbProbe } from '../probes/db-probe';
import { RedisProbe } from '../probes/redis-probe';

/**
 * E2E 全栈测试夹具：自动挂载零异常不变量守卫、DB/Redis 观测探针、手机视口 H5 协同上下文与 LIFO 后置清理注册表。
 *
 * @author Ateng
 * @since 2026-12-01
 */

export type CleanupTask = () => Promise<void>;

/** 移动端小程序 H5 协同验证默认手机视口尺寸。 */
export const MP_MOBILE_VIEWPORT = { width: 390, height: 844 } as const;

/** 对外企业官网门户（`portal-web`）默认桌面视口尺寸。 */
export const PORTAL_DESKTOP_VIEWPORT = { width: 1440, height: 900 } as const;

/** 对外企业官网门户（`portal-web`）移动端响应式验证视口尺寸。 */
export const PORTAL_MOBILE_VIEWPORT = { width: 390, height: 844 } as const;

export interface CreateMpPageOptions {
  /** 可选初始相对路径或完整 URL（支持 `/#/pages/home/index` 等 Hash 路由）。 */
  path?: string;
  /** 可选追加查询参数（跳过 `undefined` 值）。 */
  query?: Record<string, string | number | boolean | undefined>;
  /** 可选覆写视口尺寸，默认 `390×844`。 */
  viewport?: { width: number; height: number };
  /** 可选在首帧脚本前注入 `window.localStorage` 的初始键值对。 */
  initialStorage?: Record<string, string>;
  /** 可选附加 HTTP 请求头。 */
  extraHTTPHeaders?: Record<string, string>;
}

export interface MpPageSession {
  readonly context: BrowserContext;
  readonly page: Page;
  readonly baseUrl: string;
  close: () => Promise<void>;
}

export interface CreatePortalPageOptions {
  /** 可选初始站内相对路径（如 `/`、`/contact`、`/downloads`、`/en-US/news/demo`）或完整 URL。 */
  path?: string;
  /** 可选追加查询参数（跳过 `undefined` 值，如 `{ previewToken: 'ptk_...' }`）。 */
  query?: Record<string, string | number | boolean | undefined>;
  /** 可选外网测试域名，通过 `X-Forwarded-Host` 注入并在回环地址离线模拟独立多租户域名。 */
  hostHeader?: string;
  /** 可选覆写视口尺寸，默认桌面 `1440×900`（移动端可传 `PORTAL_MOBILE_VIEWPORT`）。 */
  viewport?: { width: number; height: number };
  /** 是否模拟移动端设备特性（默认 `false`）。 */
  isMobile?: boolean;
  /** 可选在首帧脚本前注入 `window.localStorage` 的初始键值对。 */
  initialStorage?: Record<string, string>;
  /** 可选附加 HTTP 请求头。 */
  extraHTTPHeaders?: Record<string, string>;
}

export interface PortalPageSession {
  readonly context: BrowserContext;
  readonly page: Page;
  readonly baseUrl: string;
  readonly hostHeader?: string;
  close: () => Promise<void>;
}

/**
 * 规范化拼接移动端 H5 目标地址与查询参数（兼容 UniApp H5 Hash 路由）。
 *
 * @param baseUrl 移动端 H5 基准地址
 * @param rawPath 可选路径（支持带 `#` 的 Hash 路由）
 * @param query   可选查询参数映射
 * @return 拼接后的完整 URL 字符串
 */
export function buildMpPageUrl(
  baseUrl: string,
  rawPath = '',
  query?: Record<string, string | number | boolean | undefined>,
): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const trimmedPath = rawPath.trim();

  let targetUrl: string;
  if (/^https?:\/\//i.test(trimmedPath)) {
    targetUrl = trimmedPath;
  } else if (!trimmedPath) {
    targetUrl = `${cleanBase}/`;
  } else if (trimmedPath.startsWith('/')) {
    targetUrl = `${cleanBase}${trimmedPath}`;
  } else {
    targetUrl = `${cleanBase}/${trimmedPath}`;
  }

  if (!query) {
    return targetUrl;
  }

  const pairs: string[] = [];
  for (const [key, value] of Object.entries(query)) {
    if (value === undefined) {
      continue;
    }
    pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`);
  }
  if (pairs.length === 0) {
    return targetUrl;
  }

  const queryString = pairs.join('&');
  const hashIndex = targetUrl.indexOf('#');
  if (hashIndex >= 0) {
    const hashPart = targetUrl.slice(hashIndex);
    const sep = hashPart.includes('?') ? (hashPart.endsWith('?') || hashPart.endsWith('&') ? '' : '&') : '?';
    return `${targetUrl}${sep}${queryString}`;
  }

  const sep = targetUrl.includes('?') ? (targetUrl.endsWith('?') || targetUrl.endsWith('&') ? '' : '&') : '?';
  return `${targetUrl}${sep}${queryString}`;
}

/**
 * 规范化拼接企业官网门户（`portal-web`）目标地址与查询参数。
 *
 * @param baseUrl 门户 SSR 基地址（如 `http://127.0.0.1:28004`）
 * @param rawPath 可选站内路径（默认 `'/'`）
 * @param query   可选查询参数映射（跳过 `undefined` 键）
 * @return 拼接后的完整 URL 字符串
 */
export function buildPortalPageUrl(
  baseUrl: string,
  rawPath = '/',
  query?: Record<string, string | number | boolean | undefined>,
): string {
  return buildMpPageUrl(baseUrl, rawPath, query);
}

export interface E2eTestFixtures {
  e2eConfig: E2eRuntimeConfig;
  targetVariant: AdminWebVariant;
  invariants: RuntimeInvariantTracker;
  db: DbProbe;
  redis: RedisProbe;
  api: SolidApiClient;
  createMpPage: (options?: CreateMpPageOptions) => Promise<MpPageSession>;
  createPortalPage: (options?: CreatePortalPageOptions) => Promise<PortalPageSession>;
  registerCleanup: (task: CleanupTask) => void;
}

export const test = base.extend<E2eTestFixtures>({
  // eslint-disable-next-line no-empty-pattern
  e2eConfig: async ({}, use) => {
    await use(loadE2eConfig());
  },

  targetVariant: async ({}, use, testInfo) => {
    const variant: AdminWebVariant =
      testInfo.project.name === 'admin-web-vben' ? 'admin-web-vben' : 'admin-web';
    await use(variant);
  },

  invariants: async ({ page }, use) => {
    const tracker = new RuntimeInvariantTracker();
    const detach = tracker.attachToPage(page);
    try {
      await use(tracker);
    } finally {
      detach();
    }
    tracker.assertClean();
  },

  db: async ({ e2eConfig }, use) => {
    const probe = await createDbProbe(e2eConfig.db);
    try {
      await use(probe);
    } finally {
      await probe.close();
    }
  },

  redis: async ({ e2eConfig }, use) => {
    const probe = new RedisProbe(e2eConfig.redis);
    try {
      await use(probe);
    } finally {
      await probe.close();
    }
  },

  api: async ({ request, e2eConfig }, use) => {
    await use(new SolidApiClient(request, e2eConfig.apiBaseUrl));
  },

  createMpPage: async ({ browser, e2eConfig, invariants, registerCleanup }, use) => {
    await use(async (options: CreateMpPageOptions = {}): Promise<MpPageSession> => {
      const baseUrl = e2eConfig.mpWebUrl;
      const context = await browser.newContext({
        baseURL: baseUrl,
        viewport: options.viewport ?? { ...MP_MOBILE_VIEWPORT },
        isMobile: true,
        hasTouch: true,
        extraHTTPHeaders: options.extraHTTPHeaders,
      });

      const storageEntries = options.initialStorage ? Object.entries(options.initialStorage) : [];
      if (storageEntries.length > 0) {
        await context.addInitScript((entries: Array<[string, string]>) => {
          for (const [key, val] of entries) {
            window.localStorage.setItem(key, val);
          }
        }, storageEntries);
      }

      const page = await context.newPage();
      const detach = invariants.attachToPage(page);
      let closed = false;
      const close = async (): Promise<void> => {
        if (closed) {
          return;
        }
        closed = true;
        detach();
        await context.close();
      };

      registerCleanup(close);

      const hasQuery =
        options.query !== undefined &&
        Object.values(options.query).some((val) => val !== undefined);
      if (options.path !== undefined || hasQuery) {
        try {
          await page.goto(buildMpPageUrl(baseUrl, options.path, options.query), {
            waitUntil: 'domcontentloaded',
          });
        } catch (err) {
          await close();
          throw err;
        }
      }

      return { context, page, baseUrl, close };
    });
  },

  createPortalPage: async ({ browser, e2eConfig, invariants, registerCleanup }, use) => {
    await use(async (options: CreatePortalPageOptions = {}): Promise<PortalPageSession> => {
      const baseUrl = e2eConfig.portalWebUrl;
      const hostHeader = options.hostHeader?.trim() || undefined;
      const mergedHeaders: Record<string, string> = {
        ...(options.extraHTTPHeaders ?? {}),
        ...(hostHeader ? { 'X-Forwarded-Host': hostHeader } : {}),
      };
      const isMobile = options.isMobile === true;

      const context = await browser.newContext({
        baseURL: baseUrl,
        viewport:
          options.viewport ??
          (isMobile ? { ...PORTAL_MOBILE_VIEWPORT } : { ...PORTAL_DESKTOP_VIEWPORT }),
        isMobile,
        hasTouch: isMobile,
        acceptDownloads: true,
        extraHTTPHeaders: Object.keys(mergedHeaders).length > 0 ? mergedHeaders : undefined,
      });

      const storageEntries = options.initialStorage ? Object.entries(options.initialStorage) : [];
      if (storageEntries.length > 0) {
        await context.addInitScript((entries: Array<[string, string]>) => {
          for (const [key, val] of entries) {
            window.localStorage.setItem(key, val);
          }
        }, storageEntries);
      }

      const page = await context.newPage();
      const detach = invariants.attachToPage(page);
      let closed = false;
      const close = async (): Promise<void> => {
        if (closed) {
          return;
        }
        closed = true;
        detach();
        await context.close();
      };

      registerCleanup(close);

      const hasQuery =
        options.query !== undefined &&
        Object.values(options.query).some((val) => val !== undefined);
      if (options.path !== undefined || hasQuery) {
        try {
          await page.goto(buildPortalPageUrl(baseUrl, options.path ?? '/', options.query), {
            waitUntil: 'domcontentloaded',
          });
        } catch (err) {
          await close();
          throw err;
        }
      }

      return { context, page, baseUrl, hostHeader, close };
    });
  },

  registerCleanup: async ({}, use) => {
    const tasks: CleanupTask[] = [];
    await use((task: CleanupTask) => {
      tasks.push(task);
    });

    const errors: unknown[] = [];
    for (let i = tasks.length - 1; i >= 0; i -= 1) {
      const task = tasks[i];
      if (!task) {
        continue;
      }
      try {
        await task();
      } catch (err) {
        errors.push(err);
      }
    }
    if (errors.length > 0) {
      throw new AggregateError(errors, '测试后置清理任务存在失败项');
    }
  },
});

export { expect } from '@playwright/test';
