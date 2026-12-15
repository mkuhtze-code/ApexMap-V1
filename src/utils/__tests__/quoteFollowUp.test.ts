import assert from 'node:assert/strict';
import type { Quote } from '../../types/crm';
import {
  DEFAULT_FOLLOW_UP_DAYS,
  evaluateQuoteFollowUp,
  getQuoteFollowUpDueDate,
  normalizeFollowUpDays,
  recordQuoteFollowUpContact,
  updateQuoteFollowUpSettings
} from '../quoteFollowUp';

const baseQuote = {
  id: 'q-followup',
  projectId: 'proj-followup',
  quoteNumber: 'QT-3000-v1',
  version: 1,
  status: 'sent',
  clientName: 'Aroha Brown',
  siteAddress: '12 Harbour Road',
  issueDate: '2026-12-10',
  sentAt: '2026-12-10T21:00:00.000Z',
  followUpDays: 3,
  totalNZD: 34500
} as unknown as Quote;

function main() {
  assert.equal(normalizeFollowUpDays(undefined), DEFAULT_FOLLOW_UP_DAYS);
  assert.equal(normalizeFollowUpDays(0), 1, 'The clock cannot be set to zero days');
  assert.equal(normalizeFollowUpDays(999), 60, 'The clock is capped at 60 days');

  const due = getQuoteFollowUpDueDate(baseQuote);
  assert.equal(due, '2026-12-13', 'A sent quote uses its sent date and chosen days');

  const quiet = evaluateQuoteFollowUp(baseQuote, '2026-12-14T08:00:00.000Z');
  assert.equal(quiet.needsFollowUp, true, 'An unanswered quote past its due date must need follow-up');
  assert.equal(quiet.daysOverdue, 1);
  assert.equal(quiet.dueToday, false);
  assert.equal(quiet.owner, 'Archtech team');

  const dueToday = evaluateQuoteFollowUp(baseQuote, '2026-12-13T08:00:00.000Z');
  assert.equal(dueToday.needsFollowUp, true, 'A quote is due on its chosen follow-up day');
  assert.equal(dueToday.dueToday, true);

  const early = evaluateQuoteFollowUp(baseQuote, '2026-12-12T08:00:00.000Z');
  assert.equal(early.needsFollowUp, false, 'A quote before its due date is not quiet yet');
  assert.equal(early.daysOverdue, 0);

  const replied = evaluateQuoteFollowUp(
    {
      ...baseQuote,
      clientReplies: [
        {
          id: 'reply-1',
          kind: 'change_request',
          message: 'Please price a skylight.',
          createdAt: '2026-12-11T01:00:00.000Z',
          version: 1
        }
      ]
    },
    '2026-12-20T08:00:00.000Z'
  );
  assert.equal(replied.needsFollowUp, false, 'A client reply stops the quiet clock');
  assert.equal(replied.replyCount, 1);

  const accepted = evaluateQuoteFollowUp(
    { ...baseQuote, status: 'accepted' },
    '2026-12-20T08:00:00.000Z'
  );
  assert.equal(accepted.needsFollowUp, false, 'Closed quotes never need a follow-up');

  const tuned = updateQuoteFollowUpSettings(baseQuote, {
    followUpDays: 7,
    followUpOwner: 'Marcus',
    nextAction: 'Call client'
  });
  assert.equal(tuned.followUpDays, 7);
  assert.equal(tuned.followUpDueDate, '2026-12-17');
  assert.equal(tuned.followUpOwner, 'Marcus');
  assert.equal(tuned.nextAction, 'Call client');

  const contacted = recordQuoteFollowUpContact(
    {
      ...baseQuote,
      clientReplies: undefined,
      followUpDueDate: '2026-12-11'
    },
    {
      now: '2026-12-14T22:15:00.000Z',
      days: 2,
      note: 'Gentle reminder opened in email'
    }
  );
  assert.equal(contacted.lastContactAt, '2026-12-14T22:15:00.000Z');
  assert.equal(contacted.followUpDueDate, '2026-12-16', 'A reminder resets the clock');
  assert.equal(contacted.lastContactNote, 'Gentle reminder opened in email');
  assert.equal(
    evaluateQuoteFollowUp(contacted, '2026-12-14T22:15:00.000Z').needsFollowUp,
    false,
    'The clock is no longer due right after a reminder'
  );
  assert.equal(
    evaluateQuoteFollowUp(contacted, '2026-12-16T22:15:00.000Z').needsFollowUp,
    true,
    'The clock becomes due again on the new follow-up date'
  );

  console.log('✓ Quote follow-up clock checks passed');
}

main();
