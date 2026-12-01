import { pathToFileURL } from 'node:url';

/**
 * 全栈矩阵结合测试编排决策纯模块：计算服务启停切换/还原方案与 Playwright 分层切片计划。
 *
 * @author Ateng
 * @since 2026-12-01
 */

export type TestSuiteTier = 'all' | 'smoke' | 'tenant';
export type TenantMatrixOption = 'true' | 'false' | 'matrix';
export type ServerMode = 'monolith' | 'cloud';

export interface ServerRuntimeSnapshot {
  reachable: boolean;
  runningMode?: ServerMode;
  captchaEnabled?: boolean;
  tenantEnabled?: boolean;
}

export interface ServerTransitionRequest {
  allowRemote: boolean;
  targetMode?: ServerMode;
  desiredCaptcha?: boolean;
  desiredTenant?: boolean;
}

export interface ServerTransitionPlan {
  action: 'reuse' | 'start' | 'restart' | 'error';
  restoreMode: 'none' | 'stop' | 'restart' | 'restore-mode';
  stopPreviousMode?: ServerMode;
  restorePreviousMode?: ServerMode;
  targetCaptcha?: boolean;
  targetTenant?: boolean;
  restoreCaptcha?: boolean;
  restoreTenant?: boolean;
  reason?: string;
}

export interface SuiteExecutionStep {
  label: string;
  grep?: string;
  grepInvert?: string;
  requireTenantEnabled?: boolean;
}

/**
 * 依据当前后端运行状态与测试诉求，决策直连复用、按需临时拉起或切换重启与测后还原策略。
 *
 * @param snapshot 当前服务探测快照（连通性、运行模式与验证码/多租户开关状态）
 * @param request  本次测试请求的模式、开关期望与远端授权标志
 * @return 服务状态转换与恢复计划
 */
export function planServerStateTransition(
  snapshot: ServerRuntimeSnapshot,
  request: ServerTransitionRequest,
): ServerTransitionPlan {
  const hasFlagRequest =
    request.desiredCaptcha !== undefined || request.desiredTenant !== undefined;
  const modeMismatch =
    request.targetMode !== undefined &&
    snapshot.runningMode !== undefined &&
    snapshot.runningMode !== request.targetMode;

  if (request.allowRemote) {
    if (!snapshot.reachable) {
      return {
        action: 'error',
        restoreMode: 'none',
        reason: '远端后端当前不可达，禁止脚本重启远端服务',
      };
    }
    const captchaMismatch =
      request.desiredCaptcha !== undefined && snapshot.captchaEnabled !== request.desiredCaptcha;
    const tenantMismatch =
      request.desiredTenant !== undefined && snapshot.tenantEnabled !== request.desiredTenant;
    if (captchaMismatch || tenantMismatch) {
      return {
        action: 'error',
        restoreMode: 'none',
        reason: '远端后端开关状态与请求参数不一致，禁止脚本重启远端服务',
      };
    }
    return { action: 'reuse', restoreMode: 'none' };
  }

  const targetCaptcha = request.desiredCaptcha ?? snapshot.captchaEnabled ?? true;
  const targetTenant = request.desiredTenant ?? snapshot.tenantEnabled ?? false;

  if (modeMismatch && snapshot.runningMode) {
    return {
      action: 'start',
      restoreMode: 'restore-mode',
      stopPreviousMode: snapshot.runningMode,
      restorePreviousMode: snapshot.runningMode,
      targetCaptcha,
      targetTenant,
      restoreCaptcha: snapshot.captchaEnabled ?? true,
      restoreTenant: snapshot.tenantEnabled ?? false,
    };
  }

  if (!hasFlagRequest) {
    if (!snapshot.reachable) {
      return {
        action: 'error',
        restoreMode: 'none',
        reason: '本地后端服务未运行，请先运行 bash scripts/solid.sh start，或显式传入 --captcha/--tenant 自动拉起',
      };
    }
    return { action: 'reuse', restoreMode: 'none' };
  }

  if (!snapshot.reachable) {
    return {
      action: 'start',
      restoreMode: 'stop',
      targetCaptcha,
      targetTenant,
    };
  }

  const captchaMatched =
    request.desiredCaptcha === undefined || snapshot.captchaEnabled === request.desiredCaptcha;
  const tenantMatched =
    request.desiredTenant === undefined || snapshot.tenantEnabled === request.desiredTenant;

  if (captchaMatched && tenantMatched) {
    return { action: 'reuse', restoreMode: 'none' };
  }

  return {
    action: 'restart',
    restoreMode: 'restart',
    targetCaptcha,
    targetTenant,
    restoreCaptcha: snapshot.captchaEnabled ?? true,
    restoreTenant: snapshot.tenantEnabled ?? false,
  };
}

/**
 * 将测试分层与多租户开关组合映射为有序的 Playwright 切片执行步骤。
 *
 * @param suite                 目标测试分层（`all`/`smoke`/`tenant`）
 * @param tenantOption          显式传入的 `--tenant` 选项（可选）
 * @param detectedTenantEnabled 当前探测到的后端 `tenantEnabled` 状态
 * @return 有序测试执行步骤列表
 */
export function resolveSuiteExecutionSteps(
  suite: TestSuiteTier,
  tenantOption: TenantMatrixOption | undefined,
  detectedTenantEnabled: boolean,
): SuiteExecutionStep[] {
  switch (suite) {
    case 'smoke':
      return [{ label: 'smoke', grep: '@smoke' }];
    case 'tenant': {
      if (tenantOption === 'matrix') {
        return [
          { label: 'tenant-off', grep: '@tenant-off', requireTenantEnabled: false },
          { label: 'tenant-on', grep: '@tenant-on', requireTenantEnabled: true },
        ];
      }
      const useEnabled =
        tenantOption !== undefined ? tenantOption === 'true' : detectedTenantEnabled;
      return useEnabled
        ? [{ label: 'tenant-on', grep: '@tenant-on', requireTenantEnabled: true }]
        : [{ label: 'tenant-off', grep: '@tenant-off', requireTenantEnabled: false }];
    }
    case 'all': {
      if (tenantOption === 'matrix') {
        return [
          {
            label: 'all (tenant=false)',
            grepInvert: '@tenant-on',
            requireTenantEnabled: false,
          },
          {
            label: 'all (tenant=true)',
            grep: '@tenant-on',
            requireTenantEnabled: true,
          },
        ];
      }
      const useEnabled =
        tenantOption !== undefined ? tenantOption === 'true' : detectedTenantEnabled;
      return useEnabled
        ? [{ label: 'all (tenant=true)', grepInvert: '@tenant-off', requireTenantEnabled: true }]
        : [{ label: 'all (tenant=false)', grepInvert: '@tenant-on', requireTenantEnabled: false }];
    }
  }
}

function parseBoolArg(raw: string | undefined): boolean | undefined {
  if (raw === 'true') {
    return true;
  }
  if (raw === 'false') {
    return false;
  }
  return undefined;
}

function parseModeArg(raw: string | undefined): ServerMode | undefined {
  if (raw === 'monolith' || raw === 'cloud') {
    return raw;
  }
  return undefined;
}

function parseCliFlags(argv: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (const arg of argv) {
    if (!arg.startsWith('--')) {
      continue;
    }
    const eqIndex = arg.indexOf('=');
    if (eqIndex > 2) {
      result[arg.slice(2, eqIndex)] = arg.slice(eqIndex + 1);
    }
  }
  return result;
}

function runCli(argv: string[]): void {
  const [command, ...rest] = argv;
  const flags = parseCliFlags(rest);

  if (command === 'plan-transition') {
    const plan = planServerStateTransition(
      {
        reachable: flags.reachable === 'true',
        runningMode: parseModeArg(flags['running-mode']),
        captchaEnabled: parseBoolArg(flags.captcha),
        tenantEnabled: parseBoolArg(flags.tenant),
      },
      {
        allowRemote: flags['allow-remote'] === 'true',
        targetMode: parseModeArg(flags['target-mode']),
        desiredCaptcha: parseBoolArg(flags['desired-captcha']),
        desiredTenant: parseBoolArg(flags['desired-tenant']),
      },
    );
    process.stdout.write(
      [
        plan.action,
        plan.restoreMode,
        plan.stopPreviousMode ?? '',
        plan.restorePreviousMode ?? '',
        plan.targetCaptcha === undefined ? '' : String(plan.targetCaptcha),
        plan.targetTenant === undefined ? '' : String(plan.targetTenant),
        plan.restoreCaptcha === undefined ? '' : String(plan.restoreCaptcha),
        plan.restoreTenant === undefined ? '' : String(plan.restoreTenant),
        plan.reason ?? '',
      ].join('|'),
    );
    return;
  }

  if (command === 'resolve-steps') {
    const suite = (flags.suite || 'all') as TestSuiteTier;
    const tenantOption =
      flags['tenant-option'] === 'true' ||
      flags['tenant-option'] === 'false' ||
      flags['tenant-option'] === 'matrix'
        ? (flags['tenant-option'] as TenantMatrixOption)
        : undefined;
    const steps = resolveSuiteExecutionSteps(
      suite,
      tenantOption,
      flags['detected-tenant'] === 'true',
    );
    const lines = steps.map((step) => {
      const grepMode = step.grep ? 'grep' : step.grepInvert ? 'grep-invert' : 'none';
      const grepPattern = step.grep ?? step.grepInvert ?? '';
      const requiredTenant =
        step.requireTenantEnabled === undefined ? '' : String(step.requireTenantEnabled);
      return [step.label, grepMode, grepPattern, requiredTenant].join('|');
    });
    process.stdout.write(lines.join('\n'));
    return;
  }

  throw new Error(`Unsupported orchestration CLI command: ${command ?? ''}`);
}

const isEntrypoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  runCli(process.argv.slice(2));
}
