import { describe, expect, it } from 'vitest';
import {
  assertDbMfaRowsEncryptedAndHashed,
  assertLoginConfigWithMfaEnabled,
  assertMfaChallengeResponseValid,
  assertMfaEndpointRejectedExtOff,
  assertMfaGrantRejectedExtOff,
  assertMfaRecordSanitized,
  assertMfaRecoveryCodesValid,
  assertMfaSetupOrBindInitValid,
  EXT_AUTH_MFA_ERROR_CODES,
} from '../../src/core/ext-auth-mfa-rules';
import {
  decodeBase32,
  generateTotp,
  generateWrongTotp,
  getTotpTimeStep,
  parseOtpauthUri,
} from '../../src/utils/totp';

/**
 * `ext-auth-mfa` RFC 6238 Appendix B 测试向量、Base32 解码与领域规则纯单元测试。
 *
 * @author Ateng
 * @since 2026-12-11
 */
describe('RFC 6238 TOTP & ext-auth-mfa pure domain rules', () => {
  // RFC 6238 Appendix B 官方测试种子: ASCII "12345678901234567890" (Base32: GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ)
  const RFC6238_SHA1_SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

  it('matches RFC 6238 Appendix B SHA1 reference vectors accurately', () => {
    const vectors: Array<{ unixSec: number; expected8: string; expected6: string }> = [
      { unixSec: 59, expected8: '94287082', expected6: '287082' },
      { unixSec: 1_111_111_109, expected8: '07081804', expected6: '081804' },
      { unixSec: 1_111_111_111, expected8: '14050471', expected6: '050471' },
      { unixSec: 1_234_567_890, expected8: '89005924', expected6: '005924' },
      { unixSec: 2_000_000_000, expected8: '69279037', expected6: '279037' },
      { unixSec: 20_000_000_000, expected8: '65353130', expected6: '353130' },
    ];

    for (const vec of vectors) {
      expect(
        generateTotp(RFC6238_SHA1_SECRET, {
          algorithm: 'SHA1',
          digits: 8,
          period: 30,
          timestampMs: vec.unixSec * 1_000,
        }),
      ).toBe(vec.expected8);
      expect(
        generateTotp(RFC6238_SHA1_SECRET, {
          algorithm: 'SHA1',
          digits: 6,
          period: 30,
          timestampMs: vec.unixSec * 1_000,
        }),
      ).toBe(vec.expected6);
    }
  });

  it('decodes Base32 cleanly and generates non-colliding wrong TOTP codes', () => {
    const decoded = decodeBase32('gezd-gnbv gy3t qojq gezd gnbv gy3t qojq====');
    expect(decoded.toString('ascii')).toBe('12345678901234567890');
    expect(() => decodeBase32('INVALID1!')).toThrow(/非法字符/);

    expect(getTotpTimeStep(59_000, 30)).toBe(1);
    expect(getTotpTimeStep(60_000, 30)).toBe(2);

    const ts = 1_700_000_000_000;
    const wrong = generateWrongTotp(RFC6238_SHA1_SECRET, { timestampMs: ts });
    expect(wrong).toMatch(/^\d{6}$/);
    expect(wrong).not.toBe(generateTotp(RFC6238_SHA1_SECRET, { timestampMs: ts - 30_000 }));
    expect(wrong).not.toBe(generateTotp(RFC6238_SHA1_SECRET, { timestampMs: ts }));
    expect(wrong).not.toBe(generateTotp(RFC6238_SHA1_SECRET, { timestampMs: ts + 30_000 }));
  });

  it('parses standard otpauth://totp URIs and validates setup payloads', () => {
    const uri = `otpauth://totp/Ateng%20Solid%3Aalice_mfa?secret=${RFC6238_SHA1_SECRET}&issuer=Ateng%20Solid&algorithm=SHA1&digits=6&period=30`;
    const parsed = parseOtpauthUri(uri);
    expect(parsed).toEqual({
      label: 'Ateng Solid:alice_mfa',
      issuer: 'Ateng Solid',
      secret: RFC6238_SHA1_SECRET,
      algorithm: 'SHA1',
      digits: 6,
      period: 30,
    });

    assertMfaSetupOrBindInitValid(
      {
        secret: RFC6238_SHA1_SECRET,
        otpauthUri: uri,
        issuer: 'Ateng Solid',
        account: 'alice_mfa',
        digits: 6,
        period: 30,
        expireSeconds: 300,
      },
      'alice_mfa',
      'valid setup',
    );
    expect(() => parseOtpauthUri('otpauth://hotp/test?secret=JBSWY3DPEHPK3PXP')).toThrow(/totp/);
  });

  it('enforces login-config metadata, ext=off boundaries, challenge shape, recovery codes and DB ciphertext invariants', () => {
    assertLoginConfigWithMfaEnabled({
      enabledGrantTypes: ['password', 'social'],
      loginExtensions: [
        {
          id: 'auth-mfa',
          metadata: {
            enforcePolicy: 'OPTIONAL',
            totpDigits: 6,
            totpPeriodSeconds: 30,
          },
        },
      ],
    });

    expect(() =>
      assertLoginConfigWithMfaEnabled({
        enabledGrantTypes: ['password', 'mfa'],
        loginExtensions: [
          {
            id: 'auth-mfa',
            metadata: { totpDigits: 6, totpPeriodSeconds: 30 },
          },
        ],
      }),
    ).toThrow(/enabledGrantTypes/);

    assertMfaEndpointRejectedExtOff({ status: 401, code: 401 }, 'anonymous', 'anon probe');
    assertMfaEndpointRejectedExtOff({ status: 404, code: 404 }, 'authenticated', 'auth probe');
    assertMfaGrantRejectedExtOff({ status: 200, code: 100001 }, 'mfa grant');

    assertMfaChallengeResponseValid(
      {
        mfaRequired: true,
        mfaSetupRequired: false,
        mfaChallengeToken: 'tkt-verify',
        mfaMethods: ['totp', 'recovery_code'],
        tokenValue: '',
      },
      'VERIFY',
      'verify challenge',
    );
    assertMfaChallengeResponseValid(
      {
        mfaRequired: true,
        mfaSetupRequired: true,
        mfaChallengeToken: 'tkt-setup',
        mfaMethods: ['totp'],
      },
      'SETUP',
      'setup challenge',
    );

    const sampleCodes = [
      'A1B2C-3D4E5',
      'F6G7H-8J9K2',
      'M3N4P-5Q6R7',
      'S8T9U-2V3W4',
      'X5Y6Z-7A8B9',
      'C2D3E-4F5G6',
      'H7J8K-9M2N3',
      'P4Q5R-6S7T8',
    ];
    assertMfaRecoveryCodesValid(sampleCodes);
    assertMfaRecordSanitized({ userId: '100', username: 'alice', remainingRecoveryCodes: 8 }, 'clean');
    expect(() =>
      assertMfaRecordSanitized({ userId: '100', totpSecret: 'oops' }, 'leaked'),
    ).toThrow(/totpSecret/);

    assertDbMfaRowsEncryptedAndHashed(
      {
        id: '9001',
        tenant_id: '0',
        user_id: '100',
        totp_secret: 'ENC(v1:randomIvCipherText)',
        totp_algorithm: 'SHA1',
        totp_digits: 6,
        totp_period: 30,
        deleted: 0,
      },
      sampleCodes.map((_, idx) => ({
        id: String(9100 + idx),
        tenant_id: '0',
        user_id: '100',
        code_hash: '$pbkdf2-sha256$310000$c2FsdA$aGFzaA',
        used: 0,
      })),
      RFC6238_SHA1_SECRET,
      sampleCodes,
      'db encryption check',
    );

    expect(EXT_AUTH_MFA_ERROR_CODES.MFA_SELF_UNBIND_FORBIDDEN).toBe(115009);
  });
});
