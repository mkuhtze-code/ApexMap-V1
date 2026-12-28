import { OnsiteMaterialOrder, Project } from '../types/crm';
import {
  LayoutResult,
  OrderPack,
  RoofAsset,
  RoofBomSummary,
  RoofFlashingAssignment,
  RoofLevel,
  RoofPlane,
  WallPlan
} from '../types/exactRoofing';
import { buildCompleteBomMaterialOrder, buildOrderPack, buildRoofBillOfMaterials } from './exactRoofingBomBridge';
import { getAssignableRoofLinesMultiLevel } from './exactRoofingEngine';
import { getMergedFlashingLibrary } from './exactRoofingFlashingBridge';

export interface OrderSourceLine {
  key: string;
  category: string;
  description: string;
  quantity: number;
  unit: string;
}

export interface OrderSourceSnapshot {
  kind: 'model';
  fingerprint: string;
  revision: string;
  capturedAt: string;
  modelUpdatedAt?: string;
  modelAreaM2: number;
  bom: RoofBomSummary;
  orderPack: OrderPack;
  lines: OrderSourceLine[];
  completenessIssues: Array<any>;
  blockersCount: number;
  canLockMeasure: boolean;
  dirtyFaces: boolean;
  areaSanityWarning?: string;
}

export interface OrderLineDiff {
  key: string;
  category: string;
  description: string;
  unit: string;
  previousQuantity: number;
  currentQuantity: number;
  delta: number;
  change: 'changed' | 'added' | 'removed';
}

export interface OrderWriterIssue {
  code: 'no_model' | 'no_lines' | 'dirty_faces' | 'completeness' | 'area_sanity' | 'roll_form_date' | 'stale' | 'manual_reason';
  message: string;
  details?: string[];
  diff?: OrderLineDiff[];
}

export interface OrderWriteOptions {
  orderedBy: string;
  supplier: OnsiteMaterialOrder['supplier'];
  supplierBranch?: { branch?: string; freightNZD?: number; leadTimeDays?: number } | null;
  urgency: OnsiteMaterialOrder['urgency'];
  deliveryEtaOverride?: string;
  deliverySiteAddress?: string;
  includeSheets?: boolean;
  includeFlashings?: boolean;
  includeHardware?: boolean;
  includeUnderlay?: boolean;
  requireRollFormDateBeforeOrderLock?: boolean;
  workshopLocation?: string;
  /** Fingerprint shown by the order screen when it opened. */
  seenFingerprint?: string;
  seenLines?: OrderSourceLine[];
  manualLines?: OnsiteMaterialOrder['items'];
  manualReason?: string;
  nowIso?: string;
}

export interface OrderWriteResult {
  ok: boolean;
  order?: OnsiteMaterialOrder;
  current: OrderSourceSnapshot | null;
  issues: OrderWriterIssue[];
}

const round = (value: number) => Math.round(value * 1000) / 1000;

export function buildOrderSourceLinesFromPack(orderPack: OrderPack): OrderSourceLine[] {
  const lines: OrderSourceLine[] = [];

  orderPack.sheets.forEach((sheet) => {
    lines.push({
      key: `sheet|${sheet.length_mm}|${sheet.faces.slice().sort().join(',')}`,
      category: 'Long-Run Sheets',
      description: `${sheet.description} (${sheet.length_mm} mm parent sheets · faces ${sheet.faces.join(', ') || 'Roof'})`,
      quantity: sheet.qty,
      unit: `${round(sheet.length_mm / 1000)} m sheets`
    });
  });

  orderPack.flashings.forEach((flashing) => {
    lines.push({
      key: `flashing|${flashing.profile_id}|${flashing.girth_mm}|${flashing.length_mm}|${flashing.line_labels.slice().sort().join(',')}`,
      category: 'Flashings',
      description: `${flashing.description} · ${flashing.line_labels.join(', ') || 'Run'} · ${round(flashing.length_mm / 1000)} m sticks`,
      quantity: flashing.qty,
      unit: 'sticks'
    });
  });

  orderPack.hardware.forEach((hardware) => {
    lines.push({
      key: `hardware|${hardware.code}`,
      category: 'Fixings & Hardware',
      description: hardware.description,
      quantity: hardware.qty,
      unit: hardware.unit
    });
  });

  orderPack.penetrations.forEach((penetration) => {
    lines.push({
      key: `penetration|${penetration.id}|${penetration.code}`,
      category: 'Penetrations',
      description: penetration.description,
      quantity: penetration.qty,
      unit: penetration.unit
    });
  });

  if (orderPack.walls) {
    orderPack.walls.byCladding.forEach((wall) => {
      lines.push({
        key: `wall|${wall.code}`,
        category: 'Wall Cladding',
        description: wall.description,
        quantity: round(wall.net_area_m2),
        unit: wall.unit
      });
    });
  }

  return lines
    .filter((line) => line.quantity > 0)
    .sort((a, b) => a.key.localeCompare(b.key));
}

export function fingerprintOrderLines(lines: OrderSourceLine[]): string {
  const canonical = lines
    .map((line) => `${line.key}:${round(line.quantity)}:${line.unit}`)
    .sort()
    .join('|');
  let hash = 2166136261;
  for (let i = 0; i < canonical.length; i += 1) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `ord-${(hash >>> 0).toString(16).padStart(8, '0')}-${lines.length}`;
}

export function buildOrderSourceFromProject(project: Project): OrderSourceSnapshot | null {
  const model = (project.roofPlanModel || {}) as Record<string, any>;
  const planes: RoofPlane[] = Array.isArray(model.planes) ? model.planes : [];
  if (planes.length === 0) return null;
  const levels: RoofLevel[] = Array.isArray(model.levels) ? model.levels : [];
  const layout: LayoutResult | null = model.layout || null;
  const assignments: RoofFlashingAssignment[] = Array.isArray(model.flashingAssignments)
    ? model.flashingAssignments
    : [];
  const assets: RoofAsset[] = Array.isArray(model.assets) ? model.assets : [];
  const wallPlan: WallPlan | null = model.wallPlan || null;
  const pitchBreaks = Array.isArray(model.pitchBreaks) ? model.pitchBreaks : [];

  const assignableLines =
    levels.length > 0
      ? getAssignableRoofLinesMultiLevel(levels, planes, assets, pitchBreaks)
      : [];
  const libraryProfiles = getMergedFlashingLibrary(project);

  const bom = buildRoofBillOfMaterials({
    planes,
    levels,
    layout,
    assignments,
    assignableLines,
    assets
  });
  const orderPack = buildOrderPack({
    project,
    planes,
    levels,
    layout,
    bom,
    assignableLines,
    assignments,
    libraryProfiles,
    assets,
    wallPlan
  });

  const lines = buildOrderSourceLinesFromPack(orderPack);
  const completeness = orderPack.completenessReport;
  const dirtyFaces = Boolean(
    model.isFacesDirty === true ||
      model.dirty?.faces === true ||
      model.pipelineState?.dirty?.faces === true ||
      planes.some((plane: any) => plane?.dirty === true || plane?.needsRebuild === true)
  );
  const envelopeRevision = Number(model.envelopeSnapshot?.revision || 0);
  const ruleRevision =
    orderPack.assumptions.ruleSetRevision ||
    `rules-v${orderPack.assumptions.ruleSetVersion || 1}`;
  const revision = `env-${envelopeRevision} · ${ruleRevision}`;

  return {
    kind: 'model',
    fingerprint: fingerprintOrderLines(lines),
    revision,
    capturedAt: new Date().toISOString(),
    modelUpdatedAt: model.lastUpdatedAt || undefined,
    modelAreaM2: round(bom.totalRoofAreaM2),
    bom,
    orderPack,
    lines,
    completenessIssues: completeness?.issues || [],
    blockersCount: completeness?.blockersCount || 0,
    canLockMeasure: completeness?.canLockMeasure !== false,
    dirtyFaces,
    areaSanityWarning: bom.areaSanityWarning
  };
}

export function diffOrderSourceLines(
  previous: OrderSourceLine[],
  current: OrderSourceLine[]
): OrderLineDiff[] {
  const prevMap = new Map(previous.map((line) => [line.key, line]));
  const currMap = new Map(current.map((line) => [line.key, line]));
  const keys = Array.from(new Set([...prevMap.keys(), ...currMap.keys()])).sort();
  const diffs: OrderLineDiff[] = [];
  keys.forEach((key) => {
    const prev = prevMap.get(key);
    const curr = currMap.get(key);
    if (!prev && !curr) return;
    const base = curr || prev;
    if (!base) return;
    const previousQuantity = prev?.quantity || 0;
    const currentQuantity = curr?.quantity || 0;
    const delta = round(currentQuantity - previousQuantity);
    if (!prev && curr) {
      diffs.push({
        key,
        category: curr.category,
        description: curr.description,
        unit: curr.unit,
        previousQuantity,
        currentQuantity,
        delta,
        change: 'added'
      });
    } else if (prev && !curr) {
      diffs.push({
        key,
        category: prev.category,
        description: prev.description,
        unit: prev.unit,
        previousQuantity,
        currentQuantity,
        delta,
        change: 'removed'
      });
    } else if (Math.abs(delta) > 0.0001) {
      diffs.push({
        key,
        category: curr?.category || prev?.category || 'Order',
        description: curr?.description || prev?.description || key,
        unit: curr?.unit || prev?.unit || '',
        previousQuantity,
        currentQuantity,
        delta,
        change: 'changed'
      });
    }
  });
  return diffs;
}

export function hasScheduledRollFormDate(project: Project): boolean {
  const hasRollFormEvent = (project.fieldSchedule || []).some(
    (event) => event.type === 'Rollforming Start' && Boolean(event.date)
  );
  return hasRollFormEvent || Boolean(project.deliveryDate);
}

export function buildOrderFingerprintFromOrder(order: OnsiteMaterialOrder): string | null {
  if (order.sourceFingerprint) return order.sourceFingerprint;
  if (!order.sourceLines || order.sourceLines.length === 0) return null;
  return fingerprintOrderLines(order.sourceLines);
}

export function isOrderStale(order: OnsiteMaterialOrder, current: OrderSourceSnapshot | null): boolean {
  if (!current) return false;
  if (order.sourceKind === 'manual') return false;
  const orderFingerprint = buildOrderFingerprintFromOrder(order);
  if (!orderFingerprint) return true;
  return orderFingerprint !== current.fingerprint;
}

export function diffStoredOrderAgainstCurrent(
  order: OnsiteMaterialOrder,
  current: OrderSourceSnapshot
): OrderLineDiff[] {
  if (order.sourceKind === 'manual') return [];
  const previous =
    order.sourceLines && order.sourceLines.length > 0
      ? order.sourceLines
      : order.items.map((item) => ({
          key: `legacy|${item.category}|${item.itemDescription}`,
          category: item.category,
          description: item.itemDescription,
          quantity: item.quantity,
          unit: item.unit
        }));
  return diffOrderSourceLines(previous, current.lines);
}

function issueText(issue: any): string {
  return issue?.message || issue?.title || issue?.description || issue?.code || 'Open take-off blocker';
}

export function writeMaterialOrder(project: Project, options: OrderWriteOptions): OrderWriteResult {
  const current = buildOrderSourceFromProject(project);
  const issues: OrderWriterIssue[] = [];
  const isManual = Boolean(options.manualLines && options.manualLines.length > 0);

  if (!current) {
    issues.push({
      code: 'no_model',
      message: 'No saved roof model counts. Save the roof take-off before ordering.'
    });
    return { ok: false, current: null, issues };
  }

  if (current.dirtyFaces) {
    issues.push({
      code: 'dirty_faces',
      message: 'Roof faces have unsaved changes. Rebuild and save the roof model before ordering.'
    });
  }

  if (current.blockersCount > 0 || !current.canLockMeasure) {
    const details = current.completenessIssues.slice(0, 8).map(issueText);
    issues.push({
      code: 'completeness',
      message: `${Math.max(current.blockersCount, 1)} take-off blocker${
        current.blockersCount === 1 ? '' : 's'
      } open. Resolve them before ordering.`,
      details: details.length > 0 ? details : undefined
    });
  }

  if (current.areaSanityWarning) {
    issues.push({
      code: 'area_sanity',
      message: `Area sanity check failed: ${current.areaSanityWarning}`
    });
  }

  if (options.requireRollFormDateBeforeOrderLock && !hasScheduledRollFormDate(project)) {
    issues.push({
      code: 'roll_form_date',
      message: `Roll-forming booking required before ordering${
        options.workshopLocation ? ` (${options.workshopLocation})` : ''
      }. Add a Rollforming Start event or job delivery date first.`
    });
  }

  if (isManual) {
    if (!options.manualReason || !options.manualReason.trim()) {
      issues.push({
        code: 'manual_reason',
        message: 'Add a reason for this manual or express order.'
      });
    }
  } else {
    if (!options.seenFingerprint) {
      issues.push({
        code: 'stale',
        message: 'Open the current counts and confirm them before ordering.',
        diff: diffOrderSourceLines([], current.lines)
      });
    } else if (options.seenFingerprint !== current.fingerprint) {
      const seenLines = options.seenLines || [];
      const diff = diffOrderSourceLines(seenLines, current.lines);
      issues.push({
        code: 'stale',
        message: 'Counts changed since this order screen opened. Update to current counts before ordering.',
        diff
      });
    }
    if (current.lines.length === 0 && current.blockersCount === 0) {
      issues.push({
        code: 'no_lines',
        message: 'Current take-off has no orderable lines.'
      });
    }
  }

  if (issues.length > 0) {
    return { ok: false, current, issues };
  }

  if (isManual) {
    const manualStamp = options.nowIso ? new Date(options.nowIso).getTime() : Date.now();
    const manualLines = options.manualLines!.map((item, index) => ({
      ...item,
      id: item.id || `manual-${manualStamp}-${index + 1}`
    }));
    const order: OnsiteMaterialOrder = {
      id: `ord-manual-${manualStamp}`,
      orderNumber: `ORD-${manualStamp.toString().slice(-6)}`,
      projectId: project.id,
      projectNumber: project.projectNumber,
      orderedBy: options.orderedBy,
      supplier: options.supplier,
      orderDate: new Date(manualStamp).toISOString().slice(0, 10),
      urgency: options.urgency,
      items: manualLines,
      deliverySiteAddress: options.deliverySiteAddress || project.siteAddress,
      status: 'Sent to The Roofing Store',
      deliveryEta: options.deliveryEtaOverride,
      leadTimeDays: options.supplierBranch?.leadTimeDays,
      freightNZD: options.supplierBranch?.freightNZD,
      sourceKind: 'manual',
      sourceFingerprint: current.fingerprint,
      sourceRevision: current.revision,
      sourceLines: manualLines.map((item) => ({
        key: `manual|${item.id}`,
        category: item.category,
        description: item.itemDescription,
        quantity: item.quantity,
        unit: item.unit
      })),
      sourceCapturedAt: new Date(manualStamp).toISOString(),
      manualReason: options.manualReason!.trim()
    };
    return { ok: true, order, current, issues: [] };
  }

  const hasSheets = options.includeSheets !== false && current.bom.sheetGroups.length > 0;
  const hasFlashings = options.includeFlashings !== false && current.bom.flashingAssignments.length > 0;
  const hasHardware = options.includeHardware !== false && current.bom.estimatedScrewBoxes > 0;
  const hasUnderlay = options.includeUnderlay !== false && current.bom.estimatedUnderlayRolls > 0;

  if (!hasSheets && !hasFlashings && !hasHardware && !hasUnderlay) {
    return {
      ok: false,
      current,
      issues: [
        {
          code: 'no_lines',
          message: 'No order lines are selected from current counts.'
        }
      ]
    };
  }

  const built = buildCompleteBomMaterialOrder({
    project,
    orderedBy: options.orderedBy,
    supplier: options.supplier,
    supplierBranch: options.supplierBranch as any,
    urgency: options.urgency,
    deliveryEtaOverride: options.deliveryEtaOverride,
    bom: current.bom,
    includeSheets: hasSheets,
    includeFlashings: hasFlashings,
    includeHardware: hasHardware,
    includeUnderlay: hasUnderlay
  });

  const order: OnsiteMaterialOrder = {
    ...built,
    deliverySiteAddress: options.deliverySiteAddress || built.deliverySiteAddress,
    status: 'Sent to The Roofing Store',
    sourceKind: 'model',
    sourceFingerprint: current.fingerprint,
    sourceRevision: current.revision,
    sourceLines: current.lines,
    sourceCapturedAt: current.capturedAt
  };

  return { ok: true, order, current, issues: [] };
}
