import { DEFAULT_ROOF_SHEET_SPEC } from '../constants/roofSheetSpec';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { 
  Quote, 
  SpreadsheetSection, 
  SpreadsheetRow, 
  Lead, 
  MasterPricingCatalogue,
  RoofingProfile,
  CoilMaterial,
  Project,
  FlashingGirthTier,
  FlashingType
} from '../types/crm';
import { formatNZD, formatNZDWithDecimals, calculateGST, formatDate } from '../utils/formatters';
import { calculateValidityDate } from '../lib/commercial';
import {
  findSupplierBranch,
  formatBranchLead,
  freightForBranch
} from '../lib/suppliers';
import { evaluateFormula, exportToCSV, copyTableForExcel } from '../utils/excelExporter';
import { OneDriveSyncModal } from './OneDriveSyncModal';
import { 
  Plus, 
  Trash2, 
  Eye, 
  Printer, 
  ShieldCheck, 
  X, 
  Check, 
  ChevronDown, 
  ChevronUp, 
  Layers, 
  FileSpreadsheet, 
  Calculator, 
  Download, 
  Copy, 
  Cloud, 
  ExternalLink, 
  Sparkles, 
  Percent, 
  Sliders, 
  FileText, 
  Settings2, 
  CheckCircle2, 
  AlertCircle, 
  RotateCcw, 
  FolderSync, 
  HelpCircle,
  Building,
  UserCheck,
  Search,
  UploadCloud,
  FileUp,
  Table,
  ArrowDownToLine,
  Compass,
  Ruler,
  Droplets,
  HardHat,
  GitCompare,
  Send,
  Lock,
  Clock,
  CheckCircle,
  Palette,
  ArrowLeft,
  ArrowRight,
  LayoutTemplate,
  FileCheck,
  ListChecks
} from 'lucide-react';
import { ArchtechLogo } from './ArchtechLogo';
import { ArchitecturalSvgDiagram } from './ArchitecturalSvgDiagram';
import { 
  createDraftRevisionFromIssuedQuote,
  recalculateQuoteWithMatrix, 
  switchQuoteMaterialAndProfile, 
  canApplyPriceMatrix, 
  isQuoteExpired, 
  getEffectiveQuoteStatus, 
  getDaysUntilExpiry,
  generateClientQuoteToken,
  generateQuoteManageToken,
  ensureQuoteManageToken,
  acceptQuoteByClient
} from '../utils/quoteVersioning';
import {
  publishClientQuote,
  revokeClientQuote,
  fetchClientQuoteStatuses,
  type ClientQuoteStatusUpdate
} from '../lib/clientQuoteApi';
import { formatQuoteVersion, hasQuoteContentChanged } from '../utils/quoteImmutability';
import {
  addCalendarDaysIso,
  evaluateQuoteFollowUp,
  getQuoteFollowUpDueDate,
  normalizeFollowUpDays,
  updateQuoteFollowUpSettings
} from '../utils/quoteFollowUp';
import { 
  MODULAR_COIL_MATERIALS, 
  MODULAR_TRAY_PROFILES, 
  MODULAR_FLASHING_TYPES, 
  MODULAR_RAINWATER_PRODUCTS,
  PAN_SIZE_BANDS,
  calculateDynamicRainwaterRate,
  regenerateQuoteVersionWithMatrix,
  compareQuoteVersions,
  getStoredPricingMatrix
} from '../utils/pricingMatrix';
import { resolveFlashingUnitRate, resolveTrayUnitRate } from '../utils/pricingSource';
import {
  checkQuotePriceBook,
  getPriceBookRevision,
  priceBookBlockedMessage,
  priceBookHasProduct,
  quotePriceBookLabel,
  rowPriceBookNeed,
  stampQuotePriceBookRevision
} from '../utils/priceBookGate';
import { PriceBookStop } from './PriceBookStop';
import { 
  runCodeComplianceAudit, 
  generateSmartScopeOfWorks, 
  QuoteAuditResult, 
  ComplianceIssue 
} from '../utils/smartRoofingEngine';
import { SmartTakeoffModal } from './SmartTakeoffModal';
import { SystemKitModal } from './SystemKitModal';
import { SmartComplianceAuditorDrawer } from './SmartComplianceAuditorDrawer';
import { SmartProposalAIPolisherModal } from './SmartProposalAIPolisherModal';
import { ProposalPreview } from './ProposalPreview';
import { ExactRoofingHub } from './exactroofing/ExactRoofingHub';
import { RoofBomSummary, ExactRoofModelSnapshot } from '../types/exactRoofing';
import { applyBomToQuoteObject } from '../utils/exactRoofingBomBridge';
import {
  EnvelopeRevisionKind,
  EnvelopeSnapshot
} from '../types/exactRoofing';
import { buildEnvelopeSnapshot } from '../utils/envelopeSnapshot';
import {
  buildOrderPackViaPipeline,
  checkRoofAreaSanity,
  createRoofPipelineState,
  ensureBom
} from '../utils/roofPipeline';
import { evaluateTakeoffCompleteness } from '../utils/takeoffCompleteness';
import { getAssignableRoofLinesMultiLevel } from '../utils/exactRoofingEngine';
import { getMergedFlashingLibrary } from '../utils/exactRoofingFlashingBridge';
import {
  buildBlankDraftQuoteForProject,
  buildBlankDraftQuoteFromLead,
  getQuotesForProject
} from '../utils/projectScoping';
import { useCompanySettings } from '../hooks/useCompanySettings';
import { useAuth } from '../contexts/AuthContext';
import { canViewCosts } from '../lib/teamAuthority';
import { getCrmFollowUpDays, getTakeoffWastePercent } from '../lib/toolSettings';
import type { CompanySettings } from '../lib/companySettings';
import { getSupplierBranchNames } from '../lib/companySettings';
import { VariationsPanel } from './VariationsPanel';
import { SalesOrdersPanel } from './SalesOrdersPanel';
import { approvedVariationSummary, resolveVariationGstPercent, variationLabel } from '../utils/variations';
import { milestoneSplitError } from '../lib/proposalPreferences';

function buildDefaultProposalCoverLetter(
  quote: Quote,
  companyProfile: CompanySettings['companyProfile']
): string {
  if (quote.proposalCoverLetter) return quote.proposalCoverLetter;
  const { tradeName, lbpSupervisorName, lbpNumber, warrantyYears } = companyProfile;
  if (quote.category === 'Residential Re-Roof' || quote.profile?.includes('Corrugate')) {
    return `Thank you for inviting ${tradeName} to provide a comprehensive re-roofing proposal for your home at ${quote.siteAddress || 'your property'}.\n\n${tradeName} specializes in all profiled metal roofing — delivering turn-key strip-and-replace solutions with complete peace of mind. We carefully stage our work each day to ensure your home remains completely weather-tight throughout the project. Our team provides WorkSafe-certified perimeter edge protection, thorough structural purlin inspections, and daily magnetic sweeps of your grounds to keep your family and pets safe.\n\nYour new ${quote.profile || 'profiled metal'} roof in ${quote.material || 'prepainted steel'} is sourced directly from The Roofing Store, backed by up to 35-year manufacturer warranties and a ${warrantyYears}-Year ${tradeName} Workmanship Guarantee supervised by Licensed Building Practitioner ${lbpSupervisorName} (${lbpNumber}).`;
  }
  return `Thank you for the opportunity to present our comprehensive quotation for the profiled metal roofing package at ${quote.siteAddress || 'the specified site'}.\n\n${tradeName} is an accredited specialist installer of all profiled metal roofing and custom-folded architectural flashings. All roll-forming and coil substrates are sourced directly from The Roofing Store (NZ), fabricated with Vitor+® and MagnaFlow® prepainted steel to withstand New Zealand's severe marine and high-wind environments.\n\nAll installations are managed by registered Licensed Building Practitioners (LBP) under the supervision of ${lbpSupervisorName} (${lbpNumber}), ensuring complete compliance with NZBC E2/AS1, MRM Code of Practice, and local council Producer Statement PS3 requirements.`;
}

interface Props {
  quotes: Quote[];
  leads: Lead[];
  projects?: Project[];
  catalogue: MasterPricingCatalogue;
  onUpdateQuote: (quote: Quote) => void;
  onAddQuote: (quote: Quote) => Promise<Quote> | Quote;
  onUpdateProject?: (project: Project) => void;
  prefillLead?: Lead | null;
  onClearPrefillLead?: () => void;
  onNavigateToCatalogue?: () => void;
  onOpenClientPortalQuote?: (quoteId: string, projectId?: string) => void;
  initialQuoteId?: string;
  initialProjectId?: string;
  onBackToJob?: (projectId: string) => void;
  onOpenSettings?: () => void;
  /** Opens the live job card straight after a quote is marked accepted. */
  onOpenLiveJobCard?: (projectId: string) => void;
}

export const QuoteBuilder: React.FC<Props> = ({
  quotes,
  leads,
  projects = [],
  catalogue,
  onUpdateQuote,
  onAddQuote,
  onUpdateProject,
  prefillLead,
  onClearPrefillLead,
  onNavigateToCatalogue,
  onOpenClientPortalQuote,
  initialQuoteId,
  initialProjectId,
  onBackToJob,
  onOpenSettings,
  onOpenLiveJobCard
}) => {
  const companySettings = useCompanySettings();
  const { activeRole, authorityOverrides } = useAuth();
  const canSeeCosts = canViewCosts(activeRole, authorityOverrides);
  const minimumGpPercent = companySettings.toolSettings.quoting.minimumGpPercent;
  const scopedProject = useMemo(
    () => (initialProjectId ? projects.find((p) => p.id === initialProjectId) : undefined),
    [initialProjectId, projects]
  );

  const projectQuotes = useMemo(
    () => (scopedProject ? getQuotesForProject(quotes, scopedProject) : quotes),
    [quotes, scopedProject]
  );

  const pendingProjectDraft = useMemo(
    () =>
      scopedProject && projectQuotes.length === 0
        ? buildBlankDraftQuoteForProject(scopedProject)
        : undefined,
    [scopedProject, projectQuotes.length]
  );

  const pendingLeadDraft = useMemo(
    () => (prefillLead ? buildBlankDraftQuoteFromLead(prefillLead) : undefined),
    [prefillLead]
  );

  const resolveInitialQuoteId = () => {
    if (pendingLeadDraft) return pendingLeadDraft.id;
    if (scopedProject) {
      if (initialQuoteId && projectQuotes.some((q) => q.id === initialQuoteId)) {
        return initialQuoteId;
      }
      return projectQuotes[0]?.id || pendingProjectDraft?.id || '';
    }
    if (initialQuoteId && quotes.some((q) => q.id === initialQuoteId)) {
      return initialQuoteId;
    }
    return quotes[0]?.id || '';
  };

  const [selectedQuoteId, setSelectedQuoteId] = useState<string>(resolveInitialQuoteId);

  const activeQuote: Quote = useMemo(() => {
    if (pendingLeadDraft && (!initialQuoteId || selectedQuoteId === pendingLeadDraft.id)) {
      return pendingLeadDraft;
    }
    if (scopedProject) {
      const matched =
        projectQuotes.find((q) => q.id === selectedQuoteId) ||
        (initialQuoteId ? projectQuotes.find((q) => q.id === initialQuoteId) : undefined) ||
        projectQuotes[0] ||
        pendingProjectDraft;
      if (matched) return matched;
    }
    return (
      quotes.find((q) => q.id === selectedQuoteId) ||
      quotes[0] ||
      buildBlankDraftQuoteForProject({
        id: 'standalone',
        projectNumber: 'JOB-DRAFT',
        title: 'Roofing Quote',
        clientName: 'Client',
        clientEmail: '',
        siteAddress: 'Site Address',
        region: 'Auckland',
        architect: '',
        headContractor: '',
        profile: 'Archtech Super Seam 38mm',
        material: 'The Roofing Store MagnaFlow®',
        colorName: 'FlaxPod',
        roofAreaM2: 0,
        roofPitchDegrees: 15,
        windZone: 'High',
        exposureZone: 'Zone C (Medium)',
        contractValueNZD: 0,
        startDate: new Date().toISOString().split('T')[0],
        targetCompletionDate: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
        status: 'pre_construction',
        progressPercent: 0,
        estimatedCompletionDate: '',
        milestones: [],
        variations: [],
        photos: [],
        ps3Status: 'pending',
        activityFeed: []
      })
    );
  }, [
    pendingLeadDraft,
    initialQuoteId,
    selectedQuoteId,
    scopedProject,
    projectQuotes,
    pendingProjectDraft,
    quotes
  ]);

  const lastInitialQuoteIdRef = useRef<string | undefined>(undefined);

  useEffect(() => {
    if (pendingLeadDraft) {
      setSelectedQuoteId(pendingLeadDraft.id);
      return;
    }
    if (scopedProject) {
      if (
        initialQuoteId &&
        initialQuoteId !== lastInitialQuoteIdRef.current &&
        projectQuotes.some((q) => q.id === initialQuoteId)
      ) {
        lastInitialQuoteIdRef.current = initialQuoteId;
        setSelectedQuoteId(initialQuoteId);
      } else if (projectQuotes.some((q) => q.id === selectedQuoteId)) {
        // Keep the quote the user picked in the selector.
      } else {
        setSelectedQuoteId(projectQuotes[0]?.id || pendingProjectDraft?.id || '');
      }
      return;
    }
    if (
      initialQuoteId &&
      initialQuoteId !== lastInitialQuoteIdRef.current &&
      quotes.some((q) => q.id === initialQuoteId)
    ) {
      lastInitialQuoteIdRef.current = initialQuoteId;
      setSelectedQuoteId(initialQuoteId);
    }
  }, [
    initialQuoteId,
    initialProjectId,
    scopedProject?.id,
    projectQuotes,
    pendingProjectDraft?.id,
    pendingLeadDraft?.id
  ]);

  const persistQuoteUpdate = async (updated: Quote): Promise<Quote | undefined> => {
    const previous = quotes.find((q) => q.id === updated.id);
    if (previous?.status === 'superseded') {
      showMatrixToast(
        'This version was replaced. Open the latest version or create a new version to edit.',
        'error'
      );
      return;
    }
    if (previous?.status === 'accepted') {
      showMatrixToast('Accepted quotes are locked. Create a variation to change them.', 'error');
      return;
    }
    // The proposal prints these percentages, so a changed split that does not add
    // up to 100% must never reach the quote.
    const before = JSON.stringify(previous?.proposalPaymentMilestones ?? null);
    const after = JSON.stringify(updated.proposalPaymentMilestones ?? null);
    if (before !== after) {
      const splitError = milestoneSplitError(updated.proposalPaymentMilestones);
      if (splitError) {
        showMatrixToast(splitError, 'error');
        return;
      }
    }

    // An issued version is fixed. Any price, scope or term edit becomes a fresh
    // draft version; the live link keeps showing the previous version until the
    // draft is sent.
    const isLiveIssued =
      previous &&
      ['sent', 'viewed', 'viewed_by_client', 'expired'].includes(previous.status);
    if (previous && isLiveIssued && hasQuoteContentChanged(previous, updated)) {
      const draft = createDraftRevisionFromIssuedQuote(
        previous,
        'Price or scope edited in the Quote Builder.',
        'Marcus Kuhtze (Staff)',
        stampQuotePriceBookRevision(updated, catalogue)
      );
      const savedDraft = await onAddQuote(draft);
      setSelectedQuoteId(savedDraft.id);
      showMatrixToast(
        `${formatQuoteVersion(previous.version)} stays on the customer link. Your change is saved in draft ${formatQuoteVersion(draft.version)} (${savedDraft.quoteNumber}). Send it to make it live.`,
        'info'
      );
      return savedDraft;
    }

    const pricedUpdated = stampQuotePriceBookRevision(updated, catalogue);
    const exists = quotes.some((q) => q.id === updated.id);
    let savedQuote = pricedUpdated;
    if (exists) {
      onUpdateQuote(pricedUpdated);
    } else {
      const boundQuote: Quote = scopedProject
        ? { ...pricedUpdated, projectId: pricedUpdated.projectId || scopedProject.id }
        : pricedUpdated;
      try {
        savedQuote = await onAddQuote(boundQuote);
      } catch (error) {
        showMatrixToast(
          error instanceof Error ? error.message : 'The quote number could not be issued.',
          'error'
        );
        return undefined;
      }
      setSelectedQuoteId(savedQuote.id);
      if (prefillLead && onClearPrefillLead) {
        onClearPrefillLead();
      }
    }

    // The server copy is published only by an explicit send, reissue or status
    // action. Routine edits must never change an issued server version.
    if (savedQuote.clientToken && savedQuote.status !== 'draft') {
      const publishable = ensureQuoteManageToken(savedQuote);
      if (publishable !== savedQuote) {
        onUpdateQuote(publishable);
      }
    }
    return savedQuote;
  };

  // Primary View Mode: Calm Commercial Summary default -> Full Takeoff Editor -> Proposal Preview
  const [viewMode, setViewMode] = useState<'summary' | 'spreadsheet' | 'client_portal'>('summary');

  // The proposal preview is portalled to <body> so print output can hide the
  // staff app shell and show only the proposal.
  useEffect(() => {
    document.body.classList.toggle('proposal-preview-open', viewMode === 'client_portal');
    return () => document.body.classList.remove('proposal-preview-open');
  }, [viewMode]);

  // OneDrive modal state
  const [isOneDriveModalOpen, setIsOneDriveModalOpen] = useState(false);

  // Excel Paste Modal
  const [isPasteModalOpen, setIsPasteModalOpen] = useState(false);
  const [pastedText, setPastedText] = useState('');

  // Column visibility toggles for Excel mode (Clean progressive disclosure)
  const [showCostColumnsState, setShowCostColumns] = useState(false);
  const showCostColumns = canSeeCosts && showCostColumnsState;
  const [showWastageColumn, setShowWastageColumn] = useState(false);
  const [showFormulaColumn, setShowFormulaColumn] = useState(false);
  const [showSupplierColumn, setShowSupplierColumn] = useState(false);
  const [isQuoteActionsOpen, setIsQuoteActionsOpen] = useState(false);
  const [showQuoteVariations, setShowQuoteVariations] = useState(false);
  const [showQuoteSalesOrders, setShowQuoteSalesOrders] = useState(false);
  const acceptedQuoteProject =
    scopedProject ||
    (activeQuote.projectId ? projects.find((project) => project.id === activeQuote.projectId) : undefined);
  const quoteVariationSummary = approvedVariationSummary(
    acceptedQuoteProject,
    resolveVariationGstPercent(companySettings)
  );
  const quoteVariationsTotal = quoteVariationSummary.totals.totalIncGstNZD;
  const activeFollowUp = evaluateQuoteFollowUp(
    activeQuote,
    undefined,
    getCrmFollowUpDays(companySettings)
  );
  const isOpenFollowUpQuote = ['sent', 'viewed', 'viewed_by_client', 'expired'].includes(
    activeQuote.status
  );
  const showFollowUpSettings = isOpenFollowUpQuote || activeQuote.status === 'draft';
  const quoteReplies = [...(activeQuote.clientReplies || [])].sort((a, b) =>
    b.createdAt.localeCompare(a.createdAt)
  );
  const replyKindLabel: Record<string, string> = {
    question: 'Question',
    photo: 'Photo',
    change_request: 'Change request',
    pricing_request: 'Pricing request',
    decline: 'Declined',
    colour_confirmation: 'Colour confirmation'
  };
  const handleFollowUpSettings = (patch: {
    followUpDays?: number;
    followUpOwner?: string;
    nextAction?: string;
  }) => {
    persistQuoteUpdate(updateQuoteFollowUpSettings(activeQuote, patch));
  };

  // Active cell in formula bar
  const [selectedCellInfo, setSelectedCellInfo] = useState<{ rowId: string; colKey: string; cellLabel: string; value: string }>({
    rowId: '',
    colKey: '',
    cellLabel: 'A1',
    value: ''
  });

  // Client Portal State
  const [copiedToast, setCopiedToast] = useState(false);
  const [linkStatuses, setLinkStatuses] = useState<Record<string, ClientQuoteStatusUpdate>>({});
  const activeQuoteBaseNumber =
    activeQuote.baseQuoteNumber || activeQuote.quoteNumber.replace(/-v\d+.*$/, '');
  const quoteFamilyIdsKey = useMemo(
    () =>
      Array.from(
        new Set(
          quotes
            .filter(
              (quote) =>
                (quote.baseQuoteNumber || quote.quoteNumber.replace(/-v\d+.*$/, '')) ===
                  activeQuoteBaseNumber &&
                (quote.clientToken ||
                  quote.id === activeQuote.id ||
                  quote.supersedesId ||
                  quote.supersededById)
            )
            .map((quote) => quote.id)
        )
      )
        .sort()
        .join(','),
    [quotes, activeQuoteBaseNumber, activeQuote.id]
  );

  useEffect(() => {
    const ids = quoteFamilyIdsKey ? quoteFamilyIdsKey.split(',').filter(Boolean) : [];
    if (ids.length === 0) return;
    let cancelled = false;
    void fetchClientQuoteStatuses(ids)
      .then((updates) => {
        if (cancelled || updates.length === 0) return;
        setLinkStatuses((prev) => {
          const next = { ...prev };
          for (const update of updates) next[update.id] = update;
          return next;
        });
      })
      .catch(() => {
        // Keep the latest known link status when the server is offline.
      });
    return () => {
      cancelled = true;
    };
  }, [quoteFamilyIdsKey]);

  const refreshLinkStatuses = async (extraIds: string[] = []) => {
    const ids = Array.from(
      new Set(
        [...quoteFamilyIdsKey.split(','), ...extraIds]
          .map((id) => id.trim())
          .filter(Boolean)
      )
    );
    if (ids.length === 0) return;
    try {
      const updates = await fetchClientQuoteStatuses(ids);
      if (updates.length === 0) return;
      setLinkStatuses((prev) => {
        const next = { ...prev };
        for (const update of updates) next[update.id] = update;
        return next;
      });
    } catch {
      // Keep the latest known status; the App activity sync retries.
    }
  };

  const familyLinkRecords = useMemo(() => {
    const ids = quoteFamilyIdsKey ? quoteFamilyIdsKey.split(',').filter(Boolean) : [];
    return ids
      .map((id) => linkStatuses[id])
      .filter((item): item is ClientQuoteStatusUpdate => Boolean(item));
  }, [quoteFamilyIdsKey, linkStatuses]);

  const latestViewedLink = useMemo(
    () =>
      [...familyLinkRecords]
        .filter((record) => Boolean(record.viewedAt))
        .sort(
          (a, b) =>
            new Date(b.viewedAt || 0).getTime() - new Date(a.viewedAt || 0).getTime()
        )[0],
    [familyLinkRecords]
  );

  const liveLinkRecord = useMemo(
    () =>
      [...familyLinkRecords]
        .filter(
          (record) =>
            !record.supersededAt &&
            !record.supersededByQuoteId &&
            record.status !== 'superseded' &&
            !record.revokedAt
        )
        .sort(
          (a, b) =>
            new Date(b.publishedAt || b.updatedAt).getTime() -
            new Date(a.publishedAt || a.updatedAt).getTime()
        )[0],
    [familyLinkRecords]
  );
  const supersededLocalQuote = activeQuote.supersedesId
    ? quotes.find((quote) => quote.id === activeQuote.supersedesId)
    : undefined;
  const liveVersionNumber =
    liveLinkRecord?.version ??
    (activeQuote.status !== 'draft' && activeQuote.status !== 'superseded'
      ? activeQuote.version || 1
      : supersededLocalQuote?.version);
  const showVersionPanel =
    Boolean(activeQuote.clientToken) ||
    Boolean(activeQuote.supersedesId) ||
    familyLinkRecords.length > 0 ||
    activeQuote.status === 'accepted';

  // Versioning & Master Matrix Pricing State
  const [isNewVersionModalOpen, setIsNewVersionModalOpen] = useState(false);
  const [versionReason, setVersionReason] = useState('');
  const [isSwitchSpecModalOpen, setIsSwitchSpecModalOpen] = useState(false);
  const [switchProfile, setSwitchProfile] = useState<RoofingProfile>(activeQuote.profile || 'Archtech Super Seam 38mm');
  const [switchMaterial, setSwitchMaterial] = useState<CoilMaterial>(activeQuote.material || 'The Roofing Store MagnaFlow®');
  const [switchPanSizeMm, setSwitchPanSizeMm] = useState<number>((activeQuote as any).panWidthMm || 450);
  const [matrixToast, setMatrixToast] = useState<{ text: string; type: 'success' | 'info' | 'error' } | null>(null);

  // Version Comparison & Approval Modals
  const [isCompareModalOpen, setIsCompareModalOpen] = useState(false);
  const [compareTargetQuoteId, setCompareTargetQuoteId] = useState<string>('');
  const [isAcceptModalOpen, setIsAcceptModalOpen] = useState(false);
  const [signerNameInput, setSignerNameInput] = useState(activeQuote.clientName || '');
  const [isDeclineModalOpen, setIsDeclineModalOpen] = useState(false);
  const [declineReasonInput, setDeclineReasonInput] = useState('');

  // Dynamic Matrix Item Calculator Modal State
  const [isDynamicMatrixItemModalOpen, setIsDynamicMatrixItemModalOpen] = useState(false);
  const [matrixItemCategory, setMatrixItemCategory] = useState<'tray' | 'flashing'>('tray');
  const [dynTrayProfile, setDynTrayProfile] = useState<RoofingProfile>('Archtech Super Seam 38mm');
  const [dynTrayMaterial, setDynTrayMaterial] = useState<CoilMaterial>('The Roofing Store MagnaFlow®');
  const [dynTrayPanSizeMm, setDynTrayPanSizeMm] = useState<number>(450);
  const [dynTrayQty, setDynTrayQty] = useState<number>(180);
  const [dynTrayUnit, setDynTrayUnit] = useState<'lm' | 'm2'>('lm');
  const [dynTrayMarkup, setDynTrayMarkup] = useState<number>(22);

  const [dynFlashingType, setDynFlashingType] = useState<FlashingType>('Ridge Cap Vent');
  const [dynFlashingMaterial, setDynFlashingMaterial] = useState<CoilMaterial>('The Roofing Store MagnaFlow®');
  const [dynFlashingGirthTier, setDynFlashingGirthTier] = useState<FlashingGirthTier>('301-450mm');
  const [dynFlashingQty, setDynFlashingQty] = useState<number>(36);
  const [dynFlashingMarkup, setDynFlashingMarkup] = useState<number>(25);

  // Smart Engine & AI Modals State
  const [isSmartTakeoffModalOpen, setIsSmartTakeoffModalOpen] = useState(false);
  const [isSystemKitOpen, setIsSystemKitOpen] = useState(false);
  const [isComplianceAuditorOpen, setIsComplianceAuditorOpen] = useState(false);
  const [isAIPolisherOpen, setIsAIPolisherOpen] = useState(false);
  const [isApexStudioModalOpen, setIsApexStudioModalOpen] = useState(false);

  // Live real-time NZBC E2/AS1 Compliance Audit
  const liveAuditResult = useMemo(() => {
    return runCodeComplianceAudit(activeQuote);
  }, [activeQuote]);

  const showMatrixToast = (text: string, type: 'success' | 'info' | 'error' = 'success') => {
    setMatrixToast({ text, type });
    setTimeout(() => setMatrixToast(null), 4500);
  };

  const handleApplySmartScope = (newSections: SpreadsheetSection[], newRows: SpreadsheetRow[], summary: string) => {
    const newSubtotal = newRows.reduce((acc, r) => acc + (r.totalNZD || 0), 0);
    const newCost = newRows.reduce((acc, r) => acc + ((r.unitCostNZD || 0) * (r.quantity || 0) * (1 + (r.wastagePercent || 0) / 100)), 0);
    const newGst = calculateGST(newSubtotal).gst;
    const newTotal = newSubtotal + newGst;

    const updated: Quote = {
      ...activeQuote,
      spreadsheetSections: newSections,
      spreadsheetRows: newRows,
      quoteSections: newSections,
      quoteRows: newRows,
      subtotalNZD: newSubtotal,
      costTotalNZD: newCost,
      gstNZD: newGst,
      totalNZD: newTotal,
      notes: summary
    };
    persistQuoteUpdate(updated);
    showMatrixToast(`Applied Smart Scope (${newSections.length} packages, ${newRows.length} items, total ${formatNZD(newTotal)})!`, 'success');
  };

  const handleApplyFixPatch = (patch: Partial<Quote>, successMessage: string) => {
    const updated = { ...activeQuote, ...patch };
    persistQuoteUpdate(updated);
    showMatrixToast(successMessage, 'success');
  };

  const handleApplyAllFixes = () => {
    let patched = { ...activeQuote };
    liveAuditResult.issues.forEach((issue: ComplianceIssue) => {
      if (issue.appliedFixPatch) {
        patched = { ...patched, ...issue.appliedFixPatch };
      }
    });
    if (!patched.validUntil && !patched.expiresAt) {
      patched.validUntil = new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0];
    }
    persistQuoteUpdate(patched);
    showMatrixToast('Applied all automated architectural compliance fixes!', 'success');
  };

  const handleCreateNewVersion = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!versionReason.trim()) return;
    if (activeQuote.status === 'draft') {
      setIsNewVersionModalOpen(false);
      setVersionReason('');
      showMatrixToast('This quote is already a draft. Edit it, then send it when ready.', 'info');
      return;
    }
    if (activeQuote.status === 'accepted') {
      setIsNewVersionModalOpen(false);
      setVersionReason('');
      showMatrixToast('Accepted quotes are locked. Post-acceptance changes need a variation.', 'error');
      return;
    }
    if (!['sent', 'viewed', 'viewed_by_client', 'expired'].includes(activeQuote.status)) {
      setIsNewVersionModalOpen(false);
      setVersionReason('');
      showMatrixToast('Only a live sent, viewed or expired quote can be versioned.', 'error');
      return;
    }
    try {
      const newQuote = createDraftRevisionFromIssuedQuote(
        activeQuote,
        versionReason.trim(),
        'Marcus Kuhtze (Estimator)'
      );
      const savedNewQuote = await onAddQuote(newQuote);
      setSelectedQuoteId(savedNewQuote.id);
      setIsNewVersionModalOpen(false);
      setVersionReason('');
      showMatrixToast(
        `Created draft ${formatQuoteVersion(savedNewQuote.version)} (${savedNewQuote.quoteNumber}). ${formatQuoteVersion(activeQuote.version)} stays live until you send the draft.`,
        'success'
      );
    } catch (err: any) {
      showMatrixToast(err.message || 'Failed to create new version.', 'error');
    }
  };

  const handleRecalculateCurrentMatrix = async () => {
    if (!canApplyPriceMatrix(activeQuote)) {
      showMatrixToast('Price matrix updates can only be applied to open quotes (Sent/Viewed/Expired). Accepted quotes are legally locked.', 'error');
      return;
    }

    try {
      const { newQuote, updatedPreviousQuote } = recalculateQuoteWithMatrix(activeQuote, catalogue, 'Marcus Kuhtze (Estimator)');
      if (updatedPreviousQuote) {
        const publishable = ensureQuoteManageToken(newQuote);
        try {
          await publishClientQuote(
            publishable,
            projects.find((project) => project.id === publishable.projectId)
          );
        } catch (error) {
          showMatrixToast(
            `The new version was not issued: ${
              error instanceof Error ? error.message : 'server error'
            }`,
            'error'
          );
          return;
        }
        onUpdateQuote(updatedPreviousQuote);
        onAddQuote(publishable);
        setSelectedQuoteId(publishable.id);
        await refreshLinkStatuses([
          publishable.id,
          updatedPreviousQuote.id,
          publishable.supersedesId || ''
        ]);
        showMatrixToast(
          `Master price matrix refreshed (${catalogue.lastUpdatedDate}). Issued ${formatQuoteVersion(publishable.version)} (${publishable.quoteNumber}). The previous link was replaced.`,
          'success'
        );
      } else {
        onUpdateQuote(newQuote);
        showMatrixToast(`Draft quote unit rates updated against Master Price Matrix (${catalogue.lastUpdatedDate}).`, 'success');
      }
    } catch (err: any) {
      showMatrixToast(err.message || 'Failed to recalculate with matrix.', 'error');
    }
  };

  const handleExecuteSwitchProfileMaterial = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canApplyPriceMatrix(activeQuote)) {
      showMatrixToast('Price matrix updates can only be applied to open quotes. Accepted quotes are legally locked.', 'error');
      return;
    }
    try {
      const reason = versionReason.trim() || `Specification changed to ${switchProfile} (${switchPanSizeMm}mm pan) in ${switchMaterial}. Quantities preserved, rates dynamically updated from matrix.`;
      const { newQuote, updatedPreviousQuote } = regenerateQuoteVersionWithMatrix({
        previousQuote: activeQuote,
        targetProfile: switchProfile,
        targetMaterial: switchMaterial,
        targetPanSizeMm: switchPanSizeMm,
        reason,
        actor: 'Marcus Kuhtze (Estimator)'
      });
      const publishable = ensureQuoteManageToken(newQuote);
      try {
        await publishClientQuote(
          publishable,
          projects.find((project) => project.id === publishable.projectId)
        );
      } catch (error) {
        showMatrixToast(
          `The new version was not issued: ${
            error instanceof Error ? error.message : 'server error'
          }`,
          'error'
        );
        return;
      }
      onUpdateQuote(updatedPreviousQuote);
      onAddQuote(publishable);
      setSelectedQuoteId(publishable.id);
      setIsSwitchSpecModalOpen(false);
      setVersionReason('');
      await refreshLinkStatuses([
        publishable.id,
        updatedPreviousQuote.id,
        publishable.supersedesId || ''
      ]);
      showMatrixToast(`Switched specification to ${switchProfile} & ${switchMaterial} (${switchPanSizeMm}mm pan). Issued ${formatQuoteVersion(publishable.version)} (${publishable.quoteNumber}). The previous link was replaced.`, 'success');
    } catch (err: any) {
      showMatrixToast(err.message || 'Failed to switch profile/material.', 'error');
    }
  };

  const handleAddDynamicMatrixItem = () => {
    if (matrixItemCategory === 'tray') {
      const calc = resolveTrayUnitRate(dynTrayProfile, dynTrayMaterial, dynTrayPanSizeMm);
      const isM2 = dynTrayUnit === 'm2';
      const effectiveQty = isM2 ? Math.round(dynTrayQty * calc.linearFactor * 10) / 10 : dynTrayQty;
      const effectiveUnitRate = Math.round(calc.costNZD * (1 + dynTrayMarkup / 100) * 100) / 100;
      const total = Math.round(effectiveQty * effectiveUnitRate * 100) / 100;
      const targetSec = sections.find(s => s.id === 'sec-1') || sections[0];

      const newRow: SpreadsheetRow = {
        id: `dyn-tray-${Date.now()}`,
        sectionId: targetSec.id,
        itemCode: `TR-${dynTrayPanSizeMm}`,
        description: `${dynTrayProfile} (${dynTrayPanSizeMm}mm pan, ${dynTrayMaterial})`,
        category: 'Roofing Trays',
        quantity: effectiveQty,
        unit: 'lm',
        wastagePercent: 5,
        unitCostNZD: calc.costNZD,
        markupPercent: dynTrayMarkup,
        unitSellNZD: effectiveUnitRate,
        totalNZD: total,
        formula: `=${effectiveQty} * ${effectiveUnitRate}`,
        notes: `Dynamic Matrix item: Slit width ${calc.slitWidthMm}mm, linear factor ${calc.linearFactor} lm/m².`,
        supplier: 'The Roofing Store (Albany)'
      };

      syncQuoteSpreadsheet(sections, [...rows, newRow]);
      setIsDynamicMatrixItemModalOpen(false);
      showMatrixToast(`Added dynamic ${dynTrayProfile} (${dynTrayPanSizeMm}mm) to quote at $${effectiveUnitRate}/lm!`, 'success');
    } else {
      const calc = resolveFlashingUnitRate(dynFlashingType, dynFlashingMaterial, dynFlashingGirthTier);
      const effectiveUnitRate = Math.round(calc.costNZD * (1 + dynFlashingMarkup / 100) * 100) / 100;
      const total = Math.round(dynFlashingQty * effectiveUnitRate * 100) / 100;
      const targetSec = sections.find(s => s.id === 'sec-2') || sections[1] || sections[0];

      const newRow: SpreadsheetRow = {
        id: `dyn-flash-${Date.now()}`,
        sectionId: targetSec.id,
        itemCode: `FL-${dynFlashingGirthTier.split('-')[0]}`,
        description: `${dynFlashingType} (${dynFlashingGirthTier}, ${dynFlashingMaterial})`,
        category: 'Flashings',
        quantity: dynFlashingQty,
        unit: 'lm',
        wastagePercent: 5,
        unitCostNZD: calc.costNZD,
        markupPercent: dynFlashingMarkup,
        unitSellNZD: effectiveUnitRate,
        totalNZD: total,
        formula: `=${dynFlashingQty} * ${effectiveUnitRate}`,
        notes: `Dynamic Matrix item: Girth tier ${dynFlashingGirthTier}.`,
        supplier: 'Archtech Workshop'
      };

      syncQuoteSpreadsheet(sections, [...rows, newRow]);
      setIsDynamicMatrixItemModalOpen(false);
      showMatrixToast(`Added dynamic ${dynFlashingType} (${dynFlashingGirthTier}) to quote at $${effectiveUnitRate}/lm!`, 'success');
    }
  };

  // Dynamic Matrix Variable Change Handler
  // Profile + Material + Pan Size -> Recalculates Tray Price automatically!
  // Type + Material + Girth Band -> Recalculates Flashing Price automatically!
  // Rainwater Product + Material -> Recalculates Rainwater Price automatically!
  const handleMatrixVariableChange = (
    rowId: string, 
    field: 'profile' | 'material' | 'panSizeMm' | 'flashingType' | 'girthTier' | 'rainwaterProfile', 
    value: any
  ) => {
    const updatedRows = rows.map(r => {
      if (r.id !== rowId) return r;

      const updatedRow = { ...r, [field]: value, isMatrixItem: true };
      const isTray = updatedRow.matrixType === 'tray' || updatedRow.category === 'Roofing Trays' || updatedRow.category === 'Wall Cladding' || field === 'profile' || field === 'panSizeMm';
      const isFlashing = updatedRow.matrixType === 'flashing' || updatedRow.category === 'Flashings' || field === 'flashingType' || field === 'girthTier';
      const isRainwater = updatedRow.matrixType === 'rainwater' || updatedRow.category === 'Rainwater Goods' || field === 'rainwaterProfile';

      if (isTray) {
        const prof = (field === 'profile' ? value : (updatedRow.profile || activeQuote.profile || 'Archtech Super Seam 38mm')) as RoofingProfile;
        const mat = (field === 'material' ? value : (updatedRow.material || activeQuote.material || 'The Roofing Store MagnaFlow®')) as CoilMaterial;
        const pan = Number(field === 'panSizeMm' ? value : (updatedRow.panSizeMm || (activeQuote as any).panWidthMm || 450));
        
        const calc = resolveTrayUnitRate(prof, mat, pan);
        const markup = updatedRow.markupPercent || activeQuote.markupPercent || 25;
        const unitSell = Math.round(calc.costNZD * (1 + markup / 100) * 100) / 100;
        const qty = Number(updatedRow.quantity) || 0;
        const total = Math.round(qty * unitSell * 100) / 100;

        return {
          ...updatedRow,
          matrixType: 'tray' as const,
          profile: prof,
          material: mat,
          panSizeMm: pan,
          unitCostNZD: calc.costNZD,
          unitSellNZD: unitSell,
          totalNZD: total,
          formula: `=${qty} * ${unitSell}`,
          description: `${prof} (${pan}mm pan, ${mat})`
        };
      }

      if (isFlashing) {
        const fType = (field === 'flashingType' ? value : (updatedRow.flashingType || 'Ridge Cap Vent')) as FlashingType;
        const mat = (field === 'material' ? value : (updatedRow.material || activeQuote.material || 'The Roofing Store MagnaFlow®')) as CoilMaterial;
        const gTier = (field === 'girthTier' ? value : (updatedRow.girthTier || '301-450mm')) as FlashingGirthTier;

        const calc = resolveFlashingUnitRate(fType, mat, gTier, updatedRow.foldsCount || 3);
        const markup = updatedRow.markupPercent || activeQuote.markupPercent || 25;
        const unitSell = Math.round(calc.costNZD * (1 + markup / 100) * 100) / 100;
        const qty = Number(updatedRow.quantity) || 0;
        const total = Math.round(qty * unitSell * 100) / 100;

        return {
          ...updatedRow,
          matrixType: 'flashing' as const,
          flashingType: fType,
          material: mat,
          girthTier: gTier,
          unitCostNZD: calc.costNZD,
          unitSellNZD: unitSell,
          totalNZD: total,
          formula: `=${qty} * ${unitSell}`,
          description: `${fType} (${gTier}, ${mat})`
        };
      }

      if (isRainwater) {
        const prodName = field === 'rainwaterProfile' ? value : (updatedRow.rainwaterProfile || updatedRow.description);
        const mat = (field === 'material' ? value : (updatedRow.material || activeQuote.material || 'Kiwicolour® Vitor+ PVDF (The Roofing Store)')) as CoilMaterial;
        const calc = calculateDynamicRainwaterRate(prodName, mat);
        const markup = updatedRow.markupPercent || activeQuote.markupPercent || 25;
        const unitSell = Math.round(calc.ratePerUnit * (1 + markup / 100) * 100) / 100;
        const qty = Number(updatedRow.quantity) || 0;
        const total = Math.round(qty * unitSell * 100) / 100;

        return {
          ...updatedRow,
          matrixType: 'rainwater' as const,
          material: mat,
          rainwaterProfile: calc.product.name,
          itemCode: calc.product.code,
          unit: calc.product.unit,
          unitCostNZD: calc.ratePerUnit,
          unitSellNZD: unitSell,
          totalNZD: total,
          formula: `=${qty} * ${unitSell}`,
          description: `${calc.product.name} (${mat})`
        };
      }

      return updatedRow;
    });

    syncQuoteSpreadsheet(sections, updatedRows);
  };

  // Section-Level Universal Spec & Scope Area Handlers
  const handleSectionFieldChange = (sectionId: string, field: keyof SpreadsheetSection, value: any) => {
    const updatedSections = sections.map(sec => {
      if (sec.id !== sectionId) return sec;
      return { ...sec, [field]: value };
    });
    syncQuoteSpreadsheet(updatedSections, rows);
  };

  // Universal Section Material Cascade (populates all rows in section, while leaving manual override option)
  const handleSectionMaterialChange = (sectionId: string, newMaterial: CoilMaterial) => {
    const updatedSections = sections.map(sec => {
      if (sec.id !== sectionId) return sec;
      return { ...sec, defaultMaterial: newMaterial };
    });

    const updatedRows = rows.map(r => {
      if (r.sectionId !== sectionId) return r;

      if (r.matrixType === 'tray' || r.category === 'Roofing Trays' || r.category === 'Wall Cladding') {
        const prof = r.profile || 'Archtech Super Seam 38mm';
        const pan = r.panSizeMm || 450;
        const calc = resolveTrayUnitRate(prof, newMaterial, pan);
        const markup = r.markupPercent || activeQuote.markupPercent || 25;
        const unitSell = Math.round(calc.costNZD * (1 + markup / 100) * 100) / 100;
        const qty = Number(r.quantity) || 0;
        return {
          ...r,
          material: newMaterial,
          unitCostNZD: calc.costNZD,
          unitSellNZD: unitSell,
          totalNZD: Math.round(qty * unitSell * 100) / 100,
          formula: `=${qty} * ${unitSell}`,
          description: `${prof} (${pan}mm pan, ${newMaterial})`
        };
      }

      if (r.matrixType === 'flashing' || r.category === 'Flashings') {
        const fType = r.flashingType || 'Ridge Cap Vent';
        const gTier = r.girthTier || '301-450mm';
        const calc = resolveFlashingUnitRate(fType, newMaterial, gTier, r.foldsCount || 3);
        const markup = r.markupPercent || activeQuote.markupPercent || 25;
        const unitSell = Math.round(calc.costNZD * (1 + markup / 100) * 100) / 100;
        const qty = Number(r.quantity) || 0;
        return {
          ...r,
          material: newMaterial,
          unitCostNZD: calc.costNZD,
          unitSellNZD: unitSell,
          totalNZD: Math.round(qty * unitSell * 100) / 100,
          formula: `=${qty} * ${unitSell}`,
          description: `${fType} (${gTier}, ${newMaterial})`
        };
      }

      if (r.matrixType === 'rainwater' || r.category === 'Rainwater Goods') {
        const calc = calculateDynamicRainwaterRate(r.rainwaterProfile || r.itemCode || r.description, newMaterial);
        const markup = r.markupPercent || activeQuote.markupPercent || 25;
        const unitSell = Math.round(calc.ratePerUnit * (1 + markup / 100) * 100) / 100;
        const qty = Number(r.quantity) || 0;
        return {
          ...r,
          material: newMaterial,
          unitCostNZD: calc.ratePerUnit,
          unitSellNZD: unitSell,
          totalNZD: Math.round(qty * unitSell * 100) / 100,
          formula: `=${qty} * ${unitSell}`,
          description: `${calc.product.name} (${newMaterial})`
        };
      }

      return r;
    });

    syncQuoteSpreadsheet(updatedSections, updatedRows);
    showMatrixToast(`Universal section material set to ${newMaterial.replace(/\s*\(.*?\)/g, '')} — populated across section items!`, 'info');
  };

  // Universal Section Profile Cascade
  const handleSectionProfileChange = (sectionId: string, newProfile: RoofingProfile) => {
    const targetSec = sections.find(s => s.id === sectionId);
    const updatedSections = sections.map(sec => {
      if (sec.id !== sectionId) return sec;
      return { ...sec, defaultProfile: newProfile };
    });

    const curMat = targetSec?.defaultMaterial || activeQuote.material || 'The Roofing Store MagnaFlow®';
    const updatedRows = rows.map(r => {
      if (r.sectionId !== sectionId) return r;
      if (r.matrixType === 'tray' || r.category === 'Roofing Trays' || r.category === 'Wall Cladding') {
        const pan = r.panSizeMm || targetSec?.defaultPanSizeMm || 450;
        const mat = r.material || curMat;
        const calc = resolveTrayUnitRate(newProfile, mat, pan);
        const markup = r.markupPercent || activeQuote.markupPercent || 25;
        const unitSell = Math.round(calc.costNZD * (1 + markup / 100) * 100) / 100;
        const qty = Number(r.quantity) || 0;
        return {
          ...r,
          profile: newProfile,
          unitCostNZD: calc.costNZD,
          unitSellNZD: unitSell,
          totalNZD: Math.round(qty * unitSell * 100) / 100,
          formula: `=${qty} * ${unitSell}`,
          description: `${newProfile} (${pan}mm pan, ${mat})`
        };
      }
      return r;
    });

    syncQuoteSpreadsheet(updatedSections, updatedRows);
    showMatrixToast(`Section profile set to ${newProfile}!`, 'info');
  };

  // Universal Section Pan Size Cascade
  const handleSectionPanSizeChange = (sectionId: string, newPanSizeMm: number) => {
    const targetSec = sections.find(s => s.id === sectionId);
    const updatedSections = sections.map(sec => {
      if (sec.id !== sectionId) return sec;
      return { ...sec, defaultPanSizeMm: newPanSizeMm };
    });

    const curMat = targetSec?.defaultMaterial || activeQuote.material || 'The Roofing Store MagnaFlow®';
    const updatedRows = rows.map(r => {
      if (r.sectionId !== sectionId) return r;
      if (r.matrixType === 'tray' || r.category === 'Roofing Trays' || r.category === 'Wall Cladding') {
        const prof = r.profile || targetSec?.defaultProfile || 'Archtech Super Seam 38mm';
        const mat = r.material || curMat;
        const calc = resolveTrayUnitRate(prof, mat, newPanSizeMm);
        const markup = r.markupPercent || activeQuote.markupPercent || 25;
        const unitSell = Math.round(calc.costNZD * (1 + markup / 100) * 100) / 100;
        const qty = Number(r.quantity) || 0;
        return {
          ...r,
          panSizeMm: newPanSizeMm,
          unitCostNZD: calc.costNZD,
          unitSellNZD: unitSell,
          totalNZD: Math.round(qty * unitSell * 100) / 100,
          formula: `=${qty} * ${unitSell}`,
          description: `${prof} (${newPanSizeMm}mm pan, ${mat})`
        };
      }
      return r;
    });

    syncQuoteSpreadsheet(updatedSections, updatedRows);
    showMatrixToast(`Section pan width set to ${newPanSizeMm}mm!`, 'info');
  };

  // Auto-calculate required tray lineal metres from Section Total m²
  const handleCalculateTrayLmFromM2 = (sectionId: string) => {
    const section = sections.find(s => s.id === sectionId);
    if (!section || !section.totalM2 || section.totalM2 <= 0) {
      showMatrixToast('Please enter a Scope Area (m²) for this section first.', 'error');
      return;
    }

    const m2 = section.totalM2;
    const panMm = section.defaultPanSizeMm || 450;
    const wastePct = getTakeoffWastePercent(companySettings);
    const calculatedLm = Math.round((m2 * (1000 / panMm) * (1 + wastePct / 100)) * 10) / 10;

    const existingTrayIndex = rows.findIndex(r => r.sectionId === sectionId && (r.matrixType === 'tray' || r.category === 'Roofing Trays' || r.category === 'Wall Cladding'));
    if (existingTrayIndex >= 0) {
      const existing = rows[existingTrayIndex];
      const unitSell = existing.unitSellNZD || 34.50;
      const updatedRows = [...rows];
      updatedRows[existingTrayIndex] = {
        ...existing,
        quantity: calculatedLm,
        wastagePercent: wastePct,
        totalNZD: Math.round(calculatedLm * unitSell * 100) / 100,
        formula: `=${calculatedLm} * ${unitSell}`,
        notes: `Calculated from ${m2} m² scope area (${panMm}mm pan width + ${wastePct}% cutting waste).`
      };
      syncQuoteSpreadsheet(sections, updatedRows);
      showMatrixToast(`Updated tray quantity to ${calculatedLm} lm (derived from ${m2} m²)!`, 'success');
    } else {
      handleAddTrayLine(sectionId, calculatedLm);
    }
  };

  // Deliberate Add Line Item Methods (Scoped to specific sections)
  const handleAddTrayLine = (sectionId: string, customQty?: number) => {
    const targetSec = sections.find(s => s.id === sectionId) || sections[0];
    const prof = targetSec.defaultProfile || activeQuote.profile || 'Archtech Super Seam 38mm';
    const mat = targetSec.defaultMaterial || activeQuote.material || 'The Roofing Store MagnaFlow®';
    const pan = targetSec.defaultPanSizeMm || 450;
    const calc = resolveTrayUnitRate(prof, mat, pan);
    const markup = activeQuote.markupPercent || 25;
    const unitSell = Math.round(calc.costNZD * (1 + markup / 100) * 100) / 100;
    const qty = customQty !== undefined ? customQty : (targetSec.totalM2 ? Math.round(targetSec.totalM2 * (1000 / pan) * 1.05 * 10) / 10 : 100);
    const total = Math.round(qty * unitSell * 100) / 100;

    const newRow: SpreadsheetRow = {
      id: `tray-${Date.now()}`,
      sectionId: targetSec.id,
      itemCode: `TR-${pan}`,
      description: `${prof} (${pan}mm pan, ${mat})`,
      category: targetSec.sectionType === 'wall_cladding' ? 'Wall Cladding' : 'Roofing Trays',
      quantity: qty,
      unit: 'lm',
      wastagePercent: 5,
      unitCostNZD: calc.costNZD,
      markupPercent: markup,
      unitSellNZD: unitSell,
      totalNZD: total,
      formula: `=${qty} * ${unitSell}`,
      notes: `Roll-formed ${prof} in ${mat}. Factor ${calc.linearFactor} lm/m².`,
      supplier: 'The Roofing Store Ltd',
      isMatrixItem: true,
      matrixType: 'tray',
      profile: prof,
      material: mat,
      panSizeMm: pan
    };

    syncQuoteSpreadsheet(sections, [...rows, newRow]);
    showMatrixToast(`Added ${prof} line (${qty} lm) to ${targetSec.title}!`);
  };

  const handleAddFlashingLine = (sectionId: string) => {
    const targetSec = sections.find(s => s.id === sectionId) || sections[1] || sections[0];
    const fType: FlashingType = targetSec.sectionType === 'wall_cladding' ? 'Window Head / Jamb Flashing' : 'Ridge Cap Vent';
    const mat = targetSec.defaultMaterial || activeQuote.material || 'The Roofing Store MagnaFlow®';
    const gTier: FlashingGirthTier = '301-450mm';
    const calc = resolveFlashingUnitRate(fType, mat, gTier, 4);
    const markup = activeQuote.markupPercent || 25;
    const unitSell = Math.round(calc.costNZD * (1 + markup / 100) * 100) / 100;
    const qty = 24;
    const total = Math.round(qty * unitSell * 100) / 100;

    const newRow: SpreadsheetRow = {
      id: `flash-${Date.now()}`,
      sectionId: targetSec.id,
      itemCode: `FL-301`,
      description: `${fType} (${gTier}, ${mat})`,
      category: 'Flashings',
      quantity: qty,
      unit: 'lm',
      wastagePercent: 5,
      unitCostNZD: calc.costNZD,
      markupPercent: markup,
      unitSellNZD: unitSell,
      totalNZD: total,
      formula: `=${qty} * ${unitSell}`,
      notes: `Custom folded flashing in ${mat}. Girth tier ${gTier}.`,
      supplier: 'Archtech Workshop',
      isMatrixItem: true,
      matrixType: 'flashing',
      flashingType: fType,
      material: mat,
      girthTier: gTier,
      foldsCount: 4
    };

    syncQuoteSpreadsheet(sections, [...rows, newRow]);
    showMatrixToast(`Added ${fType} line to ${targetSec.title}!`);
  };

  const handleAddRainwaterLine = (sectionId: string, defaultCode: string = 'RW-SP-150HR') => {
    const targetSec = sections.find(s => s.id === sectionId) || sections[0];
    const mat = targetSec.defaultMaterial || activeQuote.material || 'Kiwicolour® Vitor+ PVDF (The Roofing Store)';
    const rwItem = MODULAR_RAINWATER_PRODUCTS.find(p => p.code === defaultCode) || MODULAR_RAINWATER_PRODUCTS[0];
    const calc = calculateDynamicRainwaterRate(rwItem.code, mat);
    const markup = activeQuote.markupPercent || 25;
    const unitSell = Math.round(calc.ratePerUnit * (1 + markup / 100) * 100) / 100;
    const qty = rwItem.unit === 'ea' ? 2 : 24;
    const total = Math.round(qty * unitSell * 100) / 100;

    const newRow: SpreadsheetRow = {
      id: `rw-${Date.now()}`,
      sectionId: targetSec.id,
      itemCode: rwItem.code,
      description: `${rwItem.name} (${mat})`,
      category: 'Rainwater Goods',
      quantity: qty,
      unit: rwItem.unit,
      wastagePercent: rwItem.unit === 'lm' ? 5 : 0,
      unitCostNZD: calc.ratePerUnit,
      markupPercent: markup,
      unitSellNZD: unitSell,
      totalNZD: total,
      formula: `=${qty} * ${unitSell}`,
      notes: rwItem.description,
      supplier: 'The Roofing Store Ltd',
      isMatrixItem: true,
      matrixType: 'rainwater',
      material: mat,
      rainwaterType: rwItem.category,
      rainwaterProfile: rwItem.name
    };

    syncQuoteSpreadsheet(sections, [...rows, newRow]);
    showMatrixToast(`Added ${rwItem.name} to Rainwater Package!`);
  };

  const handleAddAccessoryLine = (sectionId: string) => {
    const targetSec = sections.find(s => s.id === sectionId) || sections[0];
    const newRow: SpreadsheetRow = {
      id: `acc-${Date.now()}`,
      sectionId: targetSec.id,
      itemCode: 'TRS-CLIP-316S',
      description: 'Continuous 316 Stainless Steel Sliding Clips (The Roofing Store)',
      category: 'Clips & Fixings',
      quantity: 500,
      unit: 'ea',
      wastagePercent: 0,
      unitCostNZD: 0.85,
      markupPercent: 35.3,
      unitSellNZD: 1.15,
      totalNZD: 575.00,
      formula: '=500 * 1.15',
      notes: 'Marine grade 316 stainless sliding expansion clips for thermal movement.',
      supplier: 'The Roofing Store Ltd',
      isMatrixItem: false,
      matrixType: 'fixed'
    };

    syncQuoteSpreadsheet(sections, [...rows, newRow]);
    showMatrixToast(`Added fixing hardware item to ${targetSec.title}!`);
  };

  // Quoting Suite Workflow Actions
  const handleSaveDraft = async () => {
    const saved = await persistQuoteUpdate(activeQuote);
    if (!saved) return;
    showMatrixToast(`Quote saved successfully (${saved.quoteNumber}).`);
  };

  const handleIssueAndSend = async () => {
    if (activeQuote.status !== 'draft') {
      if (activeQuote.clientToken) {
        const url = `${window.location.origin}${window.location.pathname}?quoteId=${activeQuote.id}&token=${activeQuote.clientToken}`;
        navigator.clipboard?.writeText(url);
        showMatrixToast(
          `${formatQuoteVersion(activeQuote.version)} is already issued and fixed. Link copied. Create a new version to change it.`,
          'info'
        );
      }
      return;
    }
    const sendGate = checkQuotePriceBook(activeQuote, catalogue);
    if (!sendGate.ok) {
      showMatrixToast(priceBookBlockedMessage(sendGate), 'error');
      return;
    }
    // A new quote gets its server number when it is first saved. If the send
    // fails, the saved draft keeps that number and can be sent again.
    let baseQuote = activeQuote;
    if (!quotes.some((quote) => quote.id === activeQuote.id)) {
      const savedDraft = await persistQuoteUpdate({ ...activeQuote, status: 'draft' });
      if (!savedDraft) return;
      baseQuote = savedDraft;
    }
    const today = new Date().toISOString().split('T')[0];
    const expiryDate = calculateValidityDate(today);
    const token =
      baseQuote.clientToken ||
      generateClientQuoteToken(baseQuote.id, baseQuote.version || 1);
    const manageToken =
      baseQuote.clientManageToken ||
      generateQuoteManageToken(baseQuote.id, baseQuote.version || 1);
    const url = `${window.location.origin}${window.location.pathname}?quoteId=${baseQuote.id}&token=${token}`;

    const followUpDays = normalizeFollowUpDays(
      baseQuote.followUpDays,
      getCrmFollowUpDays(companySettings)
    );
    const updated: Quote = {
      ...baseQuote,
      status: 'sent',
      issueDate: today,
      validUntil: expiryDate,
      expiresAt: expiryDate,
      sentAt: new Date().toISOString(),
      followUpDays,
      followUpDueDate: addCalendarDaysIso(today, followUpDays),
      followUpOwner: baseQuote.followUpOwner || 'Archtech team',
      nextAction: baseQuote.nextAction || 'Gentle reminder',
      clientToken: token,
      clientManageToken: manageToken,
      priceBookRevision: getPriceBookRevision(catalogue)
    };

    // The server must accept the version and retire the old link first. Local
    // state changes only after that succeeds.
    try {
      await publishClientQuote(
        updated,
        projects.find((project) => project.id === updated.projectId)
      );
    } catch (err) {
      showMatrixToast(
        `The quote was not sent: ${
          err instanceof Error ? err.message : 'server error'
        }`,
        'error'
      );
      return;
    }

    const previousId = updated.supersedesId;
    const previousLocal = previousId
      ? quotes.find((quote) => quote.id === previousId)
      : undefined;
    if (previousLocal) {
      onUpdateQuote({
        ...previousLocal,
        status: 'superseded',
        isLocked: true,
        supersededById: updated.id,
        supersededAt: new Date().toISOString()
      });
    }
    await persistQuoteUpdate(updated);
    await refreshLinkStatuses([updated.id, previousId || '']);

    navigator.clipboard?.writeText(url);
    showMatrixToast(
      `${updated.quoteNumber} (${formatQuoteVersion(updated.version)}) is sent and one link is live. Secure client link copied to clipboard.`,
      'success'
    );
  };

  const handleMarkAccepted = (signerName: string): boolean => {
    const project = projects.find((entry) => entry.id === activeQuote.projectId);
    try {
      const { updatedQuote, updatedProject } = acceptQuoteByClient(
        activeQuote,
        signerName,
        activeQuote.clientEmail || '',
        'Accepted in staff session',
        project
      );
      persistQuoteUpdate(updatedQuote);
      if (updatedQuote.clientToken) {
        const publishable = ensureQuoteManageToken(updatedQuote);
        if (publishable !== updatedQuote) onUpdateQuote(publishable);
        void publishClientQuote(publishable, project)
          .then(() => refreshLinkStatuses([publishable.id]))
          .catch((err) => {
            showMatrixToast(
              `Quote locked on this device, but the server did not save the acceptance: ${
                err instanceof Error ? err.message : 'server error'
              }`,
              'error'
            );
          });
      }
      if (onUpdateProject) {
        onUpdateProject(updatedProject);
      }
      setIsAcceptModalOpen(false);
      showMatrixToast(`Quote ${activeQuote.quoteNumber} formally accepted & locked! Total: ${formatNZD(activeQuote.totalNZD)}.`, 'success');
      if (updatedProject.id) {
        onOpenLiveJobCard?.(updatedProject.id);
      }
      return true;
    } catch (err) {
      showMatrixToast(
        err instanceof Error ? err.message : 'The quote could not be accepted.',
        'error'
      );
      return false;
    }
  };

  const handleMarkDeclined = (reason: string) => {
    const updated: Quote = {
      ...activeQuote,
      status: 'declined',
      declinedReason: reason
    };
    persistQuoteUpdate(updated);
    if (updated.clientToken) {
      const publishable = ensureQuoteManageToken(updated);
      if (publishable !== updated) onUpdateQuote(publishable);
      const project = projects.find((entry) => entry.id === publishable.projectId);
      void publishClientQuote(publishable, project)
        .then(() => refreshLinkStatuses([publishable.id]))
        .catch((err) => {
          showMatrixToast(
            `Declined on this device, but the client link did not update: ${
              err instanceof Error ? err.message : 'server error'
            }`,
            'error'
          );
        });
    }
    setIsDeclineModalOpen(false);
    showMatrixToast(`Quote ${activeQuote.quoteNumber} marked as declined.`);
  };

  const handleCopyClientLink = async () => {
    if (activeQuote.status === 'draft') {
      showMatrixToast('Send the quote first to issue a client link.', 'error');
      return;
    }
    if (activeQuote.status === 'superseded') {
      showMatrixToast('This version was replaced. Open the latest version for its link.', 'error');
      return;
    }
    let linkedQuote = activeQuote;
    if (!linkedQuote.clientToken) {
      linkedQuote = {
        ...linkedQuote,
        clientToken: generateClientQuoteToken(linkedQuote.id, linkedQuote.version || 1)
      };
    }
    if (!linkedQuote.clientManageToken) {
      linkedQuote = ensureQuoteManageToken(linkedQuote);
    }

    try {
      await publishClientQuote(
        linkedQuote,
        projects.find((project) => project.id === linkedQuote.projectId)
      );
    } catch (err) {
      showMatrixToast(
        `The client link could not be saved: ${
          err instanceof Error ? err.message : 'server error'
        }`,
        'error'
      );
      return;
    }
    if (linkedQuote !== activeQuote) {
      // Link tokens and staff keys are not quote content, so this is a link
      // update only and never changes the issued version.
      onUpdateQuote(linkedQuote);
    }

    const origin = window.location.origin;
    const path = window.location.pathname;
    const url = `${origin}${path}?quoteId=${linkedQuote.id}&token=${linkedQuote.clientToken}`;
    navigator.clipboard?.writeText(url);
    showMatrixToast(`Copied secure client portal link (${linkedQuote.quoteNumber}, ${formatQuoteVersion(linkedQuote.version)}) to clipboard!`, 'info');
  };

  // Matching Project & Takeoff Import Modal State (Scoped hard to initialProjectId when present)
  const matchingProject =
    scopedProject ||
    projects.find(
      (p) =>
        (activeQuote.projectId && p.id === activeQuote.projectId) ||
        (p.clientName &&
          activeQuote.clientName &&
          p.clientName.toLowerCase() === activeQuote.clientName.toLowerCase()) ||
        (p.siteAddress &&
          activeQuote.siteAddress &&
          (p.siteAddress.toLowerCase().includes(activeQuote.siteAddress.toLowerCase()) ||
            activeQuote.siteAddress.toLowerCase().includes(p.siteAddress.toLowerCase())))
    );

  const handleReissueClientLink = async () => {
    if (activeQuote.status === 'draft') {
      showMatrixToast('Send the quote first to issue a client link.', 'error');
      return;
    }
    if (activeQuote.status === 'accepted') {
      showMatrixToast('An accepted quote cannot get a new link.', 'error');
      return;
    }
    if (activeQuote.status === 'superseded') {
      showMatrixToast('This version was replaced. Open the latest version for its link.', 'error');
      return;
    }
    const manageToken =
      activeQuote.clientManageToken ||
      generateQuoteManageToken(activeQuote.id, activeQuote.version || 1);
    const nextToken = generateClientQuoteToken(activeQuote.id, activeQuote.version || 1);
    const updated: Quote = {
      ...activeQuote,
      clientToken: nextToken,
      clientManageToken: manageToken
    };
    try {
      await publishClientQuote(updated, matchingProject);
    } catch (error) {
      showMatrixToast(
        error instanceof Error ? error.message : 'The new link could not be saved.',
        'error'
      );
      return;
    }
    onUpdateQuote(updated);
    await refreshLinkStatuses([activeQuote.id]);
    const url = `${window.location.origin}${window.location.pathname}?quoteId=${updated.id}&token=${nextToken}`;
    navigator.clipboard?.writeText(url);
    showMatrixToast(`New client link copied for ${formatQuoteVersion(updated.version)}. The old link no longer works.`, 'success');
  };

  const handleRevokeClientLink = async () => {
    if (!activeQuote.clientManageToken) {
      showMatrixToast('This quote has no staff key. Reissue the link first.', 'error');
      return;
    }
    try {
      await revokeClientQuote(activeQuote.id, activeQuote.clientManageToken);
      showMatrixToast('Client link revoked. The old link no longer works.', 'success');
    } catch (error) {
      showMatrixToast(
        error instanceof Error ? error.message : 'The link could not be revoked.',
        'error'
      );
    }
  };

  const [selectedTakeoffProjectId, setSelectedTakeoffProjectId] = useState<string>(matchingProject?.id || '');
  const [isTakeoffModalOpen, setIsTakeoffModalOpen] = useState(false);
  const [takeoffToast, setTakeoffToast] = useState<string | null>(null);

  useEffect(() => {
    if (matchingProject?.id) {
      setSelectedTakeoffProjectId(matchingProject.id);
    }
  }, [matchingProject?.id]);

  const activeTakeoffProject =
    scopedProject || projects.find((p) => p.id === selectedTakeoffProjectId) || matchingProject;

  const handlePushBomFromApex = async (opts: {
    targetQuoteId: string | 'new';
    profile: RoofingProfile;
    material: CoilMaterial;
    colorName: string;
    markupPercent: number;
    includeHardware: boolean;
    includeUnderlay: boolean;
    includeLabourEstimate: boolean;
    replaceExistingSections: boolean;
    revisionKind: EnvelopeRevisionKind;
    envelope: EnvelopeSnapshot;
    bom: RoofBomSummary;
    snapshot: ExactRoofModelSnapshot;
    project?: Project;
    stillCaptureFailed?: boolean;
  }) => {
    if (!opts.envelope || !opts.envelope.areaSanityOk || opts.envelope.bom?.areaSanityWarning) {
      showMatrixToast(
        opts.envelope?.bom?.areaSanityWarning || 'Quote push refused: roof area sanity or completeness failed.',
        'error'
      );
      return;
    }
    const targetProject = scopedProject || opts.project || activeTakeoffProject || matchingProject;
    const replaceSections = opts.replaceExistingSections ?? true;
    if (opts.targetQuoteId === 'new') {
      const baseNewQuote: Quote = targetProject
        ? buildBlankDraftQuoteForProject(targetProject, {
            id: `q-${Date.now()}`,
            quoteNumber: `QT-${Math.floor(1000 + Math.random() * 9000)}`,
            profile: opts.profile,
            material: opts.material,
            colorName: opts.colorName,
            markupPercent: opts.markupPercent
          })
        : {
            ...activeQuote,
            id: `q-${Date.now()}`,
            quoteNumber: `QT-${Math.floor(1000 + Math.random() * 9000)}`,
            projectId: activeQuote.projectId,
            profile: opts.profile,
            material: opts.material,
            colorName: opts.colorName,
            markupPercent: opts.markupPercent,
            status: 'draft',
            version: 1,
            createdAt: new Date().toISOString().split('T')[0],
            validUntil: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
            spreadsheetSections: [],
            spreadsheetRows: [],
            quoteSections: [],
            quoteRows: []
          };
      const populated = applyBomToQuoteObject({
        quote: baseNewQuote,
        envelope: opts.envelope,
        bom: opts.bom,
        snapshot: opts.snapshot,
        includeHardware: opts.includeHardware,
        includeUnderlay: opts.includeUnderlay,
        includeLabourEstimate: opts.includeLabourEstimate,
        replaceExistingSections: true
      });
      const savedPopulated = await onAddQuote(populated);
      setSelectedQuoteId(savedPopulated.id);
      if (targetProject && onUpdateProject) {
        onUpdateProject({
          ...targetProject,
          roofPlanModel: opts.snapshot as any,
          roofAreaM2: opts.envelope.areaM2 || opts.bom.totalRoofAreaM2 || targetProject.roofAreaM2
        });
      }
      setIsApexStudioModalOpen(false);
      showMatrixToast(
        `Created quote ${savedPopulated.quoteNumber} from ${opts.revisionKind} envelope rev ${opts.envelope.revision} (${formatNZD(savedPopulated.totalNZD || 0)} incl. GST).`,
        'success'
      );
    } else {
      const target =
        projectQuotes.find((q) => q.id === opts.targetQuoteId) || activeQuote;
      const updated = applyBomToQuoteObject({
        quote: {
          ...target,
          projectId: target.projectId || targetProject?.id,
          profile: opts.profile,
          material: opts.material,
          colorName: opts.colorName,
          markupPercent: opts.markupPercent
        },
        envelope: opts.envelope,
        bom: opts.bom,
        snapshot: opts.snapshot,
        includeHardware: opts.includeHardware,
        includeUnderlay: opts.includeUnderlay,
        includeLabourEstimate: opts.includeLabourEstimate,
        replaceExistingSections: replaceSections
      });
      persistQuoteUpdate(updated);
      setSelectedQuoteId(updated.id);
      if (targetProject && onUpdateProject) {
        onUpdateProject({
          ...targetProject,
          roofPlanModel: opts.snapshot as any,
          roofAreaM2: opts.envelope.areaM2 || opts.bom.totalRoofAreaM2 || targetProject.roofAreaM2
        });
      }
      setIsApexStudioModalOpen(false);
      showMatrixToast(
        `Updated ${updated.quoteNumber} from ${opts.revisionKind} envelope rev ${opts.envelope.revision} (${formatNZD(updated.totalNZD || 0)} incl. GST).`,
        'success'
      );
    }
  };

  const handleImportSavedRoofBom = () => {
    const savedModel = activeTakeoffProject?.roofPlanModel as ExactRoofModelSnapshot | undefined;
    if (!savedModel) return;
    try {
      let envelope = savedModel.envelopeSnapshot || null;
      if (!envelope) {
        const levels = savedModel.levels && savedModel.levels.length > 0
          ? savedModel.levels
          : [{
              id: 'level-1',
              code: 'L1',
              name: 'Main Roof',
              eaveHeightM: savedModel.outline?.edges?.[0]?.eaveHeightM ?? 2.7,
              outline: savedModel.outline,
              skeleton: savedModel.skeleton || []
            }];
        const planes = savedModel.planes || [];
        const sanity = checkRoofAreaSanity(levels, planes);
        const assignableLines = getAssignableRoofLinesMultiLevel(
          levels,
          planes,
          savedModel.assets || [],
          savedModel.pitchBreaks || []
        );
        const assignments = savedModel.flashingAssignments || [];
        const completeness = evaluateTakeoffCompleteness({
          levels,
          planes,
          assignableLines,
          flashingAssignments: assignments,
          wallPlan: savedModel.wallPlan || null,
          assets: savedModel.assets || [],
          areaSanity: sanity,
          outOfScopeLineIds: savedModel.outOfScopeLineIds || [],
          outOfScopeKinds: savedModel.outOfScopeKinds || []
        });
        const pipeBom = savedModel.bom
          ? { bom: savedModel.bom }
          : ensureBom(
              createRoofPipelineState({
                levels,
                planes,
                layout: savedModel.layout || null,
                dirty: { faces: false, layout: !savedModel.layout && planes.length > 0, bom: true }
              }),
              {
                sheetSpec: DEFAULT_ROOF_SHEET_SPEC,
                sheetOrderMode: savedModel.sheetOrderMode || 'practical',
                assignments,
                assignableLines
              }
            );
        const libraryProfiles = getMergedFlashingLibrary(activeTakeoffProject);
        const orderPack = savedModel.orderPack || buildOrderPackViaPipeline({
          project: activeTakeoffProject,
          planes,
          levels,
          layout: savedModel.layout || null,
          bom: pipeBom.bom,
          assignableLines,
          assignments,
          libraryProfiles,
          assets: savedModel.assets || [],
          wallPlan: savedModel.wallPlan || null,
          completenessReport: completeness,
          locked: Boolean(savedModel.measureLocked),
          sheetOrderMode: savedModel.sheetOrderMode || 'practical'
        });
        envelope = buildEnvelopeSnapshot({
          revision: 1,
          kind: savedModel.measureLocked ? 'measured' : 'estimated',
          model: savedModel,
          bom: pipeBom.bom,
          orderPack,
          areaSanity: sanity,
          completenessReport: completeness,
          stillDataUrl: null
        });
      }
      const populated = applyBomToQuoteObject({
        quote: activeQuote,
        envelope,
        snapshot: savedModel,
        includeHardware: true,
        includeUnderlay: true,
        includeLabourEstimate: true,
        replaceExistingSections: true
      });
      persistQuoteUpdate(populated);
      setIsTakeoffModalOpen(false);
      showMatrixToast(
        `Imported ApexMap envelope rev ${envelope.revision} (${envelope.areaM2} m², ${envelope.totalSheets} sheets) into ${activeQuote.quoteNumber}.`,
        'success'
      );
    } catch (err) {
      showMatrixToast(
        err instanceof Error ? err.message : 'Unable to import BOM: fix roof blockers first.',
        'error'
      );
    }
  };

  // Helper to extract clean, professional titles and holistic architectural metadata
  const getHolisticSectionPresentation = (section: SpreadsheetSection, sectionRows: SpreadsheetRow[]) => {
    // Strips robotic numbering like "1. ", "Section 2 - ", "#1 ", etc.
    const cleanTitle = section.title.replace(/^(\d+[\.\-\)]\s*|Section\s*\d+\s*[\:\-]\s*)/i, '').trim();

    let systemCategory = 'Architectural Scope Package';
    let systemKicker = 'Engineered Specification';
    let systemIcon = 'roof';
    let systemSummary = '';

    const lowerTitle = cleanTitle.toLowerCase();
    if (section.sectionType === 'roof' || lowerTitle.includes('roof')) {
      systemCategory = 'Roof Envelope System';
      systemKicker = 'Standing Seam Tray Fabrication & Weatherproofing';
      systemIcon = 'roof';
      systemSummary = `Supply and precision roll-forming of continuous standing seam trays to site-verified measures, installed over structural CD plywood with 316 stainless thermal sliding clips and full weathertightness laps.`;
    } else if (section.sectionType === 'wall_cladding' || lowerTitle.includes('wall') || lowerTitle.includes('cladding')) {
      systemCategory = 'Vertical Facade System';
      systemKicker = 'Interlocking Architectural Panels & Cavity Integration';
      systemIcon = 'cladding';
      systemSummary = `Architectural interlocking cassette panels fabricated with concealed fastener return hems, integrated into drained and vented timber batten cavities with matching head/jamb joinery flashings.`;
    } else if (section.sectionType === 'rainwater' || lowerTitle.includes('rainwater') || lowerTitle.includes('spouting') || lowerTitle.includes('downpipe')) {
      systemCategory = 'Rainwater & Drainage System';
      systemKicker = 'Continuous Spouting, Downpipes & Custom Rainheads';
      systemIcon = 'rainwater';
      systemSummary = `Seamless continuous high-capacity rainwater management engineered to prevent overflow into exterior wall cavities, fabricated from color-matched coil stock with heavy-duty structural brackets.`;
    } else if (section.sectionType === 'flashings' || lowerTitle.includes('flashing')) {
      systemCategory = 'Junction & Penetration Weatherproofing';
      systemKicker = 'Custom Workshop-Folded Perimeter Flashings';
      systemIcon = 'flashings';
      systemSummary = `All perimeter, ridge vent, barge roll, apron, abutment, and penetration flashings folded to custom site girths and angles in our workshop in strict accordance with NZBC E2/AS1 details.`;
    } else if (section.sectionType === 'underlay' || lowerTitle.includes('underlay')) {
      systemCategory = 'Vapour Barrier & Condensation Control';
      systemKicker = 'High-Performance Synthetic Breather Membrane';
      systemIcon = 'underlay';
      systemSummary = `Heavy-duty micro-porous synthetic roof underlay installed taut across substrate with 150mm taped laps, providing critical secondary weathertightness and condensation management.`;
    } else if (section.sectionType === 'hardware' || lowerTitle.includes('hardware') || lowerTitle.includes('clip')) {
      systemCategory = 'Concealed Fastening & Thermal Expansion';
      systemKicker = 'Marine Grade 316 Stainless Sliding Clips';
      systemIcon = 'hardware';
      systemSummary = `Concealed two-piece sliding cleat fixings engineered to allow unrestricted thermal expansion and contraction across tray lengths, preventing oil-canning and distortion.`;
    } else if (section.sectionType === 'labour' || lowerTitle.includes('labour') || lowerTitle.includes('seaming')) {
      systemCategory = 'Trade Craftsmanship & Quality Assurance';
      systemKicker = 'Specialist Seaming & LBP Site Supervision';
      systemIcon = 'labour';
      systemSummary = `Experienced trade installation by certified sheet metal craftsmen, including precision tray alignment, double-lock mechanical seaming, and formal Licensed Building Practitioner oversight.`;
    } else {
      systemCategory = 'Project Execution & Compliance';
      systemKicker = 'Site Logistics, Scaffolding & PS3 Sign-off';
      systemIcon = 'logistics';
      systemSummary = `Comprehensive site safety, delivery logistics, certified edge protection, and council Producer Statement PS3 documentation required for the final Code Compliance Certificate (CCC).`;
    }

    return { cleanTitle, systemCategory, systemKicker, systemIcon, systemSummary };
  };

  // Quote Presentation Controls & Proposal Customizer State
  const [proposalTemplate, setProposalTemplate] = useState<'architectural' | 'residential_reroof' | 'modern_minimal' | 'commercial_tender'>(
    (activeQuote.proposalTemplate as any) || 
    (activeQuote.category === 'Residential Re-Roof' || activeQuote.profile?.includes('Corrugate') ? 'residential_reroof' : 'architectural')
  );
  const [detailLevel, setDetailLevel] = useState<'holistic' | 'itemized_rates' | 'itemized_no_rates' | 'section_summary'>('holistic');
  const [hiddenSectionIds, setHiddenSectionIds] = useState<string[]>([]);
  const [showCoverLetter, setShowCoverLetter] = useState(true);
  const [isEditingCoverLetter, setIsEditingCoverLetter] = useState(false);
  const [coverLetterText, setCoverLetterText] = useState(() =>
    buildDefaultProposalCoverLetter(activeQuote, companySettings.companyProfile)
  );
  const [showWarrantyBlock, setShowWarrantyBlock] = useState(true);
  const [showPaymentMilestones, setShowPaymentMilestones] = useState(true);
  const [showTechnicalSpecs, setShowTechnicalSpecs] = useState(true);
  const [showDiagram, setShowDiagram] = useState(true);
  const [showMetricsBanner, setShowMetricsBanner] = useState(true);
  const [showInclusionsExclusions, setShowInclusionsExclusions] = useState(true);
  const [showPresentationControls, setShowPresentationControls] = useState(false);
  const [isCustomizerModalOpen, setIsCustomizerModalOpen] = useState(false);
  const [customizerActiveTab, setCustomizerActiveTab] = useState<'template' | 'letter' | 'inclusions' | 'milestones' | 'sections'>('template');

  // Editable Inclusions, Exclusions & Milestones State
  const [scopeInclusions, setScopeInclusions] = useState<string[]>(
    activeQuote.proposalInclusions || companySettings.proposal.inclusions
  );
  const [scopeExclusions, setScopeExclusions] = useState<string[]>(
    activeQuote.proposalExclusions || companySettings.proposal.exclusions
  );
  const [paymentMilestones, setPaymentMilestones] = useState(
    activeQuote.proposalPaymentMilestones || companySettings.proposal.paymentMilestones
  );
  const [newInclusionText, setNewInclusionText] = useState('');
  const [newExclusionText, setNewExclusionText] = useState('');

  // Customizer Inclusions & Exclusions Handlers
  const handleAddInclusion = () => {
    if (!newInclusionText.trim()) return;
    setScopeInclusions(prev => [...prev, newInclusionText.trim()]);
    setNewInclusionText('');
  };

  const handleRemoveInclusion = (index: number) => {
    setScopeInclusions(prev => prev.filter((_, i) => i !== index));
  };

  const handleAddExclusion = () => {
    if (!newExclusionText.trim()) return;
    setScopeExclusions(prev => [...prev, newExclusionText.trim()]);
    setNewExclusionText('');
  };

  const handleRemoveExclusion = (index: number) => {
    setScopeExclusions(prev => prev.filter((_, i) => i !== index));
  };

  const handleResetInclusionsExclusions = () => {
    setScopeInclusions(companySettings.proposal.inclusions);
    setScopeExclusions(companySettings.proposal.exclusions);
    setPaymentMilestones(companySettings.proposal.paymentMilestones);
    showMatrixToast('Scope inclusions and exclusions reset to standard architectural defaults.', 'info');
  };

  // Sync quote-derived UI states when activeQuote changes
  useEffect(() => {
    const nextTemplate =
      (activeQuote.proposalTemplate as any) ||
      (activeQuote.category === 'Residential Re-Roof' || activeQuote.profile?.includes('Corrugate')
        ? 'residential_reroof'
        : 'architectural');
    setProposalTemplate(nextTemplate);
    setCoverLetterText(buildDefaultProposalCoverLetter(activeQuote, companySettings.companyProfile));
    setScopeInclusions(activeQuote.proposalInclusions || companySettings.proposal.inclusions);
    setScopeExclusions(activeQuote.proposalExclusions || companySettings.proposal.exclusions);
    setPaymentMilestones(activeQuote.proposalPaymentMilestones || companySettings.proposal.paymentMilestones);
    setSwitchProfile(activeQuote.profile || 'Archtech Super Seam 38mm');
    setSwitchMaterial(activeQuote.material || 'The Roofing Store MagnaFlow®');
    setSwitchPanSizeMm((activeQuote as any).panWidthMm || 450);
    setSignerNameInput(activeQuote.clientName || '');
    setCompareTargetQuoteId('');
  }, [activeQuote.id]);

  const handleSaveProposalPreferences = () => {
    const splitError = milestoneSplitError(paymentMilestones);
    if (splitError) {
      showMatrixToast(splitError, 'error');
      return;
    }
    persistQuoteUpdate({
      ...activeQuote,
      proposalTemplate,
      proposalDetailLevel: detailLevel,
      proposalInclusions: scopeInclusions,
      proposalExclusions: scopeExclusions,
      proposalCoverLetter: coverLetterText,
      proposalPaymentMilestones: paymentMilestones
    });
    setIsCustomizerModalOpen(false);
    showMatrixToast('Proposal template and scope customization preferences saved!', 'success');
  };

  // Copy of spreadsheet sections & rows for the active quote
  const defaultSections: SpreadsheetSection[] = [
    { 
      id: 'sec-1', 
      title: '1. Architectural Standing Seam Roofing Package', 
      colorTag: 'border-l-sky-500',
      sectionType: 'roof',
      totalM2: 285,
      defaultProfile: 'Archtech Super Seam 38mm',
      defaultMaterial: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
      defaultPanSizeMm: 450
    },
    { 
      id: 'sec-2', 
      title: '2. Architectural Wall Cladding Package', 
      colorTag: 'border-l-teal-500',
      sectionType: 'wall_cladding',
      totalM2: 140,
      defaultProfile: 'Archtech Interlocking Panels',
      defaultMaterial: 'The Roofing Store MagnaFlow®',
      defaultPanSizeMm: 300
    },
    { 
      id: 'sec-3', 
      title: '3. Custom Folded Architectural Flashings (Girth Matrix)', 
      colorTag: 'border-l-amber-500',
      sectionType: 'flashings',
      defaultMaterial: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)'
    },
    { 
      id: 'sec-4', 
      title: '4. Continuous Rainwater System (Spouting, Downpipes & Rainheads)', 
      colorTag: 'border-l-cyan-600',
      sectionType: 'rainwater',
      defaultMaterial: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)'
    },
    { 
      id: 'sec-5', 
      title: '5. Fixing Hardware, Thermal Slide Clips & Screws', 
      colorTag: 'border-l-purple-500',
      sectionType: 'hardware'
    },
    { 
      id: 'sec-6', 
      title: '6. Synthetic Breather Underlay & Vapour Control', 
      colorTag: 'border-l-indigo-500',
      sectionType: 'underlay',
      totalM2: 425
    },
    { 
      id: 'sec-7', 
      title: '7. Architectural Labour & Mechanical Seaming', 
      colorTag: 'border-l-emerald-600',
      sectionType: 'labour'
    },
    { 
      id: 'sec-8', 
      title: '8. Delivery, Scaffolding, PS3 Compliance & CCC Sign-off', 
      colorTag: 'border-l-slate-600',
      sectionType: 'custom'
    }
  ];

  const defaultRows: SpreadsheetRow[] = [
    // Section 1: Roll-formed Roofing Trays
    {
      id: 'row-1',
      sectionId: 'sec-1',
      itemCode: 'SS-38-FLAX',
      description: 'Archtech Super Seam 38mm Tray Pans (450mm pan, Kiwicolour® Vitor+ PVDF)',
      category: 'Roofing Trays',
      quantity: 633.3,
      unit: 'lm',
      wastagePercent: 5,
      unitCostNZD: 28.50,
      markupPercent: 21,
      unitSellNZD: 34.50,
      totalNZD: 21848.85,
      formula: '=633.3 * 34.50',
      notes: 'Main Gable Roof. Continuous roll-formed pans up to 14.2m with thermal slide clips.',
      supplier: 'The Roofing Store (Albany)',
      isMatrixItem: true,
      matrixType: 'tray',
      profile: 'Archtech Super Seam 38mm',
      material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
      panSizeMm: 450
    },
    // Section 2: Architectural Wall Cladding
    {
      id: 'row-2',
      sectionId: 'sec-2',
      itemCode: 'IP-300-MAGNA',
      description: 'Archtech Interlocking Panels (300mm pan, The Roofing Store MagnaFlow®)',
      category: 'Wall Cladding',
      quantity: 266.7,
      unit: 'lm',
      wastagePercent: 8,
      unitCostNZD: 29.80,
      markupPercent: 22.5,
      unitSellNZD: 36.50,
      totalNZD: 9734.55,
      formula: '=266.7 * 36.50',
      notes: 'North & West Coastal Elevation. 25mm shadow reveal joint.',
      supplier: 'The Roofing Store (Albany)',
      isMatrixItem: true,
      matrixType: 'tray',
      profile: 'Archtech Interlocking Panels',
      material: 'The Roofing Store MagnaFlow®',
      panSizeMm: 300
    },
    // Section 3: Flashings
    {
      id: 'row-3',
      sectionId: 'sec-3',
      itemCode: 'FL-RIDGE-300',
      description: 'Ridge Cap Vent (301-450mm, Kiwicolour® Vitor+ PVDF)',
      category: 'Flashings',
      quantity: 34,
      unit: 'lm',
      wastagePercent: 5,
      unitCostNZD: 31.00,
      markupPercent: 25.8,
      unitSellNZD: 39.00,
      totalNZD: 1326.00,
      formula: '=34 * 39.00',
      notes: 'Baffled ridge with breathable mesh insert.',
      supplier: 'Archtech Workshop',
      isMatrixItem: true,
      matrixType: 'flashing',
      flashingType: 'Ridge Cap Vent',
      material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
      girthTier: '301-450mm',
      foldsCount: 4
    },
    {
      id: 'row-4',
      sectionId: 'sec-3',
      itemCode: 'FL-BARGE-150',
      description: 'Barge Flashing / Roll (151-300mm, Kiwicolour® Vitor+ PVDF)',
      category: 'Flashings',
      quantity: 48,
      unit: 'lm',
      wastagePercent: 5,
      unitCostNZD: 24.50,
      markupPercent: 28.5,
      unitSellNZD: 31.50,
      totalNZD: 1512.00,
      formula: '=48 * 31.50',
      notes: 'Hemmed onto continuous hooked cleat.',
      supplier: 'Archtech Workshop',
      isMatrixItem: true,
      matrixType: 'flashing',
      flashingType: 'Barge Flashing / Roll',
      material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
      girthTier: '151-300mm',
      foldsCount: 3
    },
    {
      id: 'row-5',
      sectionId: 'sec-3',
      itemCode: 'FL-APRON-300',
      description: 'Apron / Abutment Flashing (301-450mm, Kiwicolour® Vitor+ PVDF)',
      category: 'Flashings',
      quantity: 22,
      unit: 'lm',
      wastagePercent: 5,
      unitCostNZD: 29.00,
      markupPercent: 24.1,
      unitSellNZD: 36.00,
      totalNZD: 792.00,
      formula: '=22 * 36.00',
      notes: 'Chased into weatherboard reglet.',
      supplier: 'Archtech Workshop',
      isMatrixItem: true,
      matrixType: 'flashing',
      flashingType: 'Apron / Abutment Flashing',
      material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
      girthTier: '301-450mm',
      foldsCount: 3
    },
    // Section 4: Rainwater System & Spouting
    {
      id: 'row-rw-1',
      sectionId: 'sec-4',
      itemCode: 'RW-SP-150HR',
      description: '150mm European Half-Round Spouting (Kiwicolour® Vitor+ PVDF)',
      category: 'Rainwater Goods',
      quantity: 48,
      unit: 'lm',
      wastagePercent: 5,
      unitCostNZD: 34.00,
      markupPercent: 42.6,
      unitSellNZD: 48.50,
      totalNZD: 2328.00,
      formula: '=48 * 48.50',
      notes: 'Architectural European half-round eaves gutter with internal concealed brackets.',
      supplier: 'The Roofing Store Ltd',
      isMatrixItem: true,
      matrixType: 'rainwater',
      rainwaterType: 'spouting',
      rainwaterProfile: '150mm European Half-Round Spouting',
      material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)'
    },
    {
      id: 'row-rw-2',
      sectionId: 'sec-4',
      itemCode: 'RW-BRK-500',
      description: 'Concealed Spouting Brackets (500mm centers)',
      category: 'Rainwater Goods',
      quantity: 96,
      unit: 'ea',
      wastagePercent: 0,
      unitCostNZD: 8.50,
      markupPercent: 47.1,
      unitSellNZD: 12.50,
      totalNZD: 1200.00,
      formula: '=96 * 12.50',
      notes: 'Heavy duty aluminium brackets fixed to rafter tails at 500mm centers.',
      supplier: 'The Roofing Store Ltd',
      isMatrixItem: false,
      matrixType: 'fixed'
    },
    {
      id: 'row-rw-3',
      sectionId: 'sec-4',
      itemCode: 'RW-DP-100R',
      description: '100mm Round Architectural Downpipe (Kiwicolour® Vitor+ PVDF)',
      category: 'Rainwater Goods',
      quantity: 28,
      unit: 'lm',
      wastagePercent: 5,
      unitCostNZD: 31.50,
      markupPercent: 39.7,
      unitSellNZD: 44.00,
      totalNZD: 1232.00,
      formula: '=28 * 44.00',
      notes: 'Seamless circular downpipe with swaged slip-joint sockets and matching standoff clips.',
      supplier: 'The Roofing Store Ltd',
      isMatrixItem: true,
      matrixType: 'rainwater',
      rainwaterType: 'downpipe',
      rainwaterProfile: '100mm Round Architectural Downpipe',
      material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)'
    },
    {
      id: 'row-rw-4',
      sectionId: 'sec-4',
      itemCode: 'RW-RH-BOX',
      description: 'Architectural Box Rainhead (with Overflow Weir, Kiwicolour® Vitor+ PVDF)',
      category: 'Rainwater Goods',
      quantity: 2,
      unit: 'ea',
      wastagePercent: 0,
      unitCostNZD: 265.00,
      markupPercent: 45.3,
      unitSellNZD: 385.00,
      totalNZD: 770.00,
      formula: '=2 * 385.00',
      notes: 'Custom folded and welded architectural box collector with 100mm dropper outlet.',
      supplier: 'The Roofing Store Ltd',
      isMatrixItem: true,
      matrixType: 'rainwater',
      rainwaterType: 'rainhead',
      rainwaterProfile: 'Architectural Box Rainhead (with Overflow Weir)',
      material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)'
    },
    // Section 5: Fixing Hardware & Clips
    {
      id: 'row-6',
      sectionId: 'sec-5',
      itemCode: 'CLIP-SS-SLIDE',
      description: 'TRS 316 Stainless Steel Sliding Thermal Movement Clips',
      category: 'Hardware',
      quantity: 1600,
      unit: 'ea',
      wastagePercent: 0,
      unitCostNZD: 0.85,
      markupPercent: 35.3,
      unitSellNZD: 1.15,
      totalNZD: 1840.00,
      formula: '=1600 * 1.15',
      notes: 'Installed at 400mm centers along tray seam.',
      supplier: 'The Roofing Store'
    },
    {
      id: 'row-7',
      sectionId: 'sec-5',
      itemCode: 'FAST-CL4-SS',
      description: 'Class 4 Galvanised / Marine 316 Low-Profile Fixing Screws',
      category: 'Hardware',
      quantity: 3200,
      unit: 'ea',
      wastagePercent: 5,
      unitCostNZD: 0.16,
      markupPercent: 37.5,
      unitSellNZD: 0.22,
      totalNZD: 704.00,
      formula: '=3200 * 0.22',
      notes: 'Wafer head for concealed clip fixing.',
    },
    // Section 4: Underlay
    {
      id: 'row-8',
      sectionId: 'sec-4',
      itemCode: 'UND-SYN-TRS',
      description: 'The Roofing Store Heavy-Duty Synthetic Breather Membrane Underlay',
      category: 'Underlay',
      quantity: 320,
      unit: 'm2',
      wastagePercent: 12,
      unitCostNZD: 4.80,
      markupPercent: 30.2,
      unitSellNZD: 6.25,
      totalNZD: 2000.00,
      formula: '=320 * 6.25',
      notes: '150mm laps taped with approved butyl tape.',
      supplier: 'The Roofing Store'
    },
    // Section 5: Labour
    {
      id: 'row-9',
      sectionId: 'sec-6',
      itemCode: 'LAB-SEAM-INSTALL',
      description: 'Archtech Certified LBP Standing Seam Installation & Mechanical Double Seaming',
      category: 'Labour',
      quantity: 285,
      unit: 'm2',
      wastagePercent: 0,
      unitCostNZD: 68.00,
      markupPercent: 25.0,
      unitSellNZD: 85.00,
      totalNZD: 24225.00,
      formula: '=285 * 85.00',
      notes: 'Marcus Kuhtze (LBP) site supervision & double mechanical seaming.',
      supplier: 'Archtech Internal Labour'
    },
    // Section 6: Freight
    {
      id: 'row-10',
      sectionId: 'sec-7',
      itemCode: 'FRT-TRS-HIAB',
      description: 'The Roofing Store Dedicated HIAB Crane Truck Delivery (Direct to Roof Level)',
      category: 'Freight',
      quantity: 2,
      unit: 'trip',
      wastagePercent: 0,
      unitCostNZD: 650.00,
      markupPercent: 15.4,
      unitSellNZD: 750.00,
      totalNZD: 1500.00,
      formula: '=2 * 750.00',
      notes: 'Matakana Coast delivery including specialized crane lift.',
      supplier: 'The Roofing Store Logistics'
    },
    // Section 7: Compliance
    {
      id: 'row-11',
      sectionId: 'sec-8',
      itemCode: 'COMP-PS3-CCC',
      description: 'Archtech Producer Statement PS3 Construction Sign-off for Council CCC',
      category: 'Compliance',
      quantity: 1,
      unit: 'sum',
      wastagePercent: 0,
      unitCostNZD: 650.00,
      markupPercent: 30.7,
      unitSellNZD: 850.00,
      totalNZD: 850.00,
      formula: '=1 * 850.00',
      notes: 'Official LBP record of work lodged for Auckland Council code compliance.',
      supplier: 'Archtech LBP'
    }
  ];

  const sections: SpreadsheetSection[] = activeQuote.spreadsheetSections || defaultSections;
  const markRowsForPriceBook = (input: SpreadsheetRow[]): SpreadsheetRow[] =>
    input.map((row) => {
      const hasPrice = priceBookHasProduct(catalogue, rowPriceBookNeed(row));
      return hasPrice
        ? { ...row, noPrice: false, priceNote: undefined }
        : {
            ...row,
            noPrice: true,
            priceNote: 'No price in shared price book — built-in placeholder price'
          };
    });
  const rows: SpreadsheetRow[] = markRowsForPriceBook(
    activeQuote.spreadsheetRows || defaultRows
  );
  const priceBookGate = checkQuotePriceBook(activeQuote, catalogue);

  const projectModelUpdatedAt = (matchingProject?.roofPlanModel as any)?.lastUpdatedAt as
    | string
    | undefined;
  const modelChanged = Boolean(
    projectModelUpdatedAt &&
      activeQuote.lastTakeoffAppliedAt &&
      new Date(projectModelUpdatedAt).getTime() >
        new Date(activeQuote.lastTakeoffAppliedAt).getTime()
  );

  // Calculate live totals from spreadsheet rows
  const subtotalNZD = rows.reduce((acc, r) => acc + (r.totalNZD || 0), 0);
  const costTotalNZD = rows.reduce((acc, r) => acc + ((r.unitCostNZD || 0) * (r.quantity || 0) * (1 + (r.wastagePercent || 0) / 100)), 0);
  const gstNZD = calculateGST(subtotalNZD).gst;
  const totalNZD = subtotalNZD + gstNZD;
  const grossProfitNZD = subtotalNZD - costTotalNZD;
  const grossMarginPercent = subtotalNZD > 0 ? Math.round((grossProfitNZD / subtotalNZD) * 1000) / 10 : 0;
  const overallMarkupPercent = costTotalNZD > 0 ? Math.round((grossProfitNZD / costTotalNZD) * 1000) / 10 : 0;

  // Synchronize spreadsheet rows back to quote state
  const syncQuoteSpreadsheet = (newSections: SpreadsheetSection[], rawNewRows: SpreadsheetRow[]) => {
    const newRows = markRowsForPriceBook(rawNewRows);
    const newSubtotal = newRows.reduce((acc, r) => acc + (r.totalNZD || 0), 0);
    const newCost = newRows.reduce((acc, r) => acc + ((r.unitCostNZD || 0) * (r.quantity || 0) * (1 + (r.wastagePercent || 0) / 100)), 0);
    const newGst = calculateGST(newSubtotal).gst;
    const newTotal = newSubtotal + newGst;

    const updated: Quote = {
      ...activeQuote,
      spreadsheetSections: newSections,
      spreadsheetRows: newRows,
      subtotalNZD: newSubtotal,
      costTotalNZD: newCost,
      gstNZD: newGst,
      totalNZD: newTotal,
      markupPercent: newCost > 0 ? Math.round(((newSubtotal - newCost) / newCost) * 100) : 18,
      marginPercent: newSubtotal > 0 ? Math.round(((newSubtotal - newCost) / newSubtotal) * 100) : 15
    };
    persistQuoteUpdate(updated);
  };

  /**
   * Replace the quote's freight with the selected branch's freight.
   * Freight depends on the goods value, so the branch is stored on the quote.
   */
  const applyBranchFreight = (branchName: string) => {
    const match = findSupplierBranch(companySettings.supplierRegister, branchName);
    const goodsRows = rows.filter((row) => row.category !== 'Freight');
    const goodsValue = goodsRows.reduce((acc, row) => acc + (row.totalNZD || 0), 0);
    const freight = match ? freightForBranch(match.branch, goodsValue) : 0;
    const freightSection =
      sections.find((section) => /freight/i.test(section.title)) || sections[sections.length - 1];
    const existingFreightRow = rows.find((row) => row.category === 'Freight');
    const freeThresholdMet = Boolean(
      match && match.branch.freeFreightOverNZD > 0 && goodsValue >= match.branch.freeFreightOverNZD
    );

    const freightRow: SpreadsheetRow = {
      id: existingFreightRow?.id || `row-freight-${Date.now()}`,
      sectionId: freightSection?.id || 'sec-7',
      itemCode: 'FRT-BRANCH',
      description: match
        ? `Freight — ${match.supplier.name} (${match.branch.name})`
        : 'Freight',
      category: 'Freight',
      quantity: 1,
      unit: 'delivery',
      wastagePercent: 0,
      unitCostNZD: freight,
      markupPercent: 0,
      unitSellNZD: freight,
      totalNZD: freight,
      formula: '=1 * branch freight',
      notes: match
        ? `${formatBranchLead(match.branch)} lead.${freeThresholdMet ? ' Free freight threshold met.' : ''}`
        : 'No supplier branch selected.',
      supplier: match?.supplier.name
    };

    const nextRows = [...goodsRows, freightRow];
    const newSubtotal = nextRows.reduce((acc, row) => acc + (row.totalNZD || 0), 0);
    const newCost = nextRows.reduce(
      (acc, row) =>
        acc + (row.unitCostNZD || 0) * (row.quantity || 0) * (1 + (row.wastagePercent || 0) / 100),
      0
    );
    const newGst = calculateGST(newSubtotal).gst;

    persistQuoteUpdate({
      ...activeQuote,
      supplierBranch: match ? match.branch.name : branchName,
      supplierLeadDays: match?.branch.leadTimeDays,
      freightTotalNZD: freight,
      freightCostNZD: freight,
      freightItems: match
        ? [
            {
              id: freightRow.id,
              description: freightRow.description,
              carrier: match.supplier.name,
              unit: 'delivery',
              quantity: 1,
              costNZD: freight,
              sellRateNZD: freight,
              totalNZD: freight
            }
          ]
        : [],
      spreadsheetRows: nextRows,
      quoteRows: nextRows,
      subtotalNZD: newSubtotal,
      costTotalNZD: newCost,
      gstNZD: newGst,
      totalNZD: newSubtotal + newGst,
      markupPercent: newCost > 0 ? Math.round(((newSubtotal - newCost) / newCost) * 100) : 0,
      marginPercent:
        newSubtotal > 0 ? Math.round(((newSubtotal - newCost) / newSubtotal) * 100) : 0
    });

    showMatrixToast(
      match
        ? `Freight set from ${match.branch.name}: ${formatNZD(freight)} (${formatBranchLead(match.branch)} lead).`
        : 'Freight cleared. Add manual freight rows if needed.',
      'success'
    );
  };

  // Apply the default branch freight once when a saved quote has no freight at all.
  const branchFreightAppliedRef = useRef<Set<string>>(new Set());
  useEffect(() => {
    if (!quotes.some((quote) => quote.id === activeQuote.id)) return;
    if (activeQuote.status === 'accepted' || activeQuote.status === 'superseded') return;
    if (branchFreightAppliedRef.current.has(activeQuote.id)) return;
    branchFreightAppliedRef.current.add(activeQuote.id);
    if (activeQuote.supplierBranch) return;
    const quoteRows = activeQuote.spreadsheetRows || [];
    const hasGoods = quoteRows.some((row) => row.category !== 'Freight' && (row.totalNZD || 0) > 0);
    const hasFreight = quoteRows.some((row) => row.category === 'Freight' && (row.totalNZD || 0) > 0);
    if (!hasGoods || hasFreight) return;
    applyBranchFreight(companySettings.catalogueDefaults.defaultSupplier);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeQuote.id, activeQuote.supplierBranch, activeQuote.spreadsheetRows, quotes]);

  const activeSupplierBranch = activeQuote.supplierBranch
    ? findSupplierBranch(companySettings.supplierRegister, activeQuote.supplierBranch)
    : null;

  // Cell Edit Handler (Real Excel inline editing)
  const handleCellChange = (rowId: string, field: keyof SpreadsheetRow, value: any) => {
    const updatedRows = rows.map(r => {
      if (r.id !== rowId) return r;

      const updatedRow = { ...r, [field]: value };

      // Recalculate if quantity, unitSellNZD, unitCostNZD, or wastage changed
      if (field === 'quantity' || field === 'unitSellNZD' || field === 'unitCostNZD' || field === 'markupPercent' || field === 'wastagePercent') {
        const qty = Number(field === 'quantity' ? value : r.quantity) || 0;
        let cost = Number(field === 'unitCostNZD' ? value : r.unitCostNZD) || 0;
        let markup = Number(field === 'markupPercent' ? value : r.markupPercent) || 0;
        let sell = Number(field === 'unitSellNZD' ? value : r.unitSellNZD) || 0;

        if (field === 'unitCostNZD' || field === 'markupPercent') {
          sell = Math.round(cost * (1 + markup / 100) * 100) / 100;
          updatedRow.unitSellNZD = sell;
        } else if (field === 'unitSellNZD' && cost > 0) {
          markup = Math.round(((sell - cost) / cost) * 1000) / 10;
          updatedRow.markupPercent = markup;
        }

        updatedRow.totalNZD = Math.round(qty * sell * 100) / 100;
        updatedRow.formula = `=${qty} * ${sell}`;
      }

      // If user typed directly into the formula
      if (field === 'formula' && typeof value === 'string' && value.startsWith('=')) {
        const calculated = evaluateFormula(value, r.totalNZD);
        updatedRow.totalNZD = calculated;
        if (r.quantity > 0) {
          updatedRow.unitSellNZD = Math.round((calculated / r.quantity) * 100) / 100;
        }
      }

      return updatedRow;
    });

    syncQuoteSpreadsheet(sections, updatedRows);
  };

  // Add a new row to a specific section
  const handleAddRowToSection = (sectionId: string) => {
    const newRow: SpreadsheetRow = {
      id: `row-${Date.now()}`,
      sectionId,
      itemCode: 'CUSTOM',
      description: 'New Architectural Scope Item (Custom Line)',
      category: 'General',
      quantity: 1,
      unit: 'sum',
      wastagePercent: 0,
      unitCostNZD: 250.00,
      markupPercent: 20,
      unitSellNZD: 300.00,
      totalNZD: 300.00,
      formula: '=1 * 300',
      notes: 'Custom line item entered directly into takeoff spreadsheet.',
      supplier: 'The Roofing Store'
    };
    syncQuoteSpreadsheet(sections, [...rows, newRow]);
  };

  // Delete a row
  const handleDeleteRow = (rowId: string) => {
    syncQuoteSpreadsheet(sections, rows.filter(r => r.id !== rowId));
  };

  // Add a brand new custom section
  const handleAddSection = () => {
    const sectionNum = sections.length + 1;
    const colors = ['border-l-sky-500', 'border-l-indigo-500', 'border-l-teal-500', 'border-l-emerald-500', 'border-l-amber-500', 'border-l-rose-500'];
    const newSection: SpreadsheetSection = {
      id: `sec-${Date.now()}`,
      title: `${sectionNum}. Custom Architectural Package (Section ${sectionNum})`,
      colorTag: colors[sectionNum % colors.length]
    };
    syncQuoteSpreadsheet([...sections, newSection], rows);
  };

  // Batch Markup Adjustment
  const handleApplyGlobalMarkup = (newMarkup: number) => {
    const updatedRows = rows.map(r => {
      const sell = Math.round(r.unitCostNZD * (1 + newMarkup / 100) * 100) / 100;
      return {
        ...r,
        markupPercent: newMarkup,
        unitSellNZD: sell,
        totalNZD: Math.round(r.quantity * sell * 100) / 100,
        formula: `=${r.quantity} * ${sell}`
      };
    });
    syncQuoteSpreadsheet(sections, updatedRows);
  };

  // Export to CSV / Excel
  const handleExportExcel = () => {
    exportToCSV(
      activeQuote.quoteNumber,
      activeQuote.clientName,
      sections,
      rows,
      subtotalNZD,
      gstNZD,
      totalNZD
    );
  };

  // Copy to Clipboard
  const handleCopyClipboard = async () => {
    const success = await copyTableForExcel(sections, rows);
    if (success) {
      setCopiedToast(true);
      setTimeout(() => setCopiedToast(false), 2500);
    }
  };

  // Paste from TSV / Excel
  const handleProcessPastedText = () => {
    if (!pastedText.trim()) return;
    const lines = pastedText.trim().split('\n');
    const newRowsToAdd: SpreadsheetRow[] = [];
    const targetSectionId = sections[0]?.id || 'sec-1';

    lines.forEach((line, idx) => {
      const parts = line.split('\t');
      if (parts.length >= 2) {
        const desc = parts[1] || parts[0] || 'Imported Line';
        const qty = Number(parts[2]) || Number(parts[1]) || 1;
        const unit = parts[3] || 'ea';
        const cost = Number(parts[4]) || 50;
        const sell = Number(parts[5]) || cost * 1.25;

        newRowsToAdd.push({
          id: `pasted-${Date.now()}-${idx}`,
          sectionId: targetSectionId,
          itemCode: parts[0] && parts[0].length < 15 ? parts[0] : 'IMP',
          description: desc,
          category: 'Pasted Items',
          quantity: qty,
          unit,
          wastagePercent: 0,
          unitCostNZD: cost,
          markupPercent: 25,
          unitSellNZD: sell,
          totalNZD: Math.round(qty * sell * 100) / 100,
          formula: `=${qty} * ${sell}`,
          notes: 'Pasted from external Excel / clipboard.'
        });
      }
    });

    if (newRowsToAdd.length > 0) {
      syncQuoteSpreadsheet(sections, [...rows, ...newRowsToAdd]);
      setIsPasteModalOpen(false);
      setPastedText('');
    }
  };

  // Import from Onsite Site Survey
  const handleImportSurveyTakeoff = () => {
    if (!activeTakeoffProject || !activeTakeoffProject.siteSurvey || !activeTakeoffProject.siteSurvey.lineItems?.length) {
      alert('Selected project does not have any recorded site survey measurements.');
      return;
    }

    const survey = activeTakeoffProject.siteSurvey;
    const traySection = sections.find(s => s.id === 'sec-1') || sections[0];
    const flashingSection = sections.find(s => s.id === 'sec-2') || sections[1] || sections[0];

    const newRows: SpreadsheetRow[] = [];

    (survey.lineItems || []).forEach((item, idx) => {
      const itemTitle = item.title || item.name || 'Measured Line';
      const isTray = item.category === 'Tray' || itemTitle.toLowerCase().includes('tray') || itemTitle.toLowerCase().includes('seam');
      const targetSec = isTray ? traySection.id : flashingSection.id;
      const count = item.count || 1;
      const effectiveLengthMm = item.slopeLengthMm || item.measuredLengthMm || item.lengthMm || 0;
      const totalLm = Math.round(((effectiveLengthMm / 1000) * count) * 10) / 10;

      let unitSell = 34.50;
      let unitCost = 28.00;
      let category = isTray ? 'Roofing Trays' : 'Flashings';
      let itemCode = item.code || (isTray ? 'SS-38' : 'FL-CUSTOM');

      if (!isTray) {
        // Girth pricing
        const tier = item.girthTier || '301-450mm';
        switch (tier) {
          case '0-150mm': unitSell = 24.50; unitCost = 18.00; break;
          case '151-300mm': unitSell = 31.50; unitCost = 23.50; break;
          case '301-450mm': unitSell = 39.00; unitCost = 29.50; break;
          case '451-600mm': unitSell = 47.00; unitCost = 36.00; break;
          case '601-900mm': unitSell = 59.00; unitCost = 45.00; break;
          case '901-1200mm': unitSell = 74.00; unitCost = 57.00; break;
        }
      }

      newRows.push({
        id: `survey-takeoff-${Date.now()}-${idx}`,
        sectionId: targetSec,
        itemCode,
        description: `${itemTitle} (${item.slopeLengthMm ? 'True Rafter Slope ' + (item.slopeLengthMm/1000).toFixed(2) + 'm' : ((item.measuredLengthMm || item.lengthMm || 0)/1000).toFixed(2) + 'm'}${item.girthTier ? ', Girth: ' + item.girthTier : ''})`,
        category,
        quantity: totalLm,
        unit: 'lm',
        wastagePercent: 5,
        unitCostNZD: unitCost,
        markupPercent: Math.round(((unitSell - unitCost) / unitCost) * 100),
        unitSellNZD: unitSell,
        totalNZD: Math.round(totalLm * unitSell * 100) / 100,
        formula: `=${totalLm} * ${unitSell}`,
        notes: `Imported from Onsite Survey (${survey.surveyNumber || 'SURV-01'}) - Measured by ${survey.surveyorName || survey.surveyor || 'LBP Roofer'}`,
        supplier: isTray ? 'The Roofing Store (Albany)' : 'Archtech Workshop'
      });
    });

    if (newRows.length > 0) {
      syncQuoteSpreadsheet(sections, [...rows, ...newRows]);
      setTakeoffToast(`Successfully imported ${newRows.length} measured line items (${survey.surveyNumber || 'Site Survey'}) into takeoff matrix!`);
      setTimeout(() => setTakeoffToast(null), 4000);
      setIsTakeoffModalOpen(false);
    }
  };

  // Import from Flashing Pins / Workshop Orders
  const handleImportFlashingPinsTakeoff = () => {
    if (!activeTakeoffProject) return;
    const pins = activeTakeoffProject.flashingPins || [];
    if (!pins.length) {
      alert('Selected project does not have any drawing flashing pins.');
      return;
    }

    const flashingSection = sections.find(s => s.id === 'sec-2') || sections[1] || sections[0];
    const newRows: SpreadsheetRow[] = [];

    pins.forEach((pin, idx) => {
      const totalLm = Math.round((pin.lengthLm * (pin.quantity || 1)) * 10) / 10;
      let unitSell = 39.00;
      let unitCost = 29.50;
      const tier = pin.girthTier || '301-450mm';
      switch (tier) {
        case '0-150mm': unitSell = 24.50; unitCost = 18.00; break;
        case '151-300mm': unitSell = 31.50; unitCost = 23.50; break;
        case '301-450mm': unitSell = 39.00; unitCost = 29.50; break;
        case '451-600mm': unitSell = 47.00; unitCost = 36.00; break;
        case '601-900mm': unitSell = 59.00; unitCost = 45.00; break;
        case '901-1200mm': unitSell = 74.00; unitCost = 57.00; break;
      }

      newRows.push({
        id: `pin-takeoff-${Date.now()}-${idx}`,
        sectionId: flashingSection.id,
        itemCode: pin.label.split(' ')[0] || 'FL-PIN',
        description: `${pin.profileName} [${pin.label}] (${pin.girthTier || '301-450mm'}, ${pin.material || 'Vitor+ 0.55mm'})`,
        category: 'Flashings',
        quantity: totalLm,
        unit: 'lm',
        wastagePercent: 5,
        unitCostNZD: unitCost,
        markupPercent: Math.round(((unitSell - unitCost) / unitCost) * 100),
        unitSellNZD: unitSell,
        totalNZD: Math.round(totalLm * unitSell * 100) / 100,
        formula: `=${totalLm} * ${unitSell}`,
        notes: `Imported from CAD Drawing Pin (${pin.planId || 'Plan RC-01'}) - ${pin.notes || ''}`,
        supplier: 'Archtech Workshop'
      });
    });

    if (newRows.length > 0) {
      syncQuoteSpreadsheet(sections, [...rows, ...newRows]);
      setTakeoffToast(`Successfully imported ${newRows.length} flashing pins from architectural drawing markups into quote!`);
      setTimeout(() => setTakeoffToast(null), 4000);
      setIsTakeoffModalOpen(false);
    }
  };

  // Client Portal interactive options
  const [selectedOptionalUpgrades, setSelectedOptionalUpgrades] = useState<{ [id: string]: boolean }>({
    'opt-1': false,
    'opt-2': true,
    'opt-3': false
  });

  const optionalUpgradesList = [
    {
      id: 'opt-1',
      title: 'Kiwicolour® Zenex+ Extreme Coastal Heavy Coating Upgrade',
      description: 'Increases marine warranty from 20 to 25 years with upgraded 200g/m² zinc-aluminium substrate.',
      additionalCostNZD: 4200.00
    },
    {
      id: 'opt-2',
      title: 'Integrated Velux Skylight Custom Flashing & Trimming Package',
      description: 'Custom folded saddle and side soaker aprons factory hemmed to Super Seam 38mm pans.',
      additionalCostNZD: 1850.00
    },
    {
      id: 'opt-3',
      title: 'Architectural Snow & Ice Retention Cleats (Central Otago Prep)',
      description: 'Extruded dual-bar powdercoated snow guards mechanically clamped to standing seams.',
      additionalCostNZD: 3100.00
    }
  ];

  const upgradesTotal = optionalUpgradesList
    .filter(u => selectedOptionalUpgrades[u.id])
    .reduce((sum, u) => sum + u.additionalCostNZD, 0);

  const clientPortalSubtotal = subtotalNZD + upgradesTotal;
  const clientPortalGst = calculateGST(clientPortalSubtotal).gst;
  const clientPortalGrandTotal = clientPortalSubtotal + clientPortalGst;

  const compareCandidates = useMemo(
    () =>
      (scopedProject ? projectQuotes : quotes).filter((q) => q.id !== activeQuote.id),
    [scopedProject, projectQuotes, quotes, activeQuote.id]
  );

  const effectiveQuoteStatus = getEffectiveQuoteStatus(activeQuote);
  const quoteStatusLabelMap: Record<string, string> = {
    draft: 'Draft',
    sent: 'Sent',
    viewed: 'Viewed',
    viewed_by_client: 'Viewed',
    accepted: 'Accepted',
    superseded: 'Superseded',
    expired: 'Expired',
    declined: 'Declined',
    cancelled: 'Cancelled'
  };
  const quoteStatusLabel = quoteStatusLabelMap[String(effectiveQuoteStatus)] ?? 'Draft';
  const quoteStatusChip =
    effectiveQuoteStatus === 'accepted'
      ? 'text-success bg-success-tint border-[#b7e4c7]'
      : ['expired', 'declined', 'cancelled'].includes(String(effectiveQuoteStatus))
      ? 'text-danger bg-danger-tint border-[#fecdca]'
      : effectiveQuoteStatus === 'superseded'
      ? 'text-muted bg-raised border-line'
      : 'text-warning bg-warning-tint border-[#f2d59b]';

  // A package counts as auto-priced when at least one line is linked to the
  // price matrix or was filled by a takeoff or system kit.
  const autoSectionIds = new Set(
    sections
      .filter((section) =>
        rows.some(
          (row) => row.sectionId === section.id && (row.isMatrixItem || row.autoFilled)
        )
      )
      .map((section) => section.id)
  );

  const btn = 'inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg sm:rounded-md border border-line bg-raised text-ink text-[12px] font-semibold hover:bg-sunken transition-colors cursor-pointer whitespace-nowrap';
  const btnPrimary = 'inline-flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-0 sm:h-9 px-3.5 rounded-lg sm:rounded-md border border-cobalt bg-cobalt text-white text-[12px] font-semibold hover:bg-cobalt-hover transition-colors cursor-pointer whitespace-nowrap';
  const micro = 'text-[11px] font-semibold uppercase tracking-[0.06em] text-muted';

  if (!priceBookGate.ok) {
    return (
      <div className="space-y-4">
        <PriceBookStop
          result={priceBookGate}
          action="Opening this quote is stopped until the shared price book has a price for every product it needs."
          onOpenBackOffice={onNavigateToCatalogue}
        />
      </div>
    );
  }

  if (viewMode === 'client_portal') {
    return createPortal(
      <div className="proposal-print-root fixed inset-0 z-40 bg-paper overflow-y-auto print:static print:overflow-visible print:bg-white">
        <div className="sticky top-0 z-10 bg-surface border-b border-line print:hidden">
          <div className="mx-auto max-w-[1160px] px-4 sm:px-6 min-h-14 sm:h-12 flex items-center justify-between gap-3">
            <span className={`${micro}`}>{activeQuote.quoteNumber} · Proposal preview</span>
            <button
              type="button"
              onClick={() => setViewMode('summary')}
              className={btn}
            >
              <X className="w-3.5 h-3.5" />
              <span>Close preview</span>
            </button>
          </div>
        </div>
        {matrixToast && (
          <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 max-w-[92vw] bg-surface border border-line-strong rounded-md shadow-lg px-3 py-2 text-[12px] text-ink">
            {matrixToast.text}
          </div>
        )}
        <div className="mx-auto max-w-[1160px] px-3 sm:px-6 py-4 sm:py-6">
          <ProposalPreview
            quote={activeQuote}
            project={projects?.find(p => p.id === activeQuote.projectId)}
            sections={sections}
            rows={rows}
            onAcceptQuote={(signatureName) => handleMarkAccepted(signatureName)}
            onUpdateQuote={(updated) => {
              persistQuoteUpdate(updated);
              showMatrixToast('Proposal updated successfully', 'success');
            }}
            onSwitchToMatrix={() => setViewMode('spreadsheet')}
            onOpenClientPortalQuote={onOpenClientPortalQuote}
            onOpenAIPolisher={() => setIsAIPolisherOpen(true)}
          />
        </div>
      </div>,
      document.body
    );
  }

  return (
    <div className="space-y-4">
      {/* Sticky pricing summary: existing sell and cost totals only */}
      {canSeeCosts && (
      <div
        data-testid="quote-profit-sticky"
        className="sticky top-0 z-30 -mx-2.5 -mt-2.5 flex items-center justify-between gap-3 border-b border-line bg-surface/95 px-3 py-2.5 shadow-sm backdrop-blur sm:-mx-5 sm:-mt-5 sm:px-4"
      >
        <div className="min-w-0">
          <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted">
            Gross profit (excl. GST)
          </div>
          <div className="flex items-baseline gap-2">
            <span
              className={`font-mono text-[22px] leading-7 font-semibold tabular-nums ${
                grossProfitNZD < 0 ? 'text-danger' : 'text-ink'
              }`}
            >
              {formatNZD(grossProfitNZD)}
            </span>
            <span className="font-mono text-[13px] font-semibold tabular-nums text-ink-2">
              {grossMarginPercent}% GP
            </span>
          </div>
          {grossMarginPercent < minimumGpPercent && (
            <div className="text-[10px] font-semibold text-amber-600">
              Below minimum GP {minimumGpPercent}%
            </div>
          )}
        </div>
        <div className="shrink-0 text-right font-mono text-[11px] leading-snug tabular-nums text-muted">
          <div>Sell {formatNZD(subtotalNZD)}</div>
          <div>Cost {formatNZD(costTotalNZD)}</div>
        </div>
      </div>
      )}

      {/* Job row: where this quote sits */}
      {(matchingProject || onBackToJob) && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0 text-[12px]">
            {matchingProject ? (
              <>
                <span className="inline-block w-2 h-2 rounded-full bg-cobalt shrink-0" />
                <span className="font-semibold text-ink truncate">
                  {matchingProject.clientName} — {matchingProject.title}
                </span>
                <span className="font-mono text-muted shrink-0">{matchingProject.projectNumber}</span>
              </>
            ) : (
              <span className="font-semibold text-ink">Quotes</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            {(!scopedProject || projectQuotes.length > 1) && (
              <select
                aria-label="Select quote"
                value={activeQuote.id}
                onChange={(e) => setSelectedQuoteId(e.target.value)}
                className="bg-surface border border-line text-ink rounded-md px-2.5 min-h-[44px] sm:min-h-0 sm:h-8 text-[12px] font-medium focus:outline-none focus:border-cobalt cursor-pointer max-w-[260px]"
              >
                {(scopedProject ? projectQuotes : quotes).map((q) => {
                  const effStatus = getEffectiveQuoteStatus(q);
                  return (
                    <option key={q.id} value={q.id}>
                      {q.quoteNumber} v{q.version || 1}.0 ({effStatus})
                    </option>
                  );
                })}
              </select>
            )}
            {matchingProject && onBackToJob && (
              <button
                type="button"
                onClick={() => onBackToJob(matchingProject.id)}
                className="inline-flex items-center gap-1.5 px-3 min-h-[44px] sm:min-h-0 sm:h-8 rounded-md text-[12px] font-semibold text-ink-2 bg-surface border border-line hover:bg-raised transition-colors cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to job</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Quote header: one block, one primary action */}
      <div className="bg-surface border border-line rounded-md">
        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] text-muted">
            <span>Jobs</span>
            <span>/</span>
            <span className="text-ink-2 font-semibold">{matchingProject?.projectNumber || 'Quote'}</span>
            <span>/</span>
            <span className="text-ink-2 font-semibold">Quote</span>
            <span className="ml-auto font-mono tabular-nums">
              {activeQuote.quoteNumber} · v{activeQuote.version || 1}.0
            </span>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                title="Open quote settings"
                aria-label="Open quote settings"
                className="inline-flex h-11 w-11 items-center justify-center rounded border border-line bg-surface text-muted hover:text-ink cursor-pointer md:h-7 md:w-7"
              >
                <Settings2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="mt-3 flex flex-col lg:flex-row lg:items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h1 className="text-[24px] leading-[30px] font-bold tracking-tight text-ink">
                  {activeQuote.quoteNumber}
                </h1>
                <span className={`inline-flex items-center text-[11px] font-semibold uppercase tracking-[0.06em] border rounded px-1.5 py-0.5 ${quoteStatusChip}`}>
                  {quoteStatusLabel}
                </span>
                <span className="inline-flex items-center text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-2 bg-raised border border-line rounded px-1.5 py-0.5">
                  {activeQuote.revision || 'Rev A'}
                </span>
              </div>
              <p className="mt-1 text-[13px] text-ink-2">
                {activeQuote.clientName} · {activeQuote.siteAddress}
              </p>
              <p
                className="mt-1 text-[11px] font-semibold text-muted"
                data-testid="quote-price-book-revision"
              >
                Price book: {quotePriceBookLabel(activeQuote)}
              </p>
              {matchingProject?.quoteRevisionStatus === 'revision unknown' && (
                <p
                  className="mt-1 text-[11px] font-semibold text-warning"
                  data-testid="quote-revision-unknown"
                >
                  Revision unknown — quote versions are still in the old job record. The
                  table backfill has not reached this job yet.
                </p>
              )}
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-muted">
                <span className="truncate">{activeQuote.profile || 'Archtech Super Seam 38mm'}</span>
                <span>·</span>
                <span className="truncate">{activeQuote.material || 'MagnaFlow®'}</span>
                <span>·</span>
                <span className="font-mono tabular-nums">{activeQuote.roofAreaM2 || 0} m²</span>
                <span>·</span>
                <button
                  type="button"
                  onClick={() => setIsComplianceAuditorOpen(true)}
                  className="inline-flex min-h-11 items-center font-mono tabular-nums text-cobalt hover:text-cobalt-hover underline underline-offset-2 cursor-pointer md:min-h-0"
                  title="Inspect NZBC E2/AS1 Code & Durability Audit"
                >
                  NZBC audit {liveAuditResult.overallScore}%
                </button>
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px]">
                <span className="font-semibold text-ink-2">Client link</span>
                {activeQuote.clientToken ? (
                  <>
                    <span
                      className={`inline-flex items-center gap-1 font-semibold ${
                        activeQuote.status === 'accepted'
                          ? 'text-ink-2'
                          : isQuoteExpired(activeQuote)
                            ? 'text-danger'
                            : 'text-success'
                      }`}
                    >
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          activeQuote.status === 'accepted'
                            ? 'bg-ink-2'
                            : isQuoteExpired(activeQuote)
                              ? 'bg-danger'
                              : 'bg-success'
                        }`}
                      />
                      {activeQuote.status === 'accepted'
                        ? 'Locked'
                        : isQuoteExpired(activeQuote)
                          ? 'Expired'
                          : 'Active'}
                    </span>
                    <span className="text-muted">·</span>
                    <span className="text-muted">
                      {activeQuote.status === 'accepted'
                        ? `Accepted ${formatDate(activeQuote.signedAt || activeQuote.issueDate || '')}`
                        : `Valid until ${formatDate(activeQuote.validUntil || activeQuote.expiresAt || '')}`}
                    </span>
                  </>
                ) : (
                  <span className="text-muted">Not issued</span>
                )}
              </div>
              {showVersionPanel && (
                <div
                  data-testid="quote-version-status"
                  className="mt-2 rounded-lg border border-line bg-raised/70 px-2.5 py-2 text-[11px] text-ink-2 space-y-1"
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <span>
                      <span className="font-semibold">Live customer link:</span>{' '}
                      {liveVersionNumber
                        ? formatQuoteVersion(liveVersionNumber)
                        : 'Not issued'}
                      {liveLinkRecord?.publishedAt
                        ? ` · sent ${formatDate(liveLinkRecord.publishedAt.slice(0, 10))}`
                        : ''}
                    </span>
                    <span>
                      <span className="font-semibold">Customer last saw:</span>{' '}
                      {latestViewedLink
                        ? `${formatQuoteVersion(latestViewedLink.version)} · opened ${formatDate(
                            (latestViewedLink.viewedAt || '').slice(0, 10)
                          )}`
                        : 'Not opened yet'}
                    </span>
                  </div>
                  {activeQuote.status === 'draft' && liveVersionNumber ? (
                    <div className="font-semibold text-warning">
                      Draft {formatQuoteVersion(activeQuote.version || 1)}. The customer still sees{' '}
                      {formatQuoteVersion(liveVersionNumber)} until you send this draft.
                    </div>
                  ) : null}
                </div>
              )}
              {showFollowUpSettings && (
                <div
                  data-testid="quote-follow-up-panel"
                  className="mt-2 rounded-lg border border-line bg-raised/70 px-2.5 py-2 text-[11px] text-ink-2 space-y-1.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-ink">Client follow-up clock</span>
                    <span
                      className={`font-semibold ${
                        activeFollowUp.needsFollowUp ? 'text-warning' : 'text-ink-2'
                      }`}
                    >
                      {activeQuote.status === 'draft'
                        ? 'Starts when sent'
                        : activeFollowUp.needsFollowUp
                          ? activeFollowUp.dueToday
                            ? 'Follow-up due today'
                            : `Quiet ${activeFollowUp.daysOverdue}d · follow up now`
                          : activeFollowUp.dueDate
                            ? `Follow-up due ${formatDate(activeFollowUp.dueDate)}`
                            : 'No follow-up date'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                    <label className="inline-flex items-center gap-1.5">
                      <span>Remind after</span>
                      <input
                        type="number"
                        min={1}
                        max={60}
                        value={normalizeFollowUpDays(
                          activeQuote.followUpDays,
                          getCrmFollowUpDays(companySettings)
                        )}
                        onChange={(e) =>
                          handleFollowUpSettings({ followUpDays: Number(e.target.value) })
                        }
                        aria-label="Follow-up days after sending"
                        className="h-8 w-14 rounded-md border border-line bg-surface px-2 text-ink tabular-nums focus:outline-none focus:border-cobalt"
                      />
                      <span>days</span>
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <span>Owner</span>
                      <input
                        type="text"
                        value={activeQuote.followUpOwner || ''}
                        onChange={(e) =>
                          handleFollowUpSettings({ followUpOwner: e.target.value })
                        }
                        placeholder="Archtech team"
                        aria-label="Follow-up owner"
                        className="h-8 w-32 rounded-md border border-line bg-surface px-2 text-ink focus:outline-none focus:border-cobalt"
                      />
                    </label>
                    <label className="inline-flex items-center gap-1.5">
                      <span>Next</span>
                      <input
                        type="text"
                        value={activeQuote.nextAction || ''}
                        onChange={(e) =>
                          handleFollowUpSettings({ nextAction: e.target.value })
                        }
                        placeholder="Gentle reminder"
                        aria-label="Follow-up next action"
                        className="h-8 w-36 rounded-md border border-line bg-surface px-2 text-ink focus:outline-none focus:border-cobalt"
                      />
                    </label>
                  </div>
                  {activeQuote.lastContactAt && (
                    <div className="text-muted">
                      Last contact {formatDate(activeQuote.lastContactAt.slice(0, 10))}
                      {activeQuote.lastContactNote ? ` · ${activeQuote.lastContactNote}` : ''}
                      {getQuoteFollowUpDueDate(activeQuote)
                        ? ` · next ${formatDate(getQuoteFollowUpDueDate(activeQuote)!)}`
                        : ''}
                    </div>
                  )}
                </div>
              )}
              {quoteReplies.length > 0 && (
                <div
                  data-testid="client-replies-panel"
                  className="mt-2 rounded-lg border border-amber-500/40 bg-amber-950/25 px-2.5 py-2 text-[11px] text-ink-2 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-ink">
                      Client replies ({quoteReplies.length})
                    </span>
                    <span className="text-muted">Saved on server</span>
                  </div>
                  {quoteReplies.map((reply) => (
                    <div
                      key={reply.id}
                      className="rounded-md border border-line bg-surface/80 px-2 py-1.5 space-y-1"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[10px] text-muted">
                        <span className="font-semibold text-ink">
                          {replyKindLabel[reply.kind] || 'Reply'}
                        </span>
                        <span>
                          Version {reply.version}.0 ·{' '}
                          {formatDate(reply.createdAt.slice(0, 10))}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap text-ink">{reply.message}</p>
                      {reply.photoDataUrl && (
                        <img
                          src={reply.photoDataUrl}
                          alt={reply.photoName || 'Client photo'}
                          className="max-h-32 rounded-md border border-line object-cover"
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button type="button" onClick={() => setViewMode('client_portal')} className={btn}>
                <Eye className="w-3.5 h-3.5" />
                <span>Preview</span>
              </button>

              {activeQuote.status !== 'accepted' && (
                <button type="button" onClick={() => setIsSystemKitOpen(true)} className={btn}>
                  <Layers className="w-3.5 h-3.5" />
                  <span>System kit</span>
                </button>
              )}

              {activeQuote.status === 'draft' ? (
                <button
                  type="button"
                  onClick={handleIssueAndSend}
                  className={rows.length === 0 ? btn : btnPrimary}
                  title="Issue this version, replace the older link, and copy the secure client portal link"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Send quote</span>
                </button>
              ) : ['sent', 'viewed', 'viewed_by_client', 'expired'].includes(
                  activeQuote.status
                ) ? (
                <button
                  type="button"
                  onClick={() => setIsNewVersionModalOpen(true)}
                  className={btn}
                  title="Create a draft next version. The live link stays on the current version until you send the draft."
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New version</span>
                </button>
              ) : null}

              {/* Consolidated actions menu */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setIsQuoteActionsOpen(!isQuoteActionsOpen)}
                  className={btn}
                  aria-expanded={isQuoteActionsOpen}
                >
                  <span>Actions</span>
                  <ChevronDown className="w-3 h-3 text-muted" />
                </button>

                {isQuoteActionsOpen && (
                  <div
                    className="absolute right-0 top-full mt-1.5 w-64 bg-surface rounded-md border border-line-strong shadow-lg py-1 z-50 text-[12px] divide-y divide-line"
                    onClick={() => setIsQuoteActionsOpen(false)}
                  >
                    <div className="py-1">
                      <button type="button" onClick={handleSaveDraft} className="w-full text-left px-3 min-h-[44px] py-2 hover:bg-raised flex items-center gap-2 text-ink-2 cursor-pointer">
                        <Check className="w-3.5 h-3.5 text-muted" />
                        <span>Save draft</span>
                      </button>
                      <button type="button" onClick={() => setIsApexStudioModalOpen(true)} className="w-full text-left px-3 min-h-[44px] py-2 hover:bg-raised flex items-center gap-2 text-ink-2 cursor-pointer">
                        <Compass className="w-3.5 h-3.5 text-cobalt" />
                        <span>Open ExactRoofing Studio</span>
                      </button>
                      <button type="button" onClick={() => setIsSmartTakeoffModalOpen(true)} className="w-full text-left px-3 min-h-[44px] py-2 hover:bg-raised flex items-center gap-2 text-ink-2 cursor-pointer">
                        <Sparkles className="w-3.5 h-3.5 text-muted" />
                        <span>Smart Scope Takeoff</span>
                      </button>
                      {onOpenClientPortalQuote && (
                        <button
                          type="button"
                          onClick={() => onOpenClientPortalQuote(activeQuote.id, activeQuote.projectId)}
                          className="w-full text-left px-3 min-h-[44px] py-2 hover:bg-raised flex items-center gap-2 text-ink-2 cursor-pointer"
                        >
                          <ExternalLink className="w-3.5 h-3.5 text-muted" />
                          <span>Open Client Portal</span>
                        </button>
                      )}
                    </div>

                    <div className="py-1">
                      {['sent', 'viewed', 'viewed_by_client', 'expired'].includes(
                        activeQuote.status
                      ) && (
                        <button type="button" onClick={() => setIsNewVersionModalOpen(true)} className="w-full text-left px-3 min-h-[44px] py-2 hover:bg-raised flex items-center gap-2 text-ink-2 cursor-pointer">
                          <Plus className="w-3.5 h-3.5 text-cobalt" />
                          <span>New version (v{(activeQuote.version || 1) + 1})</span>
                        </button>
                      )}
                      <button type="button" onClick={() => setIsCompareModalOpen(true)} className="w-full text-left px-3 min-h-[44px] py-2 hover:bg-raised flex items-center gap-2 text-ink-2 cursor-pointer">
                        <GitCompare className="w-3.5 h-3.5 text-muted" />
                        <span>Compare versions</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleRecalculateCurrentMatrix}
                        disabled={!canApplyPriceMatrix(activeQuote)}
                        className="w-full text-left px-3 min-h-[44px] py-2 hover:bg-raised flex items-center gap-2 text-ink-2 cursor-pointer disabled:opacity-40"
                      >
                        <Calculator className="w-3.5 h-3.5 text-cobalt" />
                        <span>Update against price matrix</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setSwitchProfile(activeQuote.profile || 'Archtech Super Seam 38mm');
                          setSwitchMaterial(activeQuote.material || 'The Roofing Store MagnaFlow®');
                          setIsSwitchSpecModalOpen(true);
                        }}
                        className="w-full text-left px-3 min-h-[44px] py-2 hover:bg-raised flex items-center gap-2 text-ink-2 cursor-pointer"
                      >
                        <Sliders className="w-3.5 h-3.5 text-muted" />
                        <span>Switch profile / material</span>
                      </button>
                      <button type="button" onClick={handleCopyClientLink} className="w-full text-left px-3 min-h-[44px] py-2 hover:bg-raised flex items-center gap-2 text-ink-2 cursor-pointer">
                        <Copy className="w-3.5 h-3.5 text-muted" />
                        <span>Copy client proposal link</span>
                      </button>
                      {activeQuote.clientToken && activeQuote.status !== 'accepted' && (
                        <>
                          <button type="button" onClick={handleReissueClientLink} className="w-full text-left px-3 min-h-[44px] py-2 hover:bg-raised flex items-center gap-2 text-ink-2 cursor-pointer">
                            <RotateCcw className="w-3.5 h-3.5 text-cobalt" />
                            <span>Reissue client link</span>
                          </button>
                          <button type="button" onClick={handleRevokeClientLink} className="w-full text-left px-3 min-h-[44px] py-2 hover:bg-raised flex items-center gap-2 text-danger cursor-pointer">
                            <Lock className="w-3.5 h-3.5" />
                            <span>Revoke client link</span>
                          </button>
                        </>
                      )}
                    </div>

                    {activeQuote.status !== 'accepted' && (
                      <div className="py-1">
                        <button
                          type="button"
                          onClick={() => {
                            setSignerNameInput(activeQuote.clientName || 'Client Authoriser');
                            setIsAcceptModalOpen(true);
                          }}
                          className="w-full text-left px-3 py-2 hover:bg-success-tint flex items-center gap-2 text-success cursor-pointer font-medium"
                        >
                          <CheckCircle className="w-3.5 h-3.5" />
                          <span>Mark as accepted (lock)</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeclineReasonInput('Client requested scope revision');
                            setIsDeclineModalOpen(true);
                          }}
                          className="w-full text-left px-3 py-2 hover:bg-danger-tint flex items-center gap-2 text-danger cursor-pointer"
                        >
                          <AlertCircle className="w-3.5 h-3.5" />
                          <span>Mark as declined</span>
                        </button>
                      </div>
                    )}

                    <div className="py-1">
                      <button type="button" onClick={() => setIsOneDriveModalOpen(true)} className="w-full text-left px-3 min-h-[44px] py-2 hover:bg-raised flex items-center gap-2 text-ink-2 cursor-pointer">
                        <Cloud className="w-3.5 h-3.5 text-cobalt" />
                        <span>OneDrive cloud folders</span>
                      </button>
                      <button type="button" onClick={handleExportExcel} className="w-full text-left px-3 min-h-[44px] py-2 hover:bg-raised flex items-center gap-2 text-ink-2 cursor-pointer">
                        <Download className="w-3.5 h-3.5 text-success" />
                        <span>Export to Excel (.CSV)</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Supplier branch drives freight and lead time for this quote */}
        <div className="flex flex-wrap items-center gap-2 px-4 sm:px-5 py-2.5 border-t border-line text-[12px]">
          <span className="font-semibold text-ink-2">Supplier branch</span>
          <select
            aria-label="Quote supplier branch"
            value={activeQuote.supplierBranch || ''}
            onChange={(e) => applyBranchFreight(e.target.value)}
            className="bg-raised border border-line text-ink rounded-md px-2.5 min-h-11 md:h-8 text-[12px] font-medium focus:outline-none focus:border-cobalt cursor-pointer max-w-[260px]"
          >
            <option value="">Manual freight rows</option>
            {getSupplierBranchNames(companySettings).map((branchName) => (
              <option key={branchName} value={branchName}>
                {branchName}
              </option>
            ))}
          </select>
          {activeQuote.supplierBranch && (
            <button
              type="button"
              onClick={() => applyBranchFreight(activeQuote.supplierBranch || '')}
              className="px-2 h-8 rounded-md text-[11px] font-semibold text-ink-2 bg-raised border border-line hover:bg-sunken cursor-pointer"
              title="Recalculate freight against the current goods value"
            >
              Refresh freight
            </button>
          )}
          {activeSupplierBranch && (
            <span className="text-muted font-mono tabular-nums">
              {formatBranchLead(activeSupplierBranch.branch)} lead ·{' '}
              {activeQuote.freightTotalNZD
                ? `Freight ${formatNZD(activeQuote.freightTotalNZD)}`
                : 'Free freight'}
            </span>
          )}
        </div>
      </div>

      {viewMode === 'summary' && (
        <div className="space-y-4">
          {/* Facts first */}
          <div className={`grid grid-cols-1 ${canSeeCosts ? 'sm:grid-cols-3' : 'sm:grid-cols-2'} bg-surface border border-line rounded-md`}>
            <div className="p-4 border-b sm:border-b-0 sm:border-r border-line">
              <span className={micro}>Total incl. GST</span>
              <div className="font-mono tabular-nums text-[32px] leading-[36px] font-medium tracking-tight text-ink mt-1">
                {formatNZD(totalNZD)}
              </div>
              <div className="text-[12px] text-muted font-mono tabular-nums mt-1">
                Excl. {formatNZD(subtotalNZD)} · GST {formatNZD(gstNZD)}
              </div>
            </div>
            {canSeeCosts && (
            <div className="p-4 border-b sm:border-b-0 sm:border-r border-line">
              <span className={micro}>Gross profit</span>
              <div className="flex items-baseline gap-2 mt-1">
                <span className="font-mono tabular-nums text-[24px] leading-[30px] font-semibold text-ink">
                  {formatNZD(grossProfitNZD)}
                </span>
                <span className="font-mono tabular-nums text-[13px] font-semibold text-ink-2">
                  {grossMarginPercent}%
                </span>
              </div>
              <div className="text-[12px] text-muted font-mono tabular-nums mt-1">
                Cost {formatNZD(costTotalNZD)} · Markup {overallMarkupPercent}%
              </div>
            </div>
            )}
            <div className="p-4">
              <span className={micro}>Status</span>
              <div className="text-[14px] font-semibold text-ink mt-1.5">
                {effectiveQuoteStatus === 'accepted'
                  ? `Accepted ${formatDate(activeQuote.signedAt || activeQuote.issueDate || '')}`
                  : `${quoteStatusLabel} ${formatDate(activeQuote.issueDate || '')}`}
              </div>
              <div className="text-[12px] text-muted mt-1">
                {activeQuote.validUntil || activeQuote.expiresAt
                  ? `Valid until ${formatDate(activeQuote.validUntil || activeQuote.expiresAt || '')}`
                  : 'No validity date set'}
              </div>
            </div>
          </div>

          {modelChanged && (
            <div className="p-3 bg-warning-tint border border-warning/30 rounded-md text-[12px] flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-warning">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>
                  <strong>Roof model changed</strong> after this quote was built. Review the takeoff lines before you send it.
                </span>
              </div>
              <button
                type="button"
                onClick={() => setIsApexStudioModalOpen(true)}
                className="h-8 px-2.5 rounded-md border border-warning/40 bg-surface text-[11px] font-semibold text-warning hover:bg-warning-tint cursor-pointer"
              >
                Review takeoff
              </button>
            </div>
          )}

          {/* Locked and expired notices */}
          {activeQuote.status === 'accepted' && (
            <div className="p-3 bg-success-tint border border-[#b7e4c7] rounded-md text-success text-[12px] space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="flex items-start gap-2 flex-1">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    <strong>Locked:</strong> accepted on {formatDate(activeQuote.signedAt || activeQuote.issueDate || '')} by {activeQuote.acceptedBy?.name || activeQuote.clientSignature || activeQuote.clientName}. Contract total {formatNZD(activeQuote.totalNZD)}.
                  </span>
                </div>
                {acceptedQuoteProject && onUpdateProject && (
                  <div className="flex flex-wrap gap-1.5 shrink-0 self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => setShowQuoteVariations((open) => !open)}
                      className="inline-flex min-h-11 items-center rounded-lg border border-success/40 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-success cursor-pointer md:min-h-0"
                    >
                      {showQuoteVariations ? 'Hide variations' : 'Raise variation'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowQuoteSalesOrders((open) => !open)}
                      className="inline-flex min-h-11 items-center rounded-lg border border-success/40 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-success cursor-pointer md:min-h-0"
                    >
                      {showQuoteSalesOrders ? 'Hide sales orders' : 'Raise sales order'}
                    </button>
                  </div>
                )}
              </div>
              {quoteVariationSummary.records.length > 0 && (
                <div className="rounded-lg border border-[#b7e4c7] bg-white/70 p-2.5 text-slate-800 space-y-1.5" data-testid="quote-approved-variations">
                  <div className="flex flex-wrap items-center justify-between gap-1 text-[11px] font-semibold text-success">
                    <span>Client-approved variations ({quoteVariationSummary.records.length})</span>
                    <span className="font-mono tabular-nums">
                      +{formatNZD(quoteVariationsTotal)} inc GST · revised contract {formatNZD(activeQuote.totalNZD + quoteVariationsTotal)}
                    </span>
                  </div>
                  {quoteVariationSummary.records.flatMap((variation) =>
                    (variation.lines || []).map((line) => (
                      <div key={`${variation.id}-${line.id}`} className="flex items-start justify-between gap-2 text-[11px]">
                        <span className="min-w-0 break-words">
                          <span className="font-mono text-[10px] text-slate-500 mr-1">
                            {variationLabel(variation)}
                          </span>
                          {line.kind === 'remove' ? 'Remove: ' : 'Add: '}
                          {line.description}
                        </span>
                        <span className="font-mono tabular-nums shrink-0">{formatNZD(line.totalNZD)} ex GST</span>
                      </div>
                    ))
                  )}
                  {quoteVariationSummary.records.every((variation) => (variation.lines || []).length === 0) && (
                    <div className="text-[11px] text-slate-600">
                      Approved older variations add {formatNZD(quoteVariationSummary.totals.subtotalExGst)} ex GST.
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {activeQuote.status === 'accepted' && showQuoteVariations && acceptedQuoteProject && onUpdateProject && (
            <div className="rounded-lg border border-slate-200 bg-white p-3 mt-3">
              <VariationsPanel
                project={acceptedQuoteProject}
                linkedQuote={activeQuote}
                onUpdateProject={onUpdateProject}
              />
            </div>
          )}

          {activeQuote.status === 'accepted' && showQuoteSalesOrders && acceptedQuoteProject && onUpdateProject && (
            <div className="rounded-lg border border-slate-200 bg-white p-3 mt-3">
              <SalesOrdersPanel
                project={acceptedQuoteProject}
                linkedQuote={activeQuote}
                onUpdateProject={onUpdateProject}
              />
            </div>
          )}

          {(activeQuote.status === 'expired' || isQuoteExpired(activeQuote)) && activeQuote.status !== 'accepted' && (
            <div className="p-3 bg-danger-tint border border-[#fecdca] rounded-md text-danger text-[12px] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>
                  <strong>Validity expired:</strong> issued {formatDate(activeQuote.issueDate || '')}. Refresh pricing to issue the next version.
                </span>
              </div>
              <button
                type="button"
                onClick={handleRecalculateCurrentMatrix}
                className="px-2.5 h-8 bg-danger text-white rounded-md font-semibold text-[11px] shrink-0 cursor-pointer"
              >
                Refresh pricing
              </button>
            </div>
          )}

          {copiedToast && (
            <div className="p-2.5 bg-success-tint border border-[#b7e4c7] rounded-md text-[12px] text-success font-medium flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Copied complete spreadsheet matrix to clipboard! You can now paste directly into Microsoft Excel or Google Sheets.</span>
            </div>
          )}

          {takeoffToast && (
            <div className="p-2.5 bg-cobalt-tint border border-[#c6ddee] rounded-md text-[12px] text-ink-2 font-medium flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-cobalt shrink-0" />
                <span>{takeoffToast}</span>
              </div>
              <button type="button" onClick={() => setTakeoffToast(null)} className="text-cobalt hover:text-cobalt-hover font-bold px-1 cursor-pointer">
                ✕
              </button>
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_300px] gap-4 items-start">
            <div className="space-y-4 min-w-0">
              {/* Scope packages */}
              <section className="bg-surface border border-line rounded-md">
                <div className="flex items-baseline justify-between gap-3 p-4 border-b border-line">
                  <div>
                    <h2 className="text-[16px] leading-[22px] font-semibold text-ink">Scope</h2>
                    <p className="text-[12px] text-muted mt-0.5 tabular-nums">
                      {sections.length} package{sections.length === 1 ? '' : 's'} · {rows.length} line item{rows.length === 1 ? '' : 's'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setViewMode('spreadsheet')}
                    className="inline-flex items-center gap-1.5 px-3 min-h-[44px] sm:min-h-0 sm:h-8 text-[12px] font-semibold text-ink bg-raised border border-line rounded-md hover:bg-sunken transition-colors cursor-pointer whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-muted" />
                    <span>Open editor</span>
                  </button>
                </div>

                {rows.length === 0 ? (
                  <div className="p-4 space-y-3">
                    <div>
                      <h3 className="text-[13px] font-semibold text-ink">Draft quote ready for {activeQuote.clientName}</h3>
                      <p className="text-[12px] text-muted mt-1 max-w-md">
                        No line items yet. Push a modelled BOM from ExactRoofing Studio, run Smart Scope Takeoff, or add lines in the editor.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button type="button" onClick={() => setIsApexStudioModalOpen(true)} className={btnPrimary}>
                        <Compass className="w-3.5 h-3.5" />
                        <span>Open ExactRoofing Studio</span>
                      </button>
                      <button type="button" onClick={() => setIsSmartTakeoffModalOpen(true)} className={btn}>
                        <Sparkles className="w-3.5 h-3.5 text-cobalt" />
                        <span>Smart Scope Takeoff</span>
                      </button>
                      <button type="button" onClick={() => setViewMode('spreadsheet')} className={btn}>
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add lines manually</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div>
                    {sections.map((section, sIdx) => {
                      const sectionRows = rows.filter((r) => r.sectionId === section.id);
                      const sectionSell = sectionRows.reduce((sum, r) => sum + (r.totalNZD || 0), 0);
                      const isAuto = autoSectionIds.has(section.id);
                      return (
                        <div
                          key={section.id}
                          className="grid grid-cols-[28px_minmax(0,1fr)_auto] sm:grid-cols-[28px_minmax(0,1fr)_auto_auto] items-center gap-3 min-h-[44px] px-4 py-2 border-t border-line first:border-t-0"
                        >
                          <span className="font-mono text-[12px] font-semibold text-muted">{String(sIdx + 1).padStart(2, '0')}</span>
                          <div className="min-w-0">
                            <div className="text-[13px] font-semibold text-ink leading-snug">{section.title}</div>
                            <div className="text-[12px] text-muted tabular-nums">
                              {sectionRows.length} line{sectionRows.length === 1 ? '' : 's'}
                              {section.totalM2 ? ` · ${section.totalM2} m²` : ''}
                              {section.defaultMaterial ? ` · ${section.defaultMaterial.replace(' (The Roofing Store)', '')}` : ''}
                            </div>
                          </div>
                          <span
                            className={`hidden sm:inline-flex items-center text-[11px] font-semibold uppercase tracking-[0.06em] rounded px-1.5 py-0.5 border ${
                              isAuto
                                ? 'text-cobalt bg-cobalt-tint border-[#c6ddee]'
                                : 'text-muted bg-raised border-line'
                            }`}
                          >
                            {isAuto ? 'auto' : 'manual'}
                          </span>
                          <span className="font-mono text-[13px] font-semibold text-ink tabular-nums text-right min-w-[76px]">
                            {formatNZD(sectionSell)}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="flex items-center justify-between gap-3 px-4 py-3 border-t border-line-strong bg-raised rounded-b-md">
                  <span className={micro}>Subtotal excl. GST</span>
                  <span className="font-mono text-[15px] font-semibold text-ink tabular-nums">{formatNZD(subtotalNZD)}</span>
                </div>
              </section>

              {/* Line items, collapsed until needed */}
              <details className="group bg-surface border border-line rounded-md">
                <summary className="list-none cursor-pointer flex items-center justify-between gap-3 px-4 py-3 min-h-[48px] [&::-webkit-details-marker]:hidden">
                  <div className="flex items-baseline gap-2 min-w-0">
                    <h2 className="text-[16px] leading-[22px] font-semibold text-ink">Line items</h2>
                    <span className="text-[12px] text-muted tabular-nums">{rows.length} lines · edit in place</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-mono text-[12px] text-ink-2 tabular-nums">{formatNZD(subtotalNZD)}</span>
                    <ChevronDown className="w-3.5 h-3.5 text-muted transition-transform group-open:rotate-180" />
                  </div>
                </summary>

                <div className="border-t border-line">
                  <div className="grid grid-cols-[minmax(0,1fr)_80px] sm:grid-cols-[minmax(0,1fr)_56px_64px_92px] gap-3 items-center h-8 px-4 bg-sunken">
                    <span className={micro}>Item</span>
                    <span className={`${micro} text-right hidden sm:block`}>Qty</span>
                    <span className={`${micro} text-right hidden sm:block`}>Unit</span>
                    <span className={`${micro} text-right`}>Line total</span>
                  </div>
                  {rows.length === 0 ? (
                    <p className="px-4 py-6 text-center text-[12px] text-muted">No line items yet.</p>
                  ) : (
                    rows.map((row) => (
                      <div
                        key={row.id}
                        className="grid grid-cols-[minmax(0,1fr)_80px] sm:grid-cols-[minmax(0,1fr)_56px_64px_92px] gap-3 items-center min-h-[40px] px-4 py-1.5 border-t border-line text-[12px]"
                      >
                        <span className="flex min-w-0 items-center gap-1.5">
                          <span className="text-ink-2 truncate" title={row.description}>{row.description}</span>
                          {row.autoFilled && (
                            <span
                              className="shrink-0 rounded border border-cobalt/20 bg-cobalt-tint px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-cobalt"
                              title={`From ${row.autoSource || 'takeoff'}`}
                            >
                              auto
                            </span>
                          )}
                          {row.noPrice && (
                            <span
                              className="shrink-0 rounded border border-warning/40 bg-warning-tint px-1 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-warning"
                              title={row.priceNote || 'No price in the shared price book'}
                            >
                              no price
                            </span>
                          )}
                        </span>
                        <span className="font-mono text-ink tabular-nums text-right hidden sm:block">{row.quantity}</span>
                        <span className="font-mono text-muted tabular-nums text-right hidden sm:block">{row.unit}</span>
                        <span className="font-mono text-ink font-semibold tabular-nums text-right">{formatNZD(row.totalNZD)}</span>
                      </div>
                    ))
                  )}
                  <div className="flex items-center justify-between gap-3 px-4 py-2.5 border-t border-line-strong bg-raised rounded-b-md text-[12px]">
                    <span className="text-muted">
                      {catalogue.lastUpdatedDate ? `Prices from Master Matrix · updated ${catalogue.lastUpdatedDate}` : 'Prices from Master Matrix'}
                    </span>
                    <span className="font-mono font-semibold text-ink tabular-nums">{rows.length} lines</span>
                  </div>
                </div>
              </details>
            </div>

            {/* Client and delivery */}
            <aside className="bg-surface border border-line rounded-md">
              <div className="px-4 py-3 border-b border-line">
                <h2 className="text-[14px] leading-[20px] font-semibold text-ink">Client &amp; delivery</h2>
              </div>
              <div className="p-4 space-y-3.5">
                <div>
                  <span className={micro}>Client</span>
                  <div className="text-[13px] font-semibold text-ink mt-0.5">{activeQuote.clientName}</div>
                  <div className="text-[12px] text-ink-2 font-mono break-words">
                    {[activeQuote.clientPhone, activeQuote.clientEmail].filter(Boolean).join(' · ') || 'No contact details'}
                  </div>
                </div>

                <div>
                  <span className={micro}>Site</span>
                  <div className="text-[13px] text-ink-2 mt-0.5">{activeQuote.siteAddress}</div>
                </div>

                <div>
                  <span className={micro}>Delivery</span>
                  <div className="text-[13px] text-ink-2 mt-0.5">
                    {activeQuote.supplierBranch || 'Manual freight rows'}
                  </div>
                  <div className="text-[12px] text-muted">
                    {activeSupplierBranch ? formatBranchLead(activeSupplierBranch.branch) : 'Lead time from supplier'}
                    {activeQuote.freightTotalNZD ? ` · Freight ${formatNZD(activeQuote.freightTotalNZD)}` : ''}
                  </div>
                </div>

                <div>
                  <span className={micro}>Files</span>
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    <button
                      type="button"
                      onClick={handleExportExcel}
                      className="text-[11px] font-semibold text-ink-2 bg-raised border border-line rounded px-2.5 min-h-[44px] sm:min-h-0 sm:h-7 hover:bg-sunken cursor-pointer"
                    >
                      Export CSV
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsOneDriveModalOpen(true)}
                      className="text-[11px] font-semibold text-ink-2 bg-raised border border-line rounded px-2.5 min-h-[44px] sm:min-h-0 sm:h-7 hover:bg-sunken cursor-pointer"
                    >
                      OneDrive
                    </button>
                  </div>
                </div>

                <div className="flex flex-col gap-2 pt-3.5 border-t border-line">
                  <button type="button" onClick={() => setViewMode('client_portal')} className={`${btn} w-full`}>
                    <Eye className="w-3.5 h-3.5 text-muted" />
                    <span>Preview proposal</span>
                  </button>
                  <button type="button" onClick={() => setIsApexStudioModalOpen(true)} className={`${btn} w-full`}>
                    <Compass className="w-3.5 h-3.5 text-cobalt" />
                    <span>Update model in Measure</span>
                  </button>
                </div>
              </div>
            </aside>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-muted">
            <span>Auto-priced lines carry an auto mark. Edit is allowed. Recalc is instant.</span>
            <span className="font-mono">
              LBP supervision: {companySettings.companyProfile.lbpSupervisorName} · {companySettings.companyProfile.lbpNumber}
            </span>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODE 1: EXCEL-GRADE SPREADSHEET MATRIX VIEW */}
      {/* ========================================================================= */}
      {viewMode === 'spreadsheet' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 bg-surface border border-line rounded-md px-3 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={() => setViewMode('summary')}
                className="inline-flex items-center gap-1.5 min-h-[44px] sm:min-h-0 sm:h-8 px-3 sm:px-2.5 rounded-md text-[12px] font-semibold text-ink bg-raised border border-line hover:bg-sunken transition-colors cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to quote</span>
              </button>
              <span className="text-[12px] font-mono text-muted tabular-nums truncate">
                {activeQuote.quoteNumber} · Full editor
              </span>
            </div>
            <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted tabular-nums">
              {sections.length} packages · {rows.length} lines
            </span>
          </div>

          <div className={`grid grid-cols-2 ${canSeeCosts ? 'sm:grid-cols-4' : 'sm:grid-cols-2'} bg-surface border border-line rounded-md text-[12px] divide-y sm:divide-y-0 sm:divide-x divide-line`}>
            {canSeeCosts && (
            <div className="p-3">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted block">Wholesale cost</span>
              <span className="font-mono font-semibold text-ink tabular-nums mt-0.5 block">{formatNZD(costTotalNZD)}</span>
            </div>
            )}
            <div className="p-3">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted block">Subtotal excl. GST</span>
              <span className="font-mono font-semibold text-ink tabular-nums mt-0.5 block">{formatNZD(subtotalNZD)}</span>
            </div>
            {canSeeCosts && (
            <div className="p-3">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted block">Gross margin</span>
              <span className="font-mono font-semibold text-ink tabular-nums mt-0.5 block">{grossMarginPercent}%</span>
              <span className="text-[11px] text-muted font-mono block">Markup {overallMarkupPercent}%</span>
            </div>
            )}
            <div className="p-3">
              <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted block">Total incl. GST</span>
              <span className="font-mono font-semibold text-ink tabular-nums mt-0.5 block">{formatNZD(totalNZD)}</span>
              <span className="text-[11px] text-muted font-mono block">GST {formatNZD(gstNZD)}</span>
            </div>
          </div>

          {/* Spreadsheet Controls & Formula Bar */}
          <div className="bg-white rounded-lg border border-slate-200 p-3 shadow-2xs space-y-2.5">
            {/* Top Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={handleAddSection}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-cobalt hover:bg-cobalt-hover border border-cobalt rounded-md transition-colors cursor-pointer"
                  title="Add a new scope section (e.g. Roofing, Wall Cladding, Rainwater, Flashings)"
                >
                  <Plus className="w-3.5 h-3.5 text-white" />
                  <span>+ Add Scope Section</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsTakeoffModalOpen(true)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-sky-800 bg-sky-50 border border-sky-200 hover:bg-sky-100 rounded transition-colors cursor-pointer shadow-2xs"
                  title="Import ApexMap Roof BOM, field survey measures, or architectural drawing pins into quote matrix"
                >
                  <ArrowDownToLine className="w-3.5 h-3.5 text-sky-600" />
                  <span>Import Takeoff (BOM / Survey)</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsPasteModalOpen(true)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-ink-2 bg-raised border border-line hover:bg-sunken rounded-md transition-colors cursor-pointer"
                  title="Paste tab-separated rows from Excel directly into this quote"
                >
                  <FileUp className="w-3.5 h-3.5 text-indigo-600" />
                  <span>Paste from Excel</span>
                </button>

                <button
                  type="button"
                  onClick={handleCopyClipboard}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-ink-2 bg-raised border border-line hover:bg-sunken rounded-md transition-colors cursor-pointer"
                  title="Copy formatted table to paste into Excel"
                >
                  <Copy className="w-3.5 h-3.5 text-slate-500" />
                  <span>Copy for Excel</span>
                </button>

                <button
                  type="button"
                  onClick={handleExportExcel}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-white bg-cobalt hover:bg-cobalt-hover border border-cobalt rounded transition-colors cursor-pointer"
                  title="Download .CSV spreadsheet matrix for Microsoft Excel"
                >
                  <Download className="w-3.5 h-3.5 text-white" />
                  <span>Export to Excel (.CSV)</span>
                </button>
              </div>

              {/* Column Visibility Toggles & Batch Markup */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="flex flex-wrap items-center gap-2 sm:border-r sm:border-line sm:pr-3">
                  <span className="text-[11px] text-muted font-medium">Columns:</span>
                  {canSeeCosts && (
                  <label className="flex items-center gap-1 text-[11px] cursor-pointer text-ink-2 whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={showCostColumns}
                      onChange={(e) => setShowCostColumns(e.target.checked)}
                      className="rounded border-line-strong text-cobalt"
                    />
                    <span>Cost & Markup</span>
                  </label>
                  )}
                  <label className="flex items-center gap-1 text-[11px] cursor-pointer text-ink-2 whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={showWastageColumn}
                      onChange={(e) => setShowWastageColumn(e.target.checked)}
                      className="rounded border-line-strong text-cobalt"
                    />
                    <span>Wastage %</span>
                  </label>
                  <label className="flex items-center gap-1 text-[11px] cursor-pointer text-ink-2 whitespace-nowrap">
                    <input
                      type="checkbox"
                      checked={showFormulaColumn}
                      onChange={(e) => setShowFormulaColumn(e.target.checked)}
                      className="rounded border-line-strong text-cobalt"
                    />
                    <span>Formulas</span>
                  </label>
                </div>

                {/* Quick Markup Preset */}
                <div className="flex items-center gap-1 text-[11px]">
                  <span className="text-muted font-mono">Batch Markup:</span>
                  {[15, 20, 25].map(pct => (
                    <button
                      key={pct}
                      type="button"
                      onClick={() => handleApplyGlobalMarkup(pct)}
                      className="px-2 py-0.5 rounded-md bg-raised border border-line hover:bg-sunken text-ink-2 font-mono cursor-pointer"
                    >
                      {pct}%
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Formula Bar (Excel fx bar) */}
            <div className="flex items-center gap-2 bg-sunken p-2 rounded-md border border-line text-xs">
              <div className="w-16 px-2 py-1 bg-surface border border-line-strong rounded font-mono font-bold text-ink-2 text-center shrink-0">
                {selectedCellInfo.cellLabel}
              </div>
              <div className="px-2 font-mono font-bold text-muted italic shrink-0">fx</div>
              <input
                type="text"
                placeholder="Enter mathematical formula (e.g. =285 * 34.50) or type cell value directly..."
                value={selectedCellInfo.value}
                onChange={(e) => {
                  setSelectedCellInfo(prev => ({ ...prev, value: e.target.value }));
                  if (selectedCellInfo.rowId && selectedCellInfo.colKey) {
                    handleCellChange(selectedCellInfo.rowId, selectedCellInfo.colKey as any, e.target.value);
                  }
                }}
                className="flex-1 px-3 py-1 bg-surface border border-line-strong rounded font-mono text-ink focus:outline-none focus:ring-1 focus:ring-cobalt"
              />
            </div>
          </div>

          {/* Excel Spreadsheet Table Sections */}
          <div className="space-y-4">
            {sections.map((section, sIdx) => {
              const sectionRows = rows.filter(r => r.sectionId === section.id);
              const sectionCost = sectionRows.reduce((sum, r) => sum + ((r.unitCostNZD || 0) * (r.quantity || 0) * (1 + (r.wastagePercent || 0) / 100)), 0);
              const sectionSell = sectionRows.reduce((sum, r) => sum + (r.totalNZD || 0), 0);
              const sectionMargin = sectionSell > 0 ? Math.round(((sectionSell - sectionCost) / sectionSell) * 1000) / 10 : 0;

              return (
                <div key={section.id} className={`bg-surface rounded-md border border-line shadow-2xs overflow-hidden border-l-4 ${section.colorTag}`}>
                  {/* Section Header */}
                  <div className="p-3 bg-raised border-b border-line space-y-2.5">
                    {/* Top Row: Title, Scope Area (m²), Cost, Subtotal */}
                    <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-bold text-muted text-xs">#{sIdx + 1}</span>
                        <input
                          type="text"
                          value={section.title}
                          onChange={(e) => {
                            const updated = sections.map(s => s.id === section.id ? { ...s, title: e.target.value } : s);
                            syncQuoteSpreadsheet(updated, rows);
                          }}
                          className="font-bold text-ink text-xs bg-transparent hover:bg-surface px-2 py-0.5 rounded-md border border-transparent hover:border-line-strong focus:bg-surface focus:border-ink-2 focus:outline-none w-full min-w-0 sm:w-80"
                        />
                        <span className="text-[11px] font-mono text-muted">({sectionRows.length} lines)</span>

                        {/* Scope Area (Total m²) Input */}
                        <div className="flex items-center gap-1.5 bg-surface px-2 py-1 rounded-md border border-line shadow-2xs ml-1">
                          <span className="text-[11px] font-bold text-muted uppercase tracking-wide">Scope Area:</span>
                          <input
                            type="number"
                            min="0"
                            step="1"
                            value={section.totalM2 ?? ''}
                            onChange={(e) => handleSectionFieldChange(section.id, 'totalM2', e.target.value === '' ? undefined : Number(e.target.value))}
                            placeholder="m²"
                            className="w-16 font-mono font-bold text-xs text-ink bg-sunken hover:bg-surface px-1.5 py-0.5 rounded border border-line focus:border-cobalt focus:bg-surface focus:outline-none text-right"
                            title="Total square metres for this scope package (defines client scope & calculates rates)"
                          />
                          <span className="text-ink-2 font-mono text-xs font-semibold">m²</span>
                          {section.totalM2 && section.totalM2 > 0 && (
                            <span className="text-[11px] font-mono text-cobalt bg-cobalt-tint border border-[#c6ddee] px-1.5 py-0.5 rounded font-semibold ml-0.5" title="Effective package rate per m²">
                              {formatNZD(sectionSell / section.totalM2)}/m²
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-3 text-xs">
                        <div className="flex items-center gap-2 font-mono">
                          {showCostColumns && (
                            <span className="text-muted text-[11px]">Cost: {formatNZD(sectionCost)}</span>
                          )}
                          <span className="font-bold text-ink">Subtotal: {formatNZD(sectionSell)}</span>
                          {showCostColumns && (
                            <span className="text-emerald-700 font-bold bg-emerald-50 px-1.5 py-0.5 rounded text-[11px]">
                              {sectionMargin}% Margin
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Bottom Row: Universal Material Cascade & Scoped Actions */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line text-xs">
                      {/* Left: Universal Material & Profile Specs */}
                      <div className="flex flex-wrap items-center gap-2">
                        {/* Universal Section Material */}
                        <div className="flex items-center gap-1.5 bg-surface px-2 py-1 rounded border border-line shadow-2xs">
                          <span className="text-[11px] font-bold text-muted uppercase tracking-wide">Universal Material:</span>
                          <select
                            value={section.defaultMaterial || activeQuote.material || 'The Roofing Store MagnaFlow®'}
                            onChange={(e) => handleSectionMaterialChange(section.id, e.target.value as CoilMaterial)}
                            className="text-xs font-semibold bg-transparent text-ink focus:outline-none cursor-pointer"
                            title="Selecting a material updates all lines in this section with automatic price recalculation"
                          >
                            {MODULAR_COIL_MATERIALS.map(m => (
                              <option key={m.material} value={m.material}>
                                {m.material.replace(' (The Roofing Store)', '')}
                              </option>
                            ))}
                          </select>
                        </div>

                        {/* If Roof or Wall Cladding, show Profile & Pan width selectors + Auto-calc Trays button */}
                        {(section.sectionType === 'roof' || section.sectionType === 'wall_cladding' || sIdx <= 1) && (
                          <>
                            <div className="flex items-center gap-1 bg-surface px-2 py-1 rounded border border-line shadow-2xs shrink-0">
                              <span className="text-[11px] font-bold text-muted uppercase">Profile:</span>
                              <select
                                value={section.defaultProfile || (section.sectionType === 'wall_cladding' ? 'Archtech Interlocking Panels' : 'Archtech Super Seam 38mm')}
                                onChange={(e) => handleSectionProfileChange(section.id, e.target.value as RoofingProfile)}
                                className="text-xs font-semibold bg-transparent text-ink-2 focus:outline-none cursor-pointer"
                              >
                                {MODULAR_TRAY_PROFILES.map(p => (
                                  <option key={p.profile} value={p.profile}>{p.profile}</option>
                                ))}
                              </select>
                            </div>

                            <div className="flex items-center gap-1 bg-surface px-2 py-1 rounded border border-line shadow-2xs shrink-0">
                              <span className="text-[11px] font-bold text-muted uppercase">Pan:</span>
                              <select
                                value={section.defaultPanSizeMm || (section.sectionType === 'wall_cladding' ? 300 : 450)}
                                onChange={(e) => handleSectionPanSizeChange(section.id, Number(e.target.value))}
                                className="text-xs font-mono font-medium bg-transparent text-ink-2 focus:outline-none cursor-pointer"
                              >
                                <option value={300}>300mm Pan</option>
                                <option value={350}>350mm Pan</option>
                                <option value={400}>400mm Pan</option>
                                <option value={450}>450mm Pan</option>
                                <option value={500}>500mm Pan</option>
                                <option value={530}>530mm Pan</option>
                              </select>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleCalculateTrayLmFromM2(section.id)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-sky-800 bg-sky-50 hover:bg-sky-100 border border-sky-300 rounded transition-colors cursor-pointer shadow-2xs"
                              title="Calculate required lineal metres from section Scope Area (m²) and pan width"
                            >
                              <span>📐 Calc Trays (lm)</span>
                            </button>
                          </>
                        )}
                      </div>

                      {/* Right: Scoped Deliberate Add Buttons */}
                      <div className="flex flex-wrap items-center gap-1.5">
                        {(section.sectionType === 'roof' || (!section.sectionType && sIdx === 0)) && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleAddTrayLine(section.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-sky-800 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded transition-colors cursor-pointer"
                              title="Add roll-formed standing seam tray line to this roof package"
                            >
                              <Plus className="w-3 h-3 text-sky-600" />
                              <span>+ Roof Tray</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAddFlashingLine(section.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded transition-colors cursor-pointer"
                              title="Add custom folded flashing to this roof package"
                            >
                              <Plus className="w-3 h-3 text-amber-600" />
                              <span>+ Flashing</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAddAccessoryLine(section.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-purple-800 bg-purple-50 hover:bg-purple-100 border border-purple-200 rounded transition-colors cursor-pointer"
                              title="Add fixing clip or accessory"
                            >
                              <Plus className="w-3 h-3 text-purple-600" />
                              <span>+ Hardware</span>
                            </button>
                          </>
                        )}

                        {(section.sectionType === 'wall_cladding' || (!section.sectionType && sIdx === 1)) && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleAddTrayLine(section.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-sky-800 bg-sky-50 hover:bg-sky-100 border border-sky-200 rounded transition-colors cursor-pointer"
                              title="Add interlocking cladding panel to this wall package"
                            >
                              <Plus className="w-3 h-3 text-sky-600" />
                              <span>+ Cladding Panel</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAddFlashingLine(section.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded transition-colors cursor-pointer"
                              title="Add head or jamb flashing to this wall package"
                            >
                              <Plus className="w-3 h-3 text-amber-600" />
                              <span>+ Head/Jamb Flashing</span>
                            </button>
                          </>
                        )}

                        {(section.sectionType === 'rainwater' || (!section.sectionType && sIdx === 3)) && (
                          <>
                            <button
                              type="button"
                              onClick={() => handleAddRainwaterLine(section.id, 'RW-SP-150HR')}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded transition-colors cursor-pointer"
                              title="Add 150mm half-round continuous spouting line"
                            >
                              <Plus className="w-3 h-3 text-teal-600" />
                              <span>+ 150 Spouting</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAddRainwaterLine(section.id, 'RW-DP-100R')}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded transition-colors cursor-pointer"
                              title="Add 100mm round downpipes"
                            >
                              <Plus className="w-3 h-3 text-teal-600" />
                              <span>+ Downpipe</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleAddRainwaterLine(section.id, 'RW-RH-BOX')}
                              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-teal-800 bg-teal-50 hover:bg-teal-100 border border-teal-200 rounded transition-colors cursor-pointer"
                              title="Add box rainhead"
                            >
                              <Plus className="w-3 h-3 text-teal-600" />
                              <span>+ Rainhead</span>
                            </button>
                          </>
                        )}

                        {(section.sectionType === 'flashings' || (!section.sectionType && sIdx === 2)) && (
                          <button
                            type="button"
                            onClick={() => handleAddFlashingLine(section.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 rounded transition-colors cursor-pointer"
                            title="Add custom folded flashing"
                          >
                            <Plus className="w-3 h-3 text-amber-600" />
                            <span>+ Custom Flashing</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleAddRowToSection(section.id)}
                          className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-ink-2 bg-raised hover:bg-sunken border border-line rounded-md transition-colors cursor-pointer"
                          title="Add a custom item row to this section"
                        >
                          <Plus className="w-3 h-3 text-muted" />
                          <span>+ Add Line</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Matrix Spreadsheet Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[1120px] divide-y divide-slate-200 text-left text-xs font-mono">
                      <thead className="bg-sunken text-muted font-bold uppercase text-[11px]">
                        <tr>
                          <th className="py-2 px-2.5 w-10 text-center">#</th>
                          <th className="py-2 px-2 w-24">Item Code</th>
                          <th className="py-2 px-3 min-w-[260px] font-sans">Scope Description / Spec</th>
                          <th className="py-2 px-2.5 w-28">Category</th>
                          <th className="py-2 px-2 w-20 text-right">Qty</th>
                          <th className="py-2 px-2 w-16">Unit</th>
                          {showWastageColumn && <th className="py-2 px-2 w-16 text-right">Waste %</th>}
                          {showCostColumns && <th className="py-2 px-2 w-24 text-right">Unit Cost</th>}
                          {showCostColumns && <th className="py-2 px-2 w-20 text-right">Markup %</th>}
                          <th className="py-2 px-2 w-24 text-right">Sell Rate</th>
                          <th className="py-2 px-3 w-28 text-right bg-sunken font-bold">Line Total</th>
                          {showFormulaColumn && <th className="py-2 px-3 min-w-[200px]">Formula / Calc</th>}
                          <th className="py-2 px-2 w-10 text-center"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {sectionRows.map((row, rIdx) => {
                          const isTrayRow = row.matrixType === 'tray' || (row.sectionId === 'sec-1' && !row.matrixType) || row.category === 'Roofing Trays';
                          const isFlashingRow = row.matrixType === 'flashing' || (row.sectionId === 'sec-2' && !row.matrixType) || row.category === 'Flashings';
                          const isRainwaterRow = row.matrixType === 'rainwater' || row.category === 'Rainwater Goods';

                          return (
                          <tr key={row.id} className="hover:bg-sky-50/50 transition-colors group">
                            {/* Row Index */}
                            <td className="py-1 px-2.5 text-center text-muted text-[11px]">
                              {rIdx + 1}
                            </td>

                            {/* Item Code */}
                            <td className="py-1 px-2">
                              <div className="flex items-center gap-1">
                                <input
                                  type="text"
                                  value={row.itemCode || ''}
                                  onFocus={() => setSelectedCellInfo({ rowId: row.id, colKey: 'itemCode', cellLabel: `B${rIdx+1}`, value: row.itemCode || '' })}
                                  onChange={(e) => handleCellChange(row.id, 'itemCode', e.target.value)}
                                  className="w-full bg-transparent px-1.5 py-1 rounded hover:bg-slate-100 focus:bg-white focus:ring-1 focus:ring-sky-600 focus:outline-none text-slate-700 font-semibold text-[11px]"
                                />
                                {row.isMatrixItem && (
                                  <span className="text-[11px] font-mono text-cobalt bg-cobalt-tint border border-[#c6ddee] px-1 rounded uppercase shrink-0 font-bold" title="Dynamic Pricing Matrix item">
                                    DYN
                                  </span>
                                )}
                                {row.noPrice && (
                                  <span className="text-[10px] font-semibold text-warning bg-warning-tint border border-warning/40 px-1 rounded shrink-0" title={row.priceNote || 'No price in the shared price book'}>
                                    no price
                                  </span>
                                )}
                              </div>
                            </td>

                            {/* Description / Dynamic Matrix Selectors */}
                            <td className="py-1.5 px-3 font-sans">
                              {isTrayRow ? (
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {/* Profile */}
                                    <select
                                      value={row.profile || section.defaultProfile || activeQuote.profile || 'Archtech Super Seam 38mm'}
                                      onChange={(e) => handleMatrixVariableChange(row.id, 'profile', e.target.value)}
                                      className="text-[11px] font-semibold bg-white border border-slate-300 rounded px-1.5 py-0.5 text-slate-900 focus:ring-1 focus:ring-sky-500 cursor-pointer"
                                      title="Profile"
                                    >
                                      {MODULAR_TRAY_PROFILES.map(p => (
                                        <option key={p.profile} value={p.profile}>{p.profile}</option>
                                      ))}
                                    </select>

                                    {/* Material */}
                                    <select
                                      value={row.material || section.defaultMaterial || activeQuote.material || 'The Roofing Store MagnaFlow®'}
                                      onChange={(e) => handleMatrixVariableChange(row.id, 'material', e.target.value)}
                                      className="text-[11px] bg-white border border-slate-300 rounded px-1.5 py-0.5 text-slate-800 focus:ring-1 focus:ring-sky-500 cursor-pointer"
                                      title="Material"
                                    >
                                      {MODULAR_COIL_MATERIALS.map(m => (
                                        <option key={m.material} value={m.material}>{m.material.replace(' (The Roofing Store)', '')}</option>
                                      ))}
                                    </select>

                                    {/* Pan Size */}
                                    <select
                                      value={row.panSizeMm || section.defaultPanSizeMm || 450}
                                      onChange={(e) => handleMatrixVariableChange(row.id, 'panSizeMm', Number(e.target.value))}
                                      className="text-[11px] font-mono font-medium bg-white border border-slate-300 rounded px-1.5 py-0.5 text-slate-800 focus:ring-1 focus:ring-sky-500 cursor-pointer"
                                      title="Pan Width"
                                    >
                                      <option value={300}>300mm Pan</option>
                                      <option value={350}>350mm Pan</option>
                                      <option value={400}>400mm Pan</option>
                                      <option value={450}>450mm Pan (Std)</option>
                                      <option value={500}>500mm Pan</option>
                                      <option value={530}>530mm Pan</option>
                                    </select>
                                  </div>

                                  <input
                                    type="text"
                                    value={row.description}
                                    onFocus={() => setSelectedCellInfo({ rowId: row.id, colKey: 'description', cellLabel: `C${rIdx+1}`, value: row.description })}
                                    onChange={(e) => handleCellChange(row.id, 'description', e.target.value)}
                                    className="w-full bg-transparent px-1 py-0.5 rounded text-[11px] text-slate-500 hover:text-slate-800 hover:bg-slate-100 focus:bg-white focus:text-slate-900 focus:outline-none"
                                    placeholder="Specification note or description..."
                                  />
                                </div>
                              ) : isFlashingRow ? (
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {/* Flashing Type */}
                                    <select
                                      value={row.flashingType || 'Ridge Cap Vent'}
                                      onChange={(e) => handleMatrixVariableChange(row.id, 'flashingType', e.target.value)}
                                      className="text-[11px] font-semibold bg-white border border-slate-300 rounded px-1.5 py-0.5 text-slate-900 focus:ring-1 focus:ring-amber-500 cursor-pointer"
                                      title="Flashing Type"
                                    >
                                      {MODULAR_FLASHING_TYPES.map(ft => (
                                        <option key={ft.type} value={ft.type}>{ft.type}</option>
                                      ))}
                                    </select>

                                    {/* Material */}
                                    <select
                                      value={row.material || section.defaultMaterial || activeQuote.material || 'The Roofing Store MagnaFlow®'}
                                      onChange={(e) => handleMatrixVariableChange(row.id, 'material', e.target.value)}
                                      className="text-[11px] bg-white border border-slate-300 rounded px-1.5 py-0.5 text-slate-800 focus:ring-1 focus:ring-amber-500 cursor-pointer"
                                      title="Material"
                                    >
                                      {MODULAR_COIL_MATERIALS.map(m => (
                                        <option key={m.material} value={m.material}>{m.material.replace(' (The Roofing Store)', '')}</option>
                                      ))}
                                    </select>

                                    {/* Girth Tier */}
                                    <select
                                      value={row.girthTier || '301-450mm'}
                                      onChange={(e) => handleMatrixVariableChange(row.id, 'girthTier', e.target.value)}
                                      className="text-[11px] font-mono font-medium bg-white border border-slate-300 rounded px-1.5 py-0.5 text-slate-800 focus:ring-1 focus:ring-amber-500 cursor-pointer"
                                      title="Girth Band"
                                    >
                                      <option value="0-150mm">0-150mm</option>
                                      <option value="151-300mm">151-300mm</option>
                                      <option value="301-450mm">301-450mm</option>
                                      <option value="451-600mm">451-600mm</option>
                                      <option value="601-900mm">601-900mm</option>
                                      <option value="901-1200mm">901-1200mm</option>
                                    </select>
                                  </div>

                                  <input
                                    type="text"
                                    value={row.description}
                                    onFocus={() => setSelectedCellInfo({ rowId: row.id, colKey: 'description', cellLabel: `C${rIdx+1}`, value: row.description })}
                                    onChange={(e) => handleCellChange(row.id, 'description', e.target.value)}
                                    className="w-full bg-transparent px-1 py-0.5 rounded text-[11px] text-slate-500 hover:text-slate-800 hover:bg-slate-100 focus:bg-white focus:text-slate-900 focus:outline-none"
                                    placeholder="Specification note or description..."
                                  />
                                </div>
                              ) : isRainwaterRow ? (
                                <div className="space-y-1">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {/* Rainwater Product Selector */}
                                    <select
                                      value={row.rainwaterProfile || row.description || '150mm Half-Round Continuous Spouting'}
                                      onChange={(e) => handleMatrixVariableChange(row.id, 'rainwaterProfile', e.target.value)}
                                      className="text-[11px] font-semibold bg-white border border-slate-300 rounded px-1.5 py-0.5 text-slate-900 focus:ring-1 focus:ring-teal-500 cursor-pointer"
                                      title="Rainwater Profile / Product"
                                    >
                                      {MODULAR_RAINWATER_PRODUCTS.map(rw => (
                                        <option key={rw.code} value={rw.name}>{rw.name} ({rw.unit})</option>
                                      ))}
                                    </select>

                                    {/* Material */}
                                    <select
                                      value={row.material || section.defaultMaterial || activeQuote.material || 'The Roofing Store MagnaFlow®'}
                                      onChange={(e) => handleMatrixVariableChange(row.id, 'material', e.target.value)}
                                      className="text-[11px] bg-white border border-slate-300 rounded px-1.5 py-0.5 text-slate-800 focus:ring-1 focus:ring-teal-500 cursor-pointer"
                                      title="Material"
                                    >
                                      {MODULAR_COIL_MATERIALS.map(m => (
                                        <option key={m.material} value={m.material}>{m.material.replace(' (The Roofing Store)', '')}</option>
                                      ))}
                                    </select>
                                  </div>

                                  <input
                                    type="text"
                                    value={row.description}
                                    onFocus={() => setSelectedCellInfo({ rowId: row.id, colKey: 'description', cellLabel: `C${rIdx+1}`, value: row.description })}
                                    onChange={(e) => handleCellChange(row.id, 'description', e.target.value)}
                                    className="w-full bg-transparent px-1 py-0.5 rounded text-[11px] text-slate-500 hover:text-slate-800 hover:bg-slate-100 focus:bg-white focus:text-slate-900 focus:outline-none"
                                    placeholder="Specification note or description..."
                                  />
                                </div>
                              ) : (
                                <input
                                  type="text"
                                  value={row.description}
                                  onFocus={() => setSelectedCellInfo({ rowId: row.id, colKey: 'description', cellLabel: `C${rIdx+1}`, value: row.description })}
                                  onChange={(e) => handleCellChange(row.id, 'description', e.target.value)}
                                  className="w-full bg-transparent px-1.5 py-1 rounded hover:bg-slate-100 focus:bg-white focus:ring-1 focus:ring-sky-600 focus:outline-none text-slate-900 font-medium text-xs"
                                />
                              )}
                            </td>

                            {/* Category */}
                            <td className="py-1 px-2">
                              <input
                                type="text"
                                value={row.category || ''}
                                onFocus={() => setSelectedCellInfo({ rowId: row.id, colKey: 'category', cellLabel: `D${rIdx+1}`, value: row.category || '' })}
                                onChange={(e) => handleCellChange(row.id, 'category', e.target.value)}
                                className="w-full bg-transparent px-1.5 py-1 rounded hover:bg-slate-100 focus:bg-white focus:ring-1 focus:ring-sky-600 focus:outline-none text-slate-500 text-[11px]"
                              />
                            </td>

                            {/* Quantity */}
                            <td className="py-1 px-2">
                              <input
                                type="number"
                                step="any"
                                value={row.quantity}
                                onFocus={() => setSelectedCellInfo({ rowId: row.id, colKey: 'quantity', cellLabel: `E${rIdx+1}`, value: String(row.quantity) })}
                                onChange={(e) => handleCellChange(row.id, 'quantity', e.target.value)}
                                className="w-full bg-transparent px-1.5 py-1 rounded hover:bg-slate-100 focus:bg-white focus:ring-1 focus:ring-sky-600 focus:outline-none text-right font-bold text-slate-900 text-xs"
                              />
                            </td>

                            {/* Unit */}
                            <td className="py-1 px-2">
                              <select
                                value={row.unit}
                                onChange={(e) => handleCellChange(row.id, 'unit', e.target.value)}
                                className="w-full bg-transparent px-1 py-1 rounded hover:bg-slate-100 focus:bg-white focus:ring-1 focus:ring-sky-600 focus:outline-none text-slate-700 text-xs"
                              >
                                <option value="lm">lm</option>
                                <option value="m2">m²</option>
                                <option value="ea">ea</option>
                                <option value="hrs">hrs</option>
                                <option value="rolls">rolls</option>
                                <option value="trip">trip</option>
                                <option value="sum">sum</option>
                                <option value="pack">pack</option>
                                <option value="kg">kg</option>
                              </select>
                            </td>

                            {/* Wastage % */}
                            {showWastageColumn && (
                              <td className="py-1 px-2 text-right">
                                <input
                                  type="number"
                                  min="0"
                                  max="50"
                                  value={row.wastagePercent || 0}
                                  onFocus={() => setSelectedCellInfo({ rowId: row.id, colKey: 'wastagePercent', cellLabel: `G${rIdx+1}`, value: String(row.wastagePercent || 0) })}
                                  onChange={(e) => handleCellChange(row.id, 'wastagePercent', e.target.value)}
                                  className="w-full bg-transparent px-1 py-1 rounded hover:bg-slate-100 focus:bg-white focus:ring-1 focus:ring-sky-600 focus:outline-none text-right text-slate-500 text-xs"
                                />
                              </td>
                            )}

                            {/* Unit Cost */}
                            {showCostColumns && (
                              <td className="py-1 px-2 text-right">
                                <input
                                  type="number"
                                  step="0.01"
                                  value={row.unitCostNZD || 0}
                                  onFocus={() => setSelectedCellInfo({ rowId: row.id, colKey: 'unitCostNZD', cellLabel: `H${rIdx+1}`, value: String(row.unitCostNZD || 0) })}
                                  onChange={(e) => handleCellChange(row.id, 'unitCostNZD', e.target.value)}
                                  className="w-full bg-transparent px-1.5 py-1 rounded hover:bg-slate-100 focus:bg-white focus:ring-1 focus:ring-sky-600 focus:outline-none text-right text-slate-600 text-xs"
                                />
                              </td>
                            )}

                            {/* Markup % */}
                            {showCostColumns && (
                              <td className="py-1 px-2 text-right">
                                <input
                                  type="number"
                                  step="0.5"
                                  value={row.markupPercent || 0}
                                  onFocus={() => setSelectedCellInfo({ rowId: row.id, colKey: 'markupPercent', cellLabel: `I${rIdx+1}`, value: String(row.markupPercent || 0) })}
                                  onChange={(e) => handleCellChange(row.id, 'markupPercent', e.target.value)}
                                  className="w-full bg-transparent px-1.5 py-1 rounded hover:bg-slate-100 focus:bg-white focus:ring-1 focus:ring-sky-600 focus:outline-none text-right text-slate-700 font-semibold text-xs"
                                />
                              </td>
                            )}

                            {/* Sell Rate */}
                            <td className="py-1 px-2 text-right">
                              <input
                                type="number"
                                step="0.01"
                                value={row.unitSellNZD || 0}
                                onFocus={() => setSelectedCellInfo({ rowId: row.id, colKey: 'unitSellNZD', cellLabel: `J${rIdx+1}`, value: String(row.unitSellNZD || 0) })}
                                onChange={(e) => handleCellChange(row.id, 'unitSellNZD', e.target.value)}
                                className="w-full bg-transparent px-1.5 py-1 rounded hover:bg-slate-100 focus:bg-white focus:ring-1 focus:ring-sky-600 focus:outline-none text-right font-bold text-slate-900 text-xs"
                              />
                            </td>

                            {/* Line Total */}
                            <td className="py-1 px-3 text-right bg-sunken font-bold text-ink text-xs">
                              {formatNZD(row.totalNZD)}
                            </td>

                            {/* Formula / Calc Notes */}
                            {showFormulaColumn && (
                              <td className="py-1 px-3">
                                <input
                                  type="text"
                                  placeholder="=Qty * Rate"
                                  value={row.formula || ''}
                                  onFocus={() => setSelectedCellInfo({ rowId: row.id, colKey: 'formula', cellLabel: `L${rIdx+1}`, value: row.formula || '' })}
                                  onChange={(e) => handleCellChange(row.id, 'formula', e.target.value)}
                                  className="w-full bg-transparent px-1.5 py-1 rounded hover:bg-slate-100 focus:bg-white focus:ring-1 focus:ring-sky-600 focus:outline-none text-slate-500 font-mono text-[11px]"
                                />
                              </td>
                            )}

                            {/* Delete Action */}
                            <td className="py-1 px-2 text-center">
                              <button
                                type="button"
                                onClick={() => handleDeleteRow(row.id)}
                                className="p-1 text-line-strong hover:text-danger rounded cursor-pointer transition-colors"
                                title="Delete line row"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                          );
                        })}

                        {sectionRows.length === 0 && (
                          <tr>
                            <td colSpan={13} className="py-4 text-center text-muted text-xs font-sans">
                              No line items in this section. Click "+ Add Row" above to insert.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* PASTE FROM EXCEL MODAL */}
      {isPasteModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-surface rounded-md border border-line shadow-2xl max-w-lg w-full p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b pb-2">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-sky-600" />
                <h4 className="font-bold text-ink text-sm">Paste Rows from Excel / CSV</h4>
              </div>
              <button onClick={() => setIsPasteModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-ink-2">
              Copy rows directly from your Microsoft Excel or Google Sheets workbook and paste them below:
            </p>

            <textarea
              rows={6}
              placeholder="e.g. Code [TAB] Description [TAB] Quantity [TAB] Unit [TAB] Cost [TAB] Sell"
              value={pastedText}
              onChange={(e) => setPastedText(e.target.value)}
              className="w-full p-2.5 font-mono text-xs border border-line-strong rounded-md bg-sunken text-ink focus:bg-surface focus:outline-none"
            />

            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsPasteModalOpen(false)}
                className="px-3 py-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleProcessPastedText}
                className="px-4 py-1.5 font-bold text-white bg-cobalt hover:bg-cobalt-hover rounded-md cursor-pointer transition-colors shadow-2xs"
              >
                Insert Rows into Matrix
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAKEOFF IMPORT MODAL (Onsite Survey & Flashing Pins) */}
      {isTakeoffModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-surface rounded-md border border-line shadow-2xl max-w-xl w-full p-5 space-y-4 text-xs">
            <div className="flex items-center justify-between border-b pb-2">
              <div className="flex items-center gap-2">
                <ArrowDownToLine className="w-4 h-4 text-sky-600" />
                <h4 className="font-bold text-ink text-sm">Import Takeoff into Estimating Matrix</h4>
              </div>
              <button 
                type="button"
                onClick={() => setIsTakeoffModalOpen(false)} 
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Project Picker (Locked when scoped to active job) */}
            {scopedProject ? (
              <div className="px-3 py-2 rounded-md bg-raised border border-line text-xs font-medium text-ink-2">
                Source Job: <span className="font-mono font-semibold">{scopedProject.projectNumber}</span> · {scopedProject.title}
              </div>
            ) : (
              <div>
                <label className="block font-medium text-slate-700 mb-1 text-[11px]">
                  Source Project / Job:
                </label>
                <select
                  value={selectedTakeoffProjectId}
                  onChange={(e) => setSelectedTakeoffProjectId(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded bg-white text-slate-900 font-medium text-xs focus:ring-1 focus:ring-sky-500 focus:outline-none"
                >
                  {projects.map((proj) => (
                    <option key={proj.id} value={proj.id}>
                      {proj.projectNumber} - {proj.title} ({proj.siteAddress})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Option A: Site Survey Measures */}
            <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
              {activeTakeoffProject?.siteSurveyRevisionStatus === 'revision unknown' && (
                <p className="text-[11px] font-semibold text-warning">
                  Revision unknown — survey records are still in the old job record. The table
                  backfill has not reached this job yet.
                </p>
              )}
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-bold text-slate-900">
                  <Ruler className="w-4 h-4 text-sky-600" />
                  <span>On-Site Survey Measurements</span>
                </div>
                {activeTakeoffProject?.siteSurvey?.lineItems?.length ? (
                  <span className="text-[11px] font-mono text-emerald-700 font-bold bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                    {activeTakeoffProject.siteSurvey.lineItems.length} lines measured ({activeTakeoffProject.siteSurvey.surveyNumber || 'SURV-01'})
                  </span>
                ) : (
                  <span className="text-[11px] font-mono text-slate-400">No survey record</span>
                )}
              </div>

              {activeTakeoffProject?.siteSurvey?.lineItems?.length ? (
                <>
                  <p className="text-slate-600 text-[11px]">
                    Import rafter pitch calculations ({activeTakeoffProject.siteSurvey.pitchDeg}° pitch) and true slope lineal measures recorded on site directly into Section 1 (Trays) and Section 2 (Flashings).
                  </p>
                  <div className="max-h-32 overflow-y-auto divide-y divide-slate-200 border border-slate-200 rounded bg-white text-[11px]">
                    {(activeTakeoffProject.siteSurvey.lineItems || []).map(item => (
                      <div key={item.id} className="p-1.5 flex items-center justify-between">
                        <span className="font-medium text-slate-800">{item.title || item.name || 'Measured Line'}</span>
                        <span className="font-mono font-bold text-slate-700">
                          {(((item.slopeLengthMm || item.measuredLengthMm || item.lengthMm || 0) / 1000) * (item.count || 1)).toFixed(1)} lm
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={handleImportSurveyTakeoff}
                      className="px-3 py-1.5 font-bold text-xs text-white bg-sky-700 hover:bg-sky-800 rounded cursor-pointer transition-colors shadow-2xs flex items-center gap-1.5"
                    >
                      <ArrowDownToLine className="w-3.5 h-3.5" />
                      <span>Import {(activeTakeoffProject.siteSurvey.lineItems || []).length} Survey Measures</span>
                    </button>
                  </div>
                </>
              ) : (
                <p className="text-[11px] text-slate-500 italic">
                  No site survey measurements recorded yet for this project. Open the On-Site Tool or Survey tab to record field dimensions.
                </p>
              )}
            </div>

            {/* Option B: CAD Drawing Pins */}
            <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-bold text-slate-900">
                  <Compass className="w-4 h-4 text-sky-600" />
                  <span>Architectural Drawing Flashing Pins</span>
                </div>
                {activeTakeoffProject?.flashingPins?.length ? (
                  <span className="text-[11px] font-mono text-sky-700 font-bold bg-sky-50 px-2 py-0.5 rounded border border-sky-200">
                    {activeTakeoffProject.flashingPins.length} pins placed
                  </span>
                ) : (
                  <span className="text-[11px] font-mono text-slate-400">No pins on plans</span>
                )}
              </div>

              {activeTakeoffProject?.flashingPins?.length ? (
                <>
                  <p className="text-slate-600 text-[11px]">
                    Import custom flashing profiles pinned onto Plan RC-01 drawings with pre-calculated girth tiers into Section 2 (Flashings).
                  </p>
                  <div className="max-h-28 overflow-y-auto divide-y divide-slate-200 border border-slate-200 rounded bg-white text-[11px]">
                    {activeTakeoffProject.flashingPins.map(pin => (
                      <div key={pin.id} className="p-1.5 flex items-center justify-between">
                        <div>
                          <span className="font-semibold text-slate-800">{pin.label}</span>
                          <span className="text-slate-500 ml-1">({pin.profileName})</span>
                        </div>
                        <span className="font-mono font-bold text-slate-700">
                          {(pin.lengthLm * (pin.quantity || 1)).toFixed(1)} lm ({pin.girthTier || '301-450mm'})
                        </span>
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-end pt-1">
                    <button
                      type="button"
                      onClick={handleImportFlashingPinsTakeoff}
                      className="px-3 py-1.5 font-bold text-xs text-white bg-cobalt hover:bg-cobalt-hover rounded-md cursor-pointer transition-colors shadow-2xs flex items-center gap-1.5"
                    >
                      <ArrowDownToLine className="w-3.5 h-3.5" />
                      <span>Import {activeTakeoffProject.flashingPins.length} Drawing Pins</span>
                    </button>
                  </div>
                </>
              ) : (
                <p className="text-[11px] text-slate-500 italic">
                  No flashing pins marked up on drawings for this project. Use the Plan Markup Tool to place flashing pins.
                </p>
              )}
            </div>

            {/* Option C: Saved ApexMap™ Roof BOM */}
            <div className="p-3 bg-emerald-50/70 rounded-lg border border-emerald-200 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-bold text-slate-900">
                  <Compass className="w-4 h-4 text-emerald-700" />
                  <span>Saved ApexMap™ Roof BOM &amp; Offcut Schedule</span>
                </div>
                {activeTakeoffProject?.roofPlanModel?.bom ? (
                  <span className="text-[11px] font-mono text-emerald-800 font-bold bg-emerald-100 px-2 py-0.5 rounded border border-emerald-300 tabular-nums">
                    {activeTakeoffProject.roofPlanModel.bom.totalRoofAreaM2} m² · {activeTakeoffProject.roofPlanModel.bom.totalSheetsCount} sheets
                  </span>
                ) : (
                  <span className="text-[11px] font-mono text-slate-500">No modeled roof saved</span>
                )}
              </div>

              {activeTakeoffProject?.roofPlanModel?.bom ? (
                <>
                  <p className="text-slate-600 text-[11px]">
                    Import ordered sheets ({(activeTakeoffProject.roofPlanModel.bom.totalOrderedLm ?? (activeTakeoffProject.roofPlanModel.bom as { totalSheetsLm?: number }).totalSheetsLm ?? 0).toFixed(1)} lm, {activeTakeoffProject.roofPlanModel.bom.wastePercent}% true waste, {activeTakeoffProject.roofPlanModel.bom.keptSpareCount ?? 0} spares kept), flashing runs ({activeTakeoffProject.roofPlanModel.bom.totalFlashingLm} lm), fixings, underlay &amp; labour straight into this quote.
                  </p>
                  <div className="flex flex-wrap justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setIsTakeoffModalOpen(false);
                        setIsApexStudioModalOpen(true);
                      }}
                      className="px-3 py-1.5 font-bold text-xs text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded cursor-pointer transition-colors"
                    >
                      Open in ApexMap™ Studio
                    </button>
                    <button
                      type="button"
                      onClick={handleImportSavedRoofBom}
                      className="px-3 py-1.5 font-bold text-xs text-white bg-emerald-700 hover:bg-emerald-800 rounded cursor-pointer transition-colors shadow-2xs flex items-center gap-1.5"
                    >
                      <ArrowDownToLine className="w-3.5 h-3.5" />
                      <span>Import Roof BOM</span>
                    </button>
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] text-slate-600">
                    Sketch this roof in ApexMap™ Studio to compute exact sheet lengths, offcuts, flashings, and hardware.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setIsTakeoffModalOpen(false);
                      setIsApexStudioModalOpen(true);
                    }}
                    className="shrink-0 px-3 py-1.5 font-bold text-xs text-white bg-emerald-700 hover:bg-emerald-800 rounded cursor-pointer transition-colors"
                  >
                    Launch Studio
                  </button>
                </div>
              )}
            </div>

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsTakeoffModalOpen(false)}
                className="px-3.5 py-1.5 text-xs text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MATRIX TOAST NOTIFICATION */}
      {matrixToast && (
        <div className={`p-3 rounded-md border text-[12px] flex items-center justify-between gap-2 ${
          matrixToast.type === 'success' 
            ? 'bg-success-tint border-[#b7e4c7] text-success font-medium' 
            : matrixToast.type === 'error'
            ? 'bg-danger-tint border-[#fecdca] text-danger font-medium'
            : 'bg-cobalt-tint border-[#c6ddee] text-ink-2 font-medium'
        }`}>
          <div className="flex items-center gap-2">
            {matrixToast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : matrixToast.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            ) : (
              <Check className="w-4 h-4 text-sky-600 shrink-0" />
            )}
            <span>{matrixToast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setMatrixToast(null)}
            className="text-slate-500 hover:text-slate-800 font-bold px-1"
          >
            ✕
          </button>
        </div>
      )}

      {/* MODAL: CREATE NEW VERSION */}
      {isNewVersionModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[11px] font-mono font-bold text-cobalt bg-cobalt-tint px-2 py-0.5 rounded border border-[#c6ddee] uppercase">
                  Immutability & Version Control
                </span>
                <h3 className="text-base font-bold text-slate-900 mt-1">
                  Create draft Version {(activeQuote.version || 1) + 1}.0
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsNewVersionModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600">
              The live version (<strong>{activeQuote.quoteNumber}</strong>) stays unchanged and keeps its live client link. A new draft version is created with its own 30-day validity window and audit trail. When you send the draft, it goes live and replaces the old link.
            </p>

            <form onSubmit={handleCreateNewVersion} className="space-y-4 text-xs">
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Revision Reason / Scope Adjustment Notes *
                </label>
                <textarea
                  rows={3}
                  required
                  value={versionReason}
                  onChange={(e) => setVersionReason(e.target.value)}
                  placeholder="e.g. Switched to 0.55mm MagnaFlow Extreme and added ventilated ridge flashings per client request."
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-1 focus:ring-sky-600"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsNewVersionModalOpen(false)}
                  className="px-3.5 py-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-cobalt hover:bg-cobalt-hover text-white font-bold rounded-md shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Create draft Version {(activeQuote.version || 1) + 1}.0</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: SWITCH PROFILE & MATERIAL (AUTO-RECALCULATE) */}
      {isSwitchSpecModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[11px] font-mono font-bold text-purple-800 bg-purple-50 px-2 py-0.5 rounded border border-purple-100 uppercase">
                  Matrix Auto-Recalculate
                </span>
                <h3 className="text-base font-bold text-slate-900 mt-1">
                  Switch Specification (Keep Quantities)
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsSwitchSpecModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600">
              Select an alternative tray profile or coil coating. Archtech will preserve all takeoff dimensions ({activeQuote.roofAreaM2} m² area, flashing lengths), pull live rates from the Master Pricing Matrix ({catalogue.lastUpdatedDate}), and generate a new dated version.
            </p>

            <form onSubmit={handleExecuteSwitchProfileMaterial} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Target Profile</label>
                  <select
                    value={switchProfile}
                    onChange={(e) => setSwitchProfile(e.target.value as RoofingProfile)}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-1 focus:ring-purple-600 font-semibold"
                  >
                    <option value="Super Seam 38mm">Super Seam 38mm</option>
                    <option value="Snaplock 25mm">Snaplock 25mm</option>
                    <option value="Standing Seam 25mm">Standing Seam 25mm</option>
                    <option value="Interlocking Panel 300mm">Interlocking Panel 300mm</option>
                    <option value="Corrugate 760mm">Corrugate 760mm</option>
                  </select>
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Target Material & Coating</label>
                  <select
                    value={switchMaterial}
                    onChange={(e) => setSwitchMaterial(e.target.value as CoilMaterial)}
                    className="w-full px-2.5 py-1.5 bg-slate-50 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-1 focus:ring-purple-600 font-semibold"
                  >
                    <option value="0.55mm MagnaFlow® Extreme">0.55mm MagnaFlow® Extreme</option>
                    <option value="0.55mm Vitor+® Marine">0.55mm Vitor+® Marine</option>
                    <option value="0.75mm Architectural Aluminium">0.75mm Architectural Aluminium</option>
                    <option value="0.6mm Pure Copper">0.6mm Pure Copper</option>
                  </select>
                </div>
              </div>

              <div className="p-3 bg-slate-50 rounded-lg border border-slate-200 text-[11px] text-slate-600 space-y-1">
                <div className="flex items-center justify-between font-mono">
                  <span>Current Spec:</span>
                  <span className="font-bold text-slate-800">{activeQuote.profile} · {activeQuote.material}</span>
                </div>
                <div className="flex items-center justify-between font-mono">
                  <span>Current Total:</span>
                  <span className="font-bold text-slate-800">{formatNZD(activeQuote.totalNZD)}</span>
                </div>
                <div className="text-[11px] text-muted pt-1">
                  * New total will be computed automatically using TRS coil base price and effective pan coverage.
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsSwitchSpecModalOpen(false)}
                  className="px-3.5 py-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-purple-700 hover:bg-purple-800 text-white font-bold rounded-lg shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <Sliders className="w-3.5 h-3.5" />
                  <span>Generate New Matrix Version</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: VERSION COMPARISON & DIFF */}
      {isCompareModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] flex flex-col">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-indigo-50 rounded-lg text-indigo-700">
                  <GitCompare className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Quote Version & Specification Comparison
                  </h3>
                  <p className="text-xs text-slate-500">
                    Comparing active version <strong>{activeQuote.quoteNumber} (v{activeQuote.version || 1}.0)</strong> with previous revisions
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsCompareModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Target Selector */}
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-50 p-3 rounded-lg border border-slate-200 text-xs">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-700">Compare against:</span>
                <select
                  value={compareTargetQuoteId || (compareCandidates[0]?.id || '')}
                  onChange={(e) => setCompareTargetQuoteId(e.target.value)}
                  className="bg-white border border-slate-300 text-slate-900 rounded-md px-2.5 py-1 text-xs font-semibold focus:outline-none cursor-pointer"
                >
                  {compareCandidates.map(q => (
                    <option key={q.id} value={q.id}>
                      {q.quoteNumber} — {q.clientName} (v{q.version || 1}.0) [{q.status.toUpperCase()}] · {formatNZD(q.totalNZD)}
                    </option>
                  ))}
                </select>
              </div>

              {(() => {
                const targetQ = compareCandidates.find(q => q.id === (compareTargetQuoteId || compareCandidates[0]?.id));
                if (!targetQ) return null;
                const diff = compareQuoteVersions(activeQuote, targetQ);
                const isIncrease = diff.totalDiffNZD > 0;
                return (
                  <div className="flex items-center gap-3 font-mono">
                    <span className="text-slate-500 text-[11px]">Base: {formatNZD(targetQ.totalNZD)}</span>
                    <span className="text-slate-400">→</span>
                    <span className="font-bold text-slate-900">Current: {formatNZD(activeQuote.totalNZD)}</span>
                    <span className={`px-2 py-0.5 rounded font-bold text-xs ${
                      isIncrease ? 'bg-amber-100 text-amber-900' : diff.totalDiffNZD < 0 ? 'bg-emerald-100 text-emerald-900' : 'bg-slate-100 text-slate-700'
                    }`}>
                      {isIncrease ? '+' : ''}{formatNZD(diff.totalDiffNZD)} ({isIncrease ? '+' : ''}{diff.diffPercent}%)
                    </span>
                  </div>
                );
              })()}
            </div>

            {/* Diff Content Body */}
            {(() => {
              const targetQ = compareCandidates.find(q => q.id === (compareTargetQuoteId || compareCandidates[0]?.id));
              if (!targetQ) {
                return (
                  <div className="py-8 text-center text-slate-500 text-xs">
                    No other quote version found for this job to compare against. Create a new version first.
                  </div>
                );
              }

              const diff = compareQuoteVersions(activeQuote, targetQ);

              return (
                <div className="flex-1 overflow-y-auto space-y-4 text-xs pr-1">
                  {/* Specification Delta Grid */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {diff.specChanges.map(sc => (
                      <div key={sc.label} className={`p-2.5 rounded-lg border ${
                        sc.changed ? 'bg-amber-50/70 border-amber-300' : 'bg-slate-50 border-slate-200'
                      }`}>
                        <div className="text-[11px] text-muted font-mono uppercase">{sc.label}</div>
                        <div className="font-medium text-slate-700 truncate text-[11px] mt-0.5">
                          <span className="text-slate-400 line-through mr-1">{sc.from}</span>
                          <span className={sc.changed ? 'font-bold text-amber-900' : 'text-slate-800'}>{sc.to}</span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Line Item Diff Table */}
                  <div className="border border-slate-200 rounded-lg overflow-hidden">
                    <table className="min-w-full divide-y divide-slate-200 text-left text-xs font-mono">
                      <thead className="bg-sunken text-muted font-bold uppercase text-[11px]">
                        <tr>
                          <th className="py-2 px-2.5 w-20">Diff</th>
                          <th className="py-2 px-3 min-w-[200px] font-sans">Line Item / Specification</th>
                          <th className="py-2 px-2 text-right">Old Qty</th>
                          <th className="py-2 px-2 text-right">New Qty</th>
                          <th className="py-2 px-2 text-right">Old Rate</th>
                          <th className="py-2 px-2 text-right">New Rate</th>
                          <th className="py-2 px-3 text-right">Variance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 bg-white">
                        {diff.lineItemDiffs.map((item) => (
                          <tr key={item.id} className={`hover:bg-slate-50/70 ${
                            item.status === 'added' ? 'bg-emerald-50/40' : item.status === 'removed' ? 'bg-rose-50/40' : item.status === 'modified' ? 'bg-amber-50/30' : ''
                          }`}>
                            <td className="py-1.5 px-2.5">
                              <span className={`text-[11px] px-1.5 py-0.5 rounded font-bold uppercase ${
                                item.status === 'added' 
                                  ? 'bg-emerald-100 text-emerald-800' 
                                  : item.status === 'removed'
                                  ? 'bg-rose-100 text-rose-800'
                                  : item.status === 'modified'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-100 text-slate-600'
                              }`}>
                                {item.status}
                              </span>
                            </td>
                            <td className="py-1.5 px-3 font-sans text-slate-800 font-medium text-xs">
                              {item.description}
                            </td>
                            <td className="py-1.5 px-2 text-right text-slate-500">
                              {item.qtyB !== undefined ? item.qtyB : '—'}
                            </td>
                            <td className="py-1.5 px-2 text-right font-bold text-slate-800">
                              {item.qtyA !== undefined ? item.qtyA : '—'}
                            </td>
                            <td className="py-1.5 px-2 text-right text-slate-500">
                              {item.rateB !== undefined ? formatNZD(item.rateB) : '—'}
                            </td>
                            <td className="py-1.5 px-2 text-right font-bold text-slate-800">
                              {item.rateA !== undefined ? formatNZD(item.rateA) : '—'}
                            </td>
                            <td className={`py-1.5 px-3 text-right font-bold ${
                              item.diffTotalNZD > 0 ? 'text-warning' : item.diffTotalNZD < 0 ? 'text-emerald-700' : 'text-slate-500'
                            }`}>
                              {item.diffTotalNZD > 0 ? '+' : ''}{formatNZD(item.diffTotalNZD)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              );
            })()}

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setIsCompareModalOpen(false)}
                className="px-4 py-2 bg-cobalt hover:bg-cobalt-hover text-white font-bold rounded-md cursor-pointer"
              >
                Close Comparison
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: MARK AS ACCEPTED & LOCK CONTRACT */}
      {isAcceptModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-emerald-50 rounded-lg text-emerald-700">
                  <CheckCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Formally Accept Quote
                  </h3>
                  <p className="text-xs text-slate-500">
                    {activeQuote.quoteNumber} · Total {formatNZD(activeQuote.totalNZD)}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsAcceptModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600">
              Marking this quote as accepted legally locks the specification and contract total. Price matrix pushes will never affect an accepted quote.
            </p>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleMarkAccepted(signerNameInput || activeQuote.clientName || 'Client Authoriser');
              }}
              className="space-y-4 text-xs"
            >
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Authorised Signer Name *
                </label>
                <input
                  type="text"
                  required
                  value={signerNameInput}
                  onChange={(e) => setSignerNameInput(e.target.value)}
                  placeholder="e.g. John Doe (Director / Homeowner)"
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-1 focus:ring-emerald-600 font-medium"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAcceptModalOpen(false)}
                  className="px-3.5 py-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-lg shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <Lock className="w-3.5 h-3.5" />
                  <span>Confirm Acceptance & Lock</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: MARK AS DECLINED */}
      {isDeclineModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-md w-full p-6 shadow-2xl border border-slate-200 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="p-2 bg-rose-50 rounded-lg text-rose-700">
                  <AlertCircle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    Mark Quote as Declined
                  </h3>
                  <p className="text-xs text-slate-500">
                    {activeQuote.quoteNumber} · {activeQuote.clientName}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsDeclineModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleMarkDeclined(declineReasonInput);
              }}
              className="space-y-4 text-xs"
            >
              <div>
                <label className="font-bold text-slate-700 block mb-1">
                  Decline Reason / Feedback
                </label>
                <select
                  value={declineReasonInput}
                  onChange={(e) => setDeclineReasonInput(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-1 focus:ring-rose-600 font-medium mb-2"
                >
                  <option value="Client requested scope revision">Client requested scope revision</option>
                  <option value="Budget constraints / Price too high">Budget constraints / Price too high</option>
                  <option value="Project postponed / Cancelled">Project postponed / Cancelled</option>
                  <option value="Competitor chosen">Competitor chosen</option>
                  <option value="Alternative material selected">Alternative material selected</option>
                </select>

                <textarea
                  rows={2}
                  value={declineReasonInput}
                  onChange={(e) => setDeclineReasonInput(e.target.value)}
                  placeholder="Additional notes..."
                  className="w-full px-3 py-1.5 border border-slate-300 rounded-lg text-slate-900 focus:outline-none focus:ring-1 focus:ring-rose-600 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsDeclineModalOpen(false)}
                  className="px-3.5 py-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-rose-700 hover:bg-rose-800 text-white font-bold rounded-lg shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>Mark as Declined</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      <OneDriveSyncModal
        isOpen={isOneDriveModalOpen}
        onClose={() => setIsOneDriveModalOpen(false)}
        activeQuote={activeQuote}
        activeProject={matchingProject}
        onSyncQuote={(updated) => persistQuoteUpdate(updated)}
      />

      {/* SMART ENGINE MODALS */}
      <SystemKitModal
        isOpen={isSystemKitOpen}
        onClose={() => setIsSystemKitOpen(false)}
        quote={activeQuote}
        project={matchingProject}
        catalogue={catalogue}
        onApply={(updated) => {
          if (activeQuote.status === 'accepted' || activeQuote.isLocked) {
            showMatrixToast('Accepted quotes are locked. Create a new version first.', 'error');
            return;
          }
          persistQuoteUpdate(updated);
          setIsSystemKitOpen(false);
        }}
      />
      <SmartTakeoffModal
        isOpen={isSmartTakeoffModalOpen}
        onClose={() => setIsSmartTakeoffModalOpen(false)}
        activeQuote={activeQuote}
        onApplyScope={handleApplySmartScope}
        defaultEdgeProtection={companySettings.siteDefaults.includeEdgeProtectionDefault}
      />

      <SmartComplianceAuditorDrawer
        isOpen={isComplianceAuditorOpen}
        onClose={() => setIsComplianceAuditorOpen(false)}
        activeQuote={activeQuote}
        onApplyFixPatch={handleApplyFixPatch}
        onApplyAllFixes={handleApplyAllFixes}
      />

      <SmartProposalAIPolisherModal
        isOpen={isAIPolisherOpen}
        onClose={() => setIsAIPolisherOpen(false)}
        activeQuote={activeQuote}
        currentLetterText={coverLetterText}
        onApplyLetter={(newLetter) => {
          setCoverLetterText(newLetter);
          persistQuoteUpdate({
            ...activeQuote,
            proposalCoverLetter: newLetter
          });
          showMatrixToast('Applied AI executive cover letter to proposal!', 'success');
        }}
      />

      {isApexStudioModalOpen && (
        <div className="fixed inset-0 z-[70] bg-[#070b14] flex flex-col">
          <div className="flex items-center justify-between px-4 py-2 bg-[#0a101d] border-b border-slate-800 text-xs text-white shrink-0">
            <div className="flex items-center gap-2 font-bold">
              <Compass className="w-4 h-4 text-emerald-400" />
              <span>
                ApexMap™ Studio · Quoting Stage for {activeQuote.quoteNumber}
                {matchingProject ? ` (${matchingProject.projectNumber})` : ''}
              </span>
            </div>
            <button
              type="button"
              onClick={() => setIsApexStudioModalOpen(false)}
              className="min-h-9 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>Back to Quote</span>
            </button>
          </div>
          <div className="flex-1 min-h-0 overflow-hidden flex flex-col p-2">
            <ExactRoofingHub
              project={scopedProject || activeTakeoffProject}
              projects={scopedProject ? [scopedProject] : projects}
              activeQuote={activeQuote}
              quotes={scopedProject ? projectQuotes : quotes}
              initialStage="quoting"
              onSelectProject={scopedProject ? undefined : (id) => setSelectedTakeoffProjectId(id)}
              onUpdateProject={onUpdateProject}
              onUpdateQuote={(updated) => persistQuoteUpdate(updated)}
              onPushBomToQuote={handlePushBomFromApex}
              onSaveToProject={(_planes, _layout, _flashings, snapshot) => {
                if (activeTakeoffProject && onUpdateProject && snapshot) {
                  onUpdateProject({
                    ...activeTakeoffProject,
                    roofPlanModel: snapshot as any,
                    roofAreaM2: snapshot.bom?.totalRoofAreaM2 || activeTakeoffProject.roofAreaM2
                  });
                }
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
};
