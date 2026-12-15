import assert from 'node:assert/strict';
import { Project } from '../../types/crm';
import {
  OFFLINE_QUEUE_STORAGE_KEY,
  applyOfflineQueueOverlay,
  clearSaveError,
  enqueueOfflineChange,
  readOfflineQueue,
  readSaveError,
  replayOfflineQueue,
  reportSaveError
} from '../../lib/offlineQueue';

const memory = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => {
    memory.set(key, String(value));
  },
  removeItem: (key: string) => {
    memory.delete(key);
  },
  clear: () => memory.clear(),
  key: (index: number) => Array.from(memory.keys())[index] ?? null,
  get length() {
    return memory.size;
  }
} as Storage;

function job(id: string, title: string, projectNumber: string): Project {
  return {
    id,
    projectNumber,
    title,
    clientName: 'Test Client',
    siteAddress: '1 Test Street',
    status: 'pre_construction',
    jobStage: 'enquiry_measure'
  } as unknown as Project;
}

function reset() {
  memory.clear();
  clearSaveError();
}

// 1. Queue keeps the latest change for the same job and records a clear label.
{
  reset();
  enqueueOfflineChange({
    kind: 'project_update',
    label: 'Job J-1',
    payload: { projectId: 'job-1', updated: job('job-1', 'First title', 'J-1') }
  });
  enqueueOfflineChange({
    kind: 'project_update',
    label: 'Job J-1',
    payload: { projectId: 'job-1', updated: job('job-1', 'Latest title', 'J-1') }
  });
  const queue = readOfflineQueue();
  assert.equal(queue.length, 1, 'same job update should replace the earlier queued copy');
  assert.equal(queue[0].kind, 'project_update');
  assert.equal(queue[0].label, 'Job J-1');
  if (queue[0].kind === 'project_update') {
    assert.equal(queue[0].payload.updated.title, 'Latest title');
  }
  assert.ok(memory.get(OFFLINE_QUEUE_STORAGE_KEY), 'queue should persist on the device');
}

// 2. Overlay keeps optimistic queued changes on top of fetched server projects.
{
  reset();
  enqueueOfflineChange({
    kind: 'project_update',
    label: 'Job J-1',
    payload: { projectId: 'job-1', updated: job('job-1', 'Offline title', 'J-1') }
  });
  enqueueOfflineChange({
    kind: 'project_create',
    label: 'New job J-2',
    payload: { project: job('job-2', 'New offline job', 'J-2') }
  });
  const merged = applyOfflineQueueOverlay([job('job-1', 'Server title', 'J-1')]);
  assert.equal(merged.length, 2);
  assert.equal(merged.find((p) => p.id === 'job-1')?.title, 'Offline title');
  assert.equal(merged.find((p) => p.id === 'job-2')?.title, 'New offline job');
}

// 3. Replay removes successes, keeps failures with their error, and retries later.
{
  reset();
  enqueueOfflineChange({
    kind: 'project_update',
    label: 'Job J-1',
    payload: { projectId: 'job-1', updated: job('job-1', 'Change A', 'J-1') }
  });
  enqueueOfflineChange({
    kind: 'quote_meta',
    label: 'Quote Q-1',
    payload: {
      projectId: 'job-1',
      quoteNumber: 'Q-1',
      status: 'draft',
      version: 1,
      total: 100
    }
  });
  const result = await replayOfflineQueue(async (item) => {
    if (item.kind === 'project_update') {
      return { ok: true, project: job('job-1', 'Change A', 'J-1') };
    }
    return { ok: false, error: 'Server said no' };
  });
  assert.equal(result.synced, 1);
  assert.equal(result.failed, 1);
  assert.equal(result.remaining, 1);
  const left = readOfflineQueue();
  assert.equal(left.length, 1);
  assert.equal(left[0].kind, 'quote_meta');
  assert.equal(left[0].status, 'failed');
  assert.equal(left[0].lastError, 'Server said no');
  assert.equal(left[0].attempts, 1);
}

// 4. A failed save message stays visible until dismissed.
{
  reset();
  reportSaveError('Could not save job.');
  assert.equal(readSaveError()?.message, 'Could not save job.');
  clearSaveError();
  assert.equal(readSaveError(), null);
}

console.log('✓ Offline queue checks passed: pending labels, overlay, replay and visible failed saves.');
