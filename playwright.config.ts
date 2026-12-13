import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  use: {
    baseURL: 'http://127.0.0.1:4185',
    channel: process.env.PDF_TOOL_BROWSER_CHANNEL,
  },
  webServer: {
    command: 'npm run build && npm run preview -- --host 127.0.0.1 --port 4185 --strictPort',
    url: 'http://127.0.0.1:4185',
  },
});
