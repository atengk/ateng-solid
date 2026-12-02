import { expect, request as playwrightRequest } from '@playwright/test';
import { SolidApiClient } from '../../src/clients/api-client';
import { DictConfigAuditApiClient } from '../../src/clients/dict-config-audit-api-client';
import {
  assertExclusiveDefaultDictRows,
  assertStaticEnumRegistry,
  buildConfigRedisKey,
  buildDictRedisKey,
  type DictDataDbRow,
} from '../../src/core/dict-config-audit-rules';
import { test } from '../../src/fixtures/test-fixtures';
import {
  createBusinessConfigThroughUi,
  createDictDataThroughUi,
  createDictTypeThroughUi,
  deleteDictDataThroughUi,
  editDictDataAndRefreshCacheThroughUi,
  editDictTypeAndVerifyCodeLockedThroughUi,
  updateConfigValueThroughUi,
  verifyBuiltinConfigGuardsThroughUi,
} from '../../src/pages/dict-config-audit-actions';
import { initSuperAdminOrgContext } from '../../src/pages/org-ui-shared';

/**
 * 工单 #110（上篇）静态枚举、动态字典互斥/缓存与系统参数保护闭环验证：
 * 1. 验证 `/admin/system/enums` 未携带会话令牌返回 `401`，登录后返回 7 组全量静态枚举；
 * 2. 验证动态字典编辑 `dictType` 锁定只读 + `100001` 防篡改、`isDefault` 互斥切换与 DB 校验、
 *    写操作后 Redis `solid:dict:{type}` 即时驱逐与界面刷新生效及 `102005` 删前守卫；
 * 3. 验证系统参数内置 `sys.user.initPassword`（`configType='Y'`）静态枚举标签、禁删/防改键 `102007`、
 *    弱口令拒绝（前端拦截 + 接口 `100001`）与自建参数变更后 Redis `solid:config:0:{key}` 即时驱逐。
 *
 * @author Ateng
 * @since 2026-12-01
 */

test.describe('静态枚举、动态字典与系统参数保护闭环 @dict @config', () => {
  test('静态枚举鉴权、动态字典只读锁定与缓存驱逐、内置参数 102007 与弱口令防线', async ({
    page,
    e2eConfig,
    targetVariant,
    api,
    db,
    redis,
    registerCleanup,
  }) => {
    const { suffix, adminApi } = await initSuperAdminOrgContext(
      page,
      e2eConfig,
      targetVariant,
      api,
    );
    registerCleanup(async () => {
      try {
        await adminApi.logout();
      } catch (err) {
        console.warn('[e2e cleanup] 超管登出忽略:', err instanceof Error ? err.message : err);
      }
    });
    const dictConfigApi = new DictConfigAuditApiClient(adminApi);

    // 1. 隔离无 Cookie 匿名上下文验证 /admin/system/enums 返回 401，登录后返回 7 组静态枚举及单查/批量/404 契约
    const anonContext = await playwrightRequest.newContext();
    registerCleanup(async () => anonContext.dispose());
    const anonDictApi = new DictConfigAuditApiClient(
      new SolidApiClient(anonContext, e2eConfig.apiBaseUrl),
    );
    await anonDictApi.expectEnumsError('/admin/system/enums', [401]);

    const allEnums = await dictConfigApi.getAllEnums();
    assertStaticEnumRegistry(allEnums);

    const commonStatusItems = await dictConfigApi.getEnumByName('commonStatus');
    expect(commonStatusItems.map((item) => item.label)).toEqual(
      expect.arrayContaining(['正常', '停用']),
    );
    const batchEnums = await dictConfigApi.getEnumsBatch(['configType', 'operateType', 'logStatus']);
    expect(batchEnums.configType?.map((item) => item.label)).toEqual(
      expect.arrayContaining(['系统内置', '业务自建']),
    );
    await dictConfigApi.expectEnumsError('/admin/system/enums/e2e_missing_enum', [404]);

    // 2. 动态字典 UI 全流程：创建类型 ➔ 编辑锁定 dictType ➔ 互斥 isDefault ➔ Redis 缓存驱逐与刷新 ➔ 102005 拦截
    const dictType = `e2e_dict_${suffix}`;
    const dictNameInit = `e2e_动态字典_${suffix}`;
    const dictNameUpdated = `e2e_动态字典已更_${suffix}`;
    const remainingDataIds = new Set<string>();

    const dictTypeId = await createDictTypeThroughUi(page, {
      dictName: dictNameInit,
      dictType,
    });
    // LIFO 清理顺序：先登记删类型，后登记删残留明细，使明细先删再删类型
    registerCleanup(async () => adminApi.deleteDictTypes([dictTypeId]));
    registerCleanup(async () => {
      if (remainingDataIds.size > 0) {
        await adminApi.deleteDictData([...remainingDataIds]);
      }
    });

    await editDictTypeAndVerifyCodeLockedThroughUi(page, dictTypeId, dictNameUpdated);
    await dictConfigApi.updateDictTypeExpectError(
      { id: dictTypeId, dictName: dictNameUpdated, dictType: `${dictType}_tamper` },
      [100001],
    );

    const dataALabel = `标签A_${suffix}`;
    const dataAId = await createDictDataThroughUi(page, {
      dictLabel: dataALabel,
      dictValue: 'A',
      isDefault: true,
    });
    remainingDataIds.add(dataAId);

    const rowsAfterA = await db.queryAll<DictDataDbRow>(
      'SELECT dict_value, is_default FROM sys_dict_data WHERE dict_type = ? AND deleted = 0',
      [dictType],
    );
    assertExclusiveDefaultDictRows(rowsAfterA, 'A');

    // 先读一次消费接口填充 Redis 二级缓存，再新增 B（默认）验证新建即触发缓存驱逐与 isDefault 互斥
    const dictRedisKey = buildDictRedisKey(dictType);
    const activeAfterA = await adminApi.getActiveDictDataByType(dictType);
    expect(activeAfterA.some((item) => item.dictLabel === dataALabel)).toBe(true);
    expect(await redis.exists(dictRedisKey)).toBe(true);

    const dataBLabel = `标签B_${suffix}`;
    const dataBId = await createDictDataThroughUi(page, {
      dictLabel: dataBLabel,
      dictValue: 'B',
      isDefault: true,
    });
    remainingDataIds.add(dataBId);
    expect(
      await redis.exists(dictRedisKey),
      `新增字典明细提交后 Redis 缓存键 ${dictRedisKey} 应即时驱逐`,
    ).toBe(false);

    const rowsAfterB = await db.queryAll<DictDataDbRow>(
      'SELECT dict_value, is_default FROM sys_dict_data WHERE dict_type = ? AND deleted = 0',
      [dictType],
    );
    assertExclusiveDefaultDictRows(rowsAfterB, 'B');

    // 再次填充 Redis 缓存后，通过界面编辑 B 标签触发缓存驱逐与刷新；再编辑 A 切换回默认验证编辑态互斥
    const activeBeforeEdit = await adminApi.getActiveDictDataByType(dictType);
    expect(activeBeforeEdit.some((item) => item.dictLabel === dataBLabel)).toBe(true);
    expect(
      await redis.exists(dictRedisKey),
      `字典查询后 Redis 应存在缓存键 ${dictRedisKey}`,
    ).toBe(true);

    const dataBUpdatedLabel = `标签B已刷新_${suffix}`;
    await editDictDataAndRefreshCacheThroughUi(page, targetVariant, dataBId, {
      newLabel: dataBUpdatedLabel,
    });
    expect(
      await redis.exists(dictRedisKey),
      `字典明细修改提交后 Redis 缓存键 ${dictRedisKey} 应即时驱逐`,
    ).toBe(false);

    const activeAfterEdit = await adminApi.getActiveDictDataByType(dictType);
    expect(activeAfterEdit.some((item) => item.dictLabel === dataBUpdatedLabel)).toBe(true);
    expect(await redis.exists(dictRedisKey)).toBe(true);

    const dataAUpdatedLabel = `标签A夺回默认_${suffix}`;
    await editDictDataAndRefreshCacheThroughUi(page, targetVariant, dataAId, {
      newLabel: dataAUpdatedLabel,
      isDefault: true,
    });
    expect(await redis.exists(dictRedisKey)).toBe(false);
    const rowsAfterEditA = await db.queryAll<DictDataDbRow>(
      'SELECT dict_value, is_default FROM sys_dict_data WHERE dict_type = ? AND deleted = 0',
      [dictType],
    );
    assertExclusiveDefaultDictRows(rowsAfterEditA, 'A');

    // 验证尚有明细时删类型触发 102005 保护，随后通过 UI 删去 A 留 B 由 LIFO 清理闭环
    await dictConfigApi.deleteDictTypesExpectError([dictTypeId], [102005]);
    await deleteDictDataThroughUi(page, targetVariant, dataAId);
    remainingDataIds.delete(dataAId);
    expect(await redis.exists(dictRedisKey)).toBe(false);

    // 3. 系统参数：内置 sys.user.initPassword UI/接口双重防护 + 自建参数 Redis 缓存即时驱逐
    const builtinConfig = await verifyBuiltinConfigGuardsThroughUi(page, targetVariant);

    // 接口侧验证内置参数禁止改键、禁止降级 N、禁止删除（102007），以及弱口令/首尾空白被 100001 拦截
    await dictConfigApi.updateConfigExpectError(
      {
        id: builtinConfig.id,
        configName: builtinConfig.configName,
        configKey: `${builtinConfig.configKey}.tampered`,
        configValue: builtinConfig.configValue,
        configType: 'Y',
      },
      [102007],
    );
    await dictConfigApi.updateConfigExpectError(
      {
        id: builtinConfig.id,
        configName: builtinConfig.configName,
        configKey: builtinConfig.configKey,
        configValue: builtinConfig.configValue,
        configType: 'N',
      },
      [102007],
    );
    await dictConfigApi.deleteConfigsExpectError([builtinConfig.id], [102007]);
    await dictConfigApi.updateConfigExpectError(
      {
        id: builtinConfig.id,
        configName: builtinConfig.configName,
        configKey: builtinConfig.configKey,
        configValue: '123456',
        configType: 'Y',
      },
      [100001],
    );
    await dictConfigApi.updateConfigExpectError(
      {
        id: builtinConfig.id,
        configName: builtinConfig.configName,
        configKey: builtinConfig.configKey,
        configValue: ' Ateng@2026 ',
        configType: 'Y',
      },
      [100001],
    );

    const cfgKey = `e2e_cfg_${suffix}`;
    const cfgName = `e2e_缓存测试参数_${suffix}`;
    const cfgInitialVal = `InitVal_${suffix}`;
    const cfgUpdatedVal = `UpdatedVal_${suffix}`;
    const cfgRedisKey = buildConfigRedisKey('0', cfgKey);

    let cfgDeleted = false;
    const cfgId = await createBusinessConfigThroughUi(page, targetVariant, {
      configName: cfgName,
      configKey: cfgKey,
      configValue: cfgInitialVal,
    });
    registerCleanup(async () => {
      if (!cfgDeleted) {
        await dictConfigApi.deleteConfigs([cfgId], [cfgKey]);
      }
    });

    // 读值填充 Redis config 缓存后在 UI 修改键值，核验缓存即时驱逐、详情查询及删除驱逐闭环
    expect(await adminApi.getConfigByKey(cfgKey)).toBe(cfgInitialVal);
    expect(await redis.exists(cfgRedisKey), `参数缓存键 ${cfgRedisKey} 应回填至 Redis`).toBe(true);

    await updateConfigValueThroughUi(page, cfgId, cfgUpdatedVal);
    expect(
      await redis.exists(cfgRedisKey),
      `参数更新提交后 Redis 缓存键 ${cfgRedisKey} 应即时驱逐`,
    ).toBe(false);
    expect(await adminApi.getConfigByKey(cfgKey)).toBe(cfgUpdatedVal);
    expect((await dictConfigApi.getConfigById(cfgId)).configValue).toBe(cfgUpdatedVal);
    expect(await redis.exists(cfgRedisKey)).toBe(true);

    await dictConfigApi.deleteConfigs([cfgId], [cfgKey]);
    cfgDeleted = true;
    expect(
      await redis.exists(cfgRedisKey),
      `参数删除提交后 Redis 缓存键 ${cfgRedisKey} 应即时驱逐`,
    ).toBe(false);
    expect(await adminApi.getConfigByKey(cfgKey)).toBeNull();
  });
});
