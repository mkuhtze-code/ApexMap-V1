import React, { useMemo, useRef, useState } from 'react';
import { displayOrderStatus } from '../utils/jobFlow';
import { motion, useReducedMotion } from 'motion/react';
import { getPressableProps } from '../ui/motion';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Download,
  FileSpreadsheet,
  FileText,
  Layers,
  Loader2,
  Package,
  Printer,
  Receipt,
  Ruler,
  Settings,
  ShoppingCart
} from 'lucide-react';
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
import { getMergedFlashingLibrary } from '../utils/exactRoofingFlashingBridge';
import { generateFlashingShopPackPdf } from '../utils/flashingShopPackPdf';
import { generateCrewJobPackPdf } from '../utils/crewJobPackPdf';
import type { LongRunFlashingItem, RoofFacet } from '../types/longrun';
import { buildEnvelopeSnapshot } from '../utils/envelopeSnapshot';
import { evaluateRoofCompliance } from '../data/nzRoofingProfiles';
import { extractModelMetrics } from '../utils/jobStages';
import { orderInvoiceCostNZD } from '../utils/materialOrderCost';
import { SupplierOrderInvoiceModal } from './SupplierOrderInvoiceModal';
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
  onOpenSettings?: () => void;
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
  onOpenSettings
}) => {
  const reduced = useReducedMotion();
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
    const csv = exportOrderPackToCsv(orderPack);
    downloadTextFile(
      `${project.projectNumber || 'Archtech'}-OrderPack.csv`,
      csv
    );
  };

  const handleDownloadCrewPackPdf = async () => {
    if (isGeneratingPack) return;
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
    const pdfBytes = await generateFlashingShopPackPdf({
      projectNumber: project.projectNumber,
      projectTitle: project.title,
      clientName: project.clientName,
      siteAddress: project.siteAddress,
      generatedBy: activeMemberName,
      brand,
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

  return (
    <div className="h-full overflow-y-auto overscroll-contain bg-paper text-ink p-2.5 sm:p-4">
      <div className="max-w-7xl mx-auto space-y-3">
        <PurchaseOrdersPanel
          project={project}
          companySettings={companySettings}
          activeMemberName={activeMemberName}
          onUpdateProject={onUpdateProject}
        />
        {/* Top Action & Order Pack Bar */}
        <div className="bg-surface border border-line rounded-xl p-3 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2 text-sm font-bold text-ink min-w-0">
            <Package className="w-4 h-4 text-cobalt shrink-0" />
            <span>Take-off &amp; Order</span>
            <span className="text-xs font-mono text-ink-2 font-normal tabular-nums truncate">
              · {compliance.spec.displayName} ({compliance.spec.effectiveCoverDisplay}) · {project.colorName}
            </span>
            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                title="Open order settings"
                aria-label="Open order settings"
                className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line bg-surface text-ink-2 hover:text-ink hover:border-line-strong cursor-pointer shrink-0"
              >
                <Settings className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {bom ? (
              <>
                <select
                  value={supplier}
                  onChange={(e) =>
                    setSupplier(e.target.value as OnsiteMaterialOrder['supplier'])
                  }
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg bg-raised border border-line text-xs text-ink focus:outline-none focus:border-cobalt"
                >
                  {supplierBranchOptions.map((branch) => (
                    <option key={branch} value={branch}>
                      {branch}
                    </option>
                  ))}
                </select>
                {selectedSupplierBranch && (
                  <span className="text-xs text-muted whitespace-nowrap">
                    {selectedSupplierBranch.leadTimeDays}d lead · Freight{' '}
                    {formatNZD(selectedSupplierBranch.freightNZD)}
                    {selectedSupplierBranch.freeFreightOverNZD > 0
                      ? ` · free over ${formatNZD(selectedSupplierBranch.freeFreightOverNZD)}`
                      : ''}
                  </span>
                )}

                <select
                  value={selectedDeliveryMethod.id}
                  onChange={(e) => setSelectedDeliveryId(e.target.value)}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg bg-raised border border-line text-xs text-ink focus:outline-none focus:border-cobalt"
                >
                  {enabledDeliveryMethods.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label} ({getDeliveryEtaLabel(m)})
                    </option>
                  ))}
                </select>

                <motion.button
                  type="button"
                  {...getPressableProps(reduced)}
                  onClick={handleExportCsv}
                  className="min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg bg-raised hover:bg-surface border border-line text-ink text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-success" />
                  <span>CSV</span>
                </motion.button>

                <motion.button
                  type="button"
                  {...getPressableProps(reduced)}
                  onClick={handleDownloadFlashingPdf}
                  className="min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg bg-raised hover:bg-surface border border-line text-ink text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <Printer className="w-3.5 h-3.5 text-warning" />
                  <span>Flashing PDF</span>
                </motion.button>

                <motion.button
                  type="button"
                  {...getPressableProps(reduced)}
                  onClick={handleDownloadCrewPackPdf}
                  disabled={isGeneratingPack}
                  className="min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg bg-cobalt hover:bg-cobalt-hover disabled:opacity-60 border border-cobalt text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  {isGeneratingPack ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileText className="w-3.5 h-3.5" />
                  )}
                  <span>{isGeneratingPack ? 'Building pack...' : 'Crew Pack PDF'}</span>
                </motion.button>

                <motion.button
                  type="button"
                  {...getPressableProps(reduced)}
                  onClick={handleSaveMaterialOrder}
                  className="min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <ShoppingCart className="w-3.5 h-3.5" />
                  <span>Ready to send</span>
                </motion.button>

                <motion.button
                  type="button"
                  {...getPressableProps(reduced)}
                  onClick={onPushToQuote}
                  className="min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg bg-surface hover:bg-sunken border border-line text-ink text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                >
                  <span>Build Quote</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </motion.button>
              </>
            ) : (
              <motion.button
                type="button"
                {...getPressableProps(reduced)}
                onClick={onOpenMeasureModel}
                className="min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Ruler className="w-3.5 h-3.5" />
                <span>Open Measure</span>
              </motion.button>
            )}
          </div>
        </div>

        {!bom && (
          <div className="bg-surface border border-line rounded-xl p-6 text-center space-y-2.5">
            <div className="text-sm font-semibold text-ink">No roof model saved yet.</div>
            <button
              type="button"
              onClick={onOpenMeasureModel}
              className="min-h-[44px] sm:min-h-0 sm:h-9 px-4 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Ruler className="w-3.5 h-3.5" />
              <span>Open Measure</span>
            </button>
          </div>
        )}

        {packError && (
          <div className="px-3 py-2 rounded-lg bg-danger-tint border border-danger/30 text-xs text-danger flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-danger shrink-0" />
            <span>{packError}</span>
          </div>
        )}

        {orderGuardError && (
          <div className="px-3 py-2 rounded-lg bg-danger-tint border border-danger/30 text-xs text-danger flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-danger shrink-0" />
            <span>{orderGuardError}</span>
          </div>
        )}

        {staleBlockNotice && (
          <div className="px-3 py-2 rounded-lg bg-warning-tint border border-warning/30 text-xs text-warning flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-warning shrink-0" />
            <span>{staleBlockNotice}</span>
          </div>
        )}

        {isStale && orderSource && (
          <div className="rounded-xl bg-warning-tint border border-warning/30 p-3 space-y-2 text-xs text-warning">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
              <div className="min-w-0">
                <div className="font-bold text-warning">
                  Counts changed since this order screen opened. Order is stale.
                </div>
                <div className="text-warning text-[11px] mt-0.5">
                  Update to current counts before you save an order. No order will be written from old counts.
                </div>
              </div>
            </div>
            {staleDiff.length > 0 && (
              <div className="rounded-lg bg-paper border border-warning/30 divide-y divide-line">
                {staleDiff.slice(0, 8).map((diffItem) => (
                  <div key={diffItem.key} className="px-2.5 py-1.5 flex items-start justify-between gap-2 tabular-nums">
                    <span className="text-[11px] text-warning break-words">{diffItem.description}</span>
                    <span className={`font-mono font-bold shrink-0 text-[11px] ${
                      diffItem.delta > 0 ? 'text-warning' : 'text-cobalt'
                    }`}>
                      {diffItem.change === 'added' ? 'new ' : diffItem.change === 'removed' ? 'removed ' : ''}
                      {diffItem.previousQuantity !== diffItem.currentQuantity
                        ? `${diffItem.previousQuantity} → ${diffItem.currentQuantity} (${diffItem.delta > 0 ? '+' : ''}${diffItem.delta})`
                        : diffItem.currentQuantity}
                    </span>
                  </div>
                ))}
                {staleDiff.length > 8 && (
                  <div className="px-2.5 py-1.5 text-[11px] text-warning">
                    + {staleDiff.length - 8} more changed line{staleDiff.length - 8 === 1 ? '' : 's'}
                  </div>
                )}
              </div>
            )}
            <button
              type="button"
              onClick={handleUpdateToCurrentCounts}
              className="min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg bg-warning hover:bg-cobalt-hover text-white text-xs font-bold cursor-pointer w-full sm:w-auto"
            >
              Update to current counts
            </button>
          </div>
        )}

        {orderSource && (orderSource.blockersCount > 0 || !orderSource.canLockMeasure) && (
          <div className="rounded-xl bg-danger-tint border border-danger/30 p-3 space-y-1.5 text-xs text-danger">
            <div className="flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-danger shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-danger">
                  {Math.max(orderSource.blockersCount, 1)} take-off blocker{orderSource.blockersCount === 1 ? '' : 's'} open — ordering is blocked.
                </div>
                <div className="text-[11px] text-danger">
                  Resolve these in the roof model before you save an order.
                </div>
              </div>
            </div>
            {orderSource.completenessIssues.length > 0 && (
              <ul className="list-disc pl-8 space-y-0.5 text-[11px] text-danger">
                {orderSource.completenessIssues.slice(0, 5).map((issue: any, idx: number) => (
                  <li key={idx}>{issue.message || issue.title || issue.description || issue.code}</li>
                ))}
              </ul>
            )}
          </div>
        )}

        {orderSource?.dirtyFaces && (
          <div className="px-3 py-2 rounded-lg bg-danger-tint border border-danger/30 text-xs text-danger flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-danger shrink-0" />
            <span>Roof faces have unsaved changes. Rebuild and save the roof model before ordering.</span>
          </div>
        )}

        {orderSource && !hasScheduledRollFormDate(project) && companySettings.rollForming.requireRollFormDateBeforeOrderLock && (
          <div className="px-3 py-2 rounded-lg bg-warning-tint border border-warning/30 text-xs text-warning flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-warning shrink-0" />
            <span>Roll-forming booking required before ordering ({companySettings.rollForming.workshopLocation}). Add a Rollforming Start event or job delivery date first.</span>
          </div>
        )}

        {orderSource?.areaSanityWarning && (
          <div className="px-3 py-2 rounded-lg bg-danger-tint border border-danger/30 text-xs text-danger flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-danger shrink-0" />
            <span>Area sanity check failed: {orderSource.areaSanityWarning}</span>
          </div>
        )}

        {savedNotice && (
          <div className="px-3 py-2 rounded-lg bg-success-tint border border-success/30 text-xs text-success flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
            <span>{savedNotice}</span>
          </div>
        )}

        {exceedsMaxRunLength && (
          <div className="px-3 py-2 rounded-lg bg-warning-tint border border-warning/30 text-xs text-warning flex items-center gap-2 tabular-nums">
            <AlertTriangle className="w-4 h-4 text-warning shrink-0" />
            <span>
              Longest sheet ({maxSheetLengthM.toFixed(2)}m) exceeds configured max practical run length ({companySettings.rollForming.maxRunLengthM}m at {companySettings.rollForming.workshopLocation}).
            </span>
          </div>
        )}

        {(selectedDeliveryMethod.requiresCraneBooking || selectedDeliveryMethod.requiresAccessNote) && (
          <div className="px-3 py-2 rounded-lg bg-surface border border-line text-[11px] text-ink-2 flex flex-wrap items-center gap-2 tabular-nums">
            <span className="font-semibold text-ink">{selectedDeliveryMethod.label}</span>
            <span className="text-muted">·</span>
            <span>Roll-forming lead: {companySettings.rollForming.defaultLeadDays}d</span>
            {selectedDeliveryMethod.requiresCraneBooking && (
              <>
                <span className="text-muted">·</span>
                <span className="text-warning">Crane / HIAB booking required</span>
              </>
            )}
            {selectedDeliveryMethod.requiresAccessNote && companySettings.delivery.defaultSiteAccessNote && (
              <>
                <span className="text-muted">·</span>
                <span>{companySettings.delivery.defaultSiteAccessNote}</span>
              </>
            )}
          </div>
        )}

        {compliance.pitchConflict && (
          <div className="px-3 py-2 rounded-lg bg-warning-tint border border-warning/30 text-xs text-warning flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-warning shrink-0" />
              <span>{compliance.pitchMessage}</span>
            </span>
          </div>
        )}

        {bom && (
          <>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs tabular-nums">
              <div className="px-3 py-2 rounded-xl bg-surface border border-line">
                <span className="text-[11px] text-ink-2 block">Net Area</span>
                <span className="text-sm font-mono font-bold text-ink">{bom.totalRoofAreaM2} m²</span>
              </div>
              <div className="px-3 py-2 rounded-xl bg-surface border border-line">
                <span className="text-[11px] text-ink-2 block">Sheets</span>
                <span className="text-sm font-mono font-bold text-ink">{bom.totalSheetsCount}</span>
              </div>
              <div className="px-3 py-2 rounded-xl bg-surface border border-line">
                <span className="text-[11px] text-ink-2 block">Ordered Length</span>
                <span className="text-sm font-mono font-bold text-ink">{bom.totalOrderedLm.toFixed(1)} lm</span>
              </div>
              <div className="px-3 py-2 rounded-xl bg-surface border border-line">
                <span className="text-[11px] text-ink-2 block">Flashing Runs</span>
                <span className="text-sm font-mono font-bold text-ink">{bom.flashingAssignments.length}</span>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-3">
            {/* Sheet Cut Schedule */}
            <div className="lg:col-span-7 bg-surface border border-line rounded-xl overflow-hidden">
              <div className="px-3 py-2 border-b border-line flex flex-wrap items-center justify-between gap-1">
                <span className="text-xs font-bold uppercase tracking-wider text-ink-2">
                  Long-Run Sheet Schedule ({bom.totalSheetsCount} sheets)
                </span>
                <span className="text-xs font-mono text-ink-2 tabular-nums">
                  {bom.totalOrderedLm.toFixed(1)} lm · Offcuts reused:{' '}
                  {bom.totalOffcutsReused ?? 0}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs tabular-nums">
                  <thead className="bg-raised text-[11px] text-ink-2 border-b border-line">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Length</th>
                      <th className="px-3 py-2 font-semibold">Qty</th>
                      <th className="px-3 py-2 font-semibold">Faces</th>
                      <th className="px-3 py-2 font-semibold text-right">Linear m</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {bom.sheetGroups.map((grp, idx) => (
                      <tr key={idx} className="hover:bg-surface">
                        <td className="px-3 py-2 font-mono font-semibold text-ink">
                          {grp.lengthMm} mm ({grp.lengthM.toFixed(2)} m)
                        </td>
                        <td className="px-3 py-2 font-mono text-cobalt font-bold">
                          {grp.count}
                        </td>
                        <td className="px-3 py-2 text-ink">
                          {grp.targetCodes.join(', ') || 'Main'}
                        </td>
                        <td className="px-3 py-2 font-mono text-right text-ink">
                          {(grp.lengthM * grp.count).toFixed(2)} lm
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Hardware, Flashings & Underlay */}
            <div className="lg:col-span-5 space-y-3">
              <div className="bg-surface border border-line rounded-xl p-3 space-y-2">
                <div className="flex items-center justify-between border-b border-line pb-2">
                  <span className="text-xs font-bold uppercase tracking-wider text-ink-2 flex items-center gap-1.5">
                    <Layers className="w-3.5 h-3.5 text-warning" />
                    <span>Flashings Schedule ({bom.flashingAssignments.length})</span>
                  </span>
                  <button
                    type="button"
                    onClick={onOpenFlashings}
                    className="min-h-[44px] sm:min-h-0 px-2 text-[11px] font-semibold text-cobalt hover:text-cobalt cursor-pointer flex items-center"
                  >
                    Edit Flashings →
                  </button>
                </div>

                {bom.flashingAssignments.length > 0 ? (
                  <div className="space-y-1 max-h-48 overflow-y-auto overscroll-contain text-xs">
                    {bom.flashingAssignments.map((fl) => (
                      <div
                        key={fl.id}
                        className="px-2.5 py-2 rounded-lg bg-raised border border-line flex items-center justify-between gap-2 tabular-nums"
                      >
                        <div className="min-w-0">
                          <span className="font-medium text-ink block truncate">
                            {fl.profileName}
                          </span>
                          <span className="text-[11px] text-ink-2 truncate block">
                            {fl.lineLabel} · {fl.girthTier || 'Custom'}
                          </span>
                        </div>
                        <span className="font-mono text-ink shrink-0">
                          {fl.quantity} × {fl.pieceLengthLm.toFixed(2)}m
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-ink-2">No flashing rules assigned.</p>
                )}
              </div>

              <div className="bg-surface border border-line rounded-xl p-3 space-y-2 text-xs tabular-nums">
                <div className="text-xs font-bold uppercase tracking-wider text-ink-2 border-b border-line pb-1.5">
                  Underlay &amp; Fasteners
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-2">Synthetic Underlay (75 m² rolls)</span>
                  <span className="font-mono text-ink font-semibold">
                    {bom.estimatedUnderlayRolls} rolls
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-2">
                    Class 4 Crest Screws ({bom.estimatedScrewCount} screws)
                  </span>
                  <span className="font-mono text-ink font-semibold">
                    {bom.estimatedScrewBoxes} × 500pk
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-ink-2">Vented EPDM Foam Closures</span>
                  <span className="font-mono text-ink font-semibold">
                    {bom.estimatedFoamClosureM} lm
                  </span>
                </div>
                {bom.penetrationKitCount > 0 && (
                  <div className="flex justify-between">
                    <span className="text-ink-2">Penetration / Boot Kits</span>
                    <span className="font-mono text-ink font-semibold">
                      {bom.penetrationKitCount} kits
                    </span>
                  </div>
                )}
              </div>
            </div>
          </div>
          </>
        )}

        {/* Saved Job Material Orders Register */}
        {(project.materialOrders || []).length > 0 && (
          <div className="bg-surface border border-line rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="text-xs font-bold uppercase tracking-wider text-ink-2 flex items-center gap-1.5">
                <ClipboardList className="w-3.5 h-3.5 text-success" />
                <span>Orders ({(project.materialOrders || []).length})</span>
              </span>
              <button
                type="button"
                onClick={onOpenQuoteStage}
                className="min-h-[44px] sm:min-h-0 px-2 text-xs font-semibold text-cobalt hover:text-cobalt cursor-pointer flex items-center"
              >
                Open Quote &amp; Proposal →
              </button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
              {(project.materialOrders || []).map((ord) => {
                const orderStale = isOrderStale(ord, orderSource);
                const orderStaleDiff = orderStale && orderSource ? diffStoredOrderAgainstCurrent(ord, orderSource) : [];
                return (
                <div
                  key={ord.id}
                  className={`p-2.5 rounded-lg bg-raised border flex flex-col gap-2 text-xs ${
                    orderStale ? 'border-warning/30' : 'border-line'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-mono font-bold text-ink flex flex-wrap items-center gap-2">
                      <span>{ord.orderNumber}</span>
                      <span className="text-[11px] font-sans font-medium text-success">
                        · {displayOrderStatus(ord.status)}
                      </span>
                      {ord.sourceKind === 'manual' ? (
                        <span className="text-xs font-sans font-bold uppercase text-cobalt bg-cobalt-tint border border-line-strong px-1.5 py-0.5 rounded">
                          Manual
                        </span>
                      ) : (
                        <span className="text-xs font-sans font-mono text-ink-2">
                          {ord.sourceRevision || 'no source'}
                        </span>
                      )}
                      {orderStale && (
                        <span className="text-xs font-sans font-bold uppercase text-warning bg-warning-tint border border-warning/30 px-1.5 py-0.5 rounded">
                          Stale
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-ink-2 truncate">
                      {ord.supplier} · {ord.items.length} line items · {ord.orderDate}
                    </div>
                    {ord.manualReason && (
                      <div className="text-[11px] text-cobalt mt-0.5">
                        Reason: {ord.manualReason}
                      </div>
                    )}
                    {orderInvoiceCostNZD(ord) > 0 ? (
                      <div className="text-[11px] text-success mt-0.5">
                        Invoice {ord.invoiceNumber || '(no number)'} ·{' '}
                        {formatNZD(orderInvoiceCostNZD(ord))} ex GST
                      </div>
                    ) : ord.status === 'Received On Site' ? (
                      <div className="text-[11px] text-warning mt-0.5">
                        Invoice cost pending
                      </div>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => setInvoiceOrder(ord)}
                    className="min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-success-tint hover:bg-success-tint border border-success/30 text-success text-[11px] font-semibold flex items-center gap-1 cursor-pointer"
                  >
                    <Receipt className="w-3 h-3" />
                    <span>{ord.status === 'Received On Site' ? 'Invoice' : 'Receive'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={orderStale}
                    title={orderStale ? 'Stale order: update to current counts before exporting or dispatching.' : undefined}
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
                    className="min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-surface hover:bg-sunken disabled:opacity-40 disabled:cursor-not-allowed border border-line text-ink text-[11px] font-semibold flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Download className="w-3 h-3" />
                    <span>CSV</span>
                  </button>
                  </div>
                  </div>
                  {orderStale && (
                    <div className="rounded-lg bg-warning-tint border border-warning/30 p-2.5 space-y-1.5">
                      <div className="text-[11px] font-bold text-warning">
                        Stale order — counts changed since this order was written. Export and dispatch blocked until refreshed.
                      </div>
                      {orderStaleDiff.length > 0 && (
                        <div className="space-y-0.5 text-xs tabular-nums text-warning">
                          {orderStaleDiff.slice(0, 4).map((d) => (
                            <div key={d.key} className="flex justify-between gap-2">
                              <span className="truncate">{d.description}</span>
                              <span className="font-mono shrink-0">
                                {d.previousQuantity} → {d.currentQuantity} ({d.delta > 0 ? '+' : ''}{d.delta})
                              </span>
                            </div>
                          ))}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={handleRefreshStaleOrders}
                        className="min-h-[40px] px-3 rounded-lg bg-warning hover:bg-cobalt-hover text-white text-[11px] font-bold cursor-pointer"
                      >
                        Update to current counts
                      </button>
                    </div>
                  )}
                </div>
                );
              })}
            </div>
          </div>
        )}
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
