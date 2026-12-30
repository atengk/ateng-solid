import { expect } from '@playwright/test';
import type { SolidApiClient } from '../clients/api-client';

/**
 * `ext-workspace` 个人效率工作空间扩展 `ext=off` 纯内核端点拒止门禁适配器。
 *
 * @author Ateng
 * @since 2026-12-30
 */

function assertWorkspaceExtOffRejected(
  status: number,
  code: number | undefined,
  msg: string | undefined,
  label: string,
): void {
  const accepted = status === 404 || code === 404;
  expect(
    accepted,
    `${label} 在 ext=off 纯内核模式下应返回 404，实际 HTTP=${status}, code=${String(code)}, msg=${String(msg)}`,
  ).toBe(true);
}

/**
 * 校验 `ext=off` 纯内核模式下 `ext-workspace` 同步、脱敏同事通讯录与全局聚合检索端点均被拒止；
 * 在 Cloud 网关模式下同步核验匿名访问受保护 `/admin/ext/workspace/**` 路径直返 `401`。
 *
 * @param anonApi      匿名客户端
 * @param authApi      已登录管理端客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选 Cloud 网关匿名校验开关
 */
export async function verifyWorkspaceExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  const pullAuthRaw = await authApi.fetchRaw('POST', '/admin/ext/workspace/sync/pull', {
    data: { cursor: 0, limit: 10 },
  });
  const pullAuthBody = (await pullAuthRaw.json().catch(() => ({}))) as {
    code?: number;
    msg?: string;
  };
  assertWorkspaceExtOffRejected(
    pullAuthRaw.status(),
    pullAuthBody.code,
    pullAuthBody.msg,
    `${contextLabel} POST /admin/ext/workspace/sync/pull`,
  );

  for (const getPath of [
    '/admin/ext/workspace/directory/depts',
    '/admin/ext/workspace/search?keyword=test',
  ]) {
    const raw = await authApi.fetchRaw('GET', getPath);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertWorkspaceExtOffRejected(raw.status(), body.code, body.msg, `${contextLabel} GET ${getPath}`);
  }

  if (options.checkGatewayAnonymous) {
    const gwPullRaw = await anonApi.fetchRaw('POST', '/admin/ext/workspace/sync/pull', {
      data: { cursor: 0, limit: 10 },
    });
    const gwPullBody = (await gwPullRaw.json().catch(() => ({}))) as { code?: number };
    expect(
      gwPullRaw.status() === 401 || gwPullBody.code === 401,
      `${contextLabel} 网关匿名访问 POST /admin/ext/workspace/sync/pull 应直返 401，实际 HTTP=${gwPullRaw.status()} code=${String(gwPullBody.code)}`,
    ).toBe(true);

    for (const getPath of [
      '/admin/ext/workspace/directory/depts',
      '/admin/ext/workspace/search?keyword=test',
    ]) {
      const gwRaw = await anonApi.fetchRaw('GET', getPath);
      const gwBody = (await gwRaw.json().catch(() => ({}))) as { code?: number };
      expect(
        gwRaw.status() === 401 || gwBody.code === 401,
        `${contextLabel} 网关匿名访问 GET ${getPath} 应直返 401，实际 HTTP=${gwRaw.status()} code=${String(gwBody.code)}`,
      ).toBe(true);
    }
  }
}
