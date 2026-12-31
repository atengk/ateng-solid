import { expect, type Locator, type Page, type Request, type Response } from '@playwright/test';
import type {
  AdminLoginResponse,
  AdminProfileResponse,
  LoginConfigResponse,
  ResultEnvelope,
  RouteMenuResponse,
} from '../clients/api-client';
import {
  assertOtpSendRejectedExtOff,
  assertUnsupportedGrantTypeRejected,
} from '../core/ext-auth-otp-rules';
import {
  assertSocialEndpointRejectedExtOff,
  assertSocialGrantRejectedExtOff,
} from '../core/ext-auth-social-rules';
import {
  assertMfaEndpointRejectedExtOff,
  assertMfaGrantRejectedExtOff,
} from '../core/ext-auth-mfa-rules';
import { assertJobLocalEndpointNotFoundExtOff } from '../core/ext-job-local-rules';
import { assertScreenEndpointRejectedExtOff } from '../core/ext-screen-rules';
import {
  assertAdminProfileExtOff,
  assertLoginConfigExtOff,
  assertMenuTreePureKernelExtOff,
  type LoginConfigExtOffOptions,
} from '../core/extension-off-rules';
import type { SolidApiClient } from '../clients/api-client';

/**
 * 双轨管理端（`admin-web` 与 `admin-web-vben`）页面交互适配器：统一封装登录、工作台、个人中心与核心管理页浏览器动作。
 *
 * @author Ateng
 * @since 2026-12-01
 */

export type AdminWebVariant = 'admin-web' | 'admin-web-vben';

// 1x1 合法透明 PNG 二进制载荷（用于通过 strict-magic-check 头像上传校验）
const VALID_1X1_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';

/**
 * 根据 `data-testid` 解析真实可输入控件（兼容直接挂载于原生输入框或外层包装容器的组件库节点）。
 *
 * @param page   Playwright 页面实例
 * @param testId 目标控件的 `data-testid` 属性值
 * @return 可用于 `.fill()` 与值断言的输入控件 {@link Locator}
 */
export async function resolveInputLocator(page: Page, testId: string): Promise<Locator> {
  const host = page.getByTestId(testId);
  await expect(host).toBeVisible();
  const tagName = await host.evaluate((el) => el.tagName.toLowerCase());
  if (tagName === 'input' || tagName === 'textarea') {
    return host;
  }
  return host.locator('input, textarea').first();
}

/**
 * 向指定 `data-testid` 表单控件填充文本值。
 *
 * @param page   Playwright 页面实例
 * @param testId 目标输入控件的 `data-testid` 属性值
 * @param value  待填入的文本内容
 * @return 填充完成 Promise
 */
export async function fillTestIdInput(page: Page, testId: string, value: string): Promise<void> {
  const input = await resolveInputLocator(page, testId);
  await input.fill(value);
}

/**
 * 监听并校验登录前置 `GET /admin/auth/login-config` 响应载荷，供双端登录与安全适配器统一复用。
 *
 * @param page    Playwright 页面实例
 * @param options 可选 `ext=off` 能力校验配置
 * @return 解析并校验后的 {@link LoginConfigResponse} Promise
 */
export function startLoginConfigResponseWait(
  page: Page,
  options?: LoginConfigExtOffOptions | false,
): Promise<LoginConfigResponse> {
  const respPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login-config') && resp.request().method() === 'GET',
  );
  return respPromise.then(async (resp) => {
    expect(resp.status()).toBe(200);
    const envelope = (await resp.json()) as ResultEnvelope<LoginConfigResponse>;
    expect(envelope.code).toBe(200);
    if (options !== false) {
      assertLoginConfigExtOff(envelope.data, options);
    }
    return envelope.data;
  });
}

/**
 * 挂载 `GET /admin/auth/login-config` 监听器并执行触发动作（如导航 `/login`），确保不漏捕获前置请求。
 *
 * @param page    Playwright 页面实例
 * @param trigger 触发前置配置请求的异步动作
 * @param options 可选 `ext=off` 能力校验配置（传 `false` 时跳过即时校验）
 * @return 解析并校验后的 {@link LoginConfigResponse}
 */
export async function waitForLoginConfigResponse(
  page: Page,
  trigger: () => Promise<unknown>,
  options?: LoginConfigExtOffOptions | false,
): Promise<LoginConfigResponse> {
  const configPromise = startLoginConfigResponseWait(page, options);
  await trigger();
  return configPromise;
}

/**
 * 校验 `ext=off` 模式下登录页主体完成挂载且未渲染扩展注入插槽与 OTP 登录页签。
 *
 * @param page Playwright 页面实例
 */
export async function assertLoginExtOffUiClean(page: Page): Promise<void> {
  await expect(page.getByTestId('login-submit-btn')).toBeVisible();
  await expect(page.getByTestId('extension-slot-login-header-right')).toHaveCount(0);
  await expect(page.getByTestId('i18n-locale-switcher')).toHaveCount(0);
  await expect(page.getByTestId('extension-slot-login-extra')).toHaveCount(0);
  await expect(page.getByTestId('login-tabs')).toHaveCount(0);
  await expect(page.locator('[role="tablist"][aria-label="登录方式"]')).toHaveCount(0);
  await expect(page.getByTestId('login-tab-password')).toHaveCount(0);
  await expect(page.getByTestId('login-tab-sms')).toHaveCount(0);
  await expect(page.getByTestId('login-tab-email')).toHaveCount(0);
  await expect(page.getByTestId('login-otp-target-input')).toHaveCount(0);
  await expect(page.getByTestId('login-otp-send-btn')).toHaveCount(0);
  await expect(page.getByTestId('login-social-section')).toHaveCount(0);
  await expect(page.getByTestId('login-overlay-banner')).toHaveCount(0);
  await expect(page.getByTestId('login-challenge-panel')).toHaveCount(0);
  await expect(page.locator('[data-testid^="login-social-btn-"]')).toHaveCount(0);
}

/**
 * 校验 `ext=off` 纯内核状态下 `ext-auth-otp` 发码端点（匿名 `401/404`、已登录 `404`）及 `sms`/`email` 授权模式（`100001`）均被拒绝。
 *
 * @param anonApi      匿名无会话客户端
 * @param authApi      已登录会话客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选 Cloud 网关非白名单子路径探测开关
 */
export async function verifyOtpExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayNonWhitelist?: boolean } = {},
): Promise<void> {
  const anonSendRaw = await anonApi.fetchRaw('POST', '/admin/ext/auth-otp/send', {
    data: { channel: 'sms', target: '13800138000', tenantCode: '000000' },
  });
  const anonSendBody = (await anonSendRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
  assertOtpSendRejectedExtOff(
    { status: anonSendRaw.status(), code: anonSendBody.code, msg: anonSendBody.msg },
    'anonymous',
    `${contextLabel} 匿名 POST /admin/ext/auth-otp/send`,
  );

  const authSendRaw = await authApi.fetchRaw('POST', '/admin/ext/auth-otp/send', {
    data: { channel: 'sms', target: '13800138000', tenantCode: '000000' },
  });
  const authSendBody = (await authSendRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
  assertOtpSendRejectedExtOff(
    { status: authSendRaw.status(), code: authSendBody.code, msg: authSendBody.msg },
    'authenticated',
    `${contextLabel} 已登录 POST /admin/ext/auth-otp/send`,
  );

  if (options.checkGatewayNonWhitelist) {
    const anonStatusRaw = await anonApi.fetchRaw('GET', '/admin/ext/auth-otp/status');
    const anonStatusBody = (await anonStatusRaw.json().catch(() => ({}))) as { code?: number };
    expect(
      anonStatusRaw.status() === 401 || anonStatusBody.code === 401,
      `${contextLabel} 非白名单子路径 /admin/ext/auth-otp/status 应被网关拦截返回 401，实际 HTTP=${anonStatusRaw.status()} code=${String(anonStatusBody.code)}`,
    ).toBe(true);
  }

  for (const grantType of ['sms', 'email'] as const) {
    const loginRaw = await anonApi.fetchRaw('POST', '/admin/auth/login', {
      data: {
        grantType,
        tenantCode: '000000',
        extras: {
          target: grantType === 'sms' ? '13800138000' : 'extoff@example.com',
          code: '123456',
        },
      },
    });
    const loginBody = (await loginRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertUnsupportedGrantTypeRejected(
      { status: loginRaw.status(), code: loginBody.code, msg: loginBody.msg },
      grantType,
      `${contextLabel} /admin/auth/login`,
    );
  }
}

/**
 * 校验 `ext=off` 纯内核状态下 `/admin/ext/job-local/**` 已登录访问均稳定返回 `404`；
 * Cloud 模式下可选核验匿名请求在网关侧即被拦截返回 `401`。
 *
 * @param anonApi      匿名无会话客户端
 * @param authApi      已登录会话客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选网关匿名拦截验证开关
 */
export async function verifyJobLocalExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  for (const jobOffPath of [
    '/admin/ext/job-local/page',
    '/admin/ext/job-local/cluster-status',
    '/admin/ext/job-local/handlers',
    '/admin/ext/job-local/logs/page',
  ]) {
    const raw = await authApi.fetchRaw('GET', jobOffPath, {
      params: jobOffPath.endsWith('/page') ? { current: 1, size: 5 } : undefined,
    });
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertJobLocalEndpointNotFoundExtOff(
      { status: raw.status(), code: body.code, msg: body.msg },
      `${contextLabel} 直访 ${jobOffPath}`,
    );
  }

  if (options.checkGatewayAnonymous) {
    const anonRaw = await anonApi.fetchRaw('GET', '/admin/ext/job-local/page', {
      params: { current: 1, size: 5 },
    });
    const anonBody = (await anonRaw.json().catch(() => ({}))) as { code?: number };
    expect(
      anonRaw.status() === 401 || anonBody.code === 401,
      `${contextLabel} 匿名直访 /admin/ext/job-local/page 应被网关拦截返回 401，实际 HTTP=${anonRaw.status()} code=${String(anonBody.code)}`,
    ).toBe(true);
  }
}

/**
 * 校验 `ext=off` 纯内核状态下 `ext-auth-social` 授权/回调/绑定管理端点与 `social` 授权模式均被拒绝；
 * Cloud 模式下同步核验网关对 `/admin/ext/auth-social/bindings` 的匿名 `401` 拦截。
 *
 * @param anonApi      匿名无会话客户端
 * @param authApi      已登录会话客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选 Cloud 网关匿名探测开关
 */
export async function verifySocialExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  const anonAuthorizeRaw = await anonApi.fetchRaw('POST', '/admin/ext/auth-social/authorize', {
    data: { providerKey: 'oidc-e2e', mode: 'login' },
  });
  const anonAuthorizeBody = (await anonAuthorizeRaw.json().catch(() => ({}))) as {
    code?: number;
    msg?: string;
  };
  assertSocialEndpointRejectedExtOff(
    {
      status: anonAuthorizeRaw.status(),
      code: anonAuthorizeBody.code,
      msg: anonAuthorizeBody.msg,
    },
    'anonymous',
    `${contextLabel} 匿名 POST /admin/ext/auth-social/authorize`,
  );

  const anonCallbackRaw = await anonApi.fetchRaw('POST', '/admin/ext/auth-social/callback', {
    data: { state: 'extoff-state', code: 'extoff-code' },
  });
  const anonCallbackBody = (await anonCallbackRaw.json().catch(() => ({}))) as {
    code?: number;
    msg?: string;
  };
  assertSocialEndpointRejectedExtOff(
    {
      status: anonCallbackRaw.status(),
      code: anonCallbackBody.code,
      msg: anonCallbackBody.msg,
    },
    'anonymous',
    `${contextLabel} 匿名 POST /admin/ext/auth-social/callback`,
  );

  for (const reqSpec of [
    {
      method: 'POST' as const,
      path: '/admin/ext/auth-social/authorize',
      data: { providerKey: 'oidc-e2e', mode: 'login' },
    },
    {
      method: 'POST' as const,
      path: '/admin/ext/auth-social/callback',
      data: { state: 'extoff-state', code: 'extoff-code' },
    },
    { method: 'GET' as const, path: '/admin/ext/auth-social/bindings' },
    { method: 'DELETE' as const, path: '/admin/ext/auth-social/bindings/oidc-e2e' },
  ]) {
    const authRaw = await authApi.fetchRaw(
      reqSpec.method,
      reqSpec.path,
      reqSpec.data ? { data: reqSpec.data } : {},
    );
    const authBody = (await authRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertSocialEndpointRejectedExtOff(
      { status: authRaw.status(), code: authBody.code, msg: authBody.msg },
      'authenticated',
      `${contextLabel} 已登录 ${reqSpec.method} ${reqSpec.path}`,
    );
  }

  if (options.checkGatewayAnonymous) {
    const anonBindingsRaw = await anonApi.fetchRaw('GET', '/admin/ext/auth-social/bindings');
    const anonBindingsBody = (await anonBindingsRaw.json().catch(() => ({}))) as { code?: number };
    expect(
      anonBindingsRaw.status() === 401 || anonBindingsBody.code === 401,
      `${contextLabel} 匿名直访 /admin/ext/auth-social/bindings 应被网关拦截返回 401，实际 HTTP=${anonBindingsRaw.status()} code=${String(anonBindingsBody.code)}`,
    ).toBe(true);
  }

  const socialGrantRaw = await anonApi.fetchRaw('POST', '/admin/auth/login', {
    data: {
      grantType: 'social',
      tenantCode: '000000',
      extras: { ticket: 'extoff-ticket' },
    },
  });
  const socialGrantBody = (await socialGrantRaw.json().catch(() => ({}))) as {
    code?: number;
    msg?: string;
  };
  assertSocialGrantRejectedExtOff(
    { status: socialGrantRaw.status(), code: socialGrantBody.code, msg: socialGrantBody.msg },
    `${contextLabel} /admin/auth/login`,
  );
}

/**
 * 校验 `ext=off` 纯内核状态下 `ext-auth-mfa` 全部端点（`/setup/init`、`/personal/*`、`/admin/*`）
 * 与 `grantType = "mfa"` 授权模式均被拒绝；Cloud 模式下同步校验网关拦截非白名单子路径返回 `401`。
 *
 * @param anonApi      匿名无会话客户端
 * @param authApi      已登录会话客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选 Cloud 网关匿名探测开关
 */
export async function verifyMfaExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  const anonSetupRaw = await anonApi.fetchRaw('POST', '/admin/ext/auth-mfa/setup/init', {
    data: { challengeToken: 'extoff-setup-token' },
  });
  const anonSetupBody = (await anonSetupRaw.json().catch(() => ({}))) as {
    code?: number;
    msg?: string;
  };
  assertMfaEndpointRejectedExtOff(
    { status: anonSetupRaw.status(), code: anonSetupBody.code, msg: anonSetupBody.msg },
    'anonymous',
    `${contextLabel} 匿名 POST /admin/ext/auth-mfa/setup/init`,
  );

  for (const reqSpec of [
    {
      method: 'POST' as const,
      path: '/admin/ext/auth-mfa/setup/init',
      data: { challengeToken: 'extoff-setup-token' },
    },
    { method: 'GET' as const, path: '/admin/ext/auth-mfa/personal/status' },
    { method: 'POST' as const, path: '/admin/ext/auth-mfa/personal/bind/init' },
    { method: 'GET' as const, path: '/admin/ext/auth-mfa/admin/policy' },
    {
      method: 'GET' as const,
      path: '/admin/ext/auth-mfa/admin/page',
      params: { current: 1, size: 5 },
    },
  ]) {
    const authRaw = await authApi.fetchRaw(reqSpec.method, reqSpec.path, {
      data: reqSpec.data,
      params: reqSpec.params,
    });
    const authBody = (await authRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertMfaEndpointRejectedExtOff(
      { status: authRaw.status(), code: authBody.code, msg: authBody.msg },
      'authenticated',
      `${contextLabel} 已登录 ${reqSpec.method} ${reqSpec.path}`,
    );
  }

  if (options.checkGatewayAnonymous) {
    for (const gwProtectedPath of [
      '/admin/ext/auth-mfa/personal/status',
      '/admin/ext/auth-mfa/admin/page',
    ]) {
      const anonProtectedRaw = await anonApi.fetchRaw('GET', gwProtectedPath);
      const anonProtectedBody = (await anonProtectedRaw.json().catch(() => ({}))) as {
        code?: number;
      };
      expect(
        anonProtectedRaw.status() === 401 || anonProtectedBody.code === 401,
        `${contextLabel} 匿名直访 ${gwProtectedPath} 应被网关拦截返回 401，实际 HTTP=${anonProtectedRaw.status()} code=${String(anonProtectedBody.code)}`,
      ).toBe(true);
    }
  }

  const mfaGrantRaw = await anonApi.fetchRaw('POST', '/admin/auth/login', {
    data: {
      grantType: 'mfa',
      tenantCode: '000000',
      extras: { challengeToken: 'extoff-mfa-token', method: 'totp', code: '123456' },
    },
  });
  const mfaGrantBody = (await mfaGrantRaw.json().catch(() => ({}))) as {
    code?: number;
    msg?: string;
  };
  assertMfaGrantRejectedExtOff(
    { status: mfaGrantRaw.status(), code: mfaGrantBody.code, msg: mfaGrantBody.msg },
    `${contextLabel} /admin/auth/login`,
  );
}

/**
 * 校验 `ext=off` 纯内核状态下 `ext-open-platform` 入站开放入口（`/open/v1/ping`）与全部管理台接口均被拒绝或未挂载；
 * Cloud 模式下同步校验网关匿名直访 `/admin/ext/open-platform/**` 拦截返回 `401`。
 *
 * @param anonApi      匿名无会话客户端
 * @param authApi      已登录会话客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选 Cloud 网关匿名探测开关
 */
export async function verifyOpenPlatformExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  const anonPingRaw = await anonApi.fetchRaw('GET', '/open/v1/ping');
  const anonPingBody = (await anonPingRaw.json().catch(() => ({}))) as {
    code?: number;
    msg?: string;
  };
  expect(
    anonPingRaw.status() === 404 ||
      anonPingRaw.status() === 401 ||
      anonPingBody.code === 404 ||
      anonPingBody.code === 401 ||
      anonPingBody.code === 116001,
    `${contextLabel} ext=off 匿名直访 /open/v1/ping 应返回 404/401/116001，实际 HTTP=${anonPingRaw.status()} code=${String(anonPingBody.code)}`,
  ).toBe(true);

  for (const adminOffPath of [
    '/admin/ext/open-platform/apps/page',
    '/admin/ext/open-platform/webhooks/page',
    '/admin/ext/open-platform/scopes',
    '/admin/ext/open-platform/event-types',
    '/admin/ext/open-platform/call-logs/page',
    '/admin/ext/open-platform/webhook-logs/page',
  ]) {
    const authRaw = await authApi.fetchRaw('GET', adminOffPath, {
      params: adminOffPath.endsWith('/page') ? { current: 1, size: 5 } : undefined,
    });
    const authBody = (await authRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
    expect(
      authRaw.status() === 404 || authBody.code === 404 || authBody.code === 116001,
      `${contextLabel} ext=off 已登录直访 ${adminOffPath} 应返回 404/116001，实际 HTTP=${authRaw.status()} code=${String(authBody.code)}`,
    ).toBe(true);
  }

  if (options.checkGatewayAnonymous) {
    for (const gwProtectedPath of [
      '/admin/ext/open-platform/apps/page',
      '/admin/ext/open-platform/webhooks/page',
    ]) {
      const anonProtectedRaw = await anonApi.fetchRaw('GET', gwProtectedPath);
      const anonProtectedBody = (await anonProtectedRaw.json().catch(() => ({}))) as {
        code?: number;
      };
      expect(
        anonProtectedRaw.status() === 401 || anonProtectedBody.code === 401,
        `${contextLabel} 匿名直访 ${gwProtectedPath} 应被网关拦截返回 401，实际 HTTP=${anonProtectedRaw.status()} code=${String(anonProtectedBody.code)}`,
      ).toBe(true);
    }
  }
}

/**
 * 校验 `ext=off` 纯内核状态下 `ext-screen` 公开免登录入口（`/public/ext/screen/**`）与管理端接口均被拒绝或未挂载；
 * Cloud 模式下同步校验网关匿名直访 `/admin/ext/screen/**` 拦截返回 `401`。
 *
 * @param anonApi      匿名无会话客户端
 * @param authApi      已登录会话客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选 Cloud 网关匿名探测开关
 */
export async function verifyScreenExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  const anonPublicRaw = await anonApi.fetchRaw(
    'GET',
    '/public/ext/screen/shares/scr_ext_off_probe/meta',
  );
  const anonPublicBody = (await anonPublicRaw.json().catch(() => ({}))) as {
    code?: number;
    msg?: string;
  };
  assertScreenEndpointRejectedExtOff(
    { status: anonPublicRaw.status(), code: anonPublicBody.code, msg: anonPublicBody.msg },
    'public',
    `${contextLabel} /public/ext/screen/shares/scr_ext_off_probe/meta`,
  );

  for (const endpoint of [
    { method: 'GET' as const, path: '/admin/ext/screen/page' },
    { method: 'GET' as const, path: '/admin/ext/screen/metrics' },
    { method: 'GET' as const, path: '/admin/ext/screen/templates/default' },
    { method: 'POST' as const, path: '/admin/ext/screen/ws-ticket' },
  ]) {
    const adminResp = await authApi.fetchRaw(
      endpoint.method,
      endpoint.path,
      endpoint.method === 'POST' ? { data: {} } : undefined,
    );
    const adminBody = (await adminResp.json().catch(() => ({}))) as {
      code?: number;
      msg?: string;
    };
    assertScreenEndpointRejectedExtOff(
      { status: adminResp.status(), code: adminBody.code, msg: adminBody.msg },
      'admin',
      `${contextLabel} ${endpoint.method} ${endpoint.path}`,
    );
  }

  if (options.checkGatewayAnonymous) {
    for (const gwProtectedPath of ['/admin/ext/screen/page', '/admin/ext/screen/metrics']) {
      const anonProtectedRaw = await anonApi.fetchRaw('GET', gwProtectedPath);
      const anonProtectedBody = (await anonProtectedRaw.json().catch(() => ({}))) as {
        code?: number;
        msg?: string;
      };
      assertScreenEndpointRejectedExtOff(
        {
          status: anonProtectedRaw.status(),
          code: anonProtectedBody.code,
          msg: anonProtectedBody.msg,
        },
        'gateway-anon',
        `${contextLabel} 匿名直访 ${gwProtectedPath}`,
      );
    }
  }
}

/**
 * 校验 `ext=off` 纯内核状态下 `ext-message` 全部管理端接口（渠道/模板/选人/发送/日志）均被拒绝或未挂载；
 * 函数内联状态码判断以保持零耦合，避免裁剪 `ext-message` 扩展时破坏纯内核基线编译。
 *
 * @param anonApi      匿名无会话客户端
 * @param authApi      已登录会话客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选 Cloud 网关匿名拦截校验开关
 */
export async function verifyMessageExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  const assertInlineRejected = (
    status: number,
    code: number | undefined,
    msg: string | undefined,
    allowAnonymous401: boolean,
    label: string,
  ): void => {
    const accepted =
      status === 404 ||
      code === 404 ||
      code === 118001 ||
      (allowAnonymous401 && (status === 401 || code === 401));
    expect(
      accepted,
      `${label} 在 ext=off 下预期未挂载(404)或拒绝(118001/401)，实际 status=${status}, code=${String(code)}, msg=${String(msg)}`,
    ).toBe(true);
  };

  for (const path of [
    '/admin/ext/message/channels/page',
    '/admin/ext/message/templates/page',
    '/admin/ext/message/logs/page',
    '/admin/ext/message/recipient-users',
  ]) {
    const raw = await authApi.fetchRaw('GET', path);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertInlineRejected(raw.status(), body.code, body.msg, false, `${contextLabel} GET ${path}`);
  }

  const sendRaw = await authApi.fetchRaw('POST', '/admin/ext/message/send', {
    data: { templateCode: 'ext_off_probe', isTest: true },
  });
  const sendBody = (await sendRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
  assertInlineRejected(
    sendRaw.status(),
    sendBody.code,
    sendBody.msg,
    false,
    `${contextLabel} POST /admin/ext/message/send`,
  );

  if (options.checkGatewayAnonymous) {
    for (const gwPath of [
      '/admin/ext/message/channels/page',
      '/admin/ext/message/logs/page',
    ]) {
      const anonRaw = await anonApi.fetchRaw('GET', gwPath);
      const anonBody = (await anonRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
      assertInlineRejected(
        anonRaw.status(),
        anonBody.code,
        anonBody.msg,
        true,
        `${contextLabel} 匿名直访 ${gwPath}`,
      );
    }
  }
}

/**
 * 校验 `ext=off` 纯内核基线下 `ext-task-center` 全接口未挂载（已登录返 `404`；Cloud 网关匿名拦截 `401`/`404`）。
 * 严禁引入任何 `ext-task-center-*` 文件，确保白标裁剪移除扩展 E2E 资产后本模块零耦合可编译。
 *
 * @param anonApi      匿名基础 API 客户端
 * @param authApi      已认证管理员 API 客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选 Cloud 网关匿名拦截校验开关
 */
export async function verifyTaskCenterExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  const assertInlineRejected = (
    status: number,
    code: number | undefined,
    msg: string | undefined,
    allowAnonymous401: boolean,
    label: string,
  ): void => {
    const accepted =
      status === 404 ||
      code === 404 ||
      (allowAnonymous401 && (status === 401 || code === 401));
    expect(
      accepted,
      `${label} 在 ext=off 下预期未挂载(404)或匿名拦截(401)，实际 status=${status}, code=${String(code)}, msg=${String(msg)}`,
    ).toBe(true);
  };

  for (const path of [
    '/admin/ext/task-center/my/tasks/recent',
    '/admin/ext/task-center/my/tasks/page',
    '/admin/ext/task-center/my/handlers',
    '/admin/ext/task-center/manage/tasks/page',
  ]) {
    const raw = await authApi.fetchRaw('GET', path);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertInlineRejected(raw.status(), body.code, body.msg, false, `${contextLabel} GET ${path}`);
  }

  for (const [postPath, payload] of [
    ['/admin/ext/task-center/my/tasks', { taskCode: 'sys_user_export' }],
    [
      '/admin/ext/task-center/my/upload/init',
      { taskCode: 'sys_user_import', originalName: 'ext_off_probe.xlsx', fileSize: 128 },
    ],
  ] as const) {
    const raw = await authApi.fetchRaw('POST', postPath, { data: payload });
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertInlineRejected(raw.status(), body.code, body.msg, false, `${contextLabel} POST ${postPath}`);
  }

  if (options.checkGatewayAnonymous) {
    for (const gwPath of [
      '/admin/ext/task-center/my/tasks/recent',
      '/admin/ext/task-center/manage/tasks/page',
    ]) {
      const anonRaw = await anonApi.fetchRaw('GET', gwPath);
      const anonBody = (await anonRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
      assertInlineRejected(
        anonRaw.status(),
        anonBody.code,
        anonBody.msg,
        true,
        `${contextLabel} 匿名直访 ${gwPath}`,
      );
    }
  }
}

/**
 * 校验 `ext=off` 纯内核模式下字段级数据变更审计扩展接口未挂载或被拒绝（`404`；Cloud 匿名拦截 `401`）。
 *
 * @param anonApi      匿名 API 客户端
 * @param authApi      已登录超管 API 客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选 Cloud 网关匿名拦截校验开关
 */
export async function verifyAuditDiffExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  const assertInlineRejected = (
    status: number,
    code: number | undefined,
    msg: string | undefined,
    allowAnonymous401: boolean,
    label: string,
  ): void => {
    const accepted =
      status === 404 ||
      code === 404 ||
      (allowAnonymous401 && (status === 401 || code === 401));
    expect(
      accepted,
      `${label} 在 ext=off 下预期未挂载(404)或匿名拦截(401)，实际 status=${status}, code=${String(code)}, msg=${String(msg)}`,
    ).toBe(true);
  };

  for (const path of [
    '/admin/ext/audit-diff/page',
    '/admin/ext/audit-diff/biz-types',
    '/admin/ext/audit-diff/by-trace?traceId=e2e-ext-off',
    '/admin/ext/audit-diff/1',
  ]) {
    const raw = await authApi.fetchRaw('GET', path);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertInlineRejected(raw.status(), body.code, body.msg, false, `${contextLabel} GET ${path}`);
  }

  if (options.checkGatewayAnonymous) {
    for (const gwPath of ['/admin/ext/audit-diff/page', '/admin/ext/audit-diff/biz-types']) {
      const anonRaw = await anonApi.fetchRaw('GET', gwPath);
      const anonBody = (await anonRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
      assertInlineRejected(
        anonRaw.status(),
        anonBody.code,
        anonBody.msg,
        true,
        `${contextLabel} 匿名直访 ${gwPath}`,
      );
    }
  }
}

/**
 * 校验统一身份源扩展停用（`ext=off`）时，协议 7 端点、两阶段授权桥接及 `/admin/ext/sso-server/**` 管理端接口均未挂载或受控拒止（零静默旁路）。
 */
export async function verifySsoServerExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  const assertInlineRejected = (
    status: number,
    code: number | undefined,
    msg: string | undefined,
    allowAnonymous401: boolean,
    label: string,
  ): void => {
    const accepted =
      status === 404 ||
      code === 404 ||
      (allowAnonymous401 && (status === 401 || code === 401 || status === 403 || code === 403));
    expect(
      accepted,
      `${label} 在 ext=off 下预期未挂载(404)或匿名/权限受控拦截(401/403)，实际 status=${status}, code=${String(code)}, msg=${String(msg)}`,
    ).toBe(true);
  };

  for (const protocolGetPath of [
    '/.well-known/openid-configuration',
    '/.well-known/jwks.json',
    '/oauth2/authorize',
    '/oauth2/userinfo',
    '/oauth2/logout',
  ]) {
    const raw = await anonApi.fetchRaw('GET', protocolGetPath);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertInlineRejected(
      raw.status(),
      body.code,
      body.msg,
      true,
      `${contextLabel} GET ${protocolGetPath}`,
    );
  }

  for (const protocolPostPath of ['/oauth2/token', '/oauth2/revoke']) {
    const raw = await anonApi.fetchRaw('POST', protocolPostPath);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertInlineRejected(
      raw.status(),
      body.code,
      body.msg,
      true,
      `${contextLabel} POST ${protocolPostPath}`,
    );
  }

  for (const manageGetPath of [
    '/admin/ext/sso-server/clients/page',
    '/admin/ext/sso-server/grants/page',
    '/admin/ext/sso-server/keys/overview',
    '/admin/ext/sso-server/personal/grants',
  ]) {
    const raw = await authApi.fetchRaw('GET', manageGetPath);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertInlineRejected(
      raw.status(),
      body.code,
      body.msg,
      false,
      `${contextLabel} GET ${manageGetPath}`,
    );
  }

  const inspectRaw = await authApi.fetchRaw('POST', '/admin/ext/sso-server/authorize/inspect', {
    data: { authReqId: 'ext-off-probe' },
  });
  const inspectBody = (await inspectRaw.json().catch(() => ({}))) as {
    code?: number;
    msg?: string;
  };
  assertInlineRejected(
    inspectRaw.status(),
    inspectBody.code,
    inspectBody.msg,
    false,
    `${contextLabel} POST /admin/ext/sso-server/authorize/inspect`,
  );

  if (options.checkGatewayAnonymous) {
    for (const gwPath of [
      '/admin/ext/sso-server/clients/page',
      '/admin/ext/sso-server/keys/overview',
    ]) {
      const anonRaw = await anonApi.fetchRaw('GET', gwPath);
      const anonBody = (await anonRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
      assertInlineRejected(
        anonRaw.status(),
        anonBody.code,
        anonBody.msg,
        true,
        `${contextLabel} 匿名直访 ${gwPath}`,
      );
    }
  }
}

/**
 * 校验轻量审批工作流扩展停用（`ext=off`）时，核心 `/admin/ext/workflow/**` 管理、工作台与附件初始化端点均未挂载或受控拒止。
 */
export async function verifyWorkflowExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  const assertInlineRejected = (
    status: number,
    code: number | undefined,
    msg: string | undefined,
    allowAnonymous401: boolean,
    label: string,
  ): void => {
    const accepted =
      status === 404 ||
      code === 404 ||
      code === 120001 ||
      (allowAnonymous401 && (status === 401 || code === 401 || status === 403 || code === 403));
    expect(
      accepted,
      `${label} 在 ext=off 下预期未挂载(404/120001)或匿名受控拦截(401/403)，实际 status=${status}, code=${String(code)}, msg=${String(msg)}`,
    ).toBe(true);
  };

  for (const getPath of [
    '/admin/ext/workflow/definitions/page',
    '/admin/ext/workflow/tasks/todo/page',
    '/admin/ext/workflow/definitions/available',
    '/admin/ext/workflow/manage/instances/page',
    '/admin/ext/workflow/phrases',
  ]) {
    const raw = await authApi.fetchRaw('GET', getPath);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertInlineRejected(raw.status(), body.code, body.msg, false, `${contextLabel} GET ${getPath}`);
  }

  const initRaw = await authApi.fetchRaw('POST', '/admin/ext/workflow/attachments/upload-init', {
    data: { fileName: 'ext-off-probe.pdf', fileSize: 128, contentType: 'application/pdf' },
  });
  const initBody = (await initRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
  assertInlineRejected(
    initRaw.status(),
    initBody.code,
    initBody.msg,
    false,
    `${contextLabel} POST /admin/ext/workflow/attachments/upload-init`,
  );

  if (options.checkGatewayAnonymous) {
    for (const gwPath of [
      '/admin/ext/workflow/definitions/page',
      '/admin/ext/workflow/tasks/todo/page',
      '/admin/ext/workflow/phrases',
    ]) {
      const anonRaw = await anonApi.fetchRaw('GET', gwPath);
      const anonBody = (await anonRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
      assertInlineRejected(
        anonRaw.status(),
        anonBody.code,
        anonBody.msg,
        true,
        `${contextLabel} 匿名直访 ${gwPath}`,
      );
    }
  }
}

/**
 * 校验统一商业支付中心扩展停用（`ext=off`）时，核心 `/admin/ext/pay/**` 与 `/public/ext/pay/notify/**` 均未挂载或受控拒止。
 *
 * @param anonApi      匿名 API 客户端
 * @param authApi      已登录超管 API 客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选 Cloud 网关匿名拦截校验开关
 */
export async function verifyPayExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  const assertInlineRejected = (
    status: number,
    code: number | undefined,
    msg: string | undefined,
    allowAnonymous401: boolean,
    label: string,
  ): void => {
    const accepted =
      status === 404 ||
      code === 404 ||
      (allowAnonymous401 && (status === 401 || code === 401 || status === 403 || code === 403));
    expect(
      accepted,
      `${label} 在 ext=off 下预期未挂载(404)或匿名受控拦截(401/403)，实际 status=${status}, code=${String(code)}, msg=${String(msg)}`,
    ).toBe(true);
  };

  for (const getPath of [
    '/admin/ext/pay/merchants/page',
    '/admin/ext/pay/orders/page',
    '/admin/ext/pay/refunds/page',
    '/admin/ext/pay/notify-logs/page',
    '/admin/ext/pay/reconcile/batches/page',
  ]) {
    const raw = await authApi.fetchRaw('GET', getPath);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertInlineRejected(raw.status(), body.code, body.msg, false, `${contextLabel} GET ${getPath}`);
  }

  const sandboxRaw = await authApi.fetchRaw('POST', '/admin/ext/pay/sandbox/create-order', {
    data: { merchantId: '1', tradeScene: 'NATIVE', amount: '0.01' },
  });
  const sandboxBody = (await sandboxRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
  assertInlineRejected(
    sandboxRaw.status(),
    sandboxBody.code,
    sandboxBody.msg,
    false,
    `${contextLabel} POST /admin/ext/pay/sandbox/create-order`,
  );

  const anonNotifyRaw = await anonApi.fetchRaw(
    'POST',
    '/public/ext/pay/notify/mock/ext-off-probe-token-0000',
    { data: { eventType: 'PAYMENT', payOrderNo: 'PO_OFF' } },
  );
  const anonNotifyBody = (await anonNotifyRaw.json().catch(() => ({}))) as {
    code?: number;
    msg?: string;
  };
  assertInlineRejected(
    anonNotifyRaw.status(),
    anonNotifyBody.code,
    anonNotifyBody.msg,
    true,
    `${contextLabel} POST /public/ext/pay/notify/mock/ext-off-probe-token-0000`,
  );

  if (options.checkGatewayAnonymous) {
    for (const gwPath of [
      '/admin/ext/pay/merchants/page',
      '/admin/ext/pay/orders/page',
    ]) {
      const anonRaw = await anonApi.fetchRaw('GET', gwPath);
      const anonBody = (await anonRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
      assertInlineRejected(
        anonRaw.status(),
        anonBody.code,
        anonBody.msg,
        true,
        `${contextLabel} 匿名直访 ${gwPath}`,
      );
    }
  }
}

/**
 * 校验文档中心扩展停用（`ext=off`）时，核心 `/admin/ext/document/**` 端点均未挂载或受控拒止（零耦合 `ext-document-*` 模块）。
 *
 * @param anonApi      匿名 API 客户端
 * @param authApi      已登录超管 API 客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选 Cloud 网关匿名拦截校验开关
 */
function assertExtOffResponseRejected(
  status: number,
  code: number | undefined,
  msg: string | undefined,
  allowAnonymous401: boolean,
  label: string,
): void {
  const accepted =
    status === 404 ||
    code === 404 ||
    (allowAnonymous401 && (status === 401 || code === 401 || status === 403 || code === 403));
  expect(
    accepted,
    `${label} 在 ext=off 下预期未挂载(404)或匿名受控拦截(401/403)，实际 status=${status}, code=${String(code)}, msg=${String(msg)}`,
  ).toBe(true);
}

/**
 * 校验 `ext=off` 纯内核模式下文档中心（`ext-document`）核心与上传初始化端点均被拒绝（已登录 `404`、匿名 `401/403/404`）。
 *
 * @param anonApi      匿名无会话客户端
 * @param authApi      已登录会话客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选 Cloud 网关匿名访问探测开关
 */
export async function verifyDocumentExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  for (const getPath of [
    '/admin/ext/document/capabilities',
    '/admin/ext/document/templates/page',
    '/admin/ext/document/seals/page',
    '/admin/ext/document/records/page',
  ]) {
    const raw = await authApi.fetchRaw('GET', getPath);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertExtOffResponseRejected(
      raw.status(),
      body.code,
      body.msg,
      false,
      `${contextLabel} GET ${getPath}`,
    );
  }

  const uploadInitRaw = await authApi.fetchRaw('POST', '/admin/ext/document/govern/upload-init', {
    data: { filename: 'ext-off-probe.pdf', fileSize: 128, contentType: 'application/pdf' },
  });
  const uploadInitBody = (await uploadInitRaw.json().catch(() => ({}))) as {
    code?: number;
    msg?: string;
  };
  assertExtOffResponseRejected(
    uploadInitRaw.status(),
    uploadInitBody.code,
    uploadInitBody.msg,
    false,
    `${contextLabel} POST /admin/ext/document/govern/upload-init`,
  );

  if (options.checkGatewayAnonymous) {
    for (const gwPath of [
      '/admin/ext/document/capabilities',
      '/admin/ext/document/templates/page',
    ]) {
      const anonRaw = await anonApi.fetchRaw('GET', gwPath);
      const anonBody = (await anonRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
      assertExtOffResponseRejected(
        anonRaw.status(),
        anonBody.code,
        anonBody.msg,
        true,
        `${contextLabel} 匿名直访 ${gwPath}`,
      );
    }
  }
}

/**
 * 以整页深链方式访问停用扩展路由，断言回落至 404 兜底页且禁用组件未挂载，
 * 并等待首屏并发 ESM 模块请求收敛（防止 Vite 开发态连续整页重载触发浏览器 `ERR_INSUFFICIENT_RESOURCES`）。
 *
 * @param page               Playwright 页面实例
 * @param routePath          待探测的扩展路由路径
 * @param forbiddenSelectors 预期数量必须为 0 的组件选择器列表
 */
export async function gotoExtOffNotFoundPage(
  page: Page,
  routePath: string,
  forbiddenSelectors: readonly string[] = [],
): Promise<void> {
  await page.goto(routePath);
  await expect(page.getByText('404 · 页面不存在')).toBeVisible();
  for (const selector of forbiddenSelectors) {
    await expect(page.locator(selector)).toHaveCount(0);
  }
  await page.waitForLoadState('networkidle', { timeout: 10_000 }).catch(() => {});
}

/**
 * 校验 `ext=off` 纯内核模式下直访 `/ext/document` 落入 404 兜底页且零文档中心组件挂载。
 *
 * @param page Playwright 页面实例
 */
export async function verifyDocumentExtOffPagesNotFound(page: Page): Promise<void> {
  await gotoExtOffNotFoundPage(page, '/ext/document', [
    '[data-testid="ext-document-page"], [data-testid^="doc-"]',
  ]);
}

/**
 * 校验 `ext=off` 纯内核模式下动态多语言中心（`ext-i18n`）公开匿名与后台管理端点均被拒绝（已登录 `404`、匿名 `401/403/404`）。
 *
 * @param anonApi      匿名无会话客户端
 * @param authApi      已登录会话客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选 Cloud 网关匿名访问探测开关
 */
export async function verifyI18nExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  for (const publicPath of ['/public/ext/i18n/languages', '/public/ext/i18n/bundle?locale=zh-CN']) {
    const anonRaw = await anonApi.fetchRaw('GET', publicPath);
    const anonBody = (await anonRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertExtOffResponseRejected(
      anonRaw.status(),
      anonBody.code,
      anonBody.msg,
      true,
      `${contextLabel} 匿名 GET ${publicPath}`,
    );

    const authRaw = await authApi.fetchRaw('GET', publicPath);
    const authBody = (await authRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertExtOffResponseRejected(
      authRaw.status(),
      authBody.code,
      authBody.msg,
      false,
      `${contextLabel} 已登录 GET ${publicPath}`,
    );
  }

  for (const adminGetPath of [
    '/admin/ext/i18n/languages',
    '/admin/ext/i18n/messages/page',
    '/admin/ext/i18n/messages/missing-summary?localeCode=en-US',
    '/admin/ext/i18n/messages/export/json?localeCode=zh-CN&format=FLAT',
    '/admin/ext/i18n/messages/export/excel?localeCode=zh-CN',
  ]) {
    const raw = await authApi.fetchRaw('GET', adminGetPath);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertExtOffResponseRejected(
      raw.status(),
      body.code,
      body.msg,
      false,
      `${contextLabel} GET ${adminGetPath}`,
    );
  }

  const refreshRaw = await authApi.fetchRaw('POST', '/admin/ext/i18n/cache/refresh');
  const refreshBody = (await refreshRaw.json().catch(() => ({}))) as {
    code?: number;
    msg?: string;
  };
  assertExtOffResponseRejected(
    refreshRaw.status(),
    refreshBody.code,
    refreshBody.msg,
    false,
    `${contextLabel} POST /admin/ext/i18n/cache/refresh`,
  );

  if (options.checkGatewayAnonymous) {
    for (const gwPath of [
      '/admin/ext/i18n/languages',
      '/admin/ext/i18n/messages/page',
      '/public/ext/i18n/languages',
    ]) {
      const anonRaw = await anonApi.fetchRaw('GET', gwPath);
      const anonBody = (await anonRaw.json().catch(() => ({}))) as { code?: number; msg?: string };
      assertExtOffResponseRejected(
        anonRaw.status(),
        anonBody.code,
        anonBody.msg,
        true,
        `${contextLabel} 匿名直访 ${gwPath}`,
      );
    }
  }
}

/**
 * 校验 `ext=off` 纯内核模式下直访 `/ext/i18n` 落入 404 兜底页且零多语言模块组件挂载。
 *
 * @param page Playwright 页面实例
 */
export async function verifyI18nExtOffPagesNotFound(page: Page): Promise<void> {
  await gotoExtOffNotFoundPage(page, '/ext/i18n', [
    '[data-testid="ext-i18n-page"], [data-testid^="i18n-"]',
  ]);
}

/**
 * 校验 `ext=off` 纯内核模式下 AI 知识库与企业助手（`ext-ai`）核心与流式对话端点均被拒绝（已登录 `404`、匿名 `401/403/404`）。
 *
 * @param anonApi      匿名无会话客户端
 * @param authApi      已登录会话客户端
 * @param contextLabel 报错上下文标识
 * @param options      可选 Cloud 网关匿名访问探测开关
 */
export async function verifyAiExtOffEndpointsRejected(
  anonApi: SolidApiClient,
  authApi: SolidApiClient,
  contextLabel: string,
  options: { checkGatewayAnonymous?: boolean } = {},
): Promise<void> {
  for (const adminGetPath of [
    '/admin/ext/ai/models/page',
    '/admin/ext/ai/prompts/page',
    '/admin/ext/ai/kbs/page',
    '/admin/ext/ai/assistants/page',
    '/admin/ext/ai/sessions/page',
    '/admin/ext/ai/quotas/policies',
    '/admin/ext/ai/audit/logs/page',
  ]) {
    const raw = await authApi.fetchRaw('GET', adminGetPath);
    const body = (await raw.json().catch(() => ({}))) as { code?: number; msg?: string };
    assertExtOffResponseRejected(
      raw.status(),
      body.code,
      body.msg,
      false,
      `${contextLabel} GET ${adminGetPath}`,
    );
  }

  const streamRaw = await authApi.fetchRaw('POST', '/admin/ext/ai/chat/stream', {
    data: { message: 'ext-off-probe' },
  });
  const streamBody = (await streamRaw.json().catch(() => ({}))) as {
    code?: number;
    msg?: string;
  };
  assertExtOffResponseRejected(
    streamRaw.status(),
    streamBody.code,
    streamBody.msg,
    false,
    `${contextLabel} POST /admin/ext/ai/chat/stream`,
  );

  if (options.checkGatewayAnonymous) {
    const anonModelRaw = await anonApi.fetchRaw('GET', '/admin/ext/ai/models/page');
    const anonModelBody = (await anonModelRaw.json().catch(() => ({}))) as {
      code?: number;
      msg?: string;
    };
    assertExtOffResponseRejected(
      anonModelRaw.status(),
      anonModelBody.code,
      anonModelBody.msg,
      true,
      `${contextLabel} 匿名直访 /admin/ext/ai/models/page`,
    );

    const anonStreamRaw = await anonApi.fetchRaw('POST', '/admin/ext/ai/chat/stream', {
      data: { message: 'ext-off-probe' },
    });
    const anonStreamBody = (await anonStreamRaw.json().catch(() => ({}))) as {
      code?: number;
      msg?: string;
    };
    assertExtOffResponseRejected(
      anonStreamRaw.status(),
      anonStreamBody.code,
      anonStreamBody.msg,
      true,
      `${contextLabel} 匿名直访 POST /admin/ext/ai/chat/stream`,
    );
  }
}

/**
 * 校验 `ext=off` 纯内核模式下直访 `/ext/ai/{chat,kb,assistant,model,quota}` 全部落入 404 兜底页且零 AI 组件挂载。
 *
 * @param page Playwright 页面实例
 */
export async function verifyAiExtOffPagesNotFound(page: Page): Promise<void> {
  for (const routePath of [
    '/ext/ai/chat',
    '/ext/ai/kb',
    '/ext/ai/assistant',
    '/ext/ai/model',
    '/ext/ai/quota',
  ]) {
    await gotoExtOffNotFoundPage(page, routePath, ['[data-testid^="ext-ai-"], [data-testid^="ai-"]']);
  }
}

/**
 * 校验 `ext=off` 模式下管理端顶栏右侧未渲染扩展插槽，且双端真实侧栏导航均不含 `/ext` 路径入口。
 *
 * @param page Playwright 页面实例
 */
export async function assertWorkspaceHeaderExtOffUiClean(page: Page): Promise<void> {
  await expect(page.getByTestId('extension-slot-header-right')).toHaveCount(0);
  await expect(page.getByTestId('task-center-header-trigger')).toHaveCount(0);
  await expect(page.getByTestId('i18n-locale-switcher')).toHaveCount(0);
  const sidebar = page.locator('aside, nav[aria-label="主导航"], [role="menu"]');
  await expect(sidebar.first()).toBeVisible();
  await expect(
    sidebar.locator(
      'a[href*="/ext/"], a[href$="/ext"], [data-testid="sidebar-item-/ext"], [data-testid^="sidebar-item-/ext/"]',
    ),
  ).toHaveCount(0);
}

/**
 * 校验 `ext=off` 模式下个人中心主面板就绪后仅保留“基本资料”与“修改密码”2 个核心页签且无扩展面板。
 *
 * @param page Playwright 页面实例
 */
export async function assertProfileExtOffUiClean(page: Page): Promise<void> {
  const profileRoot = page.getByTestId('profile-page');
  await expect(profileRoot).toBeVisible();
  const tabs = profileRoot.locator('[role="tab"]');
  await expect(tabs.first()).toBeVisible();
  await expect(
    profileRoot.locator('[data-testid^="profile-ext-panel-"], [data-testid^="profile-extension-panel-"]'),
  ).toHaveCount(0);
  await expect(tabs).toHaveCount(2);
  await expect(tabs.nth(0)).toContainText('基本资料');
  await expect(tabs.nth(1)).toContainText('修改密码');
}

/**
 * 通过真实浏览器登录页面完成认证，拦截校验 `/admin/auth/login-config`、免码零 `/captcha` 请求、`/admin/auth/login`、`/admin/auth/info` 与 `/admin/auth/routes` 契约及工作台跳转。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标前端路线
 * @param creds   登录凭据（账号、密码、可选租户编码）
 * @return 登录接口返回的会话载荷（含真实 `tokenValue`）
 */
export async function loginThroughUi(
  page: Page,
  variant: AdminWebVariant,
  creds: { username: string; password: string; tenantCode?: string },
): Promise<AdminLoginResponse> {
  // 1. 打开登录页并捕获前置最小能力接口，校验 ext=off 白名单、免码时不发 /captcha 且无登录页扩展插槽
  const observedCaptchaUrls: string[] = [];
  const observedI18nPublicUrls: string[] = [];
  const captureLoginGuardRequest = (req: Request) => {
    const reqUrl = req.url();
    if (reqUrl.includes('/admin/auth/captcha') && req.method() === 'GET') {
      observedCaptchaUrls.push(reqUrl);
    }
    if (reqUrl.includes('/public/ext/i18n/')) {
      observedI18nPublicUrls.push(reqUrl);
    }
  };
  page.on('request', captureLoginGuardRequest);

  let loginConfig: LoginConfigResponse;
  try {
    loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'));
    if (loginConfig.captchaEnabled) {
      throw new Error(
        '当前后端开启了图形验证码 (captcha.enabled=true)，批量业务冒烟需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行',
      );
    }
    await assertLoginExtOffUiClean(page);
    await expect(page.getByTestId('login-submit-btn')).toBeEnabled();
    expect(
      observedCaptchaUrls,
      `${variant} 在 captchaEnabled=false 时不应发送冗余 GET /admin/auth/captcha 请求`,
    ).toHaveLength(0);
    expect(
      observedI18nPublicUrls,
      `${variant} 在 ext=off 下打开登录页不应发起 /public/ext/i18n/** 请求`,
    ).toHaveLength(0);
  } finally {
    page.off('request', captureLoginGuardRequest);
  }

  // 2. 多租户开启时填写租户编码，随后录入账号与密码并点击提交
  if (loginConfig.tenantEnabled && creds.tenantCode) {
    await fillTestIdInput(page, 'login-tenant-input', creds.tenantCode);
  }
  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
  );
  const infoRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/info') && resp.request().method() === 'GET',
  );
  const routesRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
  );

  await page.getByTestId('login-submit-btn').click();

  // 3. 校验登录响应信封、satoken-admin 请求头、enabledExtensions: [] 与纯内核动态路由加载
  const loginResp = await loginRespPromise;
  expect(loginResp.status(), `${variant} 登录应返回 HTTP 200`).toBe(200);
  const loginEnvelope = (await loginResp.json()) as ResultEnvelope<AdminLoginResponse>;
  expect(loginEnvelope.code, `${variant} 登录失败: ${loginEnvelope.msg}`).toBe(200);
  expect(loginEnvelope.data.tokenName).toBe('satoken-admin');
  expect(loginEnvelope.data.tokenValue).toBeTruthy();

  const infoResp = await infoRespPromise;
  expect(infoResp.status()).toBe(200);
  expect(infoResp.request().headers()['satoken-admin']).toBe(loginEnvelope.data.tokenValue);
  const infoEnvelope = (await infoResp.json()) as ResultEnvelope<AdminProfileResponse>;
  expect(infoEnvelope.code).toBe(200);
  assertAdminProfileExtOff(infoEnvelope.data, `${variant} 登录后 /admin/auth/info`);

  const routesResp = await routesRespPromise;
  expect(routesResp.status()).toBe(200);
  const routesEnvelope = (await routesResp.json()) as ResultEnvelope<RouteMenuResponse[]>;
  expect(routesEnvelope.code).toBe(200);
  expect(Array.isArray(routesEnvelope.data)).toBe(true);
  assertMenuTreePureKernelExtOff(routesEnvelope.data ?? [], `${variant} 登录后 /admin/auth/routes`);

  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByTestId('dashboard-page')).toBeVisible();
  await expect(page.getByText('快捷功能导航')).toBeVisible();
  await assertWorkspaceHeaderExtOffUiClean(page);
  return loginEnvelope.data;
}

/**
 * 访问 `/profile` 页面校验内存真明文回显、提交基本资料修改并上传 PNG 头像验证存储落盘。
 *
 * @param page      已登录账号页面
 * @param variant   目标前端路线
 * @param initial   修改前期望表单回显的真明文值
 * @param updated   本次拟提交修改的新值
 * @return 上传头像接口返回的 `avatarUrl` 与 `objectPath`
 */
export async function verifyAndUpdateProfileThroughUi(
  page: Page,
  variant: AdminWebVariant,
  initial: { nickname: string; phone: string; email: string },
  updated: { nickname: string; phone: string; email: string },
): Promise<{ avatarUrl: string; objectPath: string }> {
  // 1. 导航至个人中心并等待真实档案加载完成
  const profileRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/profile') && resp.request().method() === 'GET',
  );
  await page.goto('/profile');
  await expect(page.getByTestId('profile-page')).toBeVisible();
  const profileResp = await profileRespPromise;
  expect(profileResp.status()).toBe(200);

  const nicknameInput = await resolveInputLocator(page, 'profile-nickname-input');
  const phoneInput = await resolveInputLocator(page, 'profile-phone-input');
  const emailInput = await resolveInputLocator(page, 'profile-email-input');

  await expect(nicknameInput).toHaveValue(initial.nickname);
  await expect(phoneInput).toHaveValue(initial.phone);
  await expect(emailInput).toHaveValue(initial.email);
  await assertProfileExtOffUiClean(page);

  // 2. 更新昵称、手机号与邮箱并提交保存
  await nicknameInput.fill(updated.nickname);
  await phoneInput.fill(updated.phone);
  await emailInput.fill(updated.email);

  const saveRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/profile') && resp.request().method() === 'PUT',
  );
  await page.getByTestId('profile-save-btn').click();
  const saveResp = await saveRespPromise;
  expect(saveResp.status()).toBe(200);
  const saveEnvelope = (await saveResp.json()) as ResultEnvelope<unknown>;
  expect(saveEnvelope.code, `${variant} 保存个人资料失败: ${saveEnvelope.msg}`).toBe(200);

  // 3. 上传合规 1x1 PNG 头像并校验预签名回显
  const avatarRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/auth/profile/avatar') && resp.request().method() === 'POST',
  );
  const fileInputSelector =
    variant === 'admin-web-vben'
      ? '[data-testid="profile-avatar-upload-input"] input[type="file"]'
      : '[data-testid="profile-overview-card"] input[type="file"]';
  await page.locator(fileInputSelector).first().setInputFiles({
    name: 'e2e_avatar.png',
    mimeType: 'image/png',
    buffer: Buffer.from(VALID_1X1_PNG_BASE64, 'base64'),
  });

  const avatarResp = await avatarRespPromise;
  expect(avatarResp.status()).toBe(200);
  const avatarEnvelope = (await avatarResp.json()) as ResultEnvelope<{
    avatarUrl: string;
    objectPath: string;
  }>;
  expect(avatarEnvelope.code, `${variant} 上传头像失败: ${avatarEnvelope.msg}`).toBe(200);
  expect(avatarEnvelope.data.objectPath).toMatch(/^avatar\//);
  expect(avatarEnvelope.data.avatarUrl).toBeTruthy();

  // 4. 刷新个人中心页面验证数据库持久化的真明文已成功回填
  const reloadProfilePromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/profile') && resp.request().method() === 'GET',
  );
  await page.reload();
  await reloadProfilePromise;
  await expect(await resolveInputLocator(page, 'profile-nickname-input')).toHaveValue(
    updated.nickname,
  );
  await expect(await resolveInputLocator(page, 'profile-phone-input')).toHaveValue(updated.phone);
  await expect(await resolveInputLocator(page, 'profile-email-input')).toHaveValue(updated.email);

  return avatarEnvelope.data;
}

/**
 * 优先点击侧栏导航菜单项进入目标视图；菜单不可见时回退直接导航路由。
 *
 * @param page      Playwright 页面实例
 * @param menuLabel 目标菜单显示文本或匹配正则
 * @param routePath 兜底直达路由路径
 */
export async function navigateMenuOrUrl(
  page: Page,
  menuLabel: string | RegExp,
  routePath: string,
): Promise<void> {
  const nameOpts = typeof menuLabel === 'string' ? { name: menuLabel, exact: true } : { name: menuLabel };
  const menuItem = page.getByRole('menuitem', nameOpts).first();
  if (await menuItem.isVisible().catch(() => false)) {
    await menuItem.click({ timeout: 10_000 });
    return;
  }
  const navButton = page
    .locator('aside, nav[aria-label="主导航"], [role="menu"]')
    .getByRole('button', nameOpts)
    .first();
  if (await navButton.isVisible().catch(() => false)) {
    await navButton.click({ timeout: 10_000 });
    return;
  }
  await page.goto(routePath);
}

/**
 * 通过搜索输入框占位符填充关键词并回车查询，捕获匹配的列表接口响应载荷。
 *
 * @param page             Playwright 页面实例
 * @param placeholder      输入框占位文本
 * @param keyword          查询关键词
 * @param endpointFragment 目标列表接口路径片段
 * @return 解包后的业务响应载荷
 */
export async function filterPageByPlaceholder<T>(
  page: Page,
  placeholder: string,
  keyword: string,
  endpointFragment: string,
): Promise<T> {
  const input = page.getByPlaceholder(placeholder).first();
  await expect(input).toBeVisible();
  const vxeLoading = page.locator('.vxe-loading:visible').first();
  if ((await vxeLoading.count()) > 0) {
    await vxeLoading.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {});
  }
  await input.fill(keyword);

  const isTargetResp = (resp: Response): boolean =>
    resp.url().includes(endpointFragment) && resp.request().method() === 'GET';
  let [resp] = await Promise.all([
    page.waitForResponse(isTargetResp, { timeout: 12_000 }).catch(() => null),
    input.press('Enter'),
  ]);
  if (!resp) {
    const searchBtn = page
      .locator('main')
      .getByRole('button', { name: /^(搜\s*索|查\s*询)$/ })
      .first();
    const fallbackPromise = page.waitForResponse(isTargetResp, { timeout: 30_000 });
    if (await searchBtn.isVisible().catch(() => false)) {
      await searchBtn.click();
    } else {
      await input.press('Enter');
    }
    resp = await fallbackPromise;
  }
  expect(resp.status()).toBe(200);
  const envelope = (await resp.json()) as ResultEnvelope<T>;
  expect(envelope.code).toBe(200);
  return envelope.data;
}

/**
 * 依次巡检用户、角色、部门与字典管理路由，精确筛选新建 `e2e_` 数据并校验界面渲染与列表脱敏契约。
 *
 * @param page     已登录超管页面
 * @param expected 当前测试生成的 `e2e_` 标识信息
 */
export async function verifyCoreSystemPagesThroughUi(
  page: Page,
  expected: {
    deptName: string;
    roleName: string;
    username: string;
    dictName: string;
    maskedPhonePrefix: string;
    maskedPhoneSuffix: string;
  },
): Promise<void> {
  // 1. 部门管理树
  const deptRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/system/dept/tree') && resp.request().method() === 'GET',
  );
  await navigateMenuOrUrl(page, '部门管理', '/system/dept');
  const deptResp = await deptRespPromise;
  expect(deptResp.status()).toBe(200);
  await expect(page.getByText(expected.deptName).first()).toBeVisible();

  // 2. 角色管理精确检索与页面渲染断言
  const roleInitPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/system/role/page') && resp.request().method() === 'GET',
  );
  await navigateMenuOrUrl(page, '角色管理', '/system/role');
  expect((await roleInitPromise).status()).toBe(200);
  const filteredRolePage = await filterPageByPlaceholder<{
    records: Array<{ roleName: string }>;
  }>(page, '请输入角色名称', expected.roleName, '/admin/system/role/page');
  expect(filteredRolePage.records.some((item) => item.roleName === expected.roleName)).toBe(true);
  await expect(page.getByText(expected.roleName).first()).toBeVisible();

  // 3. 用户管理精确检索与列表联系字段脱敏强制断言
  const userInitPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/system/user/page') && resp.request().method() === 'GET',
  );
  await navigateMenuOrUrl(page, '用户管理', '/system/user');
  expect((await userInitPromise).status()).toBe(200);
  const filteredUserPage = await filterPageByPlaceholder<{
    records: Array<{ username: string; phone?: string | null }>;
  }>(page, '请输入用户账号或昵称', expected.username, '/admin/system/user/page');
  const matchedUser = filteredUserPage.records.find((item) => item.username === expected.username);
  expect(matchedUser, `用户分页精确检索未命中 ${expected.username}`).toBeDefined();
  expect(matchedUser?.phone).toBeTruthy();
  expect(matchedUser?.phone).toContain('****');
  expect(matchedUser?.phone?.startsWith(expected.maskedPhonePrefix)).toBe(true);
  expect(matchedUser?.phone?.endsWith(expected.maskedPhoneSuffix)).toBe(true);
  await expect(page.getByText(expected.username).first()).toBeVisible();
  await expect(page.getByTestId('task-center-header-trigger')).toHaveCount(0);
  await expect(page.getByTestId('user-export-async-all')).toHaveCount(0);
  await expect(page.getByTestId('user-export-async-selected')).toHaveCount(0);

  const userImportBtn = page.getByTestId('user-import-btn').first();
  if (await userImportBtn.isVisible().catch(() => false)) {
    await userImportBtn.click();
    const templateBtn = page
      .locator('[data-testid="user-import-template-btn"], [data-testid="excel-import-template-btn"]')
      .first();
    await expect(templateBtn).toBeVisible();
    await expect(page.getByTestId('user-import-mode-switch')).toHaveCount(0);
    await page.keyboard.press('Escape');
    // Element Plus 关闭存在 300ms 过渡动画，先等待消失后再判断是否需兜底点击关闭按钮
    await templateBtn.waitFor({ state: 'hidden', timeout: 1500 }).catch(() => undefined);
    if (await templateBtn.isVisible().catch(() => false)) {
      const dialogRoot = templateBtn
        .locator(
          'xpath=ancestor::*[contains(concat(" ", normalize-space(@class), " "), " el-dialog ") or contains(concat(" ", normalize-space(@class), " "), " ant-modal-content ") or @role="dialog"][1]',
        )
        .last();
      const closeBtn = dialogRoot
        .locator('button')
        .filter({ hasText: /^\s*(?:关\s*闭|Close)\s*$/i })
        .first();
      if (await closeBtn.isVisible().catch(() => false)) {
        await closeBtn.click();
      } else {
        await dialogRoot
          .locator('.el-dialog__headerbtn, .ant-modal-close, button[aria-label="Close"]')
          .first()
          .click();
      }
    }
    await expect(templateBtn).not.toBeVisible();
  }

  // 4. 动态字典双面板精确检索与页面渲染断言
  const dictInitPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/system/dict/type/page') && resp.request().method() === 'GET',
  );
  await navigateMenuOrUrl(page, '数据字典', '/system/dict');
  expect((await dictInitPromise).status()).toBe(200);
  const filteredDictPage = await filterPageByPlaceholder<{
    records: Array<{ dictName: string }>;
  }>(page, '请输入字典名称', expected.dictName, '/admin/system/dict/type/page');
  expect(filteredDictPage.records.some((item) => item.dictName === expected.dictName)).toBe(true);
  await expect(page.getByText(expected.dictName).first()).toBeVisible();
}
