import { defineConfig } from 'vitest/config';

/**
 * e2e 纯单元测试 Vitest 配置（仅执行 tests/unit 下离线守卫与探针单测，不启动 Playwright）。
 *
 * @author Ateng
 * @since 2026-12-01
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/unit/**/*.spec.ts'],
    maxWorkers: 4,
    testTimeout: 30_000,
  },
});
