import { expect, type Page } from '@playwright/test';
import type {
  AuthCaptchaResponse,
  OnlineSessionItem,
  PageResult,
  ResultEnvelope,
  SolidApiClient,
} from '../clients/api-client';
import { assertLoginConfigExtOff } from '../core/extension-off-rules';
import {
  assertLoginExtOffUiClean,
  assertProfileExtOffUiClean,
  fillTestIdInput,
  filterPageByPlaceholder,
  navigateMenuOrUrl,
  resolveInputLocator,
  startLoginConfigResponseWait,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';

/**
 * 双轨管理端认证安全与在线会话浏览器适配器：统一封装图形验证码刷新/错误自动重置、防爆破锁定倒计时、
 * 个人改密全端注销以及不透明在线会话句柄列表与强退确认交互。
 *
 * @author Ateng
 * @since 2026-12-01
 */

export interface LoginCredentials {
  username: string;
  password: string;
  tenantCode?: string;
}

const CAPTCHA_REFRESH_SELECTOR: Record<AdminWebVariant, string> = {
  'admin-web': '.at-captcha__image-box',
  'admin-web-vben': '[data-testid="login-captcha-refresh-btn"]',
};

function startCaptchaResponseWait(page: Page): Promise<AuthCaptchaResponse> {
  const respPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/captcha') && resp.request().method() === 'GET',
  );
  return respPromise.then(async (resp) => {
    expect(resp.status()).toBe(200);
    const envelope = (await resp.json()) as ResultEnvelope<AuthCaptchaResponse>;
    expect(envelope.code).toBe(200);
    return envelope.data;
  });
}

async function waitForCaptchaResponse(
  page: Page,
  trigger: () => Promise<unknown>,
): Promise<AuthCaptchaResponse> {
  const captchaPromise = startCaptchaResponseWait(page);
  await trigger();
  return captchaPromise;
}

function assertSessionPayloadSanitized(
  records: OnlineSessionItem[],
  rawTokensToCheck: string[],
): void {
  for (const record of records) {
    expect(record.sessionId).toBeTruthy();
    expect(record.tokenMask).toContain('****');
    expect('tokenValue' in record).toBe(false);
    for (const rawToken of rawTokensToCheck) {
      if (!rawToken) {
        continue;
      }
      expect(record.sessionId).not.toBe(rawToken);
      expect(record.tokenMask).not.toBe(rawToken);
      expect(record.tokenMask).not.toContain(rawToken);
    }
  }
}

/**
 * 执行图形验证码前置开关核验，确保后端当前 `captchaEnabled` 状态与当前用例分层一致。
 *
 * @param api             认证前/已认证 {@link SolidApiClient}
 * @param expectedEnabled 当前测试分层期望的 `captchaEnabled` 开关状态
 * @return 校验完成 Promise
 */
export async function preflightCaptchaMode(
  api: SolidApiClient,
  expectedEnabled: boolean,
): Promise<void> {
  const [preflight, loginConfig] = await Promise.all([api.getAuthCaptcha(), api.getLoginConfig()]);
  if (preflight.enabled !== expectedEnabled) {
    throw new Error(
      `当前后端图形验证码开关 (captchaEnabled=${String(preflight.enabled)}) 与用例要求 (${String(expectedEnabled)}) 不一致，请通过 SOLID_AUTH_CAPTCHA_ENABLED=${String(expectedEnabled)} 启动后端`,
    );
  }
  assertLoginConfigExtOff(loginConfig, {
    expectedCaptchaEnabled: expectedEnabled,
    captchaProbe: preflight,
  });
}

/**
 * 在 `captchaEnabled=true` 运行态下验证双管理端登录页验证码加载、点击刷新（含 DOM `img[src]` 更新）
 * 及提交错误验证码后返回 `101001`、自动刷新图片并清空验证码输入态。
 *
 * @param page    Playwright 页面实例
 * @param variant 目标前端路线
 * @param creds   测试账号凭据（用于触发验证码校验，绝不触发密码错误锁定）
 * @return 已被烧毁的旧验证码键与自动刷新的新验证码键
 */
export async function verifyLoginCaptchaLifecycleThroughUi(
  page: Page,
  variant: AdminWebVariant,
  creds: LoginCredentials,
): Promise<{ burnedCaptchaKey: string; activeCaptchaKey: string }> {
  // 1. 打开登录页并验证 login-config 白名单与图形验证码加载、SVG Base64 载荷及 DOM img[src] 渲染
  const loginConfigPromise = startLoginConfigResponseWait(page, false);
  const initialCaptchaPromise = startCaptchaResponseWait(page);
  await page.goto('/login');
  const [loginConfig, initialCaptcha] = await Promise.all([
    loginConfigPromise,
    initialCaptchaPromise,
  ]);
  assertLoginConfigExtOff(loginConfig, {
    expectedCaptchaEnabled: true,
    captchaProbe: initialCaptcha,
  });
  await assertLoginExtOffUiClean(page);
  expect(initialCaptcha.enabled, `${variant} 专项测试要求开启图形验证码`).toBe(true);
  expect(initialCaptcha.captchaKey).toBeTruthy();
  expect(initialCaptcha.imageBase64).toMatch(/^data:image\/svg\+xml;base64,/);
  expect(initialCaptcha.expireSeconds).toBeGreaterThan(0);

  const captchaInput = await resolveInputLocator(page, 'login-captcha-input');
  const refreshTrigger = page.locator(CAPTCHA_REFRESH_SELECTOR[variant]).first();
  const captchaImg = refreshTrigger.locator('img').first();
  await expect(refreshTrigger).toBeVisible();
  await expect(captchaImg).toBeVisible();
  const initialImgSrc = await captchaImg.getAttribute('src');
  expect(initialImgSrc).toMatch(/^data:image\/svg\+xml;base64,/);

  // 2. 预先填入草稿后点击图片刷新，验证生成新 captchaKey、DOM img[src] 更新并自动清空输入态
  await captchaInput.fill('TEMP');
  const refreshedCaptcha = await waitForCaptchaResponse(page, () => refreshTrigger.click());
  expect(refreshedCaptcha.enabled).toBe(true);
  expect(refreshedCaptcha.captchaKey).toBeTruthy();
  expect(refreshedCaptcha.captchaKey).not.toBe(initialCaptcha.captchaKey);
  expect(refreshedCaptcha.imageBase64).toMatch(/^data:image\/svg\+xml;base64,/);
  await expect(captchaInput).toHaveValue('');
  await expect(captchaImg).not.toHaveAttribute('src', initialImgSrc ?? '');
  const refreshedImgSrc = await captchaImg.getAttribute('src');
  expect(refreshedImgSrc).toMatch(/^data:image\/svg\+xml;base64,/);

  // 3. 提交错误验证码，同时拦截 101001 登录失败响应与自动触发的新验证码请求
  if (refreshedCaptcha.tenantEnabled && creds.tenantCode) {
    await fillTestIdInput(page, 'login-tenant-input', creds.tenantCode);
  }
  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);
  await captchaInput.fill('WRNG');

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
  );
  const autoRefreshPromise = startCaptchaResponseWait(page);
  await page.getByTestId('login-submit-btn').click();

  const [loginResp, autoRefreshData] = await Promise.all([loginRespPromise, autoRefreshPromise]);
  expect([200, 400, 401]).toContain(loginResp.status());
  const loginEnvelope = (await loginResp.json()) as ResultEnvelope<unknown>;
  expect(loginEnvelope.code, `${variant} 提交错误验证码应返回 101001`).toBe(101001);

  expect(autoRefreshData.captchaKey).toBeTruthy();
  expect(autoRefreshData.captchaKey).not.toBe(refreshedCaptcha.captchaKey);
  await expect(captchaImg).not.toHaveAttribute('src', refreshedImgSrc ?? '');

  // 4. 校验错误提示展示、验证码输入框清空且账号输入保留不丢失
  const errorAlert = page.getByTestId('login-error-alert');
  await expect(errorAlert).toBeVisible();
  await expect(errorAlert).toContainText('验证码');
  await expect(captchaInput).toHaveValue('');
  await expect(await resolveInputLocator(page, 'login-username-input')).toHaveValue(creds.username);
  await expect(page).toHaveURL(/\/login/);

  return {
    burnedCaptchaKey: refreshedCaptcha.captchaKey!,
    activeCaptchaKey: autoRefreshData.captchaKey!,
  };
}

/**
 * 在免验证码运行态下通过登录页提交凭据并拦截预期失败响应，验证错误提示内联渲染且停留在 `/login`。
 *
 * @param page  Playwright 页面实例
 * @param creds 提交的登录凭据
 * @return 登录接口 HTTP 状态与完整响应信封
 */
export async function submitLoginExpectingErrorThroughUi<T = unknown>(
  page: Page,
  creds: LoginCredentials,
): Promise<{ status: number; envelope: ResultEnvelope<T> }> {
  if (!page.url().includes('/login')) {
    await waitForLoginConfigResponse(page, () => page.goto('/login'));
    await assertLoginExtOffUiClean(page);
  }

  const tenantInput = page.getByTestId('login-tenant-input');
  if (creds.tenantCode && (await tenantInput.isVisible().catch(() => false))) {
    await fillTestIdInput(page, 'login-tenant-input', creds.tenantCode);
  }
  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
  );
  await page.getByTestId('login-submit-btn').click();

  const loginResp = await loginRespPromise;
  const envelope = (await loginResp.json()) as ResultEnvelope<T>;
  await expect(page.getByTestId('login-error-alert')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
  return { status: loginResp.status(), envelope };
}

/**
 * 校验账号防爆破锁定（`101004`）后的错误警示文案、按钮秒级倒计时禁用态以及切换账号后自动解除锁定。
 *
 * @param page             处于锁定态的登录页实例
 * @param switchToUsername 切换用于解除账号维度倒计时的另一个账号名
 * @return 校验完成 Promise
 */
export async function verifyAccountLockCountdownAndSwitchUnlockThroughUi(
  page: Page,
  switchToUsername: string,
): Promise<void> {
  // 1. 校验锁定警报文案与提交按钮实时 MM:SS 禁用态
  const errorAlert = page.getByTestId('login-error-alert');
  await expect(errorAlert).toBeVisible();
  await expect(errorAlert).toContainText('已锁定');

  const submitBtn = page.getByTestId('login-submit-btn');
  await expect(submitBtn).toBeDisabled();
  await expect(submitBtn).toContainText(/已锁定 \(\d{2}:\d{2}\)/);

  const initialBtnText = (await submitBtn.innerText()).trim();
  await expect
    .poll(async () => (await submitBtn.innerText()).trim(), {
      timeout: 3_500,
      intervals: [300],
      message: '等待登录锁定按钮倒计时秒数递减',
    })
    .not.toBe(initialBtnText);

  // 2. 切换登录账号后，账号维度客户端倒计时立即解除并恢复可提交态
  await fillTestIdInput(page, 'login-username-input', switchToUsername);
  await expect(submitBtn).toBeEnabled();
  await expect(submitBtn).toContainText(/登\s*录/);
  await expect(errorAlert).toHaveCount(0);
}

/**
 * 在个人中心修改密码页签提交强口令变更，验证接口成功与前端自动清空会话并重定向至 `/login`。
 *
 * @param page  已登录目标用户页面
 * @param input 当前旧密码与待修改新强口令
 * @return 改密与跳转收敛完成 Promise
 */
export async function changePasswordThroughUi(
  page: Page,
  input: { oldPassword: string; newPassword: string },
): Promise<void> {
  // 1. 打开个人中心改密页签并等待档案加载完毕
  const profileRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/profile') && resp.request().method() === 'GET',
  );
  await page.goto('/profile?tab=password');
  const profileResp = await profileRespPromise;
  expect(profileResp.status()).toBe(200);
  await expect(page.getByTestId('profile-password-panel')).toBeVisible();
  await assertProfileExtOffUiClean(page);

  // 2. 填写旧密码与新强口令并提交修改
  await fillTestIdInput(page, 'profile-old-password-input', input.oldPassword);
  await fillTestIdInput(page, 'profile-new-password-input', input.newPassword);
  await fillTestIdInput(page, 'profile-confirm-password-input', input.newPassword);

  const updatePwdPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/password') && resp.request().method() === 'PUT',
  );
  const postLogoutConfigPromise = startLoginConfigResponseWait(page);
  await page.getByTestId('profile-password-submit-btn').click();
  const updatePwdResp = await updatePwdPromise;
  expect(updatePwdResp.status()).toBe(200);
  const updatePwdEnvelope = (await updatePwdResp.json()) as ResultEnvelope<unknown>;
  expect(updatePwdEnvelope.code, `修改密码失败: ${updatePwdEnvelope.msg}`).toBe(200);

  // 3. 验证全端注销后前端立即清理登录态跳转回登录页，并等待登录页前置能力配置加载完毕
  await expect(page).toHaveURL(/\/login/);
  await postLogoutConfigPromise;
  await assertLoginExtOffUiClean(page);
  await expect(page.getByTestId('login-submit-btn')).toBeEnabled();
}

/**
 * 打开 `/system/online` 校验不透明会话句柄与令牌掩码（严禁泄漏原始 Token）、自身会话禁用态，
 * 并通过 UI 筛选及二次确认强退指定测试会话。
 *
 * @param page    已登录具备在线会话权限的超管页面
 * @param options 当前操作账号、待强退目标账号与需校验防泄漏的原始明文 Token 集合
 * @return 本会话句柄、被强退目标句柄及首屏在线会话记录
 */
export async function verifyOnlineSessionsAndKickoutThroughUi(
  page: Page,
  options: { selfUsername: string; targetUsername: string; rawTokensToCheck: string[] },
): Promise<{ selfSessionId: string; targetSessionId: string; records: OnlineSessionItem[] }> {
  // 1. 导航至在线会话列表并验证仅下发脱敏 tokenMask 与无状态 sessionId
  const initPagePromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/online/page') && resp.request().method() === 'GET',
  );
  await navigateMenuOrUrl(page, '在线会话', '/system/online');
  const initPageResp = await initPagePromise;
  expect(initPageResp.status()).toBe(200);
  const initEnvelope = (await initPageResp.json()) as ResultEnvelope<PageResult<OnlineSessionItem>>;
  expect(initEnvelope.code).toBe(200);

  const initialRecords = initEnvelope.data.records ?? [];
  expect(initialRecords.length).toBeGreaterThanOrEqual(1);
  assertSessionPayloadSanitized(initialRecords, options.rawTokensToCheck);

  // 若活跃会话超过首屏 10 条，回退按 selfUsername 精确筛选定位当前会话，防止分页边界误判
  let selfRow = initialRecords.find((item) => item.currentSession);
  if (!selfRow) {
    const selfFilteredPage = await filterPageByPlaceholder<PageResult<OnlineSessionItem>>(
      page,
      '请输入登录账号',
      options.selfUsername,
      '/admin/auth/online/page',
    );
    assertSessionPayloadSanitized(selfFilteredPage.records ?? [], options.rawTokensToCheck);
    selfRow = (selfFilteredPage.records ?? []).find((item) => item.currentSession);
  }
  expect(selfRow, '在线会话列表应包含当前自身会话标识').toBeDefined();
  const selfSessionId = selfRow!.sessionId;

  const selfKickBtn = page.getByTestId(`online-kickout-btn-${selfSessionId}`);
  await expect(selfKickBtn).toBeVisible();
  await expect(selfKickBtn).toBeDisabled();

  // 2. 精确检索目标测试账号会话并验证二次确认强退
  const filteredPage = await filterPageByPlaceholder<PageResult<OnlineSessionItem>>(
    page,
    '请输入登录账号',
    options.targetUsername,
    '/admin/auth/online/page',
  );
  assertSessionPayloadSanitized(filteredPage.records ?? [], options.rawTokensToCheck);
  const targetRow = filteredPage.records.find(
    (item) => item.username === options.targetUsername && !item.currentSession,
  );
  expect(targetRow, `在线会话列表应命中目标会话 ${options.targetUsername}`).toBeDefined();
  const targetSessionId = targetRow!.sessionId;

  const targetKickBtn = page.getByTestId(`online-kickout-btn-${targetSessionId}`);
  await expect(targetKickBtn).toBeEnabled();
  await targetKickBtn.click();

  await expect(page.getByText(`确认将账号【${options.targetUsername}】`)).toBeVisible();

  const kickoutRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes('/admin/auth/online/') && resp.request().method() === 'DELETE',
  );
  await page.getByRole('button', { name: '确认强退' }).last().click();

  const kickoutResp = await kickoutRespPromise;
  expect(kickoutResp.status()).toBe(200);
  const kickoutEnvelope = (await kickoutResp.json()) as ResultEnvelope<unknown>;
  expect(kickoutEnvelope.code, `强退在线会话失败: ${kickoutEnvelope.msg}`).toBe(200);

  return {
    selfSessionId,
    targetSessionId,
    records: initialRecords,
  };
}

/**
 * 在双轨管理端 `/system/online` 按账号与 `loginDevice=DESKTOP` 筛选在线会话，
 * 校验接口透传 `loginDevice=DESKTOP`、页面展示「桌面工作台」标签，并在展开默认隐藏的「终端指纹」列后断言目标 `deviceId` 可见。
 *
 * @param page    已登录具备在线会话权限的管理端页面
 * @param variant 目标管理端形态（`admin-web` 或 `admin-web-vben`）
 * @param options 待筛选的测试账号、预期设备指纹与可选会话句柄
 * @return 筛选后命中的桌面在线会话记录
 */
export async function verifyOnlineSessionDeviceFilterThroughUi(
  page: Page,
  variant: AdminWebVariant,
  options: {
    username: string;
    expectedDeviceId: string;
    expectedSessionId?: string;
    rawTokensToCheck?: string[];
  },
): Promise<OnlineSessionItem> {
  // 1. 导航至 /system/online 等待首屏会话列表加载完毕
  const initPagePromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/online/page') && resp.request().method() === 'GET',
  );
  await navigateMenuOrUrl(page, '在线会话', '/system/online');
  expect((await initPagePromise).status()).toBe(200);
  await expect(page.getByTestId('online-session-page')).toBeVisible({ timeout: 15_000 });

  // 2. 填入测试账号并从登录终端下拉框选择「桌面工作台」（value = DESKTOP）
  await fillTestIdInput(page, 'online-query-username', options.username);
  const deviceSelect = page.getByTestId('online-query-device');
  await expect(deviceSelect).toBeVisible();
  await deviceSelect.click();
  if (variant === 'admin-web') {
    await page
      .locator('.el-select-dropdown__item:visible')
      .filter({ hasText: '桌面工作台' })
      .first()
      .click();
  } else {
    await page
      .locator('.ant-select-item-option')
      .filter({ hasText: '桌面工作台' })
      .first()
      .click();
  }

  // 3. 点击查询并断言 GET /admin/auth/online/page 携带 loginDevice=DESKTOP 且返回目标桌面会话与 deviceId
  const filteredRespPromise = page.waitForResponse((resp) => {
    if (!resp.url().includes('/admin/auth/online/page') || resp.request().method() !== 'GET') {
      return false;
    }
    try {
      const sp = new URL(resp.url()).searchParams;
      return sp.get('loginDevice') === 'DESKTOP' && sp.get('username') === options.username;
    } catch {
      return false;
    }
  });
  await page
    .locator('main')
    .getByRole('button', { name: /^(?:查\s*询|搜\s*索)$/ })
    .first()
    .click();

  const filteredResp = await filteredRespPromise;
  expect(filteredResp.status()).toBe(200);
  const envelope = (await filteredResp.json()) as ResultEnvelope<PageResult<OnlineSessionItem>>;
  expect(envelope.code, `按 DESKTOP 筛选在线会话失败: ${envelope.msg}`).toBe(200);

  const records = envelope.data.records ?? [];
  if (options.rawTokensToCheck && options.rawTokensToCheck.length > 0) {
    assertSessionPayloadSanitized(records, options.rawTokensToCheck);
  }
  const matched = records.find(
    (item) =>
      item.username === options.username &&
      item.loginDevice === 'DESKTOP' &&
      item.deviceId === options.expectedDeviceId &&
      (!options.expectedSessionId || item.sessionId === options.expectedSessionId),
  );
  expect(
    matched,
    `${variant} 在线会话按 DESKTOP 筛选应命中 ${options.username} / ${options.expectedDeviceId}`,
  ).toBeDefined();

  // 4. 校验表格可见「桌面工作台」终端标签，并展开默认隐藏的「终端指纹」列核验 deviceId 可见
  const tableRegion = page.getByTestId('online-session-page');
  await expect(tableRegion.getByText('桌面工作台').first()).toBeVisible({ timeout: 10_000 });

  if (variant === 'admin-web') {
    const colSettingBtn = page.locator('.at-table__tool-btn[aria-label="列设置"]').first();
    if (await colSettingBtn.isVisible().catch(() => false)) {
      await colSettingBtn.click();
      const deviceIdItem = page
        .locator('.at-table-column-setting__item')
        .filter({ hasText: '终端指纹' })
        .first();
      if (await deviceIdItem.isVisible().catch(() => false)) {
        const checkbox = deviceIdItem.locator('input[type="checkbox"]').first();
        if (!(await checkbox.isChecked().catch(() => true))) {
          const checkboxLabel = deviceIdItem.locator('label.el-checkbox, .el-checkbox').first();
          if (await checkboxLabel.isVisible().catch(() => false)) {
            await checkboxLabel.click();
          } else {
            await checkbox.click({ force: true });
          }
        }
        await expect(tableRegion.getByText(options.expectedDeviceId).first()).toBeVisible({
          timeout: 10_000,
        });
      }
      await page.keyboard.press('Escape').catch(() => {});
    }
  } else {
    // VBen 端：通过 VxeGrid 自定义列工具按钮打开弹窗并勾选「终端指纹」列
    const vxeCustomBtn = tableRegion
      .locator('.vxe-custom--wrapper button, button[title*="列"], button[title*="自定义"]')
      .first();
    if (await vxeCustomBtn.isVisible().catch(() => false)) {
      await vxeCustomBtn.click();
      const optionItem = page
        .locator('.vxe-table-custom-popup--body, .vxe-custom--option-wrapper')
        .getByText('终端指纹')
        .first();
      if (await optionItem.isVisible().catch(() => false)) {
        await optionItem.click();
        const confirmBtn = page
          .locator('.vxe-table-custom-popup--footer, .vxe-custom--footer')
          .getByRole('button', { name: /确\s*定|确\s*认/ })
          .first();
        if (await confirmBtn.isVisible().catch(() => false)) {
          await confirmBtn.click();
        }
        await expect(tableRegion.getByText(options.expectedDeviceId).first()).toBeVisible({
          timeout: 10_000,
        });
      } else {
        await page.keyboard.press('Escape').catch(() => {});
      }
    }
  }

  return matched!;
}
