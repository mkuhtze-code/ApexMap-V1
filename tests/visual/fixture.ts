import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';

const here = path.dirname(fileURLToPath(import.meta.url));
const fixturePath = path.join(here, 'fixtures/local-workspace.json');

type Fixture = {
  description: string;
  storage: Record<string, string>;
};

export function loadLocalFixture(): Fixture {
  return JSON.parse(readFileSync(fixturePath, 'utf8')) as Fixture;
}

/**
 * Seed the fixed local fixture before any app script runs. This keeps every
 * audit run on the same demo job, quote, lead and team data with no server.
 */
export async function seedLocalFixture(page: Page): Promise<void> {
  const fixture = loadLocalFixture();
  await page.addInitScript((storage: Record<string, string>) => {
    if (window.location.protocol !== 'http:' && window.location.protocol !== 'https:') return;
    try {
      for (const [key, value] of Object.entries(storage)) {
        window.localStorage.setItem(key, value);
      }
    } catch {
      // Storage can be blocked in a private context. The app then shows its
      // built-in fallback, and the audit still runs.
    }
  }, fixture.storage);
}

export async function settlePage(page: Page): Promise<void> {
  await page.waitForLoadState('domcontentloaded');
  await page.evaluate(async () => {
    if (document.fonts?.ready) {
      await Promise.race([
        document.fonts.ready,
        new Promise<void>((resolve) => window.setTimeout(resolve, 4_000))
      ]);
    }
  });
  await page.waitForTimeout(350);
}
