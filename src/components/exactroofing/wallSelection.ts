import { useEffect, useSyncExternalStore } from 'react';

/**
 * One active wall across Wall Plan, Wall Elevation and wall profile views.
 * A tiny external store keeps the selected wall when the hub swaps views.
 * It never stores or changes geometry, dimensions or takeoff values.
 */
let selectedWallId: string | null = null;
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

export function getSelectedWallId(): string | null {
  return selectedWallId;
}

export function setSelectedWallId(facetId: string | null): void {
  if (selectedWallId === facetId) return;
  selectedWallId = facetId;
  emit();
}

export function subscribeWallSelection(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSelectedWallId(): string | null {
  return useSyncExternalStore(subscribeWallSelection, getSelectedWallId, getSelectedWallId);
}

/** Valid ids only; falls back to the stored wall, then the first wall. */
export function resolveActiveWallId(
  facets: Array<{ id: string }>,
  preferredId?: string | null
): string | null {
  const ids = new Set(facets.map((facet) => facet.id));
  if (preferredId && ids.has(preferredId)) return preferredId;
  if (selectedWallId && ids.has(selectedWallId)) return selectedWallId;
  return facets[0]?.id ?? null;
}

/**
 * Keeps a workspace's selected wall aligned with the shared store and the
 * parent's selected id. Calling selectWall from either view updates both.
 */
export function useWallSelection(
  facets: Array<{ id: string }>,
  parentSelectedId: string | null,
  onSelect: (facetId: string | null) => void
): {
  activeWallId: string | null;
  selectWall: (facetId: string | null) => void;
  facetIdsKey: string;
} {
  const sharedId = useSelectedWallId();
  const facetIdsKey = facets.map((facet) => facet.id).join('|');
  const activeWallId = resolveActiveWallId(facets, sharedId || parentSelectedId);

  useEffect(() => {
    if (sharedId && sharedId !== activeWallId) {
      if (facets.some((facet) => facet.id === sharedId)) return;
      setSelectedWallId(activeWallId);
      return;
    }
    if (activeWallId && activeWallId !== sharedId) {
      setSelectedWallId(activeWallId);
    }
    if (activeWallId && parentSelectedId !== activeWallId) {
      onSelect(activeWallId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [facetIdsKey, sharedId, parentSelectedId, activeWallId]);

  const selectWall = (facetId: string | null) => {
    setSelectedWallId(facetId);
    onSelect(facetId);
  };

  return { activeWallId, selectWall, facetIdsKey };
}

/** Shared active-wall mark, matching the rail's cobalt accent and tint. */
export const ACTIVE_WALL_ITEM_CLASS =
  'border-l-2 border-cobalt bg-cobalt-tint text-cobalt hover:bg-cobalt-tint';
export const IDLE_WALL_ITEM_CLASS =
  'border-l-2 border-transparent bg-surface text-ink-2 hover:bg-raised hover:text-ink';
