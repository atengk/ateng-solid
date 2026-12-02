import { expect, type Locator, type Page } from '@playwright/test';
import type { AdminLoginResponse, ResultEnvelope } from '../clients/api-client';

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
 * 通过真实浏览器登录页面完成认证，拦截校验 `/admin/auth/captcha`、`/admin/auth/login` 与 `/admin/auth/info` 契约及工作台跳转。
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
  // 1. 打开登录页并捕获前置验证码接口，确保处于免图形验证码测试态
  const captchaRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/captcha') && resp.request().method() === 'GET',
  );
  await page.goto('/login');
  const captchaResp = await captchaRespPromise;
  expect(captchaResp.status()).toBe(200);
  const captchaEnvelope = (await captchaResp.json()) as ResultEnvelope<{
    enabled: boolean;
    tenantEnabled: boolean;
  }>;
  expect(captchaEnvelope.code).toBe(200);
  if (captchaEnvelope.data.enabled) {
    throw new Error(
      '当前后端开启了图形验证码 (captcha.enabled=true)，批量业务冒烟需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行',
    );
  }

  // 2. 多租户开启时填写租户编码，随后录入账号与密码并点击提交
  if (captchaEnvelope.data.tenantEnabled && creds.tenantCode) {
    await fillTestIdInput(page, 'login-tenant-input', creds.tenantCode);
  }
  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
  );
  const infoReqPromise = page.waitForRequest(
    (req) => req.url().includes('/admin/auth/info') && req.method() === 'GET',
  );
  const routesRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
  );

  await page.getByTestId('login-submit-btn').click();

  // 3. 校验登录响应信封、请求头 satoken-admin 注入与动态路由加载
  const loginResp = await loginRespPromise;
  expect(loginResp.status(), `${variant} 登录应返回 HTTP 200`).toBe(200);
  const loginEnvelope = (await loginResp.json()) as ResultEnvelope<AdminLoginResponse>;
  expect(loginEnvelope.code, `${variant} 登录失败: ${loginEnvelope.msg}`).toBe(200);
  expect(loginEnvelope.data.tokenName).toBe('satoken-admin');
  expect(loginEnvelope.data.tokenValue).toBeTruthy();

  const infoReq = await infoReqPromise;
  expect(infoReq.headers()['satoken-admin']).toBe(loginEnvelope.data.tokenValue);

  const routesResp = await routesRespPromise;
  expect(routesResp.status()).toBe(200);
  const routesEnvelope = (await routesResp.json()) as ResultEnvelope<unknown[]>;
  expect(routesEnvelope.code).toBe(200);
  expect(Array.isArray(routesEnvelope.data)).toBe(true);

  await expect(page).toHaveURL(/\/dashboard/);
  await expect(page.getByTestId('dashboard-page')).toBeVisible();
  await expect(page.getByText('快捷功能导航')).toBeVisible();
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
 * @param menuLabel 目标菜单显示文本
 * @param routePath 兜底直达路由路径
 */
export async function navigateMenuOrUrl(
  page: Page,
  menuLabel: string,
  routePath: string,
): Promise<void> {
  const menuItem = page.getByRole('menuitem', { name: menuLabel, exact: true }).first();
  if (await menuItem.isVisible().catch(() => false)) {
    await menuItem.click();
    return;
  }
  const navButton = page
    .locator('aside, nav[aria-label="主导航"], [role="menu"]')
    .getByRole('button', { name: menuLabel, exact: true })
    .first();
  if (await navButton.isVisible().catch(() => false)) {
    await navButton.click();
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
  await input.fill(keyword);

  const respPromise = page.waitForResponse(
    (resp) => resp.url().includes(endpointFragment) && resp.request().method() === 'GET',
  );
  await input.press('Enter');
  const resp = await respPromise;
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
