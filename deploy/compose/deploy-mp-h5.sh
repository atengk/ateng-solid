#!/usr/bin/env bash
# ==============================================================================
# ateng-solid-mp H5 静态产物原子部署脚本（配合宿主机 Nginx 与 GitHub Release SSH 调用）
#
# 从标准输入或指定 .tar.gz 归档文件安全校验并解压 H5 静态构建产物，以原子软链切换
# `${MP_H5_BASE_DIR}/current` 实现零停机更新，并自动清理过期历史版本目录。
#
# 用法:
#   ./deploy-mp-h5.sh <tag_name> [tarball_path]
#   ./deploy-mp-h5.sh v1.2.0 < ateng-solid-mp-h5-v1.2.0.tar.gz
#
# @author Ateng
# @since 2027-01-02
# ==============================================================================

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BASE_DIR="${MP_H5_BASE_DIR:-${SCRIPT_DIR}/mp-h5}"
KEEP_RELEASES="${MP_H5_KEEP_RELEASES:-5}"

log_info() { printf "[INFO] %s\n" "$1"; }
log_ok() { printf "[OK] %s\n" "$1"; }
log_err() { printf "[ERROR] %s\n" "$1" >&2; }

if [[ $# -lt 1 || $# -gt 2 ]]; then
  log_err "用法: $0 <tag_name> [tarball_path]"
  exit 1
fi

TAG_NAME="$1"
TARBALL_ARG="${2:-}"

if ! [[ "${TAG_NAME}" =~ ^[A-Za-z0-9._+-]+$ ]]; then
  log_err "非法版本标识: ${TAG_NAME}"
  exit 1
fi

if ! [[ "${KEEP_RELEASES}" =~ ^[1-9][0-9]*$ ]]; then
  log_err "MP_H5_KEEP_RELEASES 必须为正整数: ${KEEP_RELEASES}"
  exit 1
fi

RELEASES_DIR="${BASE_DIR}/releases"
CURRENT_LINK="${BASE_DIR}/current"
TARGET_DIR="${RELEASES_DIR}/${TAG_NAME}"

mkdir -p "${RELEASES_DIR}"
chmod a+rx "${BASE_DIR}" "${RELEASES_DIR}"

TMP_ARCHIVE=""
STAGING_DIR=""
cleanup() {
  if [[ -n "${TMP_ARCHIVE}" && -f "${TMP_ARCHIVE}" ]]; then
    rm -f "${TMP_ARCHIVE}"
  fi
  if [[ -n "${STAGING_DIR}" && -d "${STAGING_DIR}" ]]; then
    rm -rf "${STAGING_DIR}"
  fi
}
trap cleanup EXIT

# 1. 准备待校验的归档文件（支持文件路径或 stdin 流式传输）
if [[ -n "${TARBALL_ARG}" ]]; then
  if [[ ! -f "${TARBALL_ARG}" ]]; then
    log_err "未找到归档文件: ${TARBALL_ARG}"
    exit 1
  fi
  ARCHIVE_FILE="${TARBALL_ARG}"
else
  TMP_ARCHIVE="$(mktemp "${RELEASES_DIR}/.archive-${TAG_NAME}-XXXXXX.tar.gz")"
  cat > "${TMP_ARCHIVE}"
  if [[ ! -s "${TMP_ARCHIVE}" ]]; then
    log_err "标准输入未接收到任何 H5 归档内容。"
    exit 1
  fi
  ARCHIVE_FILE="${TMP_ARCHIVE}"
fi

# 2. 前置安全扫描：阻断绝对路径与父目录穿越，确认入口 index.html 存在
TAR_ENTRIES="$(tar -tzf "${ARCHIVE_FILE}")"
if printf '%s\n' "${TAR_ENTRIES}" | grep -Eq '(^/|(^|/)\.\.(/|$))'; then
  log_err "归档包包含非法绝对路径或路径穿越条目，已拦截部署！"
  exit 1
fi
if ! printf '%s\n' "${TAR_ENTRIES}" | grep -Eq '^(\./)?index\.html$'; then
  log_err "归档包根目录缺少 index.html，拒绝切换生产站点！"
  exit 1
fi

# 3. 隔离解压、赋予 Nginx 只读权限并原子切换 current 软链
STAGING_DIR="$(mktemp -d "${RELEASES_DIR}/.staging-${TAG_NAME}-XXXXXX")"
tar -xzf "${ARCHIVE_FILE}" -C "${STAGING_DIR}"
chmod -R a+rX "${STAGING_DIR}"

rm -rf "${TARGET_DIR}"
mv "${STAGING_DIR}" "${TARGET_DIR}"
STAGING_DIR=""

TMP_LINK="${BASE_DIR}/.current.tmp.$$"
ln -sfn "${TARGET_DIR}" "${TMP_LINK}"
mv -Tf "${TMP_LINK}" "${CURRENT_LINK}"
log_ok "已原子切换 mp-h5 生产软链: ${CURRENT_LINK} -> ${TARGET_DIR}"

# 4. 按修改时间倒序保留最近 N 个历史版本，清理过期目录
OLD_COUNT=0
while IFS= read -r old_dir; do
  [[ -n "${old_dir}" ]] || continue
  if [[ "${old_dir}" == "${TARGET_DIR}" ]]; then
    continue
  fi
  rm -rf "${old_dir}"
  OLD_COUNT=$((OLD_COUNT + 1))
done < <(
  find "${RELEASES_DIR}" -mindepth 1 -maxdepth 1 -type d ! -name '.*' -printf '%T@ %p\n' \
    | sort -rn \
    | tail -n "+$((KEEP_RELEASES + 1))" \
    | awk '{print $2}'
)

if [[ "${OLD_COUNT}" -gt 0 ]]; then
  log_info "已清理 ${OLD_COUNT} 个过期历史版本目录（保留最近 ${KEEP_RELEASES} 版）。"
fi
