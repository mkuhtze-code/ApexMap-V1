import type {
  AerialGoldLabel,
  RegionOutlineCacheRecord,
  SuburbProfile,
  TrainingRegion,
  TypologyRegionLink,
  TypologyTemplate
} from '../linzAerial/learningTypes';
import type { LinzOutlineFeature } from '../linzAerial/types';
import {
  buildRegionOutlineCacheRecords,
  computeSuburbProfileFromOutlines
} from '../linzAerial/learningEngine';

const KEYS = {
  regions: 'archtech_learning_regions_v1',
  profiles: 'archtech_learning_profiles_v1',
  outlineCache: 'archtech_learning_outline_cache_v1',
  typologies: 'archtech_learning_typologies_v1',
  regionLinks: 'archtech_learning_typology_links_v1',
  goldLabels: 'archtech_learning_gold_labels_v1'
};

export interface AerialLearningWorkspaceState {
  regions: TrainingRegion[];
  profiles: SuburbProfile[];
  outlineCacheByRegion: Record<string, RegionOutlineCacheRecord[]>;
  typologies: TypologyTemplate[];
  regionLinks: TypologyRegionLink[];
  goldLabels: AerialGoldLabel[];
}

export const DEFAULT_TYPOLOGY_LIBRARY: TypologyTemplate[] = [
  {
    id: 'typ-simple-gable-suburban',
    name: 'Simple Gable Suburban',
    footprintClass: 'rect',
    defaultPitchDeg: 22.5,
    seedTypology: 'gable',
    regionTags: ['suburban', 're-roof', 'weatherboard'],
    era: '1950s–1980s',
    notes: 'Classic rectangular long-run or corrugate duo-pitch suburban roof.',
    isActive: true,
    createdAt: '2026-01-15T00:00:00.000Z',
    updatedAt: '2026-01-15T00:00:00.000Z'
  },
  {
    id: 'typ-full-hip-brick',
    name: 'Full Hip Brick & Tile',
    footprintClass: 'rect',
    defaultPitchDeg: 22.5,
    seedTypology: 'hipped',
    regionTags: ['brick-and-tile', 're-roof', 'suburban'],
    era: '1970s–2000s',
    notes: 'Eaves on all sides; common decramastic / concrete tile to long-run conversion.',
    isActive: true,
    createdAt: '2026-01-15T00:00:00.000Z',
    updatedAt: '2026-01-15T00:00:00.000Z'
  },
  {
    id: 'typ-l-hip-90s',
    name: 'L-Hip 1990s Suburban',
    footprintClass: 'L',
    defaultPitchDeg: 22.5,
    seedTypology: 'l_shape_hip',
    regionTags: ['l-wing', 'internal-valley', 're-roof'],
    era: '1990s–2000s',
    notes: 'L-shaped main footprint with attached wing and internal hip/valley junction.',
    isActive: true,
    createdAt: '2026-01-15T00:00:00.000Z',
    updatedAt: '2026-01-15T00:00:00.000Z'
  },
  {
    id: 'typ-l-gable-wing',
    name: 'L-Shape Gable Wing',
    footprintClass: 'L',
    defaultPitchDeg: 22.5,
    seedTypology: 'l_shape_gable',
    regionTags: ['barge-ends', 'villa', 'contemporary'],
    era: '1980s–Present',
    notes: 'Two intersecting gable wings with gable end barges and central valley.',
    isActive: true,
    createdAt: '2026-01-15T00:00:00.000Z',
    updatedAt: '2026-01-15T00:00:00.000Z'
  },
  {
    id: 'typ-t-shape-villa',
    name: 'T-Shape Villa / Character',
    footprintClass: 'T',
    defaultPitchDeg: 25,
    seedTypology: 't_shape',
    regionTags: ['heritage', 'inner-suburb', 'corrugate'],
    era: '1900s–1940s',
    notes: 'Projecting front gable + rear wing ridges and valleys (conservative 25° default unless region specifies steeper).',
    isActive: true,
    createdAt: '2026-01-15T00:00:00.000Z',
    updatedAt: '2026-01-15T00:00:00.000Z'
  },
  {
    id: 'typ-mono-skillion',
    name: 'Mono-Pitch Contemporary',
    footprintClass: 'rect',
    defaultPitchDeg: 5,
    seedTypology: 'mono',
    regionTags: ['architectural', 'trapezoidal', 'standing-seam'],
    era: '2010s–Present',
    notes: 'Low-slope single skillion plane; confirm high apron vs low eave direction.',
    isActive: true,
    createdAt: '2026-01-15T00:00:00.000Z',
    updatedAt: '2026-01-15T00:00:00.000Z'
  }
];

function safeReadJson<T>(key: string, fallback: T): T {
  if (typeof localStorage === 'undefined') return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore storage quota overflow cleanly
  }
}

export function makeLearningId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

export function loadAerialLearningWorkspace(): AerialLearningWorkspaceState {
  const regions = safeReadJson<TrainingRegion[]>(KEYS.regions, []);
  const profiles = safeReadJson<SuburbProfile[]>(KEYS.profiles, []);
  const outlineCacheByRegion = safeReadJson<Record<string, RegionOutlineCacheRecord[]>>(
    KEYS.outlineCache,
    {}
  );
  const storedTypologies = safeReadJson<TypologyTemplate[] | null>(KEYS.typologies, null);
  let typologies =
    Array.isArray(storedTypologies) && storedTypologies.length > 0
      ? storedTypologies
      : DEFAULT_TYPOLOGY_LIBRARY;

  // Gently update unedited legacy 30° T-villa seed to conservative 25° default
  if (Array.isArray(storedTypologies) && storedTypologies.length > 0) {
    let migrated = false;
    typologies = storedTypologies.map((tpl) => {
      if (
        tpl.id === 'typ-t-shape-villa' &&
        tpl.updatedAt === '2026-01-15T00:00:00.000Z' &&
        tpl.defaultPitchDeg === 30
      ) {
        migrated = true;
        return {
          ...tpl,
          defaultPitchDeg: 25,
          updatedAt: '2026-03-01T00:00:00.000Z'
        };
      }
      return tpl;
    });
    if (migrated) safeWriteJson(KEYS.typologies, typologies);
  } else {
    safeWriteJson(KEYS.typologies, typologies);
  }

  const regionLinks = safeReadJson<TypologyRegionLink[]>(KEYS.regionLinks, []);
  const goldLabels = safeReadJson<AerialGoldLabel[]>(KEYS.goldLabels, []);

  return {
    regions,
    profiles,
    outlineCacheByRegion,
    typologies,
    regionLinks,
    goldLabels
  };
}

export function saveRegions(regions: TrainingRegion[]): TrainingRegion[] {
  safeWriteJson(KEYS.regions, regions);
  return regions;
}

export function saveProfiles(profiles: SuburbProfile[]): SuburbProfile[] {
  safeWriteJson(KEYS.profiles, profiles);
  return profiles;
}

export function saveOutlineCacheByRegion(
  cache: Record<string, RegionOutlineCacheRecord[]>
): Record<string, RegionOutlineCacheRecord[]> {
  // Trim outline coordinate precision to keep localStorage footprint compact
  const compact: Record<string, RegionOutlineCacheRecord[]> = {};
  for (const [regionId, list] of Object.entries(cache)) {
    compact[regionId] = list.slice(0, 450).map((rec) => ({
      ...rec,
      feature: {
        ...rec.feature,
        ringsLatLng: rec.feature.ringsLatLng.map((ring) =>
          ring.map((pt) => ({
            lat: +pt.lat.toFixed(7),
            lng: +pt.lng.toFixed(7)
          }))
        )
      }
    }));
  }
  safeWriteJson(KEYS.outlineCache, compact);
  return compact;
}

export function saveTypologyLibrary(typologies: TypologyTemplate[]): TypologyTemplate[] {
  safeWriteJson(KEYS.typologies, typologies);
  return typologies;
}

export function saveTypologyRegionLinks(links: TypologyRegionLink[]): TypologyRegionLink[] {
  safeWriteJson(KEYS.regionLinks, links);
  return links;
}

export function saveGoldLabels(labels: AerialGoldLabel[]): AerialGoldLabel[] {
  safeWriteJson(KEYS.goldLabels, labels);
  return labels;
}

/**
 * Applies ingested LINZ outlines to a region's cache and recomputes its SuburbProfile.
 */
export function applyIngestedOutlinesToWorkspace(params: {
  state: AerialLearningWorkspaceState;
  regionId: string;
  outlines: LinzOutlineFeature[];
}): AerialLearningWorkspaceState {
  const { state, regionId, outlines } = params;
  const now = new Date().toISOString();
  const cacheRecords = buildRegionOutlineCacheRecords(regionId, outlines, now);
  const existingProfile = state.profiles.find((p) => p.regionId === regionId) || null;
  const recomputedProfile = computeSuburbProfileFromOutlines({
    regionId,
    outlines,
    previousProfile: existingProfile
  });

  const nextCache = saveOutlineCacheByRegion({
    ...state.outlineCacheByRegion,
    [regionId]: cacheRecords
  });

  const nextProfiles = saveProfiles([
    recomputedProfile,
    ...state.profiles.filter((p) => p.regionId !== regionId)
  ]);

  const nextRegions = saveRegions(
    state.regions.map((r) =>
      r.id === regionId
        ? {
            ...r,
            status: r.status === 'draft' && cacheRecords.length > 0 ? 'ready' : r.status,
            lastIngestAt: now,
            outlineCount: cacheRecords.length,
            profileVersion: recomputedProfile.profileVersion,
            updatedAt: now
          }
        : r
    )
  );

  return {
    ...state,
    regions: nextRegions,
    profiles: nextProfiles,
    outlineCacheByRegion: nextCache
  };
}
