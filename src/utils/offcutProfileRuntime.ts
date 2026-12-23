/**
 * Applies a supplier library profile to the shared roof offcut engine.
 *
 * The profile is the source of truth for stock lengths, kerf, minimum keep
 * length and width, 180 degree turning, hidden fixing, back-lay and lay rule.
 * Company offcut settings remain the fallback for any missing value.
 */

import type { OffcutConfig, OffcutProfileRule } from '../types/offcutPlan';
import {
  DEFAULT_ROOF_PROFILE_IDS,
  createDefaultWallProfiles,
  type RoofProfileFamilyKey,
  type WallProfile
} from '../types/wallProfiles';
import { offcutProfileKeyForFamily } from './offcutPlan/config';

export interface RoofSheetSpecLike {
  coverWidth: number;
  maxLength: number;
  endLap: number;
  overhang: number;
  thickness?: number;
}

export function normaliseRoofFamily(family?: string | null): RoofProfileFamilyKey {
  const s = String(family || '').toLowerCase();
  if (s.includes('standing') || s.includes('seam') || s.includes('tray')) return 'standing_seam';
  if (s.includes('trapez') || s.includes('5rib') || s.includes('5-rib') || s.includes('6rib') || s.includes('trimdek')) {
    return 'trapezoidal';
  }
  return 'corrugate';
}

/**
 * Finds the active library profile for a job roof family.
 * An exact profile-name match wins, then the profile marked for that family.
 * Falls back to the built-in default roof profile so old catalogues still work.
 */
export function resolveRoofProfileForJob(
  family: string | null | undefined,
  profileName: string | null | undefined,
  profiles: WallProfile[]
): WallProfile {
  const key = normaliseRoofFamily(family);
  const wantedName = String(profileName || '').trim().toLowerCase();
  const usable = profiles.filter((p) => p.application === 'roof' || p.application === 'both');
  if (wantedName) {
    const byName = usable.find((p) => p.name.trim().toLowerCase() === wantedName);
    if (byName) return byName;
  }
  const byFamily = usable.find((p) => p.roofFamily === key);
  if (byFamily) return byFamily;
  const defaultId = DEFAULT_ROOF_PROFILE_IDS[key];
  return (
    profiles.find((p) => p.id === defaultId) ||
    createDefaultWallProfiles().find((p) => p.id === defaultId) ||
    createDefaultWallProfiles()[0]
  );
}

export function offcutRuleForProfile(profile: WallProfile): OffcutProfileRule {
  const hiddenFixing = profile.hiddenFixing === true;
  return {
    layRule: hiddenFixing ? 'hidden_fixing' : 'long_run',
    symmetric: profile.turn180Allowed === true,
    stockLengthsMm: [...(profile.stockLengthsMm || [])],
    backLayAllowed: hiddenFixing ? false : profile.backLayAllowed !== false,
    kerfMm: profile.kerfMm,
    minKeepLengthMm: profile.minKeepLengthMm,
    minKeepWidthMm: profile.minKeepWidthMm
  };
}

/** Injects the profile rule at the legacy family key and at the profile id. */
export function applyProfileToOffcutConfig(
  base: OffcutConfig,
  profile: WallProfile,
  family: string | null | undefined
): OffcutConfig {
  const familyKey = offcutProfileKeyForFamily(normaliseRoofFamily(family));
  const rule = offcutRuleForProfile(profile);
  const minKeepLengthMm = profile.minKeepLengthMm ?? base.minKeepLengthMm ?? base.minKeepMm;
  const minKeepWidthMm = profile.minKeepWidthMm ?? base.minKeepWidthMm ?? base.minKeepMm;
  return {
    ...base,
    kerfMm: profile.kerfMm ?? base.kerfMm,
    minKeepLengthMm,
    minKeepWidthMm,
    profiles: {
      ...base.profiles,
      [familyKey]: { ...(base.profiles[familyKey] || {}), ...rule },
      [profile.id]: { ...(base.profiles[profile.id] || {}), ...rule }
    }
  };
}

/** Sheet spec from the profile. Cover, stock length and end lap come from the library. */
export function applyProfileToSheetSpec<T extends RoofSheetSpecLike>(
  base: T,
  profile: WallProfile | undefined | null
): T {
  if (!profile) return base;
  const stock = (profile.stockLengthsMm || []).filter((n) => Number.isFinite(n) && n > 0);
  const maxStock = stock.length > 0 ? Math.max(...stock) : 0;
  return {
    ...base,
    coverWidth: profile.coverWidthMm > 0 ? profile.coverWidthMm / 1000 : base.coverWidth,
    maxLength: maxStock > 0 ? maxStock / 1000 : base.maxLength,
    endLap: profile.endLapMm >= 0 ? profile.endLapMm / 1000 : base.endLap
  };
}

/** Lay-rule summary shown on the Roof lay screen. */
export function describeProfileLayRule(profile: WallProfile | undefined | null): string {
  if (!profile) return 'No profile selected. Default lay rules apply.';
  if (profile.hiddenFixing || profile.layRule === 'hidden_fixing') {
    return 'Hidden fixing: first full sheet at one end, one direction, no back-lay, no 180° turn.';
  }
  const turn = profile.turn180Allowed ? '180° turn allowed.' : 'No 180° turn.';
  const back = profile.backLayAllowed === false ? 'No back-lay.' : 'Back-lay from a full sheet allowed.';
  return `Long-run: ${back} ${turn}`;
}
