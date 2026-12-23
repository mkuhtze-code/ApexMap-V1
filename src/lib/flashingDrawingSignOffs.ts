/**
 * Shared flashing drawing sign-off store.
 *
 * Reads the shared `flashing_drawing_signoffs` table first. If the table is
 * missing, reads the browser copy so the screen still works and can warn that
 * sign-off is only on this device. Writes always keep the browser copy, then
 * upsert the shared row. A failed table write never loses the local sign-off.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FlashingProfile } from '../types/crm';
import type {
  Database,
  FlashingDrawingSignOffInsert,
  FlashingDrawingSignOffRow
} from '../types/database';
import {
  loadFlashingDrawingSignOffs,
  recordFlashingDrawingDecision,
  saveFlashingDrawingSignOffs,
  type FlashingDrawingDecision,
  type FlashingDrawingSignOff,
  type FlashingDrawingSignOffMap
} from '../utils/flashingDrawings';

export const FLASHING_DRAWING_SIGNOFFS_TABLE = 'flashing_drawing_signoffs';

type SignOffClient = SupabaseClient<Database> | null | undefined;

export interface LoadFlashingDrawingSignOffsResult {
  signOffs: FlashingDrawingSignOffMap;
  /** Where the newest state came from. */
  source: 'table' | 'browser' | 'empty';
  tableAvailable: boolean;
  /** Browser sign-offs that are not in the shared table yet. */
  localOnlyProfileIds: string[];
  error?: string;
}

export interface SaveFlashingDrawingSignOffResult {
  signOffs: FlashingDrawingSignOffMap;
  signOff: FlashingDrawingSignOff;
  savedToBrowser: boolean;
  savedToTable: boolean;
  tableAvailable: boolean;
  error?: string;
}

export type BrowserStorage = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
};

function rowToSignOff(row: FlashingDrawingSignOffRow): FlashingDrawingSignOff | null {
  if (row.state !== 'approved' && row.state !== 'rejected') return null;
  const presetId = String(row.preset_id || '').trim();
  if (!presetId) return null;
  return {
    profileId: presetId,
    status: row.state,
    comment: typeof row.comment === 'string' ? row.comment : '',
    reviewedBy: typeof row.signed_off_by === 'string' ? row.signed_off_by : '',
    reviewedAt: typeof row.signed_off_at === 'string' ? row.signed_off_at : '',
    geometrySignature: typeof row.geometry_fingerprint === 'string' ? row.geometry_fingerprint : ''
  };
}

export function signOffToRow(
  profileId: string,
  signOff: FlashingDrawingSignOff
): FlashingDrawingSignOffInsert {
  return {
    preset_id: profileId,
    state: signOff.status,
    comment: signOff.comment || '',
    signed_off_by: signOff.reviewedBy || '',
    signed_off_at: signOff.reviewedAt || null,
    geometry_fingerprint: signOff.geometrySignature || ''
  };
}

/** Read shared table rows first, then merge any browser-only sign-offs. */
export async function loadSharedFlashingDrawingSignOffs(
  client: SignOffClient,
  storage?: BrowserStorage | null
): Promise<LoadFlashingDrawingSignOffsResult> {
  const browserSignOffs = loadFlashingDrawingSignOffs(storage ?? undefined);

  if (!client) {
    const hasBrowser = Object.keys(browserSignOffs).length > 0;
    return {
      signOffs: browserSignOffs,
      source: hasBrowser ? 'browser' : 'empty',
      tableAvailable: false,
      localOnlyProfileIds: Object.keys(browserSignOffs)
    };
  }

  let tableAvailable = false;
  let tableSignOffs: FlashingDrawingSignOffMap = {};
  let errorMessage: string | undefined;
  try {
    const loose = client as unknown as { from: (table: string) => any };
    const { data, error } = await loose
      .from(FLASHING_DRAWING_SIGNOFFS_TABLE)
      .select('*');
    if (error) {
      errorMessage = error.message || 'The shared sign-off table could not be read.';
    } else {
      tableAvailable = true;
      const rows = Array.isArray(data) ? (data as FlashingDrawingSignOffRow[]) : [];
      for (const row of rows) {
        const mapped = rowToSignOff(row);
        if (mapped) tableSignOffs[mapped.profileId] = mapped;
      }
    }
  } catch (error) {
    errorMessage = error instanceof Error ? error.message : 'The shared sign-off table could not be read.';
  }

  if (!tableAvailable) {
    const hasBrowser = Object.keys(browserSignOffs).length > 0;
    return {
      signOffs: browserSignOffs,
      source: hasBrowser ? 'browser' : 'empty',
      tableAvailable: false,
      localOnlyProfileIds: Object.keys(browserSignOffs),
      error: errorMessage
    };
  }

  const localOnlyProfileIds = Object.keys(browserSignOffs).filter(
    (profileId) => !tableSignOffs[profileId]
  );
  // Shared rows win for the same preset. Keep browser-only records visible so
  // a sign-off made before the table existed is never lost silently.
  const signOffs: FlashingDrawingSignOffMap = {
    ...browserSignOffs,
    ...tableSignOffs
  };
  return {
    signOffs,
    source: 'table',
    tableAvailable: true,
    localOnlyProfileIds,
    error: errorMessage
  };
}

/** Save one approve/reject decision to the browser and the shared table. */
export async function saveSharedFlashingDrawingDecision(
  client: SignOffClient,
  profile: FlashingProfile,
  currentSignOffs: FlashingDrawingSignOffMap,
  decision: FlashingDrawingDecision,
  storage?: BrowserStorage | null
): Promise<SaveFlashingDrawingSignOffResult> {
  const nextSignOffs = recordFlashingDrawingDecision(profile, currentSignOffs, decision);
  const signOff = nextSignOffs[profile.id];
  const savedToBrowser = saveFlashingDrawingSignOffs(nextSignOffs, storage ?? undefined);

  if (!client) {
    return {
      signOffs: nextSignOffs,
      signOff,
      savedToBrowser,
      savedToTable: false,
      tableAvailable: false,
      error: 'The shared sign-off table is not connected. This sign-off is only on this device.'
    };
  }

  try {
    const loose = client as unknown as { from: (table: string) => any };
    const { error } = await loose
      .from(FLASHING_DRAWING_SIGNOFFS_TABLE)
      .upsert(signOffToRow(profile.id, signOff), { onConflict: 'preset_id' });
    if (error) {
      return {
        signOffs: nextSignOffs,
        signOff,
        savedToBrowser,
        savedToTable: false,
        tableAvailable: false,
        error: `${
          error.message || 'The shared sign-off table could not be written.'
        } This sign-off is only on this device.`
      };
    }
    return {
      signOffs: nextSignOffs,
      signOff,
      savedToBrowser,
      savedToTable: true,
      tableAvailable: true
    };
  } catch (error) {
    return {
      signOffs: nextSignOffs,
      signOff,
      savedToBrowser,
      savedToTable: false,
      tableAvailable: false,
      error:
        error instanceof Error
          ? error.message
          : 'The shared sign-off table could not be written. This sign-off is only on this device.'
    };
  }
}
