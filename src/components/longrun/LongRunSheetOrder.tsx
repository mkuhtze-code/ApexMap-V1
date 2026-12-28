import React, { useState } from 'react';
import { Project, OnsiteMaterialOrder } from '../../types/crm';
import {
  RoofFacet,
  LongRunProfileKey,
  LONGRUN_PROFILES,
  COLORSTEEL_COLORS,
  LongRunSheetItem
} from '../../types/longrun';
import {
  calculateOffcutStats,
  calculateRoofHardwareRequirements,
  generateSupplierOrderText
} from '../../utils/longRunRoofEngine';
import {
  checkOrderLinesPriceBook,
  getPriceBookRevision,
  type PriceBookGateResult
} from '../../utils/priceBookGate';
import { usePriceBookRuntime } from '../../hooks/usePriceBookGate';
import { PriceBookStop } from '../PriceBookStop';
import {
  ActionMenu,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  Modal,
  ModalFooter,
  Select
} from '../../ui/primitives';
import {
  ShoppingCart,
  Plus,
  Copy,
  Check,
  Truck,
  Layers,
  Scissors,
  FileText,
  RefreshCw
} from 'lucide-react';

interface Props {
  project: Project;
  facets: RoofFacet[];
  onUpdateFacets: (facets: RoofFacet[]) => void;
  profileKey: LongRunProfileKey;
  onChangeProfileKey: (profile: LongRunProfileKey) => void;
  gauge: '0.40mm' | '0.55mm';
  onChangeGauge: (gauge: '0.40mm' | '0.55mm') => void;
  colorName: string;
  onChangeColorName: (color: string) => void;
  onDispatchOrder: (order: OnsiteMaterialOrder) => void;
}

export const LongRunSheetOrder: React.FC<Props> = ({
  project,
  facets,
  onUpdateFacets,
  profileKey,
  onChangeProfileKey,
  gauge,
  onChangeGauge,
  colorName,
  onChangeColorName,
  onDispatchOrder
}) => {
  const priceBookRuntime = usePriceBookRuntime();
  const [dispatchStop, setDispatchStop] = useState<PriceBookGateResult | null>(null);
  const [supplier, setSupplier] = useState<string>('The Roofing Store (Albany)');
  const [deliveryUrgency, setDeliveryUrgency] = useState<
    'Standard Delivery (3-5 Days)' | 'Urgent Roll & Run (48h)' | 'Same-Day Site Delivery'
  >('Urgent Roll & Run (48h)');
  const [requiredDate, setRequiredDate] = useState<string>(
    new Date(Date.now() + 2 * 24 * 3600 * 1000).toISOString().slice(0, 10)
  );
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [showManifestModal, setShowManifestModal] = useState(false);
  const [dispatching, setDispatching] = useState(false);

  // New Sheet Modal / Quick Add Form state
  const [targetFacetId, setTargetFacetId] = useState<string>(facets[0]?.id || '');
  const [newSheetLengthMm, setNewSheetLengthMm] = useState<number>(6200);
  const [newSheetCount, setNewSheetCount] = useState<number>(1);
  const [newSheetCutType, setNewSheetCutType] = useState<LongRunSheetItem['topCut']>('square');

  const profileDef = LONGRUN_PROFILES[profileKey];
  const stats = calculateOffcutStats(facets);
  const hardware = calculateRoofHardwareRequirements(facets, profileKey, project.windZone);

  // Group sheets to be rolled from mill (excluding zero-length sheets sourced from offcuts)
  const allOrderedSheets = facets
    .flatMap((f) => f.sheets)
    .filter((s) => !s.isFlippedOffcutPiece && s.orderLengthMm > 0);

  const lengthGroups: Record<number, number> = {};
  allOrderedSheets.forEach((s) => {
    lengthGroups[s.orderLengthMm] = (lengthGroups[s.orderLengthMm] || 0) + 1;
  });

  const sortedLengths = Object.keys(lengthGroups)
    .map(Number)
    .sort((a, b) => b - a);

  const longestSheetMm = Math.max(...sortedLengths, 0);

  // Handle adding sheets
  const handleAddSheets = () => {
    if (newSheetLengthMm <= 0 || newSheetCount <= 0) return;
    const targetFacet = facets.find((f) => f.id === targetFacetId) || facets[0];
    if (!targetFacet) return;

    const newSheets: LongRunSheetItem[] = [];
    const existingCount = targetFacet.sheets.length;

    for (let i = 0; i < newSheetCount; i++) {
      const idx = existingCount + i + 1;
      const prefix =
        targetFacet.facetType === 'hip_rake'
          ? 'H'
          : targetFacet.facetType === 'valley_junction'
            ? 'V'
            : 'G';
      newSheets.push({
        id: `sh-custom-${Date.now()}-${i}`,
        sheetNumber: `${prefix}-${idx < 10 ? '0' + idx : idx}`,
        facetId: targetFacet.id,
        facetName: targetFacet.name,
        pitchDeg: targetFacet.pitchDeg,
        orderLengthMm: newSheetLengthMm,
        cutLengthMm: newSheetLengthMm,
        topCut: newSheetCutType,
        topAngleDeg: newSheetCutType.includes('rake') ? 24 : 0,
        bottomCut: 'square',
        bottomAngleDeg: 0,
        effectiveCoverMm: profileDef.coverMm,
        eavesOverhangMm: 50,
        hasDiagonalCut: newSheetCutType !== 'square',
        offcutLengthMm: 0,
        offcutReused: false,
        status: 'pending',
        packNumber: targetFacet.facetType === 'gable' ? 1 : 2
      });
    }

    const updated = facets.map((f) =>
      f.id === targetFacet.id
        ? {
            ...f,
            sheets: [...f.sheets, ...newSheets],
            sheetCount: f.sheets.length + newSheets.length
          }
        : f
    );

    onUpdateFacets(updated);
    setNewSheetCount(1);
  };

  // Copy manifest to clipboard
  const handleCopyManifest = () => {
    const text = generateSupplierOrderText(
      project,
      facets,
      [],
      profileKey,
      gauge,
      colorName,
      supplier
    );
    navigator.clipboard.writeText(text);
    setCopiedNotice(true);
    setTimeout(() => setCopiedNotice(false), 3000);
  };

  // Dispatch official order to supplier
  const handleDispatchOfficialOrder = () => {
    const orderNumber = `ROOF-${Math.floor(1000 + Math.random() * 9000)}`;
    const items = [
      {
        id: `item-sh-${Date.now()}`,
        itemDescription: `${profileDef.name} (${colorName}, ${gauge}) - ${stats.totalSheetsOrdered} sheets (${stats.linealMetresOrdered} lm)`,
        category: 'Long-Run Roofing Sheets',
        quantity: stats.totalSheetsOrdered,
        unit: 'sheets',
        urgencyReason: deliveryUrgency
      },
      {
        id: `item-sc-${Date.now()}`,
        itemDescription: `${hardware.screwDescription} (Class 4 / 5 Neo Hex)`,
        category: 'Fasteners & Screws',
        quantity: hardware.screwBoxCount,
        unit: 'boxes (250pc)',
        urgencyReason: 'Matching sheet fixing pack'
      },
      {
        id: `item-un-${Date.now()}`,
        itemDescription: 'Heavy-Duty Self-Supporting Breathable Synthetic Underlay',
        category: 'Underlay',
        quantity: hardware.underlayRolls,
        unit: 'rolls (50 m²)',
        urgencyReason: 'Dry-in substrate protection'
      }
    ];

    const priceBookGate = checkOrderLinesPriceBook(
      items,
      priceBookRuntime.catalogue,
      priceBookRuntime
    );
    if (!priceBookGate.ok) {
      setDispatchStop(priceBookGate);
      setShowManifestModal(false);
      return;
    }

    const newOrder: OnsiteMaterialOrder = {
      id: `ord-sheets-${Date.now()}`,
      orderNumber,
      priceBookRevision: getPriceBookRevision(priceBookRuntime.catalogue),
      projectId: project.id,
      projectNumber: project.projectNumber,
      orderedBy: 'Marcus Kuhtze (LBP BP134821)',
      supplier: supplier as any,
      orderDate: new Date().toISOString().slice(0, 10),
      urgency: deliveryUrgency.includes('Same-Day')
        ? 'Urgent Same-Day HIAB'
        : 'Standard Delivery',
      items,
      deliverySiteAddress: project.siteAddress,
      status: 'Sent to The Roofing Store',
      deliveryEta: `${deliveryUrgency} · Req: ${requiredDate}`
    };

    setDispatching(true);
    onDispatchOrder(newOrder);
    setDispatching(false);
    setShowManifestModal(false);
  };

  const hasSheets = allOrderedSheets.length > 0;

  const choiceClass = (active: boolean) =>
    `min-h-11 cursor-pointer rounded-lg border p-2.5 text-left transition-colors ${
      active
        ? 'border-cobalt bg-cobalt-tint text-ink'
        : 'border-line bg-surface text-ink-2 hover:bg-raised hover:text-ink'
    }`;

  return (
    <div
      data-testid="longrun-sheet-order-surface"
      className="space-y-3 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11"
    >
      {dispatchStop && (
        <PriceBookStop
          result={dispatchStop}
          action="Building this long-run order is stopped until the shared price book has a price for every product it needs."
        />
      )}

      {/* Purpose, job line and one primary action */}
      <Card>
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <h2 className="text-base font-semibold leading-6 text-ink md:text-lg md:leading-7">
              Long-Run Roofing Sheet Order Schedule
            </h2>
            <p className="mt-0.5 text-xs leading-4 text-muted lg:text-[11px]">
              Check the roll-former lengths, gauge and colour, then send one order.
            </p>
            <p className="mt-1.5 text-[13px] leading-[18px] text-ink-2">
              {project.projectNumber} · {profileDef.name} · {colorName}, {gauge}
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <ActionMenu
              label="Export"
              menuLabel="Sheet order export actions"
              items={[
                {
                  id: 'copy-cut-schedule',
                  label: copiedNotice ? 'Copied cut schedule' : 'Copy cut schedule',
                  icon: copiedNotice ? (
                    <Check className="h-4 w-4 text-success" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  ),
                  onSelect: handleCopyManifest
                },
                {
                  id: 'copy-order-text',
                  label: 'Copy order text',
                  icon: <FileText className="h-4 w-4" />,
                  onSelect: handleCopyManifest
                }
              ]}
            />
            <Button
              variant="primary"
              onClick={() => setShowManifestModal(true)}
              disabled={!hasSheets}
            >
              <ShoppingCart className="h-4 w-4" aria-hidden="true" />
              <span>Review order manifest</span>
            </Button>
          </div>
        </div>
      </Card>

      {!hasSheets ? (
        <EmptyState
          title="No sheets to order yet."
          description="Build the roof model in Measure, or add a sheet run to a roof plane below."
          icon={<Scissors className="h-5 w-5" aria-hidden="true" />}
        />
      ) : null}

      {/* Profile, gauge, colour and supplier choices */}
      <Card>
        <CardHeader
          title="Sheet specification"
          meta={`${stats.totalSheetsOrdered} sheets ordered · ${Number(stats.linealMetresOrdered).toFixed(2)} m long-run`}
        />
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-ink-2">
              1. Select long-run roofing profile
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
              {Object.values(LONGRUN_PROFILES).map((prof) => {
                const active = profileKey === prof.key;
                return (
                  <button
                    key={prof.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeProfileKey(prof.key)}
                    className={choiceClass(active)}
                  >
                    <div className="text-xs font-semibold leading-snug">{prof.name}</div>
                    <div className="mt-1 text-[11px] leading-4 text-muted">
                      Cover <span className="font-mono tabular-nums">{prof.coverMm} mm</span> ·
                      Min pitch <span className="font-mono tabular-nums">{prof.minPitchDeg} °</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-ink-2">
                2. Steel base metal thickness (gauge)
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <button
                  type="button"
                  aria-pressed={gauge === '0.40mm'}
                  onClick={() => onChangeGauge('0.40mm')}
                  className={choiceClass(gauge === '0.40mm')}
                >
                  <div className="text-xs font-semibold">0.40mm BMT (Standard)</div>
                  <div className="mt-0.5 text-[11px] leading-4 text-muted">
                    Standard residential inland long-run
                  </div>
                </button>
                <button
                  type="button"
                  aria-pressed={gauge === '0.55mm'}
                  onClick={() => onChangeGauge('0.55mm')}
                  className={choiceClass(gauge === '0.55mm')}
                >
                  <div className="text-xs font-semibold">0.55mm BMT (Heavy Duty)</div>
                  <div className="mt-0.5 text-[11px] leading-4 text-muted">
                    Required for coastal marine &amp; high wind
                  </div>
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-xs font-semibold text-ink-2">
                3. Colour finish <span className="font-normal text-muted">({colorName})</span>
              </div>
              <div className="flex flex-wrap gap-2">
                {COLORSTEEL_COLORS.slice(0, 8).map((col) => {
                  const isSelected = colorName === col.name;
                  return (
                    <button
                      key={col.name}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => onChangeColorName(col.name)}
                      className={`inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                        isSelected
                          ? 'border-cobalt bg-cobalt-tint text-ink'
                          : 'border-line bg-surface text-ink-2 hover:bg-raised hover:text-ink'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className="h-3.5 w-3.5 shrink-0 rounded-full border border-black/20"
                        style={{ backgroundColor: col.hex }}
                      />
                      <span>{col.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 border-t border-line pt-3 sm:grid-cols-3">
            <Field label="Roll-former supplier" htmlFor="lr-sheet-supplier">
              <Select
                id="lr-sheet-supplier"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
              >
                <option value="The Roofing Store (Albany)">The Roofing Store (Albany Branch)</option>
                <option value="The Roofing Store (Highbrook)">
                  The Roofing Store (Highbrook Branch)
                </option>
                <option value="The Roofing Store (East Tamaki)">
                  The Roofing Store (East Tamaki)
                </option>
                <option value="The Roofing Store (Hamilton)">The Roofing Store (Hamilton)</option>
                <option value="Dimond Roofing (Penrose)">Dimond Roofing (Penrose)</option>
                <option value="Metalcraft Roofing (Auckland)">Metalcraft Roofing</option>
                <option value="Roofing Industries (Albany)">Roofing Industries</option>
              </Select>
            </Field>

            <Field label="Production urgency" htmlFor="lr-sheet-urgency">
              <Select
                id="lr-sheet-urgency"
                value={deliveryUrgency}
                onChange={(e) => setDeliveryUrgency(e.target.value as any)}
              >
                <option value="Urgent Roll & Run (48h)">Urgent Roll &amp; Run (48 Hours)</option>
                <option value="Standard Delivery (3-5 Days)">Standard Delivery (3-5 Days)</option>
                <option value="Same-Day Site Delivery">Same-Day Priority HIAB</option>
              </Select>
            </Field>

            <Field label="Required onsite date" htmlFor="lr-sheet-required-date">
              <Input
                id="lr-sheet-required-date"
                type="date"
                value={requiredDate}
                onChange={(e) => setRequiredDate(e.target.value)}
                className="font-mono tabular-nums"
              />
            </Field>
          </div>
        </div>
      </Card>

      {/* Summary strip */}
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
        <Card padded={false} className="p-3">
          <div className="text-[11px] font-semibold text-muted">Sheets to roll</div>
          <div className="mt-0.5 font-mono text-xl font-semibold tabular-nums text-ink">
            {stats.totalSheetsOrdered} <span className="text-xs font-normal text-muted">pcs</span>
          </div>
          <div className="text-[11px] text-success">
            +{stats.offcutsReusedCount} sourced from offcuts
          </div>
        </Card>
        <Card padded={false} className="p-3">
          <div className="text-[11px] font-semibold text-muted">Lineal metres</div>
          <div className="mt-0.5 font-mono text-xl font-semibold tabular-nums text-ink">
            {Number(stats.linealMetresOrdered).toFixed(2)}{' '}
            <span className="text-xs font-normal text-muted">m</span>
          </div>
          <div className="text-[11px] text-muted">
            Net roof cover ~{(stats.linealMetresInstalled * (profileDef.coverMm / 1000)).toFixed(1)} m²
          </div>
        </Card>
        <Card padded={false} className="p-3">
          <div className="text-[11px] font-semibold text-muted">Max transport pack</div>
          <div className="mt-0.5 font-mono text-xl font-semibold tabular-nums text-ink">
            {(longestSheetMm / 1000).toFixed(2)}{' '}
            <span className="text-xs font-normal text-muted">m</span>
          </div>
          <div className="text-[11px] text-cobalt">HIAB rig access OK (&lt;12 m)</div>
        </Card>
        <Card padded={false} className="p-3">
          <div className="text-[11px] font-semibold text-muted">Offcut savings</div>
          <div className="mt-0.5 font-mono text-xl font-semibold tabular-nums text-success">
            -${stats.estimatedDollarSavingsNZD}{' '}
            <span className="text-xs font-normal text-muted">NZD</span>
          </div>
          <div className="text-[11px] text-muted">
            {stats.linealMetresSaved} m steel scrap saved
          </div>
        </Card>
      </div>

      {/* Desktop: cut schedule beside add/hardware; phone stacks. */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] lg:items-start">
        <Card padded={false}>
          <div className="p-3 md:p-4">
            <CardHeader
              className="mb-0"
              title="Roll-former factory cut schedule"
              meta="Lengths grouped for the coil roll-former operator"
              action={
                <span className="font-mono text-xs tabular-nums text-ink-2">
                  {stats.totalSheetsOrdered} sheets
                </span>
              }
            />
          </div>
          {sortedLengths.length === 0 ? (
            <div className="border-t border-line px-3 py-6 text-center text-xs text-muted md:px-4">
              No sheet lengths on this order yet. Add a sheet run below.
            </div>
          ) : (
            <div className="divide-y divide-line border-t border-line">
              {sortedLengths.map((len) => {
                const count = lengthGroups[len];
                const lm = ((len * count) / 1000).toFixed(2);
                return (
                  <div
                    key={len}
                    className="flex items-start justify-between gap-3 px-3 py-2.5 text-xs md:px-4"
                  >
                    <div className="flex min-w-0 items-start gap-2.5">
                      <span className="shrink-0 rounded bg-raised px-2 py-1 font-mono text-xs font-semibold tabular-nums text-ink">
                        {count} ×
                      </span>
                      <div className="min-w-0">
                        <div className="font-mono text-sm font-semibold tabular-nums text-ink">
                          {(len / 1000).toFixed(2)} m{' '}
                          <span className="text-xs font-normal text-muted">({len} mm)</span>
                        </div>
                        <div className="mt-0.5 text-[11px] leading-4 text-muted">
                          {profileDef.name} · {gauge} · standard cut length
                        </div>
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono tabular-nums">
                      <div className="font-semibold text-ink">{lm} m</div>
                      <div className="text-[11px] text-muted">
                        ~{((Number(lm) * profileDef.coverMm) / 1000).toFixed(1)} m² cover
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <div className="space-y-3">
          <Card>
            <CardHeader
              title="Add a sheet run"
              meta="Adds a custom cut length to a roof plane."
            />
            <div className="space-y-3">
              <Field label="Target roof plane" htmlFor="lr-sheet-facet">
                <Select
                  id="lr-sheet-facet"
                  value={targetFacetId}
                  onChange={(e) => setTargetFacetId(e.target.value)}
                  disabled={facets.length === 0}
                >
                  {facets.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name} ({f.pitchDeg} °)
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Cut length (mm)" htmlFor="lr-sheet-length">
                <Input
                  id="lr-sheet-length"
                  type="number"
                  step="50"
                  value={newSheetLengthMm}
                  onChange={(e) => setNewSheetLengthMm(Number(e.target.value))}
                  className="font-mono tabular-nums"
                />
              </Field>
              <Field label="Quantity (sheets)" htmlFor="lr-sheet-count">
                <Input
                  id="lr-sheet-count"
                  type="number"
                  min="1"
                  value={newSheetCount}
                  onChange={(e) => setNewSheetCount(Number(e.target.value))}
                  className="font-mono tabular-nums"
                />
              </Field>
              <Button
                variant="secondary"
                fullWidth
                onClick={handleAddSheets}
                disabled={facets.length === 0}
              >
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add to schedule</span>
              </Button>
              {facets.length === 0 ? (
                <p className="text-xs text-muted">No roof planes yet. Build the roof model in Measure first.</p>
              ) : null}
            </div>
          </Card>

          <Card>
            <CardHeader
              title={
                <span className="inline-flex items-center gap-1.5">
                  <Layers className="h-4 w-4 text-cobalt" aria-hidden="true" />
                  Automatic hardware and underlay
                </span>
              }
              meta="Pack quantities follow the sheets above."
            />
            <div className="space-y-2 text-xs">
              <div className="rounded-lg border border-line bg-raised p-3">
                <div className="text-[11px] font-semibold text-muted">Roofing fasteners</div>
                <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-ink">
                  {hardware.totalScrews} screws ({hardware.screwBoxCount} boxes)
                </div>
                <div className="mt-0.5 text-[11px] leading-4 text-muted">
                  {hardware.screwDescription} (Class 4/5 w/ EPDM washer)
                </div>
              </div>
              <div className="rounded-lg border border-line bg-raised p-3">
                <div className="text-[11px] font-semibold text-muted">Synthetic underlay</div>
                <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-ink">
                  {hardware.underlayRolls} rolls (50 m² each)
                </div>
                <div className="mt-0.5 text-[11px] leading-4 text-muted">
                  Self-supporting breathable membrane (150 mm taped laps)
                </div>
              </div>
              <div className="rounded-lg border border-line bg-raised p-3">
                <div className="text-[11px] font-semibold text-muted">Profiled foam closures</div>
                <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-ink">
                  {hardware.foamInfillPairs} pairs (eaves &amp; ridge)
                </div>
                <div className="mt-0.5 text-[11px] leading-4 text-muted">
                  Keeps birds and wind-driven rain out of the flutes.
                </div>
              </div>
            </div>
          </Card>
        </div>
      </div>

      {/* Review and dispatch modal */}
      <Modal
        open={showManifestModal}
        onClose={() => setShowManifestModal(false)}
        title={`Ready to send long-run order to ${supplier}`}
        description={`${project.projectNumber} · ${project.title}`}
        icon={<ShoppingCart className="h-4 w-4 text-cobalt" aria-hidden="true" />}
        size="lg"
      >
        <pre className="max-h-72 overflow-x-auto whitespace-pre-wrap rounded-lg border border-line bg-paper p-3 font-mono text-[11px] leading-relaxed text-ink">
          {generateSupplierOrderText(project, facets, [], profileKey, gauge, colorName, supplier)}
        </pre>
        <ModalFooter className="sm:justify-between">
          <Button variant="secondary" onClick={handleCopyManifest} className="w-full sm:w-auto">
            {copiedNotice ? (
              <Check className="h-4 w-4 text-success" aria-hidden="true" />
            ) : (
              <Copy className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{copiedNotice ? 'Copied to clipboard' : 'Copy order text'}</span>
          </Button>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button
              variant="secondary"
              onClick={() => setShowManifestModal(false)}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              onClick={handleDispatchOfficialOrder}
              loading={dispatching}
              loadingLabel="Saving order..."
              className="w-full sm:w-auto"
            >
              {dispatching ? (
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Truck className="h-4 w-4" aria-hidden="true" />
              )}
              <span>Save ready to send</span>
            </Button>
          </div>
        </ModalFooter>
      </Modal>
    </div>
  );
};
