import { describe, expect, it } from 'vitest';
import {
  assertAdminProfileExtAuthOtpOn,
  assertLoginConfigExtAuthOtpOn,
  assertMenuTreeExcludesExtAuthOtp,
  assertOtpCooldownEnvelope,
  assertOtpLoginFailureAuditRow,
  assertOtpLoginSuccessAuditRow,
  assertOtpSendRejectedExtOff,
  assertSendOtpResponseNoPlaintextLeak,
  assertUnsupportedGrantTypeRejected,
  buildCaptchaRedisKey,
  buildOtpCodeRedisKey,
  buildOtpCooldownRedisKey,
  buildOtpFailedAuditUsername,
  buildOtpLockAccountKey,
  buildScopedLoginLockRedisKey,
  maskOtpTarget,
  normalizeOtpTarget,
  OTP_EMAIL_SUCCESS_MSG,
  OTP_SMS_SUCCESS_MSG,
  parseCaptchaStoreValue,
  parseOtpCodeHash,
} from '../../src/core/ext-auth-otp-rules';

/**
 * `ext-auth-otp` 双通道验证码登录全栈验收纯领域规则单元测试。
 *
 * @author Ateng
 * @since 2026-12-07
 */
describe('ext-auth-otp pure domain rules', () => {
  it('normalizes targets, masks channels, and constructs Redis & scoped lock keys faithfully', () => {
    expect(normalizeOtpTarget('sms', ' 13800138000 ')).toBe('13800138000');
    expect(normalizeOtpTarget('email', ' Alice@Example.COM ')).toBe('alice@example.com');

    expect(buildOtpCodeRedisKey('0', 'sms', ' 13800138000 ')).toBe(
      'solid:ext:auth-otp:code:0:sms:13800138000',
    );
    expect(buildOtpCodeRedisKey('1001', 'email', 'Ops@Example.COM')).toBe(
      'solid:ext:auth-otp:code:1001:email:ops@example.com',
    );
    expect(buildOtpCooldownRedisKey('0', 'sms', '13800138000')).toBe(
      'solid:ext:auth-otp:cooldown:0:sms:13800138000',
    );
    expect(buildCaptchaRedisKey('cap-key-123')).toBe('captcha:cap-key-123');

    const smsLockAccount = buildOtpLockAccountKey('sms', '13800138000');
    const emailLockAccount = buildOtpLockAccountKey('email', 'Alice@Example.com');
    expect(smsLockAccount).toBe('otp:sms:13800138000');
    expect(emailLockAccount).toBe('otp:email:alice@example.com');

    const smsLockKey = buildScopedLoginLockRedisKey('0', 'admin', smsLockAccount);
    const pwdLockKey = buildScopedLoginLockRedisKey('0', 'admin', 'alice');
    expect(smsLockKey).toBe('satoken:admin:disable:login:scoped:1:0|5:admin|19:otp:sms:13800138000');
    expect(pwdLockKey).toBe('satoken:admin:disable:login:scoped:1:0|5:admin|5:alice');
    expect(smsLockKey).not.toBe(pwdLockKey);

    expect(maskOtpTarget('sms', '13800138000')).toBe('138****8000');
    expect(maskOtpTarget('email', 'alice@example.com')).toBe('a***@example.com');
    expect(buildOtpFailedAuditUsername('sms', '13800138000')).toBe('otp:sms:138****8000');
    expect(buildOtpFailedAuditUsername('email', 'Alice@Example.COM')).toBe(
      'otp:email:A***@Example.COM',
    );
  });

  it('parses Redisson JSON-quoted and plain-string captcha values and OTP Redis hashes', () => {
    expect(parseCaptchaStoreValue('"aB3d"')).toBe('aB3d');
    expect(parseCaptchaStoreValue('4729')).toBe('4729');
    expect(() => parseCaptchaStoreValue(null)).toThrow(/图形验证码/);
    expect(() => parseCaptchaStoreValue('""')).toThrow(/图形验证码/);

    expect(
      parseOtpCodeHash(
        { code: '492817', remainingAttempts: '5', frozen: '0' },
        'sms code hash',
      ),
    ).toEqual({
      code: '492817',
      remainingAttempts: 5,
      frozen: false,
    });
    expect(
      parseOtpCodeHash(
        { code: '492817', remainingAttempts: '0', frozen: '1' },
        'frozen code hash',
      ),
    ).toEqual({
      code: '492817',
      remainingAttempts: 0,
      frozen: true,
    });
    expect(() => parseOtpCodeHash({}, 'empty hash')).toThrow(/code/);
    expect(() =>
      parseOtpCodeHash({ code: 'abc', remainingAttempts: '5', frozen: '0' }, 'bad code'),
    ).toThrow(/code/);
    expect(() =>
      parseOtpCodeHash({ code: '123456', remainingAttempts: '-1', frozen: '0' }, 'bad attempts'),
    ).toThrow(/remainingAttempts/);
    expect(() =>
      parseOtpCodeHash({ code: '123456', remainingAttempts: '5', frozen: 'true' }, 'bad frozen'),
    ).toThrow(/frozen/);
  });

  it('validates login-config, profile enabledExtensions, and menu-tree isolation when ext-auth-otp is enabled', () => {
    const validConfig = {
      tenantEnabled: true,
      captchaEnabled: true,
      enabledGrantTypes: ['password', 'sms', 'email'],
      loginExtensions: [
        {
          id: 'auth-otp',
          metadata: {
            smsEnabled: true,
            emailEnabled: true,
            resendCooldownSeconds: 60,
            codeLength: 6,
          },
        },
      ],
    };

    expect(() =>
      assertLoginConfigExtAuthOtpOn(validConfig, {
        expectedTenantEnabled: true,
        expectedCaptchaEnabled: true,
        expectSms: true,
        expectEmail: true,
        expectedCooldownSeconds: 60,
        expectedCodeLength: 6,
      }),
    ).not.toThrow();

    expect(() =>
      assertLoginConfigExtAuthOtpOn(
        {
          ...validConfig,
          enabledGrantTypes: ['password', 'sms'],
        },
        { expectSms: true, expectEmail: true },
      ),
    ).toThrow(/email/);

    expect(() =>
      assertLoginConfigExtAuthOtpOn({
        ...validConfig,
        loginExtensions: [],
      }),
    ).toThrow(/auth-otp/);

    expect(() =>
      assertAdminProfileExtAuthOtpOn({ enabledExtensions: ['auth-otp'] }, 'admin profile'),
    ).not.toThrow();
    expect(() =>
      assertAdminProfileExtAuthOtpOn({ enabledExtensions: ['file'] }, 'admin profile'),
    ).toThrow(/auth-otp/);

    expect(() =>
      assertMenuTreeExcludesExtAuthOtp(
        [
          {
            id: '1000',
            menuType: 'M',
            title: '系统管理',
            path: '/system',
            children: [
              {
                id: '1100',
                menuType: 'C',
                title: '用户管理',
                path: '/system/user',
                component: 'system/user/index',
                perms: 'system:user:list',
              },
            ],
          },
        ],
        '/admin/auth/routes',
      ),
    ).not.toThrow();

    expect(() =>
      assertMenuTreeExcludesExtAuthOtp(
        [
          {
            id: '9500',
            menuType: 'C',
            title: '验证码',
            path: '/ext/auth-otp',
          },
        ],
        '/admin/auth/routes',
      ),
    ).toThrow(/ext-auth-otp/);
  });

  it('validates ext=off rejection codes, 112005 cooldown envelope, anti-plaintext leak, and audit rows', () => {
    expect(() =>
      assertOtpSendRejectedExtOff({ status: 200, code: 401 }, 'anonymous', 'anon send'),
    ).not.toThrow();
    expect(() =>
      assertOtpSendRejectedExtOff({ status: 401 }, 'anonymous', 'cloud gateway send'),
    ).not.toThrow();
    expect(() =>
      assertOtpSendRejectedExtOff({ status: 200, code: 404 }, 'authenticated', 'auth send'),
    ).not.toThrow();
    expect(() =>
      assertOtpSendRejectedExtOff({ status: 200, code: 401 }, 'authenticated', 'auth send'),
    ).toThrow(/404/);

    expect(() =>
      assertUnsupportedGrantTypeRejected({ status: 200, code: 100001 }, 'sms', 'ext=off login'),
    ).not.toThrow();
    expect(() =>
      assertUnsupportedGrantTypeRejected({ status: 200, code: 200 }, 'sms', 'ext=off login'),
    ).toThrow(/100001/);

    expect(() =>
      assertOtpCooldownEnvelope(
        {
          code: 112005,
          msg: '验证码发送过于频繁，请 42 秒后再试',
          data: { retryAfterSeconds: 42 },
        },
        60,
        'cooldown check',
      ),
    ).not.toThrow();
    expect(() =>
      assertOtpCooldownEnvelope(
        {
          code: 112005,
          msg: '验证码发送过于频繁，请 99 秒后再试',
          data: { retryAfterSeconds: 99 },
        },
        60,
        'cooldown overflow',
      ),
    ).toThrow(/retryAfterSeconds/);

    expect(() =>
      assertSendOtpResponseNoPlaintextLeak(
        JSON.stringify({
          code: 200,
          data: { maskedTarget: '138****8000', expireSeconds: 300, resendCooldownSeconds: 60 },
        }),
        '492817',
        '138****8000',
        'sms send response',
      ),
    ).not.toThrow();
    expect(() =>
      assertSendOtpResponseNoPlaintextLeak(
        JSON.stringify({
          code: 200,
          data: { maskedTarget: '138****8000', code: '492817' },
        }),
        '492817',
        '138****8000',
        'sms send leak',
      ),
    ).toThrow(/明文验证码/);

    expect(() =>
      assertOtpLoginSuccessAuditRow(
        { username: 'e2e_user', status: 0, msg: OTP_SMS_SUCCESS_MSG, tenant_id: '0' },
        'e2e_user',
        'sms',
        'sms login log',
      ),
    ).not.toThrow();
    expect(() =>
      assertOtpLoginSuccessAuditRow(
        { username: 'e2e_user', status: 0, msg: OTP_EMAIL_SUCCESS_MSG, tenant_id: '0' },
        'e2e_user',
        'email',
        'email login log',
      ),
    ).not.toThrow();
    expect(() =>
      assertOtpLoginSuccessAuditRow(
        { username: 'e2e_user', status: 0, msg: '登录成功', tenant_id: '0' },
        'e2e_user',
        'sms',
        'wrong msg',
      ),
    ).toThrow(/短信验证码登录成功/);

    expect(() =>
      assertOtpLoginFailureAuditRow(
        {
          username: 'otp:sms:138****8000',
          status: 1,
          msg: '连续登录失败次数过多，账号已被临时锁定，请在 900 秒后重试',
        },
        'sms',
        '13800138000',
        'sms fail log',
      ),
    ).not.toThrow();
    expect(() =>
      assertOtpLoginFailureAuditRow(
        { username: 'e2e_user', status: 1, msg: '验证码错误' },
        'sms',
        '13800138000',
        'leaked username',
      ),
    ).toThrow(/otp:sms:138\*\*\*\*8000/);
  });
});
