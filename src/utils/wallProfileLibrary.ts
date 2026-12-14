/**
 * Wall profile library.
 *
 * The library is company data. It is stored inside the shared pricing
 * catalogue row (new optional `wallProfiles` field), so there is no database
 * migration. A device copy in localStorage keeps the app working offline and
 * makes the 3D builder and take-off agree without prop plumbing.
 */

import type { MasterPricingCatalogue } from '../types/crm';
import type { WallFacet } from '../types/exactRoofing';
import {
  createDefaultWallProfiles,
  DEFAULT_WALL_PROFILE_ID,
  normaliseWallProfile,
  type WallProfile
} from '../types/wallProfiles';

export const WALL_PROFILE_STORAGE_KEY = 'archtech_wall_profile_library';
export const WALL_PROFILE_EVENT = 'archtech-wall-profiles-updated';

let activeProfiles: WallProfile[] | null = null;

function safeParse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

/** Profiles stored in the shared catalogue, with fallback to the NZ starters. */
export function readWallProfilesFromCatalogue(
  catalogue?: Pick<MasterPricingCatalogue, 'wallProfiles'> | null
): WallProfile[] {
  const list = catalogue?.wallProfiles;
  if (Array.isArray(list) && list.length > 0) {
    return list.map((p) => normaliseWallProfile(p));
  }
  return createDefaultWallProfiles();
}

export function readCachedWallProfiles(): WallProfile[] {
  if (typeof localStorage === 'undefined') return createDefaultWallProfiles();
  const parsed = safeParse<WallProfile[]>(localStorage.getItem(WALL_PROFILE_STORAGE_KEY));
  if (!Array.isArray(parsed) || parsed.length === 0) return createDefaultWallProfiles();
  return parsed.map((p) => normaliseWallProfile(p));
}

export function writeCachedWallProfiles(profiles: WallProfile[]): void {
  const clean = profiles.map((p) => normaliseWallProfile(p));
  activeProfiles = clean;
  if (typeof localStorage !== 'undefined') {
    try {
      localStorage.setItem(WALL_PROFILE_STORAGE_KEY, JSON.stringify(clean));
    } catch {
      // Device quota: the shared catalogue copy still saves.
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.dispatchEvent(new CustomEvent(WALL_PROFILE_EVENT, { detail: clean }));
    } catch {
      // Ignore environments without CustomEvent.
    }
  }
}

/** Sets the profiles that the 3D wall builder and take-off resolve against. */
export function setActiveWallProfiles(profiles: WallProfile[]): void {
  activeProfiles = (profiles.length > 0 ? profiles : createDefaultWallProfiles()).map((p) =>
    normaliseWallProfile(p)
  );
}

export function getActiveWallProfiles(): WallProfile[] {
  if (activeProfiles && activeProfiles.length > 0) return activeProfiles;
  activeProfiles = readCachedWallProfiles();
  return activeProfiles;
}

export function resolveWallProfile(
  profileId?: string | null,
  profiles?: WallProfile[]
): WallProfile {
  const list = profiles && profiles.length > 0 ? profiles : getActiveWallProfiles();
  const wanted = String(profileId || '').trim();
  if (wanted) {
    const hit = list.find((p) => p.id === wanted) || list.find((p) => p.name === wanted);
    if (hit) return hit;
  }
  return (
    list.find((p) => p.id === DEFAULT_WALL_PROFILE_ID) ||
    list.find((p) => p.category === 'horizontal_weatherboard') ||
    list[0] ||
    createDefaultWallProfiles()[0]
  );
}

/** The profile a wall face uses. Roof-only jobs fall back to weatherboards. */
export function resolveWallProfileForFacet(
  facet: Pick<WallFacet, 'profileId' | 'claddingType'>,
  profiles?: WallProfile[]
): WallProfile {
  const list = profiles && profiles.length > 0 ? profiles : getActiveWallProfiles();
  if (facet.profileId) {
    const hit = list.find((p) => p.id === facet.profileId);
    if (hit) return hit;
  }
  // No profile chosen: keep the legacy cladding type result for old jobs.
  if (facet.claddingType && facet.claddingType !== 'none' && facet.claddingType !== 'weatherboard') {
    const sameType = list.find((p) => p.claddingType === facet.claddingType && !p.isSample);
    if (sameType) return sameType;
  }
  return resolveWallProfile(null, list);
}

/** Merge imported profiles into the library. Same name updates the existing row. */
export function mergeWallProfilesIntoLibrary(
  existing: WallProfile[],
  incoming: WallProfile[]
): { profiles: WallProfile[]; added: number; updated: number } {
  const next = existing.map((p) => ({ ...p }));
  let added = 0;
  let updated = 0;
  incoming.forEach((raw) => {
    const inc = normaliseWallProfile(raw);
    const idx = next.findIndex(
      (p) => p.id === inc.id || p.name.toLowerCase() === inc.name.toLowerCase()
    );
    if (idx >= 0) {
      next[idx] = { ...inc, id: next[idx].id, updatedAt: new Date().toISOString() };
      updated += 1;
    } else {
      next.push({ ...inc, updatedAt: new Date().toISOString() });
      added += 1;
    }
  });
  return { profiles: next, added, updated };
}

export function upsertWallProfileToList(
  profiles: WallProfile[],
  profile: WallProfile
): WallProfile[] {
  const clean = normaliseWallProfile({ ...profile, updatedAt: new Date().toISOString() });
  const idx = profiles.findIndex((p) => p.id === clean.id);
  if (idx >= 0) return profiles.map((p, i) => (i === idx ? clean : p));
  return [...profiles, clean];
}

export function removeWallProfileFromList(
  profiles: WallProfile[],
  profileId: string
): WallProfile[] {
  if (profileId === DEFAULT_WALL_PROFILE_ID) return profiles;
  return profiles.filter((p) => p.id !== profileId);
}
