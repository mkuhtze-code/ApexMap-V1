import React, { useState } from 'react';
import { CoilStock, AccessoryStock, Project } from '../types/crm';
import { formatNZD } from '../utils/formatters';
import {
  AlertTriangle,
  ArrowDownToLine,
  Boxes,
  Layers,
  MapPin,
  Package,
  Plus,
  Search
} from 'lucide-react';
import {
  Button,
  Card,
  CardHeader,
  EmptyState,
  Field,
  Input,
  Modal,
  ModalFooter,
  SegmentedControl,
  Select,
  StatusChip,
  Table,
  TableFrame,
  Td,
  Th
} from '../ui/primitives';

function formatMetres(value: number): string {
  return `${value.toLocaleString('en-NZ', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  })} m`;
}

interface Props {
  coils: CoilStock[];
  accessories: AccessoryStock[];
  projects: Project[];
  onUpdateCoil: (updated: CoilStock) => void;
  onAddCoil: (newCoil: CoilStock) => void;
  onUpdateAccessory: (updated: AccessoryStock) => void;
}

export const InventoryManager: React.FC<Props> = ({
  coils,
  accessories,
  projects,
  onUpdateCoil,
  onAddCoil,
  onUpdateAccessory
}) => {
  const [activeTab, setActiveTab] = useState<'coils' | 'accessories'>('coils');
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCoil, setSelectedCoil] = useState<CoilStock | null>(null);
  const [isAllocateOpen, setIsAllocateOpen] = useState(false);
  const [allocateMetres, setAllocateMetres] = useState<number>(100);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(projects[0]?.id || '');
  const [isNewCoilOpen, setIsNewCoilOpen] = useState(false);

  // New Coil Form State
  const [newCoilForm, setNewCoilForm] = useState<Partial<CoilStock>>({
    coilNumber: `TRS-KC-${Math.floor(1000 + Math.random() * 9000)}`,
    material: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
    colorName: 'FlaxPod / Slate (PVDF)',
    colorHex: '#272a2b',
    thicknessMm: 0.55,
    slitWidthMm: 450,
    totalLinearMetres: 1200,
    allocatedLinearMetres: 0,
    weightKg: 2600,
    locationBay: 'Bay TRS-01 (Archtech Auckland Hub)',
    supplier: 'The Roofing Store Ltd (East Tamaki Branch)',
    minThresholdMetres: 250
  });

  const filteredCoils = coils.filter(
    (c) =>
      c.coilNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.material.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.colorName.toLowerCase().includes(searchTerm.toLowerCase()) ||
      c.locationBay.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const filteredAccessories = accessories.filter(
    (a) =>
      a.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      a.category.toLowerCase().includes(searchTerm.toLowerCase()) ||
      a.specification.toLowerCase().includes(searchTerm.toLowerCase())
  );

  const totalCoilLinearMetres = coils.reduce((acc, c) => acc + c.totalLinearMetres, 0);
  const totalAllocatedMetres = coils.reduce((acc, c) => acc + c.allocatedLinearMetres, 0);
  const totalAvailableMetres = totalCoilLinearMetres - totalAllocatedMetres;
  const lowStockCoilsCount = coils.filter(
    (c) => c.totalLinearMetres - c.allocatedLinearMetres <= c.minThresholdMetres
  ).length;

  const handleAllocateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCoil || allocateMetres <= 0) return;

    const available = selectedCoil.totalLinearMetres - selectedCoil.allocatedLinearMetres;
    if (allocateMetres > available) {
      alert(`Cannot allocate ${allocateMetres} m. Only ${available} m available.`);
      return;
    }

    const updated: CoilStock = {
      ...selectedCoil,
      allocatedLinearMetres: selectedCoil.allocatedLinearMetres + Number(allocateMetres)
    };

    onUpdateCoil(updated);
    setSelectedCoil(updated);
    setIsAllocateOpen(false);
  };

  const handleQuickReceiveCoil = (coil: CoilStock, addMetres: number) => {
    const updated: CoilStock = {
      ...coil,
      totalLinearMetres: coil.totalLinearMetres + addMetres,
      weightKg: coil.weightKg + Math.round(addMetres * 2.3)
    };
    onUpdateCoil(updated);
    if (selectedCoil?.id === coil.id) setSelectedCoil(updated);
  };

  const handleRestockAccessory = (acc: AccessoryStock, amount: number) => {
    const updated: AccessoryStock = {
      ...acc,
      quantityOnHand: acc.quantityOnHand + amount
    };
    onUpdateAccessory(updated);
  };

  const handleCreateCoilSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const created: CoilStock = {
      id: `coil-${Date.now()}`,
      coilNumber: newCoilForm.coilNumber || `NZS-${Date.now()}`,
      material:
        newCoilForm.material || 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
      colorName: newCoilForm.colorName || 'FlaxPod / Slate',
      colorHex: newCoilForm.colorHex || '#272a2b',
      thicknessMm: Number(newCoilForm.thicknessMm) || 0.55,
      slitWidthMm: Number(newCoilForm.slitWidthMm) || 450,
      totalLinearMetres: Number(newCoilForm.totalLinearMetres) || 1000,
      allocatedLinearMetres: 0,
      weightKg: Number(newCoilForm.weightKg) || 2200,
      locationBay: newCoilForm.locationBay || 'Bay TRS-01 (Archtech Auckland)',
      supplier: newCoilForm.supplier || 'The Roofing Store Ltd',
      batchDate: new Date().toISOString().split('T')[0],
      minThresholdMetres: Number(newCoilForm.minThresholdMetres) || 200
    };

    onAddCoil(created);
    setIsNewCoilOpen(false);
    setSelectedCoil(created);
  };

  const hasSearch = searchTerm.trim().length > 0;

  return (
    <div
      data-testid="coil-stock-surface"
      className="space-y-3 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11"
    >
      {/* Header: purpose, one primary action, tight stock summary */}
      <Card className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <h2 className="text-lg font-bold leading-6 text-ink">Coil &amp; Stock</h2>
            <p className="mt-0.5 text-xs leading-4 text-muted lg:text-[11px]">
              See what coil and stock you hold, what is allocated, and what is free to quote.
            </p>
          </div>
          {activeTab === 'coils' ? (
            <Button
              size="md"
              onClick={() => setIsNewCoilOpen(true)}
              className="w-full sm:w-auto"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Receive Master Coil Delivery</span>
            </Button>
          ) : null}
        </div>

        <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
          <div className="rounded-md border border-line bg-raised px-3 py-2">
            <div className="text-[11px] font-semibold uppercase leading-4 tracking-wide text-muted">
              Total raw coil stock
            </div>
            <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums leading-6 text-ink">
              {formatMetres(totalCoilLinearMetres)}
            </div>
            <div className="text-[11px] leading-4 text-muted">
              COLORSTEEL, VMZinc, Copper
            </div>
          </div>

          <div className="rounded-md border border-line bg-raised px-3 py-2">
            <div className="text-[11px] font-semibold uppercase leading-4 tracking-wide text-muted">
              Allocated to active jobs
            </div>
            <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums leading-6 text-cobalt">
              {formatMetres(totalAllocatedMetres)}
            </div>
            <div className="text-[11px] leading-4 text-muted">Committed to roll-forming</div>
          </div>

          <div className="rounded-md border border-line bg-raised px-3 py-2">
            <div className="text-[11px] font-semibold uppercase leading-4 tracking-wide text-muted">
              Net available for quoting
            </div>
            <div className="mt-0.5 font-mono text-lg font-semibold tabular-nums leading-6 text-success">
              {formatMetres(totalAvailableMetres)}
            </div>
            <div className="text-[11px] leading-4 text-muted">Unreserved linear stock</div>
          </div>

          <div className="rounded-md border border-line bg-raised px-3 py-2">
            <div className="text-[11px] font-semibold uppercase leading-4 tracking-wide text-muted">
              Low stock warnings
            </div>
            <div
              className={`mt-0.5 flex items-center gap-1.5 font-mono text-lg font-semibold tabular-nums leading-6 ${
                lowStockCoilsCount > 0 ? 'text-warning' : 'text-ink'
              }`}
            >
              {lowStockCoilsCount}
              {lowStockCoilsCount > 0 && (
                <AlertTriangle className="h-4 w-4 text-warning" aria-hidden="true" />
              )}
            </div>
            <div className="text-[11px] leading-4 text-muted">
              Below minimum buffer threshold
            </div>
          </div>
        </div>
      </Card>

      <Card padded={false}>
        <div className="flex flex-col gap-2 border-b border-line p-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative w-full sm:w-72">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted"
                aria-hidden="true"
              />
              <Input
                type="search"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Search coil number, alloy, color, bay location..."
                aria-label="Search coil and stock"
                className="pl-9"
              />
            </div>
            <SegmentedControl
              label="Stock type"
              value={activeTab}
              onChange={(id) => setActiveTab(id as 'coils' | 'accessories')}
              fullWidth
              className="sm:w-auto"
              options={[
                { id: 'coils', label: `Master Coils & Metal (${coils.length})` },
                {
                  id: 'accessories',
                  label: `Clips, Underlay & Fixings (${accessories.length})`
                }
              ]}
            />
          </div>
          {hasSearch ? (
            <button
              type="button"
              onClick={() => setSearchTerm('')}
              className="self-start rounded-md px-2 py-1.5 text-xs font-semibold text-cobalt hover:bg-raised lg:self-auto"
            >
              Clear search
            </button>
          ) : null}
        </div>

        {activeTab === 'coils' ? (
          filteredCoils.length === 0 ? (
            <div className="p-3">
              <EmptyState
                icon={<Layers className="h-5 w-5" aria-hidden="true" />}
                title={coils.length === 0 ? 'No coil stock yet.' : 'No coils match this search.'}
                description={
                  coils.length === 0
                    ? 'Receive a master coil delivery to start tracking lengths, allocations and low stock.'
                    : 'Clear the search to see every coil in stock.'
                }
                action={
                  coils.length === 0 ? (
                    <Button onClick={() => setIsNewCoilOpen(true)}>
                      <Plus className="h-4 w-4" aria-hidden="true" />
                      <span>Receive Master Coil Delivery</span>
                    </Button>
                  ) : (
                    <Button variant="secondary" onClick={() => setSearchTerm('')}>
                      Clear search
                    </Button>
                  )
                }
              />
            </div>
          ) : (
            <>
              {/* Phone card list: readable rows and 44px actions */}
              <div className="divide-y divide-line md:hidden">
                {filteredCoils.map((coil) => {
                  const available =
                    coil.totalLinearMetres - coil.allocatedLinearMetres;
                  const isLow = available <= coil.minThresholdMetres;
                  const isSelected = selectedCoil?.id === coil.id;
                  return (
                    <div
                      key={coil.id}
                      className={`space-y-2 px-3 py-3 ${
                        isSelected ? 'bg-cobalt-tint/40' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-mono text-[13px] font-semibold text-ink">
                            {coil.coilNumber}
                          </div>
                          <div className="text-xs leading-4 text-ink-2">{coil.material}</div>
                        </div>
                        {isLow ? (
                          <StatusChip tone="due">Low stock</StatusChip>
                        ) : (
                          <StatusChip tone="done">In stock</StatusChip>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-xs text-ink-2">
                        <span
                          className="h-4 w-4 shrink-0 rounded-sm border border-line-strong"
                          style={{ backgroundColor: coil.colorHex }}
                          aria-hidden="true"
                        />
                        <span className="font-medium text-ink">{coil.colorName}</span>
                        <span aria-hidden="true" className="text-muted">
                          ·
                        </span>
                        <span className="font-mono tabular-nums">
                          {coil.thicknessMm} mm gauge
                        </span>
                        <span aria-hidden="true" className="text-muted">
                          ·
                        </span>
                        <span className="font-mono tabular-nums">
                          {coil.slitWidthMm} mm slit
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 rounded-md border border-line bg-raised px-2.5 py-2 text-xs">
                        <div>
                          <div className="text-[11px] text-muted">Total</div>
                          <div className="font-mono font-semibold tabular-nums text-ink">
                            {formatMetres(coil.totalLinearMetres)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-muted">Allocated</div>
                          <div className="font-mono font-semibold tabular-nums text-cobalt">
                            {formatMetres(coil.allocatedLinearMetres)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-muted">Available</div>
                          <div
                            className={`font-mono font-semibold tabular-nums ${
                              isLow ? 'text-warning' : 'text-success'
                            }`}
                          >
                            {formatMetres(available)}
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-muted">
                        <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                        <span>{coil.locationBay}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          variant="secondary"
                          onClick={() => {
                            setSelectedCoil(coil);
                            setIsAllocateOpen(true);
                          }}
                        >
                          Allocate
                        </Button>
                        <Button
                          variant="secondary"
                          onClick={() => handleQuickReceiveCoil(coil, 300)}
                        >
                          <ArrowDownToLine className="h-4 w-4" aria-hidden="true" />
                          <span>+300 m</span>
                        </Button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop: table + selected coil detail side by side */}
              <div
                className={`hidden md:grid ${
                  selectedCoil
                    ? 'md:grid-cols-[minmax(0,1fr)_280px] lg:grid-cols-[minmax(0,1fr)_320px]'
                    : 'md:grid-cols-1'
                }`}
              >
                <div className={`min-w-0 ${selectedCoil ? 'md:border-r md:border-line' : ''}`}>
                  <TableFrame className="rounded-none border-0">
                    <Table>
                      <thead>
                        <tr>
                          <Th>Coil ID &amp; material</Th>
                          <Th>Colour</Th>
                          <Th>Dimensions</Th>
                          <Th align="right">Total</Th>
                          <Th align="right">Allocated</Th>
                          <Th align="right">Available</Th>
                          <Th>Yard bay</Th>
                          <Th align="right">Actions</Th>
                        </tr>
                      </thead>
                      <tbody>
                        {filteredCoils.map((coil) => {
                          const available =
                            coil.totalLinearMetres - coil.allocatedLinearMetres;
                          const isLow = available <= coil.minThresholdMetres;
                          return (
                            <tr
                              key={coil.id}
                              onClick={() => setSelectedCoil(coil)}
                              className={`cursor-pointer hover:bg-raised/70 ${
                                selectedCoil?.id === coil.id ? 'bg-cobalt-tint/40' : ''
                              }`}
                            >
                              <Td>
                                <div className="font-mono font-semibold text-ink">
                                  {coil.coilNumber}
                                </div>
                                <div className="text-[11px] text-muted">{coil.material}</div>
                              </Td>
                              <Td>
                                <div className="flex items-center gap-2">
                                  <span
                                    className="h-4 w-4 shrink-0 rounded-sm border border-line-strong"
                                    style={{ backgroundColor: coil.colorHex }}
                                    aria-hidden="true"
                                  />
                                  <span className="font-medium text-ink">{coil.colorName}</span>
                                </div>
                              </Td>
                              <Td className="font-mono text-ink-2">
                                <div>{coil.thicknessMm} mm gauge</div>
                                <div className="text-[11px] text-muted">
                                  {coil.slitWidthMm} mm slit width
                                </div>
                              </Td>
                              <Td align="right" className="whitespace-nowrap font-mono tabular-nums text-ink">
                                {formatMetres(coil.totalLinearMetres)}
                              </Td>
                              <Td align="right" className="whitespace-nowrap font-mono tabular-nums text-cobalt">
                                {formatMetres(coil.allocatedLinearMetres)}
                              </Td>
                              <Td align="right" className="whitespace-nowrap">
                                <span
                                  className={`font-mono font-semibold tabular-nums ${
                                    isLow ? 'text-warning' : 'text-success'
                                  }`}
                                >
                                  {formatMetres(available)}
                                </span>
                                {isLow ? (
                                  <span className="block text-[11px] font-semibold text-warning">
                                    Low stock
                                  </span>
                                ) : null}
                              </Td>
                              <Td className="text-[11px] text-ink-2">{coil.locationBay}</Td>
                              <Td align="right">
                                <div
                                  className="flex items-center justify-end gap-1.5"
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => {
                                      setSelectedCoil(coil);
                                      setIsAllocateOpen(true);
                                    }}
                                  >
                                    Allocate
                                  </Button>
                                  <Button
                                    variant="secondary"
                                    size="sm"
                                    onClick={() => handleQuickReceiveCoil(coil, 300)}
                                    aria-label={`Receive 300 m to ${coil.coilNumber}`}
                                  >
                                    +300 m
                                  </Button>
                                </div>
                              </Td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </Table>
                  </TableFrame>
                </div>

                {selectedCoil ? (
                <aside className="p-3" aria-label="Selected coil">
                  <div className="space-y-3">
                      <div>
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-muted">
                          Selected coil
                        </div>
                        <div className="mt-0.5 font-mono text-sm font-semibold text-ink">
                          {selectedCoil.coilNumber}
                        </div>
                        <div className="text-xs text-ink-2">{selectedCoil.material}</div>
                      </div>
                      <div className="flex items-center gap-2 text-xs text-ink-2">
                        <span
                          className="h-4 w-4 shrink-0 rounded-sm border border-line-strong"
                          style={{ backgroundColor: selectedCoil.colorHex }}
                          aria-hidden="true"
                        />
                        <span className="font-medium text-ink">{selectedCoil.colorName}</span>
                      </div>
                      <dl className="divide-y divide-line rounded-md border border-line bg-raised text-xs">
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                          <dt className="text-muted">Available</dt>
                          <dd className="font-mono font-semibold tabular-nums text-ink">
                            {formatMetres(
                              selectedCoil.totalLinearMetres -
                                selectedCoil.allocatedLinearMetres
                            )}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                          <dt className="text-muted">Allocated</dt>
                          <dd className="font-mono tabular-nums text-cobalt">
                            {formatMetres(selectedCoil.allocatedLinearMetres)}
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                          <dt className="text-muted">Weight</dt>
                          <dd className="font-mono tabular-nums text-ink">
                            {selectedCoil.weightKg.toLocaleString()} kg
                          </dd>
                        </div>
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                          <dt className="text-muted">Bay</dt>
                          <dd className="text-right text-ink-2">{selectedCoil.locationBay}</dd>
                        </div>
                        <div className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                          <dt className="text-muted">Supplier</dt>
                          <dd className="text-right text-ink-2">{selectedCoil.supplier}</dd>
                        </div>
                      </dl>
                      <div className="grid grid-cols-2 gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setIsAllocateOpen(true)}
                        >
                          Allocate
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => handleQuickReceiveCoil(selectedCoil, 300)}
                        >
                          +300 m
                        </Button>
                      </div>
                    </div>
                </aside>
                ) : null}
              </div>
            </>
          )
        ) : filteredAccessories.length === 0 ? (
          <div className="p-3">
            <EmptyState
              icon={<Package className="h-5 w-5" aria-hidden="true" />}
              title={
                accessories.length === 0
                  ? 'No clips, underlay or fixings yet.'
                  : 'No stock items match this search.'
              }
              description={
                accessories.length === 0
                  ? 'Stock lines appear here with on-hand quantities, minimum thresholds and unit cost.'
                  : 'Clear the search to see every accessory in stock.'
              }
              action={
                accessories.length > 0 ? (
                  <Button variant="secondary" onClick={() => setSearchTerm('')}>
                    Clear search
                  </Button>
                ) : undefined
              }
            />
          </div>
        ) : (
          <>
            {/* Phone accessory list */}
            <div className="divide-y divide-line md:hidden">
              {filteredAccessories.map((acc) => {
                const isLow = acc.quantityOnHand <= acc.minStockLevel;
                return (
                  <div key={acc.id} className="space-y-2 px-3 py-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-ink">{acc.name}</div>
                        <div className="text-xs text-muted">{acc.category}</div>
                      </div>
                      {isLow ? <StatusChip tone="due">Low stock</StatusChip> : null}
                    </div>
                    <p className="text-xs leading-4 text-ink-2">{acc.specification}</p>
                    <div className="grid grid-cols-3 gap-2 rounded-md border border-line bg-raised px-2.5 py-2 text-xs">
                      <div>
                        <div className="text-[11px] text-muted">On hand</div>
                        <div
                          className={`font-mono font-semibold tabular-nums ${
                            isLow ? 'text-warning' : 'text-ink'
                          }`}
                        >
                          {acc.quantityOnHand} {acc.unit}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-muted">Min</div>
                        <div className="font-mono tabular-nums text-ink-2">
                          {acc.minStockLevel} {acc.unit}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-muted">Unit cost</div>
                        <div className="font-mono tabular-nums text-ink">
                          {formatNZD(acc.unitCostNZD)}
                        </div>
                      </div>
                    </div>
                    <Button
                      variant="secondary"
                      fullWidth
                      onClick={() => handleRestockAccessory(acc, 10)}
                    >
                      +10 Units
                    </Button>
                  </div>
                );
              })}
            </div>

            {/* Desktop accessories table */}
            <div className="hidden md:block">
              <TableFrame className="rounded-none border-0">
                <Table>
                  <thead>
                    <tr>
                      <Th>Accessory item &amp; category</Th>
                      <Th>NZBC specification &amp; standard</Th>
                      <Th align="right">On hand</Th>
                      <Th align="right">Min threshold</Th>
                      <Th align="right">Unit cost</Th>
                      <Th align="right">Restock</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAccessories.map((acc) => {
                      const isLow = acc.quantityOnHand <= acc.minStockLevel;
                      return (
                        <tr key={acc.id} className="hover:bg-raised/70">
                          <Td>
                            <div className="font-semibold text-ink">{acc.name}</div>
                            <div className="text-[11px] text-muted">{acc.category}</div>
                          </Td>
                          <Td className="max-w-xs text-ink-2">{acc.specification}</Td>
                          <Td align="right">
                            <span
                              className={`font-mono font-semibold tabular-nums ${
                                isLow ? 'text-warning' : 'text-ink'
                              }`}
                            >
                              {acc.quantityOnHand} {acc.unit}
                            </span>
                            {isLow ? (
                              <span className="block text-[11px] font-semibold text-warning">
                                Low stock
                              </span>
                            ) : null}
                          </Td>
                          <Td align="right" className="font-mono tabular-nums text-muted">
                            {acc.minStockLevel} {acc.unit}
                          </Td>
                          <Td align="right" className="font-mono tabular-nums text-ink">
                            {formatNZD(acc.unitCostNZD)}
                          </Td>
                          <Td align="right">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleRestockAccessory(acc, 10)}
                            >
                              +10 Units
                            </Button>
                          </Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </Table>
              </TableFrame>
            </div>
          </>
        )}
      </Card>

      {/* Allocate Coil Modal */}
      <Modal
        open={isAllocateOpen && Boolean(selectedCoil)}
        onClose={() => setIsAllocateOpen(false)}
        title="Allocate Coil to Architectural Project"
        description="Reserve coil length for a job. Stock numbers update immediately."
        icon={<Layers className="h-4 w-4 text-cobalt" aria-hidden="true" />}
        size="md"
      >
        {selectedCoil ? (
          <form onSubmit={handleAllocateSubmit} className="space-y-3">
            <div className="space-y-1 rounded-md border border-line bg-raised p-3 text-xs">
              <div>
                <span className="font-semibold text-ink">Coil ID:</span>{' '}
                <span className="font-mono text-ink-2">{selectedCoil.coilNumber}</span>
              </div>
              <div>
                <span className="font-semibold text-ink">Material:</span>{' '}
                <span className="text-ink-2">
                  {selectedCoil.material} ({selectedCoil.colorName})
                </span>
              </div>
              <div>
                <span className="font-semibold text-ink">Available:</span>{' '}
                <span className="font-mono tabular-nums text-ink">
                  {formatMetres(
                    selectedCoil.totalLinearMetres - selectedCoil.allocatedLinearMetres
                  )}
                </span>
              </div>
            </div>

            <Field label="Select Project" htmlFor="allocate-coil-project">
              <Select
                id="allocate-coil-project"
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectNumber} · {p.title} ({p.roofAreaM2} m²)
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Linear Metres to Allocate" htmlFor="allocate-coil-metres">
              <Input
                id="allocate-coil-metres"
                type="number"
                min="1"
                max={selectedCoil.totalLinearMetres - selectedCoil.allocatedLinearMetres}
                value={allocateMetres}
                onChange={(e) => setAllocateMetres(Number(e.target.value))}
                className="font-mono"
              />
            </Field>

            <ModalFooter>
              <Button variant="secondary" onClick={() => setIsAllocateOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Confirm Allocation</Button>
            </ModalFooter>
          </form>
        ) : null}
      </Modal>

      {/* Receive New Coil Modal */}
      <Modal
        open={isNewCoilOpen}
        onClose={() => setIsNewCoilOpen(false)}
        title="Receive New Coil Delivery"
        description="Register a coil so it can be allocated and counted as available stock."
        icon={<ArrowDownToLine className="h-4 w-4 text-cobalt" aria-hidden="true" />}
        size="lg"
      >
        <form onSubmit={handleCreateCoilSubmit} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Coil Serial Number" htmlFor="new-coil-number" required>
              <Input
                id="new-coil-number"
                type="text"
                required
                value={newCoilForm.coilNumber}
                onChange={(e) => setNewCoilForm({ ...newCoilForm, coilNumber: e.target.value })}
                className="font-mono"
              />
            </Field>
            <Field label="Metal / Brand" htmlFor="new-coil-material">
              <Select
                id="new-coil-material"
                value={newCoilForm.material}
                onChange={(e) =>
                  setNewCoilForm({ ...newCoilForm, material: e.target.value as any })
                }
              >
                <option value="Kiwicolour® Vitor+ PVDF (The Roofing Store)">
                  Kiwicolour® Vitor+ PVDF (The Roofing Store)
                </option>
                <option value="Kiwicolour® Zenex+ Extreme Coastal">
                  Kiwicolour® Zenex+ Extreme Coastal
                </option>
                <option value="UniCote® Lux Architectural Pattern">
                  UniCote® Lux Architectural Pattern
                </option>
                <option value="The Roofing Store MagnaFlow®">
                  The Roofing Store MagnaFlow®
                </option>
                <option value="Architectural Copper (0.6mm)">
                  Architectural Copper (0.6mm)
                </option>
                <option value="Terne-Coated Stainless Steel">
                  Terne-Coated Stainless Steel
                </option>
                <option value="VMZinc® Anthra-Zinc">VMZinc® Anthra-Zinc</option>
                <option value="Weathering Steel (CORTEN)">Weathering Steel (CORTEN)</option>
              </Select>
            </Field>
            <Field label="Color Name" htmlFor="new-coil-color">
              <Input
                id="new-coil-color"
                type="text"
                value={newCoilForm.colorName}
                onChange={(e) => setNewCoilForm({ ...newCoilForm, colorName: e.target.value })}
                placeholder="e.g. FlaxPod (CB01)"
              />
            </Field>
            <Field label="Slit Width (mm)" htmlFor="new-coil-slit">
              <Input
                id="new-coil-slit"
                type="number"
                value={newCoilForm.slitWidthMm}
                onChange={(e) =>
                  setNewCoilForm({ ...newCoilForm, slitWidthMm: Number(e.target.value) })
                }
                className="font-mono"
              />
            </Field>
            <Field label="Linear Metres" htmlFor="new-coil-length">
              <Input
                id="new-coil-length"
                type="number"
                value={newCoilForm.totalLinearMetres}
                onChange={(e) =>
                  setNewCoilForm({ ...newCoilForm, totalLinearMetres: Number(e.target.value) })
                }
                className="font-mono"
              />
            </Field>
            <Field label="Yard Location Bay" htmlFor="new-coil-bay">
              <Input
                id="new-coil-bay"
                type="text"
                value={newCoilForm.locationBay}
                onChange={(e) => setNewCoilForm({ ...newCoilForm, locationBay: e.target.value })}
              />
            </Field>
          </div>

          <ModalFooter>
            <Button variant="secondary" onClick={() => setIsNewCoilOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Register Coil in Inventory</Button>
          </ModalFooter>
        </form>
      </Modal>
    </div>
  );
};
