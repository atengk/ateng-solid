import Redis from 'ioredis';

/**
 * Redis 观测探针：基于工作区统一 `key-prefix`（默认 `solid:`）非阻塞扫描与核验缓存/会话状态，并提供严格受限于 `rate_limit:` 键空间的测后清理。
 *
 * @author Ateng
 * @since 2026-12-01
 */

export interface RedisProbeConfig {
  host: string;
  port: number;
  password: string;
  database: number;
  keyPrefix: string;
}

export class RedisProbe {
  private readonly client: Redis;
  private readonly keyPrefix: string;

  /**
   * 初始化带超时保护的惰性 Redis 客户端。
   *
   * @param config Redis 连接参数与键前缀
   */
  constructor(config: RedisProbeConfig) {
    this.keyPrefix = config.keyPrefix.endsWith(':') ? config.keyPrefix : `${config.keyPrefix}:`;
    this.client = new Redis({
      host: config.host,
      port: config.port,
      password: config.password || undefined,
      db: config.database,
      connectTimeout: 8_000,
      commandTimeout: 5_000,
      maxRetriesPerRequest: 2,
      lazyConnect: true,
    });
  }

  /**
   * 拼接带全局 `key-prefix` 的物理键名（幂等兼容已含前缀的传入值）。
   *
   * @param relativeKey 业务相对键名
   * @return 物理完整键名
   */
  buildPhysicalKey(relativeKey: string): string {
    return relativeKey.startsWith(this.keyPrefix) ? relativeKey : `${this.keyPrefix}${relativeKey}`;
  }

  private resolveKey(key: string, usePrefix: boolean): string {
    return usePrefix ? this.buildPhysicalKey(key) : key;
  }

  /**
   * 使用非阻塞 `SCAN` 按前缀模式枚举匹配键名。
   *
   * @param relativePattern 相对键名通配模式（如 `dict:*` 或完整模式）
   * @param maxKeys         单次最多返回键数量（默认 `200`）
   * @param usePrefix       是否自动拼接全局 `key-prefix`（默认 `true`；Sa-Token 等独立键空间传 `false`）
   * @return 匹配的物理键名列表
   */
  async scanKeys(relativePattern: string, maxKeys = 200, usePrefix = true): Promise<string[]> {
    const match = this.resolveKey(relativePattern, usePrefix);
    const collected: string[] = [];
    let cursor = '0';

    do {
      const [nextCursor, batch] = await this.client.scan(cursor, 'MATCH', match, 'COUNT', 100);
      cursor = nextCursor;
      for (const key of batch) {
        collected.push(key);
        if (collected.length >= maxKeys) {
          return collected;
        }
      }
    } while (cursor !== '0');

    return collected;
  }

  /**
   * 检查指定键是否存在。
   *
   * @param relativeKey 业务键名或原始完整键名
   * @param usePrefix   是否自动拼接全局 `key-prefix`（默认 `true`；Sa-Token 原生键传 `false`）
   * @return 存在返回 `true`
   */
  async exists(relativeKey: string, usePrefix = true): Promise<boolean> {
    const count = await this.client.exists(this.resolveKey(relativeKey, usePrefix));
    return count > 0;
  }

  /**
   * 读取指定键的字符串值（键不存在时返回 `null`）。
   *
   * @param relativeKey 业务键名或原始完整键名
   * @param usePrefix   是否自动拼接全局 `key-prefix`（默认 `true`；Sa-Token 原生键传 `false`）
   * @return 键对应的字符串值或 `null`
   */
  async get(relativeKey: string, usePrefix = true): Promise<string | null> {
    return this.client.get(this.resolveKey(relativeKey, usePrefix));
  }

  /**
   * 只读获取 Hash 指定字段的字符串值（键或字段不存在时返回 `null`）。
   *
   * @param relativeKey 业务键名或原始完整键名
   * @param field       Hash 字段名
   * @param usePrefix   是否自动拼接全局 `key-prefix`（默认 `true`；扩展专属固定前缀键传 `false`）
   * @return 字段字符串值或 `null`
   */
  async hget(relativeKey: string, field: string, usePrefix = true): Promise<string | null> {
    return this.client.hget(this.resolveKey(relativeKey, usePrefix), field);
  }

  /**
   * 只读读取指定 Hash 键全部字段与值（键不存在时返回空对象）。
   *
   * @param relativeKey 业务键名或原始完整键名
   * @param usePrefix   是否自动拼接全局 `key-prefix`（默认 `true`；扩展专属固定前缀键传 `false`）
   * @return Hash 字段映射对象
   */
  async hgetall(relativeKey: string, usePrefix = true): Promise<Record<string, string>> {
    return this.client.hgetall(this.resolveKey(relativeKey, usePrefix));
  }

  /**
   * 查询指定 Set 集合键的全部成员（键不存在时返回空数组）。
   *
   * @param relativeKey 业务键名或原始完整键名
   * @param usePrefix   是否自动拼接全局 `key-prefix`（默认 `true`；扩展专属固定前缀键传 `false`）
   * @return 集合成员字符串数组
   */
  async smembers(relativeKey: string, usePrefix = true): Promise<string[]> {
    return this.client.smembers(this.resolveKey(relativeKey, usePrefix));
  }

  /**
   * 查询指定键的剩余生存时间（秒）：`-2` 表示不存在，`-1` 表示永不过期。
   *
   * @param relativeKey 业务键名或原始完整键名
   * @param usePrefix   是否自动拼接全局 `key-prefix`（默认 `true`）
   * @return 剩余 TTL 秒数
   */
  async ttl(relativeKey: string, usePrefix = true): Promise<number> {
    return this.client.ttl(this.resolveKey(relativeKey, usePrefix));
  }

  /**
   * 仅限测后清理：遍历完整 `SCAN` 游标并删除严格匹配 `rate_limit:` 命名空间的临时限流桶键，防止污染后续用例。
   *
   * @param pattern   含 `rate_limit:` 的匹配模式（如 `*solid:rate_limit:ip:*:auth:captcha*`）
   * @param usePrefix 是否自动拼接全局 `key-prefix`（默认 `false`，兼容 Redisson Hash-Tag `{...}` 衍生键）
   * @return 实际删除的物理 Redis 键数量
   */
  async deleteRateLimitKeys(pattern: string, usePrefix = false): Promise<number> {
    const trimmed = pattern.trim();
    if (!trimmed || /\s/.test(trimmed) || !trimmed.includes('rate_limit:')) {
      throw new Error(
        `拒绝清理非限流命名空间的 Redis 模式 "${pattern}"（必须显式包含 "rate_limit:"）`,
      );
    }
    const match = this.resolveKey(trimmed, usePrefix);
    let cursor = '0';
    let deletedCount = 0;

    do {
      const [nextCursor, batch] = await this.client.scan(cursor, 'MATCH', match, 'COUNT', 200);
      cursor = nextCursor;
      if (batch.length > 0) {
        deletedCount += await this.client.del(...batch);
      }
    } while (cursor !== '0');

    return deletedCount;
  }

  /**
   * 关闭 Redis 连接。
   */
  async close(): Promise<void> {
    await this.client.quit().catch(() => {
      this.client.disconnect();
    });
  }
}
