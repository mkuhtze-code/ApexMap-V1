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

/** Select a job stage from the desktop rail or the phone More sheet. */
async function selectJobTool(page: Page, label: string): Promise<void> {
  const mobileNav = page.locator('nav[aria-label="Mobile navigation"]');
  if (await mobileNav.isVisible().catch(() => false)) {
    if (label === 'Measure' || label === 'Quote') {
      await mobileNav.getByRole('button', { name: label, exact: true }).click();
      await settlePage(page);
      return;
    }
    await mobileNav.getByRole('button', { name: /^More/ }).click();
    await settlePage(page);
    const dialog = page.locator('[role="dialog"]').last();
    await dialog.getByRole('button', { name: label, exact: true }).first().click();
    await settlePage(page);
    if (await dialog.isVisible().catch(() => false)) {
      await page.keyboard.press('Escape');
      await settlePage(page);
    }
    return;
  }
  const rail = page.locator('aside[aria-label="Primary tool rail"]');
  if (label === 'Job Brief') {
    // Desktop opens the brief as the job's default stage. Set the last stage
    // for the rich fixture job, then reopen it from Field.
    await page.evaluate(() => {
      localStorage.setItem(
        'archtech_job_last_stage_v1',
        JSON.stringify({ 'proj-1': 'site_context' })
      );
    });
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await settlePage(page);
    await openRichJob(page);
    return;
  }
  await rail.getByRole('button', { name: label, exact: true }).click();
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
async function assertShellChrome(page: Page, phone: boolean, screen: string): Promise<void> {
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
  expect(metrics.topbarVisible, `${label} AppTopBar must be visible`).toBe(true);
  expect(metrics.topbarHeight, `${label} AppTopBar must keep a 44px+ touch row`).toBeGreaterThanOrEqual(44);
  expect(metrics.workspaceTop, `${label} content starts under the top bar`).toBeGreaterThanOrEqual(
    metrics.topbarBottom - 1
  );

  if (phone) {
    expect(metrics.railVisible, `${label} phone must not show the desktop rail`).toBe(false);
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
      await assertShellChrome(page, phone, screen);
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
    await clickNav(page, 'Measure');
    await page.waitForTimeout(900);
    await capture(page, 'measure');
    await audit('measure');

    // Quote inside the empty-data job
    await clickNav(page, 'Quote');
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
