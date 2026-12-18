import { Project } from '../types/crm';
import {
  LONGRUN_PROFILES,
  LongRunProfileKey,
  LongRunSheetItem,
  RoofFacet
} from '../types/longrun';
import { calculateOffcutStats } from './longRunRoofEngine';
import { GroupedCutListItem, SectionEngineStats } from '../types/sections';

/** A sheet needs attention while it is open and has an angled cut or a reused offcut. */
export function sheetNeedsAttention(sheet: LongRunSheetItem): boolean {
  if (sheet.status === 'fixed') return false;
  return Boolean(
    sheet.isFlippedOffcutPiece ||
      sheet.topCut !== 'square' ||
      sheet.bottomCut !== 'square'
  );
}

export function getAttentionSheets(facets: RoofFacet[]): LongRunSheetItem[] {
  return facets.flatMap((facet) => facet.sheets).filter(sheetNeedsAttention);
}

export function getCutSheetStatusLabel(status: LongRunSheetItem['status']): string {
  switch (status) {
    case 'measured':
      return 'Measured';
    case 'cut':
      return 'Cut on ground';
    case 'lifted':
      return 'Lifted to roof';
    case 'fixed':
      return 'Fixed';
    default:
      return 'Pending';
  }
}

/** Ground cutter text. Same facts and layout as the old cut-list copy action. */
export function buildCutPackCopyText(
  project: Project,
  facets: RoofFacet[],
  profileKey: LongRunProfileKey,
  gauge: string,
  colorName: string
): string {
  const profileDef = LONGRUN_PROFILES[profileKey];
  const allSheets = facets.flatMap((f) => f.sheets);
  const stats = calculateOffcutStats(facets);
  let text = `======================================================================
GROUND CUTTER ROOFING SHEET CUT LIST
Project: ${project.projectNumber} · ${project.title}
Profile: ${profileDef.name} (${colorName}, ${gauge})
Total Sheets: ${allSheets.length} | Offcut Reused: ${stats.offcutsReusedCount}
======================================================================\n\n`;

  facets.forEach((facet) => {
    text += `[${facet.name} · ${facet.pitchDeg}° PITCH]\n`;
    facet.sheets.forEach((s) => {
      text += `  • [${s.sheetNumber}] Cut: ${s.cutLengthMm}mm (Order: ${s.orderLengthMm}mm) | Top: ${s.topCut.toUpperCase()} (${s.topAngleDeg}°) | Bottom: ${s.bottomCut.toUpperCase()}`;
      if (s.isFlippedOffcutPiece) {
        text += `  [★ REUSED FROM OFFCUT: ${s.offcutSourceNotes || 'Flipped 180°'}]`;
      } else if (s.offcutDestinationNotes) {
        text += `  [➔ KEEP OFFCUT: ${s.offcutLengthMm}mm -> ${s.offcutDestinationNotes}]`;
      }
      text += ` | Status: ${s.status.toUpperCase()}\n`;
    });
    text += `\n`;
  });

  return text;
}

/** Cut list CSV. Same columns and rows as the old export. */
export function buildCutPackCsv(facets: RoofFacet[]): string {
  const allSheets = facets.flatMap((f) => f.sheets);
  const headers = [
    'Sheet Number',
    'Roof Facet',
    'Pitch (Deg)',
    'Order Length (mm)',
    'Cut Length (mm)',
    'Top Cut Type',
    'Top Angle (Deg)',
    'Bottom Cut Type',
    'Bottom Angle (Deg)',
    'Offcut Length (mm)',
    'Offcut Destination / Source',
    'Status'
  ];

  const rows = allSheets.map((s) => [
    s.sheetNumber,
    `"${s.facetName}"`,
    s.pitchDeg,
    s.orderLengthMm,
    s.cutLengthMm,
    s.topCut,
    s.topAngleDeg,
    s.bottomCut,
    s.bottomAngleDeg,
    s.offcutLengthMm,
    `"${s.isFlippedOffcutPiece ? s.offcutSourceNotes : s.offcutDestinationNotes || ''}"`,
    s.status
  ]);

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

/** Grouped roll-former cut list CSV. Same columns and rows as the old drawer export. */
export function buildSectionCutPackCsv(cutList: GroupedCutListItem[]): string {
  const headers = [
    'Section Code',
    'Section Description',
    'Ordered Length (m)',
    'Sheets Ordered (Blanks)',
    'Pieces on Roof',
    'Reused from Offcuts',
    'Offcuts Harvested',
    'Workflow Instructions'
  ];

  const rows = cutList.map((item) => [
    item.sectionCode,
    `"${item.sectionLabel}"`,
    item.orderLengthM.toFixed(3),
    item.sheetCountOrdered,
    item.piecesOnRoof,
    item.reusedFromOffcuts,
    item.offcutsHarvested,
    `"${item.notes}"`
  ]);

  return [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
}

export function buildSectionCutPackCopyText(
  cutList: GroupedCutListItem[],
  projectName: string,
  stats: SectionEngineStats
): string {
  let text = `ROLL-FORMER CUT PACK (GROUPED BY SECTION)
Project: ${projectName}
Ordered Sheets: ${stats.totalSheetsOrdered} | Steel Saved: +${stats.metresSaved} m | Utilisation: ${stats.utilisationPercent}% | Cost Recovery: $${stats.estimatedValueNZD}

`;
  cutList.forEach((item) => {
    text += `[${item.sectionCode}] ${item.sectionLabel}\n`;
    text += `  Order blank: ${item.orderLengthM > 0 ? `${item.orderLengthM.toFixed(3)} m` : 'Offcut (0m)'} | Sheets: ${item.sheetCountOrdered} | Pieces on roof: ${item.piecesOnRoof}\n`;
    text += `  Offcut source: ${item.reusedFromOffcuts > 0 ? `+${item.reusedFromOffcuts} reused` : 'Mill direct'} | Offcuts harvested: ${item.offcutsHarvested}\n`;
    if (item.notes) text += `  Crew notes: ${item.notes}\n`;
    text += `\n`;
  });
  return text;
}
