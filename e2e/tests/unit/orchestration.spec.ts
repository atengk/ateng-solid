import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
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
const SOLID_SCRIPT = './scripts/solid.sh';

function resolveBashExecutable(): string {
  if (process.platform === 'win32') {
    const candidates = [
      process.env.GIT_BASH_PATH,
      process.env.ProgramFiles ? path.join(process.env.ProgramFiles, 'Git', 'bin', 'bash.exe') : undefined,
      process.env['ProgramFiles(x86)']
        ? path.join(process.env['ProgramFiles(x86)'], 'Git', 'bin', 'bash.exe')
        : undefined,
      process.env.LOCALAPPDATA
        ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Git', 'bin', 'bash.exe')
        : undefined,
    ];
    for (const candidate of candidates) {
      if (candidate && fs.existsSync(candidate)) {
        return candidate;
      }
    }
  }
  return 'bash';
}

const BASH_BIN = resolveBashExecutable();

function runSolidCli(args: string[]): { status: number; output: string } {
  try {
    const stdout = execFileSync(BASH_BIN, [SOLID_SCRIPT, ...args], {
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

function runSolidCliAsync(args: string[]): Promise<{ status: number; output: string }> {
  return new Promise((resolve) => {
    execFile(
      BASH_BIN,
      [SOLID_SCRIPT, ...args],
      {
        cwd: ROOT_DIR,
        encoding: 'utf8',
      },
      (err, stdout, stderr) => {
        if (!err) {
          resolve({ status: 0, output: stdout });
          return;
        }
        const failed = err as { code?: number | string; status?: number };
        const status =
          typeof failed.code === 'number'
            ? failed.code
            : typeof failed.status === 'number'
              ? failed.status
              : 1;
        resolve({
          status,
          output: `${stdout ?? ''}\n${stderr ?? ''}`,
        });
      },
    );
  });
}

async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  async function consume(): Promise<void> {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      const item = items[current];
      if (item !== undefined) {
        results[current] = await worker(item);
      }
    }
  }

  const workerCount = Math.min(concurrency, items.length);
  await Promise.all(Array.from({ length: workerCount }, () => consume()));
  return results;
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

  it('resolves auth suite and captcha matrix slices without leaking @captcha-on into captcha-off runs', () => {
    expect(resolveSuiteExecutionSteps('auth', 'false', false, 'false', true)).toEqual([
      { label: 'auth-security', grep: '@auth-security', requireCaptchaEnabled: false },
    ]);
    expect(resolveSuiteExecutionSteps('auth', 'false', false, 'true', false)).toEqual([
      { label: 'auth-captcha', grep: '@captcha-on', requireCaptchaEnabled: true },
    ]);
    expect(resolveSuiteExecutionSteps('auth', 'false', false, 'matrix', false)).toEqual([
      { label: 'auth-captcha', grep: '@captcha-on', requireCaptchaEnabled: true },
      { label: 'auth-security', grep: '@auth-security', requireCaptchaEnabled: false },
    ]);

    expect(resolveSuiteExecutionSteps('all', 'matrix', false, 'false', false)).toEqual([
      {
        label: 'all (tenant=false)',
        grepInvert: '@tenant-on|@captcha-on|@ext-file|@ext-notice|@notice-degraded|@ext-openapi|@ext-auth-otp|@ext-job-local|@ext-auth-social|@ext-auth-mfa|@ext-open-platform|@ext-screen|@screen-degraded|@ext-message|@ext-task-center|@ext-audit-diff|@ext-sso-server|@ext-workflow|@ext-pay|@ext-document|@ext-i18n|@ext-ai|@ext-member|@ext-mall|@app-member|@app-mall|@ext-desktop|@ext-workspace|@desktop-core|@desktop-collab|@ext-portal|@portal-core|@portal-collab|@ext-job',
        requireTenantEnabled: false,
        requireCaptchaEnabled: false,
      },
      {
        label: 'all (tenant=true)',
        grep: '@tenant-on',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('all', 'false', false, 'matrix', false)).toEqual([
      {
        label: 'all (tenant=false)',
        grepInvert: '@tenant-on|@captcha-on|@ext-file|@ext-notice|@notice-degraded|@ext-openapi|@ext-auth-otp|@ext-job-local|@ext-auth-social|@ext-auth-mfa|@ext-open-platform|@ext-screen|@screen-degraded|@ext-message|@ext-task-center|@ext-audit-diff|@ext-sso-server|@ext-workflow|@ext-pay|@ext-document|@ext-i18n|@ext-ai|@ext-member|@ext-mall|@app-member|@app-mall|@ext-desktop|@ext-workspace|@desktop-core|@desktop-collab|@ext-portal|@portal-core|@portal-collab|@ext-job',
        requireTenantEnabled: false,
        requireCaptchaEnabled: false,
      },
      {
        label: 'all (captcha=true)',
        grep: '@captcha-on',
        requireCaptchaEnabled: true,
      },
    ]);

    expect(resolveSuiteExecutionSteps('all', 'false', false, undefined, true)).toEqual([
      {
        label: 'all (captcha=true)',
        grep: '@captcha-on',
        requireCaptchaEnabled: true,
      },
    ]);

    expect(resolveSuiteExecutionSteps('all', 'matrix', false, undefined, undefined)).toEqual([
      {
        label: 'all (tenant=false)',
        grepInvert: '@tenant-on|@ext-file|@ext-notice|@notice-degraded|@ext-openapi|@ext-auth-otp|@ext-job-local|@ext-auth-social|@ext-auth-mfa|@ext-open-platform|@ext-screen|@screen-degraded|@ext-message|@ext-task-center|@ext-audit-diff|@ext-sso-server|@ext-workflow|@ext-pay|@ext-document|@ext-i18n|@ext-ai|@ext-member|@ext-mall|@app-member|@app-mall|@ext-desktop|@ext-workspace|@desktop-core|@desktop-collab|@ext-portal|@portal-core|@portal-collab|@ext-job',
        requireTenantEnabled: false,
      },
      {
        label: 'all (tenant=true)',
        grep: '@tenant-on',
        requireTenantEnabled: true,
      },
    ]);
  });

  it('serializes resolve-steps CLI lines cleanly without colliding with Playwright regex alternation pipes', () => {
    const cliScript = path.join(ROOT_DIR, 'e2e', 'src', 'core', 'orchestration.ts');
    const output = execFileSync(
      'node',
      [
        cliScript,
        'resolve-steps',
        '--suite=all',
        '--tenant-option=matrix',
        '--detected-tenant=false',
        '--captcha-option=matrix',
        '--detected-captcha=',
      ],
      { cwd: ROOT_DIR, encoding: 'utf8' },
    );
    const lines = output.trim().split(/\r?\n/);
    expect(lines).toEqual([
      'all (tenant=false);grep-invert;@tenant-on|@captcha-on|@ext-file|@ext-notice|@notice-degraded|@ext-openapi|@ext-auth-otp|@ext-job-local|@ext-auth-social|@ext-auth-mfa|@ext-open-platform|@ext-screen|@screen-degraded|@ext-message|@ext-task-center|@ext-audit-diff|@ext-sso-server|@ext-workflow|@ext-pay|@ext-document|@ext-i18n|@ext-ai|@ext-member|@ext-mall|@app-member|@app-mall|@ext-desktop|@ext-workspace|@desktop-core|@desktop-collab|@ext-portal|@portal-core|@portal-collab|@ext-job;false;false',
      'all (tenant=true);grep;@tenant-on;true;false',
      'all (captcha=true);grep;@captcha-on;;true',
    ]);
  });

  it('resolves cloud suite slices and excludes @cloud from monolith all-mode runs', () => {
    expect(resolveSuiteExecutionSteps('cloud', 'false', false, 'false', false, 'cloud')).toEqual([
      {
        label: 'cloud (tenant=false)',
        grep: '@cloud-base',
        requireTenantEnabled: false,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('cloud', 'true', false, 'false', false, 'cloud')).toEqual([
      {
        label: 'cloud (tenant=true)',
        grep: '@cloud',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('cloud', 'matrix', false, 'false', false, 'cloud')).toEqual([
      {
        label: 'cloud (tenant=false)',
        grep: '@cloud-base',
        requireTenantEnabled: false,
        requireCaptchaEnabled: false,
      },
      {
        label: 'cloud (tenant=true)',
        grep: '@cloud',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('all', 'matrix', false, 'false', false, 'monolith')).toEqual([
      {
        label: 'all (tenant=false)',
        grepInvert: '@tenant-on|@captcha-on|@ext-file|@ext-notice|@notice-degraded|@ext-openapi|@ext-auth-otp|@ext-job-local|@ext-auth-social|@ext-auth-mfa|@ext-open-platform|@ext-screen|@screen-degraded|@ext-message|@ext-task-center|@ext-audit-diff|@ext-sso-server|@ext-workflow|@ext-pay|@ext-document|@ext-i18n|@ext-ai|@ext-member|@ext-mall|@app-member|@app-mall|@ext-desktop|@ext-workspace|@desktop-core|@desktop-collab|@ext-portal|@portal-core|@portal-collab|@ext-job|@cloud',
        requireTenantEnabled: false,
        requireCaptchaEnabled: false,
      },
      {
        label: 'all (tenant=true)',
        grep: '@tenant-on',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('all', 'matrix', false, 'false', false, 'cloud')).toEqual([
      {
        label: 'all (tenant=false)',
        grepInvert: '@tenant-on|@captcha-on|@ext-file|@ext-notice|@notice-degraded|@ext-openapi|@ext-auth-otp|@ext-job-local|@ext-auth-social|@ext-auth-mfa|@ext-open-platform|@ext-screen|@screen-degraded|@ext-message|@ext-task-center|@ext-audit-diff|@ext-sso-server|@ext-workflow|@ext-pay|@ext-document|@ext-i18n|@ext-ai|@ext-member|@ext-mall|@app-member|@app-mall|@ext-desktop|@ext-workspace|@desktop-core|@desktop-collab|@ext-portal|@portal-core|@portal-collab|@ext-job|@cloud-tenant',
        requireTenantEnabled: false,
        requireCaptchaEnabled: false,
      },
      {
        label: 'all (tenant=true)',
        grep: '@tenant-on|@cloud',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves ext-file suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-file', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-file (monolith)',
        grep: '@ext-file',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-file', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-file (cloud)',
        grep: '@ext-file',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves ext-notice suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-notice', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-notice (monolith)',
        grep: '@ext-notice',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-notice', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-notice (cloud)',
        grep: '@ext-notice',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves ext-openapi suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-openapi', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-openapi (monolith)',
        grep: '@ext-openapi',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-openapi', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-openapi (cloud)',
        grep: '@ext-openapi',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves ext-auth-otp suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-auth-otp', 'true', true, 'true', true, 'monolith')).toEqual([
      {
        label: 'ext-auth-otp (monolith)',
        grep: '@ext-auth-otp',
        requireTenantEnabled: true,
        requireCaptchaEnabled: true,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-auth-otp', 'true', true, 'true', true, 'cloud')).toEqual([
      {
        label: 'ext-auth-otp (cloud)',
        grep: '@ext-auth-otp',
        requireTenantEnabled: true,
        requireCaptchaEnabled: true,
      },
    ]);
  });

  it('resolves ext-job-local suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-job-local', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-job-local (monolith)',
        grep: '@ext-job-local',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-job-local', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-job-local (cloud)',
        grep: '@ext-job-local',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves ext-auth-social suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-auth-social', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-auth-social (monolith)',
        grep: '@ext-auth-social',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-auth-social', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-auth-social (cloud)',
        grep: '@ext-auth-social',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves ext-auth-mfa suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-auth-mfa', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-auth-mfa-core (monolith)',
        grep: '@ext-auth-mfa-core',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
      {
        label: 'ext-auth-mfa-enforce (monolith)',
        grep: '@ext-auth-mfa-enforce',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-auth-mfa', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-auth-mfa-core (cloud)',
        grep: '@ext-auth-mfa-core',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
      {
        label: 'ext-auth-mfa-enforce (cloud)',
        grep: '@ext-auth-mfa-enforce',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves ext-open-platform suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-open-platform', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-open-platform (monolith)',
        grep: '@ext-open-platform',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-open-platform', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-open-platform (cloud)',
        grep: '@ext-open-platform',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves ext-screen suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-screen', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-screen (monolith)',
        grep: '@ext-screen',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-screen', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-screen (cloud)',
        grep: '@ext-screen',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves ext-message suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-message', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-message (monolith)',
        grep: '@ext-message',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-message', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-message (cloud)',
        grep: '@ext-message',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves ext-task-center suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-task-center', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-task-center (monolith)',
        grep: '@ext-task-center',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-task-center', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-task-center (cloud)',
        grep: '@ext-task-center',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves ext-audit-diff suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-audit-diff', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-audit-diff (monolith)',
        grep: '@ext-audit-diff',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-audit-diff', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-audit-diff (cloud)',
        grep: '@ext-audit-diff',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves ext-sso-server suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-sso-server', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-sso-server (monolith)',
        grep: '@ext-sso-server',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-sso-server', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-sso-server (cloud)',
        grep: '@ext-sso-server',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves ext-workflow suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-workflow', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-workflow (monolith)',
        grep: '@ext-workflow',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-workflow', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-workflow (cloud)',
        grep: '@ext-workflow',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves ext-pay suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-pay', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-pay (monolith)',
        grep: '@ext-pay',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-pay', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-pay (cloud)',
        grep: '@ext-pay',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves ext-document suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-document', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-document (monolith)',
        grep: '@ext-document',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-document', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-document (cloud)',
        grep: '@ext-document',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves ext-i18n suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-i18n', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-i18n (monolith)',
        grep: '@ext-i18n',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-i18n', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-i18n (cloud)',
        grep: '@ext-i18n',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves ext-ai suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-ai', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-ai (monolith)',
        grep: '@ext-ai',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-ai', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-ai (cloud)',
        grep: '@ext-ai',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves ext-member, ext-mall, and aggregate mp suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-member', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-member (monolith)',
        grep: '@ext-member',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
    expect(resolveSuiteExecutionSteps('ext-member', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-member (cloud)',
        grep: '@ext-member',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-mall', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-mall (monolith)',
        grep: '@ext-mall',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
    expect(resolveSuiteExecutionSteps('ext-mall', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-mall (cloud)',
        grep: '@ext-mall',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('mp', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-member (monolith)',
        grep: '@ext-member',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
      {
        label: 'ext-mall (monolith)',
        grep: '@ext-mall',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
    expect(resolveSuiteExecutionSteps('mp', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-member (cloud)',
        grep: '@ext-member',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
      {
        label: 'ext-mall (cloud)',
        grep: '@ext-mall',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves 27th aggregate native app suite slices cleanly in monolith and cloud modes', () => {
    expect(resolveSuiteExecutionSteps('app', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'app-member (monolith)',
        grep: '@app-member',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
      {
        label: 'app-mall (monolith)',
        grep: '@app-mall',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('app', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'app-member (cloud)',
        grep: '@app-member',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
      {
        label: 'app-mall (cloud)',
        grep: '@app-mall',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves 28th~30th ext-desktop, ext-workspace, and aggregate desktop suite slices cleanly', () => {
    expect(resolveSuiteExecutionSteps('ext-desktop', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-desktop (monolith)',
        grep: '@ext-desktop',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
    expect(resolveSuiteExecutionSteps('ext-desktop', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-desktop (cloud)',
        grep: '@ext-desktop',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('ext-workspace', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-workspace (monolith)',
        grep: '@ext-workspace',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
    expect(resolveSuiteExecutionSteps('ext-workspace', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-workspace (cloud)',
        grep: '@ext-workspace',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('desktop', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'desktop-core (monolith)',
        grep: '@desktop-core',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
      {
        label: 'desktop-collab (monolith)',
        grep: '@desktop-collab',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
    expect(resolveSuiteExecutionSteps('desktop', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'desktop-core (cloud)',
        grep: '@desktop-core',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
      {
        label: 'desktop-collab (cloud)',
        grep: '@desktop-collab',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves 31st~32nd ext-portal and aggregate portal suite slices cleanly in monolith and cloud modes', () => {
    expect(resolveSuiteExecutionSteps('ext-portal', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-portal (monolith)',
        grep: '@ext-portal',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
    expect(resolveSuiteExecutionSteps('ext-portal', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-portal (cloud)',
        grep: '@ext-portal',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);

    expect(resolveSuiteExecutionSteps('portal', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'portal-core (monolith)',
        grep: '@portal-core',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
      {
        label: 'portal-collab (monolith)',
        grep: '@portal-collab',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
    expect(resolveSuiteExecutionSteps('portal', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'portal-core (cloud)',
        grep: '@portal-core',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
      {
        label: 'portal-collab (cloud)',
        grep: '@portal-collab',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });

  it('resolves 33rd ext-job suite slices cleanly in monolith and cloud modes', () => {
    expect(resolveSuiteExecutionSteps('ext-job', 'true', true, 'false', false, 'monolith')).toEqual([
      {
        label: 'ext-job (monolith)',
        grep: '@ext-job',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
    expect(resolveSuiteExecutionSteps('ext-job', 'true', true, 'false', false, 'cloud')).toEqual([
      {
        label: 'ext-job (cloud)',
        grep: '@ext-job',
        requireTenantEnabled: true,
        requireCaptchaEnabled: false,
      },
    ]);
  });
});

describe('scripts/solid.sh test matrix flags', () => {
  it('documents --tenant, --suite auth, and --captcha matrix options in help output', { timeout: 30_000 }, async () => {
    const res = await runSolidCliAsync(['help']);
    expect(res.status).toBe(0);
    expect(res.output).toContain('--tenant');
    expect(res.output).toContain('--suite');
    expect(res.output).toContain('auth');
    expect(res.output).toContain('matrix');
    expect(res.output).toContain('ext-file');
    expect(res.output).toContain('ext-notice');
    expect(res.output).toContain('ext-openapi');
    expect(res.output).toContain('ext-auth-otp');
    expect(res.output).toContain('ext-job-local');
    expect(res.output).toContain('ext-auth-social');
    expect(res.output).toContain('ext-auth-mfa');
    expect(res.output).toContain('ext-open-platform');
    expect(res.output).toContain('ext-screen');
    expect(res.output).toContain('ext-message');
    expect(res.output).toContain('ext-task-center');
    expect(res.output).toContain('ext-audit-diff');
    expect(res.output).toContain('ext-sso-server');
    expect(res.output).toContain('ext-workflow');
    expect(res.output).toContain('ext-pay');
    expect(res.output).toContain('ext-document');
    expect(res.output).toContain('ext-i18n');
    expect(res.output).toContain('ext-ai');
    expect(res.output).toContain('ext-member');
    expect(res.output).toContain('ext-mall');
    expect(res.output).toContain('mp');
    expect(res.output).toContain('app');
    expect(res.output).toContain('ext-desktop');
    expect(res.output).toContain('ext-workspace');
    expect(res.output).toContain('desktop');
    expect(res.output).toContain('ext-portal');
    expect(res.output).toContain('ext-job');
    expect(res.output).toContain('portal-web');
    expect(res.output).toContain('--apk');
    expect(res.output).toContain('--native');
    expect(res.output).toContain('--frontend-only');
    expect(res.output).toContain('--bundle');
  });

  it('rejects invalid --tenant, invalid --suite, contradictory flags, and remote matrix switches', { timeout: 60_000 }, async () => {
    const cases: Array<{ args: string[]; expectedContains?: string }> = [
      { args: ['test', '--tenant', 'maybe'], expectedContains: '--tenant' },
      { args: ['test', '--suite', 'unknown'], expectedContains: '--suite' },
      { args: ['test', '--smoke', '--suite', 'tenant'] },
      { args: ['test', '--suite', 'tenant', '--tenant', 'matrix', '--allow-remote'] },
      { args: ['test', '--suite', 'auth', '--captcha', 'matrix', '--allow-remote'] },
      { args: ['test', '--smoke', '--captcha', 'true'] },
      { args: ['test', '--suite', 'tenant', '--captcha', 'true'] },
      { args: ['test', '--mode', 'monolith', '--suite', 'cloud'], expectedContains: '仅支持 --mode cloud' },
      { args: ['test', '--suite', 'cloud', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-file', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-notice', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-openapi', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-auth-otp', '--captcha', 'false'] },
      { args: ['test', '--suite', 'ext-job-local', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-auth-social', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-auth-mfa', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-open-platform', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-screen', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-message', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-task-center', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-audit-diff', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-sso-server', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-workflow', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-pay', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-document', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-i18n', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-ai', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-member', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-mall', '--captcha', 'true'] },
      { args: ['test', '--suite', 'mp', '--captcha', 'true'] },
      { args: ['test', '--suite', 'app', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-desktop', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-workspace', '--captcha', 'true'] },
      { args: ['test', '--suite', 'desktop', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-portal', '--captcha', 'true'] },
      { args: ['test', '--suite', 'portal', '--captcha', 'true'] },
      { args: ['test', '--suite', 'ext-job', '--captcha', 'true'] },
      { args: ['build', 'server', '--apk'], expectedContains: '--apk' },
      { args: ['start', 'app'], expectedContains: 'flutter run' },
      { args: ['stop', 'app'], expectedContains: 'flutter run' },
      { args: ['restart', 'app'], expectedContains: 'flutter run' },
      { args: ['logs', 'app'], expectedContains: 'flutter run' },
      { args: ['test', 'app'], expectedContains: 'flutter test' },
      { args: ['start', 'desktop', '--native', '--fg'], expectedContains: '--fg' },
      { args: ['start', 'desktop', '--native', '--preview'], expectedContains: '--preview' },
      { args: ['start', 'desktop', '--native', '--web-port', '28009'], expectedContains: '28003' },
      { args: ['build', 'desktop', '--bundle', '--frontend-only'], expectedContains: '互斥' },
      { args: ['build', 'server', '--frontend-only'], expectedContains: '--frontend-only' },
      { args: ['test', 'desktop'], expectedContains: 'solid.sh test all --suite desktop' },
      { args: ['test', 'portal-web'], expectedContains: 'solid.sh test all --suite portal' },
    ];

    const results = await runWithConcurrency(cases, 4, (item) => runSolidCliAsync(item.args));
    results.forEach((res, idx) => {
      const expectedContains = cases[idx]?.expectedContains;
      expect(res.status).not.toBe(0);
      if (expectedContains) {
        expect(res.output).toContain(expectedContains);
      }
    });
  });
});
