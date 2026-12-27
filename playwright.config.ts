import fs from 'node:fs';
import path from 'node:path';
import { chromium, defineConfig, devices } from '@playwright/test';

function resolveLocalChromium(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }

  const defaultPath = chromium.executablePath();
  if (fs.existsSync(defaultPath)) {
    return undefined;
  }

  const cacheDir = process.env.PLAYWRIGHT_BROWSERS_PATH || '/opt/ms-playwright';
  if (!fs.existsSync(cacheDir)) {
    return undefined;
  }

  const candidates = fs
    .readdirSync(cacheDir)
    .filter((entry) => entry.startsWith('chromium-'))
    .sort()
    .reverse();

  for (const dir of candidates) {
    const linux64 = path.join(cacheDir, dir, 'chrome-linux64', 'chrome');
    if (fs.existsSync(linux64)) return linux64;
    const legacy = path.join(cacheDir, dir, 'chrome-linux', 'chrome');
    if (fs.existsSync(legacy)) return legacy;
  }

  return undefined;
}

const executablePath = resolveLocalChromium();
const launchOptions = executablePath ? { executablePath } : undefined;

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: 'http://127.0.0.1:4321',
    trace: 'on-first-retry',
    launchOptions,
  },
  projects: [
    {
      name: 'desktop-chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 1440, height: 900 },
        launchOptions,
      },
    },
    {
      name: 'mobile-chromium',
      use: {
        ...devices['Pixel 7'],
        viewport: { width: 390, height: 844 },
        launchOptions,
      },
    },
  ],
  webServer: {
    command: 'pnpm preview --host 127.0.0.1 --port 4321 --ignore-lock',
    env: {
      ...process.env,
      BASE_PATH: '/solstice',
      SITE_URL: 'https://aminzibayi.github.io',
    },
    url: 'http://127.0.0.1:4321/solstice/',
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
