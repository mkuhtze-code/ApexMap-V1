/**
 * Proposal preferences for client-facing quotations.
 *
 * These lists used to be hard-coded inside the proposal and the quote builder.
 * The company now owns the defaults, each quote can override them, and both
 * the proposal and the quote builder read the same values through this module.
 */

import type { Quote } from '../types/crm';

export type ProposalTemplateId =
  | 'architectural'
  | 'residential_reroof'
  | 'modern_minimal'
  | 'commercial_tender';

export type ProposalDetailLevelId =
  | 'holistic'
  | 'itemized_rates'
  | 'itemized_no_rates'
  | 'section_summary';

export interface ProposalMilestone {
  stage: string;
  percentage: number;
  description: string;
}

export interface ProposalPreferences {
  template: ProposalTemplateId;
  detailLevel: ProposalDetailLevelId;
  inclusions: string[];
  exclusions: string[];
  paymentMilestones: ProposalMilestone[];
  terms: string;
}

export const PROPOSAL_TEMPLATE_LABELS: Record<ProposalTemplateId, string> = {
  architectural: 'Architectural',
  residential_reroof: 'Residential re-roof',
  modern_minimal: 'Modern minimal',
  commercial_tender: 'Commercial tender'
};

export const PROPOSAL_DETAIL_LABELS: Record<ProposalDetailLevelId, string> = {
  holistic: 'Holistic systems',
  itemized_no_rates: 'Itemised (no rates)',
  itemized_rates: 'Itemised with rates',
  section_summary: 'Package summary'
};

export const PROPOSAL_TEMPLATE_OPTIONS: ProposalTemplateId[] = [
  'architectural',
  'residential_reroof',
  'modern_minimal',
  'commercial_tender'
];

export const PROPOSAL_DETAIL_OPTIONS: ProposalDetailLevelId[] = [
  'holistic',
  'itemized_no_rates',
  'itemized_rates',
  'section_summary'
];

export const DEFAULT_SCOPE_INCLUSIONS: string[] = [
  'Precision continuous roll-forming of architectural standing seam trays manufactured to verified site lengths in specified 0.55mm coil substrate.',
  'Workshop custom fabrication of all matching perimeter, ridge vent, barge roll, apron, abutment, and penetration flashings per NZMRM specifications.',
  'Concealed marine-grade 316 stainless steel two-piece thermal expansion sliding clips allowing unrestricted expansion/contraction.',
  'High-performance synthetic micro-porous breathable roof underlay membrane with 150mm taped laps for secondary condensation control.',
  'Double-lock mechanical standing seam closing with calibrated trade tooling by qualified sheet metal craftsmen.',
  'Auckland Council / Territorial Authority Producer Statement PS3 documentation provided upon completion for Code Compliance Certificate (CCC).'
];

export const DEFAULT_SCOPE_EXCLUSIONS: string[] = [
  'Supply, installation, or structural framing remediation of CD plywood substrate, trusses, or timber purlins (by builder).',
  'Electrical or plumbing disconnection, reconnection, or certification (e.g. solar PV panels, HVAC, heat pumps, TV aerials).',
  'Territorial Authority Building Consent application, vetting, inspection, or council processing fees (by owner / architect).',
  'Scaffolding or edge protection above standard 2-storey scope unless separately scheduled in Preliminaries.',
  'Rectification of existing non-compliant roof framing pitch, drainage sumps, or framing falls below the 3° minimum requirement.'
];

/**
 * Two common draw schedules. Alternates are offered because banks and
 * homeowners often ask for one or the other.
 */
export const MILESTONE_PRESETS: {
  id: string;
  label: string;
  milestones: ProposalMilestone[];
}[] = [
  {
    id: 'staged_20_30_35_15',
    label: 'Staged draw (20 / 30 / 35 / 15)',
    milestones: [
      {
        stage: '1. Deposit & Coil Allocation',
        percentage: 20,
        description: 'Secures coil slit reservation from The Roofing Store & confirms manufacturing slot'
      },
      {
        stage: '2. Site Delivery & Dry-in',
        percentage: 30,
        description: 'Trays delivered to site via specialized transport & underlay membrane installed'
      },
      {
        stage: '3. Tray Laying & Mechanical Seaming',
        percentage: 35,
        description: 'All pans laid, sliding clips fastened, seams double-locked, and flashings fitted'
      },
      {
        stage: '4. Final QA & Council PS3 Sign-off',
        percentage: 15,
        description: 'Producer Statement PS3 issued for Council CCC application upon snagging sign-off'
      }
    ]
  },
  {
    id: 'even_30_30_30_10',
    label: 'Even stages (30 / 30 / 30 / 10)',
    milestones: [
      {
        stage: 'Deposit / Coil Commitment',
        percentage: 30,
        description: 'Upon signing to secure raw coil allocation at The Roofing Store'
      },
      {
        stage: 'Substrate & Underlay Complete',
        percentage: 30,
        description: 'Following site measure, moisture check & underlay install'
      },
      {
        stage: 'Profile Trays & Cladding Fixed',
        percentage: 30,
        description: 'Upon completion of tray fixing and mechanical double-seaming'
      },
      {
        stage: 'Practical Completion & PS3',
        percentage: 10,
        description: 'Upon flashing completion, final inspection and PS3 issuance'
      }
    ]
  }
];

export const DEFAULT_PAYMENT_MILESTONES: ProposalMilestone[] = MILESTONE_PRESETS[0].milestones.map(
  (m) => ({ ...m })
);

export const DEFAULT_PROPOSAL_TERMS = [
  'Payment is due on the dates shown in the payment schedule. Invoices are issued per milestone.',
  'The quotation excludes GST until stated otherwise, and is valid for the period printed on the first page.',
  'Price is based on the measurements and roof model recorded for this job. A variation order applies if site conditions or scope change.',
  'Access, safe scaffolding, power and a clear working area are provided by the client or main contractor.',
  'All work is carried out to NZBC E2/AS1 and the MRM Code of Practice, with a Producer Statement PS3 supplied on completion.'
].join('\n');

export const DEFAULT_PROPOSAL_PREFERENCES: ProposalPreferences = {
  template: 'architectural',
  detailLevel: 'holistic',
  inclusions: [...DEFAULT_SCOPE_INCLUSIONS],
  exclusions: [...DEFAULT_SCOPE_EXCLUSIONS],
  paymentMilestones: DEFAULT_PAYMENT_MILESTONES.map((m) => ({ ...m })),
  terms: DEFAULT_PROPOSAL_TERMS
};

function cleanStringList(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return [...fallback];
  const cleaned = value
    .map((item) => String(item ?? '').trim())
    .filter(Boolean);
  return cleaned.length > 0 ? cleaned : [...fallback];
}

function cleanMilestones(value: unknown, fallback: ProposalMilestone[]): ProposalMilestone[] {
  if (!Array.isArray(value)) return fallback.map((m) => ({ ...m }));
  const cleaned = value
    .map((item) => {
      const raw = (item || {}) as Partial<ProposalMilestone>;
      const percentage = Number(raw.percentage);
      return {
        stage: String(raw.stage ?? '').trim(),
        percentage: Number.isFinite(percentage)
          ? Math.min(100, Math.max(0, Math.round(percentage * 100) / 100))
          : 0,
        description: String(raw.description ?? '').trim()
      };
    })
    .filter((m) => m.stage || m.description);
  return cleaned.length > 0 ? cleaned : fallback.map((m) => ({ ...m }));
}

/** Returns an error message when the split is not 100%, or null when it is valid. */
export function milestoneSplitError(milestones: ProposalMilestone[] | null | undefined): string | null {
  if (!milestones || milestones.length === 0) return null;
  const total = milestonePercentTotal(milestones);
  return Math.abs(total - 100) > 0.01
    ? `Payment milestones must add up to 100%. They currently add up to ${total}%.`
    : null;
}

export function milestonePercentTotal(milestones: ProposalMilestone[]): number {
  return Math.round(
    milestones.reduce((sum, m) => sum + (Number.isFinite(m.percentage) ? m.percentage : 0), 0) * 100
  ) / 100;
}

export function normalizeProposalPreferences(
  input?: Partial<ProposalPreferences> | null,
  base: ProposalPreferences = DEFAULT_PROPOSAL_PREFERENCES
): ProposalPreferences {
  const src = input || {};
  const template =
    src.template && PROPOSAL_TEMPLATE_OPTIONS.includes(src.template) ? src.template : base.template;
  const detailLevel =
    src.detailLevel && PROPOSAL_DETAIL_OPTIONS.includes(src.detailLevel)
      ? src.detailLevel
      : base.detailLevel;
  return {
    template,
    detailLevel,
    inclusions: cleanStringList(src.inclusions, base.inclusions),
    exclusions: cleanStringList(src.exclusions, base.exclusions),
    paymentMilestones: cleanMilestones(src.paymentMilestones, base.paymentMilestones),
    terms: typeof src.terms === 'string' ? src.terms : base.terms
  };
}

/** Splits a textarea value into one item per line. */
export function linesToItems(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

/**
 * The saved quote wins, then the company defaults, then the system defaults.
 * The proposal and the quote builder both call this, so they always agree.
 */
export function resolveProposalPreferences(
  quote: Quote | null | undefined,
  companyDefaults?: Partial<ProposalPreferences> | null
): ProposalPreferences {
  const company = normalizeProposalPreferences(companyDefaults, DEFAULT_PROPOSAL_PREFERENCES);
  if (!quote) return company;

  const usingQuote = <T,>(value: T | undefined, fallback: T): T =>
    value === undefined || value === null || (Array.isArray(value) && value.length === 0)
      ? fallback
      : value;

  return {
    template: usingQuote(quote.proposalTemplate as ProposalTemplateId | undefined, company.template),
    detailLevel: usingQuote(
      quote.proposalDetailLevel as ProposalDetailLevelId | undefined,
      company.detailLevel
    ),
    inclusions: usingQuote(quote.proposalInclusions, company.inclusions),
    exclusions: usingQuote(quote.proposalExclusions, company.exclusions),
    paymentMilestones: usingQuote(quote.proposalPaymentMilestones, company.paymentMilestones),
    terms: company.terms
  };
}
