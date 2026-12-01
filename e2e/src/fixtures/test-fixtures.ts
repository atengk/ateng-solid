import { test as base } from '@playwright/test';
import { SolidApiClient } from '../clients/api-client';
import { loadE2eConfig, type E2eRuntimeConfig } from '../core/config';
import { RuntimeInvariantTracker } from '../core/invariants';
import type { AdminWebVariant } from '../pages/admin-actions';
import { createDbProbe, type DbProbe } from '../probes/db-probe';
import { RedisProbe } from '../probes/redis-probe';

/**
 * E2E 全栈测试夹具：自动挂载零异常不变量守卫、DB/Redis 观测探针与 LIFO 后置清理注册表。
 *
 * @author Ateng
 * @since 2026-12-01
 */

export type CleanupTask = () => Promise<void>;

export interface E2eTestFixtures {
  e2eConfig: E2eRuntimeConfig;
  targetVariant: AdminWebVariant;
  invariants: RuntimeInvariantTracker;
  db: DbProbe;
  redis: RedisProbe;
  api: SolidApiClient;
  registerCleanup: (task: CleanupTask) => void;
}

export const test = base.extend<E2eTestFixtures>({
  // eslint-disable-next-line no-empty-pattern
  e2eConfig: async ({}, use) => {
    await use(loadE2eConfig());
  },

  targetVariant: async ({}, use, testInfo) => {
    const variant: AdminWebVariant =
      testInfo.project.name === 'admin-web-vben' ? 'admin-web-vben' : 'admin-web';
    await use(variant);
  },

  invariants: async ({ page }, use) => {
    const tracker = new RuntimeInvariantTracker();
    const detach = tracker.attachToPage(page);
    try {
      await use(tracker);
    } finally {
      detach();
    }
    tracker.assertClean();
  },

  db: async ({ e2eConfig }, use) => {
    const probe = await createDbProbe(e2eConfig.db);
    try {
      await use(probe);
    } finally {
      await probe.close();
    }
  },

  redis: async ({ e2eConfig }, use) => {
    const probe = new RedisProbe(e2eConfig.redis);
    try {
      await use(probe);
    } finally {
      await probe.close();
    }
  },

  api: async ({ request, e2eConfig }, use) => {
    await use(new SolidApiClient(request, e2eConfig.apiBaseUrl));
  },

  registerCleanup: async ({}, use) => {
    const tasks: CleanupTask[] = [];
    await use((task: CleanupTask) => {
      tasks.push(task);
    });

    const errors: unknown[] = [];
    for (let i = tasks.length - 1; i >= 0; i -= 1) {
      const task = tasks[i];
      if (!task) {
        continue;
      }
      try {
        await task();
      } catch (err) {
        errors.push(err);
      }
    }
    if (errors.length > 0) {
      throw new AggregateError(errors, '测试后置清理任务存在失败项');
    }
  },
});

export { expect } from '@playwright/test';
