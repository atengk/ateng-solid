import { describe, expect, it } from 'vitest';
import type { RouteMenuResponse } from '../../src/clients/api-client';
import {
  EXT_TASK_CENTER_ERROR_CODES,
  TASK_CENTER_EXTENSION_ID,
  TASK_CENTER_MENU_IDS,
  TASK_CENTER_PERMS,
  TASK_CENTER_ROUTE_PATH,
  assertManageTaskVoReadOnly,
  assertPreviewErrorsMasked,
  assertRedisTaskCenterValuesZeroPlaintext,
  assertRerunChainImmutable,
  assertTaskCenterAbsentInProfileAndRoutes,
  assertTaskCenterEnabledInProfileAndRoutes,
  assertTaskDbRowEncryptedAndClean,
  assertTaskVoZeroParamsJsonLeak,
  validateErrorSplitWorkbook,
  type ExtAsyncTaskDbRow,
} from '../../src/core/ext-task-center-rules';
import { buildXlsxBuffer, parseXlsxBuffer } from '../../src/core/xlsx-codec';

/**
 * `ext-task-center` 异步任务中心离线纯规则与安全不变量单元测试。
 *
 * @author Ateng
 * @since 2026-12-15
 */
describe('ext-task-center pure rules', () => {
  const sampleRoutesWithTaskCenter: RouteMenuResponse[] = [
    {
      id: '2000',
      parentId: '0',
      menuType: 'M',
      title: '基础配置',
      children: [
        {
          id: TASK_CENTER_MENU_IDS.ROOT,
          parentId: '2000',
          menuType: 'C',
          title: '异步任务中心',
          path: TASK_CENTER_ROUTE_PATH,
          perms: TASK_CENTER_PERMS.LIST,
        },
      ],
    },
  ];

  const sampleRoutesWithoutTaskCenter: RouteMenuResponse[] = [
    {
      id: '1000',
      parentId: '0',
      menuType: 'M',
      title: '组织权限',
      children: [
        {
          id: '1100',
          parentId: '1000',
          menuType: 'C',
          title: '用户管理',
          path: '/system/user',
        },
      ],
    },
  ];

  it('keeps fixed extension id, menu ids and 119001~119018 error codes aligned', () => {
    expect(TASK_CENTER_EXTENSION_ID).toBe('task-center');
    expect(TASK_CENTER_MENU_IDS.ALL).toEqual(['58000', '58001', '58002']);
    expect(EXT_TASK_CENTER_ERROR_CODES.TASK_NOT_FOUND).toBe(119001);
    expect(EXT_TASK_CENTER_ERROR_CODES.TASK_RERUN_FORBIDDEN).toBe(119008);
    expect(EXT_TASK_CENTER_ERROR_CODES.TASK_EXECUTION_SECURITY_REJECTED).toBe(119018);
  });

  it('validates task-center presence and absence in profile and routes', () => {
    expect(() =>
      assertTaskCenterEnabledInProfileAndRoutes(
        { enabledExtensions: ['file', 'task-center'] },
        sampleRoutesWithTaskCenter,
        'enabled',
      ),
    ).not.toThrow();

    expect(() =>
      assertTaskCenterAbsentInProfileAndRoutes(
        { enabledExtensions: ['file'] },
        sampleRoutesWithoutTaskCenter,
        'disabled',
      ),
    ).not.toThrow();

    expect(() =>
      assertTaskCenterEnabledInProfileAndRoutes(
        { enabledExtensions: ['file'] },
        sampleRoutesWithoutTaskCenter,
        'missing',
      ),
    ).toThrow();
  });

  it('blocks paramsJson leakage and enforces manage read-only flags', () => {
    expect(() =>
      assertTaskVoZeroParamsJsonLeak(
        { id: '1', taskName: 'ok', paramsDisplay: { username: 'alice' } },
        'clean vo',
      ),
    ).not.toThrow();

    expect(() =>
      assertTaskVoZeroParamsJsonLeak(
        { data: { records: [{ id: '1', paramsJson: '{"secret":"1"}' }] } },
        'leaked vo',
      ),
    ).toThrow(/paramsJson/);

    expect(() =>
      assertManageTaskVoReadOnly({ canDownload: false, canRerun: false }, 'manage row'),
    ).not.toThrow();
    expect(() =>
      assertManageTaskVoReadOnly({ canDownload: true, canRerun: false }, 'bad manage'),
    ).toThrow();
  });

  it('verifies DB params_json encryption, source cleanup and artifact prefix isolation', () => {
    const validRow: ExtAsyncTaskDbRow = {
      id: '9001',
      tenant_id: '101',
      task_code: 'sys_user_export',
      task_name: '用户导出',
      task_type: 'EXPORT',
      commit_mode: 'READ_ONLY',
      rerun_from_task_id: null,
      status: 'SUCCESS',
      progress: 100,
      total_count: 10,
      processed_count: 10,
      success_count: 10,
      fail_count: 0,
      error_code: null,
      error_message: null,
      operator_user_id: '201',
      operator_username: 'e2e_op',
      params_json: 'v1:encryptedCipherPayloadXYZ',
      params_display_json: '{"phone":"138****1234"}',
      result_summary_json: null,
      source_object_key: null,
      source_cleaned: 1,
      artifact_object_key: 'task-center/artifact/101/20261215/9001.xlsx',
      artifact_filename: 'users.xlsx',
      artifact_cleaned: 0,
    };

    expect(() =>
      assertTaskDbRowEncryptedAndClean(validRow, {
        expectedStatus: 'SUCCESS',
        expectedTenantId: '101',
        expectedOperatorUserId: '201',
        forbiddenPlaintexts: ['13800138000', 'SecretPwd#1'],
        expectSourceCleaned: true,
        expectArtifactPrefix: true,
        expectedRerunFromTaskId: null,
      }),
    ).not.toThrow();

    expect(() =>
      assertTaskDbRowEncryptedAndClean(
        { ...validRow, params_json: '{"phone":"13800138000"}' },
        {
          expectedStatus: 'SUCCESS',
          expectedTenantId: '101',
          forbiddenPlaintexts: ['13800138000'],
        },
      ),
    ).toThrow(/v1:/);
  });

  it('enforces PII masking in previewErrors and checks streaming error-split xlsx', () => {
    expect(() =>
      assertPreviewErrorsMasked(
        [
          {
            rowNum: 503,
            columnName: '手机号码',
            errorMessage: '手机号格式错误',
            rawValue: '138****8000',
          },
        ],
        ['13800138000', 'bad@example.com'],
      ),
    ).not.toThrow();

    expect(() =>
      assertPreviewErrorsMasked(
        [
          {
            rowNum: 503,
            columnName: '手机号码',
            errorMessage: '手机号格式错误',
            rawValue: '13800138000',
          },
        ],
        ['13800138000'],
      ),
    ).toThrow();

    const xlsxBuf = buildXlsxBuffer(
      ['原始行号', '用户账号', '手机号码', '错误原因'],
      [
        ['503', 'e2e_bad_1', '123bad', '手机号格式不正确'],
        ['504', 'e2e_bad_2', '13900001111', '邮箱格式不正确'],
      ],
      '导入纠错清单',
    );
    const parsed = parseXlsxBuffer(xlsxBuf);
    parsed.sheets[0]!.comments.push({ ref: 'A1', row: 1, col: 0, text: '表头填写规范提示' });
    const check = validateErrorSplitWorkbook(parsed, 2, ['e2e_bad_1', 'e2e_bad_2']);
    expect(check.valid, check.reason).toBe(true);

    parsed.sheets[0]!.comments.push({ ref: 'B2', row: 2, col: 1, text: '数据行违规批注' });
    const checkWithDataComment = validateErrorSplitWorkbook(parsed, 2, ['e2e_bad_1', 'e2e_bad_2']);
    expect(checkWithDataComment.valid).toBe(false);
    expect(checkWithDataComment.reason).toContain('数据行');
  });

  it('verifies immutable rerun chain and zero plaintext in redis entries', () => {
    const sourceRow: ExtAsyncTaskDbRow = {
      id: '100',
      tenant_id: '10',
      task_code: 'sys_user_export',
      task_name: '导出',
      task_type: 'EXPORT',
      commit_mode: 'READ_ONLY',
      rerun_from_task_id: null,
      status: 'SUCCESS',
      progress: 100,
      total_count: 20,
      processed_count: 20,
      success_count: 20,
      fail_count: 0,
      error_code: null,
      error_message: null,
      operator_user_id: '1',
      operator_username: 'u1',
      params_json: 'v1:abc',
      params_display_json: '{}',
      result_summary_json: null,
      source_object_key: null,
      source_cleaned: 1,
      artifact_object_key: 'task-center/artifact/10/20261215/100.xlsx',
      artifact_filename: 'a.xlsx',
      artifact_cleaned: 0,
    };
    const rerunRow: ExtAsyncTaskDbRow = {
      ...sourceRow,
      id: '101',
      rerun_from_task_id: '100',
      artifact_object_key: 'task-center/artifact/10/20261215/101.xlsx',
    };

    expect(() =>
      assertRerunChainImmutable(sourceRow, rerunRow, {
        status: 'SUCCESS',
        totalCount: 20,
        successCount: 20,
        failCount: 0,
      }),
    ).not.toThrow();

    expect(() =>
      assertRedisTaskCenterValuesZeroPlaintext(
        [{ key: 'solid:ext:task-center:progress:101', value: '{"progress":50}' }],
        ['Secret#123'],
      ),
    ).not.toThrow();

    expect(() =>
      assertRedisTaskCenterValuesZeroPlaintext(
        [{ key: 'solid:ext:task-center:progress:101', value: '{"leaked":"Secret#123"}' }],
        ['Secret#123'],
      ),
    ).toThrow();
  });
});
