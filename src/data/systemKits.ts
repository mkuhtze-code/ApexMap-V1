import type { SystemKit } from '../types/systemKit';

/**
 * Super Seam 38mm, Vitor+ PVDF, 450mm pan.
 * Seeded from the master price book and the NZ roofing profile data.
 * Quantities come from measured roof facts. Rates come from the price book.
 * Every line states its basis. Assumptions are flagged in the bill.
 */
export const SUPER_SEAM_38_KIT: SystemKit = {
  id: 'KIT-SS38-VIT',
  version: '1.2.0',
  name: 'Super Seam 38mm — Vitor+ 450mm pan',
  profile: 'Archtech Super Seam 38mm',
  material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
  panWidthMm: 450,
  minPitchDeg: 3,
  rulesVersion: '2026-12-13',

  lines: [
    // ---------------------------------------------------------------- envelope
    {
      id: 'SS38-01',
      section: 'Roof envelope',
      description: 'Super Seam 38mm tray, 450mm pan, Vitor+',
      driver: 'trayLm',
      wastePercent: 8,
      itemCode: 'TRS-SS38-VIT',
      basis: { kind: 'assumption', note: '8% cutting allowance. Confirm against the measured run lengths.' },
      note: 'Tray linear metres = roof area ÷ pan width.'
    },
    {
      id: 'SS38-02',
      section: 'Roof envelope',
      description: '316 stainless sliding clips (2 per tray lm)',
      driver: 'trayLm',
      factor: 2,
      divisor: 500,
      wastePercent: 2,
      roundUpToWhole: true,
      itemCode: 'TRS-CLIP-316S',
      basis: { kind: 'assumption', note: '2 clips per tray lm assumes purlins at 500mm centres. Confirm purlin spacing.' },
      note: 'Boxes of 500. One clip every 500mm along the pan.'
    },
    {
      id: 'SS38-03',
      section: 'Roof envelope',
      description: 'Fixed restraint clips at ridge and eaves',
      driver: 'trayLm',
      factor: 0.2,
      divisor: 500,
      wastePercent: 2,
      roundUpToWhole: true,
      itemCode: 'TRS-CLIP-FIX',
      basis: { kind: 'assumption', note: '1 fixed clip per 5 tray lm. Confirm the wind uplift schedule.' },
      note: 'Boxes of 500. Wind suction restraint at ridge and eaves.'
    },
    {
      id: 'SS38-04',
      section: 'Roof envelope',
      description: 'Breather underlay, laps included',
      driver: 'roofAreaM2',
      factor: 1.15,
      divisor: 50,
      roundUpToWhole: true,
      when: { subject: 'pitchDeg', op: 'gte', value: 5 },
      itemCode: 'TRS-UND-BRTH',
      basis: { kind: 'assumption', note: '15% for laps and cuts. Confirm the underlay manufacturer\'s lap table.' },
      note: 'Rolls cover 50m².'
    },
    {
      id: 'SS38-05',
      section: 'Roof envelope',
      description: 'Self-adhesive vapour barrier, low pitch',
      driver: 'roofAreaM2',
      factor: 1.15,
      divisor: 30,
      roundUpToWhole: true,
      when: { subject: 'pitchDeg', op: 'lt', value: 5 },
      itemCode: 'MEM-SA-HT',
      basis: { kind: 'assumption', note: '15% for laps and cuts. Confirm the membrane data sheet.' },
      note: 'Replaces the breather underlay below 5°. Rolls cover 30m².'
    },
    {
      id: 'SS38-06',
      section: 'Roof envelope',
      description: 'Class 4 colour-matched washer screws (8 per m²)',
      driver: 'roofAreaM2',
      factor: 8,
      divisor: 1000,
      wastePercent: 5,
      roundUpToWhole: true,
      itemCode: 'SCR-KC-CL4',
      basis: { kind: 'assumption', note: '8 screws per m². Confirm the purlin and clip fixing schedule.' },
      note: 'Tubs of 1000.'
    },
    {
      id: 'SS38-07',
      section: 'Roof envelope',
      description: 'Continuous eaves secret cleat',
      driver: 'eaveLm',
      wastePercent: 5,
      when: { subject: 'eaveLm', op: 'gt', value: 0 },
      itemCode: 'TRS-CLEAT-CONT',
      basis: { kind: 'assumption', note: '5% cutting allowance.' }
    },

    // ---------------------------------------------------------------- flashings
    {
      id: 'SS38-08',
      section: 'Flashings',
      description: 'Ventilated ridge cap, 301-450mm girth',
      driver: 'ridgeLm',
      wastePercent: 8,
      when: { subject: 'ridgeLm', op: 'gt', value: 0 },
      itemCode: 'FL-G301-450-VIT',
      basis: { kind: 'assumption', note: '8% cutting allowance.' }
    },
    {
      id: 'SS38-09',
      section: 'Flashings',
      description: 'Hip capping, 301-450mm girth',
      driver: 'hipLm',
      wastePercent: 8,
      when: { subject: 'hipLm', op: 'gt', value: 0 },
      itemCode: 'FL-G301-450-VIT',
      basis: { kind: 'assumption', note: '8% cutting allowance.' }
    },
    {
      id: 'SS38-10',
      section: 'Flashings',
      description: 'Barge roll flashing, 151-300mm girth',
      driver: 'bargeLm',
      wastePercent: 8,
      when: { subject: 'bargeLm', op: 'gt', value: 0 },
      itemCode: 'FL-G151-300-VIT',
      basis: { kind: 'assumption', note: '8% cutting allowance.' }
    },
    {
      id: 'SS38-11',
      section: 'Flashings',
      description: 'Eaves starter flashing, 0-150mm girth',
      driver: 'eaveLm',
      wastePercent: 8,
      when: { subject: 'eaveLm', op: 'gt', value: 0 },
      itemCode: 'FL-G0-150-VIT',
      basis: { kind: 'assumption', note: '8% cutting allowance.' }
    },
    {
      id: 'SS38-12',
      section: 'Flashings',
      description: 'Apron / abutment flashing, 151-300mm girth',
      driver: 'abutmentLm',
      wastePercent: 8,
      when: { subject: 'abutmentLm', op: 'gt', value: 0 },
      itemCode: 'FL-G151-300-VIT',
      basis: { kind: 'assumption', note: '8% cutting allowance.' }
    },
    {
      id: 'SS38-13',
      section: 'Flashings',
      description: 'Valley gutter, 451-600mm girth',
      driver: 'valleyLm',
      wastePercent: 10,
      when: { subject: 'valleyLm', op: 'gt', value: 0 },
      itemCode: 'FL-G451-600-VIT',
      basis: { kind: 'assumption', note: '10% cutting allowance for valley cuts.' }
    },
    {
      id: 'SS38-14',
      section: 'Flashings',
      description: 'Penetration saddle, 301-450mm girth (1.2 lm each)',
      driver: 'penetrationCount',
      factor: 1.2,
      wastePercent: 8,
      when: { subject: 'penetrationCount', op: 'gt', value: 0 },
      itemCode: 'FL-G301-450-VIT',
      basis: { kind: 'assumption', note: '1.2 lm per penetration. Confirm each penetration size.' },
      note: 'Folded saddle per pipe or flue.'
    },
    {
      id: 'SS38-15',
      section: 'Flashings',
      description: 'Ridge and hip foam infill strip',
      driver: 'ridgeHipLm',
      wastePercent: 5,
      when: { subject: 'driver', op: 'gt', value: 0 },
      itemCode: 'FRP-FOAM-VENT',
      basis: { kind: 'assumption', note: '5% cutting allowance. Confirm the ridge vent detail.' }
    },
    {
      id: 'SS38-16',
      section: 'Flashings',
      description: 'MS polymer sealant (1 cartridge per 12.5 lm)',
      driver: 'flashingLm',
      factor: 0.08,
      roundUpToWhole: true,
      when: { subject: 'driver', op: 'gt', value: 0 },
      itemCode: 'SLT-MS-POLY',
      basis: { kind: 'assumption', note: '1 cartridge per 12.5 lm. Confirm joint length and cartridge coverage.' }
    },
    {
      id: 'SS38-17',
      section: 'Flashings',
      description: 'Butyl flashing lap tape (1 roll per 20 lm)',
      driver: 'flashingLm',
      factor: 0.05,
      roundUpToWhole: true,
      when: { subject: 'driver', op: 'gt', value: 0 },
      itemCode: 'TPE-BUTYL-50',
      basis: { kind: 'measured' },
      note: 'Roll length is 20m. One tape run per flashing lm.'
    },

    // ---------------------------------------------------------------- rainwater
    {
      id: 'SS38-18',
      section: 'Rainwater',
      description: '150mm half-round spouting',
      driver: 'eaveLm',
      wastePercent: 5,
      when: { subject: 'outletCount', op: 'gt', value: 0 },
      itemCode: 'RW-SP-150HR',
      basis: { kind: 'assumption', note: '5% cutting allowance.' }
    },
    {
      id: 'SS38-19',
      section: 'Rainwater',
      description: '80mm round downpipe, 3m lengths',
      driver: 'downpipeLm',
      divisor: 3,
      roundUpToWhole: true,
      when: { subject: 'outletCount', op: 'gt', value: 0 },
      itemCode: 'DP-RND-80',
      basis: { kind: 'assumption', note: '3m drop per storey per outlet. Confirm wall height.' },
      note: 'One 3m length per storey per outlet.'
    },
    {
      id: 'SS38-20',
      section: 'Rainwater',
      description: 'Downpipe dropper outlet nozzle',
      driver: 'outletCount',
      roundUpToWhole: true,
      when: { subject: 'outletCount', op: 'gt', value: 0 },
      itemCode: 'RW-DP-DROP',
      basis: { kind: 'measured' }
    },
    {
      id: 'SS38-21',
      section: 'Rainwater',
      description: 'Spouting brackets at 500mm centres',
      driver: 'eaveLm',
      factor: 2,
      roundUpToWhole: true,
      when: { subject: 'outletCount', op: 'gt', value: 0 },
      itemCode: 'RW-BRK-500',
      basis: { kind: 'assumption', note: 'Brackets at 500mm centres. Confirm the spouting manufacturer\'s spacing.' }
    },

    // ------------------------------------------------------------------ labour
    {
      id: 'SS38-22',
      section: 'Labour',
      description: 'Tray installation labour, LBP and mechanical seaming',
      driver: 'roofAreaM2',
      itemCode: 'LBR-SS38-INST',
      basis: { kind: 'measured' },
      multipliers: ['pitch', 'access'],
      note: 'Base rate from the price book. Pitch and access factors from the labour matrix.'
    },
    {
      id: 'SS38-23',
      section: 'Labour',
      description: 'Flashing seaming and penetration labour',
      driver: 'flashingLm',
      when: { subject: 'driver', op: 'gt', value: 0 },
      itemCode: 'LBR-FL-SEAM',
      basis: { kind: 'measured' },
      multipliers: ['pitch', 'access'],
      note: 'Base rate from the price book. Pitch and access factors from the labour matrix.'
    },
    {
      id: 'SS38-24',
      section: 'Labour',
      description: 'PS3, SiteWise and scaffold tag sign-off',
      driver: 'job',
      itemCode: 'LBR-SAFETY-PS3',
      basis: { kind: 'fixed' }
    },

    // --------------------------------------------------------------- logistics
    {
      id: 'SS38-25',
      section: 'Logistics',
      description: 'HIAB crane delivery, Auckland metro',
      driver: 'job',
      itemCode: 'FRT-TRS-HIAB-AKL',
      basis: { kind: 'fixed' }
    },
    {
      id: 'SS38-26',
      section: 'Logistics',
      description: 'Coil pallet and cradle return',
      driver: 'job',
      itemCode: 'FRT-RETURN-PALLET',
      basis: { kind: 'fixed' }
    }
  ]
};
