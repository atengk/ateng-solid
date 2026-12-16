import { describe, expect, it } from 'vitest';
import {
  assertAdminProfileExcludesJobLocal,
  assertAdminProfileExtJobLocalOn,
  assertClusterRuntimeInfoValid,
  assertCronPreviewValid,
  assertDemoEchoAntiSpoofingLog,
  assertDemoEchoFailureLog,
  assertExtJobSnapshotMatchesLog,
  assertJobLocalEndpointNotFoundExtOff,
  assertJobLocalForbidden,
  assertMenuTreeExcludesExtJobLocal,
  assertMenuTreeHasExtJobLocal,
  BUILTIN_CLEANUP_JOB_NAME,
  EXT_JOB_LOCAL_CODES,
} from '../../src/core/ext-job-local-rules';
import type { ExtCheckableMenuNode } from '../../src/core/extension-off-rules';

/**
 * `ext-job-local` 平台轻量定时任务全栈验收纯规则离线单元测试。
 *
 * @author Ateng
 * @since 2026-12-08
 */

const PLATFORM_MENU_TREE_WITH_JOB: ExtCheckableMenuNode[] = [
  {
    id: '2000',
    menuType: 'M',
    title: '基础配置',
    path: '/config',
    children: [
      {
        id: '53000',
        menuType: 'C',
        title: '定时任务',
        path: '/ext/job-local',
        component: 'ext/job-local/index',
        children: [
          {
            id: '53001',
            menuType: 'F',
            title: '任务查询',
            perms: 'ext:job-local:list',
          },
        ],
      },
    ],
  },
];

const PURE_KERNEL_MENU_TREE: ExtCheckableMenuNode[] = [
  {
    id: '2000',
    menuType: 'M',
    title: '基础配置',
    path: '/config',
    children: [
      {
        id: '2100',
        menuType: 'C',
        title: '参数设置',
        path: '/system/config',
        component: 'system/config/index',
      },
    ],
  },
];

describe('ext-job-local domain assertion rules', () => {
  it('validates enabledExtensions and platform menu visibility accurately', () => {
    expect(() =>
      assertAdminProfileExtJobLocalOn(
        { enabledExtensions: ['file', 'job-local'] },
        'platform admin',
      ),
    ).not.toThrow();
    expect(() =>
      assertAdminProfileExtJobLocalOn({ enabledExtensions: ['file'] }, 'missing job-local'),
    ).toThrow(/job-local/);

    expect(() =>
      assertAdminProfileExcludesJobLocal({ enabledExtensions: ['file'] }, 'ext=off'),
    ).not.toThrow();
    expect(() =>
      assertAdminProfileExcludesJobLocal({ enabledExtensions: ['JOB-LOCAL'] }, 'leaked'),
    ).toThrow(/意外暴露/);

    expect(() =>
      assertMenuTreeHasExtJobLocal(PLATFORM_MENU_TREE_WITH_JOB, 'platform routes'),
    ).not.toThrow();
    expect(() => assertMenuTreeHasExtJobLocal(PURE_KERNEL_MENU_TREE, 'tenant routes')).toThrow(
      /缺少/,
    );

    expect(() =>
      assertMenuTreeExcludesExtJobLocal(PURE_KERNEL_MENU_TREE, 'tenant routes'),
    ).not.toThrow();
    expect(() =>
      assertMenuTreeExcludesExtJobLocal(PLATFORM_MENU_TREE_WITH_JOB, 'observation routes'),
    ).toThrow(/定时任务/);
  });

  it('validates ext=off 404 and tenant/cross-tenant 403 probe boundaries', () => {
    expect(() =>
      assertJobLocalEndpointNotFoundExtOff({ status: 404 }, 'ext=off GET /page'),
    ).not.toThrow();
    expect(() =>
      assertJobLocalEndpointNotFoundExtOff({ status: 200, code: 404 }, 'ext=off envelope 404'),
    ).not.toThrow();
    expect(() =>
      assertJobLocalEndpointNotFoundExtOff({ status: 200, code: 200 }, 'leaked endpoint'),
    ).toThrow(/404/);

    expect(() =>
      assertJobLocalForbidden({ status: 403, code: 403 }, 'tenant GET /page'),
    ).not.toThrow();
    expect(() =>
      assertJobLocalForbidden({ status: 200, code: 403 }, 'tenant biz 403'),
    ).not.toThrow();
    expect(() =>
      assertJobLocalForbidden({ status: 200, code: 200 }, 'bypass'),
    ).toThrow(/403/);
  });

  it('validates Cron 5-run preview strictly increasing order and exact count', () => {
    expect(() =>
      assertCronPreviewValid(
        {
          valid: true,
          nextExecutionTimes: [
            '2026-12-08 13:00:00',
            '2026-12-08 14:00:00',
            '2026-12-08 15:00:00',
            '2026-12-08 16:00:00',
            '2026-12-08 17:00:00',
          ],
        },
        5,
        'cron preview',
      ),
    ).not.toThrow();

    expect(() =>
      assertCronPreviewValid(
        {
          valid: true,
          nextExecutionTimes: ['2026-12-08 13:00:00', '2026-12-08 14:00:00'],
        },
        5,
        'short preview',
      ),
    ).toThrow(/5 条/);

    expect(() =>
      assertCronPreviewValid(
        {
          valid: true,
          nextExecutionTimes: [
            '2026-12-08 15:00:00',
            '2026-12-08 14:00:00',
            '2026-12-08 16:00:00',
            '2026-12-08 17:00:00',
            '2026-12-08 18:00:00',
          ],
        },
        5,
        'unordered preview',
      ),
    ).toThrow(/严格递增/);

    expect(() =>
      assertCronPreviewValid(
        {
          valid: true,
          zone: 'UTC',
          nextExecutionTimes: [
            '2026-12-08 13:00:00',
            '2026-12-08 14:00:00',
            '2026-12-08 15:00:00',
            '2026-12-08 16:00:00',
            '2026-12-08 17:00:00',
          ],
        },
        5,
        'utc preview',
        'UTC',
      ),
    ).not.toThrow();

    expect(() =>
      assertCronPreviewValid(
        {
          valid: true,
          zone: 'Asia/Shanghai',
          nextExecutionTimes: [
            '2026-12-08 13:00:00',
            '2026-12-08 14:00:00',
            '2026-12-08 15:00:00',
            '2026-12-08 16:00:00',
            '2026-12-08 17:00:00',
          ],
        },
        5,
        'mismatched zone preview',
        'UTC',
      ),
    ).toThrow(/UTC/);
  });

  it('validates cluster runtime status fields accurately', () => {
    expect(() =>
      assertClusterRuntimeInfoValid(
        {
          nodeId: 'node-01',
          zone: 'Asia/Shanghai',
          workerMode: 'VIRTUAL',
          activeExecutionCount: 1,
          registeredJobCount: 6,
        },
        'cluster runtime ok',
      ),
    ).not.toThrow();

    expect(() =>
      assertClusterRuntimeInfoValid(
        {
          nodeId: 'node-01',
          zone: '',
          workerMode: 'PLATFORM',
          activeExecutionCount: 0,
          registeredJobCount: 4,
        },
        'missing zone',
      ),
    ).toThrow(/zone/);

    expect(() =>
      assertClusterRuntimeInfoValid(
        {
          nodeId: 'node-01',
          zone: 'UTC',
          workerMode: 'PLATFORM',
          activeExecutionCount: -1,
          registeredJobCount: 4,
        },
        'negative active count',
      ),
    ).toThrow(/activeExecutionCount/);
  });

  it('validates anti-spoofing echo logs, simulated failure stack, and DB snapshot consistency', () => {
    expect(() =>
      assertDemoEchoAntiSpoofingLog(
        {
          status: 'SUCCESS',
          traceId: 'trace-real-987654',
          resultMsg: 'echo=e2e_msg_1, tenantId=0',
          logs: [
            'tenantId=0, userId=1001, paramKeys=[message]',
            'echoMessage=e2e_msg_1',
          ],
        },
        {
          expectedTenantId: '0',
          expectedUserId: '1001',
          expectedMessage: 'e2e_msg_1',
          forgedTraceId: 'e2e-forged-trace',
        },
        'anti-spoof',
      ),
    ).not.toThrow();

    expect(() =>
      assertDemoEchoAntiSpoofingLog(
        {
          status: 'SUCCESS',
          traceId: 'trace-real-987654',
          resultMsg: 'echo=e2e_msg_1, tenantId=0',
          logs: [
            'tenantId=0, userId=1001, paramKeys=[tenantId, message]',
            'echoMessage=e2e_msg_1',
          ],
        },
        {
          expectedTenantId: '0',
          expectedUserId: '1001',
          expectedMessage: 'e2e_msg_1',
        },
        'leaked reserved key',
      ),
    ).toThrow(/tenantId/);

    expect(() =>
      assertDemoEchoAntiSpoofingLog(
        {
          status: 'SUCCESS',
          traceId: 'e2e-forged-trace',
          resultMsg: 'echo=e2e_msg_1, tenantId=0',
          logs: ['tenantId=0, userId=1001, paramKeys=[message]', 'echoMessage=e2e_msg_1'],
        },
        {
          expectedTenantId: '0',
          expectedUserId: '1001',
          expectedMessage: 'e2e_msg_1',
          forgedTraceId: 'e2e-forged-trace',
        },
        'accepted forged traceId',
      ),
    ).toThrow(/伪造 traceId/);

    expect(() =>
      assertDemoEchoFailureLog(
        {
          status: 'FAILED',
          errorMessage: '演示任务模拟执行失败: e2e_fail_case',
          errorStack: 'java.lang.IllegalStateException: 演示任务模拟执行失败: e2e_fail_case\n\tat SolidDemoEchoJobHandler',
          logs: [
            'tenantId=0, userId=1001, paramKeys=[simulateFailure, message]',
            'simulateFailure=true，抛出模拟异常: e2e_fail_case',
          ],
        },
        'e2e_fail_case',
        'failure detail',
      ),
    ).not.toThrow();

    expect(() =>
      assertExtJobSnapshotMatchesLog(
        {
          id: '10001',
          job_name: BUILTIN_CLEANUP_JOB_NAME,
          job_source: 'STATIC',
          handler_code: null,
          status: 'RUNNING',
          last_fire_time: '2026-12-08 12:00:00',
          last_finish_time: '2026-12-08 12:00:01',
          last_duration_ms: 120,
          last_status: 'SUCCESS',
          last_trace_id: 'tr-123',
        },
        {
          id: '20001',
          job_name: BUILTIN_CLEANUP_JOB_NAME,
          trace_id: 'tr-123',
          trigger_type: 'MANUAL',
          fire_time: '2026-12-08 12:00:00',
          finish_time: '2026-12-08 12:00:01',
          duration_ms: 120,
          status: 'SUCCESS',
        },
        'snapshot match',
      ),
    ).not.toThrow();

    expect(EXT_JOB_LOCAL_CODES.JOB_STATIC_DELETE_FORBIDDEN).toBe(114006);
  });
});
