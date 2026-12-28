import React, { useMemo, useRef, useState } from 'react';
import { displayOrderStatus } from '../utils/jobFlow';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  Printer,
  Receipt,
  Ruler,
  ShoppingCart
} from 'lucide-react';
import {
  ActionMenu,
  Button,
  CardHeader,
  CheckSummary,
  EmptyState,
  Field,
  IconButton,
  Select,
  SourceStamp,
  StatusChip,
  Table,
  TableFrame,
  Td,
  Th,
  type CheckSummaryItem
} from '../ui/primitives';
import {
  OnsiteMaterialOrder,
  Project,
  Quote
} from '../types/crm';
import {
  ExactRoofModelSnapshot,
  LayoutResult,
  RoofAsset,
  RoofFlashingAssignment,
  RoofLevel,
  RoofPlane,
  WallPlan
} from '../types/exactRoofing';
import { exportOrderPackToCsv } from '../utils/exactRoofingBomBridge';
import { usePriceBookRuntime } from '../hooks/usePriceBookGate';
import {
  checkOrderPackPriceBook,
  checkPriceBook,
  getPriceBookRevision,
  priceBookBlockedMessage
} from '../utils/priceBookGate';
import { PriceBookStop } from './PriceBookStop';
import { getMergedFlashingLibrary } from '../utils/exactRoofingFlashingBridge';
import { generateFlashingShopPackPdf } from '../utils/flashingShopPackPdf';
import { loadSharedFlashingDrawingSignOffs } from '../lib/flashingDrawingSignOffs';
import { supabase } from '../lib/supabase';
import { generateCrewJobPackPdf } from '../utils/crewJobPackPdf';
import type { LongRunFlashingItem, RoofFacet } from '../types/longrun';
import { buildEnvelopeSnapshot } from '../utils/envelopeSnapshot';
import { evaluateRoofCompliance } from '../data/nzRoofingProfiles';
import { extractModelMetrics } from '../utils/jobStages';
import { orderInvoiceCostNZD } from '../utils/materialOrderCost';
import { SupplierOrderInvoiceModal } from './SupplierOrderInvoiceModal';
import { OffcutPlanPanel } from './exactroofing/OffcutPlanPanel';
import { PurchaseOrdersPanel } from './PurchaseOrdersPanel';
import {
  allocateServerNumber,
  collectLocalExistingNumbers,
  failedNumberMessage,
  voidServerNumber
} from '../lib/numberingApi';
import { useCompanySettings } from '../hooks/useCompanySettings';
import { resolveBusinessDocumentBrand } from '../lib/businessDetails';
import { findSupplierBranch } from '../lib/suppliers';
import {
  buildOrderSourceFromProject,
  diffOrderSourceLines,
  diffStoredOrderAgainstCurrent,
  hasScheduledRollFormDate,
  isOrderStale,
  writeMaterialOrder
} from '../utils/orderWriter';
import { formatNZD } from '../utils/formatters';
import {
  getDefaultDeliveryMethod,
  getDeliveryEtaLabel,
  getEnabledDeliveryMethods,
  getSupplierBranchNames,
  resolveDeliveryMethodById
} from '../lib/companySettings';

interface Props {
  project: Project;
  activeQuote?: Quote;
  activeMemberName: string;
  onUpdateProject: (updated: Project) => void;
  onOpenMeasureModel: () => void;
  onOpenFlashings: () => void;
  onPushToQuote: () => void;
  onOpenQuoteStage: () => void;
}

function formatStamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const day = date.getDate();
  const month = date.toLocaleString('en-NZ', { month: 'short' });
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${day} ${month}, ${hh}:${mm}`;
}

function downloadTextFile(filename: string, content: string, mime = 'text/csv;charset=utf-8;') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export const TakeoffOrderStage: React.FC<Props> = ({
  project,
  activeMemberName,
  onUpdateProject,
  onOpenMeasureModel,
  onOpenFlashings,
  onPushToQuote,
  onOpenQuoteStage,
}) => {
  const companySettings = useCompanySettings();
  const brand = useMemo(() => resolveBusinessDocumentBrand(companySettings), [companySettings]);
  const enabledDeliveryMethods = useMemo(
    () => getEnabledDeliveryMethods(companySettings),
    [companySettings]
  );
  const defaultDeliveryMethod = useMemo(
    () => getDefaultDeliveryMethod(companySettings),
    [companySettings]
  );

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
  const initialDelivery = resolveDeliveryMethodById(
    companySettings,
    project.deliveryMethodId
  );
  const [selectedDeliveryId, setSelectedDeliveryId] = useState<string>(
    initialDelivery && enabledDeliveryMethods.some((m) => m.id === initialDelivery.id)
      ? initialDelivery.id
      : defaultDeliveryMethod.id
  );
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [orderGuardError, setOrderGuardError] = useState<string | null>(null);
  const [staleBlockNotice, setStaleBlockNotice] = useState<string | null>(null);
  const [invoiceOrder, setInvoiceOrder] = useState<OnsiteMaterialOrder | null>(null);
  const [isGeneratingPack, setIsGeneratingPack] = useState(false);
  const [packError, setPackError] = useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = useState(false);
  const priceBookRuntime = usePriceBookRuntime();

  const selectedDeliveryMethod =
    enabledDeliveryMethods.find((m) => m.id === selectedDeliveryId) ||
    defaultDeliveryMethod;
  const urgency: OnsiteMaterialOrder['urgency'] = selectedDeliveryMethod.orderUrgency;

  const metrics = useMemo(() => extractModelMetrics(project), [project]);
  const model = (project.roofPlanModel || {}) as Record<string, any>;
  const planes: RoofPlane[] = useMemo(
    () => (Array.isArray(model.planes) ? model.planes : []),
    [model.planes]
  );
  const levels: RoofLevel[] = useMemo(
    () => (Array.isArray(model.levels) ? model.levels : []),
    [model.levels]
  );
  const layout: LayoutResult | null = model.layout || null;
  const assignments: RoofFlashingAssignment[] = useMemo(
    () => (Array.isArray(model.flashingAssignments) ? model.flashingAssignments : []),
    [model.flashingAssignments]
  );
  const assets: RoofAsset[] = useMemo(
    () => (Array.isArray(model.assets) ? model.assets : []),
    [model.assets]
  );
  const wallPlan: WallPlan | null = model.wallPlan || null;

  const libraryProfiles = useMemo(
    () => getMergedFlashingLibrary(project),
    [project]
  );

  const orderSource = useMemo(() => buildOrderSourceFromProject(project), [project]);
  const bom = orderSource?.bom || null;
  const orderPack = orderSource?.orderPack || null;
  const orderPackGate = orderPack
    ? checkOrderPackPriceBook(orderPack, priceBookRuntime.catalogue, priceBookRuntime)
    : checkPriceBook(priceBookRuntime.catalogue, priceBookRuntime);

  // Baseline shown when this order screen opened. If saved counts change later,
  // the screen shows exactly what changed until the user updates to current counts.
  const [seenOrderSource, setSeenOrderSource] = useState(() => buildOrderSourceFromProject(project));
  const [dismissedStaleFingerprint, setDismissedStaleFingerprint] = useState<string | null>(null);
  const baselineReplacedForProjectRef = useRef<string | null>(project.id);
  if (baselineReplacedForProjectRef.current !== project.id) {
    baselineReplacedForProjectRef.current = project.id;
    setSeenOrderSource(orderSource);
    setDismissedStaleFingerprint(null);
  }

  const staleDiff = useMemo(() => {
    if (!seenOrderSource || !orderSource || seenOrderSource.fingerprint === orderSource.fingerprint) return [];
    return diffOrderSourceLines(seenOrderSource.lines, orderSource.lines);
  }, [seenOrderSource, orderSource]);

  const isStale = Boolean(
    seenOrderSource &&
      orderSource &&
      seenOrderSource.fingerprint !== orderSource.fingerprint &&
      dismissedStaleFingerprint !== orderSource.fingerprint
  );

  const compliance = useMemo(
    () =>
      evaluateRoofCompliance({
        profileName: project.profile,
        materialName: project.material,
        windZone: project.windZone,
        exposureZone: project.exposureZone,
        pitchDeg: metrics.pitchDeg,
        maxRunM: metrics.maxRunM
      }),
    [
      project.profile,
      project.material,
      project.windZone,
      project.exposureZone,
      metrics.pitchDeg,
      metrics.maxRunM
    ]
  );

  const maxSheetLengthM = useMemo(() => {
    if (!bom || bom.sheetGroups.length === 0) return 0;
    return Math.max(...bom.sheetGroups.map((g) => g.lengthM));
  }, [bom]);

  const exceedsMaxRunLength =
    maxSheetLengthM > companySettings.rollForming.maxRunLengthM;

  const handleSaveMaterialOrder = async () => {
    if (!orderSource) return;
    setOrderGuardError(null);
    if (!orderPackGate.ok) {
      setOrderGuardError(priceBookBlockedMessage(orderPackGate));
      return;
    }
    const result = writeMaterialOrder(project, {
      orderedBy: activeMemberName,
      supplier,
      supplierBranch: selectedSupplierBranch,
      urgency,
      deliveryEtaOverride: getDeliveryEtaLabel(selectedDeliveryMethod),
      requireRollFormDateBeforeOrderLock:
        companySettings.rollForming.requireRollFormDateBeforeOrderLock,
      workshopLocation: companySettings.rollForming.workshopLocation,
      seenFingerprint: seenOrderSource?.fingerprint,
      seenLines: seenOrderSource?.lines
    });

    if (!result.ok || !result.order) {
      const primary = result.issues[0];
      const lines = result.issues.length > 1 ? result.issues.map((i) => i.message).join(' ') : '';
      setOrderGuardError(`${primary?.message || 'Order could not be saved.'}${lines ? ` ${lines}` : ''}`);
      if (primary?.details?.length) {
        setOrderGuardError(
          `${primary.message} ${primary.details.slice(0, 3).join(' · ')}${lines ? ` ${lines}` : ''}`
        );
      }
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
      setOrderGuardError(
        error instanceof Error
          ? error.message
          : 'A PO number could not be issued. Check your connection and try again.'
      );
      return;
    }
    const newOrder = {
      ...result.order,
      orderNumber: allocation.number,
      priceBookRevision: getPriceBookRevision(priceBookRuntime.catalogue),
      status: 'Ready to send' as const,
      gstPercent: companySettings.toolSettings.quoting.gstEnabled
        ? companySettings.commercial.gstPercent
        : 0
    };
    const snapshotModel: ExactRoofModelSnapshot = {
      ...(model as ExactRoofModelSnapshot),
      planes,
      levels,
      layout: layout ?? undefined,
      flashingAssignments: assignments,
      bom: orderSource.bom
    };
    const envelope = buildEnvelopeSnapshot({
      kind: 'measured',
      revision: (project.roofPlanModel?.envelopeSnapshot?.revision || 0) + 1,
      model: snapshotModel,
      bom: orderSource.bom,
      orderPack: orderSource.orderPack,
      areaSanity: { ok: true }
    });

    try {
      onUpdateProject({
        ...project,
        deliveryMethodId: selectedDeliveryMethod.id,
        ...(selectedDeliveryMethod.requiresAccessNote &&
        !project.siteAccessNote?.trim() &&
        companySettings.delivery.defaultSiteAccessNote.trim()
          ? { siteAccessNote: companySettings.delivery.defaultSiteAccessNote.trim() }
          : {}),
        materialOrders: [newOrder, ...(project.materialOrders || [])],
        roofPlanModel: {
          ...(project.roofPlanModel || {}),
          bom: orderSource.bom,
          orderPack: orderSource.orderPack,
          envelopeSnapshot: envelope
        }
      });
    } catch (error) {
      await voidServerNumber(allocation.id, 'The purchase order save failed.').catch(() => undefined);
      setOrderGuardError(
        failedNumberMessage(
          allocation,
          error instanceof Error ? error.message : 'The purchase order did not save.'
        )
      );
      return;
    }
    setDismissedStaleFingerprint(null);
    setSavedNotice(
      `Saved order ${newOrder.orderNumber} as ready to send (${newOrder.items.length} lines) from current counts. It has not been sent.`
    );
    setTimeout(() => setSavedNotice(null), 4000);
  };

  const handleUpdateToCurrentCounts = () => {
    if (orderSource) {
      setSeenOrderSource(orderSource);
      setDismissedStaleFingerprint(null);
      setOrderGuardError(null);
    }
  };

  const handleRefreshStaleOrders = () => {
    if (!orderSource || !project) return;
    if (!orderPackGate.ok) {
      setStaleBlockNotice(priceBookBlockedMessage(orderPackGate));
      return;
    }
    const staleOrders = (project.materialOrders || []).filter((order) =>
      isOrderStale(order, orderSource)
    );
    if (staleOrders.length === 0) {
      setSeenOrderSource(orderSource);
      setStaleBlockNotice(null);
      return;
    }
    const refreshedIds = new Set(staleOrders.map((order) => order.id));
    const result = writeMaterialOrder(project, {
      orderedBy: activeMemberName,
      supplier,
      supplierBranch: selectedSupplierBranch,
      urgency,
      deliveryEtaOverride: getDeliveryEtaLabel(selectedDeliveryMethod),
      requireRollFormDateBeforeOrderLock:
        companySettings.rollForming.requireRollFormDateBeforeOrderLock,
      workshopLocation: companySettings.rollForming.workshopLocation,
      seenFingerprint: orderSource.fingerprint,
      seenLines: orderSource.lines,
      nowIso: new Date().toISOString()
    });
    if (!result.ok || !result.order) {
      const primary = result.issues[0];
      setStaleBlockNotice(
        `Cannot refresh stale orders: ${primary?.message || 'resolve blockers first.'}`
      );
      return;
    }
    const refreshed = result.order;
    const timestamp = Date.now();
    const updatedOrders = (project.materialOrders || []).map((order) =>
      refreshedIds.has(order.id)
        ? {
            ...order,
            items: refreshed.items.map((item, idx) => ({
              ...item,
              id: `${order.id}-ref-${timestamp}-${idx + 1}`
            })),
            sourceKind: refreshed.sourceKind,
            sourceFingerprint: refreshed.sourceFingerprint,
            sourceRevision: refreshed.sourceRevision,
            sourceLines: refreshed.sourceLines,
            sourceCapturedAt: refreshed.sourceCapturedAt,
            trspoReference: undefined
          }
        : order
    );
    onUpdateProject({ ...project, materialOrders: updatedOrders });
    setSeenOrderSource(orderSource);
    setStaleBlockNotice(null);
    setSavedNotice(
      `Refreshed ${staleOrders.length} stale order${staleOrders.length === 1 ? '' : 's'} to current counts. Export and dispatch are unblocked.`
    );
    setTimeout(() => setSavedNotice(null), 4000);
  };

  const handleSaveOrderInvoice = (updated: OnsiteMaterialOrder) => {
    onUpdateProject({
      ...project,
      materialOrders: (project.materialOrders || []).map((order) =>
        order.id === updated.id ? updated : order
      )
    });
    setInvoiceOrder(null);
    const invoiceLabel = updated.invoiceNumber
      ? `invoice ${updated.invoiceNumber}`
      : 'the invoice cost';
    setSavedNotice(
      updated.invoiceCostNZD
        ? `Saved ${invoiceLabel} for ${updated.orderNumber} (${formatNZD(updated.invoiceCostNZD)} ex GST).`
        : `Marked ${updated.orderNumber} received. Invoice cost pending.`
    );
    setTimeout(() => setSavedNotice(null), 4000);
  };

  const handleExportCsv = () => {
    if (!orderPack) return;
    if (!orderPackGate.ok) {
      setPackError(priceBookBlockedMessage(orderPackGate));
      return;
    }
    const csv = exportOrderPackToCsv(orderPack);
    downloadTextFile(
      `${project.projectNumber || 'Archtech'}-OrderPack.csv`,
      csv
    );
  };

  const handleDownloadCrewPackPdf = async () => {
    if (isGeneratingPack) return;
    if (!orderPackGate.ok) {
      setPackError(priceBookBlockedMessage(orderPackGate));
      return;
    }
    setIsGeneratingPack(true);
    setPackError(null);
    try {
      let longRunFacets: RoofFacet[] | null = null;
      let longRunFlashings: LongRunFlashingItem[] | null = null;
      try {
        const savedFacets = localStorage.getItem(`archtech_lr_facets_${project.id}`);
        if (savedFacets) longRunFacets = JSON.parse(savedFacets);
        const savedFlashings = localStorage.getItem(`archtech_lr_flashings_${project.id}`);
        if (savedFlashings) longRunFlashings = JSON.parse(savedFlashings);
      } catch {}
      const pdfBytes = await generateCrewJobPackPdf({
        project,
        bom,
        orderPack,
        longRunFacets,
        longRunFlashings,
        generatedBy: activeMemberName,
        brand
      });
      const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${project.projectNumber || 'Archtech'}-Crew-Job-Pack.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      setPackError(
        err instanceof Error
          ? `Could not build the crew job pack: ${err.message}`
          : 'Could not build the crew job pack. Try again.'
      );
    } finally {
      setIsGeneratingPack(false);
    }
  };

  const handleDownloadFlashingPdf = async () => {
    if (!orderPack) return;
    const sharedSignOffs = await loadSharedFlashingDrawingSignOffs(supabase);
    const pdfBytes = await generateFlashingShopPackPdf({
      projectNumber: project.projectNumber,
      projectTitle: project.title,
      clientName: project.clientName,
      siteAddress: project.siteAddress,
      generatedBy: activeMemberName,
      brand,
      drawingSignOffs: sharedSignOffs.signOffs,
      profiles: libraryProfiles,
      lines: orderPack.flashings.map((fl) => ({
        profileId: fl.profile_id,
        profileName: fl.description,
        productCode: fl.code,
        colorName: fl.color,
        material: project.material,
        quantity: fl.qty,
        pieceLengthLm: fl.length_mm / 1000,
        totalLinearMetres: fl.total_lm,
        girthTier: fl.girth_tier,
        developedBlankWidthMm: fl.girth_mm,
        notes: fl.notes
      }))
    });
    const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${project.projectNumber || 'Archtech'}-Flashing-Shop-Pack.pdf`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const envelopeRevision = Number(project.roofPlanModel?.envelopeSnapshot?.revision || 0);
  const stampSource = orderSource?.modelUpdatedAt || orderSource?.capturedAt;
  const stampWhen = stampSource ? formatStamp(stampSource) : '';
  const sourceLabel = `From roof model rev ${envelopeRevision}${stampWhen ? ` · ${stampWhen}` : ''}`;

  const blockerItems: CheckSummaryItem[] = [];
  if (orderGuardError) {
    blockerItems.push({ id: 'guard-error', message: orderGuardError });
  }
  if (staleBlockNotice) {
    blockerItems.push({ id: 'stale-block', message: staleBlockNotice });
  }
  if (orderSource?.dirtyFaces) {
    blockerItems.push({
      id: 'dirty-faces',
      message: 'Roof faces have unsaved changes. Rebuild and save the roof model before ordering.',
      action: (
        <Button variant="secondary" size="sm" onClick={onOpenMeasureModel}>
          Open Measure
        </Button>
      )
    });
  }
  if (orderSource && (orderSource.blockersCount > 0 || !orderSource.canLockMeasure)) {
    const count = Math.max(orderSource.blockersCount, 1);
    blockerItems.push({
      id: 'takeoff-blockers',
      message: `${count} take-off blocker${count === 1 ? '' : 's'} open. Resolve them in the roof model before you save this order.`,
      action: (
        <Button variant="secondary" size="sm" onClick={onOpenMeasureModel}>
          Open Measure
        </Button>
      )
    });
    orderSource.completenessIssues.slice(0, 5).forEach((issue: any, idx: number) => {
      const message =
        issue?.message || issue?.title || issue?.description || issue?.code || 'Take-off check needs review.';
      blockerItems.push({ id: `takeoff-issue-${idx}`, message });
    });
  }
  if (orderSource?.areaSanityWarning) {
    blockerItems.push({
      id: 'area-check',
      message: `Roof area check failed: ${orderSource.areaSanityWarning}`
    });
  }
  if (
    orderSource &&
    !hasScheduledRollFormDate(project) &&
    companySettings.rollForming.requireRollFormDateBeforeOrderLock
  ) {
    blockerItems.push({
      id: 'roll-form-date',
      message: `Book a roll-forming start date or job delivery date before ordering (${companySettings.rollForming.workshopLocation}).`
    });
  }
  if (isStale && orderSource) {
    blockerItems.push({
      id: 'stale-counts',
      message:
        'Counts changed since this order screen opened. Update to current counts before you save an order. No order will be written from old counts.',
      action: (
        <Button variant="secondary" size="sm" onClick={handleUpdateToCurrentCounts}>
          Update to current counts
        </Button>
      )
    });
  }
  const isBlocked = blockerItems.length > 0;

  const handleCopySummary = () => {
    if (!orderSource || !bom) return;
    const lines = [
      `ORDER SUMMARY — ${project.projectNumber || 'Job'}${project.title ? ` · ${project.title}` : ''}`,
      `Source: ${sourceLabel}`,
      `Supplier: ${supplier}${
        selectedSupplierBranch
          ? ` · ${selectedSupplierBranch.leadTimeDays}d lead · Freight ${formatNZD(selectedSupplierBranch.freightNZD)}`
          : ''
      }`,
      `Delivery: ${selectedDeliveryMethod.label} (${getDeliveryEtaLabel(selectedDeliveryMethod)})`,
      `Net area: ${bom.totalRoofAreaM2} m²`,
      `Sheets: ${bom.totalSheetsCount}`,
      `Ordered length: ${bom.totalOrderedLm.toFixed(1)} lm`,
      `Flashing runs: ${bom.flashingAssignments.length}`,
      '',
      'Sheet schedule:',
      ...bom.sheetGroups.map(
        (grp) =>
          `  ${grp.lengthMm} mm (${grp.lengthM.toFixed(2)} m) × ${grp.count} · faces ${
            grp.targetCodes.join(', ') || 'Main'
          } · ${(grp.lengthM * grp.count).toFixed(2)} lm`
      ),
      '',
      'Flashing schedule:',
      ...(bom.flashingAssignments.length > 0
        ? bom.flashingAssignments.map(
            (fl) =>
              `  ${fl.profileName} · ${fl.lineLabel} · ${fl.girthTier || 'Custom'} · ${fl.quantity} × ${fl.pieceLengthLm.toFixed(2)} m`
          )
        : ['  No flashing rules assigned.']),
      '',
      'Underlay & fasteners:',
      `  Synthetic underlay: ${bom.estimatedUnderlayRolls} rolls`,
      `  Class 4 crest screws: ${bom.estimatedScrewBoxes} × 500pk (${bom.estimatedScrewCount} screws)`,
      `  Vented EPDM foam closures: ${bom.estimatedFoamClosureM} lm`,
      ...(bom.penetrationKitCount > 0
        ? [`  Penetration / boot kits: ${bom.penetrationKitCount}`]
        : [])
    ];
    try {
      void navigator.clipboard?.writeText(lines.join('\n'));
    } catch {
      // Clipboard can be blocked; CSV and PDF export still work.
    }
    setCopiedNotice(true);
    setTimeout(() => setCopiedNotice(false), 3000);
  };

  const noBom = !bom;

  return (
    <div
      className="app-page flex-1 min-h-0 overflow-y-auto overscroll-contain bg-paper text-ink max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11"
      data-testid="takeoff-order-surface"
    >
      <div className="w-full space-y-3">
        {!orderPackGate.ok ? (
          <PriceBookStop
            result={orderPackGate}
            action="Building or exporting this order is stopped until the shared price book has a price for every product this job needs."
          />
        ) : null}
        <div className="rounded-lg border border-line bg-surface p-3 md:p-4 space-y-3">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0">
              <div className="flex items-start gap-2">
                <div className="min-w-0">
                  <h1 className="text-[22px] font-bold leading-7 text-ink md:text-2xl md:leading-[30px]">
                    Order
                  </h1>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] leading-[18px] text-muted">
                    <span className="font-semibold text-ink-2">{project.projectNumber}</span>
                    {orderSource ? (
                      <SourceStamp title={`Exact source: ${orderSource.revision}`}>
                        {sourceLabel}
                      </SourceStamp>
                    ) : null}
                  </div>
                  <p className="mt-0.5 text-xs leading-4 text-muted">
                    {compliance.spec.displayName} ({compliance.spec.effectiveCoverDisplay}) ·{' '}
                    {project.colorName}
                  </p>
                  <p className="mt-0.5 text-xs leading-4 text-muted lg:text-[11px]">
                    Check current counts and send one clean order.
                  </p>
                </div>
              </div>
              {project.layoutPlanRevisionStatus === 'revision unknown' && (
                <p
                  className="mt-1.5 text-[11px] font-semibold text-warning"
                  data-testid="layout-plan-revision-unknown"
                >
                  Revision unknown — this layout plan is still read from the old job record. The
                  table backfill has not reached this job yet.
                </p>
              )}
            </div>

            {bom ? (
              <div className="grid grid-cols-2 gap-2 md:flex md:flex-wrap md:items-center">
                <ActionMenu
                  label="Export"
                  menuLabel="Order export actions"
                  className="w-full md:w-auto"
                  items={[
                    {
                      id: 'print',
                      label: 'Print order',
                      icon: <Printer className="h-4 w-4" />,
                      onSelect: () => window.print()
                    },
                    {
                      id: 'copy',
                      label: copiedNotice ? 'Copied order summary' : 'Copy summary',
                      icon: copiedNotice ? (
                        <CheckCircle2 className="h-4 w-4 text-success" />
                      ) : (
                        <Copy className="h-4 w-4" />
                      ),
                      onSelect: handleCopySummary
                    },
                    {
                      id: 'csv',
                      label: 'CSV',
                      icon: <FileSpreadsheet className="h-4 w-4" />,
                      onSelect: handleExportCsv
                    },
                    {
                      id: 'crew-pack',
                      label: isGeneratingPack ? 'Building crew pack...' : 'Crew Pack PDF',
                      icon: <FileText className="h-4 w-4" />,
                      onSelect: handleDownloadCrewPackPdf,
                      disabled: isGeneratingPack
                    },
                    {
                      id: 'flashing-pdf',
                      label: 'Flashing PDF',
                      icon: <Printer className="h-4 w-4" />,
                      onSelect: handleDownloadFlashingPdf
                    }
                  ]}
                />
                <Button
                  variant="secondary"
                  onClick={onPushToQuote}
                  className="w-full md:w-auto"
                >
                  <span>Build quote</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Button>
                <Button
                  onClick={handleSaveMaterialOrder}
                  disabled={isBlocked}
                  title={
                    isBlocked
                      ? 'Fix the blockers below before you save this order.'
                      : 'Save this order as ready to send. It is not sent.'
                  }
                  className="col-span-2 min-h-12 w-full md:min-h-0 md:w-auto"
                >
                  <ShoppingCart className="h-4 w-4" aria-hidden="true" />
                  <span>Ready to send</span>
                </Button>
              </div>
            ) : null}
          </div>
        </div>

        {noBom ? (
          <EmptyState
            title="No roof model saved yet."
            description="Save a roof take-off in Measure to build an order from current counts."
            icon={<Ruler className="h-5 w-5" aria-hidden="true" />}
            action={
              <Button onClick={onOpenMeasureModel}>
                <Ruler className="h-4 w-4" aria-hidden="true" />
                <span>Open Measure</span>
              </Button>
            }
          />
        ) : null}

        {packError ? (
          <div
            role="alert"
            className="flex items-start gap-2 rounded-lg border border-danger/30 bg-danger-tint px-3 py-2 text-[13px] leading-[18px] text-danger"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{packError}</span>
          </div>
        ) : null}

        {isBlocked ? (
          <CheckSummary
            title={`${blockerItems.length} item${blockerItems.length === 1 ? '' : 's'} stop this order`}
            description="Fix these before you save the order. Nothing is sent from here."
            items={blockerItems}
            footer={
              isStale && staleDiff.length > 0 ? (
                <div className="rounded-md border border-line bg-surface divide-y divide-line text-xs tabular-nums">
                  {staleDiff.slice(0, 8).map((diffItem) => (
                    <div
                      key={diffItem.key}
                      className="flex items-start justify-between gap-2 px-2.5 py-1.5"
                    >
                      <span className="break-words text-ink-2">{diffItem.description}</span>
                      <span className="shrink-0 font-mono font-semibold text-ink">
                        {diffItem.change === 'added'
                          ? 'new '
                          : diffItem.change === 'removed'
                            ? 'removed '
                            : ''}
                        {diffItem.previousQuantity !== diffItem.currentQuantity
                          ? `${diffItem.previousQuantity} → ${diffItem.currentQuantity} (${diffItem.delta > 0 ? '+' : ''}${diffItem.delta})`
                          : diffItem.currentQuantity}
                      </span>
                    </div>
                  ))}
                  {staleDiff.length > 8 ? (
                    <div className="px-2.5 py-1.5 text-xs text-muted">
                      + {staleDiff.length - 8} more changed line
                      {staleDiff.length - 8 === 1 ? '' : 's'}
                    </div>
                  ) : null}
                </div>
              ) : undefined
            }
          />
        ) : null}

        {savedNotice ? (
          <div
            role="status"
            className="flex items-start gap-2 rounded-lg border border-success/30 bg-success-tint px-3 py-2 text-[13px] leading-[18px] text-success"
          >
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{savedNotice}</span>
          </div>
        ) : null}

        {bom && orderSource ? (
          <>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
              <section className="rounded-lg border border-line bg-surface p-3 md:col-span-7 md:p-4 space-y-3">
                <h2 className="text-sm font-semibold leading-5 text-ink">Supplier and delivery</h2>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Field label="Supplier branch" htmlFor="order-supplier">
                    <Select
                      id="order-supplier"
                      value={supplier}
                      onChange={(e) =>
                        setSupplier(e.target.value as OnsiteMaterialOrder['supplier'])
                      }
                    >
                      {supplierBranchOptions.map((branch) => (
                        <option key={branch} value={branch}>
                          {branch}
                        </option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="Delivery method" htmlFor="order-delivery">
                    <Select
                      id="order-delivery"
                      value={selectedDeliveryMethod.id}
                      onChange={(e) => setSelectedDeliveryId(e.target.value)}
                    >
                      {enabledDeliveryMethods.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label} ({getDeliveryEtaLabel(m)})
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                <div className="space-y-1 text-xs leading-4 text-muted">
                  {selectedSupplierBranch ? (
                    <p className="tabular-nums">
                      {selectedSupplierBranch.leadTimeDays}d lead · Freight{' '}
                      {formatNZD(selectedSupplierBranch.freightNZD)}
                      {selectedSupplierBranch.freeFreightOverNZD > 0
                        ? ` · free over ${formatNZD(selectedSupplierBranch.freeFreightOverNZD)}`
                        : ''}
                    </p>
                  ) : null}
                  {(selectedDeliveryMethod.requiresCraneBooking ||
                    selectedDeliveryMethod.requiresAccessNote) && (
                    <p className="tabular-nums">
                      {selectedDeliveryMethod.label} · Roll-forming lead{' '}
                      {companySettings.rollForming.defaultLeadDays}d
                      {selectedDeliveryMethod.requiresCraneBooking
                        ? ' · Crane / HIAB booking required'
                        : ''}
                      {selectedDeliveryMethod.requiresAccessNote &&
                      companySettings.delivery.defaultSiteAccessNote
                        ? ` · ${companySettings.delivery.defaultSiteAccessNote}`
                        : ''}
                    </p>
                  )}
                  {exceedsMaxRunLength ? (
                    <p className="tabular-nums text-warning">
                      Longest sheet ({maxSheetLengthM.toFixed(2)} m) is over the configured max
                      practical run length ({companySettings.rollForming.maxRunLengthM} m at{' '}
                      {companySettings.rollForming.workshopLocation}).
                    </p>
                  ) : null}
                  {compliance.pitchConflict ? (
                    <p className="text-warning">{compliance.pitchMessage}</p>
                  ) : null}
                </div>
              </section>

              <section
                aria-label="Order facts"
                className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-line bg-line md:col-span-5 md:grid-cols-2"
              >
                <div className="bg-surface px-3 py-3">
                  <div className="text-xs text-muted">Net area</div>
                  <div className="mt-0.5 font-mono text-lg font-medium tabular-nums text-ink">
                    {bom.totalRoofAreaM2} m²
                  </div>
                </div>
                <div className="bg-surface px-3 py-3">
                  <div className="text-xs text-muted">Sheets</div>
                  <div className="mt-0.5 font-mono text-lg font-medium tabular-nums text-ink">
                    {bom.totalSheetsCount}
                  </div>
                </div>
                <div className="bg-surface px-3 py-3">
                  <div className="text-xs text-muted">Ordered length</div>
                  <div className="mt-0.5 font-mono text-lg font-medium tabular-nums text-ink">
                    {bom.totalOrderedLm.toFixed(1)} lm
                  </div>
                </div>
                <div className="bg-surface px-3 py-3">
                  <div className="text-xs text-muted">Flashing runs</div>
                  <div className="mt-0.5 font-mono text-lg font-medium tabular-nums text-ink">
                    {bom.flashingAssignments.length}
                  </div>
                </div>
              </section>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
              <section className="rounded-lg border border-line bg-surface lg:col-span-7">
                <CardHeader
                  className="mb-0 rounded-t-lg px-3 py-3 md:px-4"
                  title={`Long-run sheet schedule (${bom.totalSheetsCount} sheets)`}
                  meta={`${bom.totalOrderedLm.toFixed(1)} lm · Offcuts reused: ${
                    bom.totalOffcutsReused ?? 0
                  }`}
                />
                <TableFrame className="rounded-t-none border-0 border-t border-line">
                  <Table>
                    <thead>
                      <tr>
                        <Th>Length</Th>
                        <Th align="right">Qty</Th>
                        <Th>Faces</Th>
                        <Th align="right">Linear m</Th>
                      </tr>
                    </thead>
                    <tbody>
                      {bom.sheetGroups.map((grp, idx) => (
                        <tr key={idx} className="hover:bg-raised">
                          <Td className="font-mono font-semibold">
                            {grp.lengthMm} mm ({grp.lengthM.toFixed(2)} m)
                          </Td>
                          <Td align="right" className="font-semibold">
                            {grp.count}
                          </Td>
                          <Td>{grp.targetCodes.join(', ') || 'Main'}</Td>
                          <Td align="right">{(grp.lengthM * grp.count).toFixed(2)} lm</Td>
                        </tr>
                      ))}
                    </tbody>
                  </Table>
                </TableFrame>
              </section>

              <div className="space-y-3 lg:col-span-5">
                <section className="rounded-lg border border-line bg-surface p-3 md:p-4 space-y-2">
                  <div className="flex items-center justify-between gap-2 border-b border-line pb-2">
                    <h2 className="flex items-center gap-1.5 text-sm font-semibold leading-5 text-ink">
                      <Layers className="h-4 w-4 text-muted" aria-hidden="true" />
                      <span>Flashings schedule ({bom.flashingAssignments.length})</span>
                    </h2>
                    <Button variant="link" size="sm" onClick={onOpenFlashings}>
                      Edit flashings →
                    </Button>
                  </div>

                  {bom.flashingAssignments.length > 0 ? (
                    <div className="space-y-1.5 max-h-48 overflow-y-auto overscroll-contain">
                      {bom.flashingAssignments.map((fl) => (
                        <div
                          key={fl.id}
                          className="flex items-center justify-between gap-2 rounded-md border border-line bg-raised px-2.5 py-2 text-xs tabular-nums"
                        >
                          <div className="min-w-0">
                            <span className="block truncate text-[13px] font-medium text-ink">
                              {fl.profileName}
                            </span>
                            <span className="block truncate text-xs text-muted">
                              {fl.lineLabel} · {fl.girthTier || 'Custom'}
                            </span>
                          </div>
                          <span className="shrink-0 font-mono text-ink">
                            {fl.quantity} × {fl.pieceLengthLm.toFixed(2)} m
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-muted">No flashing rules assigned.</p>
                  )}
                </section>

                <section className="rounded-lg border border-line bg-surface p-3 md:p-4 space-y-2 text-xs tabular-nums">
                  <h2 className="border-b border-line pb-2 text-sm font-semibold leading-5 text-ink">
                    Underlay and fasteners
                  </h2>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-2">Synthetic underlay (75 m² rolls)</span>
                    <span className="font-mono font-semibold text-ink">
                      {bom.estimatedUnderlayRolls} rolls
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-2">
                      Class 4 crest screws ({bom.estimatedScrewCount} screws)
                    </span>
                    <span className="font-mono font-semibold text-ink">
                      {bom.estimatedScrewBoxes} × 500pk
                    </span>
                  </div>
                  <div className="flex justify-between gap-2">
                    <span className="text-ink-2">Vented EPDM foam closures</span>
                    <span className="font-mono font-semibold text-ink">
                      {bom.estimatedFoamClosureM} lm
                    </span>
                  </div>
                  {bom.penetrationKitCount > 0 ? (
                    <div className="flex justify-between gap-2">
                      <span className="text-ink-2">Penetration / boot kits</span>
                      <span className="font-mono font-semibold text-ink">
                        {bom.penetrationKitCount} kits
                      </span>
                    </div>
                  ) : null}
                </section>
              </div>
            </div>

            <OffcutPlanPanel layout={layout} compact />

            {(project.materialOrders || []).length > 0 ? (
              <section className="rounded-lg border border-line bg-surface p-3 md:p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-2">
                  <h2 className="flex items-center gap-1.5 text-sm font-semibold leading-5 text-ink">
                    <ClipboardList className="h-4 w-4 text-muted" aria-hidden="true" />
                    <span>Orders ({(project.materialOrders || []).length})</span>
                  </h2>
                  <Button variant="link" size="sm" onClick={onOpenQuoteStage}>
                    Open Quote &amp; Proposal →
                  </Button>
                </div>
                <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
                  {(project.materialOrders || []).map((ord) => {
                    const orderStale = isOrderStale(ord, orderSource);
                    const orderStaleDiff =
                      orderStale && orderSource
                        ? diffStoredOrderAgainstCurrent(ord, orderSource)
                        : [];
                    return (
                      <div
                        key={ord.id}
                        className={`flex flex-col gap-2 rounded-lg border bg-raised p-3 text-xs ${
                          orderStale ? 'border-warning/40' : 'border-line'
                        }`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-mono text-[13px] font-semibold text-ink">
                                {ord.orderNumber}
                              </span>
                              <StatusChip tone="neutral">{displayOrderStatus(ord.status)}</StatusChip>
                              {ord.sourceKind === 'manual' ? (
                                <StatusChip tone="info">Manual</StatusChip>
                              ) : (
                                <span className="font-mono text-xs text-muted">
                                  {ord.sourceRevision || 'no source'}
                                </span>
                              )}
                              {orderStale ? <StatusChip tone="due">Stale</StatusChip> : null}
                            </div>
                            <div className="mt-1 truncate text-xs text-muted">
                              {ord.supplier} · {ord.items.length} line items · {ord.orderDate}
                            </div>
                            {ord.manualReason ? (
                              <div className="mt-0.5 text-xs text-ink-2">
                                Reason: {ord.manualReason}
                              </div>
                            ) : null}
                            {orderInvoiceCostNZD(ord) > 0 ? (
                              <div className="mt-0.5 text-xs text-success">
                                Invoice {ord.invoiceNumber || '(no number)'} ·{' '}
                                {formatNZD(orderInvoiceCostNZD(ord))} ex GST
                              </div>
                            ) : ord.status === 'Received On Site' ? (
                              <div className="mt-0.5 text-xs text-warning">
                                Invoice cost pending
                              </div>
                            ) : null}
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setInvoiceOrder(ord)}
                            >
                              <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>
                                {ord.status === 'Received On Site' ? 'Invoice' : 'Receive'}
                              </span>
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              disabled={orderStale}
                              title={
                                orderStale
                                  ? 'Stale order: update to current counts before exporting or dispatching.'
                                  : undefined
                              }
                              onClick={() => {
                                if (orderStale) {
                                  setStaleBlockNotice(
                                    `Order ${ord.orderNumber} is stale. Use “Update to current counts” on the order before export or dispatch.`
                                  );
                                  return;
                                }
                                const csvRows = [
                                  'Category,Item,Quantity,Unit',
                                  ...ord.items.map(
                                    (it) =>
                                      `"${it.category}","${it.itemDescription.replace(/"/g, '""')}",${it.quantity},"${it.unit}"`
                                  )
                                ].join('\n');
                                downloadTextFile(`${ord.orderNumber}.csv`, csvRows);
                              }}
                            >
                              <Download className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>CSV</span>
                            </Button>
                          </div>
                        </div>
                        {orderStale ? (
                          <div className="rounded-md border border-warning/30 bg-warning-tint p-2.5 space-y-1.5">
                            <div className="text-xs font-semibold text-warning">
                              Stale order — counts changed since this order was written. Export and
                              dispatch blocked until refreshed.
                            </div>
                            {orderStaleDiff.length > 0 ? (
                              <div className="space-y-0.5 text-xs tabular-nums text-ink-2">
                                {orderStaleDiff.slice(0, 4).map((d) => (
                                  <div key={d.key} className="flex justify-between gap-2">
                                    <span className="truncate">{d.description}</span>
                                    <span className="shrink-0 font-mono">
                                      {d.previousQuantity} → {d.currentQuantity} (
                                      {d.delta > 0 ? '+' : ''}
                                      {d.delta})
                                    </span>
                                  </div>
                                ))}
                              </div>
                            ) : null}
                            <Button variant="secondary" size="sm" onClick={handleRefreshStaleOrders}>
                              Update to current counts
                            </Button>
                          </div>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </section>
            ) : null}
          </>
        ) : null}

        <PurchaseOrdersPanel
          project={project}
          companySettings={companySettings}
          activeMemberName={activeMemberName}
          onUpdateProject={onUpdateProject}
        />
      </div>

      <SupplierOrderInvoiceModal
        order={invoiceOrder}
        receivedBy={activeMemberName}
        onClose={() => setInvoiceOrder(null)}
        onSave={handleSaveOrderInvoice}
      />
    </div>
  );
};
