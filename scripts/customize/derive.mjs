/**
 * 核心 5 参数到 15+ 工程标识的确定性派生与品牌主题色阶计算模块（零第三方依赖）。
 *
 * @author Ateng
 * @since 2026-11-29
 */

import {
  OFFICIAL_EXTENSIONS,
  SHARED_FOUNDATION_ASSETS,
  collectExtensionClassSuffixes,
  getExtensionSpecsByIds,
  normalizeExtensionsManifest,
  normalizeSharedFoundationAssets,
  resolvePrunedSharedAssets,
} from './extensions-manifest.mjs';
import {
  deriveDefaultAppIdFromJavaPackage,
  deriveDefaultDesktopIdFromJavaPackage,
  deriveDefaultDesktopSchemeFromSlug,
} from './schema.mjs';

export {
  deriveDefaultAppIdFromJavaPackage,
  deriveDefaultDesktopIdFromJavaPackage,
  deriveDefaultDesktopSchemeFromSlug,
};

/**
 * 将 kebab-case 标识转为 PascalCase（如 acme-erp -> AcmeErp）。
 *
 * @param {string} slug kebab-case 标识
 * @returns {string} PascalCase 前缀
 */
export function slugToPascal(slug) {
  return slug
    .split('-')
    .filter(Boolean)
    .map(part => part.charAt(0).toUpperCase() + part.slice(1))
    .join('');
}

/**
 * 将 kebab-case 标识转为 snake_case（如 acme-erp -> acme_erp）。
 *
 * @param {string} slug kebab-case 标识
 * @returns {string} snake_case 字符串
 */
export function slugToSnake(slug) {
  return slug.replaceAll('-', '_');
}

/**
 * 将 kebab-case 标识转为点分小写（如 acme-erp -> acme.erp）。
 *
 * @param {string} slug kebab-case 标识
 * @returns {string} 点分配置前缀
 */
export function slugToDot(slug) {
  return slug.replaceAll('-', '.');
}

/**
 * 将 kebab-case 标识转为全大写环境变量前缀（如 acme-erp -> ACME_ERP）。
 *
 * @param {string} slug kebab-case 标识
 * @returns {string} 大写环境变量前缀
 */
export function slugToEnv(slug) {
  return slug.replaceAll('-', '_').toUpperCase();
}

/**
 * 从 Git 仓库前缀地址提取组织名/命名空间。
 *
 * @param {string} gitBaseUrl 如 https://github.com/acme-org 或 git@github.com:acme-org
 * @returns {string} 组织名，未提供或不可解析时返回空串
 */
export function extractGitOrg(gitBaseUrl) {
  if (!gitBaseUrl) {
    return '';
  }
  const normalized = gitBaseUrl.trim().replace(/\/+$/, '');
  const scpMatch = normalized.match(/:([^/:]+)$/);
  if (scpMatch && !normalized.includes('://')) {
    return scpMatch[1];
  }
  try {
    const parsed = new URL(normalized);
    const segments = parsed.pathname.split('/').filter(Boolean);
    return segments.at(-1) || '';
  } catch {
    const parts = normalized.split('/').filter(Boolean);
    return parts.at(-1) || '';
  }
}

/**
 * 构造严格满足服务端 8~20 位复杂度策略的离线测试桩口令（绝不含原厂品牌名）。
 *
 * @param {string} classPrefix PascalCase 类前缀
 * @returns {string} 合法测试桩口令
 */
export function buildTestPassword(classPrefix) {
  const safeBase = (classPrefix || 'App').replace(/[^A-Za-z0-9]/g, '').slice(0, 11) || 'App';
  return `${safeBase}@Test2026`;
}

/**
 * 从品牌短名提取首字母几何徽标单字符。
 *
 * @param {string} shortName 品牌短名
 * @returns {string} 单字符（英文字母大写）
 */
export function resolveMonogramChar(shortName) {
  const trimmed = String(shortName || '').trim();
  if (!trimmed) return 'A';
  const first = Array.from(trimmed)[0] || 'A';
  return /^[a-z]$/i.test(first) ? first.toUpperCase() : first;
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  return {
    r: Number.parseInt(clean.slice(0, 2), 16),
    g: Number.parseInt(clean.slice(2, 4), 16),
    b: Number.parseInt(clean.slice(4, 6), 16),
  };
}

function rgbToHex({ r, g, b }) {
  const clamp = v => Math.max(0, Math.min(255, Math.round(v)));
  return `#${[clamp(r), clamp(g), clamp(b)].map(v => v.toString(16).padStart(2, '0')).join('')}`;
}

function mixRgb(a, b, ratioB) {
  const ratioA = 1 - ratioB;
  return {
    r: a.r * ratioA + b.r * ratioB,
    g: a.g * ratioA + b.g * ratioB,
    b: a.b * ratioA + b.b * ratioB,
  };
}

function rgbToHsl({ r, g, b }) {
  const nr = r / 255;
  const ng = g / 255;
  const nb = b / 255;
  const max = Math.max(nr, ng, nb);
  const min = Math.min(nr, ng, nb);
  const l = (max + min) / 2;
  if (max === min) {
    return { h: 0, s: 0, l };
  }
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h = 0;
  if (max === nr) h = (ng - nb) / d + (ng < nb ? 6 : 0);
  else if (max === ng) h = (nb - nr) / d + 2;
  else h = (nr - ng) / d + 4;
  return { h: h / 6, s, l };
}

function hslToRgb({ h, s, l }) {
  if (s === 0) {
    const val = l * 255;
    return { r: val, g: val, b: val };
  }
  const hue2rgb = (p, q, t) => {
    let nt = t;
    if (nt < 0) nt += 1;
    if (nt > 1) nt -= 1;
    if (nt < 1 / 6) return p + (q - p) * 6 * nt;
    if (nt < 1 / 2) return q;
    if (nt < 2 / 3) return p + (q - p) * (2 / 3 - nt) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return {
    r: hue2rgb(p, q, h + 1 / 3) * 255,
    g: hue2rgb(p, q, h) * 255,
    b: hue2rgb(p, q, h - 1 / 3) * 255,
  };
}

/**
 * 根据单一 6 位 Hex 主色派生 Light/Dark 双态与 Element Plus 色阶令牌。
 *
 * @param {string} hex 6 位十六进制品牌主色（如 #0f766e）
 * @returns {object} tokens.css 映射色阶
 */
export function computeBrandColorPalette(hex) {
  const white = { r: 255, g: 255, b: 255 };
  const black = { r: 0, g: 0, b: 0 };
  const darkSurface = { r: 17, g: 24, b: 39 }; // #111827

  const lightRgb = hexToRgb(hex);
  const hsl = rgbToHsl(lightRgb);
  // 保障暗黑模式下主色有足够亮度可辨识
  const darkBaseRgb = hsl.l < 0.56 ? hslToRgb({ h: hsl.h, s: Math.min(0.92, hsl.s || 0.7), l: 0.6 }) : lightRgb;
  const darkHex = rgbToHex(darkBaseRgb);
  const dr = Math.round(darkBaseRgb.r);
  const dg = Math.round(darkBaseRgb.g);
  const db = Math.round(darkBaseRgb.b);

  return {
    light: {
      primary: hex.toLowerCase(),
      hover: rgbToHex(mixRgb(lightRgb, black, 0.18)),
      soft: rgbToHex(mixRgb(lightRgb, white, 0.92)),
      border: rgbToHex(mixRgb(lightRgb, white, 0.72)),
      light3: rgbToHex(mixRgb(lightRgb, white, 0.3)),
      light5: rgbToHex(mixRgb(lightRgb, white, 0.5)),
      light7: rgbToHex(mixRgb(lightRgb, white, 0.7)),
      light8: rgbToHex(mixRgb(lightRgb, white, 0.8)),
    },
    dark: {
      primary: darkHex,
      hover: rgbToHex(mixRgb(darkBaseRgb, black, 0.14)),
      soft: `rgba(${dr}, ${dg}, ${db}, 0.14)`,
      border: `rgba(${dr}, ${dg}, ${db}, 0.35)`,
      light3: rgbToHex(mixRgb(darkBaseRgb, darkSurface, 0.25)),
      light5: rgbToHex(mixRgb(darkBaseRgb, darkSurface, 0.45)),
      light7: rgbToHex(mixRgb(darkBaseRgb, darkSurface, 0.68)),
      light8: rgbToHex(mixRgb(darkBaseRgb, darkSurface, 0.78)),
    },
  };
}

/**
 * 基于已校验清单派生全工作区确定性工程标识集合。
 *
 * @param {object} config validateAndNormalizeInput 产出的规范配置
 * @param {{ extensionsManifest?: import('./extensions-manifest.mjs').ExtensionSpec[], sharedFoundationAssets?: import('./extensions-manifest.mjs').SharedFoundationAssetSpec[] }} [context] 可选扩展与共享底座清单上下文
 * @returns {object} 完整派生标识对象
 */
export function deriveIdentity(config, context = {}) {
  const {
    projectSlug,
    javaPackage,
    brandShortName,
    appTitle,
    mode,
    topology,
    serverMode = 'both',
    adminWebVariant = 'both',
    mpVariant = 'none',
    mpVariantExplicit = false,
    mpAutoPrunedWithoutMember = false,
    appVariant = 'none',
    appVariantExplicit = false,
    appAutoPrunedWithoutMember = false,
    desktopVariant = 'none',
    desktopVariantExplicit = false,
    desktopAutoPrunedForLegacySchema = false,
    portalWebVariant = 'none',
    portalWebVariantExplicit = false,
    portalWebAutoPrunedForLegacySchema = false,
    portalWebAutoPrunedWithoutPortal = false,
    overrides,
    options,
  } = config;
  const allExtensionSpecs = normalizeExtensionsManifest(context.extensionsManifest ?? OFFICIAL_EXTENSIONS);
  const allSharedFoundationAssets = normalizeSharedFoundationAssets(
    context.sharedFoundationAssets ?? SHARED_FOUNDATION_ASSETS,
  );
  const selectedIdList = Array.isArray(config.extensions)
    ? config.extensions
    : allExtensionSpecs.map(spec => spec.id);
  const selectedExtensionSpecs = getExtensionSpecsByIds(selectedIdList, allExtensionSpecs);
  const selectedIdSet = new Set(selectedExtensionSpecs.map(spec => spec.id));
  const prunedExtensionSpecs = allExtensionSpecs.filter(spec => !selectedIdSet.has(spec.id));
  const prunedSharedAssets = resolvePrunedSharedAssets(
    selectedExtensionSpecs.map(spec => spec.id),
    allSharedFoundationAssets,
    { allExtensionIds: allExtensionSpecs.map(spec => spec.id) },
  );
  const snake = slugToSnake(projectSlug);
  const pascal = slugToPascal(projectSlug);
  const pkgSegments = javaPackage ? javaPackage.split('.') : [];
  const defaultGroupId = pkgSegments.length >= 2 ? `${pkgSegments[0]}.${pkgSegments[1]}` : javaPackage;

  const isFull = mode === 'full';
  const keepServer = serverMode !== 'none';
  const keepMonolith = serverMode === 'monolith' || serverMode === 'both';
  const keepCloud = serverMode === 'cloud' || serverMode === 'both';
  const keepAdminWeb = adminWebVariant === 'admin-web' || adminWebVariant === 'both';
  const keepAdminWebVben = adminWebVariant === 'admin-web-vben' || adminWebVariant === 'both';
  const keepBothFrontends = adminWebVariant === 'both';
  const keepMp = mpVariant === 'mp';
  const keepApp = appVariant === 'app';
  const keepDesktop = desktopVariant === 'desktop';
  const keepPortalWeb = portalWebVariant === 'portal';
  const hasAnyAdminWeb = keepAdminWeb || keepAdminWebVben;
  const hasAnyFrontend = hasAnyAdminWeb || keepMp || keepApp || keepDesktop || keepPortalWeb;
  const keepMallInMp = isFull ? selectedIdSet.has('mall') : true;
  const keepMallInApp = isFull ? selectedIdSet.has('mall') : true;
  const keepE2e = Boolean(options.keepE2e);

  const artifactPrefix = overrides.artifactPrefix || projectSlug;
  const modulePrefix = overrides.modulePrefix || artifactPrefix;
  const classPrefix = overrides.classPrefix || pascal;
  const configPrefix = isFull ? overrides.configPrefix || slugToDot(projectSlug) : 'ateng.solid';
  const envPrefix = isFull ? overrides.envPrefix || slugToEnv(projectSlug) : 'SOLID';
  const redisKeyPrefix = overrides.redisKeyPrefix || `${snake}:`;
  const dbName = overrides.dbName || snake;
  const storagePrefix = overrides.storagePrefix || projectSlug;
  const groupId = isFull ? overrides.groupId || defaultGroupId : 'io.github.atengk';

  const serverRepoName = isFull ? `${artifactPrefix}-server` : 'ateng-solid-server';
  const adminWebRepoName = isFull
    ? overrides.adminWebRepoName || `${artifactPrefix}-admin-web`
    : 'ateng-solid-admin-web';
  const adminWebVbenRepoName = !isFull
    ? 'ateng-solid-admin-web-vben'
    : adminWebVariant === 'admin-web-vben'
      ? overrides.adminWebVbenRepoName || overrides.adminWebRepoName || `${artifactPrefix}-admin-web`
      : overrides.adminWebVbenRepoName || `${artifactPrefix}-admin-web-vben`;
  const mpRepoName = isFull ? overrides.mpRepoName || `${artifactPrefix}-mp` : 'ateng-solid-mp';
  const mpAppTitle = overrides.mpAppTitle || (keepMallInMp ? `${brandShortName} 商城` : brandShortName);
  const mpAppId = overrides.mpAppId || '';
  const mpStoragePrefix = `${storagePrefix}-mp`;

  const appRepoName = isFull ? overrides.appRepoName || `${artifactPrefix}-app` : 'ateng-solid-app';
  const appDartPackage = isFull ? overrides.appDartPackage || `${snake}_app` : 'ateng_solid_app';
  const appDisplayName = overrides.appDisplayName || (keepMallInApp ? `${brandShortName} 商城` : brandShortName);
  const appStoragePrefix = isFull ? `${slugToSnake(storagePrefix)}_app` : 'solid_app';
  const appUrlScheme = isFull ? overrides.appUrlScheme || projectSlug.replaceAll('-', '') : 'atengsolid';
  const appId = isFull
    ? overrides.appId || deriveDefaultAppIdFromJavaPackage(javaPackage)
    : 'io.github.atengk.solid.app';
  const appAndroidId = isFull ? overrides.appAndroidId || appId : 'io.github.atengk.solid.app';
  const appIosBundleId = isFull ? overrides.appIosBundleId || appId : 'io.github.atengk.solid.app';

  const desktopRepoName = isFull ? overrides.desktopRepoName || `${artifactPrefix}-desktop` : 'ateng-solid-desktop';
  const desktopProductName = overrides.desktopProductName || `${brandShortName} 桌面端`;
  const desktopIdentifier = isFull
    ? overrides.desktopIdentifier || deriveDefaultDesktopIdFromJavaPackage(javaPackage)
    : 'io.github.atengk.solid.desktop';
  const desktopRustLib = isFull
    ? overrides.desktopRustLib || `${slugToSnake(desktopRepoName)}_lib`
    : 'ateng_solid_desktop_lib';
  const desktopUrlScheme = isFull
    ? overrides.desktopUrlScheme || deriveDefaultDesktopSchemeFromSlug(projectSlug)
    : 'solid-desktop';
  const desktopStoragePrefix = isFull ? `${storagePrefix}-desktop` : 'solid-desktop';
  const desktopUpdaterPubkey = overrides.desktopUpdaterPubkey || '';

  const portalWebRepoName = isFull ? overrides.portalWebRepoName || `${artifactPrefix}-portal-web` : 'ateng-solid-portal-web';
  const portalSiteTitle = overrides.portalSiteTitle || `${brandShortName} 官网`;
  // full 未传时留空 "" 防假域名反射污染 SEO；brand 仅显式传入时更新
  const portalPublicOrigin = overrides.portalPublicOrigin || '';
  const portalStoragePrefix = isFull ? `${storagePrefix}-portal` : 'solid-portal';

  const vbenAppDir = isFull ? 'apps/web-admin' : 'apps/web-solid';
  const vbenAppPkgName = isFull ? `@${projectSlug}/web-admin` : '@ateng-solid/web-solid';
  const vbenNamespace = keepBothFrontends ? `${isFull ? storagePrefix : 'solid'}-vben` : isFull ? storagePrefix : 'solid';
  const vbenStoreSecureKey = isFull ? `${projectSlug}-storage-key` : 'ateng-solid-vben-storage-key';

  const moduleNames = isFull
    ? {
        common: `${modulePrefix}-common`,
        systemApi: `${modulePrefix}-system-api`,
        security: `${modulePrefix}-security`,
        system: `${modulePrefix}-system`,
        auth: `${modulePrefix}-auth`,
        bootstrap: `${modulePrefix}-bootstrap`,
        coreTests: `${modulePrefix}-core-tests`,
        cloud: `${modulePrefix}-cloud`,
        cloudGateway: `${modulePrefix}-cloud-gateway`,
        cloudAuth: `${modulePrefix}-cloud-auth`,
        cloudSystem: `${modulePrefix}-cloud-system`,
      }
    : {
        common: 'ateng-solid-common',
        systemApi: 'ateng-solid-system-api',
        security: 'ateng-solid-security',
        system: 'ateng-solid-system',
        auth: 'ateng-solid-auth',
        bootstrap: 'ateng-solid-bootstrap',
        coreTests: 'ateng-solid-core-tests',
        cloud: 'ateng-solid-cloud',
        cloudGateway: 'ateng-solid-cloud-gateway',
        cloudAuth: 'ateng-solid-cloud-auth',
        cloudSystem: 'ateng-solid-cloud-system',
      };

  const gitBaseUrl = overrides.gitBaseUrl || '';
  const gitOrg = extractGitOrg(gitBaseUrl);
  const primaryColor = overrides.primaryColor || '#1d4ed8';
  const palette = overrides.primaryColor ? computeBrandColorPalette(overrides.primaryColor) : null;

  const extensionModuleMap = {};
  for (const spec of allExtensionSpecs) {
    for (const modName of spec.server?.mavenModules || []) {
      const targetName = isFull
        ? modName.startsWith('ateng-solid-')
          ? `${modulePrefix}-${modName.slice('ateng-solid-'.length)}`
          : `${modulePrefix}-${modName}`
        : modName;
      extensionModuleMap[modName] = targetName;
    }
  }

  return {
    mode,
    topology,
    serverMode,
    adminWebVariant,
    mpVariant,
    mpVariantExplicit: Boolean(mpVariantExplicit),
    mpAutoPrunedWithoutMember: Boolean(mpAutoPrunedWithoutMember),
    appVariant,
    appVariantExplicit: Boolean(appVariantExplicit),
    appAutoPrunedWithoutMember: Boolean(appAutoPrunedWithoutMember),
    desktopVariant,
    desktopVariantExplicit: Boolean(desktopVariantExplicit),
    desktopAutoPrunedForLegacySchema: Boolean(desktopAutoPrunedForLegacySchema),
    portalWebVariant,
    portalWebVariantExplicit: Boolean(portalWebVariantExplicit),
    portalWebAutoPrunedForLegacySchema: Boolean(portalWebAutoPrunedForLegacySchema),
    portalWebAutoPrunedWithoutPortal: Boolean(portalWebAutoPrunedWithoutPortal),
    extensionsSpec: config.extensionsSpec || 'all',
    extensionsExplicit: Boolean(config.extensionsExplicit),
    selectedExtensions: selectedExtensionSpecs.map(spec => spec.id),
    prunedExtensions: prunedExtensionSpecs.map(spec => spec.id),
    allExtensionSpecs,
    selectedExtensionSpecs,
    prunedExtensionSpecs,
    allSharedFoundationAssets,
    prunedSharedAssets,
    prunedSharedAssetIds: prunedSharedAssets.map(asset => asset.id),
    extensionClassSuffixes: collectExtensionClassSuffixes(allExtensionSpecs),
    extensionModuleMap,
    keepServer,
    keepMonolith,
    keepCloud,
    keepAdminWeb,
    keepAdminWebVben,
    keepBothFrontends,
    keepMp,
    keepMallInMp,
    keepApp,
    keepMallInApp,
    keepDesktop,
    keepPortalWeb,
    hasAnyAdminWeb,
    hasAnyFrontend,
    keepE2e,
    projectSlug,
    javaPackage,
    javaPackageSlash: javaPackage.replaceAll('.', '/'),
    groupId,
    artifactPrefix,
    modulePrefix,
    serverRepoName,
    adminWebRepoName,
    adminWebVbenRepoName,
    mpRepoName,
    mpAppTitle,
    mpAppId,
    mpStoragePrefix,
    appRepoName,
    appDartPackage,
    appDisplayName,
    appStoragePrefix,
    appUrlScheme,
    appId,
    appAndroidId,
    appIosBundleId,
    desktopRepoName,
    desktopProductName,
    desktopIdentifier,
    desktopRustLib,
    desktopUrlScheme,
    desktopStoragePrefix,
    desktopUpdaterPubkey,
    portalWebRepoName,
    portalSiteTitle,
    portalPublicOrigin,
    portalStoragePrefix,
    vbenAppDir,
    vbenAppPkgName,
    vbenNamespace,
    vbenStoreSecureKey,
    moduleNames,
    classPrefix,
    configPrefix,
    envPrefix,
    redisKeyPrefix,
    dbName,
    testDbName: `${dbName}_test`,
    storagePrefix,
    hikariPoolName: `${artifactPrefix}-hikari`,
    testSecretPrefix: `${artifactPrefix}-test`,
    testPassword: isFull ? buildTestPassword(classPrefix) : 'Ateng@Test2026',
    brandShortName,
    appTitle,
    metaDescription: `${appTitle}：支持可开关多租户、RBAC 权限治理、组织架构、动态字典与审计追踪。`,
    slogan: overrides.slogan || '稳固内核 · 精密治理',
    subSlogan: overrides.subSlogan || `面向 ${brandShortName} 业务场景的统一认证、多租户隔离与系统运维工作台。`,
    footerText: overrides.footerText || `${brandShortName} 管理控制台`,
    primaryColor,
    darkPrimaryColor: palette ? palette.dark.primary : '#60a5fa',
    palette,
    logoPath: overrides.logoPath || '',
    faviconPath: overrides.faviconPath || '',
    monogramChar: resolveMonogramChar(brandShortName),
    initPassword: overrides.initPassword || 'ChangeMe@2026',
    superAdminUsername: overrides.superAdminUsername || 'superadmin',
    defaultTenantName: overrides.defaultTenantName || '平台默认租户',
    rootDeptName: overrides.rootDeptName || '平台总部',
    gitBaseUrl,
    gitOrg,
    imageOwner: gitOrg ? gitOrg.toLowerCase() : 'your-org',
    acrNamespace: gitOrg || 'YOUR_ORG',
    authorName: overrides.authorName || (gitOrg ? `${gitOrg} Team` : 'Maintainer'),
    options: { ...options },
  };
}
