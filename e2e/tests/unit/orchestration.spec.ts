import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  planServerStateTransition,
  resolveSuiteExecutionSteps,
} from '../../src/core/orchestration';

/**
 * 全栈矩阵编排决策与 `scripts/solid.sh test` 参数/生命周期回归测试。
 *
 * @author Ateng
 * @since 2026-12-01
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '../../..');
const SOLID_SCRIPT = path.join(ROOT_DIR, 'scripts', 'solid.sh');

function runSolidCli(args: string[]): { status: number; output: string } {
  try {
    const stdout = execFileSync('bash', [SOLID_SCRIPT, ...args], {
      cwd: ROOT_DIR,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { status: 0, output: stdout };
  } catch (err) {
    const failed = err as { status?: number; stdout?: string; stderr?: string };
    return {
      status: failed.status ?? 1,
      output: `${failed.stdout ?? ''}\n${failed.stderr ?? ''}`,
    };
  }
}

describe('matrix test orchestration planner', () => {
  it('reuses running backend without restart in fast-run or matching state mode', () => {
    const fastRun = planServerStateTransition(
      { reachable: true, captchaEnabled: true, tenantEnabled: false },
      { allowRemote: false },
    );
    expect(fastRun).toEqual({
      action: 'reuse',
      restoreMode: 'none',
    });

    const alreadyMatched = planServerStateTransition(
      { reachable: true, captchaEnabled: false, tenantEnabled: true },
      { allowRemote: false, desiredCaptcha: false, desiredTenant: true },
    );
    expect(alreadyMatched).toEqual({
      action: 'reuse',
      restoreMode: 'none',
    });
  });

  it('starts stopped local backend temporarily and plans stop restore on exit', () => {
    const plan = planServerStateTransition(
      { reachable: false },
      { allowRemote: false, desiredCaptcha: false, desiredTenant: true },
    );
    expect(plan).toEqual({
      action: 'start',
      targetCaptcha: false,
      targetTenant: true,
      restoreMode: 'stop',
    });
  });

  it('restarts running local backend on mismatched flags and restores previous values', () => {
    const plan = planServerStateTransition(
      { reachable: true, captchaEnabled: true, tenantEnabled: false },
      { allowRemote: false, desiredTenant: true },
    );
    expect(plan).toEqual({
      action: 'restart',
      targetCaptcha: true,
      targetTenant: true,
      restoreMode: 'restart',
      restoreCaptcha: true,
      restoreTenant: false,
    });
  });

  it('switches incompatible local backend mode and plans restore back to previous mode', () => {
    const switchPlan = planServerStateTransition(
      { reachable: true, runningMode: 'monolith', captchaEnabled: true, tenantEnabled: false },
      { allowRemote: false, targetMode: 'cloud', desiredCaptcha: false, desiredTenant: true },
    );
    expect(switchPlan).toEqual({
      action: 'start',
      restoreMode: 'restore-mode',
      stopPreviousMode: 'monolith',
      restorePreviousMode: 'monolith',
      targetCaptcha: false,
      targetTenant: true,
      restoreCaptcha: true,
      restoreTenant: false,
    });
  });

  it('rejects unreachable local fast-run without startup flags', () => {
    const plan = planServerStateTransition(
      { reachable: false },
      { allowRemote: false },
    );
    expect(plan.action).toBe('error');
    expect(plan.reason).toContain('solid.sh start');
  });

  it('blocks remote restart when allowRemote is true and remote flags mismatch', () => {
    const mismatch = planServerStateTransition(
      { reachable: true, captchaEnabled: true, tenantEnabled: false },
      { allowRemote: true, desiredTenant: true },
    );
    expect(mismatch.action).toBe('error');
    expect(mismatch.reason).toContain('禁止脚本重启远端服务');
  });

  it('resolves tenant suite grep slices for disabled, enabled, and dual matrix modes', () => {
    expect(resolveSuiteExecutionSteps('tenant', 'false', true)).toEqual([
      { label: 'tenant-off', grep: '@tenant-off', requireTenantEnabled: false },
    ]);
    expect(resolveSuiteExecutionSteps('tenant', 'true', false)).toEqual([
      { label: 'tenant-on', grep: '@tenant-on', requireTenantEnabled: true },
    ]);
    expect(resolveSuiteExecutionSteps('tenant', undefined, false)).toEqual([
      { label: 'tenant-off', grep: '@tenant-off', requireTenantEnabled: false },
    ]);
    expect(resolveSuiteExecutionSteps('tenant', 'matrix', false)).toEqual([
      { label: 'tenant-off', grep: '@tenant-off', requireTenantEnabled: false },
      { label: 'tenant-on', grep: '@tenant-on', requireTenantEnabled: true },
    ]);
    expect(resolveSuiteExecutionSteps('smoke', 'true', true)).toEqual([
      { label: 'smoke', grep: '@smoke' },
    ]);
  });
});

describe('scripts/solid.sh test matrix flags', () => {
  it('documents --tenant and --suite options in help output', () => {
    const res = runSolidCli(['help']);
    expect(res.status).toBe(0);
    expect(res.output).toContain('--tenant');
    expect(res.output).toContain('--suite');
  });

  it('rejects invalid --tenant, invalid --suite, and contradictory --smoke + --suite', () => {
    const badTenant = runSolidCli(['test', '--tenant', 'maybe']);
    expect(badTenant.status).not.toBe(0);
    expect(badTenant.output).toContain('--tenant');

    const badSuite = runSolidCli(['test', '--suite', 'unknown']);
    expect(badSuite.status).not.toBe(0);
    expect(badSuite.output).toContain('--suite');

    const conflict = runSolidCli(['test', '--smoke', '--suite', 'tenant']);
    expect(conflict.status).not.toBe(0);

    const remoteMatrix = runSolidCli(['test', '--suite', 'tenant', '--tenant', 'matrix', '--allow-remote']);
    expect(remoteMatrix.status).not.toBe(0);
  });
});
