import { describe, expect, it } from 'vitest';
import {
  EXT_MALL_ADMIN_ROUTES,
  EXT_MEMBER_ADMIN_ROUTES,
  EXT_MEMBER_CODES,
  EXT_MEMBER_MENU_IDS,
  EXT_MEMBER_TABLES,
  PNG_MAGIC_BYTES,
  assertBootConfigPureMember,
  assertMemberClientSecretNeverLeaked,
  assertMemberPhoneMasked,
  assertMemberSnowflakeStringIds,
  assertPngMagicHeader,
  buildFakeNonPngAvatarBuffer,
  buildMemberSmsCodeRedisKey,
  parseMemberSmsRedisCode,
} from '../../src/core/ext-member-rules';

/**
 * `ext-member` 纯规则与常量离线单元测试（零网络、零数据库副作用）。
 *
 * @author Ateng
 * @since 2026-12-25
 */

describe('ext-member 契约常量完整性', () => {
  it('锁定 4 张物理表、16 个菜单权限节点、双端关闭态路由及全量错误码', () => {
    expect(EXT_MEMBER_TABLES).toEqual([
      'ext_member_user',
      'ext_member_identity',
      'ext_member_client',
      'ext_member_app_version',
    ]);
    expect(EXT_MEMBER_MENU_IDS).toHaveLength(16);
    expect(EXT_MEMBER_MENU_IDS[0]).toBe('66000');
    expect(EXT_MEMBER_MENU_IDS[EXT_MEMBER_MENU_IDS.length - 1]).toBe('66304');
    expect(EXT_MEMBER_ADMIN_ROUTES).toEqual([
      '/ext/member/users',
      '/ext/member/clients',
      '/ext/member/versions',
    ]);
    expect(EXT_MALL_ADMIN_ROUTES).toHaveLength(5);
    expect(EXT_MEMBER_CODES.MEMBER_NOT_FOUND).toBe(127001);
    expect(EXT_MEMBER_CODES.EXTENSION_NOT_GRANTED).toBe(127023);
    expect(EXT_MEMBER_CODES.IDENTITY_ALREADY_BOUND).toBe(127024);
    expect(EXT_MEMBER_CODES.ACCOUNT_DELETE_REAUTH_REQUIRED).toBe(127027);
    expect(EXT_MEMBER_CODES.IDENTITY_NOT_FOUND).toBe(127034);
    expect(Object.keys(EXT_MEMBER_CODES)).toHaveLength(34);
  });
});

describe('短信验证码 Redis 键与值解析', () => {
  it('按场景、租户与手机号生成小写逻辑键并拒绝非法输入', () => {
    expect(buildMemberSmsCodeRedisKey('LOGIN', '10086', '13800138000')).toBe(
      'member:sms:login:10086:13800138000',
    );
    expect(buildMemberSmsCodeRedisKey('BIND_PHONE', '0', '13912345678')).toBe(
      'member:sms:bind_phone:0:13912345678',
    );
    expect(buildMemberSmsCodeRedisKey('DELETE_ACCOUNT', '10086', '13912345678')).toBe(
      'member:sms:delete_account:10086:13912345678',
    );
    expect(() => buildMemberSmsCodeRedisKey('LOGIN', 'abc', '13800138000')).toThrow(/非法租户/);
    expect(() => buildMemberSmsCodeRedisKey('LOGIN', '0', '12345')).toThrow(/非法 11 位手机号/);
  });

  it('正确解析 {code}:{remaining} 并拦截损坏缓存值', () => {
    expect(parseMemberSmsRedisCode('654321:5')).toEqual({
      code: '654321',
      remainingAttempts: 5,
    });
    expect(parseMemberSmsRedisCode(' 012345:0 ')).toEqual({
      code: '012345',
      remainingAttempts: 0,
    });
    expect(() => parseMemberSmsRedisCode(null)).toThrow(/为空/);
    expect(() => parseMemberSmsRedisCode('654321')).toThrow(/格式异常/);
    expect(() => parseMemberSmsRedisCode('abcdef:5')).toThrow(/数字部分/);
    expect(() => parseMemberSmsRedisCode('654321:x')).toThrow(/剩余次数/);
  });
});

describe('敏感信息、雪花 ID、PNG 魔数与启动引导断言', () => {
  it('拦截明文 appSecret 泄漏并放行掩码载荷', () => {
    expect(() =>
      assertMemberClientSecretNeverLeaked({ appSecretMasked: '****cdef' }, 'placeholder-secret-123'),
    ).not.toThrow();
    expect(() =>
      assertMemberClientSecretNeverLeaked(
        { raw: 'placeholder-secret-123' },
        'placeholder-secret-123',
      ),
    ).toThrow(/明文 appSecret 泄漏/);
  });

  it('严格校验手机号脱敏格式与雪花字符串 ID', () => {
    expect(() => assertMemberPhoneMasked('13812345678', '138****5678')).not.toThrow();
    expect(() => assertMemberPhoneMasked('13812345678', '13812345678')).toThrow(/泄漏/);
    expect(() => assertMemberPhoneMasked('13812345678', '13899995678')).toThrow(/星号/);
    expect(() => assertMemberPhoneMasked('13812345678', '139****5678')).toThrow(/前缀/);
    expect(() => assertMemberPhoneMasked('13812345678', '138****0000')).toThrow(/尾号/);

    expect(() =>
      assertMemberSnowflakeStringIds(
        { id: '189000000000000001', tenantId: '0', optionalId: null },
        ['id', 'tenantId', 'optionalId'],
      ),
    ).not.toThrow();
    expect(() =>
      assertMemberSnowflakeStringIds({ id: 12345 }, ['id']),
    ).toThrow(/十进制字符串/);
  });

  it('识别合法 8 字节 PNG 魔数并拒止伪造纯文本头像缓冲', () => {
    const valid = Buffer.from([...PNG_MAGIC_BYTES, 0x00, 0x01]);
    expect(() => assertPngMagicHeader(valid)).not.toThrow();
    expect(() => assertPngMagicHeader(buildFakeNonPngAvatarBuffer())).toThrow(/魔数头校验失败/);
    expect(() => assertPngMagicHeader(Buffer.from([0x89, 0x50]))).toThrow(/长度不足/);
  });

  it('校验纯会员启动引导配置', () => {
    expect(() =>
      assertBootConfigPureMember({ effectiveTenantId: '100', mallEnabled: false }, '100'),
    ).not.toThrow();
    expect(() =>
      assertBootConfigPureMember({ effectiveTenantId: '100', mallEnabled: true }),
    ).toThrow(/mallEnabled === false/);
    expect(() =>
      assertBootConfigPureMember({ effectiveTenantId: 100, mallEnabled: false }),
    ).toThrow(/十进制字符串/);
    expect(() =>
      assertBootConfigPureMember({ effectiveTenantId: '200', mallEnabled: false }, '100'),
    ).toThrow(/预期 "100"/);
  });
});
