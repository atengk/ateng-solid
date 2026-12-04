import { describe, expect, it } from 'vitest';
import {
  assertAdminProfileExtFileOn,
  assertExtFileAccessUrlContract,
  assertExtFileLedgerRecord,
  assertMenuTreeExcludesExtFile,
  assertMenuTreeHasExtFile,
  buildLargeTextBytes,
  buildOversizedAvatarPngBytes,
  buildSpoofedPayloadBytes,
  buildTextWithXssPayload,
  buildValidPngBytes,
} from '../../src/core/ext-file-rules';

/**
 * ext-file 领域断言与测试载荷构造器离线单测（TDD）。
 *
 * @author Ateng
 * @since 2026-12-04
 */

describe('ext-file domain rules and payload builders', () => {
  it('validates enabledExtensions and menu route presence/absence around ext-file entitlement', () => {
    expect(() =>
      assertAdminProfileExtFileOn({ enabledExtensions: ['file'] }, '超管开启态'),
    ).not.toThrow();

    expect(() =>
      assertAdminProfileExtFileOn({ enabledExtensions: [] }, '未启用态'),
    ).toThrow(/file/);

    const routesWithExtFile = [
      {
        id: '2000',
        menuType: 'M',
        title: '系统工具',
        path: '/system',
        children: [
          {
            id: '51000',
            menuType: 'C',
            title: '文件管理',
            path: '/ext/file',
            component: 'ext/file/index',
          },
        ],
      },
    ];
    const routesWithoutExtFile = [
      {
        id: '1000',
        menuType: 'M',
        title: '系统管理',
        path: '/system',
        children: [{ id: '1100', menuType: 'C', title: '用户管理', path: 'user' }],
      },
    ];

    expect(() => assertMenuTreeHasExtFile(routesWithExtFile, '已授权租户')).not.toThrow();
    expect(() => assertMenuTreeHasExtFile(routesWithoutExtFile, '未授权租户')).toThrow(/\/ext\/file/);
    expect(() => assertMenuTreeExcludesExtFile(routesWithoutExtFile, '未授权租户')).not.toThrow();
    expect(() => assertMenuTreeExcludesExtFile(routesWithExtFile, '越权泄漏')).toThrow(/\/ext\/file/);
  });

  it('validates immutable ledger object keys, access URL contracts, and safe spoofed/XSS payloads', () => {
    assertExtFileLedgerRecord(
      {
        id: '1900000000001',
        tenantId: '1001',
        originalName: 'e2e_sample.png',
        objectKey: 'private/1001/2026/12/04/a1b2c3d4e5f60708090a0b0c0d0e0f10.png',
        storageType: 's3',
        fileExt: 'png',
        fileCategory: 'IMAGE',
        contentType: 'image/png',
        fileSize: 67,
        accessLevel: 'PRIVATE',
        uploadUserName: 'e2e_admin',
      },
      { tenantId: '1001', accessLevel: 'PRIVATE', fileExt: 'png' },
    );

    expect(() =>
      assertExtFileAccessUrlContract(
        {
          id: '1',
          urlType: 'PRESIGNED',
          url: 'https://s3.example.invalid/bucket/private/1001/a.png?X-Amz-Signature=abc',
          expireAt: '2026-12-04 22:30:00',
        },
        { accessLevel: 'PRIVATE' },
      ),
    ).not.toThrow();

    expect(() =>
      assertExtFileAccessUrlContract(
        {
          id: '1',
          urlType: 'PUBLIC_DIRECT',
          url: 'https://cdn.example.invalid/files/public/1001/2026/12/04/a.png',
          expireAt: null,
        },
        { accessLevel: 'PUBLIC', expectedPublicBaseUrl: 'https://cdn.example.invalid/files' },
      ),
    ).not.toThrow();

    expect(() =>
      assertExtFileAccessUrlContract(
        {
          id: '1',
          urlType: 'PRESIGNED',
          url: 'https://s3.example.invalid/bucket/public/1001/a.png?X-Amz-Signature=abc',
          expireAt: '2026-12-04 22:30:00',
        },
        { accessLevel: 'PUBLIC', expectedPublicBaseUrl: '' },
      ),
    ).not.toThrow();

    const validPng = buildValidPngBytes();
    expect(validPng.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));

    const spoofHtml = buildSpoofedPayloadBytes('html');
    expect(spoofHtml.toString('utf8')).toContain('<!DOCTYPE html>');

    const spoofExe = buildSpoofedPayloadBytes('exe');
    expect(spoofExe.subarray(0, 2).toString('ascii')).toBe('MZ');

    const xssPayload = buildTextWithXssPayload('e2e_marker');
    expect(xssPayload).toContain('<script>');
    expect(xssPayload).toContain('e2e_marker');

    const largeText = buildLargeTextBytes(5 * 1024 * 1024 + 2048, 'e2e_multipart');
    expect(largeText.byteLength).toBe(5 * 1024 * 1024 + 2048);

    const oversizedAvatar = buildOversizedAvatarPngBytes(2 * 1024 * 1024 + 1024);
    expect(oversizedAvatar.byteLength).toBe(2 * 1024 * 1024 + 1024);
    expect(oversizedAvatar.subarray(0, 8)).toEqual(validPng.subarray(0, 8));
  });
});
