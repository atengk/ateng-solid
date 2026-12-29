/**
 * 数据库只读观测探针：依据 JDBC URL 自动路由 MySQL 与 PostgreSQL 方言驱动，严禁执行写操作。
 *
 * @author Ateng
 * @since 2026-12-01
 */

export type DbDialect = 'mysql' | 'postgresql';

export interface ParsedJdbcConfig {
  dialect: DbDialect;
  host: string;
  port: number;
  database: string;
  schema?: string;
}

export interface DbConnectionConfig {
  url: string;
  username: string;
  password: string;
}

export interface DbProbe {
  readonly dialect: DbDialect;
  queryAll<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<T[]>;
  queryOne<T extends Record<string, unknown> = Record<string, unknown>>(
    sql: string,
    params?: readonly unknown[],
  ): Promise<T | null>;
  close(): Promise<void>;
}

const DB_TIMEOUT_MS = 10_000;
const DB_IDLE_TIMEOUT_MS = 30_000;
const DB_TRANSIENT_RETRY_LIMIT = 2;
const DB_TRANSIENT_RETRY_DELAY_MS = 150;
const TRANSIENT_DB_ERROR_CODES = new Set([
  'ECONNRESET',
  'EPIPE',
  'ETIMEDOUT',
  'PROTOCOL_CONNECTION_LOST',
  'PROTOCOL_ENQUEUE_AFTER_FATAL_ERROR',
  'PROTOCOL_ENQUEUE_AFTER_QUIT',
  'CONNECTION_TERMINATED',
]);

/**
 * 判定异常是否属于空闲连接被远端/网关单向回收导致的瞬态断链，仅对只读查询允许幂等重试。
 *
 * @param err 驱动抛出的原始异常对象
 * @return 是否为可安全重试的瞬态连接错误
 */
export function isTransientDbConnectionError(err: unknown): boolean {
  if (!err || typeof err !== 'object') {
    return false;
  }
  const code = 'code' in err && typeof err.code === 'string' ? err.code.toUpperCase() : '';
  if (code && TRANSIENT_DB_ERROR_CODES.has(code)) {
    return true;
  }
  const message = 'message' in err && typeof err.message === 'string' ? err.message : '';
  return /ECONNRESET|PROTOCOL_CONNECTION_LOST|Connection lost|Connection terminated unexpectedly/i.test(
    message,
  );
}

/**
 * 解析标准 MySQL / PostgreSQL JDBC 连接串。
 *
 * @param jdbcUrl 后端同源 `SOLID_DB_URL`
 * @return 结构化方言、主机、端口与库名配置
 * @throws {Error} 连接串为空或数据库方言不受支持时抛出异常
 */
export function parseJdbcUrl(jdbcUrl: string): ParsedJdbcConfig {
  const trimmed = jdbcUrl.trim();
  if (!trimmed.startsWith('jdbc:')) {
    throw new Error(`无效的 JDBC URL（缺少 jdbc: 前缀）: ${jdbcUrl}`);
  }

  const withoutJdbc = trimmed.slice('jdbc:'.length);
  const schemeEnd = withoutJdbc.indexOf('://');
  if (schemeEnd <= 0) {
    throw new Error(`不支持的数据库 JDBC URL 格式: ${jdbcUrl}`);
  }

  const scheme = withoutJdbc.slice(0, schemeEnd).toLowerCase();
  let dialect: DbDialect;
  let defaultPort: number;
  if (scheme === 'mysql') {
    dialect = 'mysql';
    defaultPort = 3306;
  } else if (scheme === 'postgresql') {
    dialect = 'postgresql';
    defaultPort = 5432;
  } else {
    throw new Error(`不支持的数据库方言 "${scheme}"，仅支持 mysql 与 postgresql`);
  }

  const parsedUrl = new URL(`http://${withoutJdbc.slice(schemeEnd + 3)}`);
  const database = parsedUrl.pathname.replace(/^\/+/, '').split('/')[0] ?? '';
  if (!parsedUrl.hostname || !database) {
    throw new Error(`JDBC URL 缺少主机或数据库名: ${jdbcUrl}`);
  }

  const port = parsedUrl.port ? Number.parseInt(parsedUrl.port, 10) : defaultPort;
  const schema = parsedUrl.searchParams.get('currentSchema') || undefined;

  return {
    dialect,
    host: parsedUrl.hostname,
    port,
    database,
    schema,
  };
}

/**
 * 将 `?` 占位符安全转换为目标方言 SQL 参数语法（保留单引号字面量内的问号不变）。
 *
 * @param dialect 目标数据库方言
 * @param sql     标准 ANSI 参数化 SQL
 * @return 适配目标驱动的参数化 SQL
 */
export function bindDialectSql(dialect: DbDialect, sql: string): string {
  if (dialect === 'mysql') {
    return sql;
  }

  let paramIndex = 0;
  let inSingleQuote = false;
  let output = '';

  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i] ?? '';
    if (ch === "'") {
      output += ch;
      if (inSingleQuote && sql[i + 1] === "'") {
        output += "'";
        i += 1;
      } else {
        inSingleQuote = !inSingleQuote;
      }
      continue;
    }
    if (!inSingleQuote && ch === '?') {
      paramIndex += 1;
      output += `$${paramIndex}`;
      continue;
    }
    output += ch;
  }
  return output;
}

export function createProbeAdapter(
  dialect: DbDialect,
  runQuery: <T extends Record<string, unknown>>(sql: string, params: readonly unknown[]) => Promise<T[]>,
  closePool: () => Promise<void>,
): DbProbe {
  const queryAll = async <T extends Record<string, unknown>>(
    sql: string,
    params: readonly unknown[] = [],
  ): Promise<T[]> => {
    const boundSql = bindDialectSql(dialect, sql);
    let lastError: unknown;
    for (let attempt = 0; attempt <= DB_TRANSIENT_RETRY_LIMIT; attempt += 1) {
      try {
        return await runQuery<T>(boundSql, params);
      } catch (err) {
        lastError = err;
        if (attempt >= DB_TRANSIENT_RETRY_LIMIT || !isTransientDbConnectionError(err)) {
          throw err;
        }
        await new Promise((resolve) => {
          setTimeout(resolve, DB_TRANSIENT_RETRY_DELAY_MS * (attempt + 1));
        });
      }
    }
    throw lastError;
  };

  return {
    dialect,
    queryAll,
    async queryOne<T extends Record<string, unknown>>(
      sql: string,
      params: readonly unknown[] = [],
    ): Promise<T | null> {
      const rows = await queryAll<T>(sql, params);
      return rows[0] ?? null;
    },
    close: closePool,
  };
}

/**
 * 创建遵循观测探针隔离原则的双模只读数据库探针。
 *
 * @param config 数据库连接凭据（URL、账号、密码）
 * @return 可执行参数化只读查询的 {@link DbProbe} 实例
 */
export async function createDbProbe(config: DbConnectionConfig): Promise<DbProbe> {
  if (!config.url) {
    throw new Error('未配置 SOLID_DB_URL，无法初始化数据库观测探针');
  }
  const parsed = parseJdbcUrl(config.url);

  if (parsed.dialect === 'mysql') {
    const mysql = await import('mysql2/promise');
    const pool = mysql.createPool({
      host: parsed.host,
      port: parsed.port,
      user: config.username,
      password: config.password,
      database: parsed.database,
      connectTimeout: DB_TIMEOUT_MS,
      connectionLimit: 4,
      enableKeepAlive: true,
      keepAliveInitialDelay: 10_000,
      idleTimeout: DB_IDLE_TIMEOUT_MS,
      supportBigNumbers: true,
      bigNumberStrings: true,
    });

    return createProbeAdapter(
      'mysql',
      async <T extends Record<string, unknown>>(sql: string, params: readonly unknown[]) => {
        const [rows] = await pool.query({
          sql,
          values: [...params],
          timeout: DB_TIMEOUT_MS,
        });
        return Array.isArray(rows) ? (rows as T[]) : [];
      },
      () => pool.end(),
    );
  }

  const pg = await import('pg');
  const pool = new pg.Pool({
    host: parsed.host,
    port: parsed.port,
    user: config.username,
    password: config.password,
    database: parsed.database,
    connectionTimeoutMillis: DB_TIMEOUT_MS,
    statement_timeout: DB_TIMEOUT_MS,
    idleTimeoutMillis: DB_IDLE_TIMEOUT_MS,
    keepAlive: true,
    max: 4,
    options: parsed.schema ? `-c search_path=${parsed.schema}` : undefined,
  });

  return createProbeAdapter(
    'postgresql',
    async <T extends Record<string, unknown>>(sql: string, params: readonly unknown[]) => {
      const result = await pool.query(sql, [...params]);
      return (result.rows as T[]) ?? [];
    },
    () => pool.end(),
  );
}
