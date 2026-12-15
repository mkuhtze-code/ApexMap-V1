import React, { useState, useMemo } from 'react';
import { Quote, Project, SpreadsheetSection, SpreadsheetRow } from '../types/crm';
import { ArchtechLogo } from './ArchtechLogo';
import { formatDate, formatNZD } from '../utils/formatters';
import { getCommercialSettings } from '../lib/commercial';
import {
  Printer,
  Sparkles,
  SlidersHorizontal,
  Palette,
  Sliders,
  Pencil,
  Check,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  Building,
  FileText,
  Eye
} from 'lucide-react';
import { useCompanySettings } from '../hooks/useCompanySettings';
import {
  getBusinessContactLine,
  getBusinessFooterIdentity,
  getBusinessRegistrationLine,
  resolveBusinessDocumentBrand
} from '../lib/businessDetails';
import { resolveProposalPreferences } from '../lib/proposalPreferences';
import { resolveColorsteelSwatch } from './exactroofing/three/roofMaterials';
import { resolveNzProfileSpec } from '../data/nzRoofingProfiles';

export interface ProposalPreviewProps {
  quote: Quote;
  project?: Project;
  sections: SpreadsheetSection[];
  rows: SpreadsheetRow[];
  onAcceptQuote?: (signatureName: string) => boolean | void;
  onUpdateQuote?: (updatedQuote: Quote) => void;
  onSwitchToMatrix?: () => void;
  onOpenClientPortalQuote?: (quoteId: string, projectId: string) => void;
  onOpenAIPolisher?: () => void;
  className?: string;
  renderImageUrl?: string;
  profileImageUrl?: string;
}

export type ProposalTemplate = 'architectural' | 'residential_reroof' | 'modern_minimal' | 'commercial_tender';
export type ProposalDetailLevel = 'holistic' | 'itemized_rates' | 'itemized_no_rates' | 'section_summary';

export interface HolisticScopePackage {
  id: string;
  sourceSectionId?: string;
  systemCategory: string;
  cleanTitle: string;
  systemKicker: string;
  systemSummary: string;
  scopeAreaM2?: number;
  pitchDegrees?: number;
  profile?: string;
  material?: string;
  panWidthMm?: number;
  subtotalNZD: number;
  ratePerM2NZD?: number;
  rows: SpreadsheetRow[];
  inclusions: string[];
}

const TEMPLATE_COPY: Record<
  ProposalTemplate,
  { eyebrow: string; subtitle: string; accent: string; tone: string }
> = {
  architectural: {
    eyebrow: 'Architectural proposal',
    subtitle: 'Architectural metal roofing & cladding proposal',
    accent: '#0284c7',
    tone: 'Prepared for the design and construction team'
  },
  residential_reroof: {
    eyebrow: 'Residential re-roof proposal',
    subtitle: 'Turnkey re-roofing proposal & contract',
    accent: '#b45309',
    tone: 'Prepared for the homeowner'
  },
  modern_minimal: {
    eyebrow: 'Architectural specification',
    subtitle: 'Architectural metal roofing specification',
    accent: '#334155',
    tone: 'A concise specification and investment summary'
  },
  commercial_tender: {
    eyebrow: 'Formal tender proposal',
    subtitle: 'Profiled metal envelope tender proposal',
    accent: '#0f172a',
    tone: 'Issued for tender review and acceptance'
  }
};

const DEFAULT_RENDER_IMAGE = '/proposal/matakana-3d-model.jpg';
const DEFAULT_PROFILE_IMAGE = '/proposal/super-seam-profile.jpg';

export const ProposalPreview: React.FC<ProposalPreviewProps> = ({
  quote,
  project,
  sections,
  rows,
  onAcceptQuote,
  onUpdateQuote,
  onSwitchToMatrix,
  onOpenClientPortalQuote,
  onOpenAIPolisher,
  className = '',
  renderImageUrl = DEFAULT_RENDER_IMAGE,
  profileImageUrl = DEFAULT_PROFILE_IMAGE
}) => {
  const companySettings = useCompanySettings();
  const brand = useMemo(() => resolveBusinessDocumentBrand(companySettings), [companySettings]);
  const { lbpSupervisorName } = companySettings.companyProfile;
  const tradeName = brand.tradingName;
  const lbpNumber = brand.lbpNumber;
  const warrantyYears = brand.warrantyYears;
  const commercial = getCommercialSettings();

  // Saved quote preferences win, then the company defaults.
  const proposalPrefs = useMemo(
    () => resolveProposalPreferences(quote, companySettings.proposal),
    [quote, companySettings.proposal]
  );

  /** Writes a preference change back to the quote so it survives a reload. */
  const saveProposalPrefs = (patch: Partial<Quote>) => {
    if (!onUpdateQuote) return;
    onUpdateQuote({ ...quote, ...patch });
  };

  // Presentation controls.
  const [template, setTemplate] = useState<ProposalTemplate>(() => proposalPrefs.template);
  const [detailLevel, setDetailLevel] = useState<ProposalDetailLevel>(
    () => proposalPrefs.detailLevel
  );
  const [isEditingCoverLetter, setIsEditingCoverLetter] = useState(false);
  const [coverLetterText, setCoverLetterText] = useState(
    quote.proposalCoverLetter ||
    (quote.category === 'Residential Re-Roof' || quote.profile?.includes('Corrugate')
      ? `Thank you for inviting ${tradeName} to provide a comprehensive re-roofing proposal for your property at ${quote.siteAddress || 'your address'}.\n\n${tradeName} specializes in all profiled metal roofing — delivering turn-key strip-and-replace solutions with complete peace of mind. We carefully stage our work each day to ensure your home remains completely weather-tight throughout the project. Our team provides WorkSafe-certified perimeter edge protection, thorough structural purlin inspections, and daily magnetic sweeps of your grounds to keep your family and property safe.\n\nYour new ${quote.profile || 'profiled metal'} roof in ${quote.material || 'prepainted steel'} is sourced directly from The Roofing Store, backed by up to 35-year manufacturer warranties and a ${warrantyYears}-Year ${tradeName} Workmanship Guarantee supervised by Licensed Building Practitioner ${lbpSupervisorName} (${lbpNumber}).`
      : `Thank you for the opportunity to present our architectural quotation for the profiled metal envelope package at ${quote.siteAddress || 'the specified site'}.\n\n${tradeName} is an accredited specialist installer of all profiled metal roofing and custom-folded architectural flashings. All roll-forming and coil substrates are sourced directly from The Roofing Store (NZ), fabricated with Vitor+® and MagnaFlow® prepainted steel to withstand New Zealand's severe marine and high-wind environments.\n\nAll installations are managed by registered Licensed Building Practitioners (LBP) under the supervision of ${lbpSupervisorName} (${lbpNumber}), ensuring complete compliance with NZBC E2/AS1, MRM Code of Practice, and local council Producer Statement PS3 requirements.`)
  );

  // Client digital acceptance state.
  const [clientSignerName, setClientSignerName] = useState('');
  const [isSignAgreementChecked, setIsSignAgreementChecked] = useState(false);
  const [isSignedSuccess, setIsSignedSuccess] = useState(quote.status === 'accepted');

  // -------------------------------------------------------------------
  // SCOPE AGGREGATION
  // Keeps the client document at system level. Internal line items stay
  // in the matrix, or move to the optional priced schedule appendix.
  // -------------------------------------------------------------------
  const holisticScopes = useMemo<HolisticScopePackage[]>(() => {
    const packages: HolisticScopePackage[] = [];

    sections.forEach((sec, idx) => {
      const secRows = rows.filter(r => r.sectionId === sec.id);
      if (secRows.length === 0) return;

      const subtotal = secRows.reduce((sum, r) => sum + r.totalNZD, 0);

      // Strip internal numbering: "Section 1", "1. ", "sec-1 - ".
      const rawTitle = sec.title.trim();
      const cleaned = rawTitle
        .replace(/^(\d+[\.\-\)]\s*|Section\s*\d+\s*[\:\-]?\s*)/i, '')
        .trim();

      const lower = (cleaned || rawTitle).toLowerCase();
      const hasRoof = sec.sectionType === 'roof' || lower.includes('roof') || lower.includes('tray') || lower.includes('pan');
      const hasCladding = sec.sectionType === 'wall_cladding' || lower.includes('wall') || lower.includes('cladding') || lower.includes('facade');
      const hasRainwater = sec.sectionType === 'rainwater' || lower.includes('rainwater') || lower.includes('spouting') || lower.includes('gutter') || lower.includes('downpipe');
      const hasFlashings = sec.sectionType === 'flashings' || lower.includes('flashing') || lower.includes('ridge') || lower.includes('barge') || lower.includes('capping');
      const hasReRoofDemolition = lower.includes('strip') || lower.includes('demolition') || lower.includes('re-roof') || lower.includes('cleanfill');
      const hasLabour = sec.sectionType === 'labour' || lower.includes('labour') || lower.includes('installation');
      const hasPrelims = sec.sectionType === 'custom' || lower.includes('safety') || lower.includes('scaffold') || lower.includes('edge protection') || lower.includes('prelim');

      let systemCategory = 'Architectural scope package';
      let systemKicker = 'Specification & components';
      let cleanTitle = cleaned || `Architectural package ${idx + 1}`;
      let systemSummary = '';
      const inclusions: string[] = [];

      if (hasReRoofDemolition || (quote.category === 'Residential Re-Roof' && idx === 0 && lower.includes('strip'))) {
        systemCategory = 'Deconstruction & site preparation';
        systemKicker = 'Clean strip, waste disposal & structural pre-check';
        cleanTitle = 'Re-Roof Strip & Purlin Structural Inspection';
        systemSummary = 'Careful daily deconstruction of existing roofing material into dedicated cleanfill bins. Includes structural inspection of timber purlins, replacement of compromised fixings with heavy-duty structural bugle screws, and daily magnetic perimeter sweeps.';
        inclusions.push(
          'Complete removal and cleanfill cartage of existing roof coverings',
          'Detailed structural inspection of exposed purlins/battens',
          'Re-securing purlins with Class 4 structural screws prior to underlay',
          'Daily ground protection and magnetic sweeps for fasteners'
        );
      } else if (hasRoof) {
        systemCategory = 'Primary roof envelope system';
        systemKicker = 'Precision rollforming & concealed thermal fixing';
        const profileName = sec.defaultProfile || quote.profile || 'Profiled metal roof';
        const materialName = (sec.defaultMaterial || quote.material || 'Vitor+®').replace(/\s*\(.*?\)/g, '');
        cleanTitle = `${profileName} Envelope`;
        systemSummary = `Supply, precision fabrication, and installation of continuous ${profileName} panels in ${materialName}. Laid over heavy-duty micro-porous synthetic underlay with engineered thermal sliding cleats to allow unrestricted expansion and prevent oil-canning, fully compliant with NZBC E2/AS1.`;
        inclusions.push(
          `Continuous full-length ${profileName} profiles rollformed to site dimensions`,
          `Engineered ${materialName} prepainted steel with up to 35-yr coating durability`,
          'Micro-porous synthetic breather underlay with 150mm taped laps',
          'Sliding expansion cleats allowing unrestricted thermal expansion',
          'Double-lock mechanical seaming and stop-ended drainage pans'
        );
      } else if (hasCladding) {
        systemCategory = 'Vertical facade & wall cladding';
        systemKicker = 'Interlocking cassette facade & cavity integration';
        cleanTitle = sec.defaultProfile ? `${sec.defaultProfile} Architectural Wall Cladding` : 'Vertical Interlocking Wall Cladding System';
        systemSummary = 'Precision-formed interlocking wall facade panels with concealed fastener returns and engineered shadow reveals. Fully integrated into a drained and vented cavity system with color-matched jamb, head, and base kick-out flashings.';
        inclusions.push(
          'Interlocking architectural cladding panels with 25mm shadow reveal',
          'Concealed screw fastening eliminating visible penetrations',
          'Integration with drained and vented cavity battens',
          'Color-matched architectural head, jamb, and base kick-out flashings'
        );
      } else if (hasRainwater) {
        systemCategory = 'Continuous rainwater management';
        systemKicker = 'Seamless high-capacity spouting & downpipes';
        cleanTitle = 'Continuous Spouting & Rainwater Drainage';
        systemSummary = 'Continuous high-capacity spouting engineered to prevent back-flow into soffits, secured with heavy-duty internal/external structural brackets. Includes color-matched round or rectangular downpipes, drop outlets, and debris screening.';
        inclusions.push(
          'Continuous seamless spouting rollformed to exact fascia lengths',
          'Heavy-duty color-matched structural brackets at 600mm centres',
          'Expansion-tolerant droppers and high-flow downpipes to stormwater',
          'Full weathertight seal at end caps and external corners'
        );
      } else if (hasFlashings) {
        systemCategory = 'Perimeter junction & penetration weatherproofing';
        systemKicker = 'Workshop-folded custom flashings (NZBC E2/AS1)';
        cleanTitle = 'Architectural Flashings, Ridges & Cappings';
        systemSummary = 'All perimeter barges, ventilated ridge caps, aprons, abutments, and parapet cappings precision-folded in our workshop. Designed with safety hem edges, 85mm upstands, and 5° slopes in strict conformance with NZBC Acceptable Solution E2/AS1.';
        inclusions.push(
          'Custom CNC Variobend folding to site-measured girths and angles',
          'Ventilated ridge apex assemblies ensuring roof cavity air exchange',
          '85mm minimum upstands and 5° minimum parapet drainage fall',
          'Hidden safety hem edges and soft-edge under-flashing seals'
        );
      } else if (hasLabour) {
        systemCategory = 'Installation labour & site management';
        systemKicker = 'LBP supervision, mechanical seaming & quality assurance';
        cleanTitle = 'Roof Installation, Seaming & Site Management';
        systemSummary = 'LBP-supervised installation of the complete metal envelope, including tray layout, mechanical double-seaming, flashing fit-off and daily site control. The crew works to the approved safety plan and closes out the work with a full quality inspection.';
        inclusions.push(
          `LBP-supervised install by the ${tradeName} roofing crew`,
          'Mechanical double-seaming and calibrated trade tooling',
          'Daily site protection, access control and weather-tight close-out',
          'Final quality inspection and snag close-out before handover'
        );
      } else if (hasPrelims) {
        systemCategory = 'Site logistics, safety & council compliance';
        systemKicker = 'WorkSafe NZ fall protection & LBP Producer Statement';
        cleanTitle = 'Height Safety, Site Logistics & PS3 Sign-Off';
        systemSummary = 'Complete compliance management including WorkSafe NZ certified perimeter edge protection, SiteWise Green audited health & safety protocols, LBP supervision, and formal Producer Statement PS3 for Council Code Compliance.';
        inclusions.push(
          'WorkSafe NZ compliant certified perimeter tubular edge protection',
          'Site-specific safety plan (SSSP) and SiteWise Green certified crew',
          'Licensed Building Practitioner (LBP) supervision throughout installation',
          'Formal Producer Statement PS3 (Construction) issued for Council CCC'
        );
      } else {
        systemCategory = 'Architectural scope package';
        systemKicker = 'Specification & components schedule';
        cleanTitle = cleaned || `Architectural Package ${idx + 1}`;
        systemSummary = 'Comprehensive supply and installation package covering all items scheduled below, fully coordinated with adjacent trade works and approved drawings.';
        inclusions.push(
          'Quality materials sourced through The Roofing Store partnership',
          'Trade installation conforming to MRM Code of Practice and NZBC',
          'Manufacturer warranty certification upon contract completion'
        );
      }

      const scopeAreaM2 = sec.totalM2 || (hasRoof ? quote.roofAreaM2 : undefined);
      const ratePerM2NZD = scopeAreaM2 && scopeAreaM2 > 0 ? Math.round(subtotal / scopeAreaM2) : undefined;

      packages.push({
        id: sec.id,
        sourceSectionId: sec.id,
        systemCategory,
        cleanTitle,
        systemKicker,
        systemSummary,
        scopeAreaM2,
        pitchDegrees: hasRoof ? ((quote as any).roofPitch || (quote as any).pitchDegrees || 15) : undefined,
        profile: sec.defaultProfile || (hasRoof ? quote.profile : undefined),
        material: sec.defaultMaterial || (hasRoof ? quote.material : undefined),
        panWidthMm: sec.defaultPanSizeMm,
        subtotalNZD: subtotal,
        ratePerM2NZD,
        rows: secRows,
        inclusions
      });
    });

    return packages;
  }, [sections, rows, quote]);

  // Financial calculations.
  const baseSubtotalNZD = useMemo(() => rows.reduce((sum, r) => sum + r.totalNZD, 0), [rows]);

  const optionalUpgradesList = [
    {
      id: 'opt-magnaflow',
      title: 'MagnaFlow® marine alloy coating upgrade',
      description: 'Upgrades coating to MagnaFlow (Magnesium-Zinc-Aluminium alloy) with a 35-year warranty for coastal Zone D marine environments.',
      additionalCostNZD: Math.round(baseSubtotalNZD * 0.08)
    },
    {
      id: 'opt-vent-ridge',
      title: 'Ventilated ridge apex assembly (E2/AS1)',
      description: 'Continuous concealed air-permeable ventilation mesh beneath apex flashing to exhaust roof cavity moisture and reduce condensation risk.',
      additionalCostNZD: 850
    },
    {
      id: 'opt-downpipes',
      title: 'Additional 80mm downpipes & rainwater droppers',
      description: 'Four downpipe drops with expansion droppers, stand-off brackets, and connection to ground stormwater lines.',
      additionalCostNZD: 1150
    }
  ];

  // The printed proposal must state the same money as the saved quote.
  // Optional extras below are not quote lines, so they never add to the total.
  const quoteSubtotalNZD =
    typeof quote.subtotalNZD === 'number' && Number.isFinite(quote.subtotalNZD)
      ? quote.subtotalNZD
      : baseSubtotalNZD;
  const quoteGstNZD =
    typeof quote.gstNZD === 'number' && Number.isFinite(quote.gstNZD)
      ? quote.gstNZD
      : Math.round(quoteSubtotalNZD * (commercial.gstPercent / 100) * 100) / 100;
  const quoteTotalNZD =
    typeof quote.totalNZD === 'number' && Number.isFinite(quote.totalNZD)
      ? quote.totalNZD
      : quoteSubtotalNZD + quoteGstNZD;

  const scopeInclusions = proposalPrefs.inclusions;
  const scopeExclusions = proposalPrefs.exclusions;
  const paymentMilestones = proposalPrefs.paymentMilestones;

  const scopeArea =
    sections.find(s => s.sectionType === 'roof')?.totalM2 || quote.roofAreaM2 || 285;
  const profileSpec = resolveNzProfileSpec(quote.profile);
  const swatch = resolveColorsteelSwatch(quote.colorName);

  const projectTitle = project?.title?.trim() || quote.title?.trim() || 'Architectural Metal Roofing Proposal';
  const docCopy = TEMPLATE_COPY[template];
  const hasItemizedAppendix = detailLevel === 'itemized_no_rates' || detailLevel === 'itemized_rates';
  const totalPages = hasItemizedAppendix ? 4 : 3;
  const contractPageIndex = totalPages;

  const handleToggleCoverLetterEdit = () => {
    if (isEditingCoverLetter) {
      const next = coverLetterText.trim();
      if (next && next !== (quote.proposalCoverLetter || '')) {
        saveProposalPrefs({ proposalCoverLetter: next });
      }
    }
    setIsEditingCoverLetter(!isEditingCoverLetter);
  };

  const handleClientAccept = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clientSignerName.trim() || !isSignAgreementChecked) return;
    if (!onAcceptQuote) return;

    const accepted = onAcceptQuote(clientSignerName.trim());
    if (accepted === false) return;
    setIsSignedSuccess(true);
  };

  const isAccepted = isSignedSuccess || quote.status === 'accepted';
  const termsItems = proposalPrefs.terms
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

  const PageFooter: React.FC<{ page: number }> = ({ page }) => (
    <div className="mt-auto pt-4">
      <div className="border-t border-slate-200 pt-2.5 flex items-center justify-between gap-4 text-[7.5px] leading-tight text-slate-500">
        <span>
          {[brand.tradingName, brand.address, getBusinessContactLine(brand), lbpNumber ? `Licensed Building Practitioner ${lbpNumber}` : ''].filter(Boolean).join(' · ')}
        </span>
        <span className="proposal-mono whitespace-nowrap">
          {quote.quoteNumber} · Page {page} of {totalPages}
        </span>
      </div>
    </div>
  );

  const CompactMasthead: React.FC<{ page: number }> = ({ page }) => (
    <div className="flex items-center justify-between gap-4 border-b border-slate-200 pb-3">
      <div className="flex items-center gap-3">
        {brand.logoUrl ? (
          <img src={brand.logoUrl} alt={brand.tradingName} className="h-6 w-auto max-w-[150px] object-contain" />
        ) : (
          <ArchtechLogo variant="light" className="h-6 w-auto" />
        )}
        <span className="h-5 w-px bg-slate-200" aria-hidden="true" />
        <span className="proposal-eyebrow">Proposal · {docCopy.eyebrow}</span>
      </div>
      <span className="proposal-mono text-[8px] text-slate-500">
        {quote.quoteNumber} · v{quote.version || 1}.0 · {formatDate(quote.createdAt)} · {page}/{totalPages}
      </span>
    </div>
  );

  return (
    <div className={`space-y-4 print:space-y-0 ${className}`}>
      {/* ------------------------------------------------------------------ */}
      {/* PRESENTATION CONTROLS (screen only)                                 */}
      {/* ------------------------------------------------------------------ */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-xs print:hidden space-y-3">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-700 flex items-center gap-1.5 uppercase tracking-wide text-[11px]">
                <Palette className="w-3.5 h-3.5 text-sky-600" />
                Template
              </span>
              <div className="bg-slate-100 p-1 rounded-xl border border-slate-200 flex items-center gap-1 flex-wrap">
                {([
                  ['architectural', 'Architectural'],
                  ['residential_reroof', 'Re-roof'],
                  ['modern_minimal', 'Minimal'],
                  ['commercial_tender', 'Tender']
                ] as [ProposalTemplate, string][]).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setTemplate(id);
                      saveProposalPrefs({ proposalTemplate: id });
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      template === id
                        ? 'bg-white text-slate-900 shadow-2xs font-bold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-700 flex items-center gap-1.5 uppercase tracking-wide text-[11px]">
                <Sliders className="w-3.5 h-3.5 text-sky-600" />
                Detail
              </span>
              <div className="bg-slate-100 p-1 rounded-xl border border-slate-200 flex items-center gap-1 flex-wrap">
                {([
                  ['holistic', 'Systems'],
                  ['itemized_no_rates', 'Itemised'],
                  ['itemized_rates', 'Itemised + rates'],
                  ['section_summary', 'Summary']
                ] as [ProposalDetailLevel, string][]).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setDetailLevel(id);
                      saveProposalPrefs({ proposalDetailLevel: id });
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      detailLevel === id
                        ? 'bg-slate-900 text-white shadow-2xs font-bold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {onOpenAIPolisher && (
              <button
                type="button"
                onClick={onOpenAIPolisher}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-purple-900 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded-xl transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                <span>AI cover letter</span>
              </button>
            )}

            {onOpenClientPortalQuote && (
              <button
                type="button"
                onClick={() => onOpenClientPortalQuote(quote.id, quote.projectId || '')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-white hover:bg-slate-50 border border-slate-200 rounded-xl transition-colors cursor-pointer"
              >
                <Eye className="w-3.5 h-3.5 text-slate-600" />
                <span>Client view</span>
              </button>
            )}

            {onSwitchToMatrix && (
              <button
                type="button"
                onClick={onSwitchToMatrix}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 border border-slate-200 rounded-xl transition-colors cursor-pointer"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 text-slate-600" />
                <span>Back to matrix</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-slate-900 hover:bg-slate-800 rounded-xl transition-colors cursor-pointer shadow-xs"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print / PDF</span>
            </button>
          </div>
        </div>
      </div>

      {/* ------------------------------------------------------------------ */}
      {/* CLIENT DOCUMENT                                                     */}
      {/* ------------------------------------------------------------------ */}
      <div className="proposal-document">
        {/* ================================ PAGE 1 ================================ */}
        <section className="proposal-page" data-proposal-page="1">
          {/* Masthead */}
          <div className="flex items-start justify-between gap-6 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-4">
              {brand.logoUrl ? (
                <img src={brand.logoUrl} alt={brand.tradingName} className="h-9 w-auto max-w-[190px] object-contain" />
              ) : (
                <ArchtechLogo variant="light" className="h-9 w-auto max-w-[190px]" />
              )}
              <span className="h-8 w-px bg-slate-200" aria-hidden="true" />
              <div>
                <span className="proposal-eyebrow" style={{ color: docCopy.accent }}>
                  {docCopy.eyebrow}
                </span>
                <p className="proposal-meta mt-0.5">
                  {tradeName}{lbpNumber ? ` · Licensed Building Practitioner ${lbpNumber}` : ''}
                </p>
                {getBusinessRegistrationLine(brand) && (
                  <p className="proposal-meta mt-0.5">{getBusinessRegistrationLine(brand)}</p>
                )}
              </div>
            </div>
            <div className="text-right shrink-0">
              <span className="proposal-mono text-[9px] font-bold text-slate-900 block">
                {quote.quoteNumber} · v{quote.version || 1}.0
              </span>
              <span className="proposal-meta block">
                Issued {formatDate(quote.createdAt)}
              </span>
            </div>
          </div>

          {/* Title and headline investment */}
          <div className="grid grid-cols-[1fr_62mm] gap-8 mt-4">
            <div>
              <p className="proposal-eyebrow" style={{ color: docCopy.accent }}>
                {docCopy.subtitle}
              </p>
              <h1 className="proposal-page-title mt-1.5">{projectTitle}</h1>
              <p className="proposal-copy mt-2 text-slate-600">{docCopy.tone}</p>

              <div className="grid grid-cols-2 gap-x-6 gap-y-2 mt-4">
                <div>
                  <span className="proposal-fact-label">Prepared for</span>
                  <p className="proposal-fact-value">{quote.clientName}</p>
                </div>
                <div>
                  <span className="proposal-fact-label">Site address</span>
                  <p className="proposal-fact-value">{quote.siteAddress}</p>
                </div>
                <div>
                  <span className="proposal-fact-label">Project reference</span>
                  <p className="proposal-fact-value">{project?.projectNumber || quote.projectId || '—'}</p>
                </div>
                <div>
                  <span className="proposal-fact-label">Architect</span>
                  <p className="proposal-fact-value">{quote.architect || project?.architect || 'Design team'}</p>
                </div>
              </div>
            </div>

            <div className="border border-slate-200 bg-slate-50 p-4">
              <span className="proposal-eyebrow">Total investment</span>
              <div className="proposal-mono text-[25px] leading-none font-bold text-slate-900 mt-1.5">
                {formatNZD(quoteTotalNZD)}
              </div>
              <p className="proposal-meta mt-1">Includes {commercial.gstPercent}% GST</p>
              <div className="border-t border-slate-200 mt-3 pt-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2 proposal-mono text-[9px]">
                  <span className="text-slate-500">Subtotal</span>
                  <span className="font-semibold text-slate-800">{formatNZD(quoteSubtotalNZD)}</span>
                </div>
                <div className="flex items-center justify-between gap-2 proposal-mono text-[9px]">
                  <span className="text-slate-500">GST</span>
                  <span className="font-semibold text-slate-800">{formatNZD(quoteGstNZD)}</span>
                </div>
              </div>
              <div className="flex items-center gap-1.5 mt-3 text-[8.5px] font-semibold text-emerald-800">
                <CheckCircle2 className="w-3 h-3" />
                <span>Price held until {formatDate(quote.expiresAt)}</span>
              </div>
            </div>
          </div>

          {/* Visual package: proposed 3D roof and selected profile */}
          <div className="mt-3">
            <div className="flex items-center justify-between gap-4 mb-2">
              <h2 className="proposal-section-title">Proposed roof visualisation</h2>
              <span className="proposal-meta proposal-mono">
                {quote.profile} · {quote.colorName}
              </span>
            </div>

            <figure className="relative overflow-hidden border border-slate-200 bg-slate-100">
              <img
                src={renderImageUrl}
                alt={`Screenshot of the Archtech 3D roof viewer showing the ${quote.profile} roof in ${quote.colorName}`}
                className="w-full h-[54mm] object-cover"
              />
              <figcaption className="absolute left-3 bottom-3 bg-slate-950/85 text-white px-2.5 py-1.5 text-[8px] leading-tight backdrop-blur-sm">
                <span className="font-bold">3D roof model</span>
                <span className="block text-slate-300">View from the Archtech 3D roof viewer. Final geometry confirmed at site measure.</span>
              </figcaption>
            </figure>

            <div className="grid grid-cols-[58mm_1fr] gap-3 mt-3">
              <figure className="border border-slate-200 bg-slate-100 overflow-hidden">
                <img
                  src={profileImageUrl}
                  alt={`Selected ${quote.profile} roof profile in ${quote.colorName}`}
                  className="w-full h-[31mm] object-cover"
                />
                <figcaption className="px-2.5 py-1.5 bg-white border-t border-slate-200">
                  <span className="proposal-eyebrow">Selected profile</span>
                  <p className="text-[9px] font-bold text-slate-900 leading-tight">{quote.profile}</p>
                </figcaption>
              </figure>

              <div className="border border-slate-200 p-3 flex flex-col justify-between">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <span className="proposal-fact-label">Selected colour</span>
                    <p className="text-[11px] font-bold text-slate-900 flex items-center gap-1.5 mt-0.5">
                      <span
                        className="w-3 h-3 rounded-sm border border-slate-300 inline-block"
                        style={{ backgroundColor: swatch.hex }}
                      />
                      {quote.colorName}
                    </p>
                  </div>
                  <span className="text-[7.5px] font-bold uppercase tracking-wider text-slate-500 border border-slate-200 px-1.5 py-1">
                    {profileSpec.supplier}
                  </span>
                </div>

                <p className="proposal-copy-sm max-w-[92mm]">
                  Concealed-fix standing seam tray, folded to site lengths. Pan widths are set out at
                  the measure stage to suit the roof geometry and flashing module.
                </p>

                <div className="grid grid-cols-3 gap-3 border-t border-slate-100 pt-2.5">
                  <div>
                    <span className="proposal-fact-label">Effective cover</span>
                    <p className="proposal-fact-value">{profileSpec.effectiveCoverDisplay}</p>
                  </div>
                  <div>
                    <span className="proposal-fact-label">Seam / rib</span>
                    <p className="proposal-fact-value">{profileSpec.seamOrRibHeightMm}</p>
                  </div>
                  <div>
                    <span className="proposal-fact-label">Steel BMT</span>
                    <p className="proposal-fact-value">{profileSpec.defaultBmtMm}</p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Job facts */}
                      <div className="grid grid-cols-4 divide-x divide-slate-200 border-y border-slate-200 py-2 mt-3">
            <div className="pr-3">
              <span className="proposal-fact-label">Roof scope area</span>
              <p className="proposal-fact-value">{scopeArea} m²</p>
            </div>
            <div className="px-3">
              <span className="proposal-fact-label">Wind zone</span>
              <p className="proposal-fact-value">{quote.windZone || project?.windZone || 'High'}</p>
            </div>
            <div className="px-3">
              <span className="proposal-fact-label">Exposure</span>
              <p className="proposal-fact-value">{quote.exposureZone || project?.exposureZone || 'Zone C'}</p>
            </div>
            <div className="pl-3">
              <span className="proposal-fact-label">Warranty</span>
              <p className="proposal-fact-value">25-yr coating</p>
            </div>
          </div>

          {/* Proposal summary */}
          <div className="grid grid-cols-[1.4fr_1fr] gap-7 mt-4">
            <div>
              <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-1.5">
                <h2 className="proposal-section-title">Proposal summary</h2>
                <button
                  type="button"
                  onClick={handleToggleCoverLetterEdit}
                  className="text-[9px] text-sky-700 hover:text-sky-900 font-semibold cursor-pointer print:hidden flex items-center gap-1"
                >
                  <Pencil className="w-3 h-3" />
                  <span>{isEditingCoverLetter ? 'Done' : 'Edit'}</span>
                </button>
              </div>
              {isEditingCoverLetter ? (
                <textarea
                  rows={7}
                  value={coverLetterText}
                  onChange={(e) => setCoverLetterText(e.target.value)}
                  className="w-full mt-2 p-2 border border-sky-300 rounded-lg bg-white text-slate-800 text-[10px] leading-relaxed focus:ring-1 focus:ring-sky-500 focus:outline-hidden print:hidden"
                />
              ) : null}
              <p className={`proposal-copy-sm whitespace-pre-line mt-2 ${isEditingCoverLetter ? 'hidden print:block' : ''}`}>
                {coverLetterText}
              </p>
            </div>

            <div className="border border-slate-200 bg-slate-50 p-3.5">
              <h2 className="proposal-section-title">Why {tradeName}</h2>
              <ul className="mt-2.5 space-y-2">
                {[
                  `LBP-supervised installation by ${lbpSupervisorName} (${lbpNumber})`,
                  'Producer Statement PS3 supplied for the Council CCC',
                  '25 to 35-year prepainted steel coating warranty',
                  `${warrantyYears}-year ${tradeName} workmanship guarantee`,
                  'One accountable team from coil order to final sign-off'
                ].map((item) => (
                  <li key={item} className="flex items-start gap-1.5">
                    <Check className="w-3 h-3 text-emerald-600 shrink-0 mt-0.5" />
                    <span className="text-[9px] leading-snug text-slate-700">{item}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-3 pt-2.5 border-t border-slate-200 flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-emerald-700" />
                <div>
                  <p className="text-[8.5px] font-bold text-slate-900">NZBC E2/AS1 compliant</p>
                  <p className="text-[8px] text-slate-500">MRM Code of Practice</p>
                </div>
              </div>
            </div>
          </div>

          <PageFooter page={1} />
        </section>

        {/* ================================ PAGE 2 ================================ */}
        <section className="proposal-page" data-proposal-page="2">
          <CompactMasthead page={2} />

          <div className="flex items-end justify-between gap-6 mt-4">
            <div>
              <span className="proposal-eyebrow" style={{ color: docCopy.accent }}>
                Section 02 · Main proposal
              </span>
              <h2 className="proposal-page-title mt-1">Scope of works</h2>
              <p className="proposal-meta mt-1">
                {holisticScopes.length} coordinated packages covering the complete metal envelope.
              </p>
            </div>
            <div className="text-right shrink-0">
              <span className="proposal-fact-label">Total investment incl. GST</span>
              <p className="proposal-mono text-[19px] leading-none font-bold text-slate-900 mt-1">
                {formatNZD(quoteTotalNZD)}
              </p>
            </div>
          </div>

          {/* System packages */}
          <div className="mt-4">
            <table className="proposal-table">
              <thead>
                <tr>
                  <th className="w-7">No.</th>
                  <th>System package</th>
                  <th className="w-24 text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody>
                {holisticScopes.map((pkg, index) => (
                  <tr key={pkg.id}>
                    <td className="proposal-mono text-[8px] text-slate-400">
                      {String(index + 1).padStart(2, '0')}
                    </td>
                    <td>
                      <span className="block text-[7.5px] font-bold uppercase tracking-wider text-sky-800">
                        {pkg.systemCategory}
                      </span>
                      <span className="block text-[10.5px] font-bold text-slate-900 mt-0.5">
                        {pkg.cleanTitle}
                      </span>
                      {detailLevel === 'holistic' && (
                        <span className="block proposal-meta mt-0.5">
                          {pkg.scopeAreaM2 ? `${pkg.scopeAreaM2} m² · ` : ''}
                          {pkg.systemKicker}
                        </span>
                      )}
                    </td>
                    <td className="text-right proposal-mono text-[9.5px] font-bold text-slate-900 whitespace-nowrap">
                      {formatNZD(pkg.subtotalNZD)}
                    </td>
                  </tr>
                ))}
                <tr>
                  <td />
                  <td className="pt-2.5">
                    <span className="text-[9px] font-bold uppercase tracking-wider text-slate-900">
                      Total scope value
                    </span>
                    <span className="block proposal-meta">Excludes GST</span>
                  </td>
                  <td className="pt-2.5 text-right proposal-mono text-[10.5px] font-bold text-slate-900 whitespace-nowrap">
                    {formatNZD(quoteSubtotalNZD)}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* Inclusions and exclusions */}
          <div className="grid grid-cols-2 gap-6 mt-5">
            <div>
              <div className="flex items-center gap-1.5 border-b border-slate-200 pb-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                <h3 className="proposal-section-title">Included in the scope</h3>
              </div>
              <ul className="mt-2 space-y-1.5">
                {scopeInclusions.map((item, index) => (
                  <li key={index} className="flex items-start gap-1.5">
                    <Check className="w-2.5 h-2.5 text-emerald-600 shrink-0 mt-1" />
                    <span className="text-[8.1px] leading-snug text-slate-700">{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div>
              <div className="flex items-center gap-1.5 border-b border-slate-200 pb-1.5">
                <AlertCircle className="w-3.5 h-3.5 text-amber-600" />
                <h3 className="proposal-section-title">Not included</h3>
              </div>
              <ul className="mt-2 space-y-1.5">
                {scopeExclusions.map((item, index) => (
                  <li key={index} className="flex items-start gap-1.5">
                    <span className="text-amber-500 font-bold shrink-0 text-[9px] leading-none mt-0.5">✕</span>
                    <span className="text-[8.1px] leading-snug text-slate-700">{item}</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Optional extras */}
          <div className="mt-5 border border-slate-200">
            <div className="flex items-center justify-between gap-3 px-3 py-2 border-b border-slate-200 bg-slate-50">
              <div className="flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-sky-700" />
                <h3 className="proposal-section-title">Optional extras — quoted on request</h3>
              </div>
              <span className="proposal-meta">Not included in the total</span>
            </div>
            <div className="divide-y divide-slate-100">
              {optionalUpgradesList.map((opt) => (
                <div key={opt.id} className="flex items-start justify-between gap-5 px-3 py-2">
                  <div>
                    <p className="text-[9px] font-bold text-slate-900">{opt.title}</p>
                    <p className="text-[8px] leading-snug text-slate-500 mt-0.5">{opt.description}</p>
                  </div>
                  <span className="proposal-mono text-[9px] font-bold text-sky-900 whitespace-nowrap text-right">
                    Indicative +{formatNZD(opt.additionalCostNZD)}
                    <span className="block font-normal text-slate-500 text-[7.5px]">Not included</span>
                  </span>
                </div>
              ))}
            </div>
          </div>

          {/* Investment close */}
          <div className="mt-5">
            <div className="border-t-2 border-slate-900 pt-3 flex items-end justify-between gap-6">
              <div>
                <span className="proposal-eyebrow">Total contract investment</span>
                <p className="proposal-copy mt-1 max-w-[105mm]">
                  Includes all scheduled scope and GST. Optional extras are quoted separately and do not change this total.
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="proposal-mono text-[20px] leading-none font-bold text-slate-900">
                  {formatNZD(quoteTotalNZD)}
                </p>
                <p className="proposal-meta mt-1">Incl. {commercial.gstPercent}% GST</p>
              </div>
            </div>
          </div>

          <PageFooter page={2} />
        </section>

        {/* ===================== OPTIONAL PRICED SCHEDULE ===================== */}
        {hasItemizedAppendix && (
          <section className="proposal-page" data-proposal-page="3">
            <CompactMasthead page={3} />

            <div className="mt-4">
              <span className="proposal-eyebrow" style={{ color: docCopy.accent }}>
                Appendix A · {detailLevel === 'itemized_rates' ? 'Itemised with rates' : 'Itemised schedule'}
              </span>
              <h2 className="proposal-page-title mt-1">Priced scope schedule</h2>
              <p className="proposal-meta mt-1">
                Component quantities for the scheduled packages. All amounts exclude GST.
              </p>
            </div>

            <div className="mt-4 space-y-3">
              {holisticScopes.map((pkg) => (
                <div key={pkg.id}>
                  <div className="flex items-baseline justify-between gap-4 border-b border-slate-200 pb-1">
                    <h3 className="text-[9px] font-bold uppercase tracking-wider text-slate-800">
                      {pkg.cleanTitle}
                    </h3>
                    <span className="proposal-mono text-[9px] font-bold text-slate-900">
                      {formatNZD(pkg.subtotalNZD)}
                    </span>
                  </div>
                  <table className="proposal-table mt-1">
                    <thead>
                      <tr>
                        <th className="w-16">Ref</th>
                        <th>Component</th>
                        <th className="w-14 text-right">Qty</th>
                        <th className="w-16">Unit</th>
                        {detailLevel === 'itemized_rates' && <th className="w-20 text-right">Rate</th>}
                        <th className="w-20 text-right">Line total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pkg.rows.map((row) => (
                        <tr key={row.id}>
                          <td className="proposal-mono text-[7.5px] text-slate-500">{row.itemCode || '—'}</td>
                          <td className="text-[8px]">{row.description}</td>
                          <td className="text-right proposal-mono text-[8px]">{row.quantity}</td>
                          <td className="text-[8px] text-slate-500">{row.unit}</td>
                          {detailLevel === 'itemized_rates' && (
                            <td className="text-right proposal-mono text-[8px]">
                              {formatNZD(row.unitSellNZD)}
                            </td>
                          )}
                          <td className="text-right proposal-mono text-[8px] font-semibold">
                            {formatNZD(row.totalNZD)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>

            <div className="mt-auto pt-4">
              <div className="flex items-center justify-between border-t-2 border-slate-900 pt-2">
                <span className="text-[9px] font-bold uppercase tracking-wider">Total excluding GST</span>
                <span className="proposal-mono text-[11px] font-bold">{formatNZD(quoteSubtotalNZD)}</span>
              </div>
            </div>

            <PageFooter page={3} />
          </section>
        )}

        {/* ========================= CONTRACT & TERMS ========================= */}
        <section className="proposal-page" data-proposal-page={contractPageIndex}>
          <CompactMasthead page={contractPageIndex} />

          <div className="mt-4">
            <span className="proposal-eyebrow" style={{ color: docCopy.accent }}>
              Section {hasItemizedAppendix ? '04' : '03'} · Contract
            </span>
            <h2 className="proposal-page-title mt-1">Contract & terms</h2>
            <p className="proposal-meta mt-1">
              Payment schedule, trade terms and acceptance for {quote.clientName}.
            </p>
          </div>

          <div className="mt-2 border-y border-slate-200 py-2 flex items-center justify-between gap-4">
            <span className="proposal-fact-label">Contract value</span>
            <span className="proposal-mono text-[16px] leading-none font-bold text-slate-900">
              {formatNZD(quoteTotalNZD)} <span className="text-[8px] font-normal text-slate-500">incl. GST</span>
            </span>
          </div>

          {/* Payment schedule */}
          <div className="mt-4">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-1.5">
              <h3 className="proposal-section-title">Payment schedule</h3>
              <span className="proposal-meta">
                NZ Construction Contracts Act 2002 · {paymentMilestones.reduce((sum, m) => sum + m.percentage, 0)}%
              </span>
            </div>
            <div className="grid grid-cols-2 gap-x-6 gap-y-2 mt-2">
              {paymentMilestones.map((milestone, index) => (
                <div key={index} className="flex items-start justify-between gap-3 border-b border-slate-100 pb-2">
                  <div>
                    <p className="text-[9px] font-bold text-slate-900">
                      {milestone.stage} <span className="text-slate-400 font-normal">({milestone.percentage}%)</span>
                    </p>
                    <p className="proposal-meta mt-0.5">{milestone.description}</p>
                  </div>
                  <span className="proposal-mono text-[9.5px] font-bold text-slate-900 whitespace-nowrap">
                    {formatNZD(quoteTotalNZD * (milestone.percentage / 100))}
                  </span>
                </div>
              ))}
            </div>
            {brand.hasBankDetails && (
              <div className="mt-3 border border-slate-200 bg-slate-50 px-3 py-2">
                <p className="proposal-fact-label">Payment details</p>
                {brand.bankAccountLines.map((line) => (
                  <p key={line} className="proposal-meta mt-0.5">{line}</p>
                ))}
                <p className="proposal-meta mt-0.5">Payment terms: {brand.paymentTerms}</p>
              </div>
            )}
          </div>

          {/* Terms */}
          <div className="mt-4">
            <div className="flex items-center gap-1.5 border-b border-slate-200 pb-1.5">
              <FileText className="w-3.5 h-3.5 text-slate-600" />
              <h3 className="proposal-section-title">Terms of trade</h3>
            </div>
            <ol className="mt-2 space-y-1.5">
              {termsItems.map((term, index) => (
                <li key={index} className="flex items-start gap-2">
                  <span className="proposal-mono text-[8px] font-bold text-slate-400 mt-0.5">
                    {String(index + 1).padStart(2, '0')}
                  </span>
                  <span className="text-[8.5px] leading-snug text-slate-700">{term}</span>
                </li>
              ))}
            </ol>
          </div>

          {/* Warranty and compliance */}
          <div className="mt-4 grid grid-cols-[1fr_58mm] gap-4">
            <div className="border-l-2 border-emerald-600 bg-emerald-50/50 px-3 py-2.5">
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                <h3 className="text-[9px] font-bold uppercase tracking-wider text-emerald-950">
                  Warranty & compliance
                </h3>
              </div>
              <p className="proposal-meta mt-1 text-emerald-900">
                All panels and flashings carry a 25 to 35-year coating and substrate warranty.
                {' '}{tradeName} warrants installation weathertightness for {warrantyYears} years under NZBC E2/AS1.
                A Producer Statement PS3 is issued for the Council Code Compliance Certificate.
              </p>
            </div>
            <div className="border border-slate-200 p-2.5">
              <span className="proposal-fact-label">Supervision</span>
              <p className="text-[9px] font-bold text-slate-900 mt-0.5">{lbpSupervisorName}</p>
              <p className="proposal-meta">Licensed Building Practitioner {lbpNumber}</p>
              <p className="proposal-meta mt-1">SiteWise Green · WorkSafe NZ</p>
            </div>
          </div>

          {/* Acceptance */}
          <div className="mt-4">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 pb-1.5">
              <h3 className="proposal-section-title">Acceptance</h3>
              <span className="proposal-meta">Sign to accept this proposal and the terms above</span>
            </div>

            {isAccepted ? (
              <div className="mt-2 border border-emerald-200 bg-emerald-50/60 px-3 py-2.5">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <p className="text-[10px] font-bold text-emerald-950">Proposal accepted</p>
                </div>
                <p className="proposal-meta mt-1 text-emerald-900">
                  Accepted by <strong>{quote.clientSignature || clientSignerName || quote.clientName}</strong> on{' '}
                  {formatDate(quote.signedAt || new Date().toISOString())}. Coil allocation and the production slot can now be booked.
                </p>
              </div>
            ) : (
              <>
                <form onSubmit={handleClientAccept} className="mt-2 space-y-2.5 print:hidden">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block proposal-fact-label mb-1">Authorised client / signer name *</label>
                      <input
                        type="text"
                        required
                        placeholder="Full name"
                        value={clientSignerName}
                        onChange={(e) => setClientSignerName(e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-slate-300 rounded-md bg-white font-semibold text-slate-900 text-[10px] focus:ring-1 focus:ring-sky-500 focus:outline-hidden"
                      />
                    </div>
                    <div>
                      <span className="block proposal-fact-label mb-1">Execution date</span>
                      <div className="px-2.5 py-1.5 border border-slate-200 rounded-md bg-slate-50 text-slate-700 proposal-mono text-[9px]">
                        {new Date().toLocaleDateString('en-NZ', { dateStyle: 'long' })}
                      </div>
                    </div>
                  </div>

                  <label className="flex items-start gap-2 text-slate-700 text-[9px] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={isSignAgreementChecked}
                      onChange={(e) => setIsSignAgreementChecked(e.target.checked)}
                      className="w-3.5 h-3.5 text-sky-600 rounded border-slate-300 mt-0.5 cursor-pointer"
                    />
                    <span className="leading-snug">
                      I accept this proposal, the scope of works, the payment schedule and the terms of trade.
                      I authorise coil procurement and the production slot.
                    </span>
                  </label>

                  <button
                    type="submit"
                    disabled={!clientSignerName.trim() || !isSignAgreementChecked}
                    className="inline-flex items-center gap-1.5 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 text-white rounded-lg font-bold text-[10px] transition-colors cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    Accept & execute proposal
                  </button>
                </form>

                <div className="hidden print:block mt-5">
                  <div className="grid grid-cols-2 gap-10">
                    <div>
                      <div className="h-10 border-b border-slate-400" />
                      <div className="flex items-center justify-between gap-3 mt-1.5">
                        <span className="proposal-fact-label">Client signature</span>
                        <span className="proposal-meta">{quote.clientName}</span>
                      </div>
                    </div>
                    <div>
                      <div className="h-10 border-b border-slate-400" />
                      <div className="flex items-center justify-between gap-3 mt-1.5">
                        <span className="proposal-fact-label">Date</span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-10 mt-5">
                    <div>
                      <div className="h-10 border-b border-slate-400" />
                      <div className="flex items-center justify-between gap-3 mt-1.5">
                        <span className="proposal-fact-label">For {tradeName}</span>
                        <span className="proposal-meta">{lbpSupervisorName}</span>
                      </div>
                    </div>
                    <div>
                      <div className="h-10 border-b border-slate-400" />
                      <div className="flex items-center justify-between gap-3 mt-1.5">
                        <span className="proposal-fact-label">Date</span>
                      </div>
                    </div>
                  </div>

                  <p className="proposal-meta mt-4">
                    Signing accepts this proposal and the Terms of Trade. Please return the signed page to {tradeName}.
                  </p>
                </div>
              </>
            )}
          </div>

          {/* Small print */}
          <div className="mt-4 border-t border-slate-200 pt-2.5 flex items-start gap-2">
            <Building className="w-3.5 h-3.5 text-slate-400 shrink-0 mt-0.5" />
            <p className="text-[7.5px] leading-snug text-slate-500">
              {getBusinessFooterIdentity(brand)} · Work carried out to NZBC E2/AS1 and the MRM Code of Practice.
              This proposal is valid until {formatDate(quote.expiresAt)} and is subject to the terms above.
            </p>
          </div>

          <PageFooter page={contractPageIndex} />
        </section>
      </div>
    </div>
  );
};
