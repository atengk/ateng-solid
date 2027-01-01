/**
 * 脚手架定制输入契约校验与样例清单生成模块（零第三方依赖）。
 *
 * @author Ateng
 * @since 2026-11-29
 */

import fs from 'node:fs';
import path from 'node:path';
import { OFFICIAL_EXTENSIONS, parseExtensionSelection } from './extensions-manifest.mjs';

export const SCHEMA_VERSION = '1.6';
export const SUPPORTED_SCHEMA_VERSIONS = ['1.0', '1.1', '1.2', '1.3', '1.4', '1.5', '1.6'];
export const VALID_MODES = ['full', 'brand'];
export const VALID_TOPOLOGIES = ['polyrepo', 'monorepo', 'single'];
export const VALID_SERVER_MODES = ['monolith', 'cloud', 'both', 'none'];
export const VALID_ADMIN_WEB_VARIANTS = ['admin-web', 'admin-web-vben', 'both', 'none'];
export const VALID_MP_VARIANTS = ['mp', 'none'];
export const VALID_APP_VARIANTS = ['app', 'none'];
export const VALID_DESKTOP_VARIANTS = ['desktop', 'none'];
export const VALID_PORTAL_WEB_VARIANTS = ['portal', 'none'];

const SLUG_REGEX = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;
const JAVA_SEGMENT_REGEX = /^[a-z][a-z0-9_]*$/;
export const APP_UNIFIED_SEGMENT_REGEX = /^[a-z][a-z0-9]*$/;
export const APP_ANDROID_SEGMENT_REGEX = /^[a-z][a-z0-9_]*$/;
export const APP_IOS_SEGMENT_REGEX = /^[a-z](?:[a-z0-9-]*[a-z0-9])?$/;
export const DART_PACKAGE_REGEX = /^[a-z][a-z0-9_]{1,63}$/;
export const APP_SCHEME_REGEX = /^[a-z][a-z0-9]{2,31}$/;
export const DESKTOP_ID_SEGMENT_REGEX = /^[a-z](?:[a-z0-9-]*[a-z0-9])?$/;
export const DESKTOP_RUST_LIB_REGEX = /^[a-z][a-z0-9_]{1,63}$/;
export const DESKTOP_SCHEME_REGEX = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;
const DESKTOP_PRODUCT_NAME_ILLEGAL_CHARS_REGEX = /[<>:"/\\|?*]/;

function hasAsciiControlChar(text) {
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) <= 0x1f) {
      return true;
    }
  }
  return false;
}
const HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;
const PASCAL_PREFIX_REGEX = /^[A-Z][A-Za-z0-9]{1,31}$/;
const CONFIG_PREFIX_REGEX = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9]*){0,4}$/;
const ENV_PREFIX_REGEX = /^[A-Z][A-Z0-9_]{1,31}$/;
const REDIS_PREFIX_REGEX = /^[a-zA-Z0-9_:-]{2,32}:$/;
const DB_NAME_REGEX = /^[a-z][a-z0-9_]{1,31}$/;
const WX_APPID_REGEX = /^wx[0-9a-f]{16}$/;

const RESERVED_SLUGS = new Set(['ateng-solid', 'ateng-boot', 'ateng-cloud', 'ateng-ui']);

const LOGO_EXTS = new Set(['.svg', '.png', '.webp']);
const FAVICON_EXTS = new Set(['.svg', '.png', '.webp', '.ico']);

export const JAVA_KEYWORDS = new Set([
  'abstract',
  'assert',
  'boolean',
  'break',
  'byte',
  'case',
  'catch',
  'char',
  'class',
  'const',
  'continue',
  'default',
  'do',
  'double',
  'else',
  'enum',
  'extends',
  'false',
  'final',
  'finally',
  'float',
  'for',
  'goto',
  'if',
  'implements',
  'import',
  'instanceof',
  'int',
  'interface',
  'long',
  'native',
  'new',
  'null',
  'package',
  'private',
  'protected',
  'public',
  'record',
  'return',
  'sealed',
  'permits',
  'non-sealed',
  'short',
  'static',
  'strictfp',
  'super',
  'switch',
  'synchronized',
  'this',
  'throw',
  'throws',
  'transient',
  'true',
  'try',
  'var',
  'void',
  'volatile',
  'while',
  'yield',
  '_',
]);

export const KOTLIN_KEYWORDS = new Set([
  'as',
  'break',
  'class',
  'continue',
  'do',
  'else',
  'false',
  'for',
  'fun',
  'if',
  'in',
  'interface',
  'is',
  'null',
  'object',
  'package',
  'return',
  'super',
  'this',
  'throw',
  'true',
  'try',
  'typealias',
  'typeof',
  'val',
  'var',
  'when',
  'while',
]);

export const DART_KEYWORDS = new Set([
  'abstract',
  'as',
  'assert',
  'async',
  'await',
  'base',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'covariant',
  'default',
  'deferred',
  'do',
  'dynamic',
  'else',
  'enum',
  'export',
  'extends',
  'extension',
  'external',
  'factory',
  'false',
  'final',
  'finally',
  'for',
  'function',
  'get',
  'hide',
  'if',
  'implements',
  'import',
  'in',
  'interface',
  'is',
  'late',
  'library',
  'mixin',
  'new',
  'null',
  'of',
  'on',
  'operator',
  'part',
  'required',
  'rethrow',
  'return',
  'sealed',
  'set',
  'show',
  'static',
  'super',
  'switch',
  'sync',
  'this',
  'throw',
  'true',
  'try',
  'type',
  'typedef',
  'var',
  'void',
  'when',
  'with',
  'while',
  'yield',
]);

export const RUST_KEYWORDS = new Set([
  'as',
  'async',
  'await',
  'break',
  'const',
  'continue',
  'crate',
  'dyn',
  'else',
  'enum',
  'extern',
  'false',
  'fn',
  'for',
  'if',
  'impl',
  'in',
  'let',
  'loop',
  'match',
  'mod',
  'move',
  'mut',
  'pub',
  'ref',
  'return',
  'self',
  'static',
  'struct',
  'super',
  'trait',
  'true',
  'type',
  'unsafe',
  'use',
  'where',
  'while',
  'abstract',
  'become',
  'box',
  'do',
  'final',
  'gen',
  'macro',
  'override',
  'priv',
  'try',
  'typeof',
  'unsized',
  'virtual',
  'yield',
]);

/** 23 项永久禁止的自定义深链高危协议黑名单（与服务端 SsoCustomSchemeSupport 1:1 对齐）。 */
export const DESKTOP_FORBIDDEN_SCHEMES = new Set([
  'javascript',
  'data',
  'file',
  'blob',
  'vbscript',
  'about',
  'mailto',
  'filesystem',
  'view-source',
  'jar',
  'ftp',
  'ftps',
  'ws',
  'wss',
  'tel',
  'sms',
  'urn',
  'jndi',
  'ldap',
  'ldaps',
  'rmi',
  'gopher',
  'dict',
]);

/**
 * 从 Java 根包名派生跨平台桌面端合法 Reverse-DNS 应用标识（去除下划线，末段非 desktop 且不足 5 段时追加 .desktop）。
 *
 * @param {string} javaPackage 合法 Java 根包名
 * @returns {string} 派生的默认桌面应用标识；无 javaPackage 时返回空串
 */
export function deriveDefaultDesktopIdFromJavaPackage(javaPackage) {
  const trimmed = String(javaPackage || '').trim().toLowerCase();
  if (!trimmed) {
    return '';
  }
  const normalizedSegments = trimmed
    .split('.')
    .map(seg => seg.replaceAll('_', '').trim())
    .filter(Boolean);
  if (normalizedSegments.length === 0) {
    return '';
  }
  if (normalizedSegments.at(-1) !== 'desktop' && normalizedSegments.length < 5) {
    normalizedSegments.push('desktop');
  }
  return normalizedSegments.slice(0, 5).join('.');
}

/**
 * 从 projectSlug 派生默认桌面自定义 URL Scheme（`<projectSlug>-desktop`，超 32 位截断并去尾 `-`）。
 *
 * @param {string} projectSlug 合法项目短名
 * @returns {string} 派生的默认桌面协议名
 */
export function deriveDefaultDesktopSchemeFromSlug(projectSlug) {
  const trimmed = String(projectSlug || '').trim().toLowerCase();
  if (!trimmed) {
    return '';
  }
  const candidate = `${trimmed}-desktop`;
  if (candidate.length <= 32) {
    return candidate;
  }
  return candidate.slice(0, 32).replace(/-+$/g, '');
}

/**
 * 校验桌面应用展示名称（1~64 非空字符，严禁包含操作系统文件名非法字符）。
 *
 * @param {string} productName 待校验桌面产品展示名
 * @returns {string[]} 错误描述列表
 */
export function validateDesktopProductName(productName) {
  const errors = [];
  const trimmed = String(productName || '').trim();
  if (!trimmed || trimmed.length > 64) {
    errors.push('desktopProductName 必须为 1~64 字符的非空字符串');
    return errors;
  }
  if (DESKTOP_PRODUCT_NAME_ILLEGAL_CHARS_REGEX.test(trimmed) || hasAsciiControlChar(trimmed)) {
    errors.push(`desktopProductName 禁止包含文件名非法字符 (<>:"/\\|?* 或控制字符): ${trimmed}`);
  }
  return errors;
}

/**
 * 校验桌面应用反向域名标识（2~5 段、严禁下划线与连续连字符、禁占位及上游保留命名空间）。
 *
 * @param {string} identifier 待校验桌面 Reverse-DNS 标识
 * @param {'full'|'brand'} mode 定制模式
 * @returns {string[]} 错误描述列表
 */
export function validateDesktopIdentifier(identifier, mode) {
  const errors = [];
  const trimmed = String(identifier || '').trim();
  if (!trimmed) {
    errors.push('desktopIdentifier 不能为空');
    return errors;
  }
  if (trimmed.includes('_')) {
    errors.push(`desktopIdentifier 严禁包含下划线 "_"（防止 macOS/Tauri 打包拒收，当前: ${trimmed}）`);
  }
  if (trimmed.includes('--')) {
    errors.push(`desktopIdentifier 禁止出现连续连字符 "--"（当前: ${trimmed}）`);
  }
  const segments = trimmed.split('.');
  if (segments.length < 2 || segments.length > 5) {
    errors.push(`desktopIdentifier 段数须在 2~5 段之间（当前: ${trimmed}）`);
  }
  for (const seg of segments) {
    if (!DESKTOP_ID_SEGMENT_REGEX.test(seg)) {
      errors.push(`desktopIdentifier 含非法段 "${seg}"（仅限小写字母开头、小写字母/数字/单连字符且不得以连字符结尾）`);
    }
  }
  const lower = trimmed.toLowerCase();
  if (lower === 'com.tauri' || lower.startsWith('com.tauri.')) {
    errors.push(`desktopIdentifier 禁止使用 Tauri 占位命名空间 com.tauri.*: ${trimmed}`);
  }
  checkCommonAppIdNamespace(trimmed, 'desktopIdentifier', mode, errors);
  return errors;
}

/**
 * 校验桌面 Rust 库名（严格 snake_case、禁连字符与全部 Rust 保留关键字、full 模式禁原厂标识）。
 *
 * @param {string} libName 待校验 Rust 库名
 * @param {'full'|'brand'} mode 定制模式
 * @returns {string[]} 错误描述列表
 */
export function validateDesktopRustLib(libName, mode) {
  const errors = [];
  const trimmed = String(libName || '').trim();
  if (!trimmed) {
    errors.push('desktopRustLib 不能为空');
    return errors;
  }
  if (trimmed.includes('-')) {
    errors.push(`desktopRustLib 严禁包含连字符 "-"（须为严格 snake_case，当前: ${trimmed}）`);
  }
  if (!DESKTOP_RUST_LIB_REGEX.test(trimmed)) {
    errors.push(`desktopRustLib 格式非法（须匹配 ^[a-z][a-z0-9_]{1,63}$）: ${trimmed}`);
  } else if (RUST_KEYWORDS.has(trimmed)) {
    errors.push(`desktopRustLib 禁止使用 Rust 保留关键字: ${trimmed}`);
  }
  if (
    mode === 'full' &&
    (trimmed === 'ateng_solid_desktop_lib' ||
      trimmed === 'ateng_solid_desktop' ||
      trimmed.includes('ateng_solid') ||
      trimmed.includes('ateng_boot') ||
      trimmed.includes('ateng_cloud'))
  ) {
    errors.push(`full 模式下 desktopRustLib 禁止保留上游包名标识: ${trimmed}`);
  }
  return errors;
}

/**
 * 校验桌面自定义深链 URL Scheme（允许单连字符、禁双连字符、禁标准 Web 协议、23 项高危协议及 full 模式下原厂标识）。
 *
 * @param {string} scheme 待校验自定义深链协议名
 * @param {'full'|'brand'} mode 定制模式
 * @returns {string[]} 错误描述列表
 */
export function validateDesktopUrlScheme(scheme, mode) {
  const errors = [];
  const trimmed = String(scheme || '').trim();
  if (!trimmed) {
    errors.push('desktopUrlScheme 不能为空');
    return errors;
  }
  const lower = trimmed.toLowerCase();
  if (DESKTOP_FORBIDDEN_SCHEMES.has(lower)) {
    errors.push(`desktopUrlScheme 命中高危协议黑名单，严禁使用: ${trimmed}`);
    return errors;
  }
  if (lower === 'http' || lower === 'https') {
    errors.push(`desktopUrlScheme 禁止使用标准 Web 协议 (${trimmed})`);
    return errors;
  }
  if (trimmed.includes('--')) {
    errors.push(`desktopUrlScheme 禁止包含连续连字符 "--": ${trimmed}`);
  }
  if (!DESKTOP_SCHEME_REGEX.test(trimmed)) {
    errors.push(`desktopUrlScheme 格式非法（须匹配 ^[a-z][a-z0-9-]{1,30}[a-z0-9]$）: ${trimmed}`);
  }
  if (
    mode === 'full' &&
    (lower.includes('ateng-solid') || lower.includes('solid-desktop') || lower.includes('atengsolid'))
  ) {
    errors.push(`full 模式下 desktopUrlScheme 禁止包含原厂标识 (ateng-solid / solid-desktop / atengsolid): ${trimmed}`);
  }
  return errors;
}

/**
 * 校验可选 Tauri Updater Ed25519 公钥文本（严禁误传入私钥内容）。
 *
 * @param {string} pubkey 可选公钥字符串
 * @returns {string[]} 错误描述列表
 */
export function validateDesktopUpdaterPubkey(pubkey) {
  const errors = [];
  const trimmed = String(pubkey || '').trim();
  if (!trimmed) {
    return errors;
  }
  const inspectText = text => /private\s+key|secret\s+key|encrypted\s+secret/i.test(text);
  if (inspectText(trimmed)) {
    errors.push('desktopUpdaterPubkey 严禁传入私钥内容，请仅提供 Ed25519 公钥');
    return errors;
  }
  if (/^[A-Za-z0-9+/=\r\n]+$/.test(trimmed)) {
    try {
      const decoded = Buffer.from(trimmed.replace(/\s+/g, ''), 'base64').toString('utf8');
      if (inspectText(decoded)) {
        errors.push('desktopUpdaterPubkey 检测到 Base64 编码的私钥内容，严禁传入私钥');
      }
    } catch {
      // 非标准 Base64 文本跳过解码检查
    }
  }
  return errors;
}

/**
 * 从 Java 根包名派生双端合法的默认原生应用 ID（去除下划线，末段非 app 且段数不足 5 时追加 .app）。
 *
 * @param {string} javaPackage 合法 Java 根包名
 * @returns {string} 派生的默认应用 ID；无 javaPackage 时返回空串
 */
export function deriveDefaultAppIdFromJavaPackage(javaPackage) {
  const trimmed = String(javaPackage || '').trim().toLowerCase();
  if (!trimmed) {
    return '';
  }
  const normalizedSegments = trimmed
    .split('.')
    .map(seg => seg.replaceAll('_', '').trim())
    .filter(Boolean);
  if (normalizedSegments.length === 0) {
    return '';
  }
  if (normalizedSegments.at(-1) !== 'app' && normalizedSegments.length < 5) {
    normalizedSegments.push('app');
  }
  return normalizedSegments.slice(0, 5).join('.');
}

function checkCommonAppIdNamespace(trimmed, label, mode, errors) {
  const lower = trimmed.toLowerCase();
  if (lower === 'com.example' || lower.startsWith('com.example.')) {
    errors.push(`${label} 禁止使用占位命名空间 com.example.*: ${trimmed}`);
  }
  if (
    lower === 'io.github.atengk.boot' ||
    lower.startsWith('io.github.atengk.boot.') ||
    lower === 'io.github.atengk.cloud' ||
    lower.startsWith('io.github.atengk.cloud.')
  ) {
    errors.push(`${label} 禁止占用上游底座命名空间: ${trimmed}`);
  }
  if (mode === 'full' && (lower === 'io.github.atengk' || lower.startsWith('io.github.atengk.'))) {
    errors.push(`full 模式下 ${label} 不能继续使用 io.github.atengk.*: ${trimmed}`);
  }
}

/**
 * 校验统一双端应用 ID（2~5 段纯小写字母数字交集，严禁 `-` 与 `_`）。
 *
 * @param {string} appId 待校验统一应用 ID
 * @param {'full'|'brand'} mode 定制模式
 * @returns {string[]} 错误描述列表
 */
export function validateAppUnifiedId(appId, mode) {
  const errors = [];
  const trimmed = String(appId || '').trim();
  if (!trimmed) {
    errors.push('appId 不能为空');
    return errors;
  }
  const segments = trimmed.split('.');
  if (segments.length < 2 || segments.length > 5) {
    errors.push(`appId 段数须在 2~5 段之间（当前: ${trimmed}）`);
  }
  for (const seg of segments) {
    if (!APP_UNIFIED_SEGMENT_REGEX.test(seg)) {
      errors.push(`appId 含非法段 "${seg}"（双端统一 ID 仅限小写字母开头、小写字母与数字，严禁 - 或 _）`);
    } else if (JAVA_KEYWORDS.has(seg) || KOTLIN_KEYWORDS.has(seg)) {
      errors.push(`appId 含 Java/Kotlin 保留关键字 "${seg}"`);
    }
  }
  checkCommonAppIdNamespace(trimmed, 'appId', mode, errors);
  return errors;
}

/**
 * 校验 Android 独立覆写应用 ID（允许 `_`，严禁 `-`）。
 *
 * @param {string} androidId 待校验 Android applicationId/namespace
 * @param {'full'|'brand'} mode 定制模式
 * @returns {string[]} 错误描述列表
 */
export function validateAppAndroidId(androidId, mode) {
  const errors = [];
  const trimmed = String(androidId || '').trim();
  if (!trimmed) {
    errors.push('appAndroidId 不能为空');
    return errors;
  }
  if (trimmed.includes('-')) {
    errors.push(`appAndroidId 严禁包含连字符 "-"（当前: ${trimmed}）`);
  }
  const segments = trimmed.split('.');
  if (segments.length < 2 || segments.length > 5) {
    errors.push(`appAndroidId 段数须在 2~5 段之间（当前: ${trimmed}）`);
  }
  for (const seg of segments) {
    if (!APP_ANDROID_SEGMENT_REGEX.test(seg)) {
      errors.push(`appAndroidId 含非法段 "${seg}"（仅限小写字母开头、小写字母/数字/下划线）`);
    } else if (JAVA_KEYWORDS.has(seg) || KOTLIN_KEYWORDS.has(seg)) {
      errors.push(`appAndroidId 含 Java/Kotlin 保留关键字 "${seg}"`);
    }
  }
  checkCommonAppIdNamespace(trimmed, 'appAndroidId', mode, errors);
  return errors;
}

/**
 * 校验 iOS 独立覆写 Bundle Identifier（允许 `-`，严禁 `_`）。
 *
 * @param {string} bundleId 待校验 iOS PRODUCT_BUNDLE_IDENTIFIER
 * @param {'full'|'brand'} mode 定制模式
 * @returns {string[]} 错误描述列表
 */
export function validateAppIosBundleId(bundleId, mode) {
  const errors = [];
  const trimmed = String(bundleId || '').trim();
  if (!trimmed) {
    errors.push('appIosBundleId 不能为空');
    return errors;
  }
  if (trimmed.includes('_')) {
    errors.push(`appIosBundleId 严禁包含下划线 "_"（防止 App Store 拒收，当前: ${trimmed}）`);
  }
  if (trimmed.includes('--')) {
    errors.push(`appIosBundleId 禁止出现连续连字符 "--"（当前: ${trimmed}）`);
  }
  const segments = trimmed.split('.');
  if (segments.length < 2 || segments.length > 5) {
    errors.push(`appIosBundleId 段数须在 2~5 段之间（当前: ${trimmed}）`);
  }
  for (const seg of segments) {
    if (!APP_IOS_SEGMENT_REGEX.test(seg)) {
      errors.push(`appIosBundleId 含非法段 "${seg}"（仅限小写字母开头、小写字母/数字/单连字符且不得以连字符结尾）`);
    }
  }
  checkCommonAppIdNamespace(trimmed, 'appIosBundleId', mode, errors);
  return errors;
}

/**
 * 校验原生 App Dart 包名（snake_case + Dart 保留字黑名单）。
 *
 * @param {string} pkgName 待校验 Dart 包名
 * @param {'full'|'brand'} mode 定制模式
 * @returns {string[]} 错误描述列表
 */
export function validateAppDartPackage(pkgName, mode) {
  const errors = [];
  const trimmed = String(pkgName || '').trim();
  if (!trimmed) {
    errors.push('appDartPackage 不能为空');
    return errors;
  }
  if (!DART_PACKAGE_REGEX.test(trimmed)) {
    errors.push(`appDartPackage 格式非法（须匹配 ^[a-z][a-z0-9_]{1,63}$）: ${trimmed}`);
  } else if (DART_KEYWORDS.has(trimmed)) {
    errors.push(`appDartPackage 禁止使用 Dart 保留关键字: ${trimmed}`);
  }
  if (
    mode === 'full' &&
    (trimmed === 'ateng_solid_app' ||
      trimmed.includes('ateng_solid') ||
      trimmed.includes('ateng_boot') ||
      trimmed.includes('ateng_cloud'))
  ) {
    errors.push(`full 模式下 appDartPackage 禁止保留上游包名标识: ${trimmed}`);
  }
  return errors;
}

/**
 * 校验原生 App 自定义 URL Scheme（紧凑小写字母数字，full 模式禁含 atengsolid）。
 *
 * @param {string} scheme 待校验 URL Scheme
 * @param {'full'|'brand'} mode 定制模式
 * @returns {string[]} 错误描述列表
 */
export function validateAppUrlScheme(scheme, mode) {
  const errors = [];
  const trimmed = String(scheme || '').trim();
  if (!trimmed) {
    errors.push('appUrlScheme 不能为空');
    return errors;
  }
  if (!APP_SCHEME_REGEX.test(trimmed)) {
    errors.push(`appUrlScheme 格式非法（须匹配 ^[a-z][a-z0-9]{2,31}$）: ${trimmed}`);
  }
  if (mode === 'full' && trimmed.includes('atengsolid')) {
    errors.push(`full 模式下 appUrlScheme 禁止包含原厂标识 atengsolid: ${trimmed}`);
  }
  return errors;
}

/**
 * 校验并归一化对外企业官网门户公开根基址（可选，合法 `http(s)://` 根源，禁路径、查询串、片段与内嵌凭据）。
 *
 * @param {string} rawOrigin 待校验原始根基址
 * @returns {{ errors: string[], normalized: string }} 校验错误与去尾斜杠后的归一化根基址
 */
export function validatePortalPublicOrigin(rawOrigin) {
  const errors = [];
  const trimmed = String(rawOrigin || '').trim();
  if (!trimmed) {
    return { errors, normalized: '' };
  }
  if (hasAsciiControlChar(trimmed) || /\s/.test(trimmed)) {
    errors.push(`portalPublicOrigin 禁止包含空白或控制字符: ${trimmed}`);
    return { errors, normalized: '' };
  }
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    errors.push(`portalPublicOrigin 必须为合法 http(s):// 根基址 URL（如 https://www.acme.com），当前: ${trimmed}`);
    return { errors, normalized: '' };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    errors.push(`portalPublicOrigin 仅支持 http:// 或 https:// 协议（当前: ${parsed.protocol}）`);
  }
  if (!parsed.hostname) {
    errors.push(`portalPublicOrigin 缺少有效主机名: ${trimmed}`);
  }
  if (parsed.username || parsed.password) {
    errors.push('portalPublicOrigin 严禁包含用户凭据（username/password）');
  }
  if (parsed.pathname && parsed.pathname !== '/') {
    errors.push(`portalPublicOrigin 必须为站点根基址，严禁包含路径段 "${parsed.pathname}"`);
  }
  if (parsed.search || trimmed.includes('?')) {
    errors.push('portalPublicOrigin 严禁包含查询参数（?）');
  }
  if (parsed.hash || trimmed.includes('#')) {
    errors.push('portalPublicOrigin 严禁包含 URL 片段（#）');
  }
  return {
    errors,
    normalized: errors.length === 0 ? parsed.origin : '',
  };
}

/**
 * 校验口令是否符合服务端 PasswordPolicyValidator 复杂度基线（8~20 位、禁空白控制符、>=3 类字符）。
 *
 * @param {string} password 待校验口令
 * @returns {boolean} 是否合法
 */
export function isValidPasswordPolicy(password) {
  if (typeof password !== 'string') {
    return false;
  }
  if (password.length < 8 || password.length > 20) {
    return false;
  }
  if (/[\s\p{C}]/u.test(password)) {
    return false;
  }
  let categories = 0;
  if (/[A-Z]/.test(password)) categories += 1;
  if (/[a-z]/.test(password)) categories += 1;
  if (/[0-9]/.test(password)) categories += 1;
  if (/[^A-Za-z0-9\s\p{C}]/u.test(password)) categories += 1;
  return categories >= 3;
}

/**
 * 校验 Java 根包名格式、保留字与上游底座保留空间冲突。
 *
 * @param {string} pkg 待校验包名
 * @param {'full'|'brand'} mode 定制模式
 * @returns {string[]} 错误描述列表
 */
export function validateJavaPackage(pkg, mode) {
  const errors = [];
  if (typeof pkg !== 'string' || !pkg.trim()) {
    errors.push('javaPackage 不能为空');
    return errors;
  }
  const trimmed = pkg.trim();
  const segments = trimmed.split('.');
  if (segments.length < 2 || segments.length > 5) {
    errors.push(`javaPackage 段数须在 2~5 段之间（当前: ${trimmed}）`);
  }
  for (const seg of segments) {
    if (!JAVA_SEGMENT_REGEX.test(seg)) {
      errors.push(`javaPackage 含非法段 "${seg}"（仅限小写字母开头、小写字母/数字/下划线）`);
    } else if (JAVA_KEYWORDS.has(seg)) {
      errors.push(`javaPackage 含 Java 保留关键字 "${seg}"`);
    }
  }
  if (trimmed === 'io.github.atengk.boot' || trimmed.startsWith('io.github.atengk.boot.')) {
    errors.push(`javaPackage 禁止占用上游底座包名空间: ${trimmed}`);
  }
  if (trimmed === 'io.github.atengk.cloud' || trimmed.startsWith('io.github.atengk.cloud.')) {
    errors.push(`javaPackage 禁止占用上游底座包名空间: ${trimmed}`);
  }
  if (mode === 'full' && (trimmed === 'io.github.atengk.solid' || trimmed.startsWith('io.github.atengk.solid.'))) {
    errors.push('full 模式下 javaPackage 不能继续使用 io.github.atengk.solid');
  }
  return errors;
}

/**
 * 校验仓库/模块短名格式与保留标识冲突。
 *
 * @param {string} slug 待校验短名
 * @param {string} label 参数名称
 * @param {string[]} errors 错误收集数组
 */
function validateSlugField(slug, label, errors) {
  if (!SLUG_REGEX.test(slug) || slug.includes('--')) {
    errors.push(`${label} 格式非法（须为 3~32 位小写字母数字及单连字符）: ${slug}`);
  }
  if (RESERVED_SLUGS.has(slug) || slug.includes('ateng-solid')) {
    errors.push(`${label} 禁止包含或使用保留标识: ${slug}`);
  }
}

/**
 * 归一化并校验完整输入清单。
 *
 * @param {Record<string, any>} rawInput 原始 Manifest 或 CLI 合并参数
 * @param {object} [context] 运行上下文（contextMode/hasServer/hasAdminWeb/hasAdminWebVben/hasMp/baseDir）
 * @returns {{ valid: boolean, errors: string[], config: object }} 校验与归一化结果
 */
export function validateAndNormalizeInput(rawInput, context = {}) {
  const errors = [];
  const contextMode = context.contextMode || 'workspace';
  const hasServer = context.hasServer !== false;
  const hasMp = Boolean(context.hasMp);
  const hasApp = Boolean(context.hasApp);
  const hasDesktop = Boolean(context.hasDesktop);
  const hasPortalWeb = Boolean(context.hasPortalWeb);
  const baseDir = context.baseDir || process.cwd();
  const overrides = rawInput.overrides && typeof rawInput.overrides === 'object' ? rawInput.overrides : {};
  const opts = rawInput.options && typeof rawInput.options === 'object' ? rawInput.options : {};

  const pick = (key, fallback) => {
    if (rawInput[key] !== undefined && rawInput[key] !== null) return rawInput[key];
    if (overrides[key] !== undefined && overrides[key] !== null) return overrides[key];
    if (opts[key] !== undefined && opts[key] !== null) return opts[key];
    return fallback;
  };

  const rawSchemaVersion =
    rawInput.schemaVersion !== undefined && rawInput.schemaVersion !== null && String(rawInput.schemaVersion).trim() !== ''
      ? String(rawInput.schemaVersion).trim()
      : null;
  if (rawSchemaVersion !== null && !SUPPORTED_SCHEMA_VERSIONS.includes(rawSchemaVersion)) {
    errors.push(`不支持的 schemaVersion: ${rawInput.schemaVersion}（支持: ${SUPPORTED_SCHEMA_VERSIONS.join(' / ')}）`);
  }
  const isLegacySchemaBefore15 =
    rawSchemaVersion !== null && ['1.0', '1.1', '1.2', '1.3', '1.4'].includes(rawSchemaVersion);
  const isLegacySchemaBefore16 =
    rawSchemaVersion !== null && ['1.0', '1.1', '1.2', '1.3', '1.4', '1.5'].includes(rawSchemaVersion);

  const mode = String(pick('mode', 'full')).trim();
  if (!VALID_MODES.includes(mode)) {
    errors.push(`mode 必须为 ${VALID_MODES.join(' / ')} 之一（当前: ${mode}）`);
  }

  const topology = String(pick('topology', 'polyrepo')).trim();
  if (!VALID_TOPOLOGIES.includes(topology)) {
    errors.push(`topology 必须为 ${VALID_TOPOLOGIES.join(' / ')} 之一（当前: ${topology}）`);
  }

  let defaultServerMode = 'both';
  let defaultAdminWebVariant = 'both';
  if (contextMode === 'single-server') {
    defaultServerMode = 'both';
    defaultAdminWebVariant = 'none';
  } else if (contextMode === 'single-admin-web') {
    defaultServerMode = 'none';
    defaultAdminWebVariant = 'admin-web';
  } else if (contextMode === 'single-admin-web-vben') {
    defaultServerMode = 'none';
    defaultAdminWebVariant = 'admin-web-vben';
  } else if (contextMode === 'single-mp') {
    defaultServerMode = 'none';
    defaultAdminWebVariant = 'none';
  } else if (contextMode === 'single-app') {
    defaultServerMode = 'none';
    defaultAdminWebVariant = 'none';
  } else if (contextMode === 'single-desktop') {
    defaultServerMode = 'none';
    defaultAdminWebVariant = 'none';
  } else if (contextMode === 'single-portal-web') {
    defaultServerMode = 'none';
    defaultAdminWebVariant = 'none';
  }

  const serverMode = String(pick('serverMode', defaultServerMode)).trim();
  if (!VALID_SERVER_MODES.includes(serverMode)) {
    errors.push(`serverMode 必须为 ${VALID_SERVER_MODES.join(' / ')} 之一（当前: ${serverMode}）`);
  }

  const adminWebVariant = String(pick('adminWebVariant', defaultAdminWebVariant)).trim();
  if (!VALID_ADMIN_WEB_VARIANTS.includes(adminWebVariant)) {
    errors.push(`adminWebVariant 必须为 ${VALID_ADMIN_WEB_VARIANTS.join(' / ')} 之一（当前: ${adminWebVariant}）`);
  }

  const rawMpCandidate = pick('mpVariant', undefined);
  const rawMpTrimmed =
    rawMpCandidate !== undefined && rawMpCandidate !== null && String(rawMpCandidate).trim() !== ''
      ? String(rawMpCandidate).trim().toLowerCase()
      : null;
  const mpVariantExplicit = rawMpTrimmed !== null;
  if (mpVariantExplicit && !VALID_MP_VARIANTS.includes(rawMpTrimmed)) {
    errors.push(`mpVariant 必须为 ${VALID_MP_VARIANTS.join(' / ')} 之一（当前: ${rawMpTrimmed}）`);
  }

  const rawAppCandidate = pick('appVariant', undefined);
  const rawAppTrimmed =
    rawAppCandidate !== undefined && rawAppCandidate !== null && String(rawAppCandidate).trim() !== ''
      ? String(rawAppCandidate).trim().toLowerCase()
      : null;
  const appVariantExplicit = rawAppTrimmed !== null;
  if (appVariantExplicit && !VALID_APP_VARIANTS.includes(rawAppTrimmed)) {
    errors.push(`appVariant 必须为 ${VALID_APP_VARIANTS.join(' / ')} 之一（当前: ${rawAppTrimmed}）`);
  }

  const rawDesktopCandidate = pick('desktopVariant', undefined);
  const rawDesktopTrimmed =
    rawDesktopCandidate !== undefined && rawDesktopCandidate !== null && String(rawDesktopCandidate).trim() !== ''
      ? String(rawDesktopCandidate).trim().toLowerCase()
      : null;
  const desktopVariantExplicit = rawDesktopTrimmed !== null;
  if (desktopVariantExplicit && !VALID_DESKTOP_VARIANTS.includes(rawDesktopTrimmed)) {
    errors.push(`desktopVariant 必须为 ${VALID_DESKTOP_VARIANTS.join(' / ')} 之一（当前: ${rawDesktopTrimmed}）`);
  }

  const rawPortalWebCandidate = pick('portalWebVariant', undefined);
  const rawPortalWebTrimmed =
    rawPortalWebCandidate !== undefined &&
    rawPortalWebCandidate !== null &&
    String(rawPortalWebCandidate).trim() !== ''
      ? String(rawPortalWebCandidate).trim().toLowerCase()
      : null;
  const portalWebVariantExplicit = rawPortalWebTrimmed !== null;
  if (portalWebVariantExplicit && !VALID_PORTAL_WEB_VARIANTS.includes(rawPortalWebTrimmed)) {
    errors.push(
      `portalWebVariant 必须为 ${VALID_PORTAL_WEB_VARIANTS.join(' / ')} 之一（当前: ${rawPortalWebTrimmed}）`,
    );
  }

  const extensionsManifest = context.extensionsManifest ?? OFFICIAL_EXTENSIONS;
  const manifestHasMember =
    Array.isArray(extensionsManifest) &&
    extensionsManifest.some(spec => String(spec?.id || '').trim().toLowerCase() === 'member');
  const manifestHasPortal =
    Array.isArray(extensionsManifest) &&
    extensionsManifest.some(spec => String(spec?.id || '').trim().toLowerCase() === 'portal');
  const rawExtensions = pick('extensions', undefined);
  const extSelection = parseExtensionSelection(rawExtensions, extensionsManifest, {
    defaultMode: context.defaultExtensionsMode || 'all',
  });
  if (!extSelection.valid) {
    errors.push(...extSelection.errors);
  }

  let mpVariant = 'none';
  let mpAutoPrunedWithoutMember = false;
  if (contextMode === 'single-mp') {
    mpVariant = mpVariantExplicit ? rawMpTrimmed : 'mp';
  } else if (
    contextMode === 'single-server' ||
    contextMode === 'single-admin-web' ||
    contextMode === 'single-admin-web-vben' ||
    contextMode === 'single-app' ||
    contextMode === 'single-desktop' ||
    contextMode === 'single-portal-web'
  ) {
    mpVariant = mpVariantExplicit ? rawMpTrimmed : 'none';
  } else if (mpVariantExplicit) {
    mpVariant = rawMpTrimmed;
  } else if (!hasMp) {
    mpVariant = 'none';
  } else if (
    serverMode !== 'none' &&
    extSelection.valid &&
    manifestHasMember &&
    !extSelection.selectedIds.includes('member')
  ) {
    // 兼容 1.0~1.2 旧清单与旧 CLI 命令（未显式传入 mpVariant 且排除了 member 时自动收敛为 none）
    mpVariant = 'none';
    mpAutoPrunedWithoutMember = true;
  } else {
    mpVariant = 'mp';
  }

  let appVariant = 'none';
  let appAutoPrunedWithoutMember = false;
  if (contextMode === 'single-app') {
    appVariant = appVariantExplicit ? rawAppTrimmed : 'app';
  } else if (
    contextMode === 'single-server' ||
    contextMode === 'single-admin-web' ||
    contextMode === 'single-admin-web-vben' ||
    contextMode === 'single-mp' ||
    contextMode === 'single-desktop' ||
    contextMode === 'single-portal-web'
  ) {
    appVariant = appVariantExplicit ? rawAppTrimmed : 'none';
  } else if (appVariantExplicit) {
    appVariant = rawAppTrimmed;
  } else if (!hasApp) {
    appVariant = 'none';
  } else if (
    serverMode !== 'none' &&
    extSelection.valid &&
    manifestHasMember &&
    !extSelection.selectedIds.includes('member')
  ) {
    // 兼容 1.0~1.3 旧清单与旧 CLI 命令（未显式传入 appVariant 且排除了 member 时自动收敛为 none）
    appVariant = 'none';
    appAutoPrunedWithoutMember = true;
  } else {
    appVariant = 'app';
  }

  let desktopVariant = 'none';
  let desktopAutoPrunedForLegacySchema = false;
  if (contextMode === 'single-desktop') {
    desktopVariant = desktopVariantExplicit ? rawDesktopTrimmed : 'desktop';
  } else if (
    contextMode === 'single-server' ||
    contextMode === 'single-admin-web' ||
    contextMode === 'single-admin-web-vben' ||
    contextMode === 'single-mp' ||
    contextMode === 'single-app' ||
    contextMode === 'single-portal-web'
  ) {
    desktopVariant = desktopVariantExplicit ? rawDesktopTrimmed : 'none';
  } else if (desktopVariantExplicit) {
    desktopVariant = rawDesktopTrimmed;
  } else if (!hasDesktop) {
    desktopVariant = 'none';
  } else if (isLegacySchemaBefore15) {
    // 兼容 1.0~1.4 旧清单：未显式传入 desktopVariant 时自动收敛移除桌面端，防击穿既有回归基线
    desktopVariant = 'none';
    desktopAutoPrunedForLegacySchema = true;
  } else {
    desktopVariant = 'desktop';
  }

  let portalWebVariant = 'none';
  let portalWebAutoPrunedForLegacySchema = false;
  let portalWebAutoPrunedWithoutPortal = false;
  if (contextMode === 'single-portal-web') {
    portalWebVariant = portalWebVariantExplicit ? rawPortalWebTrimmed : 'portal';
  } else if (
    contextMode === 'single-server' ||
    contextMode === 'single-admin-web' ||
    contextMode === 'single-admin-web-vben' ||
    contextMode === 'single-mp' ||
    contextMode === 'single-app' ||
    contextMode === 'single-desktop'
  ) {
    portalWebVariant = portalWebVariantExplicit ? rawPortalWebTrimmed : 'none';
  } else if (portalWebVariantExplicit) {
    portalWebVariant = rawPortalWebTrimmed;
  } else if (!hasPortalWeb) {
    portalWebVariant = 'none';
  } else if (isLegacySchemaBefore16) {
    // 兼容 1.0~1.5 旧清单：未显式传入 portalWebVariant 时自动收敛移除门户端，防击穿既有回归基线
    portalWebVariant = 'none';
    portalWebAutoPrunedForLegacySchema = true;
  } else if (
    serverMode !== 'none' &&
    extSelection.valid &&
    manifestHasPortal &&
    !extSelection.selectedIds.includes('portal')
  ) {
    // 未声明旧 schemaVersion 且保留后端但排除 portal 扩展时，自动收敛移除门户端并记录告警
    portalWebVariant = 'none';
    portalWebAutoPrunedWithoutPortal = true;
  } else {
    portalWebVariant = 'portal';
  }

  if (
    contextMode === 'workspace' &&
    serverMode === 'none' &&
    adminWebVariant === 'none' &&
    mpVariant === 'none' &&
    appVariant === 'none' &&
    desktopVariant === 'none' &&
    portalWebVariant === 'none'
  ) {
    errors.push('后端、管理后台前端、移动端小程序、原生 App、跨平台桌面端与企业官网门户六端不能同时为 none（工作区至少需保留一端）');
  }
  if (
    contextMode === 'workspace' &&
    mpVariantExplicit &&
    mpVariant === 'mp' &&
    serverMode !== 'none' &&
    extSelection.valid &&
    manifestHasMember &&
    !extSelection.selectedIds.includes('member')
  ) {
    errors.push('保留移动端小程序（mpVariant=mp）且开启后端时，extensions 必须包含 member');
  }
  if (
    contextMode === 'workspace' &&
    appVariantExplicit &&
    appVariant === 'app' &&
    serverMode !== 'none' &&
    extSelection.valid &&
    manifestHasMember &&
    !extSelection.selectedIds.includes('member')
  ) {
    errors.push('保留跨平台原生 App（appVariant=app）且开启后端时，extensions 必须包含 member');
  }
  if (
    contextMode === 'workspace' &&
    portalWebVariantExplicit &&
    portalWebVariant === 'portal' &&
    serverMode !== 'none' &&
    extSelection.valid &&
    manifestHasPortal &&
    !extSelection.selectedIds.includes('portal')
  ) {
    errors.push('保留对外企业官网门户（portalWebVariant=portal）且开启后端时，extensions 必须包含 portal');
  }
  if (contextMode === 'single-server') {
    if (serverMode === 'none') {
      errors.push('后端单仓模式下 serverMode 不能为 none（须为 monolith / cloud / both）');
    }
    if (adminWebVariant !== 'none') {
      errors.push('后端单仓模式下不支持指定前端变体 adminWebVariant');
    }
    if (mpVariant !== 'none') {
      errors.push('后端单仓模式下不支持指定小程序形态 mpVariant=mp');
    }
    if (appVariant !== 'none') {
      errors.push('后端单仓模式下不支持指定原生 App 形态 appVariant=app');
    }
    if (desktopVariant !== 'none') {
      errors.push('后端单仓模式下不支持指定跨平台桌面端形态 desktopVariant=desktop');
    }
    if (portalWebVariant !== 'none') {
      errors.push('后端单仓模式下不支持指定企业官网门户形态 portalWebVariant=portal');
    }
  } else if (contextMode === 'single-admin-web') {
    if (serverMode !== 'none') {
      errors.push('自研前端单仓模式下不支持指定后端形态 serverMode');
    }
    if (adminWebVariant !== 'admin-web') {
      errors.push('自研前端单仓模式下 adminWebVariant 必须为 admin-web');
    }
    if (mpVariant !== 'none') {
      errors.push('自研前端单仓模式下不支持指定小程序形态 mpVariant=mp');
    }
    if (appVariant !== 'none') {
      errors.push('自研前端单仓模式下不支持指定原生 App 形态 appVariant=app');
    }
    if (desktopVariant !== 'none') {
      errors.push('自研前端单仓模式下不支持指定跨平台桌面端形态 desktopVariant=desktop');
    }
    if (portalWebVariant !== 'none') {
      errors.push('自研前端单仓模式下不支持指定企业官网门户形态 portalWebVariant=portal');
    }
  } else if (contextMode === 'single-admin-web-vben') {
    if (serverMode !== 'none') {
      errors.push('VBen 前端单仓模式下不支持指定后端形态 serverMode');
    }
    if (adminWebVariant !== 'admin-web-vben') {
      errors.push('VBen 前端单仓模式下 adminWebVariant 必须为 admin-web-vben');
    }
    if (mpVariant !== 'none') {
      errors.push('VBen 前端单仓模式下不支持指定小程序形态 mpVariant=mp');
    }
    if (appVariant !== 'none') {
      errors.push('VBen 前端单仓模式下不支持指定原生 App 形态 appVariant=app');
    }
    if (desktopVariant !== 'none') {
      errors.push('VBen 前端单仓模式下不支持指定跨平台桌面端形态 desktopVariant=desktop');
    }
    if (portalWebVariant !== 'none') {
      errors.push('VBen 前端单仓模式下不支持指定企业官网门户形态 portalWebVariant=portal');
    }
  } else if (contextMode === 'single-mp') {
    if (serverMode !== 'none') {
      errors.push('小程序单仓模式下不支持指定后端形态 serverMode');
    }
    if (adminWebVariant !== 'none') {
      errors.push('小程序单仓模式下不支持指定管理后台前端变体 adminWebVariant');
    }
    if (mpVariant !== 'mp') {
      errors.push('小程序单仓模式下 mpVariant 必须为 mp');
    }
    if (appVariant !== 'none') {
      errors.push('小程序单仓模式下不支持指定原生 App 形态 appVariant=app');
    }
    if (desktopVariant !== 'none') {
      errors.push('小程序单仓模式下不支持指定跨平台桌面端形态 desktopVariant=desktop');
    }
    if (portalWebVariant !== 'none') {
      errors.push('小程序单仓模式下不支持指定企业官网门户形态 portalWebVariant=portal');
    }
    if (extSelection.valid && manifestHasMember && !extSelection.selectedIds.includes('member')) {
      errors.push('小程序单仓模式必须保留 member 扩展（可传 --extensions member 单裁商城，禁止 --extensions none）');
    }
  } else if (contextMode === 'single-app') {
    if (serverMode !== 'none') {
      errors.push('原生 App 单仓模式下不支持指定后端形态 serverMode');
    }
    if (adminWebVariant !== 'none') {
      errors.push('原生 App 单仓模式下不支持指定管理后台前端变体 adminWebVariant');
    }
    if (mpVariant !== 'none') {
      errors.push('原生 App 单仓模式下不支持指定小程序形态 mpVariant=mp');
    }
    if (appVariant !== 'app') {
      errors.push('原生 App 单仓模式下 appVariant 必须为 app');
    }
    if (desktopVariant !== 'none') {
      errors.push('原生 App 单仓模式下不支持指定跨平台桌面端形态 desktopVariant=desktop');
    }
    if (portalWebVariant !== 'none') {
      errors.push('原生 App 单仓模式下不支持指定企业官网门户形态 portalWebVariant=portal');
    }
    if (extSelection.valid && manifestHasMember && !extSelection.selectedIds.includes('member')) {
      errors.push('原生 App 单仓模式必须保留 member 扩展（可传 --extensions member 单裁商城，禁止 --extensions none）');
    }
  } else if (contextMode === 'single-desktop') {
    if (serverMode !== 'none') {
      errors.push('跨平台桌面端单仓模式下不支持指定后端形态 serverMode');
    }
    if (adminWebVariant !== 'none') {
      errors.push('跨平台桌面端单仓模式下不支持指定管理后台前端变体 adminWebVariant');
    }
    if (mpVariant !== 'none') {
      errors.push('跨平台桌面端单仓模式下不支持指定小程序形态 mpVariant=mp');
    }
    if (appVariant !== 'none') {
      errors.push('跨平台桌面端单仓模式下不支持指定原生 App 形态 appVariant=app');
    }
    if (desktopVariant !== 'desktop') {
      errors.push('跨平台桌面端单仓模式下 desktopVariant 必须为 desktop');
    }
    if (portalWebVariant !== 'none') {
      errors.push('跨平台桌面端单仓模式下不支持指定企业官网门户形态 portalWebVariant=portal');
    }
  } else if (contextMode === 'single-portal-web') {
    if (serverMode !== 'none') {
      errors.push('企业官网门户单仓模式下不支持指定后端形态 serverMode');
    }
    if (adminWebVariant !== 'none') {
      errors.push('企业官网门户单仓模式下不支持指定管理后台前端变体 adminWebVariant');
    }
    if (mpVariant !== 'none') {
      errors.push('企业官网门户单仓模式下不支持指定小程序形态 mpVariant=mp');
    }
    if (appVariant !== 'none') {
      errors.push('企业官网门户单仓模式下不支持指定原生 App 形态 appVariant=app');
    }
    if (desktopVariant !== 'none') {
      errors.push('企业官网门户单仓模式下不支持指定跨平台桌面端形态 desktopVariant=desktop');
    }
    if (portalWebVariant !== 'portal') {
      errors.push('企业官网门户单仓模式下 portalWebVariant 必须为 portal');
    }
  }

  const projectSlug = String(pick('projectSlug', '')).trim();
  if (!projectSlug) {
    errors.push('projectSlug 为必填项（小写 kebab-case，如 acme-erp）');
  } else {
    validateSlugField(projectSlug, 'projectSlug', errors);
  }

  const rawJavaPackage = pick('javaPackage', '');
  let javaPackage = typeof rawJavaPackage === 'string' ? rawJavaPackage.trim() : '';
  const needsServerJavaPackage = mode === 'full' && serverMode !== 'none' && hasServer;
  if (mode === 'brand' && serverMode !== 'none' && !javaPackage) {
    javaPackage = 'io.github.atengk.solid';
  } else if (needsServerJavaPackage) {
    errors.push(...validateJavaPackage(javaPackage, mode));
  } else if (javaPackage) {
    errors.push(...validateJavaPackage(javaPackage, mode));
  }

  const brandShortName = String(pick('brandShortName', '')).trim();
  if (!brandShortName || brandShortName.length > 32) {
    errors.push('brandShortName 必须为 1~32 字符的非空字符串');
  }

  const mpAppTitleOverride = String(pick('mpAppTitle', '')).trim();
  const appDisplayNameOverride = String(pick('appDisplayName', '')).trim();
  const desktopProductNameOverride = String(pick('desktopProductName', '')).trim();
  const portalSiteTitleOverride = String(pick('portalSiteTitle', '')).trim();
  const rawAppTitle = String(pick('appTitle', '')).trim();
  const appTitle =
    rawAppTitle ||
    (contextMode === 'single-mp' && brandShortName
      ? mpAppTitleOverride || `${brandShortName} 商城`
      : contextMode === 'single-app' && brandShortName
        ? appDisplayNameOverride || `${brandShortName} 商城`
        : contextMode === 'single-desktop' && brandShortName
          ? desktopProductNameOverride || `${brandShortName} 桌面端`
          : contextMode === 'single-portal-web' && brandShortName
            ? portalSiteTitleOverride || `${brandShortName} 官网`
            : '');
  if (!appTitle || appTitle.length > 64) {
    errors.push('appTitle 必须为 1~64 字符的非空字符串');
  }

  const adminWebRepoNameOverride = String(pick('adminWebRepoName', '')).trim();
  if (adminWebRepoNameOverride) {
    validateSlugField(adminWebRepoNameOverride, 'adminWebRepoName', errors);
  }

  const adminWebVbenRepoNameOverride = String(pick('adminWebVbenRepoName', '')).trim();
  if (adminWebVbenRepoNameOverride) {
    validateSlugField(adminWebVbenRepoNameOverride, 'adminWebVbenRepoName', errors);
  }

  const mpRepoNameOverride = String(pick('mpRepoName', '')).trim();
  if (mpRepoNameOverride) {
    if (mode === 'full') {
      validateSlugField(mpRepoNameOverride, 'mpRepoName', errors);
    } else if (!SLUG_REGEX.test(mpRepoNameOverride) || mpRepoNameOverride.includes('--')) {
      errors.push(`mpRepoName 格式非法（须为 3~32 位小写字母数字及单连字符）: ${mpRepoNameOverride}`);
    }
  }

  const mpAppIdOverride = String(pick('mpAppId', '')).trim();
  if (mpAppIdOverride && !WX_APPID_REGEX.test(mpAppIdOverride)) {
    errors.push('mpAppId 格式非法（须为标准 18 位微信小程序 AppID，匹配 ^wx[0-9a-f]{16}$）');
  }

  const appRepoNameOverride = String(pick('appRepoName', '')).trim();
  if (appRepoNameOverride) {
    if (mode === 'full') {
      validateSlugField(appRepoNameOverride, 'appRepoName', errors);
    } else if (!SLUG_REGEX.test(appRepoNameOverride) || appRepoNameOverride.includes('--')) {
      errors.push(`appRepoName 格式非法（须为 3~32 位小写字母数字及单连字符）: ${appRepoNameOverride}`);
    }
  }

  if (appDisplayNameOverride && appDisplayNameOverride.length > 64) {
    errors.push('appDisplayName 长度不能超过 64 个字符');
  }

  const appDartPackageOverride = String(pick('appDartPackage', '')).trim();
  if (appDartPackageOverride) {
    errors.push(...validateAppDartPackage(appDartPackageOverride, mode));
  }

  const appIdOverride = String(pick('appId', '')).trim();
  if (appIdOverride) {
    errors.push(...validateAppUnifiedId(appIdOverride, mode));
  }

  const appAndroidIdOverride = String(pick('appAndroidId', '')).trim();
  if (appAndroidIdOverride) {
    errors.push(...validateAppAndroidId(appAndroidIdOverride, mode));
  }

  const appIosBundleIdOverride = String(pick('appIosBundleId', '')).trim();
  if (appIosBundleIdOverride) {
    errors.push(...validateAppIosBundleId(appIosBundleIdOverride, mode));
  }

  const appUrlSchemeOverride = String(pick('appUrlScheme', '')).trim();
  if (appUrlSchemeOverride) {
    errors.push(...validateAppUrlScheme(appUrlSchemeOverride, mode));
  }

  if (mode === 'full' && appVariant === 'app') {
    const hasBothPlatformOverrides = Boolean(appAndroidIdOverride && appIosBundleIdOverride);
    if (!javaPackage && !appIdOverride && !hasBothPlatformOverrides) {
      errors.push(
        'full 模式下保留原生 App 且未提供 javaPackage（serverMode=none 或 single-app）时，必须显式传入 --app-id（或同时提供 --app-android-id 与 --app-ios-bundle-id），严禁默放 com.example.*',
      );
    } else if (javaPackage && !appIdOverride && !hasBothPlatformOverrides) {
      const derivedAppId = deriveDefaultAppIdFromJavaPackage(javaPackage);
      if (derivedAppId) {
        if (!appAndroidIdOverride) {
          errors.push(...validateAppAndroidId(derivedAppId, mode));
        }
        if (!appIosBundleIdOverride) {
          errors.push(...validateAppIosBundleId(derivedAppId, mode));
        }
      }
    }
    if (!appDartPackageOverride && projectSlug) {
      errors.push(...validateAppDartPackage(`${projectSlug.replaceAll('-', '_')}_app`, mode));
    }
    if (!appUrlSchemeOverride && projectSlug) {
      errors.push(...validateAppUrlScheme(projectSlug.replaceAll('-', ''), mode));
    }
  }

  const desktopRepoNameOverride = String(pick('desktopRepoName', '')).trim();
  if (desktopRepoNameOverride) {
    if (mode === 'full') {
      validateSlugField(desktopRepoNameOverride, 'desktopRepoName', errors);
    } else if (!SLUG_REGEX.test(desktopRepoNameOverride) || desktopRepoNameOverride.includes('--')) {
      errors.push(`desktopRepoName 格式非法（须为 3~32 位小写字母数字及单连字符）: ${desktopRepoNameOverride}`);
    }
  }

  if (desktopProductNameOverride) {
    errors.push(...validateDesktopProductName(desktopProductNameOverride));
  } else if (desktopVariant === 'desktop' && brandShortName) {
    errors.push(...validateDesktopProductName(`${brandShortName} 桌面端`));
  }

  const desktopIdentifierOverride = String(pick('desktopIdentifier', '')).trim();
  if (desktopIdentifierOverride) {
    errors.push(...validateDesktopIdentifier(desktopIdentifierOverride, mode));
  }

  const desktopRustLibOverride = String(pick('desktopRustLib', '')).trim();
  if (desktopRustLibOverride) {
    errors.push(...validateDesktopRustLib(desktopRustLibOverride, mode));
  }

  const desktopUrlSchemeOverride = String(pick('desktopUrlScheme', '')).trim();
  if (desktopUrlSchemeOverride) {
    errors.push(...validateDesktopUrlScheme(desktopUrlSchemeOverride, mode));
  }

  const desktopUpdaterPubkeyOverride = String(pick('desktopUpdaterPubkey', '')).trim();
  if (desktopUpdaterPubkeyOverride) {
    errors.push(...validateDesktopUpdaterPubkey(desktopUpdaterPubkeyOverride));
  }

  if (mode === 'full' && desktopVariant === 'desktop') {
    const artifactPrefixCandidate = String(pick('artifactPrefix', '')).trim() || projectSlug;
    if (!javaPackage && !desktopIdentifierOverride) {
      errors.push(
        'full 模式下保留跨平台桌面端且未提供 javaPackage（serverMode=none 或 single-desktop）时，必须显式传入 --desktop-id，严禁默放占位标识',
      );
    } else if (javaPackage && !desktopIdentifierOverride) {
      const derivedDesktopId = deriveDefaultDesktopIdFromJavaPackage(javaPackage);
      if (derivedDesktopId) {
        errors.push(...validateDesktopIdentifier(derivedDesktopId, mode));
      }
    }
    if (!desktopRustLibOverride && (desktopRepoNameOverride || artifactPrefixCandidate)) {
      const derivedDesktopRepo = desktopRepoNameOverride || `${artifactPrefixCandidate}-desktop`;
      errors.push(...validateDesktopRustLib(`${derivedDesktopRepo.replaceAll('-', '_')}_lib`, mode));
    }
    if (!desktopUrlSchemeOverride && projectSlug) {
      errors.push(...validateDesktopUrlScheme(deriveDefaultDesktopSchemeFromSlug(projectSlug), mode));
    }
  }

  const portalWebRepoNameOverride = String(pick('portalWebRepoName', '')).trim();
  if (portalWebRepoNameOverride) {
    if (mode === 'full') {
      validateSlugField(portalWebRepoNameOverride, 'portalWebRepoName', errors);
    } else if (!SLUG_REGEX.test(portalWebRepoNameOverride) || portalWebRepoNameOverride.includes('--')) {
      errors.push(
        `portalWebRepoName 格式非法（须为 3~32 位小写字母数字及单连字符）: ${portalWebRepoNameOverride}`,
      );
    }
  }

  if (portalSiteTitleOverride) {
    if (portalSiteTitleOverride.length > 64) {
      errors.push('portalSiteTitle 长度不能超过 64 个字符');
    } else if (hasAsciiControlChar(portalSiteTitleOverride)) {
      errors.push('portalSiteTitle 禁止包含 ASCII 控制字符');
    }
  }

  const rawPortalPublicOrigin = String(pick('portalPublicOrigin', '')).trim();
  const portalOriginValidation = validatePortalPublicOrigin(rawPortalPublicOrigin);
  if (portalOriginValidation.errors.length > 0) {
    errors.push(...portalOriginValidation.errors);
  }
  const portalPublicOriginOverride = portalOriginValidation.normalized;

  if (mode === 'full' && adminWebVariant === 'both') {
    const resolvedWebName = adminWebRepoNameOverride || `${projectSlug}-admin-web`;
    const resolvedVbenName = adminWebVbenRepoNameOverride || `${projectSlug}-admin-web-vben`;
    if (resolvedWebName === resolvedVbenName) {
      errors.push(`双管理端并存时 adminWebRepoName 与 adminWebVbenRepoName 不能重名: ${resolvedWebName}`);
    }
  }

  const primaryColor = String(pick('primaryColor', '')).trim();
  if (primaryColor && !HEX_COLOR_REGEX.test(primaryColor)) {
    errors.push(`primaryColor 必须为 6 位 Hex 色值（如 #0f766e），当前: ${primaryColor}`);
  }

  const initPassword = String(pick('initPassword', '')).trim();
  if (initPassword && !isValidPasswordPolicy(initPassword)) {
    errors.push('initPassword 必须为 8~20 位无空白字符串，且包含大写字母/小写字母/数字/特殊字符至少 3 类');
  }

  const classPrefixOverride = String(pick('classPrefix', '')).trim();
  if (classPrefixOverride && !PASCAL_PREFIX_REGEX.test(classPrefixOverride)) {
    errors.push(`classPrefix 格式非法（须为 PascalCase，如 AcmeErp）: ${classPrefixOverride}`);
  }

  const configPrefixOverride = String(pick('configPrefix', '')).trim();
  if (configPrefixOverride) {
    if (!CONFIG_PREFIX_REGEX.test(configPrefixOverride)) {
      errors.push(`configPrefix 格式非法（须为点分小写段，如 acme.erp）: ${configPrefixOverride}`);
    } else if (configPrefixOverride === 'ateng.boot' || configPrefixOverride.startsWith('ateng.boot.') || configPrefixOverride === 'ateng.cloud' || configPrefixOverride.startsWith('ateng.cloud.')) {
      errors.push(`configPrefix 禁止占用上游底座配置命名空间: ${configPrefixOverride}`);
    }
  }

  const envPrefixOverride = String(pick('envPrefix', '')).trim();
  if (envPrefixOverride && !ENV_PREFIX_REGEX.test(envPrefixOverride)) {
    errors.push(`envPrefix 格式非法（须为大写下划线格式，如 ACME_ERP）: ${envPrefixOverride}`);
  }

  const redisPrefixOverride = String(pick('redisKeyPrefix', '')).trim();
  if (redisPrefixOverride && !REDIS_PREFIX_REGEX.test(redisPrefixOverride)) {
    errors.push(`redisKeyPrefix 格式非法（须以英文冒号结尾，如 acme_erp:）: ${redisPrefixOverride}`);
  }

  const dbNameOverride = String(pick('dbName', '')).trim();
  if (dbNameOverride && !DB_NAME_REGEX.test(dbNameOverride)) {
    errors.push(`dbName 格式非法（须为小写字母数字下划线，如 acme_erp）: ${dbNameOverride}`);
  }

  const checkAsset = (rawAssetPath, label, allowedExts) => {
    const val = String(rawAssetPath || '').trim();
    if (!val) return '';
    const resolved = path.isAbsolute(val) ? val : path.resolve(baseDir, val);
    if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
      errors.push(`${label} 指定的文件不存在: ${val}`);
      return '';
    }
    const ext = path.extname(resolved).toLowerCase();
    if (!allowedExts.has(ext)) {
      errors.push(`${label} 仅支持 ${Array.from(allowedExts).join('/')} 格式（当前: ${ext || '无扩展名'}）`);
      return '';
    }
    return resolved;
  };

  const logoPath = checkAsset(pick('logoPath', ''), 'logoPath', LOGO_EXTS);
  const faviconPath = checkAsset(pick('faviconPath', ''), 'faviconPath', FAVICON_EXTS);

  const normalized = {
    schemaVersion: SCHEMA_VERSION,
    mode,
    topology,
    serverMode,
    adminWebVariant,
    mpVariant,
    mpVariantExplicit,
    mpAutoPrunedWithoutMember,
    appVariant,
    appVariantExplicit,
    appAutoPrunedWithoutMember,
    desktopVariant,
    desktopVariantExplicit,
    desktopAutoPrunedForLegacySchema,
    portalWebVariant,
    portalWebVariantExplicit,
    portalWebAutoPrunedForLegacySchema,
    portalWebAutoPrunedWithoutPortal,
    extensions: extSelection.selectedIds,
    extensionsSpec: extSelection.selectionMode,
    extensionsExplicit: extSelection.explicit,
    projectSlug,
    javaPackage,
    brandShortName,
    appTitle,
    overrides: {
      groupId: String(pick('groupId', '')).trim(),
      artifactPrefix: String(pick('artifactPrefix', '')).trim(),
      modulePrefix: String(pick('modulePrefix', '')).trim(),
      adminWebRepoName: adminWebRepoNameOverride,
      adminWebVbenRepoName: adminWebVbenRepoNameOverride,
      mpRepoName: mpRepoNameOverride,
      mpAppTitle: mpAppTitleOverride,
      mpAppId: mpAppIdOverride,
      appRepoName: appRepoNameOverride,
      appDartPackage: appDartPackageOverride,
      appDisplayName: appDisplayNameOverride,
      appId: appIdOverride,
      appAndroidId: appAndroidIdOverride,
      appIosBundleId: appIosBundleIdOverride,
      appUrlScheme: appUrlSchemeOverride,
      desktopRepoName: desktopRepoNameOverride,
      desktopProductName: desktopProductNameOverride,
      desktopIdentifier: desktopIdentifierOverride,
      desktopRustLib: desktopRustLibOverride,
      desktopUrlScheme: desktopUrlSchemeOverride,
      desktopUpdaterPubkey: desktopUpdaterPubkeyOverride,
      portalWebRepoName: portalWebRepoNameOverride,
      portalSiteTitle: portalSiteTitleOverride,
      portalPublicOrigin: portalPublicOriginOverride,
      classPrefix: classPrefixOverride,
      configPrefix: configPrefixOverride,
      envPrefix: envPrefixOverride,
      redisKeyPrefix: redisPrefixOverride,
      dbName: dbNameOverride,
      storagePrefix: String(pick('storagePrefix', '')).trim(),
      gitBaseUrl: String(pick('gitBaseUrl', '')).trim().replace(/\/+$/, ''),
      authorName: String(pick('authorName', '')).trim(),
      primaryColor,
      slogan: String(pick('slogan', '')).trim(),
      subSlogan: String(pick('subSlogan', '')).trim(),
      footerText: String(pick('footerText', '')).trim(),
      logoPath,
      faviconPath,
      initPassword,
      superAdminUsername: String(pick('superAdminUsername', '')).trim(),
      defaultTenantName: String(pick('defaultTenantName', '')).trim(),
      rootDeptName: String(pick('rootDeptName', '')).trim(),
    },
    options: {
      resetGit: Boolean(pick('resetGit', false)),
      replaceAuthor: Boolean(pick('replaceAuthor', false)),
      keepUpstreamDocs: Boolean(pick('keepUpstreamDocs', false)),
      keepCustomizer: Boolean(pick('keepCustomizer', false)),
      keepE2e: Boolean(pick('keepE2e', false)),
      allowPrerelease: Boolean(pick('allowPrerelease', false)),
      verify: Boolean(pick('verify', false)),
      force: Boolean(pick('force', false)),
    },
  };

  return {
    valid: errors.length === 0,
    errors,
    config: normalized,
  };
}

/**
 * 生成可落盘编辑的声明式 JSON 清单模板。
 *
 * @returns {object} 标准样例配置对象
 */
export function generateExampleConfig() {
  return {
    schemaVersion: SCHEMA_VERSION,
    mode: 'full',
    topology: 'polyrepo',
    serverMode: 'monolith',
    adminWebVariant: 'admin-web',
    mpVariant: 'none',
    appVariant: 'none',
    desktopVariant: 'none',
    portalWebVariant: 'none',
    extensions: 'none',
    projectSlug: 'acme-erp',
    javaPackage: 'com.acme.erp',
    brandShortName: 'Acme ERP',
    appTitle: '星辰 ERP 管理后台',
    overrides: {
      groupId: '',
      artifactPrefix: '',
      modulePrefix: '',
      adminWebRepoName: '',
      adminWebVbenRepoName: '',
      mpRepoName: '',
      mpAppTitle: '',
      mpAppId: '',
      appRepoName: '',
      appDartPackage: '',
      appDisplayName: '',
      appId: '',
      appAndroidId: '',
      appIosBundleId: '',
      appUrlScheme: '',
      desktopRepoName: '',
      desktopProductName: '',
      desktopIdentifier: '',
      desktopRustLib: '',
      desktopUrlScheme: '',
      desktopUpdaterPubkey: '',
      portalWebRepoName: '',
      portalSiteTitle: '',
      portalPublicOrigin: '',
      classPrefix: '',
      configPrefix: '',
      envPrefix: '',
      redisKeyPrefix: '',
      dbName: '',
      storagePrefix: '',
      gitBaseUrl: 'https://github.com/acme-org',
      authorName: 'Acme Team',
      primaryColor: '#0f766e',
      slogan: '稳固内核 · 精密治理',
      subSlogan: '面向企业级业务的统一认证、权限控制与运营管理平台。',
      footerText: '星辰 ERP 控制台',
      logoPath: '',
      faviconPath: '',
      initPassword: 'ChangeMe@2026',
      superAdminUsername: 'superadmin',
      defaultTenantName: '平台默认租户',
      rootDeptName: '平台总部',
    },
    options: {
      resetGit: false,
      replaceAuthor: false,
      keepUpstreamDocs: false,
      keepCustomizer: false,
      keepE2e: false,
      allowPrerelease: false,
      verify: false,
      force: false,
    },
  };
}
