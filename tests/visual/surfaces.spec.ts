import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { seedLocalFixture, settlePage } from './fixture';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '../..');
const reportDir = path.join(root, 'test-results');
const baselineDir = path.join(here, 'control-baseline');

type RuleCounts = Record<string, number>;
type ScreenCounts = Record<string, RuleCounts>;

type Finding = {
  rule: string;
  count: number;
};

const phoneViewports = new Set(['360x800', '360x640', '800x360', '640x360']);

function isPhone(projectName: string): boolean {
  return phoneViewports.has(projectName);
}

async function clickNav(page: Page, label: string): Promise<void> {
  const mobileNav = page.locator('nav[aria-label="Mobile navigation"]');
  if (await mobileNav.isVisible().catch(() => false)) {
    await mobileNav.getByRole('button', { name: label, exact: true }).click();
  } else {
    await page
      .locator('aside[aria-label="Primary tool rail"]')
      .getByRole('button', { name: label, exact: true })
      .click();
  }
  await settlePage(page);
}

async function openField(page: Page): Promise<void> {
  await page.goto('/');
  await settlePage(page);
  await expect(page.getByRole('heading', { name: 'Field', exact: true })).toBeVisible();
  await expect(page.locator('[aria-label="Next moves"]')).toBeVisible();
}

async function waitForWorkersToSettle(page: Page): Promise<void> {
  const busyPattern = /Building sheet plan|Auditing engine|Saving roof plan|Running takeoff|Building takeoff|Calculating sheet/i;
  // Async layout and audit work can start a moment after navigation. Only
  // proceed after the screen stays quiet for one full second.
  await page.waitForTimeout(500);
  let quietChecks = 0;
  for (let attempt = 0; attempt < 80 && quietChecks < 4; attempt += 1) {
    const busy = await page.evaluate((pattern) => {
      const spinners = document.querySelectorAll('.animate-spin').length;
      return spinners > 0 || new RegExp(pattern, 'i').test(document.body.innerText);
    }, busyPattern.source);
    quietChecks = busy ? 0 : quietChecks + 1;
    await page.waitForTimeout(250);
  }
  await page.waitForTimeout(250);
}

async function capture(page: Page, name: string): Promise<void> {
  await waitForWorkersToSettle(page);
  await expect(page).toHaveScreenshot(`${name}.png`, {
    animations: 'disabled',
    caret: 'hide'
  });
}

async function inspectControls(page: Page, phone: boolean): Promise<Finding[]> {
  return page.evaluate(
    ({ isPhoneViewport }) => {
      const rules: Record<string, number> = {};
      const bump = (rule: string) => {
        rules[rule] = (rules[rule] ?? 0) + 1;
      };

      const isVisible = (el: Element): boolean => {
        const style = window.getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
          return false;
        }
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      };

      const controls = Array.from(
        document.querySelectorAll<HTMLElement>(
          'button, a[href], input, select, textarea, [role="button"], [role="tab"], [role="menuitem"]'
        )
      ).filter((el) => {
        if (!isVisible(el)) return false;
        if ((el as HTMLButtonElement).disabled) return false;
        return !el.hasAttribute('aria-hidden');
      });

      for (const el of controls) {
        const rect = el.getBoundingClientRect();
        const tag = el.tagName.toLowerCase();
        const role = el.getAttribute('role') || '';
        const isTextLink = tag === 'a' && el.closest('p, li, article, main');
        if (isPhoneViewport) {
          if (Math.min(rect.width, rect.height) < 43.5) {
            bump('targetUnder44');
            if (rect.height < 43.5 && rect.width < 43.5) bump('targetUnder44Both');
          }
        } else if (
          (tag === 'button' || role === 'button' || role === 'menuitem') &&
          !isTextLink &&
          Math.min(rect.width, rect.height) < 31.5
        ) {
          bump('desktopTargetUnder32');
        }

        if (tag === 'input' || tag === 'select' || tag === 'textarea') {
          const ariaName =
            el.getAttribute('aria-label') ||
            (el.getAttribute('aria-labelledby') || '')
              .split(/\s+/)
              .filter(Boolean)
              .map((id) => document.getElementById(id)?.textContent || '')
              .join(' ')
              .trim();
          const label = el.getAttribute('title') || ariaName || (el as HTMLInputElement).labels?.[0]?.textContent || '';
          if (!label.trim()) bump('formControlWithoutLabel');
          const style = window.getComputedStyle(el);
          const borderWidth = parseFloat(style.borderTopWidth) || 0;
          if (borderWidth === 0 && el.tagName.toLowerCase() !== 'input') bump('fieldWithoutBorder');
        }
      }

      const pageOverflow = document.documentElement.scrollWidth - window.innerWidth;
      if (pageOverflow > 1) bump('horizontalPageOverflow');

      const visibleDialogs = Array.from(
        document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"]')
      ).filter(isVisible);
      for (const dialog of visibleDialogs) {
        const rect = dialog.getBoundingClientRect();
        if (
          rect.left < -1 ||
          rect.top < -1 ||
          rect.right > window.innerWidth + 1 ||
          rect.bottom > window.innerHeight + 1
        ) {
          bump('dialogOutsideViewport');
        }
        const close = Array.from(dialog.querySelectorAll<HTMLElement>('button, a')).some((el) =>
          /close|dismiss|done|cancel/i.test(
            `${el.getAttribute('aria-label') || ''} ${el.textContent || ''}`
          )
        );
        if (!close) bump('dialogWithoutVisibleClose');
      }

      const tinyText = Array.from(document.querySelectorAll<HTMLElement>('body *')).filter((el) => {
        if (!isVisible(el)) return false;
        if (el.closest('svg')) return false;
        const directText = Array.from(el.childNodes)
          .filter((node) => node.nodeType === Node.TEXT_NODE)
          .map((node) => node.textContent || '')
          .join('')
          .trim();
        if (!directText) return false;
        const size = parseFloat(window.getComputedStyle(el).fontSize) || 0;
        return size > 0 && size < (isPhoneViewport ? 12 : 11);
      }).length;
      if (tinyText > 0) rules.tinyTextElements = tinyText;

      // Large dark surfaces are recorded so a page can never quietly turn dark.
      const viewportArea = window.innerWidth * window.innerHeight;
      const darkLargeSurfaces = Array.from(document.querySelectorAll<HTMLElement>('body *')).filter(
        (el) => {
          if (!isVisible(el)) return false;
          const rect = el.getBoundingClientRect();
          if (rect.width * rect.height < viewportArea * 0.2) return false;
          const style = window.getComputedStyle(el);
          const match = style.backgroundColor.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/);
          if (!match) return false;
          const alpha = match[4] === undefined ? 1 : Number(match[4]);
          if (alpha < 0.5) return false;
          const [r, g, b] = [Number(match[1]), Number(match[2]), Number(match[3])];
          const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
          return luminance < 0.22;
        }
      ).length;
      if (darkLargeSurfaces > 0) rules.darkLargeSurfaces = darkLargeSurfaces;

      return Object.entries(rules).map(([rule, count]) => ({ rule, count }));
    },
    { isPhoneViewport: phone }
  );
}

async function closeOverlay(page: Page): Promise<void> {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  // Old modals such as New Enquiry have no Escape handler or dialog role yet.
  // Use the visible close control directly so the baseline audit can continue.
  await page
    .evaluate(() => {
      const buttons = Array.from(document.querySelectorAll<HTMLElement>('button')).filter(
        (button) =>
          /close|dismiss/i.test(button.getAttribute('aria-label') || '') ||
          /^close$/i.test((button.textContent || '').trim())
      );
      buttons.at(-1)?.click();
    })
    .catch(() => undefined);
  await page.waitForTimeout(200);
}

async function openDialogAndCapture(
  page: Page,
  name: string,
  phone: boolean,
  screen: string,
  record: (
    screen: string,
    findings: Finding[]
  ) => void
): Promise<void> {
  await openField(page);
  const newButton = page
    .getByRole('button', { name: phone ? /^New( job)?$/ : /New job/i })
    .first();
  await newButton.click();
  await settlePage(page);
  await expect(page.getByRole('heading', { name: 'New Enquiry', exact: true })).toBeVisible();
  await capture(page, name);
  record(screen, await inspectControls(page, phone));
  await closeOverlay(page);
  await expect(page.getByRole('heading', { name: 'New Enquiry', exact: true })).toBeHidden();
}

test.describe('Apex surfaces and controls', () => {
  test('capture baseline and compare control findings', async ({ page }, testInfo) => {
    const projectName = testInfo.project.name;
    const phone = isPhone(projectName);
    await seedLocalFixture(page);

    const screenFindings: ScreenCounts = {};
    const record = (screen: string, findings: Finding[]) => {
      const counts: RuleCounts = {};
      for (const finding of findings) counts[finding.rule] = finding.count;
      screenFindings[screen] = counts;
    };
    const audit = async (screen: string) => {
      record(screen, await inspectControls(page, phone));
    };

    // Field
    await openField(page);
    await capture(page, 'field');
    await audit('field');

    // Jobs list
    await clickNav(page, 'Jobs');
    await expect(page.getByText('Follow-up queue', { exact: false }).first()).toBeVisible().catch(() => {});
    await capture(page, 'jobs');
    await audit('jobs');

    // Job home (first job card opens the job shell)
    await openField(page);
    const firstJob = page.locator('article[role="button"]').first();
    await firstJob.click();
    await settlePage(page);
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible();
    await capture(page, 'job');
    await audit('job');

    // Measure inside the job
    await clickNav(page, 'Measure');
    await page.waitForTimeout(900);
    await capture(page, 'measure');
    await audit('measure');

    // Quote inside the job
    await clickNav(page, 'Quote');
    await page.waitForTimeout(900);
    await capture(page, 'quote');
    await audit('quote');

    // Phone More sheet. The desktop rail has no More sheet.
    if (phone) {
      const mobileNav = page.locator('nav[aria-label="Mobile navigation"]');
      await mobileNav.getByRole('button', { name: /^More/ }).click();
      await settlePage(page);
      await expect(page.getByRole('heading', { name: 'Job Brief & Company' })).toBeVisible();
      await capture(page, 'more-sheet');
      await audit('more-sheet');
      await closeOverlay(page);
    }

    // Shared dialog baseline (legendary New Enquiry modal).
    await openDialogAndCapture(page, 'new-enquiry', phone, 'new-enquiry', record);

    // Compare findings with the committed baseline. New rules or higher counts fail.
    const baselinePath = path.join(baselineDir, `${projectName}.json`);
    const updateBaseline = process.env.UPDATE_VISUAL_BASELINE === '1';
    mkdirSync(reportDir, { recursive: true });
    writeFileSync(
      path.join(reportDir, `control-${projectName}.json`),
      `${JSON.stringify(screenFindings, null, 2)}\n`
    );

    if (updateBaseline) {
      mkdirSync(baselineDir, { recursive: true });
      writeFileSync(baselinePath, `${JSON.stringify(screenFindings, null, 2)}\n`);
    } else {
      expect(existsSync(baselinePath), `Missing control baseline ${baselinePath}`).toBe(true);
      const baseline = JSON.parse(readFileSync(baselinePath, 'utf8')) as ScreenCounts;
      for (const [screen, rules] of Object.entries(screenFindings)) {
        for (const [rule, count] of Object.entries(rules)) {
          const allowed = baseline[screen]?.[rule] ?? 0;
          expect(
            count,
            `${projectName}/${screen}/${rule}: found ${count}, baseline allows ${allowed}`
          ).toBeLessThanOrEqual(allowed);
        }
      }
    }
  });
});
