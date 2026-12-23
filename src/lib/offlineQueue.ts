import { JobWorkflowStage, Project } from '../types/crm';
import { AppRoleName } from '../types/database';
import type { Quote } from '../types/crm';
import {
  createProjectWithFoundation,
  persistJobQuoteVersion,
  updateProjectWithEvents,
  upsertQuoteMeta
} from './projectsRepository';

export const OFFLINE_QUEUE_STORAGE_KEY = 'archtech_offline_sync_queue_v1';
export const OFFLINE_QUEUE_CHANGE_EVENT = 'archtech-offline-queue-change';
export const OFFLINE_SYNCED_EVENT = 'archtech-offline-item-synced';

export type OfflineQueueKind = 'project_update' | 'project_create' | 'quote_meta';
export type OfflineQueueStatus = 'pending' | 'failed';

interface OfflineQueueMeta {
  id: string;
  kind: OfflineQueueKind;
  label: string;
  createdAt: string;
  status: OfflineQueueStatus;
  lastError?: string;
  attempts: number;
}

export interface QueuedProjectUpdatePayload {
  projectId: string;
  updated: Project;
  previousStage?: JobWorkflowStage;
  actorId?: string | null;
  actorName?: string | null;
  actorRole?: AppRoleName;
  enforceStrictSequence?: boolean;
}

export interface QueuedProjectCreatePayload {
  project: Project;
  actorId?: string | null;
  actorName?: string | null;
  actorRole?: AppRoleName;
  createDriveFolder?: boolean;
}

export interface QueuedQuoteMetaPayload {
  projectId: string;
  quoteNumber: string;
  status: string;
  version: number;
  total: number;
  drivePdfId?: string | null;
  actorId?: string | null;
  actorName?: string | null;
  /** Staff-only quote facts added for the home dashboard. */
  facts?: import('./quoteFacts').QuoteMetaFacts;
  /** Stage 1: full quote version kept in step with the new table + blob. */
  quote?: Quote;
  project?: import('../types/crm').Project;
}

export interface OfflineProjectUpdateItem extends OfflineQueueMeta {
  kind: 'project_update';
  payload: QueuedProjectUpdatePayload;
}

export interface OfflineProjectCreateItem extends OfflineQueueMeta {
  kind: 'project_create';
  payload: QueuedProjectCreatePayload;
}

export interface OfflineQuoteMetaItem extends OfflineQueueMeta {
  kind: 'quote_meta';
  payload: QueuedQuoteMetaPayload;
}

export type OfflineQueueItem =
  | OfflineProjectUpdateItem
  | OfflineProjectCreateItem
  | OfflineQuoteMetaItem;

export type OfflineQueueInput =
  | { kind: 'project_update'; label: string; payload: QueuedProjectUpdatePayload }
  | { kind: 'project_create'; label: string; payload: QueuedProjectCreatePayload }
  | { kind: 'quote_meta'; label: string; payload: QueuedQuoteMetaPayload };

export interface OfflineSaveError {
  message: string;
  at: string;
}

export interface OfflineReplayResult {
  synced: number;
  failed: number;
  remaining: number;
}

let saveError: OfflineSaveError | null = null;
let activeSync: Promise<OfflineReplayResult> | null = null;

function canUseStorage(): boolean {
  return typeof localStorage !== 'undefined';
}

function emitChange(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(OFFLINE_QUEUE_CHANGE_EVENT));
}

function emitSynced(item: OfflineQueueItem, project?: Project): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(OFFLINE_SYNCED_EVENT, {
      detail: { item, project }
    })
  );
}

function newItemId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `offline-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
}

function persistQueue(items: OfflineQueueItem[]): void {
  if (!canUseStorage()) return;
  try {
    localStorage.setItem(OFFLINE_QUEUE_STORAGE_KEY, JSON.stringify(items));
  } catch {
    saveError = {
      message: 'This device has no space to store the change for sync.',
      at: new Date().toISOString()
    };
  }
  emitChange();
}

function queueKey(item: OfflineQueueItem | OfflineQueueInput): string {
  if (item.kind === 'project_update') return `project_update:${item.payload.projectId}`;
  if (item.kind === 'project_create') return `project_create:${item.payload.project.id}`;
  return `quote_meta:${item.payload.projectId}:${item.payload.quoteNumber}`;
}

export function readOfflineQueue(): OfflineQueueItem[] {
  if (!canUseStorage()) return [];
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is OfflineQueueItem =>
        Boolean(entry) &&
        typeof entry.id === 'string' &&
        typeof entry.label === 'string' &&
        ['project_update', 'project_create', 'quote_meta'].includes(entry.kind) &&
        Boolean(entry.payload)
    );
  } catch {
    return [];
  }
}

export function enqueueOfflineChange(
  input: OfflineQueueInput,
  opts?: { status?: OfflineQueueStatus; lastError?: string }
): OfflineQueueItem {
  const items = readOfflineQueue();
  const replacement: OfflineQueueItem = {
    ...input,
    id: newItemId(),
    createdAt: new Date().toISOString(),
    status: opts?.status || 'pending',
    lastError: opts?.lastError,
    attempts: 0
  } as OfflineQueueItem;
  const key = queueKey(replacement);
  const withoutDuplicate = items.filter((item) => queueKey(item) !== key);
  persistQueue([...withoutDuplicate, replacement]);
  return replacement;
}

export function removeOfflineItem(id: string): void {
  const next = readOfflineQueue().filter((item) => item.id !== id);
  persistQueue(next);
}

export function markOfflineItemFailed(id: string, error: string): void {
  const next = readOfflineQueue().map((item) =>
    item.id === id
      ? {
          ...item,
          status: 'failed' as const,
          lastError: error,
          attempts: item.attempts + 1
        }
      : item
  );
  persistQueue(next);
}

export function reportSaveError(message: string): void {
  saveError = { message, at: new Date().toISOString() };
  emitChange();
}

export function clearSaveError(): void {
  saveError = null;
  emitChange();
}

export function readSaveError(): OfflineSaveError | null {
  return saveError;
}

export function subscribeOfflineQueue(listener: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === OFFLINE_QUEUE_STORAGE_KEY) listener();
  };
  window.addEventListener(OFFLINE_QUEUE_CHANGE_EVENT, listener);
  window.addEventListener('storage', onStorage);
  return () => {
    window.removeEventListener(OFFLINE_QUEUE_CHANGE_EVENT, listener);
    window.removeEventListener('storage', onStorage);
  };
}

/** Keep optimistic local job changes visible until the queue has synced. */
export function applyOfflineQueueOverlay(serverProjects: Project[]): Project[] {
  let projects = [...serverProjects];
  for (const item of readOfflineQueue()) {
    if (item.kind === 'project_create') {
      const created = item.payload.project;
      if (!projects.some((project) => project.id === created.id)) {
        projects = [created, ...projects];
      }
    } else if (item.kind === 'project_update') {
      const updated = item.payload.updated;
      if (projects.some((project) => project.id === updated.id)) {
        projects = projects.map((project) =>
          project.id === updated.id ? updated : project
        );
      } else {
        projects = [updated, ...projects];
      }
    }
  }
  return projects;
}

export function isOfflineSyncRunning(): boolean {
  return activeSync !== null;
}

/**
 * Replay queued items in order. Successful items leave the queue. Failed items
 * stay visible with their error so the user never thinks a failed save worked.
 */
export async function replayOfflineQueue(
  runner: (item: OfflineQueueItem) => Promise<{ ok: true; project?: Project } | { ok: false; error: string }>
): Promise<OfflineReplayResult> {
  const snapshot = readOfflineQueue();
  let synced = 0;
  let failed = 0;

  for (const item of snapshot) {
    let result: { ok: true; project?: Project } | { ok: false; error: string };
    try {
      result = await runner(item);
    } catch (error) {
      result = {
        ok: false,
        error: error instanceof Error ? error.message : 'Network error while syncing.'
      };
    }
    if (result.ok) {
      removeOfflineItem(item.id);
      synced += 1;
      emitSynced(item, result.project);
    } else {
      markOfflineItemFailed(item.id, result.error);
      failed += 1;
    }
  }

  return { synced, failed, remaining: readOfflineQueue().length };
}

async function runOfflineItem(
  item: OfflineQueueItem
): Promise<{ ok: true; project?: Project } | { ok: false; error: string }> {
  if (item.kind === 'project_update') {
    const payload = item.payload;
    const res = await updateProjectWithEvents({
      previous: payload.previousStage
        ? ({ ...payload.updated, jobStage: payload.previousStage } as Project)
        : undefined,
      updated: payload.updated,
      actorId: payload.actorId,
      actorName: payload.actorName,
      actorRole: payload.actorRole,
      enforceStrictSequence: payload.enforceStrictSequence ?? true
    });
    if (res.transitionError) return { ok: false, error: res.transitionError };
    if (!res.dbSaved) {
      return { ok: false, error: res.dbError || 'The server did not save this job change.' };
    }
    return { ok: true, project: res.project };
  }

  if (item.kind === 'project_create') {
    const res = await createProjectWithFoundation({
      project: item.payload.project,
      actorId: item.payload.actorId,
      actorName: item.payload.actorName,
      actorRole: item.payload.actorRole,
      createDriveFolder: item.payload.createDriveFolder
    });
    if (!res.dbSaved) {
      return { ok: false, error: res.dbError || 'The server did not save this new job.' };
    }
    return { ok: true, project: res.project };
  }

  const row = await upsertQuoteMeta(item.payload);
  if (item.payload.quote) {
    await persistJobQuoteVersion({
      projectId: item.payload.projectId,
      quote: item.payload.quote,
      project: item.payload.project,
      actorId: item.payload.actorId
    });
  }
  if (!row) {
    return { ok: false, error: 'Quote details did not save to the server.' };
  }
  return { ok: true };
}

export function syncOfflineQueue(): Promise<OfflineReplayResult> {
  if (activeSync) return activeSync;
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return Promise.resolve({ synced: 0, failed: 0, remaining: readOfflineQueue().length });
  }
  activeSync = replayOfflineQueue(runOfflineItem).finally(() => {
    activeSync = null;
  });
  return activeSync;
}
