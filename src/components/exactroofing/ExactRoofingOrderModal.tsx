import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CoilMaterial,
  FlashingProfile,
  OnsiteMaterialOrder,
  Project,
  Quote,
  RoofingProfile
} from '../../types/crm';
import {
  AssignableRoofLine,
  EnvelopeRevisionKind,
  EnvelopeSnapshot,
  FaceRoofingPack,
  FlashingRuleContext,
  FlashingRuleSet,
  LayoutResult,
  OrderPack,
  RoofAsset,
  RoofBomSummary,
  RoofFlashingAssignment,
  RoofLevel,
  RoofLifecycleStage,
  RoofPlane,
  SheetOrderComparisonSummary,
  SheetOrderMode,
  TakeoffCompletenessReport,
  WallPlan
} from '../../types/exactRoofing';
import { captureRoofStillDataUrl } from '../../utils/canvasStillCapture';
import { resolveMatchingFlashingRule, StaleFlashingReport, generatePenetrationFlashingSuggestions } from '../../utils/flashingRules';
import { ProfileThumbnail } from '../FlashingWorkshop';
import {
  exportFlashingCutListCsv,
  exportFlashingCutListJson,
  getFlashingKindDisplayLabel,
  pushAssignmentsToFlashingWorkshop,
  resolveFlashingProductCode,
  summarizeWorkshopOrderRollup
} from '../../utils/exactRoofingFlashingBridge';
import { generateFlashingShopPackPdf } from '../../utils/flashingShopPackPdf';
import { loadFlashingDrawingSignOffs, type FlashingDrawingSignOffMap } from '../../utils/flashingDrawings';
import { loadSharedFlashingDrawingSignOffs } from '../../lib/flashingDrawingSignOffs';
import { supabase } from '../../lib/supabase';
import {
  buildQuoteSpreadsheetFromRoofBom,
  exportOrderPackToCsv,
  exportOrderPackToJson,
  exportRoofBomToCsv,
  getSheetOrderAssumptionText
} from '../../utils/exactRoofingBomBridge';
import {
  buildOrderSourceFromProject,
  diffOrderSourceLines,
  hasScheduledRollFormDate,
  writeMaterialOrder
} from '../../utils/orderWriter';
import { useCompanySettings } from '../../hooks/useCompanySettings';
import {
  allocateServerNumber,
  collectLocalExistingNumbers,
  failedNumberMessage,
  voidServerNumber
} from '../../lib/numberingApi';
import { resolveBusinessDocumentBrand } from '../../lib/businessDetails';
import {
  getDefaultDeliveryMethod,
  getDeliveryEtaLabel,
  getEnabledDeliveryMethods,
  getSupplierBranchNames
} from '../../lib/companySettings';
import { buildOrderPackViaPipeline } from '../../utils/roofPipeline';
import { usePriceBookRuntime } from '../../hooks/usePriceBookGate';
import {
  checkOrderPackPriceBook,
  getPriceBookRevision,
  priceBookBlockedMessage
} from '../../utils/priceBookGate';
import { PriceBookStop } from '../PriceBookStop';
import {
  MODULAR_COIL_MATERIALS,
  MODULAR_TRAY_PROFILES
} from '../../utils/pricingMatrix';
import { formatNZD, formatNZDWithDecimals } from '../../utils/formatters';
import { findSupplierBranch } from '../../lib/suppliers';
import { useAuth } from '../../contexts/AuthContext';
import { getGoogleDriveAccessToken } from '../../lib/googleAuth';
import { uploadJobFile } from '../../lib/googleDrive';
import { logProjectEvent } from '../../lib/projectsRepository';
import { getQuotesForProject } from '../../utils/projectScoping';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderUp,
  Lock,
  PenTool,
  RefreshCw,
  Send,
  ShoppingCart,
  Trash2,
  X
} from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  project?: Project;
  quotes?: Quote[];
  activeQuote?: Quote;
  lifecycleStage?: RoofLifecycleStage;
  measureLocked?: boolean;
  activeMemberName?: string;
  assignableLines: AssignableRoofLine[];
  assignments: RoofFlashingAssignment[];
  libraryProfiles: FlashingProfile[];
  layout: LayoutResult | null;
  bom: RoofBomSummary;
  packs?: FaceRoofingPack[];
  planes?: RoofPlane[];
  levels?: RoofLevel[];
  assets?: RoofAsset[];
  wallPlan?: WallPlan | null;
  completenessReport?: TakeoffCompletenessReport;
  areaSanity?: {
    ok: boolean;
    warning?: string;
    inflationRatio?: number;
    modeledAreaM2?: number;
    footprintAreaM2?: number;
    hardBlockBomPush?: boolean;
  };
  orderPack?: OrderPack | null;
  flashingRuleSet?: FlashingRuleSet;
  flashingRuleContext?: Pick<FlashingRuleContext, 'roofProfileFamily' | 'windZone' | 'ventedRidge'>;
  staleFlashingReport?: StaleFlashingReport;
  onSyncStaleFlashings?: () => void;
  sheetOrderMode?: SheetOrderMode;
  onChangeSheetOrderMode?: (mode: SheetOrderMode) => void;
  sheetOrderComparison?: SheetOrderComparisonSummary;
  initialModalTab?: 'orders' | 'order_pack' | 'quote';
  onSelectLineToAssign: (line: AssignableRoofLine) => void;
  onRemoveAssignment: (lineId: string) => void;
  onMarkOrdered: (opts: { workshop?: boolean; crm?: boolean }) => void;
  onUpdateProject?: (project: Project) => void;
  onPushBomToQuote?: (opts: {
    targetQuoteId: string | 'new';
    profile: RoofingProfile;
    material: CoilMaterial;
    colorName: string;
    markupPercent: number;
    includeHardware: boolean;
    includeUnderlay: boolean;
    includeLabourEstimate: boolean;
    replaceExistingSections: boolean;
    stillDataUrl?: string | null;
    stillCaptureFailed?: boolean;
    revisionKind?: EnvelopeRevisionKind;
    envelope?: EnvelopeSnapshot;
  }) => void;
  onOpenFlashingOrders?: () => void;
}

export const ExactRoofingOrderModal: React.FC<Props> = ({
  isOpen,
  onClose,
  project,
  quotes = [],
  activeQuote,
  lifecycleStage = 'measuring',
  measureLocked = false,
  activeMemberName = 'Roofing Lead',
  assignableLines,
  assignments,
  libraryProfiles,
  layout,
  bom,
  packs = [],
  planes = [],
  levels = [],
  assets = [],
  wallPlan = null,
  completenessReport,
  areaSanity,
  orderPack: propOrderPack = null,
  flashingRuleSet,
  flashingRuleContext,
  staleFlashingReport,
  onSyncStaleFlashings,
  sheetOrderMode,
  onChangeSheetOrderMode,
  sheetOrderComparison,
  initialModalTab,
  onSelectLineToAssign,
  onRemoveAssignment,
  onMarkOrdered,
  onUpdateProject,
  onPushBomToQuote,
  onOpenFlashingOrders
}) => {
  const { supabaseUser, profile } = useAuth();
  const companySettings = useCompanySettings();
  const enabledDeliveryMethods = useMemo(
    () => getEnabledDeliveryMethods(companySettings),
    [companySettings]
  );
  const defaultDeliveryMethod = useMemo(
    () => getDefaultDeliveryMethod(companySettings),
    [companySettings]
  );
  const [isSavingPackToDrive, setIsSavingPackToDrive] = useState(false);
  const [modalTab, setModalTab] = useState<'orders' | 'order_pack' | 'quote'>(
    initialModalTab ||
      (measureLocked || lifecycleStage === 'installing'
        ? 'order_pack'
        : lifecycleStage === 'quoting'
        ? 'quote'
        : 'orders')
  );

  // Ordering tab state
  const [supplier, setSupplier] = useState<OnsiteMaterialOrder['supplier']>(
    companySettings.catalogueDefaults.defaultSupplier
  );
  const supplierBranchOptions = Array.from(
    new Set([
      ...getSupplierBranchNames(companySettings),
      ...(companySettings.catalogueDefaults.defaultSupplier
        ? [companySettings.catalogueDefaults.defaultSupplier]
        : [])
    ])
  );
  const selectedSupplierBranch = findSupplierBranch(
    companySettings.supplierRegister,
    supplier
  )?.branch;
  const [selectedDeliveryId, setSelectedDeliveryId] = useState<string>(
    defaultDeliveryMethod.id
  );
  const selectedDeliveryMethod =
    enabledDeliveryMethods.find((m) => m.id === selectedDeliveryId) ||
    defaultDeliveryMethod;
  const urgency: OnsiteMaterialOrder['urgency'] = selectedDeliveryMethod.orderUrgency;
  const [includeSheets, setIncludeSheets] = useState<boolean>(true);
  const [includeFlashings, setIncludeFlashings] = useState<boolean>(true);
  const [includeHardware, setIncludeHardware] = useState<boolean>(true);
  const [includeUnderlay, setIncludeUnderlay] = useState<boolean>(true);

  // Quote push tab state (strictly scoped to the active project)
  const openQuotes = useMemo(() => {
    const unlocked = quotes.filter((q) => !q.isLocked && q.status !== 'superseded');
    if (project) {
      return getQuotesForProject(unlocked, project);
    }
    return unlocked;
  }, [quotes, project]);

  const [targetQuoteId, setTargetQuoteId] = useState<string | 'new'>(
    (activeQuote && (!project || !activeQuote.projectId || activeQuote.projectId === project.id)
      ? activeQuote.id
      : undefined) ||
      openQuotes[0]?.id ||
      'new'
  );
  const [quoteProfile, setQuoteProfile] = useState<RoofingProfile>(
    activeQuote?.profile || project?.profile || 'TRS Corrugate 0.55mm'
  );
  const [quoteMaterial, setQuoteMaterial] = useState<CoilMaterial>(
    activeQuote?.material ||
      project?.material ||
      'Kiwicolour® Vitor+ PVDF (The Roofing Store)'
  );
  const [quoteColor, setQuoteColor] = useState<string>(
    activeQuote?.colorName || project?.colorName || 'FlaxPod'
  );
  const [quoteMarkupPct, setQuoteMarkupPct] = useState<number>(
    activeQuote?.markupPercent || 18
  );
  const [quoteIncHardware, setQuoteIncHardware] = useState<boolean>(true);
  const [quoteIncUnderlay, setQuoteIncUnderlay] = useState<boolean>(true);
  const [quoteIncLabour, setQuoteIncLabour] = useState<boolean>(true);
  const [replaceQuoteSections, setReplaceQuoteSections] = useState<boolean>(true);
  const [isPushingQuote, setIsPushingQuote] = useState<boolean>(false);

  useEffect(() => {
    const validActiveQuote =
      activeQuote &&
      (!project || !activeQuote.projectId || activeQuote.projectId === project.id) &&
      openQuotes.some((q) => q.id === activeQuote.id)
        ? activeQuote
        : undefined;
    setTargetQuoteId(validActiveQuote?.id || openQuotes[0]?.id || 'new');
    setQuoteProfile(validActiveQuote?.profile || project?.profile || 'TRS Corrugate 0.55mm');
    setQuoteMaterial(
      validActiveQuote?.material ||
        project?.material ||
        'Kiwicolour® Vitor+ PVDF (The Roofing Store)'
    );
    setQuoteColor(validActiveQuote?.colorName || project?.colorName || 'FlaxPod');
    setQuoteMarkupPct(validActiveQuote?.markupPercent || 18);
  }, [project?.id, activeQuote?.id, openQuotes]);

  const priceBookRuntime = usePriceBookRuntime();
  const [dispatchedNotice, setDispatchedNotice] = useState<string | null>(null);
  const [orderGuardIssues, setOrderGuardIssues] = useState<string[]>([]);
  const [expandedOrderPackGroupMm, setExpandedOrderPackGroupMm] = useState<number | null>(null);
  const [expandedBomGroupMm, setExpandedBomGroupMm] = useState<number | null>(null);

  const currentOrderSource = useMemo(
    () => (project ? buildOrderSourceFromProject(project) : null),
    [project]
  );
  const [seenOrderSource, setSeenOrderSource] = useState(() => currentOrderSource);
  const lastOpenKeyRef = useRef<string | null>(null);
  useEffect(() => {
    if (!isOpen) {
      lastOpenKeyRef.current = null;
      return;
    }
    const key = project?.id || 'no-project';
    if (lastOpenKeyRef.current !== key) {
      lastOpenKeyRef.current = key;
      setSeenOrderSource(currentOrderSource);
      setOrderGuardIssues([]);
    }
  }, [isOpen, project?.id, currentOrderSource]);

  const orderStaleDiff = useMemo(() => {
    if (!seenOrderSource || !currentOrderSource) return [];
    if (seenOrderSource.fingerprint === currentOrderSource.fingerprint) return [];
    return diffOrderSourceLines(seenOrderSource.lines, currentOrderSource.lines);
  }, [seenOrderSource, currentOrderSource]);
  const isOrderScreenStale = Boolean(
    seenOrderSource &&
      currentOrderSource &&
      seenOrderSource.fingerprint !== currentOrderSource.fingerprint
  );

  const handleUpdateOrderToCurrentCounts = () => {
    setSeenOrderSource(currentOrderSource);
    setOrderGuardIssues([]);
  };

  const activeOrderMode: SheetOrderMode =
    sheetOrderMode ?? bom.sheetOrderMode ?? layout?.sheetOrderMode ?? 'practical';
  const resolvedComparison = sheetOrderComparison ?? bom.comparisonSummary;

  const assignmentMap = useMemo(() => {
    const map = new Map<string, RoofFlashingAssignment>();
    assignments.forEach((a) => map.set(a.lineId, a));
    return map;
  }, [assignments]);

  const unassignedKeyLines = useMemo(() => {
    return assignableLines.filter(
      (line) => !assignmentMap.has(line.lineId) && line.flashingKind !== 'eave'
    );
  }, [assignableLines, assignmentMap]);

  const unassignedEaves = useMemo(() => {
    return assignableLines.filter(
      (line) => !assignmentMap.has(line.lineId) && line.flashingKind === 'eave'
    );
  }, [assignableLines, assignmentMap]);

  const flashingOrderLines = useMemo(() => {
    return assignments.map((a) => {
      const prof = libraryProfiles.find((p) => p.id === a.profileId);
      const matName =
        prof?.material ||
        (project?.material?.includes('MagnaFlow')
          ? '0.55mm MagnaFlow'
          : project?.material?.includes('Endura')
          ? '0.55mm Colorsteel Endura'
          : '0.55mm ColorCote Vitor+');
      return {
        profileId: a.profileId,
        profileName: a.profileName,
        productCode: resolveFlashingProductCode({
          profileId: a.profileId,
          flashingKind: a.flashingKind,
          explicitCode: a.productCode,
          blankWidthMm: a.developedBlankWidthMm
        }),
        colorName: a.colorName || prof?.colorName || project?.colorName || 'FlaxPod',
        material: matName,
        quantity: a.quantity,
        pieceLengthLm: a.pieceLengthLm,
        totalLinearMetres: a.totalLinearMetres,
        girthTier: a.girthTier || prof?.girthTier || '301-450mm',
        developedBlankWidthMm: a.developedBlankWidthMm || prof?.developedBlankWidthMm || 350,
        notes: a.notes || `${a.lineLabel} (${a.trueSlopeLengthM.toFixed(2)}m slope)`,
        leftEndTreatment: prof?.endTreatments?.left?.type,
        rightEndTreatment: prof?.endTreatments?.right?.type
      };
    });
  }, [assignments, libraryProfiles, project?.material, project?.colorName]);

  const flashingRollup = useMemo(
    () => summarizeWorkshopOrderRollup(flashingOrderLines, libraryProfiles),
    [flashingOrderLines, libraryProfiles]
  );

  const penetrationSuggestions = useMemo(() => {
    const suggestions = generatePenetrationFlashingSuggestions(
      assets,
      flashingRuleContext?.roofProfileFamily || 'corrugate',
      flashingRuleContext?.windZone || 'H',
      libraryProfiles
    );
    return suggestions.map((sugg) => {
      const matchingLine =
        assignableLines.find((line) => line.lineId.includes(sugg.assetId)) ||
        assignableLines.find(
          (line) =>
            line.suggestedCategory === 'Window & Penetration' &&
            line.label.toLowerCase().includes(sugg.assetLabel.toLowerCase())
        ) ||
        assignableLines.find((line) => line.suggestedCategory === 'Window & Penetration');
      const isAssigned = matchingLine ? assignmentMap.has(matchingLine.lineId) : false;
      return {
        ...sugg,
        matchingLine,
        isAssigned
      };
    });
  }, [
    assets,
    flashingRuleContext?.roofProfileFamily,
    flashingRuleContext?.windZone,
    libraryProfiles,
    assignableLines,
    assignmentMap
  ]);

  const liveQuotePreview = useMemo(() => {
    return buildQuoteSpreadsheetFromRoofBom({
      bom,
      profile: quoteProfile,
      material: quoteMaterial,
      colorName: quoteColor,
      markupPercent: quoteMarkupPct,
      includeHardware: quoteIncHardware,
      includeUnderlay: quoteIncUnderlay,
      includeLabourEstimate: quoteIncLabour
    });
  }, [
    bom,
    quoteProfile,
    quoteMaterial,
    quoteColor,
    quoteMarkupPct,
    quoteIncHardware,
    quoteIncUnderlay,
    quoteIncLabour
  ]);

  const resolvedOrderPack = useMemo(
    () =>
      propOrderPack ||
      buildOrderPackViaPipeline({
        project,
        planes,
        levels,
        layout,
        bom,
        assignableLines,
        assignments,
        libraryProfiles,
        assets,
        wallPlan,
        completenessReport,
        locked: measureLocked,
        sheetOrderMode: activeOrderMode,
        comparisonSummary: resolvedComparison
      }),
    [
      propOrderPack,
      project,
      planes,
      levels,
      layout,
      bom,
      assignableLines,
      assignments,
      libraryProfiles,
      assets,
      wallPlan,
      completenessReport,
      measureLocked,
      activeOrderMode,
      resolvedComparison
    ]
  );

  React.useEffect(() => {
    if (!isOpen) return;
    if (initialModalTab && (initialModalTab !== 'quote' || lifecycleStage === 'quoting')) {
      setModalTab(initialModalTab);
    } else if (measureLocked || lifecycleStage === 'installing') {
      setModalTab('order_pack');
    } else if (lifecycleStage === 'quoting') {
      setModalTab('quote');
    } else {
      setModalTab('orders');
    }
  }, [isOpen, lifecycleStage, measureLocked, initialModalTab]);

  if (!isOpen) return null;

  const isInstalling = lifecycleStage === 'installing';
  const showQuoteTab = lifecycleStage === 'quoting' && Boolean(onPushBomToQuote);
  const isBomAreaBlocked = Boolean(bom.areaSanityWarning) || areaSanity?.ok === false;
  const hasCompletenessBlockers = Boolean(
    completenessReport && (!completenessReport.canLockMeasure || completenessReport.blockersCount > 0)
  );
  const hasStructuralPlanes =
    planes.some((p) => !p.isVirtualAssetPlane) || bom.totalRoofAreaM2 > 0;
  const isQuotePushBlocked = isBomAreaBlocked || hasCompletenessBlockers || !hasStructuralPlanes;
  const bomAreaBlockMessage =
    areaSanity?.warning ||
    bom.areaSanityWarning ||
    'Modeled roof area exceeds pitch-adjusted footprint band. Rebuild faces from classification before pushing BOM or Quote.';

  const triggerDownload = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const persistOrderPackExport = async (
    content: string,
    filename: string,
    mime: string,
    format: 'csv' | 'json'
  ): Promise<{ savedToDrive: boolean; fileId?: string; driveError?: string }> => {
    let fileId: string | undefined;
    let savedToDrive = false;
    let driveError: string | undefined;

    if (project?.driveFolderId && getGoogleDriveAccessToken()) {
      try {
        const file = new File([content], filename, { type: mime });
        const uploaded = await uploadJobFile(project.driveFolderId, file);
        fileId = uploaded.id;
        savedToDrive = true;
      } catch (err) {
        driveError =
          err instanceof Error ? err.message : 'Unable to upload Order Pack to Google Drive.';
      }
    }

    if (project?.id) {
      await logProjectEvent({
        projectId: project.id,
        actorId: supabaseUser?.id || profile?.id,
        actorName: profile?.full_name || activeMemberName,
        type: 'order_pack_exported',
        title: `Exported Order Pack (${format.toUpperCase()})`,
        relatedFileId: fileId ?? null,
        details: {
          filename,
          format,
          total_sheets: resolvedOrderPack.totals.totalSheets,
          total_ordered_lm: resolvedOrderPack.totals.totalOrderedLm,
          sheet_order_mode: resolvedOrderPack.assumptions.sheetOrderMode,
          saved_to_drive: savedToDrive
        }
      });
    }

    return { savedToDrive, fileId, driveError };
  };

  const handleDownloadBomCsv = () => {
    const csv = exportRoofBomToCsv({
      bom,
      packs,
      projectName: project ? `${project.projectNumber} ${project.title}` : 'ApexMap Roof BOM'
    });
    triggerDownload(
      csv,
      `ApexMap_BOM_${project?.projectNumber || 'ROOF'}_${new Date().toISOString().slice(0, 10)}.csv`,
      'text/csv;charset=utf-8;'
    );
    setDispatchedNotice('Exported Bill of Materials & Pack Schedule to CSV.');
  };

  const handleDownloadOrderPackCsv = async () => {
    if (!orderPackGate.ok) {
      setDispatchedNotice(priceBookBlockedMessage(orderPackGate));
      return;
    }
    const csv = exportOrderPackToCsv(resolvedOrderPack);
    const filename = `ApexMap_OrderPack_${resolvedOrderPack.projectNumber}_${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    triggerDownload(csv, filename, 'text/csv;charset=utf-8;');
    setDispatchedNotice('Exported commercial-neutral Order Pack CSV.');
    const sync = await persistOrderPackExport(csv, filename, 'text/csv;charset=utf-8;', 'csv');
    if (sync.savedToDrive) {
      setDispatchedNotice('Exported Order Pack CSV and saved copy to project Google Drive folder.');
    } else if (sync.driveError) {
      setDispatchedNotice(`Exported CSV locally (Drive upload skipped: ${sync.driveError})`);
    }
  };

  const handleDownloadOrderPackJson = async () => {
    if (!orderPackGate.ok) {
      setDispatchedNotice(priceBookBlockedMessage(orderPackGate));
      return;
    }
    const json = exportOrderPackToJson(resolvedOrderPack);
    const filename = `ApexMap_OrderPack_${resolvedOrderPack.projectNumber}_${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    triggerDownload(json, filename, 'application/json;charset=utf-8;');
    setDispatchedNotice('Exported structured Order Pack JSON.');
    const sync = await persistOrderPackExport(
      json,
      filename,
      'application/json;charset=utf-8;',
      'json'
    );
    if (sync.savedToDrive) {
      setDispatchedNotice('Exported Order Pack JSON and saved copy to project Google Drive folder.');
    } else if (sync.driveError) {
      setDispatchedNotice(`Exported JSON locally (Drive upload skipped: ${sync.driveError})`);
    }
  };

  const handleSaveOrderPackToDriveOnly = async () => {
    if (!project?.driveFolderId || !getGoogleDriveAccessToken() || isSavingPackToDrive) return;
    if (!orderPackGate.ok) {
      setDispatchedNotice(priceBookBlockedMessage(orderPackGate));
      return;
    }
    setIsSavingPackToDrive(true);
    try {
      const csv = exportOrderPackToCsv(resolvedOrderPack);
      const filename = `ApexMap_OrderPack_${resolvedOrderPack.projectNumber}_${new Date()
        .toISOString()
        .slice(0, 10)}.csv`;
      const sync = await persistOrderPackExport(csv, filename, 'text/csv;charset=utf-8;', 'csv');
      if (sync.savedToDrive) {
        setDispatchedNotice(`Saved ${filename} directly to project Google Drive folder.`);
      } else {
        setDispatchedNotice(sync.driveError || 'Unable to save Order Pack to Drive.');
      }
    } finally {
      setIsSavingPackToDrive(false);
    }
  };

  const buildExactFlashingPackParams = (signOffs: FlashingDrawingSignOffMap = loadFlashingDrawingSignOffs()) => ({
    projectNumber: project?.projectNumber || resolvedOrderPack.projectNumber,
    projectTitle: project?.title || 'ExactRoofing Flashing Schedule',
    clientName: project?.clientName || 'N/A',
    siteAddress: project?.siteAddress || 'Site Measure',
    generatedBy: profile?.full_name || activeMemberName,
    brand: resolveBusinessDocumentBrand(companySettings),
    drawingSignOffs: signOffs,
    profiles: libraryProfiles,
    lines: flashingOrderLines
  });

  const persistFlashingPackExport = async (
    blobPart: BlobPart,
    filename: string,
    mime: string,
    format: 'pdf' | 'csv' | 'json'
  ) => {
    let fileId: string | undefined;
    let savedToDrive = false;
    let driveError: string | undefined;

    if (project?.driveFolderId && getGoogleDriveAccessToken()) {
      try {
        const file = new File([blobPart], filename, { type: mime });
        const uploaded = await uploadJobFile(project.driveFolderId, file);
        fileId = uploaded.id;
        savedToDrive = true;
      } catch (err) {
        driveError =
          err instanceof Error ? err.message : 'Unable to upload Flashing Pack to Google Drive.';
      }
    }

    if (project?.id) {
      await logProjectEvent({
        projectId: project.id,
        actorId: supabaseUser?.id || profile?.id,
        actorName: profile?.full_name || activeMemberName,
        type: 'order_pack_exported',
        title: `Exported Flashing Fabrication Pack (${format.toUpperCase()})`,
        relatedFileId: fileId ?? null,
        details: {
          filename,
          format,
          flashing_pieces: bom.totalFlashingSticks,
          flashing_lm: bom.totalFlashingLm,
          saved_to_drive: savedToDrive
        }
      });
    }

    return { savedToDrive, driveError };
  };

  const handleDownloadFlashingShopPackPdf = async () => {
    if (flashingOrderLines.length === 0) return;
    try {
      const sharedSignOffs = await loadSharedFlashingDrawingSignOffs(supabase);
      const pdfBytes = await generateFlashingShopPackPdf(
        buildExactFlashingPackParams(sharedSignOffs.signOffs)
      );
      const blobPart = new Uint8Array(pdfBytes);
      const filename = `ApexMap_FlashingShopPack_${project?.projectNumber || 'ROOF'}_${new Date()
        .toISOString()
        .slice(0, 10)}.pdf`;
      const blob = new Blob([blobPart], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      const sync = await persistFlashingPackExport(blobPart, filename, 'application/pdf', 'pdf');
      setDispatchedNotice(
        sync.savedToDrive
          ? 'Exported Flashing Shop Pack PDF and saved copy to project Google Drive folder.'
          : sync.driveError
          ? `Exported Flashing Shop Pack PDF locally (Drive skipped: ${sync.driveError})`
          : 'Exported commercial-neutral Flashing Shop Pack PDF.'
      );
    } catch (err) {
      setDispatchedNotice(
        err instanceof Error ? err.message : 'Unable to generate Flashing Shop Pack PDF.'
      );
    }
  };

  const handleDownloadFlashingCutListCsv = async () => {
    if (flashingOrderLines.length === 0) return;
    const csv = exportFlashingCutListCsv(buildExactFlashingPackParams());
    const filename = `ApexMap_FlashingCutList_${project?.projectNumber || 'ROOF'}_${new Date()
      .toISOString()
      .slice(0, 10)}.csv`;
    triggerDownload(csv, filename, 'text/csv;charset=utf-8;');
    const sync = await persistFlashingPackExport(csv, filename, 'text/csv;charset=utf-8;', 'csv');
    setDispatchedNotice(
      sync.savedToDrive
        ? 'Exported Flashing Cut-List CSV and saved copy to project Google Drive folder.'
        : 'Exported commercial-neutral Flashing Cut-List CSV.'
    );
  };

  const handleDownloadFlashingCutListJson = async () => {
    if (flashingOrderLines.length === 0) return;
    const json = exportFlashingCutListJson(buildExactFlashingPackParams());
    const filename = `ApexMap_FlashingCNC_${project?.projectNumber || 'ROOF'}_${new Date()
      .toISOString()
      .slice(0, 10)}.json`;
    triggerDownload(json, filename, 'application/json;charset=utf-8;');
    const sync = await persistFlashingPackExport(
      json,
      filename,
      'application/json;charset=utf-8;',
      'json'
    );
    setDispatchedNotice(
      sync.savedToDrive
        ? 'Exported Flashing CNC JSON and saved copy to project Google Drive folder.'
        : 'Exported commercial-neutral Flashing CNC JSON.'
    );
  };

  const handleSendToWorkshop = () => {
    if (assignments.length === 0 || isInstalling) return;
    const { pushedCount } = pushAssignmentsToFlashingWorkshop(assignments, project);
    onMarkOrdered({ workshop: true });
    setDispatchedNotice(
      `Sent ${pushedCount} flashing run(s) (${bom.totalFlashingLm} lm) to Flashing Workshop CNC Queue.`
    );
  };

  const orderPackGate = checkOrderPackPriceBook(
    resolvedOrderPack,
    priceBookRuntime.catalogue,
    priceBookRuntime
  );

  const handleDispatchCompleteOrder = async () => {
    if (isInstalling || isBomAreaBlocked || !project) return;
    if (!orderPackGate.ok) {
      const blocked = priceBookBlockedMessage(orderPackGate);
      setOrderGuardIssues([blocked]);
      setDispatchedNotice(blocked);
      return;
    }
    setOrderGuardIssues([]);
    const hasSheets = includeSheets && bom.sheetGroups.length > 0;
    const hasFlash = includeFlashings && bom.flashingAssignments.length > 0;
    const hasHw = includeHardware && bom.estimatedScrewBoxes > 0;
    const hasUl = includeUnderlay && bom.estimatedUnderlayRolls > 0;
    if (!hasSheets && !hasFlash && !hasHw && !hasUl) return;

    const result = writeMaterialOrder(project, {
      orderedBy: activeMemberName,
      supplier,
      supplierBranch: selectedSupplierBranch,
      urgency,
      deliveryEtaOverride: getDeliveryEtaLabel(selectedDeliveryMethod),
      includeSheets: hasSheets,
      includeFlashings: hasFlash,
      includeHardware: hasHw,
      includeUnderlay: hasUl,
      requireRollFormDateBeforeOrderLock:
        companySettings.rollForming.requireRollFormDateBeforeOrderLock,
      workshopLocation: companySettings.rollForming.workshopLocation,
      seenFingerprint: seenOrderSource?.fingerprint,
      seenLines: seenOrderSource?.lines
    });

    if (!result.ok || !result.order) {
      const issueMessages = result.issues.map((issue) => {
        const detail = issue.details?.slice(0, 3).join(' · ');
        return detail ? `${issue.message} ${detail}` : issue.message;
      });
      setOrderGuardIssues(issueMessages);
      setDispatchedNotice(`Order blocked: ${issueMessages[0] || 'counts are not current.'}`);
      return;
    }

    let allocation: Awaited<ReturnType<typeof allocateServerNumber>>;
    try {
      allocation = await allocateServerNumber(
        'po',
        companySettings,
        collectLocalExistingNumbers(),
        result.order.id
      );
    } catch (error) {
      const message =
        error instanceof Error
          ? error.message
          : 'A PO number could not be issued. Check your connection and try again.';
      setOrderGuardIssues([message]);
      setDispatchedNotice(`Order blocked: ${message}`);
      return;
    }
    const materialOrder: OnsiteMaterialOrder = {
      ...result.order,
      orderNumber: allocation.number,
      priceBookRevision: getPriceBookRevision(priceBookRuntime.catalogue),
      status: 'Ready to send',
      gstPercent: companySettings.toolSettings.quoting.gstEnabled
        ? companySettings.commercial.gstPercent
        : 0
    };
    if (hasFlash) {
      pushAssignmentsToFlashingWorkshop(assignments, project);
    }

    if (onUpdateProject) {
      try {
        onUpdateProject({
          ...project,
          materialOrders: [materialOrder, ...(project.materialOrders || [])]
        });
      } catch (error) {
        await voidServerNumber(allocation.id, 'The purchase order save failed.').catch(() => undefined);
        const message = failedNumberMessage(
          allocation,
          error instanceof Error ? error.message : 'The purchase order did not save.'
        );
        setOrderGuardIssues([message]);
        setDispatchedNotice(`Order blocked: ${message}`);
        return;
      }
    }

    onMarkOrdered({
      workshop: hasFlash,
      crm: true
    });

    setDispatchedNotice(
      `Saved BOM Order #${materialOrder.orderNumber} (${materialOrder.items.length} line item${
        materialOrder.items.length === 1 ? '' : 's'
      }) from current counts to ${project.title}. Not sent.`
    );
  };

  const handlePushToQuoteClick = async () => {
    if (!onPushBomToQuote || !showQuoteTab || isQuotePushBlocked || isPushingQuote) return;
    setIsPushingQuote(true);
    try {
      const stillRes = await captureRoofStillDataUrl({ maxEdgePx: 1600, timeoutMs: 800 });
      onPushBomToQuote({
        targetQuoteId,
        profile: quoteProfile,
        material: quoteMaterial,
        colorName: quoteColor,
        markupPercent: quoteMarkupPct,
        includeHardware: quoteIncHardware,
        includeUnderlay: quoteIncUnderlay,
        includeLabourEstimate: quoteIncLabour,
        replaceExistingSections: replaceQuoteSections,
        stillDataUrl: stillRes.dataUrl,
        stillCaptureFailed: stillRes.failed
      });
      const destLabel =
        targetQuoteId === 'new'
          ? 'new draft Quote'
          : openQuotes.find((q) => q.id === targetQuoteId)?.quoteNumber || 'Quote';
      setDispatchedNotice(
        `Pushed ${liveQuotePreview.rows.length} BOM line items (${formatNZDWithDecimals(
          liveQuotePreview.totalNZD
        )} incl. GST) into ${destLabel}.${stillRes.failed ? ' (Preview image unavailable — quantity push succeeded)' : ''}`
      );
    } catch (err) {
      setDispatchedNotice(
        err instanceof Error ? err.message : 'Unable to push Quote from EnvelopeSnapshot'
      );
    } finally {
      setIsPushingQuote(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[72] bg-ink/40  flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-4xl bg-surface border border-line text-ink rounded-t-3xl sm:rounded-xl shadow-none flex flex-col max-h-[92dvh] overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 border-b border-line bg-paper flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-bold uppercase tracking-wider text-success">
              {isInstalling
                ? 'Contractor Material Spec Sheet (Read-Only)'
                : lifecycleStage === 'measuring'
                ? 'Pre-Order Material Schedule · Site Measure'
                : 'Bill of Materials · Material & Quoting'}
            </div>
            <h3 className="text-base sm:text-lg font-bold text-ink truncate">
              {project ? `${project.projectNumber} · ${project.title}` : 'Roof Material List (BOM)'}
            </h3>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleDownloadBomCsv}
              className="px-3 py-2 rounded-xl bg-raised hover:bg-sunken text-ink text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Export CSV</span>
            </button>
            {onOpenFlashingOrders && !isInstalling && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenFlashingOrders();
                }}
                className="px-3 py-2 rounded-xl bg-raised hover:bg-sunken text-cobalt text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <span className="hidden sm:inline">CNC Queue</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-9 h-9 rounded-xl bg-raised hover:bg-sunken flex items-center justify-center text-muted hover:text-ink cursor-pointer"
              aria-label="Close BOM"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Mode Tabs: Material List · Order Pack · Quote Pricing (Quoting stage only) */}
        <div className="px-4 sm:px-5 py-2 border-b border-line bg-paper flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setModalTab('orders')}
            className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
              modalTab === 'orders'
                ? 'bg-cobalt text-white shadow-none'
                : 'bg-surface text-muted hover:text-ink border border-line'
            }`}
          >
            <ShoppingCart className="w-3.5 h-3.5" />
            <span>Material List</span>
          </button>
          <button
            type="button"
            onClick={() => setModalTab('order_pack')}
            className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
              modalTab === 'order_pack'
                ? 'bg-cobalt text-white shadow-none'
                : 'bg-surface text-muted hover:text-ink border border-line'
            }`}
          >
            <Lock className="w-3.5 h-3.5" />
            <span>Order Pack · CSV/JSON</span>
          </button>
          {showQuoteTab && (
            <button
              type="button"
              onClick={() => setModalTab('quote')}
              className={`px-3.5 py-2 min-h-[40px] rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer transition-all ${
                modalTab === 'quote'
                  ? 'bg-cobalt text-white shadow-none'
                  : 'bg-surface text-muted hover:text-ink border border-line'
              }`}
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              <span>Quote Pricing</span>
            </button>
          )}
          {measureLocked && (
            <span className="ml-auto text-[11px] font-bold text-warning flex items-center gap-1">
              <Lock className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Measure Locked · Quantities Frozen</span>
            </span>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {isBomAreaBlocked && (
            <div className="p-3.5 rounded-xl bg-danger-tint border border-danger/30 text-danger text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-danger shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-bold uppercase tracking-wider text-danger">
                  BOM / Quote Push Blocked — Area Sanity Check Failed
                </div>
                <div className="text-danger leading-relaxed">{bomAreaBlockMessage}</div>
              </div>
            </div>
          )}

          {isOrderScreenStale && currentOrderSource && (
            <div className="p-3.5 rounded-xl bg-warning-tint border border-warning/30 text-warning text-xs space-y-2">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold text-warning">
                    Counts changed since this order screen opened. Order is stale.
                  </div>
                  <div className="text-[11px] text-warning mt-0.5">
                    Update to current counts before saving an order. No order will be written from old counts.
                  </div>
                </div>
              </div>
              {orderStaleDiff.length > 0 && (
                <div className="rounded-xl bg-paper border border-warning/30 divide-y divide-line">
                  {orderStaleDiff.slice(0, 8).map((d) => (
                    <div key={d.key} className="px-2.5 py-1.5 flex items-start justify-between gap-2 tabular-nums">
                      <span className="text-[11px] text-warning break-words">{d.description}</span>
                      <span className={`font-mono font-bold text-[11px] shrink-0 ${
                        d.delta > 0 ? 'text-warning' : 'text-cobalt'
                      }`}>
                        {d.change === 'added' ? 'new ' : d.change === 'removed' ? 'removed ' : ''}
                        {d.previousQuantity !== d.currentQuantity
                          ? `${d.previousQuantity} → ${d.currentQuantity} (${d.delta > 0 ? '+' : ''}${d.delta})`
                          : d.currentQuantity}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <button
                type="button"
                onClick={handleUpdateOrderToCurrentCounts}
                className="min-h-[42px] px-3 rounded-xl bg-warning hover:bg-cobalt-hover text-white text-xs font-bold cursor-pointer"
              >
                Update to current counts
              </button>
            </div>
          )}

          {(orderGuardIssues.length > 0 || Boolean(currentOrderSource && (currentOrderSource.blockersCount > 0 || !currentOrderSource.canLockMeasure))) && (
            <div className="p-3.5 rounded-xl bg-danger-tint border border-danger/30 text-danger text-xs space-y-1.5">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-danger shrink-0 mt-0.5" />
                <div>
                  <div className="font-bold uppercase tracking-wider text-danger">
                    Ordering blocked — counts are not ready
                  </div>
                  {currentOrderSource && currentOrderSource.blockersCount > 0 && (
                    <div className="text-danger mt-0.5">
                      {Math.max(currentOrderSource.blockersCount, 1)} take-off blocker{currentOrderSource.blockersCount === 1 ? '' : 's'} open. Resolve them in the roof model first.
                    </div>
                  )}
                  {orderGuardIssues.length > 0 && (
                    <ul className="list-disc pl-4 mt-1 space-y-0.5 text-[11px] text-danger">
                      {orderGuardIssues.map((msg, idx) => (
                        <li key={idx}>{msg}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}

          {currentOrderSource && !hasScheduledRollFormDate(project!) && companySettings.rollForming.requireRollFormDateBeforeOrderLock && (
            <div className="p-3 rounded-xl bg-warning-tint border border-warning/30 text-warning text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
              <div>
                Roll-forming booking required before ordering ({companySettings.rollForming.workshopLocation}). Add a Rollforming Start date or job delivery date first.
              </div>
            </div>
          )}

          {dispatchedNotice && (
            <div className="p-3.5 rounded-xl bg-success-tint border border-success/30 text-success text-xs font-bold flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                <span>{dispatchedNotice}</span>
              </div>
              {onOpenFlashingOrders && !isInstalling && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenFlashingOrders();
                  }}
                  className="px-2.5 py-1 rounded-lg bg-cobalt text-white text-[11px] font-bold cursor-pointer shrink-0"
                >
                  View Queue
                </button>
              )}
            </div>
          )}

          {/* Plain Roofer Summary Strip */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="bg-surface border border-line rounded-xl p-3">
              <div className="text-[11px] font-bold uppercase text-muted">Roof Area</div>
              <div className="text-lg font-bold font-mono text-ink tabular-nums mt-0.5">
                {bom.totalRoofAreaM2.toFixed(1)} m²
              </div>
            </div>
            <div className="bg-surface border border-line rounded-xl p-3">
              <div className="text-[11px] font-bold uppercase text-muted">Roof Sheets</div>
              <div className="text-lg font-bold font-mono text-cobalt tabular-nums mt-0.5">
                {bom.totalSheetsCount} ({bom.totalOrderedLm.toFixed(1)}m)
              </div>
            </div>
            <div className="bg-surface border border-line rounded-xl p-3">
              <div className="text-[11px] font-bold uppercase text-muted">Flashings</div>
              <div className="text-lg font-bold font-mono text-success tabular-nums mt-0.5">
                {bom.totalFlashingSticks} pcs ({bom.totalFlashingLm.toFixed(1)}m)
              </div>
            </div>
            <div className="bg-surface border border-line rounded-xl p-3">
              <div className="text-[11px] font-bold uppercase text-muted">
                {unassignedKeyLines.length > 0 ? 'Needs Flashing' : 'Order Check'}
              </div>
              <div
                className={`text-lg font-bold font-mono tabular-nums mt-0.5 ${
                  unassignedKeyLines.length > 0 ? 'text-warning' : 'text-success'
                }`}
              >
                {unassignedKeyLines.length > 0
                  ? `${unassignedKeyLines.length} lines`
                  : `${bom.wastePercent}% true waste · ${bom.keptSpareCount ?? 0} spares kept`}
              </div>
            </div>
          </div>

          {modalTab === 'quote' && showQuoteTab ? (
            /* ===================== TAB 2: PUSH BOM TO QUOTE (Quoting stage only) ===================== */
            <div className="space-y-4">
              {isQuotePushBlocked && (
                <div className="p-3.5 rounded-xl bg-danger-tint border border-danger/30 text-danger text-xs font-semibold flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-danger shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-danger">
                      Quote push blocked until takeoff validation passes
                    </div>
                    <div className="text-[11px] text-danger mt-0.5">
                      {isBomAreaBlocked
                        ? bomAreaBlockMessage
                        : hasCompletenessBlockers
                        ? `Resolve ${completenessReport?.blockersCount || 1} completeness blocker(s) before pushing BOM to Quote.`
                        : 'Build roof faces before pushing BOM to Quote.'}
                    </div>
                  </div>
                </div>
              )}
              <div className="bg-surface border border-line rounded-xl p-4 space-y-3.5">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-cobalt">
                    Quote Profile, Material &amp; Margin
                  </h4>
                  <span className="text-[11px] font-mono text-muted">
                    {liveQuotePreview.rows.length} line items
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="text-[11px] font-bold uppercase text-muted block mb-1">
                      Destination Quote
                    </label>
                    <select
                      value={targetQuoteId}
                      onChange={(e) => setTargetQuoteId(e.target.value)}
                      className="w-full bg-paper border border-line rounded-xl px-3 py-2 text-xs font-semibold text-ink outline-none"
                    >
                      {openQuotes.map((q) => (
                        <option key={q.id} value={q.id}>
                          {q.quoteNumber} · {q.title || q.clientName} ({q.status})
                        </option>
                      ))}
                      <option value="new">+ Create Brand New Draft Quote</option>
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold uppercase text-muted block mb-1">
                      Roof Profile
                    </label>
                    <select
                      value={quoteProfile}
                      onChange={(e) => setQuoteProfile(e.target.value as RoofingProfile)}
                      className="w-full bg-paper border border-line rounded-xl px-3 py-2 text-xs font-semibold text-ink outline-none"
                    >
                      {MODULAR_TRAY_PROFILES.map((p) => (
                        <option key={p.profile} value={p.profile}>
                          {p.profile}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold uppercase text-muted block mb-1">
                      Coil Material
                    </label>
                    <select
                      value={quoteMaterial}
                      onChange={(e) => setQuoteMaterial(e.target.value as CoilMaterial)}
                      className="w-full bg-paper border border-line rounded-xl px-3 py-2 text-xs font-semibold text-ink outline-none"
                    >
                      {MODULAR_COIL_MATERIALS.map((m) => (
                        <option key={m.code} value={m.material}>
                          {m.material}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="text-[11px] font-bold uppercase text-muted block mb-1">
                        Colour
                      </label>
                      <input
                        type="text"
                        value={quoteColor}
                        onChange={(e) => setQuoteColor(e.target.value)}
                        className="w-full bg-paper border border-line rounded-xl px-3 py-2 text-xs font-semibold text-ink outline-none"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold uppercase text-muted block mb-1">
                        Markup (%)
                      </label>
                      <input
                        type="number"
                        step="1"
                        min="0"
                        max="80"
                        value={quoteMarkupPct}
                        onChange={(e) => setQuoteMarkupPct(Math.max(0, +e.target.value || 0))}
                        className="w-full bg-paper border border-line rounded-xl px-3 py-2 text-xs font-mono font-bold text-ink outline-none"
                      />
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={quoteIncHardware}
                      onChange={(e) => setQuoteIncHardware(e.target.checked)}
                      className="accent-warning w-4 h-4"
                    />
                    <span className="font-semibold text-ink">
                      Screws &amp; Closures ({bom.estimatedScrewBoxes} boxes)
                    </span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={quoteIncUnderlay}
                      onChange={(e) => setQuoteIncUnderlay(e.target.checked)}
                      className="accent-cobalt w-4 h-4"
                    />
                    <span className="font-semibold text-ink">
                      Underlay ({bom.estimatedUnderlayRolls} rolls)
                    </span>
                  </label>

                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={quoteIncLabour}
                      onChange={(e) => setQuoteIncLabour(e.target.checked)}
                      className="accent-cobalt w-4 h-4"
                    />
                    <span className="font-semibold text-ink">Install Labour</span>
                  </label>

                  {targetQuoteId !== 'new' && (
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={replaceQuoteSections}
                        onChange={(e) => setReplaceQuoteSections(e.target.checked)}
                        className="accent-danger w-4 h-4"
                      />
                      <span className="font-semibold text-ink-2">
                        Replace existing quote rows
                      </span>
                    </label>
                  )}
                </div>
              </div>

              {/* Live Generated Quote Preview */}
              <div className="bg-surface border border-line rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold uppercase tracking-wider text-ink-2">
                    Quote Sell Summary
                  </span>
                  <span className="text-xs font-mono text-muted tabular-nums">
                    Cost: {formatNZDWithDecimals(liveQuotePreview.costTotalNZD)}
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono tabular-nums">
                  <div className="bg-paper border border-line rounded-xl p-2.5">
                    <div className="text-[11px] font-sans text-muted">Roof Sheets</div>
                    <div className="font-bold text-ink mt-0.5">
                      {formatNZDWithDecimals(liveQuotePreview.materialTotalNZD)}
                    </div>
                  </div>
                  <div className="bg-paper border border-line rounded-xl p-2.5">
                    <div className="text-[11px] font-sans text-muted">Flashings</div>
                    <div className="font-bold text-success mt-0.5">
                      {formatNZDWithDecimals(liveQuotePreview.flashingsTotalNZD)}
                    </div>
                  </div>
                  <div className="bg-paper border border-line rounded-xl p-2.5">
                    <div className="text-[11px] font-sans text-muted">Screws &amp; UL</div>
                    <div className="font-bold text-warning mt-0.5">
                      {formatNZDWithDecimals(liveQuotePreview.hardwareTotalNZD)}
                    </div>
                  </div>
                  <div className="bg-paper border border-line rounded-xl p-2.5">
                    <div className="text-[11px] font-sans text-muted">Install Labour</div>
                    <div className="font-bold text-cobalt mt-0.5">
                      {formatNZDWithDecimals(liveQuotePreview.labourTotalNZD)}
                    </div>
                  </div>
                </div>

                <div className="pt-2 border-t border-line flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
                  <div className="text-muted">
                    Excl. GST:{' '}
                    <strong className="text-ink">
                      {formatNZDWithDecimals(liveQuotePreview.subtotalNZD)}
                    </strong>{' '}
                    · GST: {formatNZDWithDecimals(liveQuotePreview.gstNZD)}
                  </div>
                  <div className="text-base font-bold text-success">
                    Quote Total: {formatNZDWithDecimals(liveQuotePreview.totalNZD)}
                  </div>
                </div>
              </div>
            </div>
          ) : modalTab === 'order_pack' ? (
            /* ===================== TAB: COMMERCIAL-NEUTRAL ORDER PACK ===================== */
            <div className="space-y-4">
              {!orderPackGate.ok ? (
                <PriceBookStop
                  compact
                  result={orderPackGate}
                  action="Building or exporting the order pack is stopped until the shared price book has a price for every product this job needs."
                />
              ) : null}
              <div className="bg-surface border border-line rounded-xl p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded-md text-[11px] font-bold uppercase border ${
                          resolvedOrderPack.locked
                            ? 'bg-warning-tint text-warning border-warning/30'
                            : 'bg-raised text-ink-2 border-line'
                        }`}
                      >
                        {resolvedOrderPack.locked ? 'Locked Order Pack' : 'Draft Preview (Unlockable)'}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-cobalt-tint border border-line-strong text-cobalt text-[11px] font-bold">
                        {(resolvedOrderPack.assumptions.sheetOrderMode || activeOrderMode) === 'practical'
                          ? 'Practical (Site Cut List)'
                          : 'Optimized (Tight Nest)'}
                      </span>
                      <span className="text-[11px] font-mono text-success font-bold">
                        Quantities &amp; Product Codes Only · Zero $
                      </span>
                    </div>
                    <div className="text-xs text-ink-2">
                      {resolvedOrderPack.assumptions.profile} · {resolvedOrderPack.assumptions.material} ·{' '}
                      {resolvedOrderPack.assumptions.color}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void handleDownloadOrderPackCsv()}
                      className="px-3.5 py-2 rounded-xl bg-cobalt hover:bg-cobalt-hover text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export Order Pack CSV</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleDownloadOrderPackJson()}
                      className="px-3.5 py-2 rounded-xl bg-cobalt hover:bg-cobalt-hover text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export JSON</span>
                    </button>
                    {assignments.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleDownloadFlashingShopPackPdf()}
                          className="px-3.5 py-2 rounded-xl bg-cobalt hover:bg-cobalt-hover text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>Shop Pack PDF</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDownloadFlashingCutListCsv()}
                          className="px-3.5 py-2 rounded-xl bg-raised hover:bg-sunken border border-line text-ink text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Cut-List CSV</span>
                        </button>
                      </>
                    )}
                    {project?.driveFolderId && (
                      <button
                        type="button"
                        disabled={!getGoogleDriveAccessToken() || isSavingPackToDrive}
                        onClick={() => void handleSaveOrderPackToDriveOnly()}
                        title={
                          getGoogleDriveAccessToken()
                            ? 'Upload Order Pack CSV directly to the linked Google Drive folder'
                            : 'Connect Google Drive on the project folder panel to enable direct Drive saves'
                        }
                        className="px-3.5 py-2 rounded-xl bg-raised hover:bg-sunken disabled:opacity-50 disabled:cursor-not-allowed border border-line text-cobalt text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <FolderUp className="w-3.5 h-3.5" />
                        <span>{isSavingPackToDrive ? 'Saving...' : 'Save to Drive'}</span>
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted pt-1.5 border-t border-line">
                  <span>
                    {resolvedOrderPack.assumptions.sheetOrderAssumption ||
                      getSheetOrderAssumptionText(
                        resolvedOrderPack.assumptions.sheetOrderMode || activeOrderMode
                      )}
                  </span>
                  {(resolvedOrderPack.assumptions.comparisonSummary || resolvedComparison) && (
                    <span className="font-mono text-ink-2 tabular-nums">
                      Practical:{' '}
                      {(
                        resolvedOrderPack.assumptions.comparisonSummary || resolvedComparison!
                      ).practicalOrderedLm.toFixed(1)}{' '}
                      lm (
                      {(
                        resolvedOrderPack.assumptions.comparisonSummary || resolvedComparison!
                      ).practicalDistinctLengths}{' '}
                      len) · Optimized:{' '}
                      {(
                        resolvedOrderPack.assumptions.comparisonSummary || resolvedComparison!
                      ).optimizedOrderedLm.toFixed(1)}{' '}
                      lm (
                      {(
                        resolvedOrderPack.assumptions.comparisonSummary || resolvedComparison!
                      ).optimizedDistinctLengths}{' '}
                      len)
                    </span>
                  )}
                </div>
              </div>

              {/* Sheets Schedule */}
              <div className="bg-surface border border-line rounded-xl p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-ink">
                    1. Sheet Schedule ({resolvedOrderPack.totals.totalSheets} sheets ·{' '}
                    {resolvedOrderPack.totals.totalOrderedLm.toFixed(3)} lm ordered)
                  </div>
                  {!measureLocked && !isInstalling && onChangeSheetOrderMode && (
                    <div className="inline-flex rounded-xl bg-paper border border-line p-0.5">
                      <button
                        type="button"
                        onClick={() => onChangeSheetOrderMode('practical')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                          activeOrderMode === 'practical'
                            ? 'bg-cobalt text-white shadow-none'
                            : 'text-muted hover:text-ink'
                        }`}
                      >
                        Practical (Site Cut List)
                      </button>
                      <button
                        type="button"
                        onClick={() => onChangeSheetOrderMode('optimized')}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                          activeOrderMode === 'optimized'
                            ? 'bg-cobalt text-white shadow-none'
                            : 'text-muted hover:text-ink'
                        }`}
                      >
                        Optimized (Tight Nest)
                      </button>
                    </div>
                  )}
                </div>
                <div className="overflow-x-auto border border-line rounded-xl bg-paper">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-surface text-muted uppercase text-[11px] font-bold border-b border-line">
                      <tr>
                        <th className="py-2 px-3">Code</th>
                        <th className="py-2 px-3 text-right">Qty</th>
                        <th className="py-2 px-3 text-right">Order Cut</th>
                        <th className="py-2 px-3">Faces &amp; Cut Details</th>
                        <th className="py-2 px-3 text-right">Total lm</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line font-mono tabular-nums">
                      {resolvedOrderPack.sheets.map((sh) => {
                        const cutDetails = sh.cut_details || [];
                        const hasCutDowns = cutDetails.some((d) => d.requiredCutMm < sh.length_mm - 2);
                        const isExpanded = expandedOrderPackGroupMm === sh.length_mm;
                        return (
                          <React.Fragment key={`${sh.code}-${sh.length_mm}`}>
                            <tr>
                              <td className="py-2 px-3 font-bold text-cobalt whitespace-nowrap">{sh.code}</td>
                              <td className="py-2 px-3 text-right font-bold text-ink">{sh.qty}</td>
                              <td className="py-2 px-3 text-right font-bold text-ink whitespace-nowrap">
                                {sh.length_mm}mm
                              </td>
                              <td className="py-2 px-3 font-sans text-ink-2">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span>{sh.notes}</span>
                                  {sh.is_override && (
                                    <span className="px-1.5 py-0.5 rounded bg-success-tint text-success border border-success/30 text-[11px] font-bold">
                                      Site Override (was {sh.modeled_length_mm}mm)
                                    </span>
                                  )}
                                  {hasCutDowns && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setExpandedOrderPackGroupMm(isExpanded ? null : sh.length_mm)
                                      }
                                      className="px-2 py-0.5 rounded bg-surface hover:bg-raised border border-line text-[11px] font-bold text-cobalt cursor-pointer inline-flex items-center gap-1"
                                    >
                                      <span>
                                        {isExpanded
                                          ? 'Hide cut details'
                                          : `Cut details (${cutDetails.length})`}
                                      </span>
                                      {isExpanded ? (
                                        <ChevronUp className="w-3 h-3" />
                                      ) : (
                                        <ChevronDown className="w-3 h-3" />
                                      )}
                                    </button>
                                  )}
                                </div>
                              </td>
                              <td className="py-2 px-3 text-right font-bold text-success whitespace-nowrap">
                                {sh.total_lm.toFixed(3)}
                              </td>
                            </tr>
                            {isExpanded && cutDetails.length > 0 && (
                              <tr className="bg-surface">
                                <td colSpan={5} className="px-3 py-2 text-[11px] text-ink-2">
                                  <div className="space-y-1">
                                    {cutDetails.map((d) => (
                                      <div
                                        key={`${d.faceCode}-${d.requiredCutMm}`}
                                        className="flex items-center justify-between gap-2"
                                      >
                                        <span>
                                          {d.qty} × <strong className="text-ink">{d.requiredCutMm} mm</strong>{' '}
                                          <span className="font-sans text-muted">
                                            ({d.faceCode} · {d.faceName})
                                          </span>
                                        </span>
                                        <span className="font-sans text-[11px] text-cobalt">
                                          {d.requiredCutMm < sh.length_mm - 2
                                            ? `cut from ${sh.length_mm}mm`
                                            : `full ${sh.length_mm}mm run`}
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </React.Fragment>
                        );
                      })}
                    </tbody>
                    <tfoot className="bg-surface border-t border-line font-mono tabular-nums">
                      <tr>
                        <td className="py-2 px-3 font-bold text-cobalt" colSpan={4}>
                          Reconciled Sheet Sum ({resolvedOrderPack.totals.totalSheets} sheets ·{' '}
                          {resolvedOrderPack.totals.offcutsReusedCount} offcuts repressed separately)
                        </td>
                        <td className="py-2 px-3 text-right font-bold text-cobalt">
                          {resolvedOrderPack.totals.totalOrderedLm.toFixed(3)} lm
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {/* Flashings Schedule */}
              <div className="bg-surface border border-line rounded-xl p-4 space-y-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-ink">
                  2. Grouped Flashing Schedule ({resolvedOrderPack.totals.flashingSticks} sticks ·{' '}
                  {resolvedOrderPack.totals.flashingTotalLm.toFixed(2)} lm)
                </div>
                {resolvedOrderPack.flashings.length === 0 ? (
                  <div className="text-xs text-muted p-3 rounded-xl bg-paper border border-line">
                    No flashing assignments recorded yet.
                  </div>
                ) : (
                  <div className="overflow-x-auto border border-line rounded-xl bg-paper">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-surface text-muted uppercase text-[11px] font-bold border-b border-line">
                        <tr>
                          <th className="py-2 px-3">Code</th>
                          <th className="py-2 px-3">Profile &amp; Bends</th>
                          <th className="py-2 px-3 text-right">Cover</th>
                          <th className="py-2 px-3 text-right">Qty × Stick</th>
                          <th className="py-2 px-3 text-right">Total lm</th>
                          <th className="py-2 px-3">Runs &amp; Shop Notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line font-mono tabular-nums">
                        {resolvedOrderPack.flashings.map((fl, idx) => (
                          <tr key={`${fl.code}-${fl.length_mm}-${fl.cover_mm ?? 0}-${idx}`}>
                            <td className="py-2 px-3 font-bold text-cobalt whitespace-nowrap">
                              {fl.code}
                              {fl.source === 'rule' && (
                                <span className="ml-1.5 text-[11px] px-1.5 py-0.5 rounded bg-success-tint text-success font-sans uppercase">
                                  Rule
                                </span>
                              )}
                            </td>
                            <td className="py-2 px-3 font-sans">
                              <div className="font-bold text-ink">{fl.description}</div>
                              <div className="text-[11px] font-mono text-muted">
                                {fl.girth_tier} · {fl.color}
                                {fl.key_angles_deg.length > 0
                                  ? ` · [${fl.key_angles_deg.join('°/')}°]`
                                  : ''}
                              </div>
                            </td>
                            <td className="py-2 px-3 text-right font-mono text-ink-2 whitespace-nowrap">
                              {fl.cover_mm ? `${fl.cover_mm}mm` : '—'}
                            </td>
                            <td className="py-2 px-3 text-right font-bold text-ink whitespace-nowrap">
                              {fl.qty} × {fl.length_mm}mm
                            </td>
                            <td className="py-2 px-3 text-right font-bold text-success whitespace-nowrap">
                              {fl.total_lm.toFixed(2)}
                            </td>
                            <td className="py-2 px-3 font-sans text-ink-2">
                              <div>{fl.notes}</div>
                              {fl.shop_notes && (
                                <div className="text-[11px] text-warning mt-0.5">{fl.shop_notes}</div>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Penetrations & Hardware */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="bg-surface border border-line rounded-xl p-4 space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-ink">
                    3. Penetrations ({resolvedOrderPack.penetrations.length})
                  </div>
                  {resolvedOrderPack.penetrations.length === 0 ? (
                    <div className="text-xs text-muted">None modeled</div>
                  ) : (
                    <div className="space-y-1.5 text-xs">
                      {resolvedOrderPack.penetrations.map((pen) => (
                        <div
                          key={pen.id}
                          className="p-2 rounded-xl bg-paper border border-line flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="font-mono font-bold text-cobalt">{pen.code}</div>
                            <div className="text-[11px] text-muted truncate">{pen.notes}</div>
                          </div>
                          <span className="font-mono font-bold text-ink shrink-0">1 ea</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="bg-surface border border-line rounded-xl p-4 space-y-2">
                  <div className="text-xs font-bold uppercase tracking-wider text-ink">
                    4. Hardware &amp; Underlay
                  </div>
                  <div className="space-y-1.5 text-xs">
                    {resolvedOrderPack.hardware.map((hw) => (
                      <div
                        key={hw.code}
                        className="p-2 rounded-xl bg-paper border border-line flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <div className="font-mono font-bold text-cobalt">{hw.code}</div>
                          <div className="text-[11px] text-ink-2 truncate">{hw.description}</div>
                        </div>
                        <span className="font-mono font-bold text-ink shrink-0">
                          {hw.qty} {hw.unit}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Wall Cladding & Openings Schedule (when present) */}
              {resolvedOrderPack.walls && (
                <div className="bg-surface border border-line rounded-xl p-4 space-y-2.5">
                  <div className="text-xs font-bold uppercase tracking-wider text-ink">
                    5. Wall Cladding &amp; Returns ({resolvedOrderPack.walls.detailedFaces}/
                    {resolvedOrderPack.walls.totalFaces} faces ·{' '}
                    {resolvedOrderPack.walls.totalNetAreaM2.toFixed(1)} m² net ·{' '}
                    {resolvedOrderPack.walls.returnFacesCount} returns)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
                    {resolvedOrderPack.walls.byCladding.map((wl) => (
                      <div
                        key={wl.code}
                        className="p-2.5 rounded-xl bg-paper border border-line flex items-center justify-between gap-2"
                      >
                        <div>
                          <div className="font-mono font-bold text-success">{wl.code}</div>
                          <div className="text-ink-2 font-semibold">{wl.description}</div>
                          <div className="text-[11px] text-muted">{wl.notes}</div>
                        </div>
                        <span className="font-mono font-bold text-ink">
                          {wl.net_area_m2.toFixed(1)} m²
                        </span>
                      </div>
                    ))}
                  </div>
                  {resolvedOrderPack.walls.openingsSchedule.length > 0 && (
                    <div className="text-[11px] font-mono text-ink-2 bg-paper border border-line rounded-xl p-2.5">
                      Openings ({resolvedOrderPack.walls.openingsSchedule.length}):{' '}
                      {resolvedOrderPack.walls.openingsSchedule
                        .map((op) => `${op.wall_code} ${op.label} ${op.width_mm}×${op.height_mm}mm`)
                        .join(' · ')}
                    </div>
                  )}
                </div>
              )}

              {/* Assumptions & Completeness */}
              <div className="bg-paper border border-line rounded-xl p-3.5 text-[11px] text-muted flex flex-wrap items-center justify-between gap-2">
                <span>
                  Cover {resolvedOrderPack.assumptions.coverWidthMm}mm · End-lap{' '}
                  {resolvedOrderPack.assumptions.endLapMm}mm · Overhang{' '}
                  {resolvedOrderPack.assumptions.overhangMm}mm ·{' '}
                  {resolvedOrderPack.assumptions.productCodePolicy}
                </span>
                <span className="font-mono font-bold text-ink-2">
                  Blockers: {resolvedOrderPack.completenessReport.blockersCount} · Warnings:{' '}
                  {resolvedOrderPack.completenessReport.warningsCount}
                </span>
              </div>
            </div>
          ) : (
            /* ===================== TAB 1: CLEAN PLAIN-ENGLISH MATERIAL ORDER SHEET ===================== */
            <div className="space-y-4">
              {/* 1. Roof Sheets to Order */}
              {bom.sheetGroups.length > 0 && (
                <div className="bg-surface border border-line rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-xs font-bold uppercase tracking-wider text-ink">
                          1. Roof Sheets to Order ({bom.totalSheetsCount} Sheets · {bom.totalOrderedLm.toFixed(1)} lm ordered)
                        </h4>
                        <span className="px-2 py-0.5 rounded-md bg-cobalt-tint border border-line-strong text-cobalt text-[11px] font-bold">
                          {activeOrderMode === 'practical' ? 'Practical (Site Cut List)' : 'Optimized (Tight Nest)'}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted mt-0.5 font-mono tabular-nums">
                        {project?.profile || 'TRS Corrugate 0.55mm'} · {project?.colorName || 'FlaxPod'} · Net roof {bom.totalNetRoofLm.toFixed(1)} lm · {bom.totalOffcutsReused ?? 0} offcuts repressed (+{bom.savedOffcutLm.toFixed(1)}m saved)
                      </p>
                    </div>
                    {!measureLocked && !isInstalling && onChangeSheetOrderMode && (
                      <div className="inline-flex rounded-xl bg-paper border border-line p-0.5">
                        <button
                          type="button"
                          onClick={() => onChangeSheetOrderMode('practical')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                            activeOrderMode === 'practical'
                              ? 'bg-cobalt text-white shadow-none'
                              : 'text-muted hover:text-ink'
                          }`}
                        >
                          Practical (Site Cut List)
                        </button>
                        <button
                          type="button"
                          onClick={() => onChangeSheetOrderMode('optimized')}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer transition-colors ${
                            activeOrderMode === 'optimized'
                              ? 'bg-cobalt text-white shadow-none'
                              : 'text-muted hover:text-ink'
                          }`}
                        >
                          Optimized (Tight Nest)
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted bg-paper border border-line rounded-xl px-3 py-2">
                    <span>{bom.sheetOrderAssumption || getSheetOrderAssumptionText(activeOrderMode)}</span>
                    {resolvedComparison && (
                      <span className="font-mono text-ink-2 tabular-nums">
                        Practical: {resolvedComparison.practicalOrderedLm.toFixed(1)} lm ({resolvedComparison.practicalDistinctLengths} len) · Optimized: {resolvedComparison.optimizedOrderedLm.toFixed(1)} lm ({resolvedComparison.optimizedDistinctLengths} len)
                      </span>
                    )}
                  </div>

                  <div className="overflow-x-auto border border-line rounded-xl bg-paper">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-surface text-muted uppercase text-[11px] font-bold border-b border-line">
                        <tr>
                          <th className="py-2 px-3">Qty</th>
                          <th className="py-2 px-3">Sheet Cut Length</th>
                          <th className="py-2 px-3">Goes On Faces</th>
                          <th className="py-2 px-3 text-right">Total Metres</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line font-mono tabular-nums">
                        {bom.sheetGroups.map((grp) => {
                          const cutDetails = grp.cutDetails || [];
                          const hasCutDowns = cutDetails.some((d) => d.requiredCutMm < grp.lengthMm - 2);
                          const isExpanded = expandedBomGroupMm === grp.lengthMm;
                          return (
                            <React.Fragment key={grp.lengthMm}>
                              <tr className="hover:bg-raised">
                                <td className="py-2 px-3 font-bold text-ink">{grp.count} @</td>
                                <td className="py-2 px-3 font-bold text-cobalt">
                                  {grp.lengthMm} mm ({grp.lengthMm % 10 !== 0 ? grp.lengthM.toFixed(3) : grp.lengthM.toFixed(2)}m)
                                  {grp.hasSiteOverride && (
                                    <span className="ml-2 px-1.5 py-0.5 rounded bg-success-tint text-success border border-success/30 text-[11px] font-sans font-bold">
                                      Site Override (was {grp.modeledLengthMm}mm)
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-3 font-sans text-ink-2">
                                  <div className="flex flex-wrap items-center gap-2">
                                    <span>
                                      Faces {grp.targetCodes.join(', ') || 'Main'}
                                      {grp.hasOffcutHarvest ? ' · includes repressed offcut' : ''}
                                    </span>
                                    {hasCutDowns && (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setExpandedBomGroupMm(isExpanded ? null : grp.lengthMm)
                                        }
                                        className="px-2 py-0.5 rounded bg-surface hover:bg-raised border border-line text-[11px] font-bold text-cobalt cursor-pointer inline-flex items-center gap-1"
                                      >
                                        <span>
                                          {isExpanded
                                            ? 'Hide cuts'
                                            : `Cut breakdown (${cutDetails.length})`}
                                        </span>
                                        {isExpanded ? (
                                          <ChevronUp className="w-3 h-3" />
                                        ) : (
                                          <ChevronDown className="w-3 h-3" />
                                        )}
                                      </button>
                                    )}
                                  </div>
                                </td>
                                <td className="py-2 px-3 text-right font-bold text-ink">
                                  {(grp.count * grp.lengthM).toFixed(2)} lm
                                </td>
                              </tr>
                              {isExpanded && cutDetails.length > 0 && (
                                <tr className="bg-surface">
                                  <td colSpan={4} className="px-3 py-2 text-[11px] text-ink-2">
                                    <div className="space-y-1">
                                      {cutDetails.map((d) => (
                                        <div
                                          key={`${d.faceCode}-${d.requiredCutMm}`}
                                          className="flex items-center justify-between gap-2"
                                        >
                                          <span>
                                            {d.qty} × <strong className="text-ink">{d.requiredCutMm} mm</strong>{' '}
                                            <span className="font-sans text-muted">
                                              ({d.faceCode} · {d.faceName})
                                            </span>
                                          </span>
                                          <span className="font-sans text-[11px] text-cobalt">
                                            {d.requiredCutMm < grp.lengthMm - 2
                                              ? `cut from ${grp.lengthMm}mm`
                                              : `full ${grp.lengthMm}mm run`}
                                          </span>
                                        </div>
                                      ))}
                                    </div>
                                  </td>
                                </tr>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                      <tfoot className="bg-surface border-t border-line font-mono tabular-nums">
                        <tr>
                          <td className="py-2 px-3 font-bold text-cobalt" colSpan={3}>
                            {bom.totalSheetsCount} sheets ordered · {bom.totalOffcutsReused ?? 0} offcuts repressed separately
                          </td>
                          <td className="py-2 px-3 text-right font-bold text-cobalt">
                            {bom.totalOrderedLm.toFixed(2)} lm
                          </td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </div>
              )}

              {/* 2. Flashings to Order / Fold */}
              <div className="bg-surface border border-line rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-ink">
                      2. Flashings ({assignments.length} Assigned · {bom.totalFlashingLm.toFixed(1)} m total)
                    </h4>
                    <p className="text-[11px] text-muted mt-0.5">
                      Includes ridge, hip, valley, barge, and apron lengths measured from roof slopes
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {!measureLocked && !isInstalling && staleFlashingReport?.hasChanges && onSyncStaleFlashings && (
                      <button
                        type="button"
                        onClick={onSyncStaleFlashings}
                        className="px-3 py-1.5 rounded-xl bg-cobalt hover:bg-cobalt-hover text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Sync {staleFlashingReport.staleItems.length + staleFlashingReport.orphanAssignments.length} Changed Edge(s)</span>
                      </button>
                    )}
                    {assignments.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleDownloadFlashingShopPackPdf()}
                          className="px-3 py-1.5 rounded-xl bg-cobalt hover:bg-cobalt-hover text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          <span>Shop Pack PDF</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDownloadFlashingCutListCsv()}
                          className="px-3 py-1.5 rounded-xl bg-raised hover:bg-sunken border border-line text-ink text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>Cut List CSV</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDownloadFlashingCutListJson()}
                          className="px-3 py-1.5 rounded-xl bg-raised hover:bg-sunken border border-line text-cobalt text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>CNC JSON</span>
                        </button>
                      </>
                    )}
                    {assignments.length > 0 && !isInstalling && (
                      <button
                        type="button"
                        onClick={handleSendToWorkshop}
                        className="px-3 py-1.5 rounded-xl bg-cobalt hover:bg-cobalt-hover text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>Send to CNC Folding</span>
                      </button>
                    )}
                  </div>
                </div>

                {assignments.length === 0 ? (
                  <div className="p-4 rounded-xl border border-dashed border-line bg-paper text-center space-y-1">
                    <div className="text-xs font-bold text-ink-2">
                      No flashing profiles assigned yet
                    </div>
                    <p className="text-[11px] text-muted">
                      Tap Assign on any roof line below or on the Plan before ordering.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {assignments.map((assign) => {
                      const matchedProfile = libraryProfiles.find(
                        (p) => p.id === assign.profileId
                      );
                      const matchingLine = assignableLines.find(
                        (l) => l.lineId === assign.lineId
                      );
                      return (
                        <div
                          key={assign.id}
                          className="p-3 rounded-xl bg-paper border border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {matchedProfile && (
                              <div className="w-20 shrink-0 bg-white rounded-lg overflow-hidden">
                                <ProfileThumbnail profile={matchedProfile} />
                              </div>
                            )}
                            <div className="space-y-0.5 min-w-0">
                              <div className="text-xs font-bold text-ink truncate">
                                {assign.lineLabel} · {getFlashingKindDisplayLabel(assign.flashingKind)}
                              </div>
                              <div className="text-xs font-semibold text-cobalt truncate">
                                [{resolveFlashingProductCode({ profileId: assign.profileId, flashingKind: assign.flashingKind, explicitCode: assign.productCode, blankWidthMm: assign.developedBlankWidthMm })}] {assign.profileName}
                              </div>
                              <div className="text-[11px] font-mono text-ink-2 tabular-nums">
                                Order: <strong className="text-ink">{assign.quantity} × {assign.pieceLengthLm.toFixed(2)}m</strong> ({assign.totalLinearMetres.toFixed(1)}m total) · Girth {assign.developedBlankWidthMm || 350}mm{assign.bendCount !== undefined ? ` · ${assign.bendCount} bends` : ''}{assign.hasHemCrush ? ' · Hem/Crush' : ''} · {assign.colorName || 'FlaxPod'}
                              </div>
                            </div>
                          </div>

                          {!isInstalling && (
                            <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
                              {(assign.orderedToWorkshop || assign.orderedToCrm) && (
                                <span className="text-[11px] font-bold text-success flex items-center gap-1 pr-1">
                                  <Check className="w-3.5 h-3.5" />
                                  <span>Queued</span>
                                </span>
                              )}
                              {matchingLine && !measureLocked && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onClose();
                                    onSelectLineToAssign(matchingLine);
                                  }}
                                  className="px-2.5 py-1.5 rounded-xl bg-raised hover:bg-sunken text-xs font-bold text-ink cursor-pointer"
                                >
                                  Edit
                                </button>
                              )}
                              {!measureLocked && (
                                <button
                                  type="button"
                                  onClick={() => onRemoveAssignment(assign.lineId)}
                                  className="p-1.5 rounded-xl bg-raised hover:bg-danger-tint text-muted hover:text-danger cursor-pointer"
                                  title="Remove assignment"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Grouped Flashing Coil Roll-Up */}
                {flashingRollup.length > 0 && (
                  <div className="pt-2 space-y-2 border-t border-line">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-bold uppercase tracking-wider text-cobalt">
                        Grouped Flashing Coil Roll-Up ({flashingRollup.length} coil spec
                        {flashingRollup.length === 1 ? '' : 's'})
                      </span>
                      <span className="text-[11px] font-mono text-muted tabular-nums">
                        {flashingRollup.reduce((s, r) => s + r.totalPieces, 0)} sticks ·{' '}
                        {flashingRollup.reduce((s, r) => s + r.totalLinearMetres, 0).toFixed(2)} lm ·{' '}
                        {flashingRollup.reduce((s, r) => s + r.estimatedWeightKg, 0).toFixed(1)} kg est.
                      </span>
                    </div>
                    <div className="overflow-x-auto border border-line rounded-xl bg-paper">
                      <table className="w-full text-left text-xs">
                        <thead className="bg-surface text-muted uppercase text-[11px] font-bold border-b border-line">
                          <tr>
                            <th className="py-2 px-3">Profile</th>
                            <th className="py-2 px-3">Colour · Material</th>
                            <th className="py-2 px-3 text-right">Blank / Slit</th>
                            <th className="py-2 px-3 text-right">Sticks</th>
                            <th className="py-2 px-3 text-right">Total lm</th>
                            <th className="py-2 px-3 text-right">Est. Mass</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line font-mono tabular-nums">
                          {flashingRollup.map((row) => (
                            <tr
                              key={row.rollupKey}
                              className="hover:bg-raised"
                            >
                              <td className="py-2 px-3 font-sans">
                                <div className="font-bold text-ink">{row.profileName}</div>
                                <div className="text-[11px] font-mono text-cobalt">
                                  {resolveFlashingProductCode({
                                    profileId: row.profileId,
                                    flashingKind: 'apron',
                                    blankWidthMm: row.blankWidthMm
                                  })}{' '}
                                  · {row.girthTier}
                                </div>
                              </td>
                              <td className="py-2 px-3 font-sans text-ink-2">
                                {row.colorName} · {row.material}
                              </td>
                              <td className="py-2 px-3 text-right text-ink whitespace-nowrap">
                                {row.isTapered && row.startBlankWidthMm && row.endBlankWidthMm
                                  ? `${row.startBlankWidthMm}→${row.endBlankWidthMm}mm`
                                  : `${row.blankWidthMm}mm`}{' '}
                                / {row.recommendedSlitWidthMm}mm
                              </td>
                              <td className="py-2 px-3 text-right font-bold text-ink whitespace-nowrap">
                                {row.totalPieces}
                              </td>
                              <td className="py-2 px-3 text-right font-bold text-success whitespace-nowrap">
                                {row.totalLinearMetres.toFixed(2)}
                              </td>
                              <td className="py-2 px-3 text-right text-ink-2 whitespace-nowrap">
                                {row.estimatedWeightKg.toFixed(1)} kg
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                {/* Unassigned Key Lines */}
                {!measureLocked && !isInstalling && unassignedKeyLines.length > 0 && (
                  <div className="pt-2 space-y-2 border-t border-line">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-warning">
                      Still Needs Flashing Profile ({unassignedKeyLines.length})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {unassignedKeyLines.map((line) => {
                        const hasRule =
                          flashingRuleSet && flashingRuleContext
                            ? Boolean(
                                resolveMatchingFlashingRule(
                                  flashingRuleSet.rules,
                                  line.flashingKind,
                                  flashingRuleContext
                                )
                              )
                            : true;
                        return (
                          <div
                            key={line.lineId}
                            className={`p-2.5 rounded-xl bg-paper border flex items-center justify-between gap-2 ${
                              hasRule ? 'border-warning/30' : 'border-danger/30'
                            }`}
                          >
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-xs font-bold text-ink truncate">
                                  {line.label}
                                </span>
                                {!hasRule && (
                                  <span className="px-1.5 py-0.5 rounded bg-danger-tint border border-danger/30 text-danger text-[11px] font-bold shrink-0">
                                    No rule
                                  </span>
                                )}
                              </div>
                              <div className="text-[11px] font-mono text-muted tabular-nums">
                                {getFlashingKindDisplayLabel(line.flashingKind)} · {line.trueSlopeLengthM.toFixed(2)}m slope run
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onSelectLineToAssign(line);
                              }}
                              className="px-2.5 py-1.5 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                            >
                              <PenTool className="w-3 h-3" />
                              <span>Assign</span>
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {!measureLocked && !isInstalling && unassignedEaves.length > 0 && (
                  <details className="bg-paper border border-line rounded-xl p-2.5">
                    <summary className="text-xs font-bold text-muted cursor-pointer select-none">
                      Optional Eaves Drip Starters ({unassignedEaves.length} edges)
                    </summary>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-2">
                      {unassignedEaves.map((line) => (
                        <div
                          key={line.lineId}
                          className="p-2 rounded-lg bg-surface border border-line flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-ink-2 truncate">
                              {line.label}
                            </div>
                            <div className="text-[11px] font-mono text-muted tabular-nums">
                              {line.trueSlopeLengthM.toFixed(2)}m
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onSelectLineToAssign(line);
                            }}
                            className="px-2.5 py-1 rounded-lg bg-raised hover:bg-cobalt-hover text-ink-2 hover:text-white text-[11px] font-bold cursor-pointer shrink-0"
                          >
                            Assign
                          </button>
                        </div>
                      ))}
                    </div>
                  </details>
                )}
              </div>

              {/* 3. Screws, Underlay & Penetrations */}
              <div className="bg-surface border border-line rounded-xl p-4 space-y-2.5">
                <span className="text-xs font-bold uppercase tracking-wider text-ink block">
                  3. Screws, Underlay &amp; Penetration Kits
                </span>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono tabular-nums">
                  <div className="bg-paper border border-line rounded-xl p-2.5">
                    <div className="text-[11px] font-sans text-muted">Roof Screws (500/box)</div>
                    <div className="text-ink font-bold mt-0.5">
                      {bom.estimatedScrewBoxes} boxes ({bom.estimatedScrewCount})
                    </div>
                  </div>
                  <div className="bg-paper border border-line rounded-xl p-2.5">
                    <div className="text-[11px] font-sans text-muted">Underlay (75m² rolls)</div>
                    <div className="text-cobalt font-bold mt-0.5">
                      {bom.estimatedUnderlayRolls} rolls
                    </div>
                  </div>
                  <div className="bg-paper border border-line rounded-xl p-2.5">
                    <div className="text-[11px] font-sans text-muted">Foam Closures</div>
                    <div className="text-warning font-bold mt-0.5">
                      {bom.estimatedFoamClosureM} m
                    </div>
                  </div>
                  <div className="bg-paper border border-line rounded-xl p-2.5">
                    <div className="text-[11px] font-sans text-muted">Skylight / Pipe Kits</div>
                    <div className="text-success font-bold mt-0.5">
                      {bom.penetrationKitCount} kits
                    </div>
                  </div>
                </div>

                {penetrationSuggestions.length > 0 && (
                  <div className="pt-2 space-y-2 border-t border-line">
                    <div className="text-[11px] font-bold uppercase tracking-wider text-cobalt">
                      Penetration Back-Tray &amp; Collar Suggestions ({penetrationSuggestions.length})
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {penetrationSuggestions.map((sugg) => (
                        <div
                          key={sugg.assetId}
                          className="p-2.5 rounded-xl bg-paper border border-line flex items-start justify-between gap-2.5"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="text-xs font-bold text-ink truncate">
                              {sugg.assetLabel} · {sugg.assetType === 'skylight' ? 'Skylight' : 'Chimney'}
                            </div>
                            <div className="text-[11px] font-mono text-cobalt tabular-nums">
                              {sugg.recommendedProfileName} · {sugg.perimeterM.toFixed(2)}m perim ·{' '}
                              {sugg.backTrayWidthMm}mm back-tray
                            </div>
                            <div className="text-[11px] text-muted leading-snug">{sugg.notes}</div>
                          </div>
                          {sugg.isAssigned ? (
                            <span className="text-[11px] font-bold text-success shrink-0 flex items-center gap-1 pt-0.5">
                              <Check className="w-3.5 h-3.5" />
                              <span>Assigned</span>
                            </span>
                          ) : (
                            sugg.matchingLine &&
                            !measureLocked &&
                            !isInstalling && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (!sugg.matchingLine) return;
                                  onClose();
                                  onSelectLineToAssign(sugg.matchingLine);
                                }}
                                className="px-2.5 py-1.5 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white text-[11px] font-bold flex items-center gap-1 cursor-pointer shrink-0 transition-colors"
                              >
                                <PenTool className="w-3 h-3" />
                                <span>Assign Flashing</span>
                              </button>
                            )
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* 4. Save Material Order (Hidden in Installing stage) */}
              {!isInstalling && (
                <div className="bg-surface border border-line rounded-xl p-4 space-y-3">
                  <div className="text-xs font-bold uppercase tracking-wider text-ink">
                                         4. Save Supplier Material Order (not sent)
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="text-[11px] font-bold uppercase text-muted block mb-1">
                        Supplier Branch
                      </label>
                      <select
                        value={supplier}
                        onChange={(e) =>
                          setSupplier(e.target.value as OnsiteMaterialOrder['supplier'])
                        }
                        className="w-full bg-paper border border-line rounded-xl px-3 py-2 text-xs font-semibold text-ink outline-none"
                      >
                        {supplierBranchOptions.map((branch) => (
                          <option key={branch} value={branch}>
                            {branch}
                          </option>
                        ))}
                      </select>
                      {selectedSupplierBranch && (
                        <div className="mt-1 text-[11px] text-muted">
                          {selectedSupplierBranch.leadTimeDays}d lead · Freight{' '}
                          {formatNZD(selectedSupplierBranch.freightNZD)}
                          {selectedSupplierBranch.freeFreightOverNZD > 0
                            ? ` · free over ${formatNZD(selectedSupplierBranch.freeFreightOverNZD)}`
                            : ''}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="text-[11px] font-bold uppercase text-muted block mb-1">
                        Delivery Method &amp; Timing
                      </label>
                      <select
                        value={selectedDeliveryMethod.id}
                        onChange={(e) => setSelectedDeliveryId(e.target.value)}
                        className="w-full bg-paper border border-line rounded-xl px-3 py-2 text-xs font-semibold text-ink outline-none"
                      >
                        {enabledDeliveryMethods.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.label} ({getDeliveryEtaLabel(m)})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {bom.sheetGroups.some(
                    (g) => g.lengthM > companySettings.rollForming.maxRunLengthM
                  ) && (
                    <div className="px-3 py-2 rounded-lg bg-warning-tint border border-warning/30 text-[11px] text-warning tabular-nums">
                      Run length warning: one or more sheets exceed {companySettings.rollForming.maxRunLengthM}m practical limit ({companySettings.rollForming.workshopLocation} · {companySettings.rollForming.defaultLeadDays}d lead).
                    </div>
                  )}

                  <div className="flex flex-wrap items-center gap-4 pt-1 text-xs">
                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeSheets}
                        onChange={(e) => setIncludeSheets(e.target.checked)}
                        className="accent-cobalt w-4 h-4"
                      />
                      <span className="font-semibold text-ink">
                        Roof Sheets ({bom.totalSheetsCount})
                      </span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeFlashings}
                        onChange={(e) => setIncludeFlashings(e.target.checked)}
                        className="accent-success w-4 h-4"
                      />
                      <span className="font-semibold text-ink">
                        Flashings ({assignments.length})
                      </span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeHardware}
                        onChange={(e) => setIncludeHardware(e.target.checked)}
                        className="accent-warning w-4 h-4"
                      />
                      <span className="font-semibold text-ink">
                        Screws ({bom.estimatedScrewBoxes} boxes)
                      </span>
                    </label>

                    <label className="flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={includeUnderlay}
                        onChange={(e) => setIncludeUnderlay(e.target.checked)}
                        className="accent-cobalt w-4 h-4"
                      />
                      <span className="font-semibold text-ink">
                        Underlay ({bom.estimatedUnderlayRolls} rolls)
                      </span>
                    </label>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-line bg-paper flex flex-wrap items-center justify-between gap-2 pb-[calc(0.9rem+env(safe-area-inset-bottom))]">
          <span className="text-[11px] text-muted">
            {isInstalling
              ? 'Read-only contractor reference'
              : modalTab === 'quote'
              ? 'Updates Quote rows & saves roof model'
              : 'Creates draft Material Order & sends flashings to CNC Queue'}
          </span>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 min-h-[42px] rounded-xl bg-raised hover:bg-sunken text-ink-2 text-xs font-bold cursor-pointer"
            >
              Close
            </button>
            {!isInstalling && (
              modalTab === 'quote' && showQuoteTab ? (
                <button
                  type="button"
                  onClick={handlePushToQuoteClick}
                  disabled={isQuotePushBlocked || isPushingQuote}
                  className="px-5 py-2.5 min-h-[42px] rounded-xl bg-cobalt hover:bg-cobalt-hover disabled:bg-raised disabled:text-muted disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-1.5 shadow-none cursor-pointer"
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  <span>
                    {isPushingQuote
                      ? 'Pushing Envelope...'
                      : isBomAreaBlocked
                      ? 'Blocked by Area Check'
                      : hasCompletenessBlockers
                      ? `Resolve ${completenessReport?.blockersCount || 1} Blocker(s)`
                      : !hasStructuralPlanes
                      ? 'Build Roof Faces First'
                      : 'Push BOM to Quote'}
                  </span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={handleDispatchCompleteOrder}
                  disabled={
                    isBomAreaBlocked ||
                    ((!includeSheets || bom.sheetGroups.length === 0) &&
                      (!includeFlashings || assignments.length === 0) &&
                      (!includeHardware || bom.estimatedScrewBoxes === 0) &&
                      (!includeUnderlay || bom.estimatedUnderlayRolls === 0))
                  }
                  className="px-5 py-2.5 min-h-[42px] rounded-xl bg-cobalt hover:bg-cobalt-hover disabled:bg-raised disabled:text-muted disabled:cursor-not-allowed text-white text-xs font-bold flex items-center gap-1.5 shadow-none cursor-pointer"
                >
                  <ShoppingCart className="w-4 h-4" />
                  <span>
                    {isBomAreaBlocked
                      ? 'Blocked by Area Check'
                      : isOrderScreenStale
                      ? 'Update Counts First'
                      : currentOrderSource && (currentOrderSource.blockersCount > 0 || !currentOrderSource.canLockMeasure)
                      ? `Resolve ${Math.max(currentOrderSource.blockersCount, 1)} Blocker(s)`
                      : 'Save Material Order'}
                  </span>
                </button>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
