import { deflateRawSync, inflateRawSync } from 'node:zlib';

/**
 * 零外部依赖 ZIP 容器读写原语（支持 Java `ZipOutputStream` bit-3 流式数据描述符）。
 *
 * @author Ateng
 * @since 2026-12-01
 */

/** 单个 ZIP 归档写入条目 */
export interface ZipArchiveEntry {
  /** 归档内相对文件路径 */
  name: string;
  /** 未压缩原始字节载荷 */
  content: Buffer;
}

export const ZIP_LOCAL_HEADER_SIG = 0x04034b50;
export const ZIP_DATA_DESCRIPTOR_SIG = 0x08074b50;
export const ZIP_CENTRAL_HEADER_SIG = 0x02014b50;
export const ZIP_EOCD_SIG = 0x06054b50;

export const ZIP_VERSION_20 = 20;
export const ZIP_FLAG_DATA_DESCRIPTOR = 0x0008;
export const ZIP_FLAG_UTF8 = 0x0800;
export const ZIP_METHOD_STORED = 0;
export const ZIP_METHOD_DEFLATE = 8;

export const ZIP_LOCAL_HEADER_SIZE = 30;
export const ZIP_CENTRAL_HEADER_SIZE = 46;
export const ZIP_EOCD_SIZE = 22;

const LOCAL_CRC_OFFSET = 14;
const LOCAL_COMP_SIZE_OFFSET = 18;
const LOCAL_UNCOMP_SIZE_OFFSET = 22;
const LOCAL_NAME_LEN_OFFSET = 26;
const LOCAL_EXTRA_LEN_OFFSET = 28;

const CENTRAL_METHOD_OFFSET = 10;
const CENTRAL_CRC_OFFSET = 16;
const CENTRAL_COMP_SIZE_OFFSET = 20;
const CENTRAL_UNCOMP_SIZE_OFFSET = 24;
const CENTRAL_NAME_LEN_OFFSET = 28;
const CENTRAL_EXTRA_LEN_OFFSET = 30;
const CENTRAL_COMMENT_LEN_OFFSET = 32;
const CENTRAL_LOCAL_OFFSET = 42;

const EOCD_DISK_ENTRIES_OFFSET = 8;
const EOCD_TOTAL_ENTRIES_OFFSET = 10;
const EOCD_CD_SIZE_OFFSET = 12;
const EOCD_CD_OFFSET = 16;
const MAX_ZIP_COMMENT_BYTES = 65_535;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let crc = i;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) !== 0 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
    table[i] = crc >>> 0;
  }
  return table;
})();

/**
 * 计算原始字节序列的 IEEE 802.3 CRC-32 校验和。
 *
 * @param data 待校验字节缓冲区
 * @return 无符号 32 位 CRC 校验值
 */
export function crc32(data: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = ((CRC32_TABLE[(crc ^ byte) & 0xff] ?? 0) ^ (crc >>> 8)) >>> 0;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * 将内存文件集合打包为标准 DEFLATE 压缩 ZIP 归档（含 UTF-8 文件名标志）。
 *
 * @param entries 待写入的归档条目列表
 * @return ZIP 二进制 Buffer
 */
export function buildZipArchive(entries: readonly ZipArchiveEntry[]): Buffer {
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const compressed = deflateRawSync(entry.content);
    const sum = crc32(entry.content);

    const localHeader = Buffer.alloc(ZIP_LOCAL_HEADER_SIZE);
    localHeader.writeUInt32LE(ZIP_LOCAL_HEADER_SIG, 0);
    localHeader.writeUInt16LE(ZIP_VERSION_20, 4);
    localHeader.writeUInt16LE(ZIP_FLAG_UTF8, 6);
    localHeader.writeUInt16LE(ZIP_METHOD_DEFLATE, 8);
    localHeader.writeUInt32LE(sum, LOCAL_CRC_OFFSET);
    localHeader.writeUInt32LE(compressed.length, LOCAL_COMP_SIZE_OFFSET);
    localHeader.writeUInt32LE(entry.content.length, LOCAL_UNCOMP_SIZE_OFFSET);
    localHeader.writeUInt16LE(nameBuf.length, LOCAL_NAME_LEN_OFFSET);
    localChunks.push(localHeader, nameBuf, compressed);

    const centralHeader = Buffer.alloc(ZIP_CENTRAL_HEADER_SIZE);
    centralHeader.writeUInt32LE(ZIP_CENTRAL_HEADER_SIG, 0);
    centralHeader.writeUInt16LE(ZIP_VERSION_20, 4);
    centralHeader.writeUInt16LE(ZIP_VERSION_20, 6);
    centralHeader.writeUInt16LE(ZIP_FLAG_UTF8, 8);
    centralHeader.writeUInt16LE(ZIP_METHOD_DEFLATE, CENTRAL_METHOD_OFFSET);
    centralHeader.writeUInt32LE(sum, CENTRAL_CRC_OFFSET);
    centralHeader.writeUInt32LE(compressed.length, CENTRAL_COMP_SIZE_OFFSET);
    centralHeader.writeUInt32LE(entry.content.length, CENTRAL_UNCOMP_SIZE_OFFSET);
    centralHeader.writeUInt16LE(nameBuf.length, CENTRAL_NAME_LEN_OFFSET);
    centralHeader.writeUInt32LE(offset, CENTRAL_LOCAL_OFFSET);
    centralChunks.push(centralHeader, nameBuf);

    offset += localHeader.length + nameBuf.length + compressed.length;
  }

  const centralDirBuffer = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(ZIP_EOCD_SIZE);
  eocd.writeUInt32LE(ZIP_EOCD_SIG, 0);
  eocd.writeUInt16LE(entries.length, EOCD_DISK_ENTRIES_OFFSET);
  eocd.writeUInt16LE(entries.length, EOCD_TOTAL_ENTRIES_OFFSET);
  eocd.writeUInt32LE(centralDirBuffer.length, EOCD_CD_SIZE_OFFSET);
  eocd.writeUInt32LE(offset, EOCD_CD_OFFSET);

  return Buffer.concat([...localChunks, centralDirBuffer, eocd]);
}

/**
 * 解析 ZIP 归档的中央目录并按条目解压返回内容映射（兼容流式 bit-3 数据描述符）。
 *
 * @param buffer ZIP 文件二进制 Buffer
 * @return 条目相对路径到解压后字节内容的映射表
 */
export function readZipEntries(buffer: Buffer): Map<string, Buffer> {
  if (buffer.length < ZIP_EOCD_SIZE || buffer.readUInt32LE(0) !== ZIP_LOCAL_HEADER_SIG) {
    throw new Error('无效的 .xlsx 文件：缺少 ZIP PK 头签名');
  }

  let eocdOffset = -1;
  const minOffset = Math.max(0, buffer.length - (ZIP_EOCD_SIZE + MAX_ZIP_COMMENT_BYTES));
  for (let i = buffer.length - ZIP_EOCD_SIZE; i >= minOffset; i -= 1) {
    if (buffer.readUInt32LE(i) === ZIP_EOCD_SIG) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) {
    throw new Error('无效的 .xlsx 文件：未定位到 ZIP 中央目录结束记录');
  }

  const totalEntries = buffer.readUInt16LE(eocdOffset + EOCD_TOTAL_ENTRIES_OFFSET);
  const centralDirOffset = buffer.readUInt32LE(eocdOffset + EOCD_CD_OFFSET);
  const entries = new Map<string, Buffer>();

  let cursor = centralDirOffset;
  for (let i = 0; i < totalEntries; i += 1) {
    if (
      cursor + ZIP_CENTRAL_HEADER_SIZE > buffer.length ||
      buffer.readUInt32LE(cursor) !== ZIP_CENTRAL_HEADER_SIG
    ) {
      throw new Error(`无效的 ZIP 中央目录头: index=${i}`);
    }
    const compressionMethod = buffer.readUInt16LE(cursor + CENTRAL_METHOD_OFFSET);
    const compressedSize = buffer.readUInt32LE(cursor + CENTRAL_COMP_SIZE_OFFSET);
    const fileNameLength = buffer.readUInt16LE(cursor + CENTRAL_NAME_LEN_OFFSET);
    const extraLength = buffer.readUInt16LE(cursor + CENTRAL_EXTRA_LEN_OFFSET);
    const commentLength = buffer.readUInt16LE(cursor + CENTRAL_COMMENT_LEN_OFFSET);
    const localHeaderOffset = buffer.readUInt32LE(cursor + CENTRAL_LOCAL_OFFSET);

    const name = buffer
      .subarray(cursor + ZIP_CENTRAL_HEADER_SIZE, cursor + ZIP_CENTRAL_HEADER_SIZE + fileNameLength)
      .toString('utf8');
    cursor += ZIP_CENTRAL_HEADER_SIZE + fileNameLength + extraLength + commentLength;
    if (name.endsWith('/')) {
      continue;
    }
    if (
      localHeaderOffset + ZIP_LOCAL_HEADER_SIZE > buffer.length ||
      buffer.readUInt32LE(localHeaderOffset) !== ZIP_LOCAL_HEADER_SIG
    ) {
      throw new Error(`无效的 ZIP 本地文件头: ${name}`);
    }
    const localNameLen = buffer.readUInt16LE(localHeaderOffset + LOCAL_NAME_LEN_OFFSET);
    const localExtraLen = buffer.readUInt16LE(localHeaderOffset + LOCAL_EXTRA_LEN_OFFSET);
    const dataStart = localHeaderOffset + ZIP_LOCAL_HEADER_SIZE + localNameLen + localExtraLen;
    const rawSlice = buffer.subarray(dataStart, dataStart + compressedSize);

    if (compressionMethod === ZIP_METHOD_STORED) {
      entries.set(name, Buffer.from(rawSlice));
    } else if (compressionMethod === ZIP_METHOD_DEFLATE) {
      entries.set(name, inflateRawSync(rawSlice));
    } else {
      throw new Error(`不支持的 ZIP 压缩算法 (${compressionMethod}): ${name}`);
    }
  }

  return entries;
}
