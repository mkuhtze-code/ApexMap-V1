import React, { useState } from 'react';
import { Project, OnsiteMaterialOrder } from '../../types/crm';
import { LongRunFlashingItem, FlashingCategory } from '../../types/longrun';
import {
  ActionMenu,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  ModalFooter,
  Select,
  StatusChip
} from '../../ui/primitives';
import {
  Check,
  CheckCircle2,
  Copy,
  Layers,
  Plus,
  Send,
  Sliders,
  Trash2
} from 'lucide-react';

interface Props {
  project: Project;
  flashings: LongRunFlashingItem[];
  onUpdateFlashings: (flashings: LongRunFlashingItem[]) => void;
  colorName: string;
  gauge: '0.40mm' | '0.55mm';
  onDispatchOrder: (order: OnsiteMaterialOrder) => void;
  onOpenFlashingWorkshop?: (view?: 'library' | 'orders') => void;
}

export const LongRunFlashingOrder: React.FC<Props> = ({
  project,
  flashings,
  onUpdateFlashings,
  colorName,
  gauge,
  onDispatchOrder,
  onOpenFlashingWorkshop
}) => {
  const [filterCategory, setFilterCategory] = useState<string>('all');
  const [copiedNotice, setCopiedNotice] = useState(false);
  const [showAddModal, setShowAddModal] = useState(false);
  const [cadPreviewFlashing, setCadPreviewFlashing] = useState<LongRunFlashingItem | null>(null);
  const [workshopNotice, setWorkshopNotice] = useState<string | null>(null);

  // New Flashing Form state
  const [newName, setNewName] = useState('Roll-Top Barge Flashing w/ Safety Kick');
  const [newCategory, setNewCategory] = useState<FlashingCategory>('Barge / Gable');
  const [newGirthMm, setNewGirthMm] = useState<number>(300);
  const [newFoldsCount, setNewFoldsCount] = useState<number>(3);
  const [newStandardLengthMm, setNewStandardLengthMm] = useState<number>(4000);
  const [newQuantity, setNewQuantity] = useState<number>(2);
  const [newSoftEdge, setNewSoftEdge] = useState<boolean>(false);
  const [newLeftMitre, setNewLeftMitre] = useState<string>('45 ° Apex Mitre');
  const [newRightMitre, setNewRightMitre] = useState<string>('Eaves Stop-End Turn Down');
  const [newNotes, setNewNotes] = useState<string>('');

  const totalFlashingLm = flashings.reduce(
    (acc, curr) => acc + (curr.standardLengthMm * curr.quantity) / 1000,
    0
  );
  const totalPieces = flashings.reduce((acc, curr) => acc + curr.quantity, 0);

  // Transmit flashing orders directly to FlashingWorkshop CNC bending queue
  const handlePushToWorkshopQueue = (singleItem?: LongRunFlashingItem) => {
    const itemsToPush = singleItem ? [singleItem] : flashings;
    try {
      const existingRaw = localStorage.getItem('archtech_flashing_orders');
      const existing = existingRaw ? JSON.parse(existingRaw) : [];
      
      const newLines = itemsToPush.map((item, idx) => ({
        id: `ord-${Date.now()}-${idx}`,
        projectId: project.id,
        projectName: `${project.projectNumber} · ${project.title}`,
        profileId: item.id,
        profileName: `[${item.mark}] ${item.name}`,
        quantity: item.quantity,
        pieceLengthLm: item.standardLengthMm / 1000,
        totalLinearMetres: item.totalLengthLm,
        girthTier: item.girthMm <= 300 ? 'Under 300mm' : item.girthMm <= 400 ? '300-400mm' : '400-500mm',
        developedBlankWidthMm: item.girthMm,
        notes: `Gauge: ${item.gauge} · Finish: ${item.colorName} · Left: ${item.leftMitre || 'Square'} · Right: ${item.rightMitre || 'Square'}${item.notes ? ` · Note: ${item.notes}` : ''}`,
        createdAt: new Date().toISOString().split('T')[0],
        status: 'Ready for production' as const
      }));

      localStorage.setItem('archtech_flashing_orders', JSON.stringify([...newLines, ...existing]));

      const updated = flashings.map((f) => {
        if (!singleItem || f.id === singleItem.id) {
          return { ...f, status: 'ordered' as const };
        }
        return f;
      });
      onUpdateFlashings(updated);

      setWorkshopNotice(`✓ Transmitted ${itemsToPush.length} flashing mark(s) to Flashing Workshop Bending Queue`);
      setTimeout(() => setWorkshopNotice(null), 4000);
    } catch (e) {
      console.error(e);
    }
  };

  // Quick preset catalog
  const FLASHING_PRESETS: {
    name: string;
    category: FlashingCategory;
    girthMm: number;
    foldsCount: number;
    standardLengthMm: number;
    softEdge: boolean;
    leftMitre: string;
    rightMitre: string;
    notes: string;
  }[] = [
    {
      name: 'Roll-Top Barge Flashing w/ Safety Kick',
      category: 'Barge / Gable',
      girthMm: 300,
      foldsCount: 3,
      standardLengthMm: 4000,
      softEdge: false,
      leftMitre: '45 ° Apex Mitre',
      rightMitre: 'Eaves Stop-End Turn Down',
      notes: 'Classic rolled safety hem against raking barge board'
    },
    {
      name: 'Square Fluted Barge Flashing',
      category: 'Barge / Gable',
      girthMm: 350,
      foldsCount: 4,
      standardLengthMm: 4000,
      softEdge: false,
      leftMitre: 'Square Cut',
      rightMitre: 'Under-Fascia Return',
      notes: 'Contemporary clean-line barge for trapezoidal profiles'
    },
    {
      name: 'Corrugate Soft-Edge Ridge Cap',
      category: 'Ridge Cap',
      girthMm: 450,
      foldsCount: 4,
      standardLengthMm: 6000,
      softEdge: true,
      leftMitre: '150mm Lap',
      rightMitre: 'Apex Lap',
      notes: 'Dressable soft lead/zinc strip factory flanged to ridge wings'
    },
    {
      name: 'Two-Piece Adjustable Ventilated Ridge',
      category: 'Ridge Cap',
      girthMm: 450,
      foldsCount: 4,
      standardLengthMm: 6000,
      softEdge: false,
      leftMitre: 'Lap',
      rightMitre: 'Lap',
      notes: 'Permits continuous attic cavity cross-ventilation conforming to NZBC'
    },
    {
      name: 'Internal Valley Gutter w/ 25mm Safety Hems',
      category: 'Internal Valley',
      girthMm: 450,
      foldsCount: 4,
      standardLengthMm: 4000,
      softEdge: false,
      leftMitre: 'Valley Apex Mitre',
      rightMitre: 'Gutter Bird-Beak Splay',
      notes: '0.55mm BMT heavy gauge with double safety turned hems'
    },
    {
      name: 'Over-Apron Wall Abutment Flashing',
      category: 'Apron / Abutment',
      girthMm: 300,
      foldsCount: 3,
      standardLengthMm: 4000,
      softEdge: true,
      leftMitre: 'End Stop Cleat',
      rightMitre: 'Corner Wrap 100mm',
      notes: '85mm upstand under weatherboard cavity with dressable pan edge'
    },
    {
      name: 'Eaves Drip Edge / Gutter Starter',
      category: 'Eaves Drip Edge',
      girthMm: 150,
      foldsCount: 2,
      standardLengthMm: 3000,
      softEdge: false,
      leftMitre: 'Square',
      rightMitre: 'Square',
      notes: 'Prevents underlay water tension ponding on top of fascia board'
    },
    {
      name: 'Parapet Capping (5 ° Washfall Slope)',
      category: 'Parapet Capping',
      girthMm: 450,
      foldsCount: 4,
      standardLengthMm: 4000,
      softEdge: false,
      leftMitre: 'Corner Mitre Lap',
      rightMitre: 'Stop End',
      notes: 'Slopes 5° inwards towards roof pan drainage to prevent wall staining'
    }
  ];

  const handleApplyPreset = (preset: typeof FLASHING_PRESETS[0]) => {
    setNewName(preset.name);
    setNewCategory(preset.category);
    setNewGirthMm(preset.girthMm);
    setNewFoldsCount(preset.foldsCount);
    setNewStandardLengthMm(preset.standardLengthMm);
    setNewSoftEdge(preset.softEdge);
    setNewLeftMitre(preset.leftMitre);
    setNewRightMitre(preset.rightMitre);
    setNewNotes(preset.notes);
  };

  const handleAddFlashing = () => {
    const markNumber = flashings.length + 1;
    const mark = `FL-${markNumber < 10 ? '0' + markNumber : markNumber}`;

    const item: LongRunFlashingItem = {
      id: `fl-${Date.now()}`,
      mark,
      name: newName,
      category: newCategory,
      girthMm: newGirthMm,
      foldsCount: newFoldsCount,
      standardLengthMm: newStandardLengthMm,
      quantity: newQuantity,
      totalLengthLm: (newStandardLengthMm * newQuantity) / 1000,
      effectiveLapMm: 150,
      colorName,
      gauge: newCategory === 'Internal Valley' ? '0.55mm' : gauge,
      softEdgeFitted: newSoftEdge,
      leftMitre: newLeftMitre,
      rightMitre: newRightMitre,
      status: 'ordered',
      notes: newNotes
    };

    onUpdateFlashings([...flashings, item]);
    setShowAddModal(false);
  };

  const handleRemoveFlashing = (id: string) => {
    onUpdateFlashings(flashings.filter((f) => f.id !== id));
  };

  const handleStatusChange = (id: string, status: LongRunFlashingItem['status']) => {
    onUpdateFlashings(
      flashings.map((f) => (f.id === id ? { ...f, status } : f))
    );
  };

  const handleCopyFlashingSchedule = () => {
    let text = `======================================================================
LONGRUN FLASHING CUT & FOLD SCHEDULE
Project: ${project.projectNumber} · ${project.title}
Color: ${colorName} (${gauge})
Site Delivery: ${project.siteAddress}
Total Lineal: ${totalFlashingLm.toFixed(1)} lm (${totalPieces} pieces)
======================================================================\n\n`;

    flashings.forEach((fl) => {
      text += `[${fl.mark}] ${fl.name}\n`;
      text += `  • Qty: ${fl.quantity} pcs @ ${(fl.standardLengthMm / 1000).toFixed(1)} m (${(fl.totalLengthLm).toFixed(1)} lm)\n`;
      text += `  • Girth: ${fl.girthMm} mm | Folds: ${fl.foldsCount} | Gauge: ${fl.gauge}\n`;
      if (fl.softEdgeFitted) text += `  • Edge: Soft Lead/Zinc Dressable Strip\n`;
      text += `  • Ends: Left: ${fl.leftMitre || 'Square'} | Right: ${fl.rightMitre || 'Square'}\n`;
      if (fl.notes) text += `  • Notes: ${fl.notes}\n`;
      text += `\n`;
    });

    navigator.clipboard.writeText(text);
    setCopiedNotice(true);
    setTimeout(() => setCopiedNotice(false), 3000);
  };

  const filteredFlashings = flashings.filter(
    (f) => filterCategory === 'all' || f.category === filterCategory
  );

  const categoryOptions = [
    { id: 'all', label: 'All flashings' },
    { id: 'Barge / Gable', label: 'Barges' },
    { id: 'Ridge Cap', label: 'Ridges & hips' },
    { id: 'Internal Valley', label: 'Valleys' },
    { id: 'Apron / Abutment', label: 'Aprons' },
    { id: 'Eaves Drip Edge', label: 'Eaves drips' },
    { id: 'Parapet Capping', label: 'Parapet cappings' }
  ] as const;
  const activeCategoryLabel =
    categoryOptions.find((option) => option.id === filterCategory)?.label ?? 'All flashings';
  const statuses: LongRunFlashingItem['status'][] = ['pending', 'ordered', 'folded', 'installed'];

  return (
    <Card
      padded={false}
      data-testid="longrun-flashing-order-surface"
      className="overflow-hidden max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11"
    >
      <div className="space-y-3 p-3 md:p-4">
        {workshopNotice ? (
          <div
            role="status"
            className="flex flex-col gap-2 rounded-lg border border-success/30 bg-success-tint p-3 text-xs text-success sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="flex items-start gap-2 font-semibold">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{workshopNotice}</span>
            </span>
            {onOpenFlashingWorkshop ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => onOpenFlashingWorkshop('orders')}
              >
                View workshop queue
              </Button>
            ) : null}
          </div>
        ) : null}

        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-semibold leading-6 text-ink md:text-lg">
                Flashings order
              </h3>
              <StatusChip tone="info">Production</StatusChip>
            </div>
            <p
              className="mt-0.5 text-xs leading-[18px] text-muted lg:text-[11px]"
              data-testid="longrun-flashing-order-purpose"
            >
              {project.projectNumber} · {project.title} · {colorName} ({gauge}) · fold schedule
              with 150 mm laps.
            </p>
          </div>

          {flashings.length > 0 ? (
            <div className="flex shrink-0 items-center gap-2">
              <ActionMenu
                label="Order actions"
                menuLabel="Flashing order actions"
                items={[
                  {
                    id: 'push-all',
                    label: 'Push all to workshop queue',
                    icon: <Send className="h-4 w-4" />,
                    onSelect: () => handlePushToWorkshopQueue()
                  },
                  ...(onOpenFlashingWorkshop
                    ? [
                        {
                          id: 'workshop-cad',
                          label: 'Open flashing workshop CAD',
                          icon: <Sliders className="h-4 w-4" />,
                          onSelect: () => onOpenFlashingWorkshop('library')
                        }
                      ]
                    : []),
                  {
                    id: 'copy',
                    label: copiedNotice ? 'Schedule copied' : 'Copy schedule',
                    icon: copiedNotice ? (
                      <Check className="h-4 w-4 text-success" />
                    ) : (
                      <Copy className="h-4 w-4" />
                    ),
                    onSelect: handleCopyFlashingSchedule
                  }
                ]}
              />
              <Button onClick={() => setShowAddModal(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add flashing</span>
              </Button>
            </div>
          ) : null}
        </div>

        <div className="grid grid-cols-2 divide-x divide-y divide-line rounded-lg border border-line bg-raised sm:grid-cols-4 sm:divide-y-0">
          <div className="px-3 py-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">
              Total length
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-ink">
              {totalFlashingLm.toFixed(2)} m
            </div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">
              Folded pieces
            </div>
            <div className="mt-0.5 font-mono text-base font-semibold tabular-nums text-ink">
              {totalPieces} pcs
            </div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">
              Colour &amp; gauge
            </div>
            <div className="mt-0.5 truncate text-sm font-semibold text-ink">{colorName}</div>
            <div className="text-[11px] text-muted">{gauge} G550 coil</div>
          </div>
          <div className="px-3 py-2">
            <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">
              Standard lengths
            </div>
            <div className="mt-0.5 font-mono text-sm font-semibold text-ink">
              3.00 m · 4.00 m · 6.00 m
            </div>
            <div className="text-[11px] text-muted">150 mm laps included</div>
          </div>
        </div>

        {flashings.length === 0 ? (
          <EmptyState
            title="No flashings to order yet."
            description="Add each long-run flashing mark to build the folding schedule and workshop queue."
            icon={<Layers className="h-5 w-5" aria-hidden="true" />}
            action={
              <Button onClick={() => setShowAddModal(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add flashing</span>
              </Button>
            }
          />
        ) : (
          <div className="space-y-2">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm font-semibold text-ink">
                Flashing marks ({filteredFlashings.length})
                {filterCategory !== 'all' ? (
                  <span className="ml-1 text-xs font-normal text-muted">
                    in {activeCategoryLabel}
                  </span>
                ) : null}
              </div>
              <div className="flex items-center gap-2">
                <label
                  htmlFor="longrun-flashing-category-filter"
                  className="text-xs font-medium text-muted"
                >
                  Category
                </label>
                <Select
                  id="longrun-flashing-category-filter"
                  value={filterCategory}
                  onChange={(e) => setFilterCategory(e.target.value)}
                  aria-label="Filter flashings by category"
                  className="w-48"
                >
                  {categoryOptions.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </Select>
              </div>
            </div>

            {filteredFlashings.length === 0 ? (
              <div className="rounded-lg border border-line bg-surface p-4 text-center text-xs text-muted">
                <p>No flashings in {activeCategoryLabel.toLowerCase()}.</p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-2"
                  onClick={() => setFilterCategory('all')}
                >
                  Show all flashings
                </Button>
              </div>
            ) : (
              <div className="divide-y divide-line rounded-lg border border-line bg-surface">
                {filteredFlashings.map((fl) => (
                  <div
                    key={fl.id}
                    className="grid gap-3 p-3 md:p-4 lg:grid-cols-[minmax(0,1fr)_minmax(220px,auto)] lg:items-start lg:gap-6"
                  >
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-sunken px-2 py-0.5 font-mono text-xs font-semibold text-ink">
                          {fl.mark}
                        </span>
                        <span className="text-sm font-semibold text-ink">{fl.name}</span>
                        <StatusChip tone="neutral">{fl.category}</StatusChip>
                        {fl.softEdgeFitted ? (
                          <StatusChip tone="due">Soft-edge dressable</StatusChip>
                        ) : null}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-2">
                        <span>
                          Girth{' '}
                          <span className="font-mono font-semibold tabular-nums text-ink">
                            {fl.girthMm} mm
                          </span>{' '}
                          ({fl.foldsCount} folds)
                        </span>
                        <span aria-hidden="true" className="text-muted">·</span>
                        <span>
                          Piece{' '}
                          <span className="font-mono font-semibold tabular-nums text-ink">
                            {(fl.standardLengthMm / 1000).toFixed(2)} m
                          </span>
                        </span>
                        <span aria-hidden="true" className="text-muted">·</span>
                        <span>
                          Gauge <span className="font-semibold text-ink">{fl.gauge}</span>
                        </span>
                      </div>

                      <div className="text-xs text-ink-2">
                        Left end <span className="font-medium text-ink">{fl.leftMitre || 'Square'}</span>
                        {' → '}
                        Right end <span className="font-medium text-ink">{fl.rightMitre || 'Square'}</span>
                      </div>

                      {fl.notes ? (
                        <p className="text-xs leading-[18px] text-muted">{fl.notes}</p>
                      ) : null}
                    </div>

                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between lg:flex-col lg:items-end lg:justify-start">
                      <div className="font-mono text-right tabular-nums">
                        <div className="text-sm font-semibold text-ink">
                          {fl.quantity} pcs @ {(fl.standardLengthMm / 1000).toFixed(2)} m
                        </div>
                        <div className="text-xs text-muted">
                          Total {fl.totalLengthLm.toFixed(2)} m
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <Select
                          value={fl.status}
                          onChange={(e) =>
                            handleStatusChange(
                              fl.id,
                              e.target.value as LongRunFlashingItem['status']
                            )
                          }
                          aria-label={`Status for ${fl.mark}`}
                          className="w-32 capitalize"
                        >
                          {statuses.map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </Select>
                        <ActionMenu
                          label={`Actions for ${fl.mark}`}
                          iconOnly
                          size="sm"
                          variant="secondary"
                          menuLabel={`Actions for ${fl.mark}`}
                          items={[
                            {
                              id: 'cad',
                              label: 'View CAD cross-section',
                              icon: <Sliders className="h-4 w-4" />,
                              onSelect: () => setCadPreviewFlashing(fl)
                            },
                            {
                              id: 'queue',
                              label: 'Send to workshop queue',
                              icon: <Send className="h-4 w-4" />,
                              onSelect: () => handlePushToWorkshopQueue(fl)
                            },
                            {
                              id: 'remove',
                              label: 'Remove flashing',
                              icon: <Trash2 className="h-4 w-4" />,
                              divider: true,
                              onSelect: () => handleRemoveFlashing(fl.id)
                            }
                          ]}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <Modal
        open={showAddModal}
        onClose={() => setShowAddModal(false)}
        title="Add long-run roof flashing"
        description={`${project.projectNumber} · ${colorName} (${gauge})`}
        icon={<Layers className="h-5 w-5 text-cobalt" aria-hidden="true" />}
        size="md"
        className="max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11"
      >
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold text-ink">Quick presets</div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {FLASHING_PRESETS.slice(0, 4).map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() => handleApplyPreset(p)}
                  className="rounded-md border border-line bg-surface p-2.5 text-left text-xs text-ink transition-colors hover:bg-raised active:bg-sunken"
                >
                  <div className="truncate font-semibold">{p.name}</div>
                  <div className="mt-0.5 font-mono text-[11px] text-muted">
                    Girth: {p.girthMm} mm · {p.category}
                  </div>
                </button>
              ))}
            </div>
          </div>

          <Field label="Flashing name" htmlFor="longrun-flash-name">
            <Input
              id="longrun-flash-name"
              type="text"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
            />
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Category" htmlFor="longrun-flash-category">
              <Select
                id="longrun-flash-category"
                value={newCategory}
                onChange={(e) => setNewCategory(e.target.value as FlashingCategory)}
              >
                <option value="Barge / Gable">Barge / Gable</option>
                <option value="Ridge Cap">Ridge Cap</option>
                <option value="Internal Valley">Internal Valley</option>
                <option value="Apron / Abutment">Apron / Abutment</option>
                <option value="Eaves Drip Edge">Eaves Drip Edge</option>
                <option value="Parapet Capping">Parapet Capping</option>
                <option value="Custom Fold">Custom Fold</option>
              </Select>
            </Field>
            <Field label="Girth (mm)" htmlFor="longrun-flash-girth">
              <Input
                id="longrun-flash-girth"
                type="number"
                step="25"
                value={newGirthMm}
                onChange={(e) => setNewGirthMm(Number(e.target.value))}
                className="font-mono"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Standard piece length" htmlFor="longrun-flash-length">
              <Select
                id="longrun-flash-length"
                value={newStandardLengthMm}
                onChange={(e) => setNewStandardLengthMm(Number(e.target.value))}
              >
                <option value={3000}>3,000 mm (3.00 m standard)</option>
                <option value={4000}>4,000 mm (4.00 m standard)</option>
                <option value={6000}>6,000 mm (6.00 m full fold)</option>
                <option value={2400}>2,400 mm (2.40 m short length)</option>
              </Select>
            </Field>
            <Field label="Quantity (pieces)" htmlFor="longrun-flash-qty">
              <Input
                id="longrun-flash-qty"
                type="number"
                min="1"
                value={newQuantity}
                onChange={(e) => setNewQuantity(Number(e.target.value))}
                className="font-mono"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Left end mitre" htmlFor="longrun-flash-left">
              <Input
                id="longrun-flash-left"
                type="text"
                value={newLeftMitre}
                onChange={(e) => setNewLeftMitre(e.target.value)}
                placeholder="e.g. 45 ° apex mitre"
              />
            </Field>
            <Field label="Right end mitre" htmlFor="longrun-flash-right">
              <Input
                id="longrun-flash-right"
                type="text"
                value={newRightMitre}
                onChange={(e) => setNewRightMitre(e.target.value)}
                placeholder="e.g. Stop-end turn down"
              />
            </Field>
          </div>

          <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-line bg-raised px-3 py-2 text-xs text-ink">
            <input
              type="checkbox"
              checked={newSoftEdge}
              onChange={(e) => setNewSoftEdge(e.target.checked)}
              className="h-4 w-4 rounded border-line-strong accent-cobalt"
            />
            <span>Fitted soft-edge strip (dressable lead/zinc edge for corrugated crests)</span>
          </label>

          <Field label="Site and folding notes" htmlFor="longrun-flash-notes">
            <Input
              id="longrun-flash-notes"
              type="text"
              value={newNotes}
              onChange={(e) => setNewNotes(e.target.value)}
              placeholder="e.g. 25 mm safety hem against raking barge"
            />
          </Field>
        </div>
        <ModalFooter>
          <Button variant="secondary" onClick={() => setShowAddModal(false)}>
            Cancel
          </Button>
          <Button onClick={handleAddFlashing}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add to flashing schedule</span>
          </Button>
        </ModalFooter>
      </Modal>

      <Modal
        open={Boolean(cadPreviewFlashing)}
        onClose={() => setCadPreviewFlashing(null)}
        title={
          cadPreviewFlashing
            ? `[${cadPreviewFlashing.mark}] ${cadPreviewFlashing.name}`
            : 'Flashing CAD fold spec'
        }
        description="Flashing workshop · CAD fold spec"
        icon={<Sliders className="h-5 w-5 text-cobalt" aria-hidden="true" />}
        size="lg"
        className="max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11"
      >
        {cadPreviewFlashing ? (
          <div className="space-y-3">
            <div className="relative overflow-hidden rounded-lg border border-line bg-paper p-3">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] uppercase text-muted">
                <span>Cross-section profile view (brake press tooling)</span>
                <span className="text-ink-2">
                  Girth {cadPreviewFlashing.girthMm} mm · {cadPreviewFlashing.foldsCount} folds
                </span>
              </div>

              <svg viewBox="0 0 320 160" className="mx-auto mt-2 h-40 w-full max-w-sm overflow-visible">
                <line x1="20" y1="80" x2="300" y2="80" stroke="#cbd5e1" strokeWidth="0.5" strokeDasharray="3 3" />
                <line x1="160" y1="20" x2="160" y2="140" stroke="#cbd5e1" strokeWidth="0.5" strokeDasharray="3 3" />
                {cadPreviewFlashing.category === 'Ridge Cap' ? (
                  <g>
                    <line x1="40" y1="120" x2="160" y2="45" stroke="#0284c7" strokeWidth="4" strokeLinecap="round" />
                    <line x1="160" y1="45" x2="280" y2="120" stroke="#0284c7" strokeWidth="4" strokeLinecap="round" />
                    <circle cx="160" cy="45" r="4" fill="#7c3aed" />
                    {cadPreviewFlashing.softEdgeFitted && (
                      <g>
                        <path d="M 30 120 Q 35 125 40 120" stroke="#b45309" strokeWidth="3" fill="none" />
                        <path d="M 280 120 Q 285 125 290 120" stroke="#b45309" strokeWidth="3" fill="none" />
                        <text x="30" y="140" fill="#b45309" fontSize="8" fontFamily="monospace">Soft-Edge Lead Strip</text>
                      </g>
                    )}
                    <text x="140" y="32" fill="#334155" fontSize="9" fontWeight="bold" fontFamily="monospace">150 ° Apex</text>
                  </g>
                ) : cadPreviewFlashing.category === 'Internal Valley' ? (
                  <g>
                    <line x1="50" y1="60" x2="65" y2="50" stroke="#0284c7" strokeWidth="4" strokeLinecap="round" />
                    <line x1="65" y1="50" x2="160" y2="125" stroke="#0284c7" strokeWidth="4" strokeLinecap="round" />
                    <line x1="160" y1="125" x2="255" y2="50" stroke="#0284c7" strokeWidth="4" strokeLinecap="round" />
                    <line x1="255" y1="50" x2="270" y2="60" stroke="#0284c7" strokeWidth="4" strokeLinecap="round" />
                    <circle cx="160" cy="125" r="4" fill="#7c3aed" />
                    <text x="135" y="145" fill="#334155" fontSize="9" fontWeight="bold" fontFamily="monospace">110 ° Trough</text>
                    <text x="40" y="42" fill="#64748b" fontSize="8" fontFamily="monospace">25mm Safety Hem</text>
                  </g>
                ) : cadPreviewFlashing.category === 'Apron / Abutment' ? (
                  <g>
                    <line x1="80" y1="30" x2="95" y2="30" stroke="#0284c7" strokeWidth="4" strokeLinecap="round" />
                    <line x1="95" y1="30" x2="95" y2="100" stroke="#0284c7" strokeWidth="4" strokeLinecap="round" />
                    <line x1="95" y1="100" x2="250" y2="120" stroke="#0284c7" strokeWidth="4" strokeLinecap="round" />
                    <line x1="250" y1="120" x2="260" y2="115" stroke="#0284c7" strokeWidth="4" strokeLinecap="round" />
                    <circle cx="95" cy="100" r="4" fill="#7c3aed" />
                    <text x="105" y="95" fill="#334155" fontSize="9" fontWeight="bold" fontFamily="monospace">95 ° Step</text>
                  </g>
                ) : (
                  <g>
                    <line x1="60" y1="125" x2="75" y2="135" stroke="#0284c7" strokeWidth="4" strokeLinecap="round" />
                    <line x1="75" y1="135" x2="75" y2="55" stroke="#0284c7" strokeWidth="4" strokeLinecap="round" />
                    <line x1="75" y1="55" x2="240" y2="55" stroke="#0284c7" strokeWidth="4" strokeLinecap="round" />
                    <line x1="240" y1="55" x2="255" y2="45" stroke="#0284c7" strokeWidth="4" strokeLinecap="round" />
                    <circle cx="75" cy="55" r="4" fill="#7c3aed" />
                    <circle cx="240" cy="55" r="4" fill="#7c3aed" />
                    <text x="85" y="50" fill="#334155" fontSize="9" fontWeight="bold" fontFamily="monospace">90 ° Barge Bend</text>
                    <text x="45" y="145" fill="#64748b" fontSize="8" fontFamily="monospace">15mm Kick</text>
                  </g>
                )}
              </svg>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-lg border border-line bg-raised p-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">Total girth</div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-ink">
                  {cadPreviewFlashing.girthMm} mm
                </div>
              </div>
              <div className="rounded-lg border border-line bg-raised p-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">Coil gauge</div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-ink">{cadPreviewFlashing.gauge}</div>
              </div>
              <div className="rounded-lg border border-line bg-raised p-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">Standard length</div>
                <div className="mt-0.5 font-mono font-semibold tabular-nums text-ink">
                  {(cadPreviewFlashing.standardLengthMm / 1000).toFixed(2)} m
                </div>
              </div>
              <div className="rounded-lg border border-line bg-raised p-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">Finish</div>
                <div className="mt-0.5 truncate font-semibold text-ink">{colorName}</div>
              </div>
            </div>

            <div className="rounded-lg border border-line bg-raised p-3 text-xs">
              <div className="font-semibold text-ink">Brake press technical sequence</div>
              <p className="mt-1 text-[11px] leading-relaxed text-muted">
                Formed on standard 6.0 m CNC folder with 0.8 mm inside radius tooling conforming to
                NZBC E2/AS1. Minimum lap allowance of 150 mm with silicone sealant beads.
              </p>
            </div>

            <ModalFooter className="justify-between">
              <Button variant="secondary" onClick={() => setCadPreviewFlashing(null)}>
                Close
              </Button>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                {onOpenFlashingWorkshop ? (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      setCadPreviewFlashing(null);
                      onOpenFlashingWorkshop('library');
                    }}
                  >
                    <Sliders className="h-4 w-4" aria-hidden="true" />
                    <span>Open in 2D workshop editor</span>
                  </Button>
                ) : null}
                <Button
                  onClick={() => {
                    handlePushToWorkshopQueue(cadPreviewFlashing);
                    setCadPreviewFlashing(null);
                  }}
                >
                  <Send className="h-4 w-4" aria-hidden="true" />
                  <span>Push to workshop bending queue</span>
                </Button>
              </div>
            </ModalFooter>
          </div>
        ) : null}
      </Modal>
    </Card>
  );
};
