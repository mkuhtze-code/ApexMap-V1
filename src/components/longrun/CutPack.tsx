import React, { useMemo, useState } from 'react';
import { Project } from '../../types/crm';
import {
  RoofFacet,
  LongRunSheetItem,
  LongRunFlashingItem,
  LongRunProfileKey,
  LONGRUN_PROFILES
} from '../../types/longrun';
import { calculateOffcutStats } from '../../utils/longRunRoofEngine';
import {
  buildCutPackCopyText,
  buildCutPackCsv,
  getAttentionSheets,
  getCutSheetStatusLabel
} from '../../utils/cutPack';
import {
  ActionMenu,
  Button,
  Card,
  CardHeader,
  EmptyState,
  Input,
  Select,
  Table,
  TableFrame,
  Td,
  Th
} from '../../ui/primitives';
import { StatusChip } from '../../ui/primitives';
import { OffcutPlanPanel } from '../exactroofing/OffcutPlanPanel';
import { usePriceBookRuntime } from '../../hooks/usePriceBookGate';
import { checkPriceBookProducts, type PriceBookNeed } from '../../utils/priceBookGate';
import { PriceBookStop } from '../PriceBookStop';
import type { OffcutPlanSummary } from '../../types/offcutPlan';
import type { LayoutResult } from '../../types/exactRoofing';
import {
  Check,
  Copy,
  FileSpreadsheet,
  Printer,
  RotateCw,
  Scissors
} from 'lucide-react';

interface Props {
  project: Project;
  facets: RoofFacet[];
  onUpdateFacets: (facets: RoofFacet[]) => void;
  flashings: LongRunFlashingItem[];
  onUpdateFlashings: (flashings: LongRunFlashingItem[]) => void;
  profileKey: LongRunProfileKey;
  gauge: string;
  colorName: string;
  /** Shared offcut plan for the job, when one is saved for this job. */
  offcutPlan?: OffcutPlanSummary | null;
}

const SHEET_CYCLE: LongRunSheetItem['status'][] = [
  'pending',
  'measured',
  'cut',
  'lifted',
  'fixed'
];

function statusTone(status: LongRunSheetItem['status']) {
  if (status === 'fixed') return 'done' as const;
  if (status === 'cut' || status === 'lifted') return 'info' as const;
  return 'neutral' as const;
}

function cutLabel(cut: LongRunSheetItem['topCut']): string {
  return cut === 'square' ? 'Square' : cut.replace('_', ' ');
}

function downloadCsv(filename: string, content: string) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const CutPack: React.FC<Props> = ({
  project,
  facets,
  onUpdateFacets,
  flashings,
  onUpdateFlashings,
  profileKey,
  gauge,
  colorName,
  offcutPlan
}) => {
  const priceBookRuntime = usePriceBookRuntime();
  const [activeView, setActiveView] = useState<'sheets' | 'flashings'>('sheets');
  const [selectedFacetId, setSelectedFacetId] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [showFullTable, setShowFullTable] = useState(false);
  const [copiedNotice, setCopiedNotice] = useState(false);

  const profileDef = LONGRUN_PROFILES[profileKey];
  const stats = useMemo(() => calculateOffcutStats(facets), [facets]);
  const allSheets = useMemo(() => facets.flatMap((f) => f.sheets), [facets]);
  const attentionSheets = useMemo(() => getAttentionSheets(facets), [facets]);
  const fixedCount = allSheets.filter((s) => s.status === 'fixed').length;

  const filteredSheets = useMemo(() => {
    return allSheets.filter((s) => {
      const matchesFacet = selectedFacetId === 'all' || s.facetId === selectedFacetId;
      const matchesStatus = statusFilter === 'all' || s.status === statusFilter;
      const query = searchQuery.trim().toLowerCase();
      const matchesSearch =
        !query ||
        s.sheetNumber.toLowerCase().includes(query) ||
        s.facetName.toLowerCase().includes(query) ||
        (s.offcutDestinationNotes && s.offcutDestinationNotes.toLowerCase().includes(query)) ||
        (s.notes && s.notes.toLowerCase().includes(query));
      return matchesFacet && matchesStatus && matchesSearch;
    });
  }, [allSheets, selectedFacetId, statusFilter, searchQuery]);

  const handleCycleSheetStatus = (sheetId: string) => {
    const sheet = allSheets.find((s) => s.id === sheetId);
    if (!sheet) return;
    const nextStatus = SHEET_CYCLE[(SHEET_CYCLE.indexOf(sheet.status) + 1) % SHEET_CYCLE.length];
    onUpdateFacets(
      facets.map((f) => ({
        ...f,
        sheets: f.sheets.map((s) => (s.id === sheetId ? { ...s, status: nextStatus } : s))
      }))
    );
  };

  const handleBulkSetStatus = (status: LongRunSheetItem['status']) => {
    const targetIds = new Set(filteredSheets.map((s) => s.id));
    onUpdateFacets(
      facets.map((f) => ({
        ...f,
        sheets: f.sheets.map((s) => (targetIds.has(s.id) ? { ...s, status } : s))
      }))
    );
  };

  const handleCopyCutList = () => {
    const text = buildCutPackCopyText(project, facets, profileKey, gauge, colorName);
    try {
      void navigator.clipboard?.writeText(text);
    } catch {
      // Clipboard can be blocked; the user can use CSV or Print instead.
    }
    setCopiedNotice(true);
    setTimeout(() => setCopiedNotice(false), 3000);
  };

  const handleExportCsv = () => {
    downloadCsv(`${project.projectNumber}_CutList_Sheets.csv`, buildCutPackCsv(facets));
  };

  const handlePrint = () => window.print();

  const statusButton = (sheet: LongRunSheetItem) => (
    <button
      type="button"
      onClick={() => handleCycleSheetStatus(sheet.id)}
      aria-label={`Change status for sheet ${sheet.sheetNumber}`}
      className="inline-flex min-h-11 cursor-pointer items-center rounded-md px-1.5 hover:bg-raised md:min-h-9"
    >
      <StatusChip tone={statusTone(sheet.status)}>
        {getCutSheetStatusLabel(sheet.status)}
      </StatusChip>
    </button>
  );

  const offcutLabel = (sheet: LongRunSheetItem) => {
    if (sheet.isFlippedOffcutPiece) {
      return (
        <span className="inline-flex items-center gap-1 text-xs text-ink-2">
          <RotateCw aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted" />
          {sheet.offcutSourceNotes || 'Reused flipped offcut'}
        </span>
      );
    }
    if (sheet.offcutReused && sheet.offcutLengthMm > 0) {
      return (
        <span className="inline-flex items-start gap-1 text-xs text-ink-2">
          <Scissors aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-muted" />
          <span>
            Keep {sheet.offcutLengthMm} mm offcut
            {sheet.offcutDestinationNotes ? ` → ${sheet.offcutDestinationNotes}` : ''}
          </span>
        </span>
      );
    }
    if (sheet.hasDiagonalCut) {
      return <span className="text-xs text-muted">Scrap offcut ({sheet.offcutLengthMm} mm)</span>;
    }
    return <span className="text-xs text-muted">Standard square drop (0 mm offcut)</span>;
  };

  const sheetRow = (sheet: LongRunSheetItem, showAttentionTag = false) => (
    <div
      key={sheet.id}
      className="flex flex-col gap-2 px-3 py-3 md:flex-row md:items-start md:justify-between md:gap-4 md:px-4"
    >
      <div className="flex min-w-0 items-start gap-3">
        <span className="shrink-0 rounded bg-sunken px-2 py-1 font-mono text-xs font-semibold text-ink">
          {sheet.sheetNumber}
        </span>
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
            <span className="font-mono text-sm font-semibold tabular-nums text-ink">
              {sheet.cutLengthMm} mm
            </span>
            <span className="text-[13px] text-ink-2">
              {sheet.facetName} · {sheet.pitchDeg} °
            </span>
            {showAttentionTag ? <StatusChip tone="due">Needs attention</StatusChip> : null}
          </div>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-2">
            <span>Cut {sheet.cutLengthMm} mm</span>
            <span aria-hidden="true" className="text-muted">·</span>
            <span>
              Order blank{' '}
              <span className="font-mono tabular-nums">
                {sheet.isFlippedOffcutPiece ? '0 mm (offcut)' : `${sheet.orderLengthMm} mm`}
              </span>
            </span>
            <span aria-hidden="true" className="text-muted">·</span>
            <span>
              Top {cutLabel(sheet.topCut)}
              {sheet.topCut === 'square' ? ' 90°' : ` ${sheet.topAngleDeg} °`}
            </span>
            <span aria-hidden="true" className="text-muted">·</span>
            <span>
              Bottom {cutLabel(sheet.bottomCut)}
              {sheet.bottomCut === 'square' ? ' +50 mm eaves' : ` ${sheet.bottomAngleDeg} °`}
            </span>
          </div>
          <div>{offcutLabel(sheet)}</div>
        </div>
      </div>
      <div className="flex shrink-0 items-center justify-end md:justify-start">
        {statusButton(sheet)}
      </div>
    </div>
  );

  const priceBookNeeds: PriceBookNeed[] = [
    {
      name: `${project.profile}${project.material ? ` — ${project.material}` : ''}`,
      profile: project.profile,
      material: project.material,
      matrixType: 'tray'
    }
  ];
  const priceBookGate = checkPriceBookProducts(
    priceBookRuntime.catalogue,
    priceBookNeeds,
    priceBookRuntime
  );
  if (!priceBookGate.ok) {
    return (
      <PriceBookStop
        result={priceBookGate}
        action="Building the cut pack is stopped until the shared price book has a price for this job's products."
      />
    );
  }

  return (
    <Card
      padded={false}
      className="overflow-visible max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_select]:min-h-11"
      data-testid="cut-pack-surface"
    >
      <div className="p-3 md:p-4">
        {offcutPlan ? (
          <div className="mb-3">
            <OffcutPlanPanel layout={{ offcutPlan } as LayoutResult} compact />
          </div>
        ) : null}
        <CardHeader
          className="mb-3"
          title="Cut pack"
          meta={`${project.projectNumber} · ${profileDef.name} · ${colorName}, ${gauge}`}
          action={
            <ActionMenu
              label="Export"
              menuLabel="Cut pack export actions"
              items={[
                {
                  id: 'print',
                  label: 'Print cut pack',
                  icon: <Printer className="h-4 w-4" />,
                  onSelect: handlePrint
                },
                {
                  id: 'copy',
                  label: copiedNotice ? 'Copied for ground crew' : 'Copy for ground crew',
                  icon: copiedNotice ? (
                    <Check className="h-4 w-4 text-success" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  ),
                  onSelect: handleCopyCutList
                },
                {
                  id: 'csv',
                  label: 'Download CSV',
                  icon: <FileSpreadsheet className="h-4 w-4" />,
                  onSelect: handleExportCsv
                }
              ]}
            />
          }
        />
        <p className="mb-3 text-xs leading-4 text-muted lg:text-[11px]">
          Crew cut list for ground and roof. Fix anything needing attention first, then mark each sheet
          as it moves.
        </p>

        {project.layoutPlanRevisionStatus === 'revision unknown' && (
          <p
            className="mb-3 text-[11px] font-semibold text-warning"
            data-testid="layout-plan-revision-unknown"
          >
            Revision unknown — this cut pack is still read from the old job record. The table
            backfill has not reached this job yet.
          </p>
        )}

        <div className="grid grid-cols-3 divide-x divide-line rounded-lg border border-line bg-raised text-xs">
          <div className="px-3 py-2">
            <div className="text-muted">Sheets</div>
            <div className="font-mono text-base font-medium tabular-nums text-ink">
              {allSheets.length}
            </div>
          </div>
          <div className="px-3 py-2">
            <div className="text-muted">Fixed on roof</div>
            <div className="font-mono text-base font-medium tabular-nums text-ink">
              {fixedCount} / {allSheets.length}
            </div>
          </div>
          <div className="px-3 py-2">
            <div className="text-muted">Offcuts reused</div>
            <div className="font-mono text-base font-medium tabular-nums text-ink">
              {stats.offcutsReusedCount}
            </div>
          </div>
        </div>

        <div
          role="tablist"
          aria-label="Cut pack views"
          className="mt-3 flex items-center gap-5 border-b border-line"
        >
          {(
            [
              { id: 'sheets', label: `Roofing sheets (${allSheets.length})` },
              { id: 'flashings', label: `Flashing cuts (${flashings.length})` }
            ] as const
          ).map((tab) => {
            const active = activeView === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveView(tab.id)}
                className={`-mb-px min-h-11 cursor-pointer border-b-2 px-0.5 text-sm font-semibold transition-colors md:min-h-9 ${
                  active
                    ? 'border-cobalt text-cobalt'
                    : 'border-transparent text-ink-2 hover:text-ink'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {activeView === 'sheets' && (
        <div className="border-t border-line">
          {allSheets.length === 0 ? (
            <div className="px-3 py-6 md:px-4">
              <EmptyState
                title="Nothing to cut yet."
                description="Save a roof take-off in Measure to build the cut pack for this job."
                icon={<Scissors className="h-5 w-5" aria-hidden="true" />}
              />
            </div>
          ) : null}
          {attentionSheets.length > 0 ? (
            <section aria-label="Needs attention" className="border-b border-line bg-warning-tint/60">
              <div className="flex items-center justify-between gap-2 px-3 pt-3 md:px-4">
                <h3 className="text-sm font-semibold text-ink">
                  Needs attention ({attentionSheets.length})
                </h3>
                <span className="text-xs text-muted">Angled cuts and reused offcuts</span>
              </div>
              <div className="mt-1 divide-y divide-line/70">
                {attentionSheets.map((sheet) => sheetRow(sheet, true))}
              </div>
            </section>
          ) : null}

          {allSheets.length > 0 ? (
          <div className="flex flex-col gap-2 border-b border-line p-3 md:flex-row md:flex-wrap md:items-center md:p-3">
            <Input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Filter by sheet, plane or note"
              aria-label="Filter cut pack"
              className="md:w-56"
            />
            <Select
              value={selectedFacetId}
              onChange={(e) => setSelectedFacetId(e.target.value)}
              aria-label="Filter by roof plane"
              className="md:w-44"
            >
              <option value="all">All roof planes</option>
              {facets.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name} ({f.sheets.length})
                </option>
              ))}
            </Select>
            <Select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by status"
              className="md:w-40"
            >
              <option value="all">All statuses</option>
              <option value="pending">Pending</option>
              <option value="measured">Measured</option>
              <option value="cut">Cut on ground</option>
              <option value="lifted">Lifted to roof</option>
              <option value="fixed">Fixed &amp; screwed</option>
            </Select>
            <div className="flex items-center gap-2 md:ml-auto">
              <ActionMenu
                label="Set status"
                variant="secondary"
                size="md"
                className="flex-1 md:flex-none"
                menuLabel="Bulk set status for shown sheets"
                items={[
                  {
                    id: 'all-cut',
                    label: 'Set shown to cut',
                    onSelect: () => handleBulkSetStatus('cut')
                  },
                  {
                    id: 'all-fixed',
                    label: 'Set shown to fixed',
                    onSelect: () => handleBulkSetStatus('fixed')
                  }
                ]}
              />
              <Button
                variant="secondary"
                onClick={() => setShowFullTable((value) => !value)}
                aria-expanded={showFullTable}
                className="flex-1 md:flex-none"
              >
                {showFullTable ? 'Hide full table' : 'Full table'}
              </Button>
            </div>
          </div>
          ) : null}

          {allSheets.length > 0 && filteredSheets.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-muted">
              No sheets match these filters. Clear the search or filters to see the pack.
            </div>
          ) : null}
          {allSheets.length > 0 && filteredSheets.length > 0 ? (
            <div className="divide-y divide-line">
              {filteredSheets.map((sheet) => sheetRow(sheet))}
            </div>
          ) : null}

          {showFullTable && filteredSheets.length > 0 ? (
            <div className="border-t border-line p-3 md:p-4">
              <div className="mb-2 text-xs text-muted">
                All nine columns for the office ({filteredSheets.length} sheets). The crew list above
                is the default.
              </div>
              <TableFrame>
                <Table>
                  <thead>
                    <tr>
                      <Th>Sheet</Th>
                      <Th>Roof plane</Th>
                      <Th align="right">Pitch</Th>
                      <Th align="right">Order blank</Th>
                      <Th align="right">Cut length</Th>
                      <Th>Top end angle</Th>
                      <Th>Bottom end</Th>
                      <Th>Offcut reuse / destination</Th>
                      <Th align="center">Status</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredSheets.map((sheet) => (
                      <tr key={sheet.id} className="hover:bg-raised">
                        <Td className="font-mono font-semibold">{sheet.sheetNumber}</Td>
                        <Td>{sheet.facetName}</Td>
                        <Td align="right">{sheet.pitchDeg} °</Td>
                        <Td align="right">
                          {sheet.isFlippedOffcutPiece ? '0 mm (offcut)' : `${sheet.orderLengthMm} mm`}
                        </Td>
                        <Td align="right" className="font-semibold">
                          {sheet.cutLengthMm} mm
                        </Td>
                        <Td>
                          {sheet.topCut === 'square'
                            ? 'Square (90 °)'
                            : `${cutLabel(sheet.topCut)} (${sheet.topAngleDeg} °)`}
                        </Td>
                        <Td>
                          {sheet.bottomCut === 'square'
                            ? 'Square +50 mm eaves'
                            : `${cutLabel(sheet.bottomCut)} (${sheet.bottomAngleDeg} °)`}
                        </Td>
                        <Td>{offcutLabel(sheet)}</Td>
                        <Td align="center">{statusButton(sheet)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              </TableFrame>
            </div>
          ) : null}
        </div>
      )}

      {activeView === 'flashings' && (
        <div className="border-t border-line">
          {flashings.length === 0 ? (
            <div className="px-3 py-6 md:px-4">
              <EmptyState
                title="No flashing cuts yet."
                description="Add flashings from the flashing order to see their cut list here."
                icon={<Scissors className="h-5 w-5" aria-hidden="true" />}
              />
            </div>
          ) : (
            <div className="divide-y divide-line">
              {flashings.map((fl) => (
                <div key={fl.id} className="flex flex-col gap-2 px-3 py-3 md:flex-row md:items-start md:justify-between md:gap-4 md:px-4">
                  <div className="flex min-w-0 items-start gap-3">
                    <span className="shrink-0 rounded bg-sunken px-2 py-1 font-mono text-xs font-semibold text-ink">
                      {fl.mark}
                    </span>
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="text-[13px] font-semibold text-ink">{fl.name}</span>
                        {fl.softEdgeFitted ? (
                          <StatusChip tone="neutral">Soft-edge</StatusChip>
                        ) : null}
                      </div>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-2">
                        <span>{fl.category}</span>
                        <span aria-hidden="true" className="text-muted">·</span>
                        <span>
                          Girth <span className="font-mono tabular-nums">{fl.girthMm} mm</span>
                        </span>
                        <span aria-hidden="true" className="text-muted">·</span>
                        <span>
                          Folded length{' '}
                          <span className="font-mono tabular-nums">
                            {(fl.standardLengthMm / 1000).toFixed(1)} m
                          </span>
                        </span>
                        <span aria-hidden="true" className="text-muted">·</span>
                        <span>
                          Qty <span className="font-mono tabular-nums">{fl.quantity} pcs</span>
                        </span>
                      </div>
                      <div className="text-xs text-muted">
                        Left end {fl.leftMitre || 'Square'} · Right end {fl.rightMitre || 'Square'}
                      </div>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center justify-end">
                    <StatusChip
                      tone={
                        fl.status === 'installed'
                          ? 'done'
                          : fl.status === 'folded'
                            ? 'info'
                            : 'neutral'
                      }
                    >
                      {fl.status}
                    </StatusChip>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </Card>
  );
};
