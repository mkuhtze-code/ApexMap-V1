import type { OffcutConfig, OffcutPriority, OffcutSiteOverride } from '../../types/offcutPlan';
import { DEFAULT_OFFCUT_CONFIG, normalizeOffcutConfig } from './config';

const COMPANY_SETTINGS_STORAGE_KEY = 'archtech_company_settings_v1';

/**
 * Read the offcut block from the cached company settings.
 * Pure and safe in tests: no storage means the safe defaults.
 */
export function getCachedOffcutConfig(): OffcutConfig {
  try {
    if (typeof localStorage !== 'undefined') {
      const raw = localStorage.getItem(COMPANY_SETTINGS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as { toolSettings?: { offcut?: unknown } };
        return normalizeOffcutConfig(parsed?.toolSettings?.offcut ?? DEFAULT_OFFCUT_CONFIG);
      }
    }
  } catch {
    // Fall through to defaults if storage is blocked or corrupt.
  }
  return normalizeOffcutConfig(DEFAULT_OFFCUT_CONFIG);
}

/**
 * Resolve the priority for one plan. Company settings give the default; a
 * per-job site override can change it. A site-first choice must leave a plain
 * reason so the plan can record why it did not use the offcuts-first order.
 */
export function resolveOffcutPriority(
  config: OffcutConfig,
  siteOverride?: OffcutSiteOverride
): { priority: OffcutPriority; reason?: string } {
  const priority = siteOverride?.priority ?? config.priority ?? DEFAULT_OFFCUT_CONFIG.priority;
  if (priority !== 'site_first') return { priority };
  const reason = siteOverride?.reason?.trim();
  return {
    priority,
    reason: reason || 'Site conditions override the default offcuts-first order.'
  };
}

/** Pick one job's saved site override without carrying another job's choice across. */
export function resolveJobSiteOverride(input: {
  snapshotOverride?: OffcutSiteOverride;
  storedOverride?: OffcutSiteOverride;
  projectOverride?: OffcutSiteOverride;
}): OffcutSiteOverride | undefined {
  const override = input.snapshotOverride ?? input.storedOverride ?? input.projectOverride;
  return override ? { ...override } : undefined;
}
