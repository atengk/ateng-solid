import type { AdminProfileResponse } from '../clients/api-client';

/**
 * `ext-openapi` 开发期接口文档扩展全栈验收纯领域规则。
 *
 * @author Ateng
 * @since 2026-12-06
 */

export interface SwaggerConfigUrlEntry {
  name?: string;
  url?: string;
}

export interface SwaggerConfigPayload {
  urls?: SwaggerConfigUrlEntry[];
}

export interface SwaggerGroupExpectation {
  /** 必须出现的文档分组标识（如 `01-auth`、`02-system`） */
  requiredGroups: readonly string[];
  /** 允许出现的文档分组白名单集合，防止空分组或跨壳分组泄露 */
  allowedGroups: readonly string[];
}

export interface OpenApiSpecPayload {
  openapi?: string;
  paths?: Record<string, unknown>;
  components?: {
    securitySchemes?: Record<
      string,
      {
        type?: string;
        in?: string;
        name?: string;
      }
    >;
  };
}

export interface OpenApiProbeResult {
  status: number;
  code?: number | string;
}

function normalizeExtensionList(raw: readonly string[] | undefined): string[] {
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.map((item) => item.trim().toLowerCase()).filter(Boolean);
}

function extractGroupIdFromUrl(rawUrl: string | undefined): string {
  if (typeof rawUrl !== 'string') {
    return '';
  }
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return '';
  }
  const cleanPath = trimmed.split('?')[0]?.replace(/\/+$/, '') ?? '';
  const segments = cleanPath.split('/').filter(Boolean);
  return segments.at(-1) ?? '';
}

/**
 * 断言 `GET /admin/auth/info` 的 `enabledExtensions` 包含 `'openapi'`（单体非生产态开启时）。
 *
 * @param profile      用户身份摘要对象
 * @param contextLabel 报错上下文标识
 */
export function assertAdminProfileExtOpenApiOn(
  profile: Pick<AdminProfileResponse, 'enabledExtensions'>,
  contextLabel: string,
): void {
  const extensions = normalizeExtensionList(profile.enabledExtensions);
  if (!extensions.includes('openapi')) {
    throw new Error(
      `${contextLabel} 期望 enabledExtensions 包含 "openapi"，实际为: ${JSON.stringify(extensions)}`,
    );
  }
}

/**
 * 断言 `GET /admin/auth/info` 的 `enabledExtensions` 不包含 `'openapi'`（关闭态或 Cloud 零网关聚合态）。
 *
 * @param profile      用户身份摘要对象
 * @param contextLabel 报错上下文标识
 */
export function assertAdminProfileExcludesOpenApi(
  profile: Pick<AdminProfileResponse, 'enabledExtensions'>,
  contextLabel: string,
): void {
  const extensions = normalizeExtensionList(profile.enabledExtensions);
  if (extensions.includes('openapi')) {
    throw new Error(
      `${contextLabel} 意外暴露了扩展 "openapi": ${JSON.stringify(extensions)}`,
    );
  }
}

/**
 * 校验 `/v3/api-docs/swagger-config` 暴露的非空分组满足当前运行拓扑边界（单体或 Cloud 单壳）。
 *
 * @param payload     swagger-config JSON 载荷
 * @param expectation 必选分组与允许白名单集合
 * @param contextLabel 报错上下文标识
 */
export function assertOpenApiSwaggerConfigGroups(
  payload: unknown,
  expectation: SwaggerGroupExpectation,
  contextLabel: string,
): string[] {
  if (typeof payload !== 'object' || payload === null) {
    throw new Error(`${contextLabel} 返回必须为 JSON 对象`);
  }
  const urls = (payload as SwaggerConfigPayload).urls;
  if (!Array.isArray(urls) || urls.length === 0) {
    throw new Error(`${contextLabel} 未暴露任何有效文档分组`);
  }

  const exposedGroups = urls
    .map((entry) => extractGroupIdFromUrl(entry.url))
    .filter(Boolean);

  if (exposedGroups.length === 0) {
    throw new Error(`${contextLabel} 文档分组 url 解析为空: ${JSON.stringify(urls)}`);
  }

  const allowedSet = new Set(expectation.allowedGroups);
  for (const groupId of exposedGroups) {
    if (!allowedSet.has(groupId)) {
      throw new Error(
        `${contextLabel} 越权暴露未预期分组 "${groupId}"，当前分组=${JSON.stringify(exposedGroups)}`,
      );
    }
  }

  const exposedSet = new Set(exposedGroups);
  for (const required of expectation.requiredGroups) {
    if (!exposedSet.has(required)) {
      throw new Error(
        `${contextLabel} 缺少预期分组 "${required}"，当前分组=${JSON.stringify(exposedGroups)}`,
      );
    }
  }

  return exposedGroups;
}

/**
 * 校验指定分组 OpenAPI 3.x 文档规范包含有效端点路径与 `satoken-admin` Header 安全方案。
 *
 * @param spec         OpenAPI 文档 JSON 载荷
 * @param contextLabel 报错上下文标识
 * @param options      可选路径前缀与禁用前缀约束配置
 */
export function assertOpenApiSecuritySchemeSatokenAdmin(
  spec: unknown,
  contextLabel: string,
  options?: {
    requiredPathPrefix?: string;
    forbiddenPathPrefix?: string;
  },
): void {
  if (typeof spec !== 'object' || spec === null) {
    throw new Error(`${contextLabel} OpenAPI 规范必须为 JSON 对象`);
  }
  const typed = spec as OpenApiSpecPayload;
  const pathKeys = typed.paths ? Object.keys(typed.paths) : [];
  if (pathKeys.length === 0) {
    throw new Error(`${contextLabel} paths 为空，未暴露任何接口契约`);
  }
  if (
    options?.requiredPathPrefix &&
    !pathKeys.some((p) => p.startsWith(options.requiredPathPrefix!))
  ) {
    throw new Error(
      `${contextLabel} paths 未包含预期前缀 "${options.requiredPathPrefix}"，实际样例=${JSON.stringify(pathKeys.slice(0, 5))}`,
    );
  }
  if (
    options?.forbiddenPathPrefix &&
    pathKeys.some((p) => p.startsWith(options.forbiddenPathPrefix!))
  ) {
    throw new Error(
      `${contextLabel} paths 越权暴露了禁用前缀 "${options.forbiddenPathPrefix}"`,
    );
  }

  const schemes = typed.components?.securitySchemes;
  const scheme = schemes?.['satoken-admin'];
  if (!scheme) {
    throw new Error(
      `${contextLabel} 缺少 satoken-admin 安全方案，实际=${JSON.stringify(Object.keys(schemes ?? {}))}`,
    );
  }
  if (scheme.in?.toLowerCase() !== 'header' || scheme.name !== 'satoken-admin') {
    throw new Error(
      `${contextLabel} satoken-admin 安全方案定义异常: ${JSON.stringify(scheme)}`,
    );
  }
}

/**
 * 断言 `ext=off` 或 Cloud 网关边界下 OpenAPI 文档端点稳定返回 404。
 *
 * @param probe        原始 HTTP / 信封探测结果
 * @param contextLabel 报错上下文标识
 */
export function assertOpenApiEndpointNotFound(
  probe: OpenApiProbeResult,
  contextLabel: string,
): void {
  const numericCode = probe.code !== undefined ? Number(probe.code) : undefined;
  const isNotFound = probe.status === 404 || numericCode === 404;
  if (!isNotFound) {
    throw new Error(
      `${contextLabel} 期望返回 404，实际 HTTP=${probe.status}, code=${String(probe.code)}`,
    );
  }
}
