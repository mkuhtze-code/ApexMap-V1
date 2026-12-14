/**
 * Forgiving CSV importer for wall cladding supplier price files.
 *
 * Nothing saves from this module. It returns a preview list so the user can
 * check every row before it is added to the wall profile library.
 */

import { normaliseWallProfile, type WallProfile } from '../types/wallProfiles';
import { NZ_WALL_CLADDING_DEFAULTS } from '../types/wallProfiles';

export const WALL_PROFILE_CSV_COLUMNS = [
  'name',
  'supplier',
  'category',
  'cover_width_mm',
  'thickness_mm',
  'course_height_mm',
  'rib_height_mm',
  'rib_centres_mm',
  'stock_lengths_mm',
  'end_lap_mm',
  'finish',
  'colour_name',
  'colour_hex',
  'price_per_lm',
  'flashing_rate_per_lm',
  'batten_rate_per_lm',
  'cavity_rate_per_m2',
  'cavity_depth_mm',
  'batten_width_mm',
  'batten_depth_mm',
  'batten_centres_mm',
  'fixings_per_m2',
  'corner_flashing_mm',
  'base_flashing_mm',
  'head_flashing_mm',
  'jamb_flashing_mm',
  'waste_percent',
  'notes'
] as const;

const TEMPLATE_ROW = [
  'Sculptform Click-on Example',
  'Sculptform',
  'extruded_aluminium',
  '100',
  '2',
  '100',
  '38',
  '',
  '4800;6000',
  '0',
  'anodised',
  'Clear Anodised',
  '#b9bec1',
  '48',
  '36',
  '4.2',
  '6.5',
  '20',
  '45',
  '20',
  '600',
  '10',
  '100',
  '100',
  '100',
  '80',
  '7',
  'Example row. Replace with your supplier values.'
];

/** Header + one example row, ready to download and fill in. */
export function buildWallProfileCsvTemplate(): string {
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return [
    WALL_PROFILE_CSV_COLUMNS.join(','),
    TEMPLATE_ROW.map(esc).join(',')
  ].join('\n');
}

/** Column name aliases seen in supplier files. */
const HEADER_ALIASES: Record<string, string> = {
  profile: 'name',
  profile_name: 'name',
  product: 'name',
  product_name: 'name',
  description: 'name',
  item: 'name',
  code: 'name',
  brand: 'supplier',
  manufacturer: 'supplier',
  type: 'category',
  profile_type: 'category',
  cover: 'cover_width_mm',
  cover_width: 'cover_width_mm',
  effective_cover: 'cover_width_mm',
  effective_cover_mm: 'cover_width_mm',
  width: 'cover_width_mm',
  width_mm: 'cover_width_mm',
  thickness: 'thickness_mm',
  bmt: 'thickness_mm',
  gauge: 'thickness_mm',
  thickness_mm: 'thickness_mm',
  board_thickness_mm: 'thickness_mm',
  course: 'course_height_mm',
  course_height: 'course_height_mm',
  board_height: 'course_height_mm',
  height_mm: 'course_height_mm',
  rib: 'rib_height_mm',
  rib_height: 'rib_height_mm',
  depth: 'rib_height_mm',
  depth_mm: 'rib_height_mm',
  rib_centres: 'rib_centres_mm',
  rib_pitch: 'rib_centres_mm',
  rib_pitch_mm: 'rib_centres_mm',
  stock_lengths: 'stock_lengths_mm',
  stock_lengths_mm: 'stock_lengths_mm',
  stock_length: 'stock_lengths_mm',
  lengths: 'stock_lengths_mm',
  length_mm: 'stock_lengths_mm',
  stock_length_mm: 'stock_lengths_mm',
  end_lap: 'end_lap_mm',
  end_lap_mm: 'end_lap_mm',
  lap_mm: 'end_lap_mm',
  finish: 'finish',
  coating: 'finish',
  colour: 'colour_name',
  color: 'colour_name',
  colour_name: 'colour_name',
  color_name: 'colour_name',
  colour_hex: 'colour_hex',
  color_hex: 'colour_hex',
  hex: 'colour_hex',
  price: 'price_per_lm',
  rate: 'price_per_lm',
  price_per_lm: 'price_per_lm',
  rate_per_lm: 'price_per_lm',
  cost_per_lm: 'price_per_lm',
  cost: 'price_per_lm',
  price_per_m2: 'price_per_m2',
  rate_per_m2: 'price_per_m2',
  cav_depth: 'cavity_depth_mm',
  cavity: 'cavity_depth_mm',
  cavity_depth: 'cavity_depth_mm',
  cavity_depth_mm: 'cavity_depth_mm',
  batten: 'batten_width_mm',
  batten_width: 'batten_width_mm',
  batten_width_mm: 'batten_width_mm',
  batten_depth: 'batten_depth_mm',
  batten_depth_mm: 'batten_depth_mm',
  batten_centres: 'batten_centres_mm',
  batten_spacing: 'batten_centres_mm',
  batten_centres_mm: 'batten_centres_mm',
  battens_centres: 'batten_centres_mm',
  fixing_rate: 'fixings_per_m2',
  fixings: 'fixings_per_m2',
  fixings_per_m2: 'fixings_per_m2',
  screws_per_m2: 'fixings_per_m2',
  waste: 'waste_percent',
  waste_percent: 'waste_percent',
  note: 'notes',
  notes: 'notes'
};

export interface WallProfileCsvPreviewRow {
  line: number;
  name: string;
  status: 'ok' | 'warning' | 'error';
  messages: string[];
  profile?: WallProfile;
}

export interface WallProfileCsvPreview {
  rows: WallProfileCsvPreviewRow[];
  headersFound: string[];
  missingColumns: string[];
  okCount: number;
  warningCount: number;
  errorCount: number;
}

function splitCsvLines(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',' || ch === ';' || ch === '\t') {
      // Semicolon doubles as a list separator in stock lengths (4800;6000),
      // so only treat it as a column separator when the header has no commas.
      if (ch === ';' && src.includes(',')) {
        cell += ch;
      } else {
        row.push(cell);
        cell = '';
      }
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i += 1;
      row.push(cell);
      cell = '';
      if (row.some((c) => c.trim() !== '')) out.push(row);
      row = [];
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  if (row.some((c) => c.trim() !== '')) out.push(row);
  return out;
}

function normHeader(h: string): string {
  return h
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function parseNumber(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/,/g, '');
  if (!s) return null;
  const m = s.match(/^-?\d+(\.\d+)?/);
  if (!m) return null;
  const n = Number(m[0]);
  return Number.isFinite(n) ? n : null;
}

function parseLengthMm(raw: string): number | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  const n = parseNumber(s);
  if (n === null) return null;
  if (/(^|[^m])m($|[^m])/.test(s) && !s.includes('mm')) return Math.round(n * 1000);
  return n < 40 ? n * 1000 : n; // "4.8" means 4.8 m
}

function parseSchoolList(raw: string): number[] {
  return raw
    .split(/[;|/ ]+/)
    .map((part) => parseLengthMm(part))
    .filter((n): n is number => n !== null && n >= 300)
    .map((n) => Math.round(n));
}

function parseCategory(raw: string): WallProfile['category'] | null {
  const s = raw.toLowerCase();
  if (!s) return null;
  if (/weather|bevel|linea|shiplap|board/.test(s)) return 'horizontal_weatherboard';
  if (/sculpt|nu.?wall|extrud|alumin/.test(s)) return 'extruded_aluminium';
  if (/tray|long.?run|metal|corrug|trapez|standing.?seam|plumb|trim/.test(s)) return 'longrun_tray';
  if (/panel|sheet|cement|ply/.test(s)) return 'panel';
  return 'other';
}

function parseFinish(raw: string): WallProfile['finish'] | null {
  const s = raw.toLowerCase();
  if (!s) return null;
  if (/anod/.test(s)) return 'anodised';
  if (/powder/.test(s)) return 'powder_coat';
  if (/paint|acrylic|enamel/.test(s)) return 'paint';
  return null;
}

/**
 * Parses supplier CSV text into a preview. Bad rows are kept in the preview
 * with a reason so the user can fix the file and load it again.
 */
export function parseWallProfileCsv(text: string): WallProfileCsvPreview {
  const table = splitCsvLines(text || '');
  if (table.length === 0) {
    return { rows: [], headersFound: [], missingColumns: ['name', 'cover_width_mm'], okCount: 0, warningCount: 0, errorCount: 0 };
  }
  const headerCells = table[0].map(normHeader);
  const headersFound: string[] = [];
  const mapped: string[] = headerCells.map((h) => {
    const key = HEADER_ALIASES[h] || h;
    const known =
      (WALL_PROFILE_CSV_COLUMNS as readonly string[]).includes(key) || key === 'price_per_m2'
        ? key
        : '';
    if (known) headersFound.push(known);
    return known;
  });

  const missingColumns = ['name', 'cover_width_mm'].filter((c) => !headersFound.includes(c));
  const rows: WallProfileCsvPreviewRow[] = [];

  for (let r = 1; r < table.length; r++) {
    const cells = table[r];
    const get = (col: string): string => {
      const idx = mapped.indexOf(col);
      return idx >= 0 ? (cells[idx] || '').trim() : '';
    };
    const name = get('name');
    const messages: string[] = [];
    if (!name) {
      rows.push({ line: r + 1, name: '(no name)', status: 'error', messages: ['Missing profile name.'] });
      continue;
    }
    const cover = parseNumber(get('cover_width_mm'));
    if (cover === null || cover <= 0) {
      rows.push({ line: r + 1, name, status: 'error', messages: ['Missing or unreadable cover width.'] });
      continue;
    }
    const category = parseCategory(get('category'));
    const thickness = parseNumber(get('thickness_mm'));
    const course = parseNumber(get('course_height_mm'));
    const ribHeight = parseNumber(get('rib_height_mm'));
    const ribCentres = parseNumber(get('rib_centres_mm'));
    const stock = parseSchoolList(get('stock_lengths_mm'));
    const endLap = parseNumber(get('end_lap_mm'));
    const finish = parseFinish(get('finish'));
    const priceLm = parseNumber(get('price_per_lm'));
    const priceM2 = parseNumber(get('price_per_m2'));

    if (!get('category')) messages.push('No category column value: set to Other.');
    if (!get('supplier')) messages.push('No supplier given.');
    if (!get('colour_hex')) messages.push('No colour hex given: default colour used.');
    if (stock.length === 0) messages.push('No stock lengths given: default stock length used.');
    if (finish === null) messages.push('No finish given: default paint used.');
    if (priceLm === null && priceM2 === null) messages.push('No price given: price is zero until edited.');

    let resolvedPricePerLm = priceLm ?? 0;
    if (priceLm === null && priceM2 !== null && cover > 0) {
      // Convert a per m² price to a per lineal metre rate using cover width.
      resolvedPricePerLm = +((priceM2 * cover) / 1000).toFixed(2);
    }

    const profile = normaliseWallProfile({
      id: `wp-imp-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')}`,
      name,
      supplier: get('supplier'),
      category: category || 'other',
      direction: category === 'longrun_tray' ? 'vertical' : 'horizontal',
      coverWidthMm: cover,
      sheetThicknessMm: thickness ?? undefined,
      courseHeightMm: course ?? cover,
      ribHeightMm: ribHeight ?? undefined,
      ribCentresMm: ribCentres ?? undefined,
      stockLengthsMm: stock,
      endLapMm: endLap ?? undefined,
      finish: finish || undefined,
      colourName: get('colour_name') || undefined,
      colourHex: get('colour_hex') || undefined,
      pricePerLm: resolvedPricePerLm,
      flashingRatePerLm: parseNumber(get('flashing_rate_per_lm')) ?? undefined,
      battenRatePerLm: parseNumber(get('batten_rate_per_lm')) ?? undefined,
      cavityRatePerM2: parseNumber(get('cavity_rate_per_m2')) ?? undefined,
      cavityDepthMm: parseNumber(get('cavity_depth_mm')) ?? NZ_WALL_CLADDING_DEFAULTS.cavityDepthMm,
      battenWidthMm: parseNumber(get('batten_width_mm')) ?? NZ_WALL_CLADDING_DEFAULTS.battenWidthMm,
      battenDepthMm: parseNumber(get('batten_depth_mm')) ?? NZ_WALL_CLADDING_DEFAULTS.battenDepthMm,
      battenCentresMm: parseNumber(get('batten_centres_mm')) ?? NZ_WALL_CLADDING_DEFAULTS.battenCentresMm,
      fixingsPerM2: parseNumber(get('fixings_per_m2')) ?? undefined,
      cornerFlashingMm: parseNumber(get('corner_flashing_mm')) ?? undefined,
      baseFlashingMm: parseNumber(get('base_flashing_mm')) ?? undefined,
      headFlashingMm: parseNumber(get('head_flashing_mm')) ?? undefined,
      jambFlashingMm: parseNumber(get('jamb_flashing_mm')) ?? undefined,
      wasteAllowancePercent: parseNumber(get('waste_percent')) ?? undefined,
      note: get('notes') || undefined,
      isSample: false
    });

    rows.push({
      line: r + 1,
      name,
      status: messages.length > 0 ? 'warning' : 'ok',
      messages,
      profile
    });
  }

  return {
    rows,
    headersFound: Array.from(new Set(headersFound)),
    missingColumns,
    okCount: rows.filter((r) => r.status === 'ok').length,
    warningCount: rows.filter((r) => r.status === 'warning').length,
    errorCount: rows.filter((r) => r.status === 'error').length
  };
}
