import type { OffcutConfig } from '../../types/offcutPlan';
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
