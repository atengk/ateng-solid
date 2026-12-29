import { describe, expect, it } from 'vitest';
import {
  bindDialectSql,
  createProbeAdapter,
  isTransientDbConnectionError,
  parseJdbcUrl,
} from '../../src/probes/db-probe';

/**
 * 双模数据库只读探针解析纯单元测试（覆盖 MySQL / PostgreSQL JDBC 解析与方言占位符改写）。
 *
 * @author Ateng
 * @since 2026-12-01
 */
describe('dual-dialect DB probe parser', () => {
  it('parses JDBC MySQL URLs including host, port, and database name', () => {
    const parsed = parseJdbcUrl(
      'jdbc:mysql://127.0.0.1:13306/ateng_solid?useUnicode=true&serverTimezone=Asia/Shanghai',
    );
    expect(parsed).toEqual({
      dialect: 'mysql',
      host: '127.0.0.1',
      port: 13306,
      database: 'ateng_solid',
      schema: undefined,
    });
  });

  it('parses JDBC PostgreSQL URLs with optional currentSchema', () => {
    const parsed = parseJdbcUrl(
      'jdbc:postgresql://localhost:5432/ateng_solid?currentSchema=solid_app&TimeZone=Asia/Shanghai',
    );
    expect(parsed).toEqual({
      dialect: 'postgresql',
      host: 'localhost',
      port: 5432,
      database: 'ateng_solid',
      schema: 'solid_app',
    });
  });

  it('rejects unsupported JDBC URLs explicitly', () => {
    expect(() => parseJdbcUrl('jdbc:oracle:thin:@localhost:1521:xe')).toThrow(/不支持的数据库/);
  });

  it('rewrites positional placeholders cleanly for PostgreSQL while preserving MySQL SQL', () => {
    const sql =
      "SELECT id, status FROM sys_user WHERE tenant_id = ? AND username = ? AND remark <> 'a?b'";
    expect(bindDialectSql('mysql', sql)).toBe(sql);
    expect(bindDialectSql('postgresql', sql)).toBe(
      "SELECT id, status FROM sys_user WHERE tenant_id = $1 AND username = $2 AND remark <> 'a?b'",
    );
  });

  it('retries readonly queries on transient ECONNRESET and fails fast on syntax errors', async () => {
    expect(isTransientDbConnectionError(Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }))).toBe(true);
    expect(isTransientDbConnectionError(Object.assign(new Error('Unknown column'), { code: 'ER_BAD_FIELD_ERROR' }))).toBe(false);

    let attempts = 0;
    const probe = createProbeAdapter(
      'mysql',
      async <T extends Record<string, unknown>>() => {
        attempts += 1;
        if (attempts === 1) {
          throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' });
        }
        return [{ ok: 1 } as unknown as T];
      },
      async () => {},
    );

    const row = await probe.queryOne<{ ok: number }>('SELECT 1 AS ok');
    expect(row).toEqual({ ok: 1 });
    expect(attempts).toBe(2);

    let syntaxAttempts = 0;
    const syntaxProbe = createProbeAdapter(
      'mysql',
      async () => {
        syntaxAttempts += 1;
        throw Object.assign(new Error('You have an error in your SQL syntax'), {
          code: 'ER_PARSE_ERROR',
        });
      },
      async () => {},
    );
    await expect(syntaxProbe.queryOne('SELECT * FROM')).rejects.toThrow(/SQL syntax/);
    expect(syntaxAttempts).toBe(1);
  });
});
