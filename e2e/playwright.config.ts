import { defineConfig, type Project } from '@playwright/test';
import { loadE2eConfig } from './src/core/config';

/**
 * Playwright 双端黑盒运行配置：支持按 `E2E_WEB_TARGET` 调度 `admin-web` 与 `admin-web-vben` 并优先复用系统 Chrome/Edge 通道。
 *
 * @author Ateng
 * @since 2026-12-01
 */

const config = loadE2eConfig();

const channelOption =
  config.browserChannel === 'chromium' ? undefined : config.browserChannel;

const allProjects: Project[] = [
  {
    name: 'admin-web',
    use: {
      baseURL: config.adminWebUrl,
      channel: channelOption,
    },
  },
  {
    name: 'admin-web-vben',
    use: {
      baseURL: config.vbenWebUrl,
      channel: channelOption,
    },
  },
];

const selectedProjects =
  config.webTarget === 'all'
    ? allProjects
    : allProjects.filter((project) => project.name === config.webTarget);

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 240_000,
  expect: {
    // 远程中间件高 RTT 下，整页刷新触发路由守卫拉取菜单/权限耗时偏长，放宽断言默认等待窗口
    timeout: 30_000,
  },
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    headless: true,
    viewport: { width: 1440, height: 900 },
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: selectedProjects,
});
