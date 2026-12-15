import assert from 'node:assert/strict';
import { createCrew, fetchCrews, readLocalCrews } from '../../lib/teamsRepository';

const store = new Map<string, string>();
(globalThis as unknown as { localStorage: Storage }).localStorage = {
  getItem: (key: string) => store.get(key) ?? null,
  setItem: (key: string, value: string) => {
    store.set(key, String(value));
  },
  removeItem: (key: string) => {
    store.delete(key);
  },
  clear: () => {
    store.clear();
  },
  key: (index: number) => Array.from(store.keys())[index] ?? null,
  get length() {
    return store.size;
  }
};

async function runTeamsRepositoryTests() {
  store.clear();

  const empty = await fetchCrews({ hasSupabaseSession: false });
  assert.deepEqual(empty, []);

  const noName = await createCrew({
    name: '   ',
    memberIds: ['team-1'],
    hasSupabaseSession: false
  });
  assert.equal(noName.ok, false);

  const noPeople = await createCrew({
    name: 'Site Crew A',
    memberIds: [],
    hasSupabaseSession: false
  });
  assert.equal(noPeople.ok, false);

  const created = await createCrew({
    name: 'Site Crew A',
    memberIds: ['team-1', 'team-2', 'team-1'],
    hasSupabaseSession: false
  });
  assert.equal(created.ok, true);
  assert.ok(created.crew);
  assert.deepEqual(created.crew?.memberIds, ['team-1', 'team-2']);

  const duplicate = await createCrew({
    name: 'site crew a',
    memberIds: ['team-1'],
    hasSupabaseSession: false
  });
  assert.equal(duplicate.ok, false);

  const listed = await fetchCrews({ hasSupabaseSession: false });
  assert.equal(listed.length, 1);
  assert.equal(listed[0].name, 'Site Crew A');
  assert.equal(readLocalCrews().length, 1);

  console.log('teamsRepository tests passed');
}

runTeamsRepositoryTests();
