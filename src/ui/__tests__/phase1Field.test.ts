import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (rel: string) => readFileSync(path.join(root, rel), 'utf8');

const field = read('src/components/ops/OpsField.tsx');
const app = read('src/App.tsx');

// No filter wall and no duplicate Business toggle inside Field.
assert.doesNotMatch(field, /aria-label="Job filters"/, 'Field must not keep the nav filter wall');
assert.doesNotMatch(field, /\bBusiness\b/, 'Field must not keep the Business toggle');
assert.doesNotMatch(app, /onOpenBusiness=/, 'App must not pass an in-Field Business toggle');

// One compact top row: search, Filters, New Job (secondary). Filters live in a sheet.
assert.match(field, /aria-label="Search jobs"/, 'Field must keep search');
assert.match(field, /<span>Filters<\/span>/, 'Field must offer a Filters button');
assert.match(field, /<BottomSheet[\s\S]*?title="Filters"/, 'Field filters must open in a sheet');
assert.match(field, /<span className="hidden sm:inline">New job<\/span>/, 'Field must keep New job');
assert.doesNotMatch(
  field,
  /onClick=\{onQuickNewJob\}[\s\S]{0,160}variant="primary"/,
  'New job must not be the filled primary action'
);
assert.match(
  field,
  /variant="secondary"[^>]*onClick=\{onQuickNewJob\}/,
  'New job must stay a secondary action'
);

// Next moves comes before the job wall and shows three ranked moves.
const nextMovesIndex = field.indexOf('aria-label="Next moves"');
const jobsIndex = field.indexOf('aria-label="Jobs"');
assert.ok(nextMovesIndex > -1, 'Field must keep Next moves');
assert.ok(jobsIndex > nextMovesIndex, 'Next moves must come before the job wall');
assert.match(field, /selectNextMoves\(visibleJobs, snoozedIds, 3\)/, 'Next moves must rank three jobs');

// Each move pairs one reason with one matching action.
assert.match(field, /describeJobMove\(signal\)/, 'Field must pair reason and action with describeJobMove');
assert.match(field, /move\.reason/, 'Field must show the move reason');
assert.match(field, /move\.actionLabel/, 'Field must show the matching action label');

// Snooze replaces the raw dismiss control, with a visible count and Undo.
assert.match(field, /handleSnooze/, 'Field must snooze a moved job');
assert.doesNotMatch(field, /label="Not now"/, 'Field must not keep the raw dismiss button');
assert.match(field, /\{activeSnoozeList\.length\} snoozed/, 'Field must show the snoozed count');
assert.match(field, />\s*Undo\s*</, 'Field must offer Undo for snoozed jobs');

// The calm surface drops the old count line and progress percent.
assert.doesNotMatch(field, /\{pulse\.totals\.jobs\} jobs/, 'Field must not keep the old count line');
assert.doesNotMatch(field, /progress\}%/, 'Field must not keep the progress percent on job cards');

// The Field light-language contract holds.
assert.doesNotMatch(field, /\btext-white-2\b|\bhover:text-white\b/, 'Field must not use broken light classes');
assert.doesNotMatch(field, /\brounded-(?:2xl|3xl)\b/, 'Field must not use oversized radii');
assert.doesNotMatch(field, /\b(?:bg|text|border)-(?:amber|yellow|sky|emerald|slate)-\d{2,3}\b/, 'Field must not use legacy palette colours');
assert.doesNotMatch(field, /\btext-\[(?:9|10)px\]/, 'Field must not use text below the floor');

console.log('phase1Field: ok');
