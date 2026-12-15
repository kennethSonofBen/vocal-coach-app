import { defineConfig, devices } from '@playwright/test';

// Only Node global used here; declared locally so the project needs no @types/node.
declare const process: { env: Record<string, string | undefined> };

const PORT = 5199;

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`,
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        // A synthetic microphone (no sound card needed) that is granted without a prompt;
        // headless Chromium rejects getUserMedia with NotSupportedError without the second flag.
        launchOptions: {
          args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
        },
      },
    },
  ],
  webServer: {
    command: `npm run dev -- --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: !process.env.CI,
    // Scanning is enabled against a host that never resolves; e2e/scan.spec.ts answers its
    // requests with page.route, so no network is used.
    env: { VITE_OMR_URL: 'http://omr.invalid' },
  },
});
