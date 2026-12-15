import assert from 'node:assert/strict';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Quote } from '../../types/crm';
import {
  ClientQuoteError,
  acceptClientQuote,
  getClientQuote,
  publishClientQuote,
  revokeClientQuote,
  submitClientQuoteReply,
  syncClientQuotes
} from '../quoteStore';

const storePath = join(tmpdir(), `archtech-client-quotes-${process.pid}.json`);
process.env.CLIENT_QUOTE_STORE = storePath;

const manageToken = 'mg_qshare1_v1_0123456789abcdef0123456789abcdef';

const quote: Quote = {
  id: 'q-share-1',
  quoteNumber: 'QT-2040-v1',
  version: 1,
  status: 'sent',
  clientToken: 'sec_qshare1_v1_0123456789abcdef',
  clientManageToken: manageToken,
  issueDate: '2026-12-01',
  validUntil: '2099-12-31',
  clientName: 'Aroha Brown',
  clientEmail: 'aroha@example.com',
  clientPhone: '021 555 0100',
  architect: 'Test Architect',
  siteAddress: '12 Harbour Road, Auckland',
  region: 'Auckland',
  windZone: 'High',
  exposureZone: 'Zone C (Medium)',
  accessDifficulty: 'Single Storey Easy',
  profile: 'Archtech Super Seam 38mm',
  material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
  colorName: 'FlaxPod',
  roofAreaM2: 180,
  markupPercent: 18,
  marginPercent: 15,
  markupAmountNZD: 4500,
  costTotalNZD: 25500,
  materialCostNZD: 12000,
  materialTotalNZD: 18000,
  flashingsCostNZD: 3000,
  flashingsTotalNZD: 5000,
  hardwareCostNZD: 1000,
  hardwareTotalNZD: 1500,
  freightCostNZD: 500,
  freightTotalNZD: 800,
  labourCostNZD: 9000,
  labourTotalNZD: 12000,
  spreadsheetRows: [
    {
      id: 'row-1',
      sectionId: 'roof',
      description: 'Super Seam tray',
      category: 'Roof envelope',
      quantity: 100,
      unit: 'lm',
      wastagePercent: 5,
      unitCostNZD: 25,
      markupPercent: 20,
      unitSellNZD: 30,
      totalNZD: 3000
    }
  ],
  scopeZones: [],
  flashings: [],
  hardwareItems: [],
  freightItems: [],
  labourItems: [],
  upgrades: [],
  subtotalNZD: 30000,
  gstNZD: 4500,
  totalNZD: 34500,
  auditTrail: []
} as unknown as Quote;

async function main() {
  const published = await publishClientQuote(quote, {
    id: 'proj-share-1',
    projectNumber: 'JOB-2040',
    title: 'Harbour Road re-roof',
    clientName: quote.clientName,
    clientEmail: quote.clientEmail,
    siteAddress: quote.siteAddress,
    profile: quote.profile,
    material: quote.material,
    colorName: quote.colorName,
    windZone: quote.windZone,
    exposureZone: quote.exposureZone,
    roofAreaM2: quote.roofAreaM2,
    ps3Status: 'pending',
    timeEntries: [{ id: 'private-time-entry' }],
    activityFeed: [{ id: 'private-activity' }]
  } as unknown as Parameters<typeof publishClientQuote>[1]);

  assert.equal(published.quote.quoteNumber, 'QT-2040-v1');
  assert.equal(
    (published.project as unknown as { timeEntries?: unknown }).timeEntries,
    undefined,
    'Internal time entries must not be stored on the public quote'
  );
  assert.equal(
    (published.project as unknown as { activityFeed?: unknown }).activityFeed,
    undefined,
    'Internal activity feed must not be stored on the public quote'
  );

  const clientQuote = published.quote as unknown as Record<string, unknown>;
  assert.equal(clientQuote.clientToken, undefined, 'The client link token must not be echoed back');
  assert.equal(
    clientQuote.clientManageToken,
    undefined,
    'The staff manage token must never reach the client copy'
  );
  assert.equal(clientQuote.costTotalNZD, undefined, 'Cost total must be removed');
  assert.equal(clientQuote.markupPercent, undefined, 'Markup must be removed');
  assert.equal(clientQuote.marginPercent, undefined, 'Margin must be removed');
  assert.equal(clientQuote.materialCostNZD, undefined, 'Material cost must be removed');

  const row = (
    clientQuote.spreadsheetRows as Array<Record<string, unknown>> | undefined
  )?.[0];
  assert.equal(row?.unitCostNZD, undefined, 'Row cost must be removed');
  assert.equal(row?.markupPercent, undefined, 'Row markup must be removed');
  assert.equal(row?.unitSellNZD, 30, 'The client sell rate stays on the quote');

  assert.equal(await getClientQuote(quote.id, 'wrong-token'), null, 'Wrong token must not return a quote');
  assert.equal(
    (await getClientQuote(quote.id, quote.clientToken!))?.quote.id,
    quote.id,
    'The matching id and token must return the quote'
  );

  await assert.rejects(
    async () =>
      publishClientQuote(
        { ...quote, clientManageToken: 'mg_qshare1_v1_ffffffffffffffffffffffffffffffff' },
        undefined
      ),
    (error: unknown) => error instanceof ClientQuoteError && error.code === 'conflict',
    'A different staff key must not replace a published quote'
  );

  const accepted = await acceptClientQuote({
    quoteId: quote.id,
    token: quote.clientToken!,
    clientName: 'Aroha Brown',
    clientEmail: 'aroha@example.com',
    notes: 'Accepted on phone',
    ipAddress: '203.0.113.24'
  });

  assert.equal(accepted.quote.status, 'accepted', 'Accepted quote must be locked');
  assert.equal(accepted.quote.isLocked, true);
  assert.equal(
    accepted.quote.acceptedBy?.ipAddress,
    '203.0.113.24',
    'Acceptance must record the real request IP'
  );
  assert.equal(
    (await getClientQuote(quote.id, quote.clientToken!))?.quote.status,
    'accepted',
    'Accepted status must persist on the server'
  );

  await assert.rejects(
    async () => publishClientQuote(quote, undefined),
    (error: unknown) => error instanceof ClientQuoteError && error.code === 'conflict',
    'An accepted quote must never be replaced'
  );

  const statuses = await syncClientQuotes([quote.id, 'missing-quote']);
  assert.equal(statuses.length, 1, 'Sync returns only stored quotes');
  assert.equal(statuses[0].id, quote.id);
  assert.equal(statuses[0].status, 'accepted');
  assert.equal(statuses[0].acceptedBy?.name, 'Aroha Brown');
  assert.equal(
    (statuses[0] as unknown as Record<string, unknown>).quote,
    undefined,
    'Sync must not return quote content'
  );

  await assert.rejects(
    async () =>
      acceptClientQuote({
        quoteId: quote.id,
        token: 'wrong-token',
        clientName: 'A',
        clientEmail: 'a@b.c'
      }),
    (error: unknown) => error instanceof ClientQuoteError && error.code === 'not_found',
    'Acceptance with a wrong token must fail'
  );

  const staffQuote: Quote = {
    ...quote,
    id: 'q-share-2',
    quoteNumber: 'QT-2041-v1',
    clientToken: 'sec_qshare2_v1_0123456789abcdef',
    clientManageToken: 'mg_qshare2_v1_0123456789abcdef0123456789abcdef'
  };
  await publishClientQuote(staffQuote, undefined);
  const staffAccepted = await publishClientQuote(
    {
      ...staffQuote,
      status: 'accepted',
      isLocked: true,
      acceptedBy: {
        name: 'Aroha Brown',
        email: 'aroha@example.com',
        timestamp: '2026-12-13T09:00:00.000Z'
      }
    },
    undefined
  );
  assert.equal(
    staffAccepted.quote.status,
    'accepted',
    'A staff acceptance must lock the server copy'
  );
  assert.equal(
    (await syncClientQuotes([staffQuote.id]))[0].status,
    'accepted',
    'The office sync must report the staff acceptance'
  );
  await assert.rejects(
    async () => publishClientQuote(staffQuote, undefined),
    (error: unknown) => error instanceof ClientQuoteError && error.code === 'conflict',
    'A locked server copy must not reopen'
  );

  const lifecycleQuote: Quote = {
    ...quote,
    id: 'q-share-3',
    quoteNumber: 'QT-2042-v1',
    clientToken: 'sec_qshare3_v1_0123456789abcdef',
    clientManageToken: 'mg_qshare3_v1_0123456789abcdef0123456789abcdef'
  };
  await publishClientQuote(lifecycleQuote, undefined);

  await assert.rejects(
    async () =>
      revokeClientQuote({
        quoteId: lifecycleQuote.id,
        manageToken: 'mg_qshare3_v1_ffffffffffffffffffffffffffffffff'
      }),
    (error: unknown) => error instanceof ClientQuoteError && error.code === 'conflict',
    'A wrong staff key must not revoke a link'
  );

  const revoked = await revokeClientQuote({
    quoteId: lifecycleQuote.id,
    manageToken: lifecycleQuote.clientManageToken!
  });
  assert.ok(revoked.revokedAt, 'Revoke must record a timestamp');
  await assert.rejects(
    async () => getClientQuote(lifecycleQuote.id, lifecycleQuote.clientToken!),
    (error: unknown) => error instanceof ClientQuoteError && error.code === 'revoked',
    'A revoked link must not load'
  );
  await assert.rejects(
    async () =>
      acceptClientQuote({
        quoteId: lifecycleQuote.id,
        token: lifecycleQuote.clientToken!,
        clientName: 'Aroha Brown',
        clientEmail: 'aroha@example.com'
      }),
    (error: unknown) => error instanceof ClientQuoteError && error.code === 'revoked',
    'A revoked link must not accept'
  );

  const reissuedToken = 'sec_qshare3_v1_fedcba9876543210';
  const reissued = await publishClientQuote(
    { ...lifecycleQuote, clientToken: reissuedToken },
    undefined
  );
  assert.equal(reissued.revokedAt, undefined, 'A reissue must clear the revoke');
  assert.equal(
    await getClientQuote(lifecycleQuote.id, lifecycleQuote.clientToken!),
    null,
    'The old link must stop working after a reissue'
  );
  assert.equal(
    (await getClientQuote(lifecycleQuote.id, reissuedToken))?.quote.id,
    lifecycleQuote.id,
    'The new link must work after a reissue'
  );

  await assert.rejects(
    async () =>
      publishClientQuote(
        {
          ...quote,
          id: 'q-share-expired',
          quoteNumber: 'QT-2043-v1',
          clientToken: 'sec_qshareexp_v1_0123456789abcdef',
          clientManageToken: 'mg_qshareexp_v1_0123456789abcdef0123456789abcdef',
          validUntil: '2020-01-01'
        },
        undefined
      ),
    (error: unknown) => error instanceof ClientQuoteError && error.code === 'expired',
    'A quote past its validity date must not publish'
  );

  const expiryQuote: Quote = {
    ...quote,
    id: 'q-share-4',
    quoteNumber: 'QT-2044-v1',
    clientToken: 'sec_qshare4_v1_0123456789abcdef',
    clientManageToken: 'mg_qshare4_v1_0123456789abcdef0123456789abcdef'
  };
  await publishClientQuote(expiryQuote, undefined);
  const fileStore = JSON.parse(readFileSync(storePath, 'utf8')) as Record<
    string,
    { expiresAt?: string }
  >;
  fileStore[expiryQuote.id].expiresAt = '2020-01-01';
  writeFileSync(storePath, JSON.stringify(fileStore, null, 2), 'utf8');
  await assert.rejects(
    async () => getClientQuote(expiryQuote.id, expiryQuote.clientToken!),
    (error: unknown) => error instanceof ClientQuoteError && error.code === 'expired',
    'An expired link must not load'
  );

  // Piece 1: issued versions are immutable and a new version replaces the old link.
  const v1Quote: Quote = {
    ...quote,
    id: 'q-share-5',
    quoteNumber: 'QT-2045-v1',
    clientToken: 'sec_qshare5_v1_0123456789abcdef',
    clientManageToken: 'mg_qshare5_v1_0123456789abcdef0123456789abcdef'
  };
  await publishClientQuote(v1Quote, undefined);

  await assert.rejects(
    async () => publishClientQuote({ ...v1Quote, totalNZD: 99999 }, undefined),
    (error: unknown) =>
      error instanceof ClientQuoteError &&
      error.code === 'conflict' &&
      /already issued/.test(error.message),
    'Changed price content must not replace the issued quote under the same id'
  );
  await assert.rejects(
    async () => publishClientQuote({ ...v1Quote, costTotalNZD: 1 }, undefined),
    (error: unknown) =>
      error instanceof ClientQuoteError &&
      error.code === 'conflict' &&
      /already issued/.test(error.message),
    'Staff-only cost edits must not change an issued version either'
  );

  const refreshedV1 = await publishClientQuote(
    { ...v1Quote, status: 'viewed_by_client' },
    undefined
  );
  assert.equal(
    refreshedV1.quote.totalNZD,
    v1Quote.totalNZD,
    'Same content can be refreshed for link or status work'
  );
  const viewedV1 = await getClientQuote(v1Quote.id, v1Quote.clientToken!);
  assert.ok(viewedV1?.viewedAt, 'First client view must record a view timestamp');

  const v2Quote: Quote = {
    ...v1Quote,
    id: 'q-share-5-v2',
    quoteNumber: 'QT-2045-v2',
    baseQuoteNumber: 'QT-2045',
    version: 2,
    versionLabel: 'v2.0',
    supersedesId: v1Quote.id,
    clientToken: 'sec_qshare5_v2_fedcba9876543210',
    subtotalNZD: 35652.17,
    gstNZD: 5347.83,
    totalNZD: 41000
  };
  const publishedV2 = await publishClientQuote(v2Quote, undefined);
  assert.equal(publishedV2.quote.version, 2, 'The new quote must publish as Version 2.0');

  const versionStatuses = await syncClientQuotes([v1Quote.id, v2Quote.id]);
  const oldStatus = versionStatuses.find((item) => item.id === v1Quote.id)!;
  const newStatus = versionStatuses.find((item) => item.id === v2Quote.id)!;
  assert.equal(oldStatus.status, 'superseded', 'The old link must be retired on the server');
  assert.equal(oldStatus.version, 1);
  assert.equal(oldStatus.supersededByQuoteId, v2Quote.id);
  assert.equal(oldStatus.supersededByVersion, 2);
  assert.ok(oldStatus.viewedAt, 'Staff sync keeps the old view timestamp');
  assert.equal(newStatus.status, 'sent');
  assert.equal(newStatus.version, 2);

  await assert.rejects(
    async () => getClientQuote(v1Quote.id, v1Quote.clientToken!),
    (error: unknown) =>
      error instanceof ClientQuoteError &&
      error.code === 'superseded' &&
      /Version 1\.0/.test(error.message) &&
      /Version 2\.0/.test(error.message),
    'The replaced link must name the version it showed and the version that replaced it'
  );
  await assert.rejects(
    async () =>
      acceptClientQuote({
        quoteId: v1Quote.id,
        token: v1Quote.clientToken!,
        clientName: 'Aroha Brown',
        clientEmail: 'aroha@example.com'
      }),
    (error: unknown) =>
      error instanceof ClientQuoteError && error.code === 'superseded',
    'The replaced link must not accept after a new version goes live'
  );

  const acceptedV2 = await acceptClientQuote({
    quoteId: v2Quote.id,
    token: v2Quote.clientToken!,
    clientName: 'Aroha Brown',
    clientEmail: 'aroha@example.com'
  });
  assert.equal(acceptedV2.quote.status, 'accepted');

  const v3Quote: Quote = {
    ...v2Quote,
    id: 'q-share-5-v3',
    quoteNumber: 'QT-2045-v3',
    version: 3,
    versionLabel: 'v3.0',
    supersedesId: v2Quote.id,
    clientToken: 'sec_qshare5_v3_0123456789abcdef',
    totalNZD: 42500
  };
  await assert.rejects(
    async () => publishClientQuote(v3Quote, undefined),
    (error: unknown) =>
      error instanceof ClientQuoteError &&
      error.code === 'conflict' &&
      /accepted/.test(error.message),
    'An accepted version must never be replaced'
  );

  // Piece 3: every client reply is kept on the server and returned to staff sync.
  const replyQuote: Quote = {
    ...quote,
    id: 'q-share-6',
    quoteNumber: 'QT-2046-v1',
    clientToken: 'sec_qshare6_v1_0123456789abcdef',
    clientManageToken: 'mg_qshare6_v1_0123456789abcdef0123456789abcdef',
    sentAt: '2026-12-10T21:00:00.000Z',
    followUpDays: 3
  };
  await publishClientQuote(replyQuote, undefined);

  await assert.rejects(
    async () =>
      submitClientQuoteReply({
        quoteId: replyQuote.id,
        token: 'wrong-token',
        kind: 'change_request',
        message: 'Please add a skylight.'
      }),
    (error: unknown) => error instanceof ClientQuoteError && error.code === 'not_found',
    'A reply with a wrong token must be rejected'
  );

  const changeReply = await submitClientQuoteReply({
    quoteId: replyQuote.id,
    token: replyQuote.clientToken!,
    kind: 'change_request',
    message: 'Please add a skylight to the west roof.',
    replyId: 'client-reply-1',
    authorName: 'Aroha Brown',
    authorEmail: 'aroha@example.com',
    ipAddress: '203.0.113.30'
  });
  assert.equal(changeReply.replies?.length, 1, 'The change request must be stored on the server');
  assert.equal(changeReply.replies?.[0].message, 'Please add a skylight to the west roof.');
  assert.equal(changeReply.replies?.[0].version, 1, 'The reply must record the quote version shown');
  assert.equal(changeReply.replies?.[0].kind, 'change_request');
  assert.equal(
    changeReply.project.portalMessages?.[0].message,
    'Please add a skylight to the west roof.',
    'The reply must appear in the client message list after refresh'
  );

  const duplicateReply = await submitClientQuoteReply({
    quoteId: replyQuote.id,
    token: replyQuote.clientToken!,
    kind: 'change_request',
    message: 'Please add a skylight to the west roof.',
    replyId: 'client-reply-1',
    authorName: 'Aroha Brown'
  });
  assert.equal(duplicateReply.replies?.length, 1, 'A repeated reply id must not store a duplicate');

  const reopened = await getClientQuote(replyQuote.id, replyQuote.clientToken!);
  assert.equal(reopened?.replies?.length, 1, 'A refreshed client link must still show the reply');
  const replySync = await syncClientQuotes([replyQuote.id]);
  assert.equal(replySync[0].replies?.length, 1, 'Staff sync must return the stored reply');
  assert.equal(replySync[0].replies?.[0].message, 'Please add a skylight to the west roof.');
  assert.equal(replySync[0].replies?.[0].version, 1);

  const photoReply = await submitClientQuoteReply({
    quoteId: replyQuote.id,
    token: replyQuote.clientToken!,
    kind: 'photo',
    message: 'Here is the roof access photo.',
    photoName: 'access.jpg',
    photoDataUrl: 'data:image/jpeg;base64,AAAA',
    authorName: 'Aroha Brown'
  });
  assert.equal(photoReply.replies?.length, 2, 'A photo reply must persist next to the change request');
  assert.equal(photoReply.replies?.[1].photoName, 'access.jpg');
  assert.ok(photoReply.replies?.[1].photoDataUrl);

  const declinedReply = await submitClientQuoteReply({
    quoteId: replyQuote.id,
    token: replyQuote.clientToken!,
    kind: 'decline',
    message: 'We chose another roofer.',
    authorName: 'Aroha Brown'
  });
  assert.equal(declinedReply.quote.status, 'declined', 'A client decline must close the server quote');
  assert.equal(declinedReply.replies?.length, 3, 'The decline must be kept with the earlier replies');
  const declinedSync = await syncClientQuotes([replyQuote.id]);
  assert.equal(declinedSync[0].status, 'declined');
  assert.equal(declinedSync[0].replies?.length, 3);

  await assert.rejects(
    async () =>
      submitClientQuoteReply({
        quoteId: replyQuote.id,
        token: replyQuote.clientToken!,
        kind: 'question',
        message: 'One more thing.'
      }),
    (error: unknown) => error instanceof ClientQuoteError && error.code === 'conflict',
    'A declined quote must not accept more replies'
  );

  const questionQuote: Quote = {
    ...replyQuote,
    id: 'q-share-7',
    quoteNumber: 'QT-2047-v1',
    clientToken: 'sec_qshare7_v1_0123456789abcdef',
    clientManageToken: 'mg_qshare7_v1_0123456789abcdef0123456789abcdef'
  };
  await publishClientQuote(questionQuote, undefined);
  await submitClientQuoteReply({
    quoteId: questionQuote.id,
    token: questionQuote.clientToken!,
    kind: 'question',
    message: 'Is the ridge flashing included?'
  });
  const acceptedWithReply = await acceptClientQuote({
    quoteId: questionQuote.id,
    token: questionQuote.clientToken!,
    clientName: 'Aroha Brown',
    clientEmail: 'aroha@example.com'
  });
  assert.equal(
    acceptedWithReply.replies?.length,
    1,
    'Accepting a quote must keep the earlier client reply'
  );

  if (existsSync(storePath)) unlinkSync(storePath);
  console.log('✓ Client quote store, safe payload, manage token, sync, immutability, version replacement and client reply checks passed');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
