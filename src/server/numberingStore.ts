/**
 * Server-side document numbering.
 *
 * Numbers come from one saved prefix and next number per document type.
 * Allocation is serialised on the server (or through one Postgres function when
 * Supabase is configured), so two people who save at the same moment cannot
 * get the same number. Issued numbers are recorded and never reused. Existing
 * numbers stay as they are, and the next number starts after the highest one.
 */

import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { getServerSupabaseAdmin } from './serverSupabase';

export type DocumentType = 'quote' | 'job' | 'po' | 'so' | 'invoice' | 'variation';

export const DOCUMENT_TYPES: DocumentType[] = ['quote', 'job', 'po', 'so', 'invoice', 'variation'];

export const DOCUMENT_DEFAULTS: Record<DocumentType, { prefix: string; next: number }> = {
  quote: { prefix: 'QT-', next: 1000 },
  job: { prefix: 'ARCH-', next: 1000 },
  po: { prefix: 'PO-', next: 1000 },
  so: { prefix: 'SO-', next: 1000 },
  invoice: { prefix: 'INV-', next: 1000 },
  variation: { prefix: 'VO-', next: 1000 }
};

export interface NumberSetting {
  prefix: string;
  next: number;
}

export type NumberSettings = Partial<Record<DocumentType, Partial<NumberSetting>>>;
export type ExistingNumbers = Partial<Record<DocumentType, string[]>>;

export interface NumberPreview {
  type: DocumentType;
  prefix: string;
  nextValue: number;
  number: string;
}

export interface NumberAllocation {
  id: string;
  type: DocumentType;
  number: string;
  prefix: string;
  sequence: number;
  status: 'issued' | 'void';
  issuedAt: string;
  issuedBy: string;
  recordRef?: string;
}

interface SequenceRecord {
  prefix: string;
  nextValue: number;
  updatedAt: string;
}

interface IssuedRecord extends NumberAllocation {
  voidedAt?: string;
  voidReason?: string;
}

interface NumberingFile {
  sequences: Partial<Record<DocumentType, SequenceRecord>>;
  issued: IssuedRecord[];
}

export class NumberingError extends Error {
  code: 'invalid' | 'storage' | 'not_found';
  constructor(code: NumberingError['code'], message: string) {
    super(message);
    this.code = code;
  }
}

function isDocumentType(value: unknown): value is DocumentType {
  return typeof value === 'string' && (DOCUMENT_TYPES as string[]).includes(value);
}

export function normalizeDocumentType(value: unknown): DocumentType {
  if (!isDocumentType(value)) {
    throw new NumberingError('invalid', 'Unknown document type.');
  }
  return value;
}

function cleanPrefix(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const clean = value.trim();
  return clean ? clean.slice(0, 16) : fallback;
}

function cleanNext(value: unknown, fallback: number): number {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 1) return fallback;
  return Math.min(999999, Math.floor(parsed));
}

export function resolveNumberSetting(
  type: DocumentType,
  settings?: NumberSettings | null
): NumberSetting {
  const fallback = DOCUMENT_DEFAULTS[type];
  const raw = settings && typeof settings === 'object' ? settings[type] : undefined;
  return {
    prefix: cleanPrefix(raw?.prefix, fallback.prefix),
    next: cleanNext(raw?.next, fallback.next)
  };
}

/** Highest number in a list, using the trailing digits and ignoring a -vN suffix. */
export function highestExistingSequence(numbers: unknown): number {
  if (!Array.isArray(numbers)) return 0;
  let highest = 0;
  for (const raw of numbers) {
    if (typeof raw !== 'string') continue;
    const base = raw.trim().replace(/-v\d+(?:\.\d+)?.*$/i, '');
    const match = base.match(/(\d+)\s*$/);
    if (!match) continue;
    const parsed = Number(match[1]);
    if (Number.isFinite(parsed) && parsed > highest) highest = parsed;
  }
  return highest;
}

function storePath(): string {
  return process.env.NUMBER_STORE || join(process.cwd(), '.data', 'numbering.json');
}

function readLocalFile(): NumberingFile {
  const path = storePath();
  if (!existsSync(path)) return { sequences: {}, issued: [] };
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<NumberingFile>;
    return {
      sequences: parsed.sequences && typeof parsed.sequences === 'object' ? parsed.sequences : {},
      issued: Array.isArray(parsed.issued) ? parsed.issued : []
    };
  } catch {
    throw new NumberingError('storage', 'The number store could not be read.');
  }
}

function writeLocalFile(data: NumberingFile): void {
  const path = storePath();
  try {
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.${Date.now()}.tmp`;
    writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
    renameSync(tmp, path);
  } catch {
    throw new NumberingError('storage', 'The number store could not be saved.');
  }
}

let localQueue: Promise<unknown> = Promise.resolve();

function withLocalLock<T>(work: () => T | Promise<T>): Promise<T> {
  const run = localQueue.then(work, work);
  localQueue = run.catch(() => undefined);
  return run;
}

async function fetchServerExistingNumbers(type: DocumentType): Promise<string[]> {
  const admin = getServerSupabaseAdmin();
  if (!admin) return [];
  try {
    if (type === 'job') {
      const { data } = await admin.from('projects').select('project_number').limit(1000);
      return (data ?? [])
        .map((row: { project_number?: string }) => row.project_number)
        .filter((value): value is string => Boolean(value));
    }
    if (type === 'quote') {
      const { data } = await admin.from('quotes_meta').select('quote_number').limit(1000);
      return (data ?? [])
        .map((row: { quote_number?: string }) => row.quote_number)
        .filter((value): value is string => Boolean(value));
    }
  } catch {
    // A missing table or a temporary read error must not stop a number from being issued.
  }
  return [];
}

function combineExisting(
  type: DocumentType,
  supplied: ExistingNumbers | undefined,
  serverExisting: string[]
): string[] {
  const list = Array.isArray(supplied?.[type]) ? supplied![type]! : [];
  return [...serverExisting, ...list];
}

async function readSupabaseIssuedByNumber(number: string): Promise<boolean> {
  const admin = getServerSupabaseAdmin();
  if (!admin) return false;
  const client = admin as unknown as {
    from: (table: string) => {
      select: (cols: string) => {
        eq: (col: string, val: string) => {
          maybeSingle: () => Promise<{ data: { number?: string } | null }>;
        };
      };
    };
  };
  try {
    const { data } = await client.from('issued_numbers').select('number').eq('number', number).maybeSingle();
    return Boolean(data?.number);
  } catch {
    return false;
  }
}

async function previewOne(
  type: DocumentType,
  settings: NumberSettings | undefined,
  existing: ExistingNumbers | undefined
): Promise<NumberPreview> {
  const setting = resolveNumberSetting(type, settings);
  const admin = getServerSupabaseAdmin();
  let storedNext = 1;
  if (admin) {
    try {
      const { data } = await admin
        .from('number_sequences' as never)
        .select('next_value' as never)
        .eq('type' as never, type)
        .eq('scope' as never, 'global')
        .maybeSingle();
      const value = Number((data as unknown as { next_value?: number } | null)?.next_value);
      if (Number.isFinite(value) && value > storedNext) storedNext = value;
    } catch {
      // The migration may not be applied yet. Fall back to the saved settings.
    }
  } else {
    try {
      const file = readLocalFile();
      const seq = file.sequences[type];
      if (seq && Number.isFinite(seq.nextValue)) storedNext = Math.max(storedNext, seq.nextValue);
    } catch {
      // Preview can still use settings and existing numbers.
    }
  }

  const serverExisting = await fetchServerExistingNumbers(type);
  const highest = highestExistingSequence(combineExisting(type, existing, serverExisting));
  let nextValue = Math.max(storedNext, setting.next, highest + 1);
  let number = `${setting.prefix}${nextValue}`;

  if (admin) {
    let guard = 0;
    while (guard < 1000 && (await readSupabaseIssuedByNumber(number))) {
      nextValue += 1;
      number = `${setting.prefix}${nextValue}`;
      guard += 1;
    }
  } else {
    try {
      const file = readLocalFile();
      let guard = 0;
      while (guard < 1000 && file.issued.some((item) => item.number === number)) {
        nextValue += 1;
        number = `${setting.prefix}${nextValue}`;
        guard += 1;
      }
    } catch {
      // Use the computed value.
    }
  }

  return { type, prefix: setting.prefix, nextValue, number };
}

/** Read the real next number for every type without using any number. */
export async function previewDocumentNumbers(
  settings?: NumberSettings | null,
  existing?: ExistingNumbers | null
): Promise<NumberPreview[]> {
  const rows: NumberPreview[] = [];
  for (const type of DOCUMENT_TYPES) {
    rows.push(await previewOne(type, settings || undefined, existing || undefined));
  }
  return rows;
}

async function allocateLocal(
  type: DocumentType,
  settings: NumberSettings | undefined,
  existing: ExistingNumbers | undefined,
  actor: string,
  recordRef: string | undefined
): Promise<NumberAllocation> {
  return withLocalLock(() => {
    const file = readLocalFile();
    const setting = resolveNumberSetting(type, settings);
    const highest = highestExistingSequence(existing?.[type] || []);
    const seq = file.sequences[type];
    let nextValue = Math.max(seq?.nextValue || 1, setting.next, highest + 1);

    let number = `${setting.prefix}${nextValue}`;
    let guard = 0;
    while (guard < 1000 && file.issued.some((item) => item.number === number)) {
      nextValue += 1;
      number = `${setting.prefix}${nextValue}`;
      guard += 1;
    }

    const now = new Date().toISOString();
    const record: IssuedRecord = {
      id: randomUUID(),
      type,
      number,
      prefix: setting.prefix,
      sequence: nextValue,
      status: 'issued',
      issuedAt: now,
      issuedBy: actor || 'staff',
      ...(recordRef ? { recordRef } : {})
    };

    file.sequences[type] = {
      prefix: setting.prefix,
      nextValue: nextValue + 1,
      updatedAt: now
    };
    file.issued = [...file.issued, record].slice(-5000);
    writeLocalFile(file);

    return {
      id: record.id,
      type: record.type,
      number: record.number,
      prefix: record.prefix,
      sequence: record.sequence,
      status: record.status,
      issuedAt: record.issuedAt,
      issuedBy: record.issuedBy,
      ...(record.recordRef ? { recordRef: record.recordRef } : {})
    };
  });
}

async function allocateSupabase(
  type: DocumentType,
  settings: NumberSettings | undefined,
  existing: ExistingNumbers | undefined,
  actor: string,
  recordRef: string | undefined
): Promise<NumberAllocation> {
  const admin = getServerSupabaseAdmin();
  if (!admin) throw new NumberingError('storage', 'The server database is not configured.');
  const setting = resolveNumberSetting(type, settings);
  const serverExisting = await fetchServerExistingNumbers(type);
  const highest = highestExistingSequence(combineExisting(type, existing, serverExisting));

  const client = admin as unknown as {
    rpc: (
      name: string,
      args: Record<string, unknown>
    ) => Promise<{ data: unknown; error: { message?: string } | null }>;
  };
  const { data, error } = await client.rpc('next_document_number', {
    p_type: type,
    p_prefix: setting.prefix,
    p_min_next: setting.next,
    p_highest_existing: highest,
    p_record_ref: recordRef || null,
    p_actor: actor || 'staff'
  });
  if (error) {
    throw new NumberingError(
      'storage',
      'The number service could not issue a number. Run the numbering migration or try again.'
    );
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== 'object') {
    throw new NumberingError('storage', 'The number service returned no number.');
  }
  const result = row as Record<string, unknown>;
  const number = String(result.number || '');
  const sequence = Number(result.sequence);
  if (!number || !Number.isFinite(sequence)) {
    throw new NumberingError('storage', 'The number service returned an invalid number.');
  }
  return {
    id: String(result.id || randomUUID()),
    type,
    number,
    prefix: setting.prefix,
    sequence,
    status: 'issued',
    issuedAt: new Date().toISOString(),
    issuedBy: actor || 'staff',
    ...(recordRef ? { recordRef } : {})
  };
}

/** Issue the next number for one document type. Never returns the same number twice. */
export async function allocateDocumentNumber(opts: {
  type: unknown;
  settings?: NumberSettings | null;
  existing?: ExistingNumbers | null;
  actor?: string;
  recordRef?: string;
}): Promise<NumberAllocation> {
  const type = normalizeDocumentType(opts.type);
  const actor = (opts.actor || 'staff').trim() || 'staff';
  const recordRef = opts.recordRef?.trim() || undefined;
  if (getServerSupabaseAdmin()) {
    return allocateSupabase(type, opts.settings || undefined, opts.existing || undefined, actor, recordRef);
  }
  return allocateLocal(type, opts.settings || undefined, opts.existing || undefined, actor, recordRef);
}

/** Mark an issued number as void. It stays recorded and is never reused. */
export async function voidDocumentNumber(
  id: string,
  reason: string,
  actor: string
): Promise<NumberAllocation> {
  const cleanId = String(id || '').trim();
  if (!cleanId) throw new NumberingError('invalid', 'A number record id is required.');
  const admin = getServerSupabaseAdmin();
  const now = new Date().toISOString();
  const cleanReason = (reason || 'The save that needed this number failed.').slice(0, 300);

  if (admin) {
    const client = admin as unknown as {
      from: (table: string) => {
        update: (patch: Record<string, unknown>) => {
          eq: (col: string, val: string) => {
            select: (cols: string) => {
              maybeSingle: () => Promise<{ data: Record<string, unknown> | null; error: { message?: string } | null }>;
            };
          };
        };
      };
    };
    const { data, error } = await client
      .from('issued_numbers')
      .update({ status: 'void', voided_at: now, void_reason: cleanReason, voided_by: actor || 'staff' })
      .eq('id', cleanId)
      .select('*')
      .maybeSingle();
    if (error || !data) {
      throw new NumberingError('storage', 'The void note could not be saved.');
    }
    return {
      id: String(data.id),
      type: normalizeDocumentType(data.type),
      number: String(data.number),
      prefix: String(data.prefix),
      sequence: Number(data.sequence),
      status: 'void',
      issuedAt: String(data.issued_at),
      issuedBy: String(data.issued_by || 'staff'),
      ...(data.record_ref ? { recordRef: String(data.record_ref) } : {})
    };
  }

  return withLocalLock(() => {
    const file = readLocalFile();
    const index = file.issued.findIndex((item) => item.id === cleanId);
    if (index < 0) throw new NumberingError('not_found', 'That number record was not found.');
    const existing = file.issued[index];
    if (existing.status === 'void') return existing;
    const updated: IssuedRecord = {
      ...existing,
      status: 'void',
      voidedAt: now,
      voidReason: cleanReason
    };
    file.issued[index] = updated;
    writeLocalFile(file);
    return updated;
  });
}
