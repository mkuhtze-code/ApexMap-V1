/**
 * Pricing catalogue storage.
 *
 * The catalogue and the dynamic matrix are shared company data. They are cached
 * on the device for offline use and saved to Supabase for every staff member.
 * When no Supabase session exists the device copy is the only copy, and the
 * caller is told so.
 */

import { isSupabaseConfigured, supabase } from './supabase';
import { MasterPricingCatalogue } from '../types/crm';
import { readWallProfilesFromCatalogue, setActiveWallProfiles } from '../utils/wallProfileLibrary';

export const PRICING_CATALOGUE_STORAGE_KEY = 'archtech_pricing_catalogue';
export const PRICING_MATRIX_STORAGE_KEY = 'archtech_dynamic_pricing_matrix';
export const PRICING_CATALOGUE_EVENT = 'archtech-pricing-catalogue-updated';
export const PRICING_ROW_ID = 'default';

export type PricingSource = 'supabase' | 'local';

export type PricingLoadStatus =
  | 'local'
  | 'ok'
  | 'missing_table'
  | 'missing_row'
  | 'empty'
  | 'error';

export interface PricingState {
  catalogue: MasterPricingCatalogue | null;
  matrix: Record<string, unknown> | null;
  source: PricingSource;
  status: PricingLoadStatus;
  error?: string;
}

function isMissingTableError(message: string): boolean {
  return /relation .*pricing_catalogue.* does not exist|could not find the table .*pricing_catalogue|schema cache.*pricing_catalogue|pricing_catalogue.*schema cache|42p01/i.test(
    message || ''
  );
}

function safeParse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

export function readCachedCatalogue(fallback: MasterPricingCatalogue): MasterPricingCatalogue {
  if (typeof localStorage === 'undefined') return fallback;
  // A cached copy with an empty price book is kept empty: the price book stop
  // must show, never the built-in placeholder list.
  const parsed = safeParse<MasterPricingCatalogue>(localStorage.getItem(PRICING_CATALOGUE_STORAGE_KEY));
  if (!parsed || !Array.isArray(parsed.profileMaterialPrices)) {
    setActiveWallProfiles(readWallProfilesFromCatalogue(fallback));
    return fallback;
  }
  const merged: MasterPricingCatalogue = {
    ...fallback,
    ...parsed,
    profileMaterialPrices: parsed.profileMaterialPrices,
    flashingGirthMatrix: Array.isArray(parsed.flashingGirthMatrix) ? parsed.flashingGirthMatrix : fallback.flashingGirthMatrix,
    labourMatrixRules: Array.isArray(parsed.labourMatrixRules) ? parsed.labourMatrixRules : fallback.labourMatrixRules,
    hardwareCatalogue: Array.isArray(parsed.hardwareCatalogue) ? parsed.hardwareCatalogue : fallback.hardwareCatalogue,
    priceBook: Array.isArray(parsed.priceBook) ? parsed.priceBook : fallback.priceBook
  };
  setActiveWallProfiles(readWallProfilesFromCatalogue(merged));
  return merged;
}

export function writeCachedCatalogue(catalogue: MasterPricingCatalogue): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(PRICING_CATALOGUE_STORAGE_KEY, JSON.stringify(catalogue));
    } catch {
      // Storage quota: the company copy is still saved below.
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(PRICING_CATALOGUE_EVENT, { detail: catalogue }));
    } catch {
      // Ignore environments without CustomEvent.
    }
  }
}

export function readCachedMatrix(): Record<string, unknown> | null {
  if (typeof localStorage === 'undefined') return null;
  return safeParse<Record<string, unknown>>(localStorage.getItem(PRICING_MATRIX_STORAGE_KEY));
}

export function writeCachedMatrix(matrix: Record<string, unknown>): void {
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(PRICING_MATRIX_STORAGE_KEY, JSON.stringify(matrix));
    } catch {
      // Ignore storage quota errors.
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new Event('archtech_matrix_updated'));
    } catch {
      // Ignore.
    }
  }
}

async function hasSession(): Promise<boolean> {
  if (!isSupabaseConfigured || !supabase) return false;
  try {
    const { data } = await supabase.auth.getSession();
    return Boolean(data.session);
  } catch {
    return false;
  }
}

export async function loadPricingState(): Promise<PricingState> {
  const localMatrix = readCachedMatrix();
  if (!isSupabaseConfigured || !supabase || !(await hasSession())) {
    return { catalogue: null, matrix: localMatrix, source: 'local', status: 'local' };
  }

  try {
    const { data, error } = await supabase
      .from('pricing_catalogue')
      .select('catalogue, matrix, updated_at')
      .eq('id', PRICING_ROW_ID)
      .maybeSingle();

    if (error) {
      const missingTable = isMissingTableError(error.message || '');
      return {
        catalogue: null,
        matrix: localMatrix,
        source: 'local',
        status: missingTable ? 'missing_table' : 'error',
        error: error.message
      };
    }
    if (!data) {
      return { catalogue: null, matrix: localMatrix, source: 'local', status: 'missing_row' };
    }

    const catalogue = data.catalogue as MasterPricingCatalogue | null;
    const matrix = (data.matrix as Record<string, unknown> | null) ?? null;
    if (catalogue && !Array.isArray(catalogue.profileMaterialPrices)) {
      return {
        catalogue: null,
        matrix: localMatrix,
        source: 'local',
        status: 'error',
        error: 'The company pricing catalogue is not readable.'
      };
    }
    const priceBookEmpty =
      !catalogue || !Array.isArray(catalogue.priceBook) || catalogue.priceBook.length === 0;
    return {
      catalogue: catalogue ?? null,
      matrix: matrix ?? localMatrix,
      source: 'supabase',
      status: priceBookEmpty ? 'empty' : 'ok'
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to load the company pricing catalogue.';
    const missingTable = isMissingTableError(message);
    return {
      catalogue: null,
      matrix: localMatrix,
      source: 'local',
      status: missingTable ? 'missing_table' : 'error',
      error: message
    };
  }
}

async function upsertPricing(payload: Record<string, unknown>): Promise<{ ok: boolean; error?: string }> {
  if (!supabase) return { ok: false, error: 'Supabase is not configured.' };
  const { error } = await supabase
    .from('pricing_catalogue')
    .upsert({ id: PRICING_ROW_ID, ...payload }, { onConflict: 'id' });
  return error ? { ok: false, error: error.message } : { ok: true };
}

let syncTimer: ReturnType<typeof setTimeout> | null = null;
let pendingCatalogue: MasterPricingCatalogue | null = null;
let pendingMatrix: Record<string, unknown> | null = null;

async function flushPricingSync(): Promise<void> {
  const catalogue = pendingCatalogue;
  const matrix = pendingMatrix;
  pendingCatalogue = null;
  pendingMatrix = null;
  if (!catalogue && !matrix) return;
  if (!(await hasSession())) return;
  if (catalogue) await upsertPricing({ catalogue });
  if (matrix) await upsertPricing({ matrix });
}

/**
 * Queue a save of the catalogue and/or matrix to the company copy.
 * Device storage is written by the caller; this only handles the shared copy.
 */
export function schedulePricingSync(payload: {
  catalogue?: MasterPricingCatalogue;
  matrix?: Record<string, unknown>;
}): void {
  if (payload.catalogue) pendingCatalogue = payload.catalogue;
  if (payload.matrix) pendingMatrix = payload.matrix;
  if (syncTimer) clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    syncTimer = null;
    void flushPricingSync();
  }, 900);
}

/** Save immediately, for the explicit "save" actions. */
export async function savePricingNow(payload: {
  catalogue?: MasterPricingCatalogue;
  matrix?: Record<string, unknown>;
}): Promise<{ ok: boolean; source: PricingSource; error?: string }> {
  if (!isSupabaseConfigured || !supabase || !(await hasSession())) {
    return { ok: true, source: 'local' };
  }
  try {
    if (payload.catalogue) {
      writeCachedCatalogue(payload.catalogue);
      const res = await upsertPricing({ catalogue: payload.catalogue });
      if (!res.ok) return { ok: true, source: 'local', error: `Saved on this device only. The company copy was not updated: ${res.error}` };
    }
    if (payload.matrix) {
      writeCachedMatrix(payload.matrix);
      const res = await upsertPricing({ matrix: payload.matrix });
      if (!res.ok) return { ok: true, source: 'local', error: `Saved on this device only. The company copy was not updated: ${res.error}` };
    }
    return { ok: true, source: 'supabase' };
  } catch (err) {
    return {
      ok: true,
      source: 'local',
      error: err instanceof Error
        ? `Saved on this device only. The company copy was not updated: ${err.message}`
        : 'Saved on this device only. The company copy was not updated.'
    };
  }
}
