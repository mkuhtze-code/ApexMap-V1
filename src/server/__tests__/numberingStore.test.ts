import assert from 'node:assert/strict';
import { unlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  allocateDocumentNumber,
  NumberingError,
  previewDocumentNumbers,
  voidDocumentNumber
} from '../numberingStore';

const storePath = join(tmpdir(), `archtech-numbering-${process.pid}.json`);
process.env.NUMBER_STORE = storePath;

async function main() {
  try {
    unlinkSync(storePath);
  } catch {
    // No old store file.
  }

  const settings = {
    quote: { prefix: 'QT-', next: 1000 },
    job: { prefix: 'ARCH-', next: 1000 },
    po: { prefix: 'PO-', next: 1000 },
    so: { prefix: 'SO-', next: 1000 },
    invoice: { prefix: 'INV-', next: 1000 },
    variation: { prefix: 'VO-', next: 1000 }
  };

  // 1. Preview shows the real next number and uses none of them.
  const firstPreview = await previewDocumentNumbers(settings, {});
  assert.deepEqual(
    firstPreview.map((row) => row.number),
    ['QT-1000', 'ARCH-1000', 'PO-1000', 'SO-1000', 'INV-1000', 'VO-1000']
  );
  const repeatedPreview = await previewDocumentNumbers(settings, {});
  assert.deepEqual(
    repeatedPreview.map((row) => row.number),
    firstPreview.map((row) => row.number),
    'Preview must not use a number'
  );

  // 2. Existing numbers stay untouched and the next number starts after the highest.
  const afterExisting = await previewDocumentNumbers(settings, {
    quote: ['QT-1042', 'QT-1042-v2'],
    job: ['ARCH-2026-084'],
    po: ['PO-1005'],
    invoice: ['INV-2026-041'],
    variation: ['VO-1007']
  });
  const byType = Object.fromEntries(afterExisting.map((row) => [row.type, row.number]));
  assert.equal(byType.quote, 'QT-1043');
  assert.equal(byType.job, 'ARCH-1000');
  assert.equal(byType.po, 'PO-1006');
  assert.equal(byType.invoice, 'INV-1000');
  assert.equal(byType.variation, 'VO-1008');

  // 3. Two people saving together cannot get the same number.
  const together = await Promise.all(
    Array.from({ length: 20 }, (_, index) =>
      allocateDocumentNumber({
        type: 'quote',
        settings,
        existing: { quote: ['QT-1042'] },
        actor: `staff-${index}`,
        recordRef: `quote-${index}`
      })
    )
  );
  const quoteNumbers = together.map((item) => item.number);
  assert.equal(new Set(quoteNumbers).size, 20, 'All concurrent numbers must be unique');
  assert.equal(quoteNumbers[0], 'QT-1043');
  assert.equal(quoteNumbers[19], 'QT-1062');

  // 4. A preview after allocation shows the next free number, not a used one.
  const previewAfter = await previewDocumentNumbers(settings, {});
  const quoteAfter = previewAfter.find((row) => row.type === 'quote');
  assert.equal(quoteAfter?.number, 'QT-1063');

  // 5. An issued number is never reused after a failed save. It is marked void.
  const failed = await allocateDocumentNumber({
    type: 'po',
    settings,
    existing: {},
    actor: 'staff',
    recordRef: 'po-failed'
  });
  assert.equal(failed.number, 'PO-1000');
  const voided = await voidDocumentNumber(failed.id, 'The save failed.', 'staff');
  assert.equal(voided.status, 'void');
  const nextPo = await allocateDocumentNumber({ type: 'po', settings, existing: {}, actor: 'staff' });
  assert.equal(nextPo.number, 'PO-1001', 'A void number must not be reused');

  // 5b. Sales order numbers are unique on the server too.
  const soTogether = await Promise.all(
    Array.from({ length: 5 }, (_, index) =>
      allocateDocumentNumber({ type: 'so', settings, existing: {}, actor: `staff-${index}` })
    )
  );
  assert.deepEqual(
    soTogether.map((item) => item.number),
    ['SO-1000', 'SO-1001', 'SO-1002', 'SO-1003', 'SO-1004']
  );

  // 6. A lower saved next number cannot move the counter back.
  const lowerNext = {
    ...settings,
    quote: { prefix: 'QT-', next: 5 }
  };
  const protectedPreview = await previewDocumentNumbers(lowerNext, {});
  assert.equal(
    protectedPreview.find((row) => row.type === 'quote')?.number,
    'QT-1063',
    'A lower next value must not fall below issued numbers'
  );

  // 7. A new prefix starts after numbers that would collide with it.
  const prefixPreview = await previewDocumentNumbers(
    { ...settings, job: { prefix: 'JOB-', next: 1 } },
    { job: ['JOB-0007', 'ARCH-2026-084'] }
  );
  assert.equal(prefixPreview.find((row) => row.type === 'job')?.number, 'JOB-85');

  // 8. Bad input is rejected plainly.
  await assert.rejects(
    async () => allocateDocumentNumber({ type: 'unknown' }),
    (error: unknown) => error instanceof NumberingError && error.code === 'invalid'
  );

  try {
    unlinkSync(storePath);
  } catch {
    // ignore cleanup
  }

  console.log('numberingStore tests passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
