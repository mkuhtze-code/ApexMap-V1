import { expect, test, type Locator, type Page } from '@playwright/test';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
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

/** Select a job stage from the job shell's permanent stage row. */
async function selectJobTool(page: Page, label: string): Promise<void> {
  const stageLabel = label === 'Job Brief' ? 'Brief' : label;
  const stageBar = page.locator('nav[aria-label="Job stages"]');
  if ((await stageBar.count()) > 0 && (await stageBar.first().isVisible().catch(() => false))) {
    await stageBar.getByRole('button', { name: stageLabel, exact: true }).click();
    await settlePage(page);
    return;
  }
  // Phase 12: in flashing designer focus, stages live in the one-tap Stages sheet.
  await page.locator('[data-testid="flashing-designer-bar"]').getByRole('button', { name: 'Stages', exact: true }).click();
  const sheet = page.locator('[role="dialog"][aria-label="Job stages and actions"]');
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: stageLabel, exact: true }).click();
  await settlePage(page);
}

/** Open Measure -> Trace roof from plan and load fixture R01. */
async function openTraceFromPlan(page: Page): Promise<void> {
  await selectJobTool(page, 'Measure');
  await page.waitForTimeout(900);
  const triggers = page.getByRole('button', { name: /^(Trace roof|Plan Triage)$/ });
  const count = await triggers.count();
  let clicked = false;
  for (let i = 0; i < count; i += 1) {
    const trigger = triggers.nth(i);
    if (await trigger.isVisible().catch(() => false)) {
      try {
        await trigger.click({ timeout: 4000 });
      } catch {
        await trigger.evaluate((el) => (el as HTMLButtonElement).click());
      }
      clicked = true;
      break;
    }
  }
  expect(clicked, 'Measure must offer Trace roof / Plan Triage').toBe(true);
  await expect(page.getByRole('heading', { name: 'Trace roof from plan', exact: true })).toBeVisible();
  await page.getByLabel('Load fixture').selectOption('R01');
  const readout = page.locator('[data-testid="plan-scale-readout"]');
  await expect(readout).toBeVisible();
  await expect(readout).toContainText(/Sheet scale/);
  await expect(readout).toContainText(/1:\d+/);
  await expect.poll(async () => (await readout.innerText()).includes(' on screen')).toBe(true);
  await page.waitForTimeout(700);
}


async function selectFlashingMode(page: Page, mode: 'Assign' | 'Workshop'): Promise<void> {
  const direct = page.getByRole('button', { name: mode, exact: true }).filter({ visible: true }).first();
  if ((await direct.count()) > 0) {
    await direct.click();
    await settlePage(page);
    return;
  }
  await page.getByRole('button', { name: 'Stages', exact: true }).first().click();
  const sheet = page.locator('[role="dialog"][aria-label="Job stages and actions"]');
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', { name: mode, exact: true }).click();
  await settlePage(page);
}

async function openRichJob(page: Page): Promise<void> {
  await openField(page);
  await page
    .locator('article[role="button"]')
    .filter({ hasText: '88 Matakana Valley Road' })
    .first()
    .click();
  await settlePage(page);
  await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible();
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

type ShellMetrics = {
  topbarVisible: boolean;
  topbarBottom: number;
  topbarHeight: number;
  railVisible: boolean;
  railRight: number;
  railWidth: number;
  dockVisible: boolean;
  dockTop: number;
  dockBottom: number;
  dockLeft: number;
  dockRight: number;
  dockHeight: number;
  workspaceTop: number;
  workspaceContentBottom: number;
  workspacePaddingBottom: number;
  mainTop: number | null;
  mainBottom: number | null;
  mainLeft: number | null;
  dialogBottom: number | null;
  viewportWidth: number;
  viewportHeight: number;
  dockButtons: { label: string; width: number; height: number }[];
};

/**
 * One shell contract for every screen: one top bar, one desktop rail or one
 * phone dock, and content that stops above the dock and below the top bar.
 */
async function assertShellChrome(
  page: Page,
  phone: boolean,
  screen: string,
  allowFlashingDesignerFocus = false
): Promise<void> {
  const metrics = await page.evaluate<ShellMetrics>(() => {
    const isVisible = (el: Element | null): boolean => {
      if (!el) return false;
      const style = window.getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) {
        return false;
      }
      const rect = el.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    };
    const topbar = document.querySelector<HTMLElement>('header[data-testid="app-topbar"]');
    const rail = document.querySelector<HTMLElement>('aside[aria-label="Primary tool rail"]');
    const dock = document.querySelector<HTMLElement>('nav[aria-label="Mobile navigation"]');
    const workspace = document.querySelector<HTMLElement>('[data-testid="app-workspace"]');
    const main = document.querySelector<HTMLElement>('main.app-main');
    const topbarRect = topbar?.getBoundingClientRect();
    const railRect = rail?.getBoundingClientRect();
    const dockRect = dock?.getBoundingClientRect();
    const workspaceRect = workspace?.getBoundingClientRect();
    const mainRect = main?.getBoundingClientRect();
    const workspacePaddingBottom = workspace
      ? parseFloat(window.getComputedStyle(workspace).paddingBottom) || 0
      : 0;
    const dialogs = Array.from(
      document.querySelectorAll<HTMLElement>('[role="dialog"], [aria-modal="true"]')
    ).filter(isVisible);
    const dialogBottom = dialogs.length
      ? Math.max(...dialogs.map((dialog) => dialog.getBoundingClientRect().bottom))
      : null;
    return {
      topbarVisible: isVisible(topbar),
      topbarBottom: topbarRect?.bottom ?? 0,
      topbarHeight: topbarRect?.height ?? 0,
      railVisible: isVisible(rail),
      railRight: railRect?.right ?? 0,
      railWidth: railRect?.width ?? 0,
      dockVisible: isVisible(dock),
      dockTop: dockRect?.top ?? 0,
      dockBottom: dockRect?.bottom ?? 0,
      dockLeft: dockRect?.left ?? 0,
      dockRight: dockRect?.right ?? 0,
      dockHeight: dockRect?.height ?? 0,
      workspaceTop: workspaceRect?.top ?? 0,
      workspaceContentBottom: workspaceRect
        ? workspaceRect.bottom - workspacePaddingBottom
        : 0,
      workspacePaddingBottom,
      mainTop: mainRect?.top ?? null,
      mainBottom: mainRect?.bottom ?? null,
      mainLeft: mainRect?.left ?? null,
      dialogBottom,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      dockButtons: dock
        ? Array.from(dock.querySelectorAll<HTMLElement>('button')).map((button) => {
            const rect = button.getBoundingClientRect();
            return {
              label: (
                button.getAttribute('aria-label') ||
                button.textContent ||
                ''
              )
                .split(',')[0]
                .trim(),
              width: rect.width,
              height: rect.height
            };
          })
        : []
    };
  });

  const label = `[${screen}]`;
  if (allowFlashingDesignerFocus) {
    // Phase 12: the designer focus replaces the global top bar with one compact job/tool bar.
    expect(metrics.topbarVisible, `${label} AppTopBar must be hidden in flashing designer focus`).toBe(false);
    await expect(page.locator('[data-testid="flashing-designer-bar"]')).toBeVisible();
  } else {
    expect(metrics.topbarVisible, `${label} AppTopBar must be visible`).toBe(true);
    expect(metrics.topbarHeight, `${label} AppTopBar must keep a 44px+ touch row`).toBeGreaterThanOrEqual(44);
    expect(metrics.workspaceTop, `${label} content starts under the top bar`).toBeGreaterThanOrEqual(
      metrics.topbarBottom - 1
    );
  }

  if (phone) {
    expect(metrics.railVisible, `${label} phone must not show the desktop rail`).toBe(false);
    if (allowFlashingDesignerFocus) {
      expect(metrics.dockVisible, `${label} phone flashing designer focus must hide the bottom dock`).toBe(false);
      expect(
        metrics.workspacePaddingBottom,
        `${label} flashing designer focus must remove dock clearance`
      ).toBeLessThanOrEqual(1);
      expect(metrics.workspaceContentBottom, `${label} focus workspace must use the full height`).toBeGreaterThanOrEqual(
        metrics.viewportHeight - 1
      );
      return;
    }
    expect(metrics.dockVisible, `${label} phone must show the fixed bottom dock`).toBe(true);
    expect(metrics.dockHeight, `${label} dock must be at least 76px tall`).toBeGreaterThanOrEqual(75.5);
    expect(metrics.dockLeft, `${label} dock must span the left edge`).toBeLessThanOrEqual(1);
    expect(metrics.dockRight, `${label} dock must span the right edge`).toBeGreaterThanOrEqual(
      metrics.viewportWidth - 1
    );
    expect(metrics.dockBottom, `${label} dock must sit on the bottom edge`).toBeGreaterThanOrEqual(
      metrics.viewportHeight - 1
    );
    expect(
      metrics.workspacePaddingBottom,
      `${label} workspace must reserve the dock height plus safe area`
    ).toBeGreaterThanOrEqual(75.5);
    expect(
      metrics.workspaceContentBottom,
      `${label} workspace content must stop above the dock`
    ).toBeLessThanOrEqual(metrics.dockTop + 1);
    if (metrics.mainTop !== null && metrics.mainBottom !== null) {
      expect(metrics.mainTop, `${label} main must start under the top bar`).toBeGreaterThanOrEqual(
        metrics.topbarBottom - 1
      );
      expect(metrics.mainBottom, `${label} main must stop above the dock`).toBeLessThanOrEqual(
        metrics.dockTop + 1
      );
    }
    if (metrics.dialogBottom !== null) {
      expect(metrics.dialogBottom, `${label} sheet must stop above the dock`).toBeLessThanOrEqual(
        metrics.dockTop + 1
      );
    }
    const labels = metrics.dockButtons.map((button) => button.label);
    for (const expected of ['Jobs', 'Field', 'Measure', 'Quote', 'More', 'Settings']) {
      expect(labels, `${label} dock must keep the ${expected} entry point`).toContain(expected);
    }
    for (const button of metrics.dockButtons) {
      expect(button.width, `${label} ${button.label} target width`).toBeGreaterThanOrEqual(43.5);
      expect(button.height, `${label} ${button.label} target height`).toBeGreaterThanOrEqual(43.5);
    }
  } else {
    expect(metrics.dockVisible, `${label} desktop must not show the phone dock`).toBe(false);
    expect(metrics.railVisible, `${label} desktop must show the tool rail`).toBe(true);
    expect(
      [248, 68],
      `${label} desktop rail width must be 248px or 68px collapsed`
    ).toContain(Math.round(metrics.railWidth));
    if (metrics.mainTop !== null && metrics.mainBottom !== null) {
      expect(metrics.mainTop, `${label} main must start under the top bar`).toBeGreaterThanOrEqual(
        metrics.topbarBottom - 1
      );
      expect(metrics.mainLeft, `${label} main must start beside the rail`).toBeGreaterThanOrEqual(
        metrics.railRight - 1
      );
      expect(metrics.mainBottom, `${label} main must stay inside the viewport`).toBeLessThanOrEqual(
        metrics.viewportHeight + 1
      );
    }
    if (metrics.dialogBottom !== null) {
      expect(metrics.dialogBottom, `${label} sheet must stay inside the viewport`).toBeLessThanOrEqual(
        metrics.viewportHeight + 1
      );
    }
  }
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
  await assertShellChrome(page, phone, screen);
  await capture(page, name);
  record(screen, await inspectControls(page, phone));
  await closeOverlay(page);
  await expect(page.getByRole('heading', { name: 'New Enquiry', exact: true })).toBeHidden();
}

test.describe('Apex surfaces and controls', () => {
  test('capture baseline and compare control findings', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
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
      await assertShellChrome(page, phone, screen, phone && screen === 'job-rich-flashings');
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

    // Leads, Schedule and Site visits (day-to-day staff screens)
    await page.goto('/?tab=leads');
    await settlePage(page);
    await capture(page, 'leads');
    await audit('leads');

    await page.goto('/?tab=schedule');
    await settlePage(page);
    await capture(page, 'schedule');
    await audit('schedule');

    await page.goto('/?tab=site_visit');
    await settlePage(page);
    await capture(page, 'site-visits');
    await audit('site-visits');

    // Jobs board view
    await clickNav(page, 'Jobs');
    await page.getByRole('button', { name: 'Board', exact: true }).click();
    await settlePage(page);
    await capture(page, 'jobs-board');
    await audit('jobs-board');

    // Sparse / empty-data job (first job card: 1Demo Way) opens the job shell.
    await openField(page);
    const firstJob = page.locator('article[role="button"]').first();
    await firstJob.click();
    await settlePage(page);
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible();
    await capture(page, 'job');
    await audit('job');

    // Measure inside the empty-data job
    await selectJobTool(page, 'Measure');
    await page.waitForTimeout(900);
    await capture(page, 'measure');
    await audit('measure');

    // Quote inside the empty-data job
    await selectJobTool(page, 'Quote');
    await page.waitForTimeout(900);
    await capture(page, 'quote');
    await audit('quote');

    // Job with real data (88 Matakana Valley Road): every stage and the JobBar.
    await openRichJob(page);
    for (const [tool, name] of [
      ['Job Brief', 'job-brief'],
      ['Measure', 'job-rich-measure'],
      ['Flashings', 'job-rich-flashings'],
      ['Order', 'job-rich-order'],
      ['Quote', 'job-rich-quote'],
      ['Site', 'job-rich-site']
    ] as const) {
      await selectJobTool(page, tool);
      await page.waitForTimeout(700);
      await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible();
      await capture(page, name);
      await audit(name);
    }

    // Phone More sheet. The desktop rail has no More sheet.
    if (phone) {
      const mobileNav = page.locator('nav[aria-label="Mobile navigation"]');
      await mobileNav.getByRole('button', { name: /^More/ }).click();
      await settlePage(page);
      await expect(page.getByRole('heading', { name: 'More', exact: true })).toBeVisible();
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

  test('daily screens show empty states and clearable shared search', async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const phone = isPhone(testInfo.project.name);
    await seedLocalFixture(page);

    const searchAndClear = async (
      url: string,
      searchLabel: string,
      emptyText: string
    ) => {
      await page.goto(url);
      await settlePage(page);
      const search = page.getByRole('searchbox', { name: searchLabel });
      await search.fill('zzzz-no-match');
      await settlePage(page);
      await expect(page.getByText(emptyText).first()).toBeVisible();
      const clear = page.getByRole('button', { name: 'Clear search', exact: true }).first();
      await expect(clear).toBeVisible();
      await clear.click();
      await settlePage(page);
      await expect(search).toHaveValue('');
      await expect(page.getByText(emptyText).first()).toBeHidden();
    };

    await searchAndClear('/', 'Search jobs by address, job number or client', 'No jobs match');

    // Field filter sheet uses the shared chips at phone tap size.
    const filtersButton = page.getByRole('button', { name: /^Filters/ }).first();
    await filtersButton.click();
    await settlePage(page);
    const dialog = page.locator('[role="dialog"]').last();
    await expect(dialog).toBeVisible();
    if (phone && (page.viewportSize()?.width ?? 0) < 768) {
      const tooSmall = await dialog.evaluate((root) =>
        Array.from(root.querySelectorAll<HTMLElement>('button')).filter((button) => {
          if ((button as HTMLButtonElement).disabled) return false;
          const rect = button.getBoundingClientRect();
          return rect.width > 0 && rect.height > 0 && Math.min(rect.width, rect.height) < 43.5;
        }).length
      );
      expect(tooSmall, 'Field filter sheet has a tap target under 44px').toBe(0);
    }
    await closeOverlay(page);

    await searchAndClear('/?tab=status_board', 'Filter jobs', 'No jobs match');
    await searchAndClear('/?tab=leads', 'Filter leads', 'No enquiries match');
    await searchAndClear('/?tab=schedule', 'Search scheduled events', 'No site visits match');
  });

  test('flat route tree: dock depth, one place per thing and flat job stages', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const projectName = testInfo.project.name;
    await seedLocalFixture(page);
    await openField(page);

    const mobileNav = page.locator('nav[aria-label="Mobile navigation"]');
    const rail = page.locator('aside[aria-label="Primary tool rail"]');
    const phone = isPhone(projectName);

    if (phone) {
      // Every More destination is one tap to open More + one tap to the screen.
      await mobileNav.getByRole('button', { name: /^More/ }).click();
      await settlePage(page);
      await expect(page.getByRole('heading', { name: 'More', exact: true })).toBeVisible();
      await expect(page.getByRole('heading', { name: 'Job Brief & Company' })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Job tools' })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Quick actions' })).toHaveCount(0);
      await expect(page.getByRole('heading', { name: 'Start a measure' })).toHaveCount(0);
      const moreSheet = page.locator('[role="dialog"]').last();
      for (const duplicate of ['Settings', 'Jobs', 'Field', 'Account & Role']) {
        expect(await moreSheet.getByRole('button', { name: duplicate, exact: true }).count()).toBe(0);
      }
      for (const destination of ['Business', 'Leads', 'Schedule', 'Site approvals', 'Price Book']) {
        await expect(moreSheet.getByRole('button', { name: new RegExp(`^${destination}`) }).first()).toBeVisible();
      }
      await page.keyboard.press('Escape');
      await settlePage(page);

      for (const destination of ['Business', 'Leads', 'Schedule']) {
        await mobileNav.getByRole('button', { name: /^More/ }).click();
        await settlePage(page);
        await page
          .locator('[role="dialog"]')
          .last()
          .getByRole('button', { name: new RegExp(`^${destination}`) })
          .first()
          .click();
        await settlePage(page);
        await expect(page.locator('header[data-testid="app-topbar"]')).toContainText(destination);
        await expect(mobileNav).toBeVisible();
      }

      // Settings is one fixed tap from the dock.
      await mobileNav.getByRole('button', { name: 'Settings', exact: true }).click();
      await settlePage(page);
      await expect(page.locator('header[data-testid="app-topbar"]')).toContainText('Settings');
    } else {
      await expect(rail).toBeVisible();
    }

    // The job shell owns one flat, permanent row of all six stages.
    await openField(page);
    await page
      .locator('article[role="button"]')
      .filter({ hasText: '88 Matakana Valley Road' })
      .first()
      .click();
    await settlePage(page);
    const stageBar = page.locator('nav[aria-label="Job stages"]');
    await expect(stageBar).toBeVisible();
    for (const stage of ['Brief', 'Measure', 'Flashings', 'Order', 'Quote', 'Site']) {
      await expect(stageBar.getByRole('button', { name: stage, exact: true })).toBeVisible();
    }
    expect(await stageBar.locator('button[aria-current="step"]').count()).toBe(1);

    // Stage switching is flat: one marked stage, no new history entry.
    const beforeHistory = await page.evaluate(() => window.history.length);
    const currentStage = await stageBar.locator('button[aria-current="step"]').innerText();
    const targetStage = currentStage.trim() === 'Order' ? 'Site' : 'Order';
    await stageBar.getByRole('button', { name: targetStage, exact: true }).click();
    await settlePage(page);
    await expect(stageBar.locator('button[aria-current="step"]')).toHaveText(targetStage);
    expect(await page.evaluate(() => window.history.length)).toBe(beforeHistory);

    if (!phone) {
      // Desktop rail does not repeat job stages; the stage row is the single place.
      for (const stage of ['Flashings', 'Order', 'Site']) {
        await expect(rail.getByRole('button', { name: stage, exact: true })).toHaveCount(0);
      }
    }

    // No stage-local settings gears; settings lives in one shell entry point.
    await stageBar.getByRole('button', { name: 'Order', exact: true }).click();
    await settlePage(page);
    await expect(page.getByRole('button', { name: 'Order settings', exact: true })).toHaveCount(0);
    await stageBar.getByRole('button', { name: 'Quote', exact: true }).click();
    await settlePage(page);
    await expect(page.getByRole('button', { name: 'Open quote settings', exact: true })).toHaveCount(0);

    // JobBar menu does not repeat Settings or the jobs list.
    await page.getByRole('button', { name: 'Job actions', exact: true }).click();
    await settlePage(page);
    await expect(page.getByRole('menuitem', { name: /Client portal/ })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /^Settings$/ })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: /Jobs list/ })).toHaveCount(0);
    await page.keyboard.press('Escape');
    await settlePage(page);

    // Back from a stage opened directly returns to the job; back again returns to its origin.
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await settlePage(page);
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible();
    await expect(stageBar).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await settlePage(page);
    await expect(page.getByRole('heading', { name: 'Field', exact: true })).toBeVisible();

    // Jobs list has one view per thing: Leads lives only on its own screen.
    await clickNav(page, 'Jobs');
    await expect(page.getByRole('button', { name: /^Leads/ })).toHaveCount(0);
  });

  test('trace roof plan viewer fits the screen, shows trusted scale and clear actions', async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const projectName = testInfo.project.name;
    const viewport = page.viewportSize()!;
    await seedLocalFixture(page);
    await openRichJob(page);
    await openTraceFromPlan(page);

    // Light viewer that uses the full usable width.
    const viewportBox = await page.locator('[data-testid="plan-triage-viewport"]').boundingBox();
    expect(viewportBox).not.toBeNull();
    expect(viewportBox!.width / viewport.width).toBeGreaterThan(0.88);
    const viewportBg = await page
      .locator('[data-testid="plan-triage-viewport"]')
      .evaluate((el) => getComputedStyle(el).backgroundColor);
    const rgb = viewportBg.match(/\d+/g)?.map(Number) ?? [0, 0, 0];
    expect(Math.min(rgb[0], rgb[1], rgb[2])).toBeGreaterThan(230);

    const readout = page.locator('[data-testid="plan-scale-readout"]');
    const readoutText = await readout.innerText();
    expect(readoutText).toMatch(/Sheet scale[\s\S]*1:\d+/);
    expect(readoutText).toMatch(/Fit on screen[\s\S]*1:\d+/);
    expect(readoutText).toMatch(/Visible width[\s\S]*\d+(\.\d+)? m/);
    expect(readoutText).toMatch(/Scale check/);
    expect(readoutText).toMatch(/on screen/);
    await expect(readout.getByLabel('Known dimension to check')).toBeVisible();

    // Labels are readable, light and do not overlap at phone size.
    const labelReport = await page.evaluate(() => {
      const svg = document.querySelector('[data-testid="plan-triage-viewport"] svg');
      if (!svg) return { labels: [], overlaps: 0 };
      const labels = Array.from(svg.querySelectorAll('text'))
        .map((node) => {
          const text = (node.textContent || '').trim();
          const rect = node.getBoundingClientRect();
          return { text, x: rect.x, y: rect.y, w: rect.width, h: rect.height };
        })
        .filter((item) => /^(EAVE|GABLE|WALL|APRON|UNCLASSIFIED|RIDGE|HIP|VALLEY)\b/i.test(item.text) && item.w > 0);
      let overlaps = 0;
      for (let i = 0; i < labels.length; i += 1) {
        for (let j = i + 1; j < labels.length; j += 1) {
          const a = labels[i];
          const b = labels[j];
          const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
          const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
          if (ix * iy > 12) overlaps += 1;
        }
      }
      return { labels, overlaps };
    });
    expect(labelReport.labels.length).toBeGreaterThanOrEqual(3);
    for (const label of labelReport.labels) {
      expect(label.h, `label ${label.text} must be readable`).toBeGreaterThanOrEqual(9);
    }
    expect(labelReport.overlaps, 'eave/ridge/hip/valley labels must not overlap').toBe(0);

    // One primary, one secondary; print and cancel sit in the action menu.
    const primary = page.getByRole('button', { name: 'Create model & run takeoff', exact: true });
    const secondary = page.getByRole('button', { name: 'Create roof model', exact: true });
    await expect(primary).toBeVisible();
    await expect(secondary).toBeVisible();
    await expect(page.getByRole('button', { name: 'Print check sheet', exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Cancel', exact: true })).toHaveCount(0);
    if (viewport.width < 640) {
      const primaryBox = await primary.boundingBox();
      const secondaryBox = await secondary.boundingBox();
      expect(primaryBox!.width).toBeGreaterThan(viewport.width * 0.75);
      expect(Math.abs(primaryBox!.width - secondaryBox!.width)).toBeLessThan(4);
      expect(secondaryBox!.y).toBeLessThan(primaryBox!.y);
    }
    await page.getByRole('button', { name: 'More plan actions', exact: true }).click();
    await settlePage(page);
    await expect(page.getByRole('menuitem', { name: /Print check sheet/ })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: /^Cancel$/ })).toBeVisible();
    await page.keyboard.press('Escape');
    await settlePage(page);

    await expect(page).toHaveScreenshot('plan-trace.png', { animations: 'disabled', caret: 'hide' });
  });

  test('shell and nav on every top-level screen', async ({ page }, testInfo) => {
    test.setTimeout(240_000);
    const projectName = testInfo.project.name;
    const phone = isPhone(projectName);
    await seedLocalFixture(page);

    const topLevelTabs = [
      'operation',
      'status_board',
      'business',
      'leads',
      'schedule',
      'site_visit',
      'approvals',
      'catalogue',
      'inventory',
      'flashing_library',
      'flashing_orders',
      'automations',
      'admin',
      'admin_learning',
      'admin_mcp_keys',
      'settings',
      'account'
    ];

    for (const tab of topLevelTabs) {
      await page.goto(`/?tab=${tab}`);
      await settlePage(page);
      await page.locator('header[data-testid="app-topbar"]').waitFor({ state: 'visible' });
      await page.waitForTimeout(250);
      await assertShellChrome(page, phone, tab);
    }
  });
});


/** Click a visible Measure view tab by accessible name. */
async function clickMeasureTab(page: Page, pattern: RegExp): Promise<void> {
  const mobileNav = page.locator('nav[aria-label="Measure views"]');
  if (await mobileNav.isVisible().catch(() => false)) {
    await mobileNav.getByRole('button', { name: pattern }).first().click();
  } else {
    await page.locator('header').getByRole('button', { name: pattern }).first().click();
  }
  await settlePage(page);
}

/** Open the rich job's Measure screen. */
async function openMeasure(page: Page): Promise<void> {
  await openRichJob(page);
  await selectJobTool(page, 'Measure');
  await page.waitForTimeout(1400);
}

test('Measure surfaces: light chrome, plain guidance, wall list and 3D at every size', async ({ page }) => {
  test.setTimeout(300_000);
  await seedLocalFixture(page);
  await openMeasure(page);

  const purpose = page.locator('[data-testid="measure-purpose"]');
  await expect(purpose).toBeVisible();

  // Plan: purpose line, next step, drawing and light chrome.
  await clickMeasureTab(page, /^Plan$/);
  await page.waitForTimeout(900);
  await expect(purpose).toContainText(/Roof plan/);
  await expect(page.locator('[data-testid="measure-next-step"]')).toBeVisible();
  await expect(page).toHaveScreenshot('measure-plan.png');

  // Check: purpose line and light chrome.
  await clickMeasureTab(page, /^Check/);
  await page.waitForTimeout(700);
  await expect(purpose).toContainText(/Measure check/);
  const closeInspector = page.getByRole('button', { name: 'Close Inspector' }).first();
  if (await closeInspector.isVisible().catch(() => false)) {
    await closeInspector.click();
    await settlePage(page);
  }
  await expect(purpose).toContainText(/Measure check/);
  // Hide transient audit badges so the screenshot is the same on slow and fast machines.
  await page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const hits: Node[] = [];
    while (walker.nextNode()) {
      if (/auditing engine/i.test(walker.currentNode.textContent || '')) hits.push(walker.currentNode);
    }
    for (const node of hits) {
      const badge = node.parentElement?.closest('[class*="rounded-full"], [class*="rounded-md"]') as HTMLElement | null;
      if (badge) badge.style.visibility = 'hidden';
    }
  });
  await page.waitForTimeout(400);
  await expect(page).toHaveScreenshot('measure-check.png');

  // 3D: viewport may be dark, chrome is light, purpose and clear next step are shown.
  await clickMeasureTab(page, /^3D$/);
  await expect(page.getByText('3D roof view.', { exact: false }).first()).toBeVisible({ timeout: 75_000 });
  await expect(page.getByRole('button', { name: /^Open Plan$/ }).first()).toBeVisible();
  await page.waitForTimeout(900);
  await expect(page).toHaveScreenshot('measure-3d.png');

  // Return to Plan, then open walls from Tools.
  await clickMeasureTab(page, /^Plan$/);
  await page.waitForTimeout(700);
  if (await page.locator('nav[aria-label="Measure views"]').isVisible().catch(() => false)) {
    await page.locator('nav[aria-label="Measure views"]').getByRole('button', { name: /^Tools$/ }).click();
    await settlePage(page);
    await page.getByRole('button', { name: /^Wall Elevation$/ }).first().click();
  } else {
    await page.locator('header').getByRole('button', { name: /^Tools/ }).first().click();
    await settlePage(page);
    await page.getByRole('button', { name: /^Wall openings$/ }).first().click();
  }
  await expect(page.locator('[data-testid="wall-purpose"]').first()).toBeVisible({ timeout: 25_000 });
  await page.waitForTimeout(1000);
  await expect(page.locator('[aria-label="Walls"]').first()).toBeVisible();
  await expect(page).toHaveScreenshot('measure-wall-elevation.png');

  // Floor Plan in the same wall workspace keeps the same wall list and active mark.
  const floorPlan = page.getByRole('button', { name: /^Floor Plan$/ }).first();
  if (await floorPlan.isVisible().catch(() => false)) {
    await floorPlan.evaluate((el) => (el as HTMLButtonElement).click());
    await settlePage(page);
    await page.waitForTimeout(900);
    await expect(page.locator('[data-testid="wall-purpose"]').first()).toBeVisible();
    await expect(page.locator('[aria-label="Walls"]').first()).toBeVisible();
    await expect(page).toHaveScreenshot('measure-wall-plan.png');
  }

  // Aerial: light chrome around imagery, plain guidance, close control.
  const measureNav = page.locator('nav[aria-label="Measure views"]');
  if (await measureNav.isVisible().catch(() => false)) {
    await measureNav.getByRole('button', { name: /^Aerial$/ }).click();
  } else {
    await page.locator('header').getByRole('button', { name: /^Tools/ }).first().click();
    await settlePage(page);
    await page.getByRole('button', { name: /^Aerial measure$/ }).first().click();
  }
  const aerialClose = page.getByRole('button', { name: 'Close Aerial Roof Intake' }).first();
  await expect(aerialClose).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(1500);
  await aerialClose.click();
  await settlePage(page);
});

/** Hide transient audit badges so screenshots are the same on slow and fast machines. */
async function hideTransientBadges(page: Page): Promise<void> {
  await page.evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const hits: Node[] = [];
    while (walker.nextNode()) {
      if (/auditing engine/i.test(walker.currentNode.textContent || '')) hits.push(walker.currentNode);
    }
    for (const node of hits) {
      const badge = node.parentElement?.closest('[class*="rounded-full"], [class*="rounded-md"]') as HTMLElement | null;
      if (badge) badge.style.visibility = 'hidden';
    }
  });
}

/** Assert every visible phone control in the current surface is at least 44px on both axes. */
async function expectPhoneTargets(page: Page, label: string, rootSelector?: string): Promise<void> {
  const small = await page.evaluate((selector) => {
    const root = selector ? document.querySelector(selector) : document.body;
    if (!root) return [{ text: `Missing root ${selector}`, w: 0, h: 0 }];
    const els = Array.from(
      root.querySelectorAll('button, a[href], input, select, textarea, [role="button"], [role="tab"], [role="menuitem"]')
    ) as HTMLElement[];
    const out: { tag: string; text: string; w: number; h: number }[] = [];
    for (const el of els) {
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
      if (r.width === 0 || r.height === 0) continue;
      if (el.closest('[aria-hidden="true"]') || (el as HTMLButtonElement).disabled) continue;
      if (el.getAttribute('type') === 'hidden') continue;
      if (Math.min(r.width, r.height) < 43.5) {
        out.push({
          tag: el.tagName.toLowerCase(),
          text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 40),
          w: Math.round(r.width),
          h: Math.round(r.height)
        });
      }
    }
    return out;
  }, rootSelector ?? null);
  expect(small, `${label}: phone controls under 44px: ${JSON.stringify(small)}`).toEqual([]);
}

test('Flashing surfaces: light chrome, plain rules, AI modal and phone tap targets', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  const phone = isPhone(testInfo.project.name);
  await seedLocalFixture(page);
  await openRichJob(page);
  await selectJobTool(page, 'Flashings');
  await page.waitForTimeout(1400);

  // Flashing designer. The hint lives behind the ? help button on compact phone layouts.
  if (phone) {
    await page.locator('[data-testid="flashing-help-button"]').first().click();
    await expect(page.locator('[data-testid="flashing-designer-purpose"]').first()).toContainText(/Flashing designer/i);
    await page.getByRole('button', { name: 'Close help', exact: true }).click();
  } else {
    await expect(page.locator('[data-testid="flashing-designer-purpose"]').first()).toContainText(/Flashing designer/i);
  }
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('flash-designer.png');
  if (phone) await expectPhoneTargets(page, 'flashing designer', '[data-testid="flashing-surface"]');

  // Advanced draw mode stays light around the canvas.
  if (phone) {
    await page.locator('[data-testid="flashing-view-scale-button"]').first().click();
    await page.locator('[data-testid="flashing-view-scale-menu"]').getByRole('menuitem', { name: 'Advanced Draw', exact: true }).click();
  } else {
    await page.getByRole('button', { name: /Advanced Draw/i }).first().click();
  }
  await page.waitForTimeout(700);
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('flash-designer-advanced.png');
  if (phone) await expectPhoneTargets(page, 'flashing designer advanced', '[data-testid="flashing-surface"]');
  await page.getByRole('button', { name: /Done to Field/i }).first().evaluate((el) => (el as HTMLButtonElement).click());
  await page.waitForTimeout(600);

  // Flashing assignment screen.
  await selectFlashingMode(page, 'Assign');
  await page.waitForTimeout(800);
  await expect(page.locator('[data-testid="flashing-assign-purpose"]')).toContainText(/Flashing assignment/i);
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('flash-assign.png');
  if (phone) await expectPhoneTargets(page, 'flashing assignment', '[data-testid="flashing-surface"]');

  // Flashing workshop: profile library and production orders.
  await selectFlashingMode(page, 'Workshop');
  await page.waitForTimeout(1000);
  await expect(page.locator('[data-testid="flashing-workshop-purpose"]').first()).toContainText(/Production orders|Profile library|Flashing/i);
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('flash-workshop-library.png');
  if (phone) await expectPhoneTargets(page, 'flashing workshop library', '[data-testid="flashing-surface"]');
  await page.getByRole('button', { name: /Production Orders/i }).first().click();
  await page.waitForTimeout(800);
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('flash-workshop-orders.png');
  if (phone) await expectPhoneTargets(page, 'flashing workshop orders', '[data-testid="flashing-surface"]');

  // Flashing rules: opened from Measure tools; one sheet, rules rows with applies/produces.
  await selectJobTool(page, 'Measure');
  await page.waitForTimeout(1400);
  const measureNav = page.locator('nav[aria-label="Measure views"]');
  if (phone) {
    await measureNav.getByRole('button', { name: /^Tools$/ }).first().click();
  } else {
    await page.locator('header').getByRole('button', { name: /^Tools/ }).first().click();
  }
  await settlePage(page);
  const rulesTrigger = page.getByRole('button', { name: /^(Edit Rules|Flashing rules \(Admin\)|Flashing rules)$/ }).first();
  await rulesTrigger.evaluate((el) => (el as HTMLButtonElement).click());
  const rulesDialog = page.locator('[role="dialog"]:visible').first();
  await expect(rulesDialog).toBeVisible();
  await expect(rulesDialog.getByText('Flashing rules', { exact: true }).first()).toBeVisible();
  await expect(rulesDialog.getByText(/What this does/i).first()).toBeVisible();
  await expect(rulesDialog.getByText(/Applies to:/).first()).toBeVisible();
  await expect(rulesDialog.getByText(/Produces:/).first()).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('flash-rules.png');
  if (phone) await expectPhoneTargets(page, 'flashing rules', '[role="dialog"]');

  // Turning a rule off shows the shared warning in the same row/sheet; no second sheet opens.
  const onToggle = rulesDialog.getByRole('button', { name: 'On', exact: true }).first();
  await onToggle.evaluate((el) => (el as HTMLButtonElement).click());
  await expect(rulesDialog.getByText(/This rule is off/i).first()).toBeVisible();
  await expect(page.locator('[role="dialog"]')).toHaveCount(1);
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('flash-rules-off.png');
  if (phone) await expectPhoneTargets(page, 'flashing rules off', '[role="dialog"]');
  await rulesDialog.getByRole('button', { name: /Close/i }).first().evaluate((el) => (el as HTMLButtonElement).click());
  await expect(page.locator('[role="dialog"]')).toHaveCount(0);

  // AI Copilot modal: opened from the Inspector; light, one input, plain guidance.
  let aiTrigger = page.locator('button:visible').filter({ hasText: /AI Copilot/i }).first();
  if ((await aiTrigger.count()) === 0 && phone) {
    const inspect = page.getByRole('button', { name: /Inspect Selection/ }).first();
    if (await inspect.count()) {
      await inspect.evaluate((el) => (el as HTMLButtonElement).click());
      await page.waitForTimeout(900);
    }
    aiTrigger = page.getByRole('button', { name: /AI Copilot/i }).filter({ visible: true }).first();
  } else if ((await aiTrigger.count()) === 0) {
    const tools = page.locator('button:visible').filter({ hasText: /^Tools$/ }).first();
    await tools.evaluate((el) => (el as HTMLButtonElement).click());
    await page.waitForTimeout(700);
    aiTrigger = page.locator('button:visible').filter({ hasText: /AI Copilot/i }).first();
  }
  await aiTrigger.evaluate((el) => (el as HTMLButtonElement).click());
  const aiDialog = page.locator('[role="dialog"]:visible').first();
  await expect(aiDialog).toBeVisible();
  await expect(aiDialog.getByText(/ApexMap™ AI Engineering Copilot/i).first()).toBeVisible();
  await expect(aiDialog.getByText(/What it does/i).first()).toBeVisible();
  await expect(aiDialog.locator('textarea').first()).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('ai-copilot.png');
  if (phone) await expectPhoneTargets(page, 'AI Copilot modal', '[role="dialog"]');
  await aiDialog.getByRole('button', { name: /Close/i }).first().evaluate((el) => (el as HTMLButtonElement).click());
});

test('Phase 7 Order, cut pack, production order, coil and stock at every size', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  const phone = isPhone(testInfo.project.name);
  await seedLocalFixture(page);
  await openRichJob(page);

  // Order: decision screen, one Export menu, one primary action, phone-safe.
  await selectJobTool(page, 'Order');
  const orderSurface = page.locator('[data-testid="takeoff-order-surface"]');
  await expect(orderSurface).toBeVisible();
  await expect(orderSurface.getByRole('heading', { name: 'Order', exact: true })).toBeVisible();
  await expect(orderSurface.getByRole('button', { name: 'Open Measure', exact: true })).toBeVisible();
  await expect(orderSurface.getByText('No roof model saved yet.', { exact: true })).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p7-order.png');
  if (phone) await expectPhoneTargets(page, 'Order screen', '[data-testid="takeoff-order-surface"]');

  // Site Commercials: production orders and cut pack share one commercial flow.
  await selectJobTool(page, 'Site');
  await page.getByRole('button', { name: /Field Sheet/ }).first().click();
  await settlePage(page);
  await page.getByRole('tab', { name: 'Commercials', exact: true }).click();
  await settlePage(page);
  await page.waitForTimeout(500);

  // Production order: long-run sheet schedule.
  const sheetOrder = page.locator('[data-testid="longrun-sheet-order-surface"]');
  await expect(sheetOrder).toBeVisible();
  await expect(sheetOrder).toContainText('Long-Run Roofing Sheet Order Schedule');
  await expect(sheetOrder.getByRole('button', { name: 'Review order manifest', exact: true })).toBeVisible();
  await expect(sheetOrder.getByRole('button', { name: 'Export', exact: true })).toBeVisible();
  await sheetOrder.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p7-production-sheets.png');
  if (phone) await expectPhoneTargets(page, 'Production order sheets', '[data-testid="longrun-sheet-order-surface"]');

  // Production order: flashing folding schedule.
  const flashingOrder = page.locator('[data-testid="longrun-flashing-order-surface"]');
  await expect(flashingOrder).toBeVisible();
  await expect(flashingOrder).toContainText('Flashings order');
  await expect(flashingOrder).toContainText('fold schedule with 150 mm laps');
  await expect(flashingOrder.getByRole('button', { name: 'Add flashing', exact: true })).toBeVisible();
  await flashingOrder.scrollIntoViewIfNeeded();
  await page.waitForTimeout(300);
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p7-production-flashings.png');
  if (phone) await expectPhoneTargets(page, 'Production order flashings', '[data-testid="longrun-flashing-order-surface"]');

  // Cut pack: calm crew list is the default; Needs attention sits at the top.
  const cutPack = page.locator('[data-testid="cut-pack-surface"]');
  await expect(cutPack).toBeVisible();
  await expect(cutPack.getByRole('heading', { name: 'Cut pack', exact: true })).toBeVisible();
  await expect(cutPack.getByRole('button', { name: 'Export', exact: true })).toBeVisible();
  await expect(cutPack.getByRole('region', { name: 'Needs attention' })).toBeVisible();
  await expect(cutPack.locator('table')).toHaveCount(0);
  await cutPack.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(300);
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p7-cutpack-sheets.png');
  if (phone) await expectPhoneTargets(page, 'Cut pack sheets', '[data-testid="cut-pack-surface"]');

  // Cut pack full nine-column table sits behind a clear toggle, never the default.
  await cutPack.getByRole('button', { name: 'Full table', exact: true }).click();
  await page.waitForTimeout(250);
  await expect(cutPack.locator('table')).toBeVisible();
  await expect(cutPack.locator('table thead th')).toHaveCount(9);
  await cutPack.locator('table').scrollIntoViewIfNeeded();
  await page.waitForTimeout(200);
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p7-cutpack-fulltable.png');
  if (phone) await expectPhoneTargets(page, 'Cut pack full table', '[data-testid="cut-pack-surface"]');
  await cutPack.getByRole('button', { name: 'Hide full table', exact: true }).click();
  await expect(cutPack.locator('table')).toHaveCount(0);

  // Cut pack flashing cuts view.
  await cutPack.getByRole('tab', { name: /Flashing cuts/ }).click();
  await page.waitForTimeout(250);
  await expect(cutPack.getByText(/Girth/).first()).toBeVisible();
  await cutPack.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(200);
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p7-cutpack-flashings.png');
  if (phone) await expectPhoneTargets(page, 'Cut pack flashings', '[data-testid="cut-pack-surface"]');

  // Cut pack with nothing to cut: clear empty state, no dead list.
  await page.evaluate(() => {
    localStorage.setItem('archtech_lr_facets_proj-1', '[]');
    localStorage.setItem('archtech_lr_flashings_proj-1', '[]');
  });
  await selectJobTool(page, 'Order');
  await selectJobTool(page, 'Site');
  await page.getByRole('button', { name: /Field Sheet/ }).first().click();
  await settlePage(page);
  await page.getByRole('tab', { name: 'Commercials', exact: true }).click();
  await settlePage(page);
  const emptyCutPack = page.locator('[data-testid="cut-pack-surface"]');
  await expect(emptyCutPack.getByText('Nothing to cut yet.')).toBeVisible();
  await emptyCutPack.evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await page.waitForTimeout(300);
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p7-cutpack-empty.png');
  if (phone) await expectPhoneTargets(page, 'Cut pack empty', '[data-testid="cut-pack-surface"]');

  // Coil and stock: light surface, one primary action, spaced units, empty accessories state.
  await page.goto('/?tab=inventory');
  await settlePage(page);
  await page.waitForTimeout(500);
  const coilStock = page.locator('[data-testid="coil-stock-surface"]');
  await expect(coilStock).toBeVisible();
  await expect(coilStock.getByRole('heading', { name: 'Coil & Stock', exact: true })).toBeVisible();
  await expect(coilStock.getByRole('button', { name: 'Receive Master Coil Delivery', exact: true })).toBeVisible();
  await expect(coilStock).toContainText('1,350.00 m');
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p7-coil-stock.png');
  if (phone) await expectPhoneTargets(page, 'Coil and stock', '[data-testid="coil-stock-surface"]');

  await coilStock.getByRole('button', { name: /Clips, Underlay & Fixings/ }).click();
  await page.waitForTimeout(250);
  await expect(coilStock.getByText('No clips, underlay or fixings yet.')).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p7-coil-stock-accessories.png');
  if (phone) await expectPhoneTargets(page, 'Coil and stock accessories', '[data-testid="coil-stock-surface"]');
});


test('Phase 8 Quote, versions, proposal overlay and client portal at every size', async ({ page }, testInfo) => {
  test.setTimeout(360_000);
  const phone = isPhone(testInfo.project.name);
  const proposalCss = readFileSync(path.join(root, 'src/styles/proposal.css'));
  const proposalCssHash = createHash('sha256').update(proposalCss).digest('hex');
  const frozenHash = readFileSync(path.join(root, 'scripts/fixtures/frozen-proposal-css.sha256'), 'utf8').trim().split(/\s+/)[0];
  expect(proposalCssHash).toBe(frozenHash);
  expect(proposalCssHash).toBe('aa7debed26b9d38b69098a2302d32885603e6ef52f8dc860fe35c74e890e3b17');

  await seedLocalFixture(page);
  await openRichJob(page);
  await selectJobTool(page, 'Quote');
  await page.waitForTimeout(900);

  // 1. Quote summary: money hero first with plain state, calm summary side by side.
  const quoteBuilder = page.locator('[data-testid="quote-builder"]');
  const hero = page.locator('[data-testid="quote-money-hero"]');
  await expect(hero).toBeVisible();
  await expect(hero).toContainText('Total incl. GST');
  await expect(hero).toContainText('$82,642');
  await expect(hero).toContainText('Accepted 22 Sept 2026');
  await expect(hero.getByText('Accepted', { exact: true })).toBeVisible();
  await expect(page.locator('[data-testid="quote-summary"]')).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p8-quote-summary.png');
  if (phone) await expectPhoneTargets(page, 'Quote summary', '[data-testid="quote-builder"]');

  // 2. Version history: simple list with what changed, when and by whom; view and restore.
  const history = page.locator('[data-testid="quote-version-history"]');
  await expect(history).toBeVisible();
  await expect(history.getByText('Version history', { exact: true })).toBeVisible();
  const v2Row = page.locator('[data-testid="quote-version-quote-01-v2"]');
  const v1Row = page.locator('[data-testid="quote-version-quote-01-v1"]');
  await expect(v2Row).toContainText('ARCH-Q-2026-092-v2');
  await expect(v2Row).toContainText('Julian Vance');
  await expect(v1Row).toContainText('ARCH-Q-2026-092-v1');
  await expect(v1Row).toContainText('Marcus Kuhtze');
  await expect(v1Row).toContainText('Superseded by Version 2');
  await v1Row.getByRole('button', { name: 'View', exact: true }).click();
  await settlePage(page);
  await expect(hero).toContainText('Superseded');
  await expect(hero).toContainText('ARCH-Q-2026-092-v1');
  await expect(page.locator('[data-testid="quote-version-quote-01-v1"]').getByRole('button', { name: 'Viewing', exact: true })).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p8-quote-versions.png');
  if (phone) await expectPhoneTargets(page, 'Quote versions', '[data-testid="quote-builder"]');
  await page
    .locator('[data-testid="quote-version-quote-01-v2"]')
    .getByRole('button', { name: 'View', exact: true })
    .click();
  await settlePage(page);
  await expect(hero).toContainText('Accepted');
  // Restore old version as a new draft, never as a live change.
  await page
    .locator('[data-testid="quote-version-quote-01-v1"]')
    .getByRole('button', { name: 'Restore as draft', exact: true })
    .click();
  await expect(page.getByText(/Restored ARCH-Q-2026-092-v1 as draft/)).toBeVisible();
  await expect(hero).toContainText('Draft');
  await page.goto('/');
  await settlePage(page);
  await openRichJob(page);
  await selectJobTool(page, 'Quote');
  await page.waitForTimeout(700);

  // 3. Lines editor: calm rows, clear back, one primary action, locked state explains next step.
  await page.getByRole('button', { name: /Open editor/i }).first().click();
  await settlePage(page);
  const linesEditor = page.locator('[data-testid="quote-lines-editor"]');
  await expect(linesEditor).toBeVisible();
  await expect(linesEditor.getByRole('heading', { name: 'Quote lines', exact: true })).toBeVisible();
  await expect(linesEditor.getByText('This quote is locked. Create a draft version or variation to change lines.')).toBeVisible();
  await expect(linesEditor).toContainText('Archtech Super Seam 38mm Tray Pans');
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p8-quote-lines.png');
  if (phone) await expectPhoneTargets(page, 'Quote lines editor', '[data-testid="quote-lines-editor"]');
  await linesEditor.getByRole('button', { name: 'Back to quote', exact: true }).click();
  await settlePage(page);

  // 4. Proposal overlay closed then open: one primary Send and clear close, frozen page.
  await expect(page.locator('.proposal-document')).toHaveCount(0);
  await expect(page.locator('[data-testid="proposal-chrome"]')).toHaveCount(0);
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p8-proposal-closed.png');
  await page.getByRole('button', { name: /^Preview$/ }).first().click();
  await page.waitForTimeout(800);
  const overlay = page.locator('.proposal-print-root');
  const chrome = page.locator('[data-testid="proposal-chrome"]');
  await expect(overlay).toBeVisible();
  await expect(chrome).toBeVisible();
  await expect(chrome.getByRole('button', { name: 'Send quote', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close preview', exact: true })).toBeVisible();
  await expect(chrome.getByRole('button', { name: /Proposal actions/ })).toBeVisible();
  await expect(page.locator('.proposal-document')).toBeVisible();
  await expect(page.locator('.proposal-page').first()).toContainText('Architectural proposal');
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p8-proposal-open.png');
  if (phone) {
    await expectPhoneTargets(page, 'Proposal overlay controls', '[data-testid="proposal-chrome"]');
    await expectPhoneTargets(page, 'Proposal overlay bar', '[data-testid="proposal-chrome-bar"]');
  }
  await page.getByRole('button', { name: 'Close preview', exact: true }).click();
  await expect(page.locator('.proposal-document')).toHaveCount(0);
  await expect(hero).toBeVisible();

  // 5. Draft quote: edit one line in one sheet with one primary Save, then failed send explains next step.
  await page.addInitScript(() => {
    const arr = JSON.parse(localStorage.getItem('archtech_quotes') || '[]');
    for (const q of arr) {
      if (q.id === 'quote-01-v2') {
        q.status = 'draft';
        q.isLocked = false;
        delete q.acceptedBy;
        delete q.signedAt;
        delete q.clientToken;
        q.issueDate = '2026-12-20';
        q.validUntil = '2027-01-30';
        q.expiresAt = '2027-01-30';
        q.createdAt = '2026-12-20';
        q.spreadsheetSections = [
          {
            id: 'sec-1',
            title: '1. Architectural Standing Seam Roofing Package',
            colorTag: 'border-l-sky-500',
            sectionType: 'roof',
            totalM2: 285,
            defaultProfile: 'Archtech Super Seam 38mm',
            defaultMaterial: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
            defaultPanSizeMm: 450
          }
        ];
        q.spreadsheetRows = [
          {
            id: 'row-1',
            sectionId: 'sec-1',
            itemCode: 'SS-38-FLAX',
            description: 'Archtech Super Seam 38mm Tray Pans (450mm pan, Kiwicolour® Vitor+ PVDF)',
            category: 'Roofing Trays',
            quantity: 633.3,
            unit: 'lm',
            wastagePercent: 5,
            unitCostNZD: 28.5,
            markupPercent: 21,
            unitSellNZD: 34.5,
            totalNZD: 21848.85,
            formula: '=633.3 * 34.50',
            notes: 'Main Gable Roof. Continuous roll-formed pans up to 14.2 m with thermal slide clips.',
            supplier: 'The Roofing Store (Albany)',
            isMatrixItem: true,
            matrixType: 'tray',
            profile: 'Archtech Super Seam 38mm',
            material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
            panSizeMm: 450
          }
        ];
      }
    }
    localStorage.setItem('archtech_quotes', JSON.stringify(arr));
  });
  await page.goto('/');
  await settlePage(page);
  await openRichJob(page);
  await selectJobTool(page, 'Quote');
  await page.waitForTimeout(700);
  await expect(hero).toContainText('Draft');
  await page.getByRole('button', { name: /Open editor/i }).first().click();
  await settlePage(page);
  await linesEditor.getByRole('button', { name: /^Edit / }).first().click();
  const lineDialog = page.locator('[role="dialog"]:visible').first();
  await expect(lineDialog).toBeVisible();
  await expect(lineDialog.getByText('Edit line', { exact: true })).toBeVisible();
  await expect(lineDialog.getByRole('button', { name: 'Save line', exact: true })).toBeVisible();
  await expect(lineDialog.getByRole('button', { name: 'Cancel', exact: true })).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p8-quote-line-sheet.png');
  if (phone) await expectPhoneTargets(page, 'Quote line sheet', '[role="dialog"]');
  const descriptionField = lineDialog.getByLabel(/Description/);
  await descriptionField.fill('Archtech Super Seam 38mm Tray Pans — edited in sheet');
  await lineDialog.getByRole('button', { name: 'Save line', exact: true }).click();
  await expect(lineDialog).toBeHidden();
  await expect(linesEditor).toContainText('edited in sheet');
  await linesEditor.getByRole('button', { name: 'Back to quote', exact: true }).click();
  await settlePage(page);
  await page.getByRole('button', { name: 'Send quote', exact: true }).first().click();
  await expect(page.getByText(/The quote was not sent:/)).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText(/Check your connection and try again/)).toBeVisible();

  // 6. Client portal: quote total, plain included summary, accept sheet and question path.
  await page.addInitScript(() => {
    const arr = JSON.parse(localStorage.getItem('archtech_quotes') || '[]');
    for (const q of arr) {
      if (q.id === 'quote-01-v2') {
        q.status = 'sent';
        q.isLocked = false;
        delete q.acceptedBy;
        delete q.signedAt;
        q.issueDate = '2026-12-20';
        q.validUntil = '2027-01-30';
        q.expiresAt = '2027-01-30';
        q.clientToken = 'sec_q01v2_matakana_accepted';
        delete q.spreadsheetRows;
        delete q.spreadsheetSections;
      }
    }
    localStorage.setItem('archtech_quotes', JSON.stringify(arr));
    const projects = JSON.parse(localStorage.getItem('archtech_projects') || '[]');
    for (const project of projects) {
      if (project.id === 'proj-1') {
        project.clientAccountActivated = false;
        delete project.currentAcceptedQuoteId;
        project.status = 'quoted';
        project.jobStage = 'quote';
        project.progressPercent = 0;
      }
    }
    localStorage.setItem('archtech_projects', JSON.stringify(projects));
  });
  await page.goto('/?quoteId=quote-01-v2&projectId=proj-1');
  await settlePage(page);
  await page.waitForTimeout(900);
  const portal = page.locator('[data-testid="client-portal"]');
  const portalHero = page.locator('[data-testid="portal-quote-hero"]');
  await expect(portal).toBeVisible();
  await expect(portalHero).toBeVisible();
  await expect(portalHero).toContainText('Total incl. GST');
  await expect(portalHero).toContainText('$94,500');
  await expect(portalHero).toContainText('Valid until 30 Jan 2027');
  await expect(portal.getByText("What's included", { exact: true })).toBeVisible();
  await expect(portal.getByText('Roof and wall scope', { exact: true })).toBeVisible();
  await expect(portal.getByRole('button', { name: 'Accept quote', exact: true }).first()).toBeVisible();
  await expect(portal.getByRole('button', { name: 'Ask a question', exact: true }).first()).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p8-portal-quote.png');
  if (phone) await expectPhoneTargets(page, 'Client portal quote', '[data-testid="client-portal"]');
  await portal.getByRole('button', { name: 'Ask a question', exact: true }).first().click();
  await page.waitForTimeout(900);
  await expect(portal.getByLabel('Your question')).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior }));
  await page.waitForTimeout(250);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await portal.getByRole('button', { name: 'Accept quote', exact: true }).first().click();
  const acceptDialog = page.locator('[role="dialog"]:visible').first();
  await expect(acceptDialog).toBeVisible();
  await expect(acceptDialog).toContainText('Accept quote ARCH-Q-2026-092-v2');
  await expect(acceptDialog.getByRole('button', { name: /Confirm and lock contract/i })).toBeVisible();
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior }));
  await page.waitForTimeout(250);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
  await hideTransientBadges(page);
  await expect(acceptDialog).toHaveScreenshot('p8-portal-accept-sheet.png');
  if (phone) await expectPhoneTargets(page, 'Client portal accept sheet', '[role="dialog"]');
  await page.keyboard.press('Escape');
  await expect(acceptDialog).toBeHidden();

  // 7. Empty quote: no lines says what happened and what to do next, and send stays disabled.
  await page.addInitScript(() => {
    const arr = JSON.parse(localStorage.getItem('archtech_quotes') || '[]');
    for (const q of arr) {
      if (q.id === 'quote-01-v2') {
        q.status = 'draft';
        q.isLocked = false;
        delete q.acceptedBy;
        delete q.signedAt;
        delete q.clientToken;
        q.issueDate = '2026-12-20';
        q.validUntil = '2027-01-30';
        q.expiresAt = '2027-01-30';
        q.createdAt = '2026-12-20';
        q.spreadsheetRows = [];
        q.spreadsheetSections = [];
      }
    }
    localStorage.setItem('archtech_quotes', JSON.stringify(arr));
  });
  await page.goto('/');
  await settlePage(page);
  await openRichJob(page);
  await selectJobTool(page, 'Quote');
  await page.waitForTimeout(700);
  await expect(hero).toContainText('This quote has no line items yet');
  await expect(hero).toContainText('Draft');
  await expect(page.getByRole('button', { name: 'Send quote', exact: true }).first()).toBeDisabled();
  await expect(page.locator('[data-testid="quote-summary"]')).toContainText('No line items yet');
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p8-quote-empty.png');
  if (phone) await expectPhoneTargets(page, 'Empty quote', '[data-testid="quote-builder"]');
  await page.getByRole('button', { name: /Open editor/i }).first().click();
  await settlePage(page);
  await expect(linesEditor.getByText('No line items yet', { exact: true }).first()).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p8-quote-empty-lines.png');
  if (phone) await expectPhoneTargets(page, 'Empty quote lines', '[data-testid="quote-lines-editor"]');
});

test('Phase 9 Site, approvals, Site context and Field Sheet at every size', async ({ page }, testInfo) => {
  test.setTimeout(360_000);
  const phone = isPhone(testInfo.project.name);
  const proposalCss = readFileSync(path.join(root, 'src/styles/proposal.css'));
  const proposalCssHash = createHash('sha256').update(proposalCss).digest('hex');
  const frozenHash = readFileSync(path.join(root, 'scripts/fixtures/frozen-proposal-css.sha256'), 'utf8').trim().split(/\s+/)[0];
  expect(proposalCssHash).toBe(frozenHash);
  expect(proposalCssHash).toBe('aa7debed26b9d38b69098a2302d32885603e6ef52f8dc860fe35c74e890e3b17');

  await seedLocalFixture(page);
  await openRichJob(page);
  await selectJobTool(page, 'Site');
  await page.waitForTimeout(800);

  // 1. Field Sheet in the job shell: one compact bar, Today's Plan first, recorded visit data intact.
  await page.getByRole('button', { name: /Field Sheet/ }).first().click();
  await settlePage(page);
  const hub = page.locator('[data-testid="onsite-job-hub"]');
  await expect(hub).toBeVisible();
  await expect(hub.getByText("Today's Plan", { exact: true })).toBeVisible();
  await expect(hub.getByTestId('field-job-details')).toContainText('Active job');
  await expect(hub.getByTestId('field-job-details')).toContainText('ARCH-2026-041');
  await expect(hub.getByTestId('site-visits-section')).toContainText('Site visit');
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p9-field-sheet.png');
  if (phone) await expectPhoneTargets(page, 'Field Sheet', '[data-testid="onsite-job-hub"]');

  const visit = hub.locator('[data-testid="site-visit-insp-1"]');
  await visit.locator('summary').scrollIntoViewIfNeeded();
  await visit.locator('summary').click();
  await expect(visit).toContainText('Substrate flat');
  await expect(visit).toContainText('Plywood moisture compliant');
  await expect(visit).toContainText('Minimum fall verified');
  await expect(visit).toContainText('Underlay tension and laps');
  await expect(visit).toContainText('Expansion clips correctly spaced');
  await expect(visit).toContainText('Penetration upstands compliant');
  await expect(visit).toContainText('Fall protection certified');
  await expect(visit).toContainText('Timber moisture 13.8%');
  await expect(visit).toContainText('Substrate moisture is 13.8%');
  await expect(visit).toContainText('Ensure temporary edge flashing is weighed down over weekend rain front');
  await hideTransientBadges(page);
  await expect(visit).toHaveScreenshot('p9-site-visit-details.png');
  if (phone) await expectPhoneTargets(page, 'Site visit details', '[data-testid="site-visits-section"]');

  // 2. QA & Schedule section: calm protocol rows, shared controls, touch targets.
  await hub.getByRole('tab', { name: 'QA & Schedule' }).click();
  await settlePage(page);
  await expect(hub.getByText('Laser Run & True Raking Slope Calculator')).toBeVisible();
  await expect(hub.getByText('NZBC E2/AS1 QA & Council Producer Statement PS3')).toBeVisible();
  await expect(hub.getByText('Punchlist & Snagging Log')).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p9-field-qa.png');
  if (phone) await expectPhoneTargets(page, 'Field Sheet QA', '[data-testid="onsite-job-hub"]');

  // 3. Commercials section.
  await hub.getByRole('tab', { name: 'Commercials' }).click();
  await settlePage(page);
  await expect(hub.getByText('Onsite Supply & Flashing Orders')).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p9-field-commercials.png');
  if (phone) await expectPhoneTargets(page, 'Field Sheet Commercials', '[data-testid="onsite-job-hub"]');

  // 4. Files section.
  await hub.getByRole('tab', { name: 'Files' }).click();
  await settlePage(page);
  await expect(hub.getByText('Architectural & Engineering Plans')).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p9-field-files.png');
  if (phone) await expectPhoneTargets(page, 'Field Sheet Files', '[data-testid="onsite-job-hub"]');

  // 5. Site context: calm spec rows, shared controls, photo error and plans visible.
  await selectJobTool(page, 'Brief');
  await page.waitForTimeout(800);
  const context = page.locator('[data-testid="site-context"]');
  await expect(context).toBeVisible();
  await expect(context).toContainText('Site & client context');
  await expect(context.getByRole('button', { name: 'Add photo', exact: true })).toBeVisible();
  await expect(context.getByText('Architectural Roof Plan & Drainage Layout')).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p9-site-context.png');
  if (phone) await expectPhoneTargets(page, 'Site context', '[data-testid="site-context"]');

  // 6. Site approvals: shared modal sheet, project filter, pending and approved tabs.
  await page.getByRole('button', { name: 'Job actions' }).click();
  await page.getByRole('menuitem', { name: /Site approvals/ }).click();
  await settlePage(page);
  const approvalsDialog = page.locator('[role="dialog"]:visible').first();
  const approvals = page.locator('[data-testid="site-approvals"]');
  await expect(approvals).toBeVisible();
  await expect(approvalsDialog).toContainText('Site Progress Update Approval Gate');
  await expect(approvals).toContainText('Pending Review (1)');
  await expect(approvals).toContainText('Standing seam tray installation completed');
  await hideTransientBadges(page);
  await expect(approvalsDialog).toHaveScreenshot('p9-site-approvals-sheet.png');
  if (phone) await expectPhoneTargets(page, 'Site approvals', '[data-testid="site-approvals"]');
  await page.keyboard.press('Escape');
  await expect(approvalsDialog).toBeHidden();

  // 7. Site visits screen: shared header, tabs and hub.
  await page.goto('/?tab=site_visit');
  await settlePage(page);
  const visitsHub = page.locator('[data-testid="site-visits-hub"]');
  await expect(visitsHub).toBeVisible();
  await expect(visitsHub.getByRole('heading', { name: 'Site visits', exact: true, level: 1 })).toBeVisible();
  await expect(visitsHub.getByRole('button', { name: 'Log site update', exact: true })).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p9-site-visits.png');
  if (phone) await expectPhoneTargets(page, 'Site visits screen', '[data-testid="site-visits-hub"]');

  // 8. Empty site visits state.
  await page.addInitScript(() => {
    localStorage.setItem('archtech_inspections', '[]');
  });
  await page.goto('/?tab=site_visit');
  await settlePage(page);
  await expect(page.getByText('No site visits recorded yet.')).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p9-site-visits-empty.png');
});

test('Phase 10 Library, Settings, Account, Team and Auth at every size', async ({ page }, testInfo) => {
  test.setTimeout(420_000);
  const phone = isPhone(testInfo.project.name);
  const proposalCss = readFileSync(path.join(root, 'src/styles/proposal.css'));
  const proposalCssHash = createHash('sha256').update(proposalCss).digest('hex');
  const frozenHash = readFileSync(path.join(root, 'scripts/fixtures/frozen-proposal-css.sha256'), 'utf8').trim().split(/\s+/)[0];
  expect(proposalCssHash).toBe(frozenHash);
  expect(proposalCssHash).toBe('aa7debed26b9d38b69098a2302d32885603e6ef52f8dc860fe35c74e890e3b17');

  await seedLocalFixture(page);

  // Library hub: one header, shared tabs and the price book with live rows and money strings.
  await page.goto('/?tab=catalogue');
  await settlePage(page);
  const hub = page.locator('[data-testid="library-hub"]');
  await expect(hub).toBeVisible();
  await expect(hub.getByRole('heading', { name: 'Library & Setup', exact: true, level: 1 })).toBeVisible();
  for (const tab of ['Price Book', 'Suppliers & Profiles', 'Flashing Workshop', 'Flashing Orders', 'Flashing Drawings']) {
    await expect(hub.getByRole('tab', { name: tab, exact: true })).toBeVisible();
  }
  const priceBook = page.locator('[data-testid="price-book"]');
  await expect(priceBook).toBeVisible();
  await priceBook.getByRole('tab', { name: /Price Book/ }).click();
  await settlePage(page);
  await expect(priceBook.locator('tbody tr').first()).toBeVisible();
  expect(await priceBook.locator('tbody tr').count()).toBeGreaterThan(0);
  await expect(priceBook.getByText(/\$\d/).first()).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p10-price-book.png');
  if (phone) await expectPhoneTargets(page, 'Price book', '[data-testid="library-hub"]');

  // Price book search empty state says what to do next.
  const priceSearch = priceBook.getByLabel('Search price book and codes');
  await priceSearch.fill('zzzz no matching row');
  await expect(priceBook.getByText('No items found matching your filter')).toBeVisible();
  await expect(priceBook.getByText('Try clearing your search or add a new product to the price book.')).toBeVisible();
  await priceSearch.fill('');
  await expect(priceBook.locator('tbody tr').first()).toBeVisible();

  // Suppliers and profiles: calm rows from the shared library manager.
  await hub.getByRole('tab', { name: 'Suppliers & Profiles', exact: true }).click();
  await settlePage(page);
  const profiles = page.locator('[data-testid="supplier-profile-library"]');
  await expect(profiles).toBeVisible();
  await expect(profiles.getByRole('heading', { name: 'Walls & profiles', exact: true })).toBeVisible();
  expect(await profiles.locator('[data-testid^="supplier-group-"]').count()).toBeGreaterThan(0);
  expect(await profiles.locator('[data-testid^="profile-row-"]').count()).toBeGreaterThan(0);
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p10-suppliers-profiles.png');
  if (phone) await expectPhoneTargets(page, 'Suppliers and profiles', '[data-testid="library-hub"]');

  // Flashing library: profiles list, search and empty filter state.
  await hub.getByRole('tab', { name: 'Flashing Workshop', exact: true }).click();
  await settlePage(page);
  const flashingLibrary = page.locator('[data-testid="flashing-library"]');
  await expect(flashingLibrary).toBeVisible();
  await expect(flashingLibrary.getByRole('heading', { name: 'Profile Library & Custom CAD', exact: true })).toBeVisible();
  expect(await flashingLibrary.locator('article').count()).toBeGreaterThan(0);
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p10-flashing-library.png');
  if (phone) await expectPhoneTargets(page, 'Flashing library', '[data-testid="library-hub"]');
  const flashingSearch = flashingLibrary.getByLabel('Filter flashing profiles');
  await flashingSearch.fill('zzzz no profile');
  await expect(flashingLibrary.getByText('No flashing profiles match')).toBeVisible();
  await flashingLibrary.getByRole('button', { name: 'Clear filter', exact: true }).click();
  await expect(flashingLibrary.locator('article').first()).toBeVisible();

  // Flashing orders.
  await hub.getByRole('tab', { name: 'Flashing Orders', exact: true }).click();
  await settlePage(page);
  const flashingOrders = page.locator('[data-testid="flashing-orders"]');
  await expect(flashingOrders).toBeVisible();
  await expect(flashingOrders.getByRole('heading', { name: 'Fabrication & Production Orders', exact: true })).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p10-flashing-orders.png');
  if (phone) await expectPhoneTargets(page, 'Flashing orders', '[data-testid="library-hub"]');

  // Flashing drawings.
  await hub.getByRole('tab', { name: 'Flashing Drawings', exact: true }).click();
  await settlePage(page);
  const drawings = page.locator('[data-testid="flashing-drawings-page"]');
  await expect(drawings).toBeVisible();
  await expect(drawings.getByRole('heading', { name: 'Flashing drawings', exact: true })).toBeVisible();
  expect(await drawings.locator('article').count()).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p10-flashing-drawings.png');
  if (phone) await expectPhoneTargets(page, 'Flashing drawings', '[data-testid="library-hub"]');

  // Settings home: shared search, grouped sections and all settings kept.
  await page.goto('/?tab=settings');
  await settlePage(page);
  const settings = page.locator('[data-testid="settings-page"]');
  await expect(settings).toBeVisible();
  await expect(settings.getByRole('heading', { name: 'Settings', exact: true, level: 1 })).toBeVisible();
  const settingsHome = page.locator('[data-testid="settings-home"]');
  await expect(settingsHome).toBeVisible();
  await expect(settingsHome.getByLabel('Search settings')).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p10-settings-home.png');
  if (phone) await expectPhoneTargets(page, 'Settings home', '[data-testid="settings-page"]');

  // Settings search empty state.
  await settingsHome.getByLabel('Search settings').fill('zzzz no setting');
  await expect(settingsHome.getByText('No setting matches that search. Try GST, waste, supplier or job stages.')).toBeVisible();
  await settingsHome.getByLabel('Search settings').fill('');

  // Personal settings detail: all values intact.
  await settingsHome.getByRole('button', { name: /Personal/ }).first().click();
  await settlePage(page);
  const detail = page.locator('[data-testid="settings-detail"]');
  await expect(detail).toBeVisible();
  await expect(detail.getByText('Full Name', { exact: true })).toBeVisible();
  await expect(detail.locator('input[type="text"]').first()).toHaveValue('Marcus Kuhtze');
  await expect(detail.getByText('Personal Default Pitch (°)')).toBeVisible();
  await expect(detail.getByText('UI Density')).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p10-settings-personal.png');
  if (phone) await expectPhoneTargets(page, 'Settings personal', '[data-testid="settings-page"]');

  // Business details section: labels and logo/bank fields kept.
  const allSettings = page.getByRole('button', { name: 'All settings', exact: true });
  if (await allSettings.isVisible().catch(() => false)) {
    await allSettings.click();
    await settlePage(page);
    await settingsHome.getByRole('button', { name: /Business details/ }).first().click();
  } else {
    await settings.locator('nav').getByRole('button', { name: /Business details/ }).first().click();
  }
  await settlePage(page);
  await expect(detail).toBeVisible();
  await expect(detail.getByRole('heading', { name: 'Business details', exact: true })).toBeVisible();
  await expect(detail.getByText('Trading name', { exact: false }).first()).toBeVisible();
  await expect(detail.getByText('Bank account', { exact: false }).first()).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p10-settings-business.png');
  if (phone) await expectPhoneTargets(page, 'Settings business details', '[data-testid="settings-page"]');

  // Account and preferences: header, profile fields and all settings kept.
  await page.goto('/?tab=account');
  await settlePage(page);
  const account = page.locator('[data-testid="account-page"]');
  await expect(account).toBeVisible();
  await expect(account.getByRole('heading', { name: 'Account & Preferences', exact: true, level: 1 })).toBeVisible();
  await expect(account.getByText('Full Name', { exact: true })).toBeVisible();
  await expect(account.getByText('Phone Number', { exact: true })).toBeVisible();
  await expect(account.getByText('Account Email', { exact: true })).toBeVisible();
  await expect(account.getByRole('button', { name: 'Save Profile', exact: true })).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p10-account.png');
  if (phone) await expectPhoneTargets(page, 'Account and preferences', '[data-testid="account-page"]');

  // Team: header, stats, search, member rows and loading state.
  await page.goto('/?tab=admin');
  await settlePage(page);
  const team = page.locator('[data-testid="team-page"]');
  await expect(team).toBeVisible();
  await expect(team.getByRole('heading', { name: 'Team', exact: true, level: 1 })).toBeVisible();
  await expect(team.getByRole('button', { name: 'Add person', exact: true })).toBeVisible();
  await expect(team.getByLabel('Search team')).toBeVisible();
  await expect(team.getByText('Can see:', { exact: false }).first()).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p10-team.png');
  if (phone) await expectPhoneTargets(page, 'Team', '[data-testid="team-page"]');

  // Sign in and auth: fields, labels, primary action and error state.
  await page.goto('/?tab=signin');
  await settlePage(page);
  const auth = page.locator('[data-testid="auth-page"]');
  await expect(auth).toBeVisible();
  await expect(auth.getByRole('heading', { name: 'Sign in', exact: true })).toBeVisible();
  await expect(auth.getByText('Archtech Workspace', { exact: true })).toBeVisible();
  await expect(auth.getByLabel('Email')).toBeVisible();
  await expect(auth.getByLabel('Password')).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p10-auth.png');
  if (phone) await expectPhoneTargets(page, 'Auth sign in', '[data-testid="auth-page"]');
  await auth.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(auth.getByRole('alert')).toContainText('Enter your email address.');
});

test('Phase 11 Back office, admin, remaining Library screens and overlays at every size', async ({ page }, testInfo) => {
  test.setTimeout(480_000);
  const phone = isPhone(testInfo.project.name);
  const proposalCss = readFileSync(path.join(root, 'src/styles/proposal.css'));
  const proposalCssHash = createHash('sha256').update(proposalCss).digest('hex');
  const frozenHash = readFileSync(path.join(root, 'scripts/fixtures/frozen-proposal-css.sha256'), 'utf8').trim().split(/\s+/)[0];
  expect(proposalCssHash).toBe(frozenHash);
  expect(proposalCssHash).toBe('aa7debed26b9d38b69098a2302d32885603e6ef52f8dc860fe35c74e890e3b17');

  await seedLocalFixture(page);

  // Back costing / reporting dashboard.
  await page.goto('/?tab=job_cost');
  await settlePage(page);
  const cost = page.locator('[data-testid="job-cost-report-view"]');
  await expect(cost).toBeVisible();
  await expect(cost.getByRole('heading', { name: 'Job cost report', exact: true, level: 1 })).toBeVisible();
  await expect(cost.getByTestId('jcr-sell')).toContainText('$');
  await expect(cost.getByRole('button', { name: 'Print / PDF', exact: true })).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p11-job-cost.png');
  if (phone) await expectPhoneTargets(page, 'Job cost report', '[data-testid="job-cost-report-view"]');

  // Sales orders list and its filters.
  await page.goto('/?tab=sales_orders');
  await settlePage(page);
  const sales = page.locator('[data-testid="sales-orders-list"]');
  await expect(sales).toBeVisible();
  await expect(sales.getByRole('heading', { name: 'Sales orders', exact: true, level: 1 })).toBeVisible();
  await expect(sales.getByRole('button', { name: 'All', exact: true })).toBeVisible();
  await expect(sales.getByText(/No sales orders/).first()).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p11-sales-orders.png');
  if (phone) await expectPhoneTargets(page, 'Sales orders list', '[data-testid="sales-orders-list"]');

  // Admin MCP keys.
  await page.goto('/?tab=admin_mcp_keys');
  await settlePage(page);
  const mcp = page.locator('[data-testid="admin-mcp-keys-page"]');
  await expect(mcp).toBeVisible();
  await expect(mcp.getByRole('heading', { name: 'MCP Agent API Keys', exact: true, level: 1 })).toBeVisible();
  await expect(mcp.getByRole('button', { name: 'Create MCP Key', exact: true })).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p11-admin-mcp-keys.png');
  if (phone) await expectPhoneTargets(page, 'Admin MCP keys', '[data-testid="admin-mcp-keys-page"]');

  // Admin Learning: shared tabs scroll, one heading, no overlap.
  await page.goto('/?tab=admin_learning');
  await settlePage(page);
  const learning = page.locator('[data-testid="admin-learning-page"]');
  await expect(learning).toBeVisible();
  await expect(learning.getByRole('heading', { name: 'Aerial Learning', exact: true, level: 1 })).toBeVisible();
  await expect(learning.getByRole('tab', { name: /Overview/ })).toBeVisible();
  await expect(learning.getByRole('tab', { name: /Typology library/ })).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p11-admin-learning.png');
  if (phone) await expectPhoneTargets(page, 'Admin Learning', '[data-testid="admin-learning-page"]');

  // Inventory and automations inside LibraryHub.
  await page.goto('/?tab=inventory');
  await settlePage(page);
  const inventory = page.locator('[data-testid="coil-stock-surface"]');
  await expect(inventory).toBeVisible();
  await expect(inventory.getByRole('heading', { name: /Coil & Stock/ }).first()).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p11-inventory.png');
  if (phone) await expectPhoneTargets(page, 'Inventory and coils', '[data-testid="library-hub"]');

  await page.goto('/?tab=automations');
  await settlePage(page);
  const automations = page.locator('[data-testid="email-automations"]');
  await expect(automations).toBeVisible();
  await expect(automations.getByText('Automated Follow-Up Sequences', { exact: true })).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p11-automations.png');
  if (phone) await expectPhoneTargets(page, 'Automations', '[data-testid="library-hub"]');

  // Tool settings page: parameters kept.
  await page.goto('/?tab=settings');
  await settlePage(page);
  const settingsHome = page.locator('[data-testid="settings-home"]');
  await expect(settingsHome).toBeVisible();
  await settingsHome.getByRole('button', { name: /Quoting & pricing/ }).first().click();
  await settlePage(page);
  const detail = page.locator('[data-testid="settings-detail"]');
  await expect(detail).toBeVisible();
  await expect(detail.getByRole('heading', { name: 'Quoting & pricing', exact: true })).toBeVisible();
  await expect(detail.getByText('Default margin (%)')).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p11-settings-tool.png');
  if (phone) await expectPhoneTargets(page, 'Tool settings', '[data-testid="settings-page"]');

  // Overlay: New Enquiry opens with the shared sheet and closes on Escape.
  await page.goto('/');
  await settlePage(page);
  await page.getByRole('button', { name: phone ? /^New( job)?$/ : /New job/i }).first().click();
  await settlePage(page);
  const enquiry = page.locator('[role="dialog"]:visible').first();
  await expect(enquiry.getByRole('heading', { name: 'New Enquiry', exact: true })).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p11-new-enquiry-overlay.png');
  if (phone) await expectPhoneTargets(page, 'New Enquiry overlay', '[role="dialog"]');
  await page.keyboard.press('Escape');
  await expect(enquiry).toBeHidden();

  // Overlay: Crews sheet opens, fits, and closes on Escape.
  await page.goto('/?tab=admin');
  await settlePage(page);
  const team = page.locator('[data-testid="team-page"]');
  await expect(team).toBeVisible();
  await team.getByRole('button', { name: /Add crew|Manage crews/ }).click();
  await settlePage(page);
  const crews = page.locator('[role="dialog"][aria-label="Crews"]');
  await expect(crews).toBeVisible();
  await expect(crews.getByRole('heading', { name: 'Crews', exact: true })).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p11-crews-overlay.png');
  if (phone) await expectPhoneTargets(page, 'Crews overlay', '[role="dialog"][aria-label="Crews"]');
  await page.keyboard.press('Escape');
  await expect(crews).toBeHidden();
});



test('Phase 12 final audit: one header, 44px shell targets, light chrome and short-landscape designer height', async ({ page }, testInfo) => {
  test.setTimeout(300_000);
  const vp = testInfo.project.name;
  const phone = isPhone(vp);
  const shortLandscape = vp === '800x360' || vp === '640x360';
  await seedLocalFixture(page);
  await openRichJob(page);
  await page.waitForTimeout(900);

  // One app header and light shell chrome on the operation screen.
  await expect(page.locator('header[data-testid="app-topbar"]')).toHaveCount(1);
  const topbarColour = await page.locator('header[data-testid="app-topbar"]').evaluate((el) => {
    const cs = getComputedStyle(el);
    return { bg: cs.backgroundColor, color: cs.color };
  });
  const rgb = (value: string) => (value.match(/\d+/g) ?? []).slice(0, 3).map(Number);
  const lum = (value: string) => {
    const [r, g, b] = rgb(value);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  };
  expect(lum(topbarColour.bg), `[${vp}] header must be light shell chrome`).toBeGreaterThan(0.8);
  expect(lum(topbarColour.color), `[${vp}] header text must be dark ink`).toBeLessThan(0.35);
  // Shell chrome targets stay at least 44px on phone, landscape and desktop.
  const small = await page.evaluate(() => {
    const roots = Array.from(
      document.querySelectorAll<HTMLElement>(
        'header[data-testid="app-topbar"], nav[aria-label="Mobile navigation"], aside[aria-label="Primary tool rail"], [data-testid="flashing-designer-bar"], [data-testid="flashing-designer-header"], [data-testid="flashing-view-tabs"]'
      )
    );
    const out: { where: string; text: string; w: number; h: number }[] = [];
    for (const root of roots) {
      if (root.getClientRects().length === 0) continue;
      for (const el of Array.from(root.querySelectorAll<HTMLElement>('button, a[href], input, select, [role="button"], [role="tab"]'))) {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
        if (r.width === 0 || r.height === 0) continue;
        if ((el as HTMLButtonElement).disabled) continue;
        if (Math.min(r.width, r.height) < 43.5) {
          out.push({
            where: root.getAttribute('data-testid') || root.getAttribute('aria-label') || root.tagName,
            text: (el.innerText || el.getAttribute('aria-label') || el.getAttribute('placeholder') || '').trim().replace(/\s+/g, ' ').slice(0, 32),
            w: Math.round(r.width),
            h: Math.round(r.height)
          });
        }
      }
    }
    return out;
  });
  expect(small, `[${vp}] shell controls under 44px: ${JSON.stringify(small)}`).toEqual([]);

  // Flashing designer focus: dock hides on short landscape for the extra height.
  await selectJobTool(page, 'Flashings');
  await page.waitForTimeout(1200);
  const designerBar = page.locator('[data-testid="flashing-designer-bar"]');
  await expect(designerBar).toBeVisible();
  const dock = page.locator('nav[aria-label="Mobile navigation"]');
  if (phone) {
    await expect(dock).toHaveCount(0);
    const padding = await page.locator('[data-testid="app-workspace"]').evaluate((el) => getComputedStyle(el).paddingBottom);
    expect(parseFloat(padding) || 0, `[${vp}] hidden dock must not reserve bottom padding`).toBeLessThanOrEqual(1);
    const svg = page.locator('[data-testid="flashing-designer-root"] svg.w-full.h-full.touch-none').first();
    await expect(svg).toBeVisible();
    const height = await svg.evaluate((el) => el.getBoundingClientRect().height);
    expect(height, `[${vp}] focus drawing must get the recovered dock height`).toBeGreaterThanOrEqual(240);
  }
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p12-final-audit.png');
});

test('Phase 12 Flashing designer: drawing first on phone, landscape and desktop with an on-demand settings sheet', async ({ page }, testInfo) => {
  test.setTimeout(360_000);
  const phone = isPhone(testInfo.project.name);
  const vp = testInfo.project.name;
  await seedLocalFixture(page);
  await openRichJob(page);
  await selectJobTool(page, 'Flashings');
  await page.waitForTimeout(1400);

  const designer = page.locator('[data-testid="flashing-designer-root"]');
  await expect(designer).toBeVisible();
  // One compact designer bar: back, title, saved count, book, tune and Save.
  const bar = page.locator('[data-testid="flashing-designer-bar"]');
  await expect(bar).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Back to job', exact: true })).toBeVisible();
  await expect(bar.locator('[data-testid="flashing-designer-title"]')).toBeVisible();
  await expect(bar.locator('[data-testid="flashing-saved-count"]')).toContainText('0 Saved');
  await expect(bar.getByRole('button', { name: 'Flashing presets', exact: true })).toBeVisible();
  await expect(bar.getByRole('button', { name: 'Stages', exact: true })).toBeVisible();
  if (vp !== '1440x900') {
    await expect(bar.getByRole('button', { name: 'Open flashing settings', exact: true })).toBeVisible();
  }
  await expect(page.locator('nav[aria-label="Job stages"]')).toHaveCount(0);
  await expect(page.locator('[data-testid="topbar-location"]')).toHaveCount(0);
  if (phone) {
    await expect(page.locator('header[data-testid="app-topbar"]')).toHaveCount(0);
    await expect(page.locator('nav[aria-label="Mobile navigation"]')).toHaveCount(0);
    await expect(page.locator('[data-testid="flashing-designer-purpose"]')).toHaveCount(0);
  }

  const compact = vp !== '1440x900';
  if (compact) {
    // View switch and scale presets live in one compact menu instead of a second row.
    await expect(page.locator('[data-testid="flashing-view-tabs"]')).toHaveCount(0);
    const viewScaleButton = page.locator('[data-testid="flashing-view-scale-button"]').first();
    await expect(viewScaleButton).toBeVisible();
    await viewScaleButton.click();
    const viewMenu = page.locator('[data-testid="flashing-view-scale-menu"]');
    await expect(viewMenu).toBeVisible();
    for (const label of ['Field 2D', '3D Fold', 'Flat Blank', 'Advanced Draw', 'Fit', '1:2', '1:5', '1:10']) {
      await expect(viewMenu.getByRole('menuitem', { name: label, exact: true })).toBeVisible();
    }
    await viewScaleButton.click();
    await expect(viewMenu).toHaveCount(0);
  } else {
    // Desktop keeps the visible four-way view switch.
    const tabs = page.locator('[data-testid="flashing-view-tabs"]');
    await expect(tabs).toBeVisible();
    const tabLabels = ['Field 2D', '3D Fold', 'Flat Blank', 'Advanced Draw'];
    for (const label of tabLabels) {
      const btn = tabs.getByRole('button', { name: label, exact: true });
      await expect(btn).toBeVisible();
      const fit = await btn.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return { left: r.left, right: r.right, scrollWidth: el.scrollWidth, clientWidth: el.clientWidth };
      });
      expect(fit.left).toBeGreaterThanOrEqual(0);
      expect(fit.right).toBeLessThanOrEqual(page.viewportSize()!.width + 0.5);
      expect(fit.scrollWidth).toBeLessThanOrEqual(fit.clientWidth + 1);
    }
    const tabsOverflow = await tabs.evaluate((el) => el.scrollWidth - el.clientWidth);
    expect(tabsOverflow).toBeLessThanOrEqual(1);
  }

  // Drawing is visible without scrolling and owns the screen.
  const drawing = designer.locator('svg.w-full.h-full.touch-none').first();
  await expect(drawing).toBeVisible();
  const measure = await page.evaluate(() => {
    const svg = document.querySelector('[data-testid="flashing-designer-root"] svg.w-full.h-full.touch-none');
    if (!svg) return null;
    const r = svg.getBoundingClientRect();
    let top = r.top;
    let bottom = r.bottom;
    let left = r.left;
    let right = r.right;
    let node: Element | null = svg.parentElement;
    while (node) {
      const cs = getComputedStyle(node);
      if (/(hidden|clip|auto|scroll)/.test(cs.overflow + cs.overflowX + cs.overflowY)) {
        const pr = node.getBoundingClientRect();
        top = Math.max(top, pr.top);
        bottom = Math.min(bottom, pr.bottom);
        left = Math.max(left, pr.left);
        right = Math.min(right, pr.right);
      }
      node = node.parentElement;
    }
    top = Math.max(top, 0);
    left = Math.max(left, 0);
    bottom = Math.min(bottom, window.innerHeight);
    right = Math.min(right, window.innerWidth);
    const h = Math.max(0, bottom - top);
    const w = Math.max(0, right - left);
    const cx = left + w / 2;
    const cy = top + h / 2;
    const overlays = ['flashing-canvas-controls', 'flashing-scale-readout', 'flashing-zoom-pill', 'flashing-view-scale-menu'];
    const covering = overlays.filter((id) => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      if (!el) return false;
      const b = el.getBoundingClientRect();
      return cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom;
    });
    const hit = document.elementFromPoint(cx, cy) as HTMLElement | null;
    const overlayHit = Boolean(
      hit?.closest(
        '[data-testid="flashing-canvas-controls"], [data-testid="flashing-scale-readout"], [data-testid="flashing-zoom-pill"], [data-testid="flashing-view-scale-menu"]'
      )
    );
    return {
      x: Math.round(left),
      y: Math.round(top),
      w: Math.round(w),
      h: Math.round(h),
      share: h / window.innerHeight,
      area: Math.round(w * h),
      chromeAbove: Math.round(top),
      covering,
      overlayHit,
      centreInsideSvg: Boolean(hit && (hit === svg || svg.contains(hit)))
    };
  });
  expect(measure).not.toBeNull();
  const minHeight: Record<string, number> = {
    '360x800': 480,
    '360x640': 320,
    '800x360': 160,
    '640x360': 100,
    '1440x900': 600
  };
  expect(measure!.h).toBeGreaterThanOrEqual(minHeight[vp]);
  expect(measure!.chromeAbove).toBeLessThanOrEqual(vp === '1440x900' ? 220 : 200);
  if (phone) {
    // Phone focus must give the drawing at least 60% of the screen height on portrait sizes.
    expect(measure!.share, `${vp} canvas share of screen height`).toBeGreaterThanOrEqual(0.6);
  }
  // Nothing overlays the centre of the drawing.
  expect(measure!.covering, `${vp} overlays covering the canvas centre`).toEqual([]);
  expect(measure!.overlayHit, `${vp} centre hit an overlay control`).toBe(false);
  expect(measure!.centreInsideSvg, `${vp} canvas centre must sit on the drawing`).toBe(true);
  if (vp === '1440x900') {
    expect(measure!.w).toBeGreaterThanOrEqual(700);
  } else {
    expect(measure!.w).toBeGreaterThanOrEqual(page.viewportSize()!.width - 4);
  }

  // Drawing labels can be toggled with one tap and sit in corners when shown.
  if (compact) {
    const labelsToggle = page.locator('[data-testid="flashing-labels-toggle"]').first();
    await expect(labelsToggle).toBeVisible();
    const labelsBefore = await drawing.locator('text').filter({ hasText: /150 mm|Safety|135 °/ }).count();
    expect(labelsBefore).toBeGreaterThan(0);
    await labelsToggle.click();
    await expect(drawing.locator('text').filter({ hasText: /150 mm|Safety|135 °/ })).toHaveCount(0);
    await labelsToggle.click();
    // Help text lives behind the ? button and opens a short sheet.
    await page.locator('[data-testid="flashing-help-button"]').first().click();
    const helpSheet = page.locator('[data-testid="flashing-help-sheet"]');
    await expect(helpSheet).toBeVisible();
    await expect(helpSheet.locator('[data-testid="flashing-designer-purpose"]')).toContainText(/Flashing designer/i);
    if (phone) await expectPhoneTargets(page, 'Flashing designer help sheet', '[data-testid="flashing-help-sheet"]');
    await page.getByRole('button', { name: 'Close help', exact: true }).click();
    await expect(helpSheet).toHaveCount(0);
  }

  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p12-flashing-designer.png');
  if (phone) await expectPhoneTargets(page, 'Flashing designer closed', '[data-testid="flashing-surface"]');

  // Settings, templates and presets live in one sheet that opens and closes.
  const settingsButton = page.getByRole('button', { name: 'Open flashing settings', exact: true }).first();
  if (vp === '1440x900') {
    // Desktop keeps settings beside the drawing; the sheet button is not needed.
    const panel = page.locator('[data-testid="flashing-designer-panel"]');
    await expect(panel).toHaveCount(0);
    await expect(designer.getByText(/Paint face/i).first()).toBeVisible();
    await expect(designer.getByRole('button', { name: 'All Presets', exact: true })).toBeVisible();
  } else {
    await expect(page.locator('[data-testid="flashing-designer-panel"]')).toHaveCount(0);
    await settingsButton.click();
    const panel = page.locator('[data-testid="flashing-designer-panel"]');
    await expect(panel).toBeVisible();
    await expect(panel.getByText('Flashing settings', { exact: true })).toBeVisible();
    await expect(panel.getByText(/Paint face/i).first()).toBeVisible();
    await expect(panel.getByRole('button', { name: 'All Presets', exact: true })).toBeVisible();
    await expect(panel.getByRole('button', { name: 'Outside', exact: true })).toBeVisible();
    await expect(panel.getByLabel('Sticks')).toBeVisible().catch(async () => {
      await expect(panel.getByText(/Sticks/i).first()).toBeVisible();
    });
    await hideTransientBadges(page);
    await expect(page).toHaveScreenshot('p12-flashing-designer-panel.png');
    if (phone) await expectPhoneTargets(page, 'Flashing designer settings sheet', '[data-testid="flashing-designer-panel"]');
    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    // Close by the header Setup button too.
    await settingsButton.click();
    await expect(panel).toBeVisible();
    await page.getByRole('button', { name: 'Close flashing settings', exact: true }).first().click();
    await expect(panel).toHaveCount(0);
  }

  // Stages and job actions sheet: all six stages stay one tap away.
  await page.getByRole('button', { name: 'Stages', exact: true }).first().click();
  const stagesSheet = page.locator('[role="dialog"][aria-label="Job stages and actions"]');
  await expect(stagesSheet).toBeVisible();
  for (const stage of ['Brief', 'Measure', 'Flashings', 'Order', 'Quote', 'Site']) {
    await expect(stagesSheet.getByRole('button', { name: stage, exact: true })).toBeVisible();
  }
  await expect(stagesSheet.getByRole('button', { name: /Model roof geometry/i })).toBeVisible();
  await hideTransientBadges(page);
  await expect(page).toHaveScreenshot('p12-flashing-stages.png');
  if (phone) await expectPhoneTargets(page, 'Flashing stages sheet', '[role="dialog"][aria-label="Job stages and actions"]');
  await page.keyboard.press('Escape');
  await expect(stagesSheet).toHaveCount(0);
});
