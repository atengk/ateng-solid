import { describe, expect, it } from 'vitest';
import {
  EXT_DESKTOP_ADMIN_ROUTES,
  EXT_DESKTOP_CODES,
  EXT_DESKTOP_EXTENSION_ID,
  EXT_DESKTOP_MENU_IDS,
  EXT_DESKTOP_TABLES,
  assertDesktopDeviceSecretNeverLeaked,
  assertDesktopSnowflakeStringIds,
  assertTauriBareUpdaterManifest,
  buildDesktopProofSigningPayload,
  buildSyntheticEd25519Signature,
  computeDesktopProofSignature,
  createDesktopProofRequestPayload,
} from '../../src/core/ext-desktop-rules';

/**
 * `ext-desktop` 契约常量、匿名防伪 HMAC-SHA256 签名与原生 Tauri 清单规则离线单元测试（零网络副作用）。
 *
 * @author Ateng
 * @since 2026-12-30
 */

describe('ext-desktop 契约常量完整性', () => {
  it('锁定扩展 ID、2 张物理表、12 个菜单节点、2 条管理路由及 13 项业务错误码', () => {
    expect(EXT_DESKTOP_EXTENSION_ID).toBe('desktop');
    expect(EXT_DESKTOP_TABLES).toEqual(['ext_desktop_release', 'ext_desktop_device']);
    expect(EXT_DESKTOP_MENU_IDS).toHaveLength(12);
    expect(EXT_DESKTOP_MENU_IDS[0]).toBe('68000');
    expect(EXT_DESKTOP_MENU_IDS[EXT_DESKTOP_MENU_IDS.length - 1]).toBe('68204');
    expect(EXT_DESKTOP_ADMIN_ROUTES).toEqual(['/ext/desktop/releases', '/ext/desktop/devices']);
    expect(Object.keys(EXT_DESKTOP_CODES)).toHaveLength(13);
    expect(EXT_DESKTOP_CODES.RELEASE_PUBLISHED_CANNOT_DELETE).toBe(129004);
    expect(EXT_DESKTOP_CODES.RELEASE_DOWNLOAD_URL_INSECURE).toBe(129005);
    expect(EXT_DESKTOP_CODES.DEVICE_STATE_INVALID).toBe(129008);
    expect(EXT_DESKTOP_CODES.DEVICE_REVOKED).toBe(129009);
    expect(EXT_DESKTOP_CODES.DEVICE_WIPE_REQUIRED).toBe(129010);
    expect(EXT_DESKTOP_CODES.DEVICE_PROOF_INVALID).toBe(129012);
    expect(EXT_DESKTOP_CODES.RELEASE_PLATFORM_ONLY).toBe(129013);
  });
});

describe('桌面终端匿名防伪 HMAC-SHA256 签名构造', () => {
  it('构造 5 行动作前缀签名原文并隔离 WIPE_CHECK 与 WIPE_ACK 签名防跨端点重放', () => {
    const payload = buildDesktopProofSigningPayload(
      'WIPE_CHECK',
      '190000000000000001',
      'dev-win-001',
      1798620000,
      'nonce_abcdef0123456789',
    );
    expect(payload).toBe(
      'WIPE_CHECK\n190000000000000001\ndev-win-001\n1798620000\nnonce_abcdef0123456789',
    );

    const checkSig = computeDesktopProofSignature(
      'demo-32-byte-secret-value-for-unit-test',
      'WIPE_CHECK',
      '190000000000000001',
      'dev-win-001',
      1798620000,
      'nonce_abcdef0123456789',
    );
    const ackSig = computeDesktopProofSignature(
      'demo-32-byte-secret-value-for-unit-test',
      'WIPE_ACK',
      '190000000000000001',
      'dev-win-001',
      1798620000,
      'nonce_abcdef0123456789',
    );
    expect(checkSig).not.toBe(ackSig);
    expect(Buffer.from(checkSig, 'base64')).toHaveLength(32);

    const req = createDesktopProofRequestPayload({
      deviceSecret: 'demo-32-byte-secret-value-for-unit-test',
      action: 'WIPE_ACK',
      deviceRecordId: '190000000000000001',
      deviceId: 'dev-win-001',
      timestampSeconds: 1798620000,
      nonce: 'nonce_abcdef0123456789',
    });
    expect(req.signature).toBe(ackSig);
  });

  it('拒绝非法 deviceRecordId、短 nonce 与空密钥', () => {
    expect(() =>
      buildDesktopProofSigningPayload('WIPE_CHECK', 'not-num', 'dev-1', 1798620000, 'nonce_123456789012'),
    ).toThrow(/deviceRecordId/);
    expect(() =>
      buildDesktopProofSigningPayload('WIPE_CHECK', '100', 'dev-1', 1798620000, 'short'),
    ).toThrow(/nonce/);
    expect(() =>
      computeDesktopProofSignature('', 'WIPE_CHECK', '100', 'dev-1', 1798620000, 'nonce_123456789012'),
    ).toThrow(/deviceSecret/);
  });
});

describe('Tauri 原生裸清单、密钥脱敏与雪花 ID 断言', () => {
  it('校验合法 Tauri 裸 JSON 并拦截 Result<T> 包装信封', () => {
    const sig = buildSyntheticEd25519Signature('unit-v1');
    const manifest = {
      version: '2.0.0',
      notes: '桌面端安全更新',
      pub_date: '2026-12-30T12:00:00Z',
      url: 'https://downloads.example.com/desktop/2.0.0/setup.nsis.zip',
      signature: sig,
    };
    expect(() =>
      assertTauriBareUpdaterManifest(manifest, {
        version: '2.0.0',
        url: manifest.url,
        signature: sig,
        notesContains: '安全更新',
      }),
    ).not.toThrow();

    expect(() =>
      assertTauriBareUpdaterManifest(
        { code: 200, success: true, data: manifest },
        { version: '2.0.0', url: manifest.url, signature: sig },
      ),
    ).toThrow(/严禁包裹 Result<T>/);
  });

  it('拦截 deviceSecret 泄漏并校验雪花主键为十进制字符串', () => {
    expect(() =>
      assertDesktopDeviceSecretNeverLeaked({ id: '123', trustStatus: 'ACTIVE' }, 'secret-token-xyz'),
    ).not.toThrow();
    expect(() =>
      assertDesktopDeviceSecretNeverLeaked({ leaked: 'secret-token-xyz' }, 'secret-token-xyz'),
    ).toThrow(/deviceSecret 泄漏/);

    expect(() =>
      assertDesktopSnowflakeStringIds({ id: '190000000000000001', userId: '100' }, ['id', 'userId']),
    ).not.toThrow();
    expect(() => assertDesktopSnowflakeStringIds({ id: 12345 }, ['id'])).toThrow(/十进制字符串/);
  });
});
