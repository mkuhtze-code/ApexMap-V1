import { defineConfig } from '@playwright/test';

const PORT = Number(process.env.VISUAL_PORT ?? 4173);
const BASE_URL = `http://127.0.0.1:${PORT}`;

const PHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1';

export const VISUAL_VIEWPORTS = [
  { name: '360x800', width: 360, height: 800, phone: true },
  { name: '360x640', width: 360, height: 640, phone: true },
  { name: '800x360', width: 800, height: 360, phone: true },
  { name: '640x360', width: 640, height: 360, phone: true },
  { name: '1440x900', width: 1440, height: 900, phone: false }
] as const;

/**
 * Apex visual and control audit.
 *
 * The suite runs against a production build on a fixed local fixture. Screens
 * and control findings are compared with committed baselines. A new overflow,
 * tiny target, missing label or visual change fails CI.
 */
export default defineConfig({
  testDir: './tests/visual',
  testMatch: /surfaces\.spec\.ts/,
  // Keep local runs serial. CI runs two independent files/tests at once so the
  // five-viewport audit stays inside the job execution budget.
  fullyParallel: Boolean(process.env.CI),
  workers: process.env.CI ? 2 : 1,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  timeout: 90_000,
  reporter: [['list']],
  snapshotPathTemplate: '{testDir}/__screenshots__/{arg}-{projectName}{ext}',
  expect: {
    toHaveScreenshot: {
      // Local VM and the Linux CI runner rasterise text with slightly different
      // FreeType builds (observed up to 2.8% of phone pixels, text edges only).
      // Keep this above that noise; the control audit catches layout changes.
      maxDiffPixelRatio: 0.04,
      threshold: 0.2,
      animations: 'disabled',
      caret: 'hide',
      scale: 'css'
    }
  },
  use: {
    baseURL: BASE_URL,
    locale: 'en-NZ',
    timezoneId: 'Pacific/Auckland',
    reducedMotion: 'reduce',
    serviceWorkers: 'block',
    // Keep glyph rasterisation stable between local Linux and the CI runner.
    launchOptions: {
      args: ['--font-render-hinting=none', '--disable-lcd-text', '--disable-font-subpixel-positioning']
    },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure'
  },
  projects: VISUAL_VIEWPORTS.map((viewport) => ({
    name: viewport.name,
    use: {
      channel: 'chromium',
      viewport: { width: viewport.width, height: viewport.height },
      isMobile: viewport.phone,
      hasTouch: viewport.phone,
      deviceScaleFactor: 1,
      userAgent: viewport.phone ? PHONE_UA : undefined
    }
  })),
  webServer: {
    command: `bun run build && bun run preview -- --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: BASE_URL,
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
    stdout: 'pipe',
    stderr: 'pipe'
  }
});
