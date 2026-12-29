import { defineConfig, devices } from '@playwright/test';

const page = 'http://localhost:23545';

const drawing = [
  '--use-gl=angle',
  '--use-angle=swiftshader',
  '--enable-unsafe-swiftshader',
  '--disable-accelerated-2d-canvas',
  '--disable-gpu-rasterization',
];

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.e2e.ts',
  fullyParallel: false,
  workers: 1,
  forbidOnly: !!process.env['CI'],
  reporter: 'list',
  timeout: 60_000,

  use: {
    ...devices['Desktop Chrome'],
    baseURL: `${page}/rereaggie/`,
    // The tests read the texts as written, whatever language this computer's browser asks for.
    locale: 'en-US',
    launchOptions: { args: drawing },
    // Filming a page for its trace makes it wait for the drawing process.
    trace: { mode: 'retain-on-failure', screenshots: false },
    screenshot: 'only-on-failure',
  },

  webServer: {
    command: `node scripts/start.ts --server ${process.env['REAGGIE_LOCAL'] || 'http://localhost:8080'}`,
    url: `${page}/rereaggie/`,
    reuseExistingServer: false,
    timeout: 300_000,
    stdout: 'ignore',
    stderr: 'pipe',
  },
});
