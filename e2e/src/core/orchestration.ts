import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * 全栈矩阵结合测试编排决策纯模块：计算服务启停切换/还原方案与 Playwright 分层切片计划。
 *
 * @author Ateng
 * @since 2026-12-01
 */

export type TestSuiteTier =
  | 'all'
  | 'smoke'
  | 'tenant'
  | 'auth'
  | 'cloud'
  | 'ext-file'
  | 'ext-notice'
  | 'ext-openapi'
  | 'ext-auth-otp'
  | 'ext-job-local'
  | 'ext-auth-social'
  | 'ext-auth-mfa'
  | 'ext-open-platform'
  | 'ext-screen'
  | 'ext-message'
  | 'ext-task-center'
  | 'ext-audit-diff'
  | 'ext-sso-server'
  | 'ext-workflow'
  | 'ext-pay'
  | 'ext-document'
  | 'ext-i18n'
  | 'ext-ai'
  | 'ext-member'
  | 'ext-mall'
  | 'mp'
  | 'app'
  | 'ext-desktop'
  | 'ext-workspace'
  | 'desktop'
  | 'ext-portal'
  | 'portal'
  | 'ext-job';
export type TenantMatrixOption = 'true' | 'false' | 'matrix';
export type CaptchaMatrixOption = 'true' | 'false' | 'matrix';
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
  requireCaptchaEnabled?: boolean;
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

function resolveTenantEnabledFlag(
  tenantOption: TenantMatrixOption | undefined,
  detectedTenantEnabled: boolean,
): boolean {
  return tenantOption !== undefined ? tenantOption === 'true' : detectedTenantEnabled;
}

function parseMatrixArg<T extends string>(
  raw: string | undefined,
  allowed: readonly T[],
): T | undefined {
  return raw !== undefined && (allowed as readonly string[]).includes(raw) ? (raw as T) : undefined;
}

function buildAllCaptchaOffSteps(
  tenantOption: TenantMatrixOption | undefined,
  detectedTenantEnabled: boolean,
  withCaptchaFlag: boolean,
  serverMode?: ServerMode,
): SuiteExecutionStep[] {
  const captchaField = withCaptchaFlag ? { requireCaptchaEnabled: false } : {};
  const cloudExcludeSuffix =
    serverMode === 'monolith' ? '|@cloud' : serverMode === 'cloud' ? '|@cloud-tenant' : '';
  const tenantOffInvert =
    (withCaptchaFlag
      ? '@tenant-on|@captcha-on|@ext-file|@ext-notice|@notice-degraded|@ext-openapi|@ext-auth-otp|@ext-job-local|@ext-auth-social|@ext-auth-mfa|@ext-open-platform|@ext-screen|@screen-degraded|@ext-message|@ext-task-center|@ext-audit-diff|@ext-sso-server|@ext-workflow|@ext-pay|@ext-document|@ext-i18n|@ext-ai|@ext-member|@ext-mall|@app-member|@app-mall|@ext-desktop|@ext-workspace|@desktop-core|@desktop-collab|@ext-portal|@portal-core|@portal-collab|@ext-job'
      : '@tenant-on|@ext-file|@ext-notice|@notice-degraded|@ext-openapi|@ext-auth-otp|@ext-job-local|@ext-auth-social|@ext-auth-mfa|@ext-open-platform|@ext-screen|@screen-degraded|@ext-message|@ext-task-center|@ext-audit-diff|@ext-sso-server|@ext-workflow|@ext-pay|@ext-document|@ext-i18n|@ext-ai|@ext-member|@ext-mall|@app-member|@app-mall|@ext-desktop|@ext-workspace|@desktop-core|@desktop-collab|@ext-portal|@portal-core|@portal-collab|@ext-job') +
    cloudExcludeSuffix;
  const tenantOnInvert =
    (withCaptchaFlag
      ? '@tenant-off|@captcha-on|@ext-file|@ext-notice|@notice-degraded|@ext-openapi|@ext-auth-otp|@ext-job-local|@ext-auth-social|@ext-auth-mfa|@ext-open-platform|@ext-screen|@screen-degraded|@ext-message|@ext-task-center|@ext-audit-diff|@ext-sso-server|@ext-workflow|@ext-pay|@ext-document|@ext-i18n|@ext-ai|@ext-member|@ext-mall|@app-member|@app-mall|@ext-desktop|@ext-workspace|@desktop-core|@desktop-collab|@ext-portal|@portal-core|@portal-collab|@ext-job'
      : '@tenant-off|@ext-file|@ext-notice|@notice-degraded|@ext-openapi|@ext-auth-otp|@ext-job-local|@ext-auth-social|@ext-auth-mfa|@ext-open-platform|@ext-screen|@screen-degraded|@ext-message|@ext-task-center|@ext-audit-diff|@ext-sso-server|@ext-workflow|@ext-pay|@ext-document|@ext-i18n|@ext-ai|@ext-member|@ext-mall|@app-member|@app-mall|@ext-desktop|@ext-workspace|@desktop-core|@desktop-collab|@ext-portal|@portal-core|@portal-collab|@ext-job') +
    (serverMode === 'monolith' ? '|@cloud' : '');
  const tenantOnMatrixGrep = serverMode === 'cloud' ? '@tenant-on|@cloud' : '@tenant-on';

  if (tenantOption === 'matrix') {
    return [
      {
        label: 'all (tenant=false)',
        grepInvert: tenantOffInvert,
        requireTenantEnabled: false,
        ...captchaField,
      },
      {
        label: 'all (tenant=true)',
        grep: tenantOnMatrixGrep,
        requireTenantEnabled: true,
        ...captchaField,
      },
    ];
  }
  const useEnabled = resolveTenantEnabledFlag(tenantOption, detectedTenantEnabled);
  return useEnabled
    ? [
        {
          label: 'all (tenant=true)',
          grepInvert: tenantOnInvert,
          requireTenantEnabled: true,
          ...captchaField,
        },
      ]
    : [
        {
          label: 'all (tenant=false)',
          grepInvert: tenantOffInvert,
          requireTenantEnabled: false,
          ...captchaField,
        },
      ];
}

/**
 * 将测试分层、多租户开关与验证码开关组合映射为有序的 Playwright 切片执行步骤。
 *
 * @param suite                  目标测试分层（`all`/`smoke`/`tenant`/`auth`/`cloud`）
 * @param tenantOption           显式传入的 `--tenant` 选项（可选）
 * @param detectedTenantEnabled  当前探测到的后端 `tenantEnabled` 状态
 * @param captchaOption          显式传入的 `--captcha` 选项（可选）
 * @param detectedCaptchaEnabled 当前探测到的后端 `captchaEnabled` 状态（可选）
 * @param serverMode             后端运行模式（`monolith`/`cloud`，缺省保持向后兼容全标签行为）
 * @return 有序测试执行步骤列表
 */
export function resolveSuiteExecutionSteps(
  suite: TestSuiteTier,
  tenantOption: TenantMatrixOption | undefined,
  detectedTenantEnabled: boolean,
  captchaOption?: CaptchaMatrixOption,
  detectedCaptchaEnabled?: boolean,
  serverMode?: ServerMode,
): SuiteExecutionStep[] {
  const hasCaptchaContext = captchaOption !== undefined || detectedCaptchaEnabled !== undefined;
  const useCaptcha =
    captchaOption !== undefined ? captchaOption === 'true' : Boolean(detectedCaptchaEnabled);

  switch (suite) {
    case 'smoke':
      return [
        {
          label: 'smoke',
          grep: '@smoke',
          ...(hasCaptchaContext ? { requireCaptchaEnabled: false } : {}),
        },
      ];
    case 'cloud': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      if (tenantOption === 'matrix') {
        return [
          {
            label: 'cloud (tenant=false)',
            grep: '@cloud-base',
            requireTenantEnabled: false,
            ...captchaField,
          },
          {
            label: 'cloud (tenant=true)',
            grep: '@cloud',
            requireTenantEnabled: true,
            ...captchaField,
          },
        ];
      }
      const useEnabled = resolveTenantEnabledFlag(tenantOption, detectedTenantEnabled);
      return useEnabled
        ? [{ label: 'cloud (tenant=true)', grep: '@cloud', requireTenantEnabled: true, ...captchaField }]
        : [
            {
              label: 'cloud (tenant=false)',
              grep: '@cloud-base',
              requireTenantEnabled: false,
              ...captchaField,
            },
          ];
    }
    case 'tenant': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      if (tenantOption === 'matrix') {
        return [
          {
            label: 'tenant-off',
            grep: '@tenant-off',
            requireTenantEnabled: false,
            ...captchaField,
          },
          {
            label: 'tenant-on',
            grep: '@tenant-on',
            requireTenantEnabled: true,
            ...captchaField,
          },
        ];
      }
      const useEnabled = resolveTenantEnabledFlag(tenantOption, detectedTenantEnabled);
      return useEnabled
        ? [{ label: 'tenant-on', grep: '@tenant-on', requireTenantEnabled: true, ...captchaField }]
        : [
            {
              label: 'tenant-off',
              grep: '@tenant-off',
              requireTenantEnabled: false,
              ...captchaField,
            },
          ];
    }
    case 'auth': {
      if (captchaOption === 'matrix') {
        return [
          { label: 'auth-captcha', grep: '@captcha-on', requireCaptchaEnabled: true },
          { label: 'auth-security', grep: '@auth-security', requireCaptchaEnabled: false },
        ];
      }
      return useCaptcha
        ? [{ label: 'auth-captcha', grep: '@captcha-on', requireCaptchaEnabled: true }]
        : [{ label: 'auth-security', grep: '@auth-security', requireCaptchaEnabled: false }];
    }
    case 'ext-file': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label: serverMode === 'cloud' ? 'ext-file (cloud)' : 'ext-file (monolith)',
          grep: '@ext-file',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-notice': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label: serverMode === 'cloud' ? 'ext-notice (cloud)' : 'ext-notice (monolith)',
          grep: '@ext-notice',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-openapi': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label: serverMode === 'cloud' ? 'ext-openapi (cloud)' : 'ext-openapi (monolith)',
          grep: '@ext-openapi',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-auth-otp': {
      return [
        {
          label: serverMode === 'cloud' ? 'ext-auth-otp (cloud)' : 'ext-auth-otp (monolith)',
          grep: '@ext-auth-otp',
          requireTenantEnabled: true,
          requireCaptchaEnabled: true,
        },
      ];
    }
    case 'ext-job-local': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label: serverMode === 'cloud' ? 'ext-job-local (cloud)' : 'ext-job-local (monolith)',
          grep: '@ext-job-local',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-auth-social': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label:
            serverMode === 'cloud' ? 'ext-auth-social (cloud)' : 'ext-auth-social (monolith)',
          grep: '@ext-auth-social',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-auth-mfa': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      const modeSuffix = serverMode === 'cloud' ? ' (cloud)' : ' (monolith)';
      return [
        {
          label: `ext-auth-mfa-core${modeSuffix}`,
          grep: '@ext-auth-mfa-core',
          requireTenantEnabled: true,
          ...captchaField,
        },
        {
          label: `ext-auth-mfa-enforce${modeSuffix}`,
          grep: '@ext-auth-mfa-enforce',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-open-platform': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label:
            serverMode === 'cloud' ? 'ext-open-platform (cloud)' : 'ext-open-platform (monolith)',
          grep: '@ext-open-platform',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-screen': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label: serverMode === 'cloud' ? 'ext-screen (cloud)' : 'ext-screen (monolith)',
          grep: '@ext-screen',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-message': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label: serverMode === 'cloud' ? 'ext-message (cloud)' : 'ext-message (monolith)',
          grep: '@ext-message',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-task-center': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label:
            serverMode === 'cloud' ? 'ext-task-center (cloud)' : 'ext-task-center (monolith)',
          grep: '@ext-task-center',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-audit-diff': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label:
            serverMode === 'cloud' ? 'ext-audit-diff (cloud)' : 'ext-audit-diff (monolith)',
          grep: '@ext-audit-diff',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-sso-server': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label:
            serverMode === 'cloud' ? 'ext-sso-server (cloud)' : 'ext-sso-server (monolith)',
          grep: '@ext-sso-server',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-workflow': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label:
            serverMode === 'cloud' ? 'ext-workflow (cloud)' : 'ext-workflow (monolith)',
          grep: '@ext-workflow',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-pay': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label: serverMode === 'cloud' ? 'ext-pay (cloud)' : 'ext-pay (monolith)',
          grep: '@ext-pay',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-document': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label: serverMode === 'cloud' ? 'ext-document (cloud)' : 'ext-document (monolith)',
          grep: '@ext-document',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-i18n': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label: serverMode === 'cloud' ? 'ext-i18n (cloud)' : 'ext-i18n (monolith)',
          grep: '@ext-i18n',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-ai': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label: serverMode === 'cloud' ? 'ext-ai (cloud)' : 'ext-ai (monolith)',
          grep: '@ext-ai',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-member': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label: serverMode === 'cloud' ? 'ext-member (cloud)' : 'ext-member (monolith)',
          grep: '@ext-member',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-mall': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label: serverMode === 'cloud' ? 'ext-mall (cloud)' : 'ext-mall (monolith)',
          grep: '@ext-mall',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'mp': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      const modeSuffix = serverMode === 'cloud' ? ' (cloud)' : ' (monolith)';
      return [
        {
          label: `ext-member${modeSuffix}`,
          grep: '@ext-member',
          requireTenantEnabled: true,
          ...captchaField,
        },
        {
          label: `ext-mall${modeSuffix}`,
          grep: '@ext-mall',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'app': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      const modeSuffix = serverMode === 'cloud' ? ' (cloud)' : ' (monolith)';
      return [
        {
          label: `app-member${modeSuffix}`,
          grep: '@app-member',
          requireTenantEnabled: true,
          ...captchaField,
        },
        {
          label: `app-mall${modeSuffix}`,
          grep: '@app-mall',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-desktop': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label: serverMode === 'cloud' ? 'ext-desktop (cloud)' : 'ext-desktop (monolith)',
          grep: '@ext-desktop',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-workspace': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label: serverMode === 'cloud' ? 'ext-workspace (cloud)' : 'ext-workspace (monolith)',
          grep: '@ext-workspace',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'desktop': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      const modeSuffix = serverMode === 'cloud' ? ' (cloud)' : ' (monolith)';
      return [
        {
          label: `desktop-core${modeSuffix}`,
          grep: '@desktop-core',
          requireTenantEnabled: true,
          ...captchaField,
        },
        {
          label: `desktop-collab${modeSuffix}`,
          grep: '@desktop-collab',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-portal': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label: serverMode === 'cloud' ? 'ext-portal (cloud)' : 'ext-portal (monolith)',
          grep: '@ext-portal',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'portal': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      const modeSuffix = serverMode === 'cloud' ? ' (cloud)' : ' (monolith)';
      return [
        {
          label: `portal-core${modeSuffix}`,
          grep: '@portal-core',
          requireTenantEnabled: true,
          ...captchaField,
        },
        {
          label: `portal-collab${modeSuffix}`,
          grep: '@portal-collab',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'ext-job': {
      const captchaField = hasCaptchaContext ? { requireCaptchaEnabled: false } : {};
      return [
        {
          label: serverMode === 'cloud' ? 'ext-job (cloud)' : 'ext-job (monolith)',
          grep: '@ext-job',
          requireTenantEnabled: true,
          ...captchaField,
        },
      ];
    }
    case 'all': {
      if (captchaOption === 'matrix') {
        return [
          ...buildAllCaptchaOffSteps(tenantOption, detectedTenantEnabled, true, serverMode),
          { label: 'all (captcha=true)', grep: '@captcha-on', requireCaptchaEnabled: true },
        ];
      }
      if (hasCaptchaContext && useCaptcha) {
        return [{ label: 'all (captcha=true)', grep: '@captcha-on', requireCaptchaEnabled: true }];
      }
      return buildAllCaptchaOffSteps(tenantOption, detectedTenantEnabled, hasCaptchaContext, serverMode);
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

function parseDotEnvSimple(raw: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const rawLine of raw.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) {
      continue;
    }
    const clean = line.startsWith('export ') ? line.slice('export '.length).trim() : line;
    const eqIdx = clean.indexOf('=');
    if (eqIdx <= 0) {
      continue;
    }
    const key = clean.slice(0, eqIdx).trim();
    let val = clean.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    result[key] = val;
  }
  return result;
}

function resolveSimplePlaceholder(
  raw: unknown,
  env: Record<string, string | undefined>,
): string {
  if (raw === null || raw === undefined) {
    return '';
  }
  let current = String(raw).trim();
  if (!current || /^YOUR_[A-Z0-9_]+$/.test(current)) {
    return '';
  }
  for (let depth = 0; depth < 5; depth += 1) {
    let changed = false;
    current = current.replace(
      /\$\{([A-Za-z0-9_.-]+)(?::([^}]*))?\}/g,
      (_match, key: string, defaultVal: string | undefined) => {
        changed = true;
        const val = env[key];
        if (val !== undefined && val !== '') {
          return val;
        }
        return defaultVal ?? '';
      },
    );
    if (!changed) {
      break;
    }
  }
  return /^YOUR_[A-Z0-9_]+$/.test(current.trim()) ? '' : current.trim();
}

async function resolveAdminCredentialsForCli(): Promise<{
  username: string;
  password: string;
  apiBase: string;
}> {
  const e2eRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const dotEnvPath = path.join(e2eRoot, '.env.local');
  const dotEnv = fs.existsSync(dotEnvPath)
    ? parseDotEnvSimple(fs.readFileSync(dotEnvPath, 'utf8'))
    : {};
  const merged: Record<string, string | undefined> = { ...dotEnv };
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && v !== '') {
      merged[k] = v;
    }
  }

  const localYamlPath = path.resolve(
    e2eRoot,
    '../ateng-solid-server/ateng-solid-bootstrap/src/main/resources/application-local.yml',
  );
  let yamlInit: Record<string, unknown> = {};
  if (fs.existsSync(localYamlPath)) {
    const { default: yaml } = await import('js-yaml');
    const doc = yaml.load(fs.readFileSync(localYamlPath, 'utf8')) as
      | { ateng?: { solid?: { init?: Record<string, unknown> } } }
      | undefined;
    yamlInit = doc?.ateng?.solid?.init ?? {};
  }

  const pick = (envKeys: string[], yamlKey: string, fallback: string): string => {
    for (const k of envKeys) {
      const val = resolveSimplePlaceholder(merged[k], merged);
      if (val !== '') {
        return val;
      }
    }
    const fromYaml = resolveSimplePlaceholder(yamlInit[yamlKey], merged);
    return fromYaml !== '' ? fromYaml : fallback;
  };

  return {
    username: pick(
      ['E2E_ADMIN_USERNAME', 'SOLID_INIT_SUPER_ADMIN_USERNAME'],
      'super-admin-username',
      'superadmin',
    ),
    password: pick(
      ['E2E_ADMIN_PASSWORD', 'SOLID_INIT_SUPER_ADMIN_PASSWORD'],
      'super-admin-password',
      '',
    ),
    apiBase: pick(['E2E_API_BASE_URL'], '', 'http://127.0.0.1:28100').replace(/\/+$/, ''),
  };
}

async function runCli(argv: string[]): Promise<void> {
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
    const matrixValues = ['true', 'false', 'matrix'] as const;
    const tenantOption = parseMatrixArg<TenantMatrixOption>(flags['tenant-option'], matrixValues);
    const captchaOption = parseMatrixArg<CaptchaMatrixOption>(flags['captcha-option'], matrixValues);
    const detectedCaptcha = parseBoolArg(flags['detected-captcha']);
    const serverMode = parseModeArg(flags['server-mode']);
    const steps = resolveSuiteExecutionSteps(
      suite,
      tenantOption,
      flags['detected-tenant'] === 'true',
      captchaOption,
      detectedCaptcha,
      serverMode,
    );
    const lines = steps.map((step) => {
      const grepMode = step.grep ? 'grep' : step.grepInvert ? 'grep-invert' : 'none';
      const grepPattern = step.grep ?? step.grepInvert ?? '';
      const requiredTenant =
        step.requireTenantEnabled === undefined ? '' : String(step.requireTenantEnabled);
      const requiredCaptcha =
        step.requireCaptchaEnabled === undefined ? '' : String(step.requireCaptchaEnabled);
      return [step.label, grepMode, grepPattern, requiredTenant, requiredCaptcha].join(';');
    });
    process.stdout.write(lines.join('\n'));
    return;
  }

  if (command === 'mint-admin-token') {
    const creds = await resolveAdminCredentialsForCli();
    const apiBase = (flags['api-base']?.trim() || creds.apiBase).replace(/\/+$/, '');
    if (!creds.password) {
      throw new Error('未能解析超管登录密码，无法签发跨切片临时管理员令牌');
    }
    const resp = await fetch(`${apiBase}/admin/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        grantType: 'password',
        username: creds.username,
        password: creds.password,
        tenantCode: '000000',
      }),
      signal: AbortSignal.timeout(10_000),
    });
    const env = (await resp.json()) as {
      code?: number;
      msg?: string;
      data?: { tokenValue?: string; mfaRequired?: boolean };
    };
    if (!resp.ok || env.code !== 200 || env.data?.mfaRequired || !env.data?.tokenValue) {
      throw new Error(
        `签发跨切片临时超管令牌失败: HTTP=${resp.status} code=${String(env.code)} msg=${String(env.msg ?? '')}`,
      );
    }
    process.stdout.write(env.data.tokenValue);
    return;
  }

  if (command === 'revoke-admin-token') {
    const apiBase = (flags['api-base']?.trim() || 'http://127.0.0.1:28100').replace(/\/+$/, '');
    const token = flags.token?.trim() || process.env.E2E_PREAUTH_ADMIN_TOKEN?.trim() || '';
    if (!token) {
      return;
    }
    await fetch(`${apiBase}/admin/auth/logout`, {
      method: 'POST',
      headers: { 'satoken-admin': token },
      signal: AbortSignal.timeout(5_000),
    }).catch(() => {});
    return;
  }

  throw new Error(`Unsupported orchestration CLI command: ${command ?? ''}`);
}

const isEntrypoint =
  process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isEntrypoint) {
  await runCli(process.argv.slice(2));
}
