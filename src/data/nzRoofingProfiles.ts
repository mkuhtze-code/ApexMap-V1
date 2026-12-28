import { CoilMaterial, ExposureZone, RoofingProfile, WindZone } from '../types/crm';

export interface NzProfileSpec {
  familyId: 'trs_corrugate' | 'trs_5' | 'trs_super_seam' | 'trs_trimform';
  displayName: string;
  supplier: string;
  effectiveCoverMm: number;
  effectiveCoverDisplay: string;
  minPitchDeg: number;
  bmtOptionsMm: string[];
  defaultBmtMm: '0.40mm' | '0.55mm';
  seamOrRibHeightMm: string;
  substrateNote: string;
  typicalUse: string;
  spanNote: string;
  plainEnglishWhy: string;
}

export const NZ_ROOFING_PROFILES: Record<NzProfileSpec['familyId'], NzProfileSpec> = {
  trs_corrugate: {
    familyId: 'trs_corrugate',
    displayName: 'TRS Corrugate',
    supplier: 'The Roofing Store',
    effectiveCoverMm: 762,
    effectiveCoverDisplay: '762 mm',
    minPitchDeg: 8,
    bmtOptionsMm: ['0.40 mm', '0.55 mm'],
    defaultBmtMm: '0.40mm',
    seamOrRibHeightMm: '16.5 mm wave',
    substrateNote: 'Standard timber or steel purlins over breathable synthetic roof underlay.',
    typicalUse: 'Classic residential & character homes',
    spanNote: 'Proven NZ residential spans across purlin centres (up to 900 mm depending on gauge & wind zone).',
    plainEnglishWhy:
      'Timeless NZ corrugated profile with 762 mm effective cover, quick water shedding at 8°+ pitches, and straightforward future maintenance.'
  },
  trs_5: {
    familyId: 'trs_5',
    displayName: 'TRS 5 (5-Rib Trapezoidal / Plumbdeck)',
    supplier: 'The Roofing Store',
    effectiveCoverMm: 760,
    effectiveCoverDisplay: '760–765 mm',
    minPitchDeg: 3,
    bmtOptionsMm: ['0.40 mm', '0.55 mm'],
    defaultBmtMm: '0.40mm',
    seamOrRibHeightMm: '27 mm trapezoidal rib',
    substrateNote: 'Standard timber or steel purlins; supports wider purlin spacing than corrugate.',
    typicalUse: 'Modern residential & low-pitch roofs',
    spanNote: 'Stronger rib geometry enables longer spans than corrugate and handles low pitches down to 3°.',
    plainEnglishWhy:
      'Crisp 5-rib trapezoidal profile (760–765 mm cover) engineered for lower roof pitches down to 3° and longer sheet runs with high structural stiffness.'
  },
  trs_super_seam: {
    familyId: 'trs_super_seam',
    displayName: 'TRS Super Seam / Standing Seam Tray',
    supplier: 'The Roofing Store / Archtech Roll-Formed',
    effectiveCoverMm: 400,
    effectiveCoverDisplay: '340–465 mm variable pan',
    minPitchDeg: 3,
    bmtOptionsMm: ['0.55 mm', '0.60 mm'],
    defaultBmtMm: '0.55mm',
    seamOrRibHeightMm: '38–45 mm standing seam',
    substrateNote:
      'Substrate-dependent architectural system (typically continuous 18 mm CD plywood / rigid air barrier with breathable underlay & concealed 316SS sliding clips).',
    typicalUse: 'Architectural & coastal tray systems',
    spanNote:
      'Concealed sliding clips allow unrestricted thermal expansion on long trays without exposed roof-face fasteners.',
    plainEnglishWhy:
      'Concealed-clip architectural tray with variable pan widths (340–465 mm) and 38–45 mm standing seams, isolating weatherproofing from exposed screw penetrations.'
  },
  trs_trimform: {
    familyId: 'trs_trimform',
    displayName: 'TRS Trimform / Commercial Rib',
    supplier: 'The Roofing Store',
    effectiveCoverMm: 760,
    effectiveCoverDisplay: '760 mm',
    minPitchDeg: 3,
    bmtOptionsMm: ['0.40 mm', '0.55 mm'],
    defaultBmtMm: '0.55mm',
    seamOrRibHeightMm: '28 mm commercial rib',
    substrateNote: 'Commercial steel or heavy timber purlins with anti-capillary side laps.',
    typicalUse: 'Light commercial & wide-span low-pitch roofs',
    spanNote: 'High flow capacity and crisp shadow ribs built for wide roof planes.',
    plainEnglishWhy:
      'Deep-ribbed commercial profile offering 760 mm effective cover, robust wind uplift resistance, and reliable drainage on large low-slope planes.'
  }
};

export function resolveNzProfileSpec(profileName?: RoofingProfile | string): NzProfileSpec {
  const lower = (profileName || '').toLowerCase();
  if (lower.includes('corrugat')) return NZ_ROOFING_PROFILES.trs_corrugate;
  if (lower.includes('plumbdeck') || lower.includes('trs 5') || lower.includes('trapezoid')) {
    return NZ_ROOFING_PROFILES.trs_5;
  }
  if (lower.includes('trimform') || lower.includes('commercial')) {
    return NZ_ROOFING_PROFILES.trs_trimform;
  }
  if (
    lower.includes('seam') ||
    lower.includes('snaplock') ||
    lower.includes('interlock') ||
    lower.includes('flat lock') ||
    lower.includes('weatherboard') ||
    lower.includes('tray')
  ) {
    return NZ_ROOFING_PROFILES.trs_super_seam;
  }
  return NZ_ROOFING_PROFILES.trs_corrugate;
}

export interface RoofComplianceEvaluation {
  spec: NzProfileSpec;
  actualPitchDeg: number;
  pitchConflict: boolean;
  pitchMessage: string;
  selectedGaugeMm: '0.40mm' | '0.55mm' | '0.60mm';
  recommendedGaugeMm: '0.40mm' | '0.55mm';
  gaugeUpgradeSuggested: boolean;
  gaugeRationale: string;
  coatingBrand: 'Colorsteel® / Kiwicolour®' | 'Architectural Alloy / Non-Ferrous';
  coatingGradeSummary: string;
  complianceBullets: string[];
}

export function evaluateRoofCompliance(params: {
  profileName?: RoofingProfile | string;
  materialName?: CoilMaterial | string;
  windZone?: WindZone | string;
  exposureZone?: ExposureZone | string;
  pitchDeg?: number;
  maxRunM?: number;
}): RoofComplianceEvaluation {
  const spec = resolveNzProfileSpec(params.profileName);
  const actualPitchDeg =
    typeof params.pitchDeg === 'number' && Number.isFinite(params.pitchDeg) && params.pitchDeg > 0
      ? params.pitchDeg
      : spec.minPitchDeg === 8
      ? 15
      : 6;

  const pitchConflict = actualPitchDeg < spec.minPitchDeg;
  const pitchMessage = pitchConflict
    ? `Model pitch (${actualPitchDeg.toFixed(1)} °) is below ${spec.displayName} NZMRM minimum (${spec.minPitchDeg} °). Switch to TRS 5 (3° min) or standing seam, or increase pitch.`
    : `${actualPitchDeg.toFixed(1)} ° meets ${spec.displayName} minimum fall (${spec.minPitchDeg} ° min under E2/AS1).`;

  const wind = (params.windZone || 'High').toString();
  const isHighWind = wind === 'Very High' || wind === 'Extra High';
  const maxRunM = typeof params.maxRunM === 'number' && Number.isFinite(params.maxRunM) ? params.maxRunM : 0;
  const isLongRun = maxRunM >= 9;

  const profileLower = (params.profileName || '').toLowerCase();
  const matLower = (params.materialName || '').toLowerCase();

  let selectedGaugeMm: '0.40mm' | '0.55mm' | '0.60mm' = spec.defaultBmtMm;
  if (profileLower.includes('0.40') || matLower.includes('0.40')) selectedGaugeMm = '0.40mm';
  else if (profileLower.includes('0.55') || matLower.includes('0.55')) selectedGaugeMm = '0.55mm';
  else if (matLower.includes('copper') || matLower.includes('zinc')) selectedGaugeMm = '0.60mm';

  const recommendedGaugeMm: '0.40mm' | '0.55mm' =
    spec.familyId === 'trs_super_seam' || isHighWind || isLongRun ? '0.55mm' : '0.40mm';

  const gaugeUpgradeSuggested =
    selectedGaugeMm === '0.40mm' && recommendedGaugeMm === '0.55mm';

  const gaugeRationale =
    spec.familyId === 'trs_super_seam'
      ? 'Architectural standing seam trays specify 0.55 mm BMT for flat-pan oil-canning control and crisp double-lock seams.'
      : isHighWind || isLongRun
      ? `0.55 mm BMT recommended for ${wind} wind zone${isLongRun ? ` and ${maxRunM.toFixed(1)} m continuous sheet runs` : ''} (0.40 mm is standard for sheltered residential spans).`
      : `0.40 mm BMT is the NZ residential default for ${wind} wind zones; 0.55 mm option available for heavier foot traffic or long spans.`;

  const isNonFerrous =
    matLower.includes('copper') ||
    matLower.includes('zinc') ||
    matLower.includes('corten') ||
    matLower.includes('duralume') ||
    matLower.includes('euramax');

  const coatingBrand = isNonFerrous
    ? 'Architectural Alloy / Non-Ferrous'
    : 'Colorsteel® / Kiwicolour®';

  const exp = (params.exposureZone || 'Zone C (Medium)').toString();
  const isCoastal = exp.includes('Zone D') || exp.includes('Severe') || matLower.includes('zenex') || matLower.includes('vitorzx');

  const coatingGradeSummary = isCoastal
    ? `Coastal-rated finish specified for ${exp} to resist salt-spray corrosion.`
    : `${params.materialName || 'Kiwicolour® / Colorsteel®'} matched to ${exp}.`;

  const complianceBullets: string[] = [
    `Effective cover ${spec.effectiveCoverDisplay} (${spec.seamOrRibHeightMm}) sourced to NZMRM Metal Roofing Code of Practice.`,
    `Eave, barge, ridge, and valley/apron turn-ups detailed per NZBC E2/AS1 for ${wind} wind zone at ${actualPitchDeg.toFixed(1)} ° pitch.`,
    isCoastal
      ? `Severe coastal (${exp}) fixing and stainless / Class 4–5 fastener schedule applied.`
      : `Class 4 / coastal-compliant fasteners, breathable synthetic roof underlay, and soft-edge turn-downs included.`,
    spec.familyId === 'trs_super_seam'
      ? `Continuous structural plywood / rigid backing check required before tray clipping.`
      : `Installed over inspected purlins with full weather-tight stop-ends at high side.`
  ];

  return {
    spec,
    actualPitchDeg,
    pitchConflict,
    pitchMessage,
    selectedGaugeMm,
    recommendedGaugeMm,
    gaugeUpgradeSuggested,
    gaugeRationale,
    coatingBrand,
    coatingGradeSummary,
    complianceBullets
  };
}
