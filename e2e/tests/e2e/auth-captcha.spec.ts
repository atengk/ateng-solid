import { expect, test } from '../../src/fixtures/test-fixtures';
import {
  preflightCaptchaMode,
  verifyLoginCaptchaLifecycleThroughUi,
} from '../../src/pages/auth-actions';

/**
 * 图形验证码开启态专项校验（`@auth @captcha-on`）：
 * 在 `captchaEnabled = true` 运行态下验证双管理端登录页验证码获取、点击刷新更新 `captchaKey` 与 DOM 图片、
 * 提交错误验证码触发 `101001` 自动刷新重置，并经 Redis 探针核验旧码原子烧毁与新码写入闭环。
 *
 * @author Ateng
 * @since 2026-12-01
 */

test.describe('图形验证码开启态专项双驱动验证 @auth @captcha-on', () => {
  test('双管理端验证码获取、点击刷新与错误验证码触发 101001 自动刷新重置', async ({
    page,
    targetVariant,
    invariants,
    api,
    redis,
  }) => {
    await preflightCaptchaMode(api, true);
    void invariants;

    const { burnedCaptchaKey, activeCaptchaKey } = await verifyLoginCaptchaLifecycleThroughUi(
      page,
      targetVariant,
      {
        username: `e2e_captcha_probe_${targetVariant === 'admin-web-vben' ? 'vb' : 'aw'}`,
        password: 'E2eCaptchaProbe@2026',
        tenantCode: '000000',
      },
    );

    const burnedKeys = await redis.scanKeys(`*${burnedCaptchaKey}*`, 10, false);
    expect(burnedKeys, '错误提交的旧验证码键应被 CaptchaTemplate 原子烧毁').toHaveLength(0);

    const activeKeys = await redis.scanKeys(`*${activeCaptchaKey}*`, 10, false);
    expect(activeKeys.length, '自动刷新生成的新验证码键应已写入 Redis 存储').toBeGreaterThan(0);
  });
});
