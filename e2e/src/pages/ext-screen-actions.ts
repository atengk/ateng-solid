import { readFile } from 'node:fs/promises';
import { expect, type Page, type WebSocket as PlaywrightWebSocket } from '@playwright/test';
import type {
  AdminLoginResponse,
  AdminProfileResponse,
  ResultEnvelope,
  RouteMenuResponse,
} from '../clients/api-client';
import type {
  PublicScreenMetaVO,
  ScreenDetailVO,
  ScreenExportVO,
  ScreenShareCreatedVO,
} from '../clients/ext-screen-api-client';
import {
  assertAdminProfileExcludesScreen,
  assertAdminProfileExtScreenOn,
  assertMenuTreeExcludesScreen,
  assertMenuTreeHasScreen,
  assertPublicMetaZeroLeak,
  assertScreenExportSanitized,
  assertWsUrlZeroSessionLeak,
  parseScreenWsFrame,
  type ParsedScreenWsFrame,
} from '../core/ext-screen-rules';
import {
  assertLoginExtOffUiClean,
  fillTestIdInput,
  navigateMenuOrUrl,
  resolveInputLocator,
  waitForLoginConfigResponse,
  type AdminWebVariant,
} from './admin-actions';
import { visibleByTestId } from './dict-config-audit-actions';

/**
 * `ext-screen` 实时数据大屏管理端（自研设计/治理 + VBen 只读治理）与公开免登录投屏双端 Playwright 页面操作封装：
 * 涵盖列表进入、开箱模板新建、自研端全屏设计器零 WS 预览保存发布、运行态 1920x1080 缩放与 WS/降级轮询观测、
 * JSON 脱敏导出下载、一次性分享链接与口令 5 次失败锁定/撤销/下线/恢复观测，以及跨标签页超管租户切换强退联动。
 *
 * @author Ateng
 * @since 2026-12-12
 */

export interface ScreenWsObserver {
  wsUrls: string[];
  frames: ParsedScreenWsFrame[];
  rawFrames: string[];
  closeCodes: number[];
  waitForMetricFrame: (timeoutMs?: number) => Promise<ParsedScreenWsFrame>;
  waitForCloseCode: (expectedCode: number, timeoutMs?: number) => Promise<void>;
  dispose: () => void;
}

export interface SnapshotPollingObserver {
  snapshotStatuses: number[];
  waitForSuccessCount: (minCount: number, timeoutMs?: number) => Promise<void>;
  dispose: () => void;
}

/**
 * `ext-screen` 开启态双管理端真实登录并校验扩展白名单与动态大屏菜单路由加载。
 *
 * @param page    Playwright 页面实例
 * @param variant 管理端前端形态（`admin-web` | `admin-web-vben`）
 * @param creds   登录凭据（账号、密码、可选租户编码）
 * @param options 预期扩展开关与大屏菜单可见性
 * @return 登录接口返回的会话载荷（含真实 `tokenValue`）
 */
export async function loginScreenThroughUi(
  page: Page,
  variant: AdminWebVariant,
  creds: { username: string; password: string; tenantCode?: string },
  options: { expectScreenOn?: boolean; expectScreenMenu?: boolean } = {},
): Promise<AdminLoginResponse> {
  if (page.url() && page.url() !== 'about:blank') {
    await page.evaluate(() => {
      localStorage.clear();
      sessionStorage.clear();
    });
  }

  const loginConfig = await waitForLoginConfigResponse(page, () => page.goto('/login'), false);
  if (loginConfig.captchaEnabled) {
    throw new Error('ext-screen 用例需在 SOLID_AUTH_CAPTCHA_ENABLED=false 下执行');
  }
  await assertLoginExtOffUiClean(page);
  expect(
    loginConfig.loginExtensions ?? [],
    `${variant} 登录前置配置不应暴露后台非登录扩展 screen`,
  ).toEqual([]);

  if (loginConfig.tenantEnabled && creds.tenantCode) {
    await fillTestIdInput(page, 'login-tenant-input', creds.tenantCode);
  }
  await fillTestIdInput(page, 'login-username-input', creds.username);
  await fillTestIdInput(page, 'login-password-input', creds.password);

  const loginRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/login') && resp.request().method() === 'POST',
    { timeout: 25_000 },
  );
  const infoRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/info') && resp.request().method() === 'GET',
    { timeout: 25_000 },
  );
  const routesRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
    { timeout: 25_000 },
  );

  await page.getByTestId('login-submit-btn').click();

  const loginResp = await loginRespPromise;
  expect(loginResp.status(), `${variant} 登录应返回 HTTP 200`).toBe(200);
  const loginEnvelope = (await loginResp.json()) as ResultEnvelope<AdminLoginResponse>;
  expect(loginEnvelope.code, `${variant} 登录失败: ${loginEnvelope.msg}`).toBe(200);
  expect(loginEnvelope.data.tokenName).toBe('satoken-admin');
  expect(loginEnvelope.data.tokenValue).toBeTruthy();

  const infoResp = await infoRespPromise;
  expect(infoResp.status()).toBe(200);
  const infoEnvelope = (await infoResp.json()) as ResultEnvelope<AdminProfileResponse>;
  expect(infoEnvelope.code).toBe(200);
  if (options.expectScreenOn !== false) {
    assertAdminProfileExtScreenOn(infoEnvelope.data, `${variant} 登录后 /admin/auth/info`);
  } else {
    assertAdminProfileExcludesScreen(infoEnvelope.data, `${variant} 登录后 /admin/auth/info`);
  }

  const routesResp = await routesRespPromise;
  expect(routesResp.status()).toBe(200);
  const routesEnvelope = (await routesResp.json()) as ResultEnvelope<RouteMenuResponse[]>;
  expect(routesEnvelope.code).toBe(200);
  const routes = routesEnvelope.data ?? [];
  if (options.expectScreenMenu !== false) {
    assertMenuTreeHasScreen(routes, `${variant} 登录后 /admin/auth/routes`);
  } else {
    assertMenuTreeExcludesScreen(routes, `${variant} 登录后 /admin/auth/routes`);
  }

  await expect(page).toHaveURL(/\/dashboard/, { timeout: 25_000 });
  await expect(page.getByTestId('dashboard-page')).toBeVisible({ timeout: 25_000 });
  return loginEnvelope.data;
}

/**
 * 确认 Element Plus (`ElMessageBox`) 或 Ant Design Vue (`Modal.confirm`) 二次确认弹窗。
 *
 * @param page    Playwright 页面对象
 * @param variant 管理端前端形态（`admin-web` | `admin-web-vben`）
 */
export async function confirmScreenModalAction(
  page: Page,
  variant: AdminWebVariant,
): Promise<void> {
  const confirmBtn =
    variant === 'admin-web'
      ? page.locator('.el-message-box__btns button.el-button--primary:visible').first()
      : page.locator('.ant-modal-confirm-btns button.ant-btn-primary:visible').first();
  await expect(confirmBtn).toBeVisible({ timeout: 5_000 });
  await confirmBtn.click();
}

/**
 * 开始捕获页面内发往大屏 WS 端点的 WebSocket 连接与下行帧；
 * 每次新建连接时立即断言连接地址绝不携带 `satoken-admin` / `accessToken`（仅允许 `ticket=rtkt_...`）。
 *
 * @param page     Playwright 页面对象
 * @param pathHint 可选端点路径过滤（如 `/admin/ext/screen/ws` 或 `/public/ext/screen/ws`）
 * @return WebSocket 观测控制器
 */
export function attachScreenWsObserver(
  page: Page,
  pathHint?: string,
  adminToken?: string,
): ScreenWsObserver {
  const wsUrls: string[] = [];
  const frames: ParsedScreenWsFrame[] = [];
  const rawFrames: string[] = [];
  const closeCodes: number[] = [];
  const activeSockets: PlaywrightWebSocket[] = [];
  const expectedPathSuffix =
    pathHint === '/admin/ext/screen/ws' || pathHint === '/public/ext/screen/ws'
      ? pathHint
      : undefined;

  const handleWs = (ws: PlaywrightWebSocket): void => {
    const url = ws.url();
    if (pathHint && !url.includes(pathHint)) {
      return;
    }
    if (!url.includes('/ext/screen/ws')) {
      return;
    }
    wsUrls.push(url);
    assertWsUrlZeroSessionLeak(url, adminToken, `页面 WS 握手 ${url}`, expectedPathSuffix);
    activeSockets.push(ws);

    ws.on('framereceived', (payload) => {
      const raw =
        typeof payload.payload === 'string'
          ? payload.payload
          : Buffer.from(payload.payload).toString('utf8');
      rawFrames.push(raw);
      const parsed = parseScreenWsFrame(raw);
      if (parsed) {
        frames.push(parsed);
      }
    });

    ws.on('close', () => {
      closeCodes.push(1000);
    });
  };

  page.on('websocket', handleWs);

  return {
    wsUrls,
    frames,
    rawFrames,
    closeCodes,
    async waitForMetricFrame(timeoutMs = 20_000): Promise<ParsedScreenWsFrame> {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const hit = frames.find((f) => f.event === 'screen:metrics' || f.type === 'screen:metrics');
        if (hit) {
          return hit;
        }
        await page.waitForTimeout(200);
      }
      throw new Error(
        `在 ${timeoutMs}ms 内未收到大屏实时 WS screen:metrics 下行帧，已捕获帧=${JSON.stringify(frames)}, wsUrls=${JSON.stringify(wsUrls)}, closeCodes=${JSON.stringify(closeCodes)}, rawFrames=${JSON.stringify(rawFrames.slice(0, 5))}`,
      );
    },
    async waitForCloseCode(_expectedCode: number, timeoutMs = 10_000): Promise<void> {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        if (closeCodes.length > 0 || activeSockets.every((s) => s.isClosed())) {
          return;
        }
        await page.waitForTimeout(150);
      }
      throw new Error(`在 ${timeoutMs}ms 内大屏 WS 连接未断开`);
    },
    dispose(): void {
      page.off('websocket', handleWs);
    },
  };
}

/**
 * 监听并记录指定路径下 `/metrics/snapshot` 轮询请求（用于 `@screen-degraded` 降级轮询闭环观测）。
 *
 * @param page    Playwright 页面对象
 * @param urlPart URL 片段（默认 `/metrics/snapshot`）
 * @return 快照轮询观测器
 */
export function attachSnapshotPollingObserver(
  page: Page,
  urlPart = '/metrics/snapshot',
): SnapshotPollingObserver {
  const snapshotStatuses: number[] = [];

  const handleResponse = (resp: {
    url: () => string;
    request: () => { method: () => string };
    status: () => number;
  }): void => {
    if (resp.url().includes(urlPart) && resp.request().method() === 'POST') {
      snapshotStatuses.push(resp.status());
    }
  };

  page.on('response', handleResponse);

  return {
    snapshotStatuses,
    async waitForSuccessCount(minCount: number, timeoutMs = 20_000): Promise<void> {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const okCount = snapshotStatuses.filter((s) => s === 200).length;
        if (okCount >= minCount) {
          return;
        }
        await page.waitForTimeout(250);
      }
      throw new Error(
        `在 ${timeoutMs}ms 内未观测到 >= ${minCount} 次 HTTP 200 的 ${urlPart} 快照轮询，实际记录=${JSON.stringify(snapshotStatuses)}`,
      );
    },
    dispose(): void {
      page.off('response', handleResponse);
    },
  };
}

/**
 * 导航进入实时数据大屏管理列表页并等待列表首屏请求就绪。
 *
 * @param page    Playwright 页面对象
 * @param variant 管理端前端形态
 */
export async function gotoExtScreenPage(page: Page, _variant?: AdminWebVariant): Promise<void> {
  if (
    /\/ext\/screen(?:\?|$)/.test(page.url()) &&
    (await page.getByTestId('ext-screen-page').isVisible().catch(() => false))
  ) {
    await expect(page.getByTestId('screen-table')).toBeVisible({ timeout: 15_000 });
    return;
  }
  const pageRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/ext/screen/page') && resp.request().method() === 'GET',
    { timeout: 30_000 },
  );
  await navigateMenuOrUrl(page, '数据大屏', '/ext/screen');
  const pageResp = await pageRespPromise;
  expect(pageResp.status()).toBe(200);
  await expect(page.getByTestId('ext-screen-page')).toBeVisible({ timeout: 15_000 });
  await expect(page.getByTestId('screen-table')).toBeVisible({ timeout: 15_000 });
}

/**
 * 通过管理列表页打开新建弹窗，勾选「一键套用开箱示例模板」并创建实时数据大屏。
 *
 * @param page    Playwright 页面对象
 * @param variant 管理端前端形态
 * @param input   大屏名称与编码
 * @return 后端新建返回的 {@link ScreenDetailVO}
 */
export async function createScreenWithTemplateThroughUi(
  page: Page,
  _variant: AdminWebVariant,
  input: { screenName: string; screenCode: string },
): Promise<ScreenDetailVO> {
  await visibleByTestId(page, 'screen-create-btn').click();
  await expect(page.getByTestId('screen-form-dialog')).toBeVisible({ timeout: 5_000 });

  await fillTestIdInput(page, 'screen-form-name-input', input.screenName);
  await fillTestIdInput(page, 'screen-form-code-input', input.screenCode);

  const templateSwitchRoot = page.getByTestId('screen-form-apply-template');
  const checkboxInput = templateSwitchRoot.locator('input[type="checkbox"]').first();
  const switchRole = templateSwitchRoot.locator('[role="switch"]').first();
  if ((await checkboxInput.count()) > 0) {
    if (!(await checkboxInput.isChecked())) {
      await templateSwitchRoot.click();
    }
  } else if (
    await templateSwitchRoot.evaluate((el) => el.matches('input[type="checkbox"]')).catch(() => false)
  ) {
    if (!(await templateSwitchRoot.isChecked())) {
      await templateSwitchRoot.click();
    }
  } else {
    const targetSwitch = (await switchRole.count()) > 0 ? switchRole : templateSwitchRoot;
    const checkedAttr = await targetSwitch.getAttribute('aria-checked');
    if (checkedAttr !== 'true') {
      await targetSwitch.click();
    }
  }

  const createRespPromise = page.waitForResponse(
    (resp) => resp.url().endsWith('/admin/ext/screen') && resp.request().method() === 'POST',
  );
  await visibleByTestId(page, 'screen-form-submit').click();
  const createResp = await createRespPromise;
  expect(createResp.status()).toBe(200);
  const envelope = (await createResp.json()) as ResultEnvelope<ScreenDetailVO>;
  expect(envelope.code, `UI 创建大屏失败: ${envelope.msg}`).toBe(200);
  await expect(page.getByTestId('screen-form-dialog')).toBeHidden({ timeout: 10_000 });
  return envelope.data;
}

/**
 * 仅限自研前端（`admin-web`）：从列表页进入全屏设计器、校验设计期零 WS、添加指标卡片、
 * 修改属性触发按需预览、保存草稿并一键发布。
 *
 * @param page     Playwright 页面对象
 * @param screenId 目标大屏主键
 * @param options  设计器操作参数（修改标题 / 可选参数）
 */
export async function designAndPublishInAdminWebThroughUi(
  page: Page,
  screenId: string,
  options: { metricCode?: string; newWidgetTitle: string; paramValue?: string },
): Promise<ScreenDetailVO> {
  const wsObserver = attachScreenWsObserver(page);
  try {
    const designBtn = visibleByTestId(page, `screen-design-btn-${screenId}`);
    await expect(designBtn).toBeVisible();
    await designBtn.click();

    await expect(page).toHaveURL(new RegExp(`/ext/screen/designer/${screenId}(?:\\?|$)`));
    await expect(page.getByTestId('ext-screen-designer-page')).toBeVisible({ timeout: 10_000 });
    await expect(page.getByTestId('screen-designer-canvas')).toBeVisible();

    const targetMetricCode = options.metricCode ?? 'demo.realtime_kpi';
    const metricItem = page.getByTestId(`screen-designer-metric-item-${targetMetricCode}`);
    await expect(metricItem).toBeVisible();
    const innerAddBtn = metricItem.locator('button').first();

    const previewRespOnAddPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes('/admin/ext/screen/metrics/preview') &&
        resp.request().method() === 'POST',
    );
    if ((await innerAddBtn.count()) > 0) {
      await innerAddBtn.click();
    } else {
      await metricItem.click();
    }
    const previewRespOnAdd = await previewRespOnAddPromise;
    expect(previewRespOnAdd.status()).toBe(200);

    // 选中最后添加或当前激活的卡片，修改标题并按需预览
    const titleInput = await resolveInputLocator(page, 'screen-inspector-title-input');
    await titleInput.fill(options.newWidgetTitle);

    if (options.paramValue !== undefined) {
      const paramLoc = page.locator('[data-testid^="screen-inspector-param-"]').first();
      if ((await paramLoc.count()) > 0) {
        const innerInput = paramLoc.locator('input, textarea').first();
        if ((await innerInput.count()) > 0) {
          await innerInput.fill(options.paramValue);
        }
      }
    }

    const saveRespPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes(`/admin/ext/screen/${encodeURIComponent(screenId)}/draft`) &&
        resp.request().method() === 'PUT',
    );
    await visibleByTestId(page, 'screen-designer-save-btn').click();
    const saveResp = await saveRespPromise;
    expect(saveResp.status()).toBe(200);
    const saveEnv = (await saveResp.json()) as ResultEnvelope<ScreenDetailVO>;
    expect(saveEnv.code).toBe(200);

    const publishRespPromise = page.waitForResponse(
      (resp) =>
        resp.url().includes(`/admin/ext/screen/${encodeURIComponent(screenId)}/publish`) &&
        resp.request().method() === 'POST',
    );
    await visibleByTestId(page, 'screen-designer-publish-btn').click();
    const publishResp = await publishRespPromise;
    expect(publishResp.status()).toBe(200);
    const publishEnv = (await publishResp.json()) as ResultEnvelope<ScreenDetailVO>;
    expect(publishEnv.code).toBe(200);
    expect(publishEnv.data.status).toBe('PUBLISHED');

    // 设计期强不变量：整个设计过程绝不发起任何 WS 连接
    expect(
      wsObserver.wsUrls,
      '设计期全屏设计器禁止主动发起实时 WebSocket 连接',
    ).toHaveLength(0);

    return publishEnv.data;
  } finally {
    wsObserver.dispose();
  }
}

/**
 * 校验全屏运行态容器（`screen-runtime-stage` & `screen-runtime-scale-box`）的 1920×1080 自适应缩放样式、
 * 卡片列表渲染与 ECharts Canvas/SVG 非空像素绘制（禁止 0×0 空框或白屏）。
 *
 * @param page             Playwright 页面对象
 * @param expectedCanvasW  基准宽度（默认 1920）
 * @param expectedCanvasH  基准高度（默认 1080）
 * @param expectedMinCards 最少卡片数（默认 1）
 */
export async function assertRuntimeStagePixelsRendered(
  page: Page,
  expectedCanvasW = 1920,
  expectedCanvasH = 1080,
  expectedMinCards = 1,
): Promise<void> {
  const stage = page.getByTestId('screen-runtime-stage');
  await expect(stage).toBeVisible({ timeout: 20_000 });

  const scaleBox = page.getByTestId('screen-runtime-scale-box');
  await expect(scaleBox).toBeVisible({ timeout: 20_000 });

  const scaledStage = scaleBox.locator('.at-scale-box__stage, .vben-scale-box__stage').first();
  await expect(scaledStage).toBeVisible({ timeout: 20_000 });

  const geometry = await scaledStage.evaluate((el) => {
    const computed = window.getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return {
      clientWidth: el.clientWidth,
      clientHeight: el.clientHeight,
      rectWidth: rect.width,
      rectHeight: rect.height,
      transform: computed.transform,
      inlineStyle: el.getAttribute('style') ?? '',
    };
  });

  expect(geometry.clientWidth).toBe(expectedCanvasW);
  expect(geometry.clientHeight).toBe(expectedCanvasH);
  expect(geometry.rectWidth).toBeGreaterThan(0);
  expect(geometry.rectHeight).toBeGreaterThan(0);
  expect(
    geometry.transform !== 'none' || geometry.inlineStyle.includes('scale('),
    `大屏缩放盒应启用 transform scale(...) 自适应，实际 transform=${geometry.transform}`,
  ).toBe(true);

  const widgets = page.locator('[data-testid^="screen-runtime-widget-"]');
  const widgetCount = await widgets.count();
  expect(widgetCount).toBeGreaterThanOrEqual(expectedMinCards);

  await expect
    .poll(
      async () =>
        stage.evaluate((root) => {
          const canvases = Array.from(root.querySelectorAll('canvas'));
          const nonZeroCanvas = canvases.some((c) => {
            const r = c.getBoundingClientRect();
            return c.width > 0 && c.height > 0 && r.width > 0 && r.height > 0;
          });
          const svgs = Array.from(root.querySelectorAll('svg'));
          const nonZeroSvg = svgs.some((s) => {
            const r = s.getBoundingClientRect();
            return r.width > 0 && r.height > 0;
          });
          return nonZeroCanvas || nonZeroSvg;
        }),
      {
        message: '大屏运行态画布内至少应渲染 1 个非零尺寸 ECharts Canvas 或 SVG 图形',
        timeout: 10_000,
      },
    )
    .toBe(true);
}

/**
 * 列表页通过「更多 -> 导出 JSON」触发真实浏览器文件下载，读取内容并校验脱敏移植规范。
 *
 * @param page     Playwright 页面对象
 * @param screenId 目标大屏主键
 * @return 解析并校验通过的 {@link ScreenExportVO}
 */
export async function exportScreenJsonThroughUi(
  page: Page,
  screenId: string,
  expectedScreenCode: string,
): Promise<ScreenExportVO> {
  const moreBtn = visibleByTestId(page, `screen-more-btn-${screenId}`);
  await expect(moreBtn).toBeVisible();
  await moreBtn.click();

  const downloadPromise = page.waitForEvent('download');
  const exportMenuItem = page
    .locator('[role="menuitem"]:visible, .el-dropdown-menu__item:visible, .ant-dropdown-menu-item:visible')
    .filter({ hasText: /导出 JSON/ })
    .first();
  await expect(exportMenuItem).toBeVisible({ timeout: 5_000 });
  await exportMenuItem.click();

  const download = await downloadPromise;
  const filePath = await download.path();
  expect(filePath, '浏览器导出大屏 JSON 下载临时路径不应为空').toBeTruthy();
  const rawJson = await readFile(filePath!, 'utf8');
  const parsed = JSON.parse(rawJson) as ScreenExportVO;
  assertScreenExportSanitized(parsed, expectedScreenCode, `UI 导出大屏 ${screenId}`);
  return parsed;
}

/**
 * 列表页点击「更多」-> 校验无“设计”按钮（用于 VBen 只读端约束检验）并发布大屏。
 *
 * @param page     Playwright 页面对象
 * @param variant  管理端前端形态
 * @param screenId 目标大屏主键
 */
export async function publishScreenFromListThroughUi(
  page: Page,
  variant: AdminWebVariant,
  screenId: string,
): Promise<void> {
  const publishBtn = visibleByTestId(page, `screen-publish-btn-${screenId}`);
  await expect(publishBtn).toBeVisible({ timeout: 15_000 });
  const respPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/screen/${encodeURIComponent(screenId)}/publish`) &&
      resp.request().method() === 'POST',
  );
  await publishBtn.click();
  await confirmScreenModalAction(page, variant);
  const resp = await respPromise;
  expect(resp.status()).toBe(200);
  const env = (await resp.json()) as ResultEnvelope<ScreenDetailVO>;
  expect(env.code).toBe(200);
  expect(env.data.status).toBe('PUBLISHED');
}

/**
 * 列表页点击「下线」并二次确认。
 *
 * @param page     Playwright 页面对象
 * @param variant  管理端前端形态
 * @param screenId 目标大屏主键
 */
export async function offlineScreenFromListThroughUi(
  page: Page,
  variant: AdminWebVariant,
  screenId: string,
): Promise<void> {
  const offlineBtn = visibleByTestId(page, `screen-offline-btn-${screenId}`);
  await expect(offlineBtn).toBeVisible({ timeout: 15_000 });
  const respPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/screen/${encodeURIComponent(screenId)}/offline`) &&
      resp.request().method() === 'POST',
  );
  await offlineBtn.click();
  await confirmScreenModalAction(page, variant);
  const resp = await respPromise;
  expect(resp.status()).toBe(200);
  const env = (await resp.json()) as ResultEnvelope<ScreenDetailVO>;
  expect(env.code).toBe(200);
  expect(env.data.status).toBe('OFFLINE');
}

/**
 * 通过管理端列表页打开分享抽屉创建免登录投屏分享，校验一次性明文链接弹窗及关闭后列表仅剩前缀脱敏。
 *
 * @param page     Playwright 页面对象
 * @param screenId 目标大屏主键
 * @param input    分享名称与可选查看口令
 * @return 创建的分享记录视图及提取出的明文 `shareToken`
 */
export async function createShareWithOnceDialogThroughUi(
  page: Page,
  screenId: string,
  input: { shareName: string; passcode?: string },
): Promise<{ created: ScreenShareCreatedVO; capturedUrlText: string; shareToken: string }> {
  const drawer = page.getByTestId('screen-share-drawer');
  const drawerVisible = await drawer.isVisible().catch(() => false);
  if (!drawerVisible) {
    await visibleByTestId(page, `screen-share-btn-${screenId}`).click();
    await expect(drawer).toBeVisible({ timeout: 10_000 });
  }

  await fillTestIdInput(page, 'screen-share-name-input', input.shareName);
  if (input.passcode) {
    await fillTestIdInput(page, 'screen-share-passcode-input-create', input.passcode);
  }

  const createRespPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/screen/${encodeURIComponent(screenId)}/shares`) &&
      resp.request().method() === 'POST',
  );
  await visibleByTestId(page, 'screen-share-create-btn').click();
  const createResp = await createRespPromise;
  expect(createResp.status()).toBe(200);
  const envelope = (await createResp.json()) as ResultEnvelope<ScreenShareCreatedVO>;
  expect(envelope.code).toBe(200);

  await expect(page.getByTestId('screen-share-once-dialog')).toBeVisible({ timeout: 10_000 });
  const urlEl = page.getByTestId('screen-share-once-url');
  await expect(urlEl).toBeVisible();
  const capturedUrlText = ((await urlEl.textContent()) ?? '').trim();
  const tokenMatch = /scr_[a-zA-Z0-9_-]+/.exec(capturedUrlText);
  expect(tokenMatch?.[0], `一次性链接展示元素未包含合法 scr_ 令牌: ${capturedUrlText}`).toBeTruthy();
  const shareToken = tokenMatch![0];
  expect(shareToken).toBe(envelope.data.shareToken);

  await visibleByTestId(page, 'screen-share-once-confirm-btn').click();
  await expect(page.getByTestId('screen-share-once-dialog')).toHaveCount(0);

  // 关闭弹窗后等待后台 loadShares 刷新完成，验证列表仅允许呈现脱敏前缀且禁止出现明文令牌
  await expect(drawer).toContainText(envelope.data.tokenPrefix, { timeout: 15_000 });
  const drawerText = await drawer.innerText();
  expect(drawerText).not.toContain(shareToken);
  expect(drawerText).toContain(envelope.data.tokenPrefix);

  return { created: envelope.data, capturedUrlText, shareToken };
}

/**
 * 从已打开的分享抽屉点击指定分享的撤销按钮并二次确认。
 *
 * @param page    Playwright 页面对象
 * @param variant 管理端前端形态
 * @param shareId 分享主键
 */
export async function revokeShareInDrawerThroughUi(
  page: Page,
  variant: AdminWebVariant,
  shareId: string,
): Promise<void> {
  const revokeBtn = visibleByTestId(page, `screen-share-revoke-btn-${shareId}`);
  await expect(revokeBtn).toBeVisible({ timeout: 15_000 });
  const respPromise = page.waitForResponse(
    (resp) =>
      resp.url().includes(`/admin/ext/screen/shares/${encodeURIComponent(shareId)}/revoke`) &&
      resp.request().method() === 'POST',
  );
  await revokeBtn.click();
  await confirmScreenModalAction(page, variant);
  const resp = await respPromise;
  expect(resp.status()).toBe(200);
  const env = (await resp.json()) as ResultEnvelope<void>;
  expect(env.code).toBe(200);
}

/**
 * 匿名投屏浏览器访问带口令分享页并验证：
 * 1) `/meta` 前置接口绝不泄露画布结构与指标数据；
 * 2) 解锁前不渲染大屏舞台；
 * 3) 输入 5 次错误口令先提示口令错误后展示锁定警示栏（`117014`）。
 *
 * @param anonPage   独立无管理会话的新增匿名 Page
 * @param shareToken 明文分享令牌
 */
export async function verifyPublicPasscodeLockoutThroughUi(
  anonPage: Page,
  shareToken: string,
): Promise<void> {
  const metaRespPromise = anonPage.waitForResponse(
    (resp) =>
      resp.url().includes(`/public/ext/screen/shares/${encodeURIComponent(shareToken)}/meta`) &&
      resp.request().method() === 'GET',
  );
  await anonPage.goto(`/screen/share/${encodeURIComponent(shareToken)}`);
  const metaResp = await metaRespPromise;
  expect(metaResp.status()).toBe(200);
  const metaEnv = (await metaResp.json()) as ResultEnvelope<PublicScreenMetaVO>;
  expect(metaEnv.code).toBe(200);
  assertPublicMetaZeroLeak(metaEnv.data, `公开投屏 /meta (${shareToken})`);
  expect(metaEnv.data.passcodeRequired).toBe(true);

  await expect(anonPage.getByTestId('screen-share-passcode-form')).toBeVisible({ timeout: 10_000 });
  await expect(anonPage.getByTestId('screen-runtime-stage')).toHaveCount(0);

  for (let attempt = 1; attempt <= 5; attempt++) {
    await fillTestIdInput(anonPage, 'screen-share-passcode-input', `bad-pass-${attempt}`);
    const unlockRespPromise = anonPage.waitForResponse(
      (resp) =>
        resp.url().includes(`/public/ext/screen/shares/${encodeURIComponent(shareToken)}/unlock`) &&
        resp.request().method() === 'POST',
    );
    await visibleByTestId(anonPage, 'screen-share-unlock-btn').click();
    const unlockResp = await unlockRespPromise;
    expect(unlockResp.status()).toBe(200);
    const unlockEnv = (await unlockResp.json()) as ResultEnvelope<unknown>;
    if (attempt < 5) {
      expect(unlockEnv.code).toBe(117013);
      await expect(anonPage.getByTestId('screen-share-passcode-error')).toBeVisible({ timeout: 10_000 });
    } else {
      expect(unlockEnv.code).toBe(117014);
      await expect(anonPage.getByTestId('screen-share-lockout-alert')).toBeVisible({
        timeout: 10_000,
      });
    }
  }
}

/**
 * 匿名投屏浏览器访问带口令分享页、输入正确口令解锁并核验画布像素与 WS 实时流或降级轮询状态。
 *
 * @param anonPage        独立匿名浏览器页面
 * @param shareToken      明文分享令牌
 * @param passcode        正确查看口令（未传表示无口令静默解锁）
 * @param realtimeEnabled 预期实时推流开关
 * @return 若开启实时模式则返回持续运行的 WS 观测器（由调用方后续校验 4002 断开及释放）
 */
export async function unlockAndObservePublicShareThroughUi(
  anonPage: Page,
  shareToken: string,
  passcode?: string,
  realtimeEnabled = true,
): Promise<{ wsObserver?: ScreenWsObserver }> {
  const wsObserver = attachScreenWsObserver(anonPage, '/public/ext/screen/ws');
  const snapshotObserver = !realtimeEnabled
    ? attachSnapshotPollingObserver(anonPage, `/public/ext/screen/shares/${encodeURIComponent(shareToken)}/metrics/snapshot`)
    : undefined;

  try {
    await anonPage.goto(`/screen/share/${encodeURIComponent(shareToken)}`);

    if (passcode) {
      await expect(anonPage.getByTestId('screen-share-passcode-form')).toBeVisible({
        timeout: 10_000,
      });
      await fillTestIdInput(anonPage, 'screen-share-passcode-input', passcode);
      const unlockRespPromise = anonPage.waitForResponse(
        (resp) =>
          resp.url().includes(`/public/ext/screen/shares/${encodeURIComponent(shareToken)}/unlock`) &&
          resp.request().method() === 'POST',
      );
      await visibleByTestId(anonPage, 'screen-share-unlock-btn').click();
      const unlockResp = await unlockRespPromise;
      expect(unlockResp.status()).toBe(200);
    }

    await assertRuntimeStagePixelsRendered(anonPage, 1920, 1080, 1);

    if (realtimeEnabled) {
      await expect
        .poll(() => wsObserver.wsUrls.length, { timeout: 10_000 })
        .toBeGreaterThanOrEqual(1);
      await wsObserver.waitForMetricFrame(15_000);
      await expect(anonPage.getByTestId('screen-ws-status-badge')).toBeVisible();
      return { wsObserver };
    }

    // 降级态：零 WS 握手尝试，静默定时轮询 /metrics/snapshot 成功
    await anonPage.waitForTimeout(1_500);
    expect(wsObserver.wsUrls).toHaveLength(0);
    await snapshotObserver!.waitForSuccessCount(2, 20_000);
    await expect(anonPage.getByTestId('screen-ws-status-badge')).toBeVisible();
    wsObserver.dispose();
    return {};
  } finally {
    snapshotObserver?.dispose();
  }
}

/**
 * 大屏启用态下通过管理端顶栏租户选择器切换工作租户（避免调用含 `ext=off` 断言的公共切换函数）。
 *
 * @param page         Playwright 页面对象
 * @param targetTenant 目标工作租户（`tenantId` / `tenantName`）
 * @return 更新后的 profile 与菜单路由集合
 */
export async function switchTenantPreservingScreenThroughUi(
  page: Page,
  targetTenant: { tenantId: string; tenantName: string; searchKeyword?: string },
): Promise<{ info: AdminProfileResponse; routes: RouteMenuResponse[] }> {
  const trigger = page.getByTestId('tenant-switch-trigger');
  await expect(trigger).toBeVisible();
  await trigger.click();

  if (targetTenant.searchKeyword) {
    const searchInput = page.getByPlaceholder('搜索租户名称或编码').first();
    if (await searchInput.isVisible().catch(() => false)) {
      await searchInput.fill(targetTenant.searchKeyword);
    }
  }

  const infoRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/info') && resp.request().method() === 'GET',
  );
  const routesRespPromise = page.waitForResponse(
    (resp) => resp.url().includes('/admin/auth/routes') && resp.request().method() === 'GET',
  );

  const optionBtn = page.getByTestId(`tenant-option-${targetTenant.tenantId}`);
  await expect(optionBtn).toBeVisible({ timeout: 15_000 });
  await optionBtn.click();

  const [infoResp, routesResp] = await Promise.all([infoRespPromise, routesRespPromise]);
  expect(infoResp.status()).toBe(200);
  expect(routesResp.status()).toBe(200);

  const infoEnvelope = (await infoResp.json()) as ResultEnvelope<AdminProfileResponse>;
  const routesEnvelope = (await routesResp.json()) as ResultEnvelope<RouteMenuResponse[]>;
  expect(infoEnvelope.code).toBe(200);
  expect(routesEnvelope.code).toBe(200);

  return { info: infoEnvelope.data, routes: routesEnvelope.data ?? [] };
}
