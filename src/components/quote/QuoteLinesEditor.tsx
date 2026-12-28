import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Check,
  FileSpreadsheet,
  MoreHorizontal,
  Plus,
  Trash2
} from 'lucide-react';
import type { SpreadsheetRow, SpreadsheetSection } from '../../types/crm';
import {
  ActionMenu,
  Button,
  Card,
  EmptyState,
  Field,
  Input,
  Modal,
  ModalFooter,
  StatusChip
} from '../../ui/primitives';

export interface QuoteLinesEditorProps {
  quoteLabel: string;
  statusLabel: string;
  totalNZD: number;
  subtotalNZD: number;
  gstNZD: number;
  sections: SpreadsheetSection[];
  rows: SpreadsheetRow[];
  canSeeCosts: boolean;
  locked: boolean;
  onBack: () => void;
  onSaveRows: (rows: SpreadsheetRow[]) => void;
  onAddSection: () => void;
  onOpenImport: () => void;
  onOpenPaste: () => void;
  onExportCsv: () => void;
  onCopyExcel: () => void;
}

interface LineDraft {
  rowId: string | null;
  sectionId: string;
  description: string;
  quantity: string;
  unit: string;
  unitCostNZD: string;
  markupPercent: string;
  unitSellNZD: string;
}

const money = (amount: number): string =>
  new Intl.NumberFormat('en-NZ', {
    style: 'currency',
    currency: 'NZD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  }).format(Number.isFinite(amount) ? amount : 0);

const round2 = (value: number): number => Math.round(value * 100) / 100;

function draftFromRow(row: SpreadsheetRow): LineDraft {
  return {
    rowId: row.id,
    sectionId: row.sectionId,
    description: row.description,
    quantity: String(row.quantity),
    unit: row.unit,
    unitCostNZD: String(row.unitCostNZD),
    markupPercent: String(row.markupPercent),
    unitSellNZD: String(row.unitSellNZD)
  };
}

function statusTone(label: string): 'done' | 'due' | 'info' | 'neutral' | 'blocked' {
  const value = label.toLowerCase();
  if (value.includes('accepted')) return 'done';
  if (value.includes('draft')) return 'neutral';
  if (value.includes('sent') || value.includes('viewed')) return 'info';
  if (value.includes('expired') || value.includes('declined') || value.includes('cancelled')) {
    return 'blocked';
  }
  if (value.includes('superseded')) return 'neutral';
  return 'due';
}

export const QuoteLinesEditor: React.FC<QuoteLinesEditorProps> = ({
  quoteLabel,
  statusLabel,
  totalNZD,
  subtotalNZD,
  gstNZD,
  sections,
  rows,
  canSeeCosts,
  locked,
  onBack,
  onSaveRows,
  onAddSection,
  onOpenImport,
  onOpenPaste,
  onExportCsv,
  onCopyExcel
}) => {
  const [draft, setDraft] = useState<LineDraft | null>(null);
  const [error, setError] = useState<string | null>(null);

  const rowsBySection = useMemo(() => {
    const map = new Map<string, SpreadsheetRow[]>();
    for (const section of sections) map.set(section.id, []);
    for (const row of rows) {
      const list = map.get(row.sectionId);
      if (list) list.push(row);
      else map.set(row.sectionId, [row]);
    }
    return map;
  }, [rows, sections]);

  const openAdd = () => {
    if (locked || sections.length === 0) return;
    setError(null);
    setDraft({
      rowId: null,
      sectionId: sections[0].id,
      description: '',
      quantity: '1',
      unit: 'sum',
      unitCostNZD: '250',
      markupPercent: '20',
      unitSellNZD: '300'
    });
  };

  const openEdit = (row: SpreadsheetRow) => {
    setError(null);
    setDraft(draftFromRow(row));
  };

  const closeSheet = () => {
    setDraft(null);
    setError(null);
  };

  const updateCost = (value: string) => {
    setDraft((current) => {
      if (!current) return current;
      const cost = Number(value) || 0;
      const markup = Number(current.markupPercent) || 0;
      const sell = round2(cost * (1 + markup / 100));
      return { ...current, unitCostNZD: value, unitSellNZD: String(sell) };
    });
  };

  const updateMarkup = (value: string) => {
    setDraft((current) => {
      if (!current) return current;
      const cost = Number(current.unitCostNZD) || 0;
      const markup = Number(value) || 0;
      const sell = round2(cost * (1 + markup / 100));
      return { ...current, markupPercent: value, unitSellNZD: String(sell) };
    });
  };

  const updateSell = (value: string) => {
    setDraft((current) => {
      if (!current) return current;
      const cost = Number(current.unitCostNZD) || 0;
      const sell = Number(value) || 0;
      const markup = cost > 0 ? Math.round(((sell - cost) / cost) * 1000) / 10 : Number(current.markupPercent) || 0;
      return { ...current, unitSellNZD: value, markupPercent: String(markup) };
    });
  };

  const saveDraft = (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft || locked) return;
    const description = draft.description.trim();
    if (!description) {
      setError('Add a short description for this line.');
      return;
    }

    const quantity = Number(draft.quantity);
    const unitCostNZD = Number(draft.unitCostNZD);
    const markupPercent = Number(draft.markupPercent);
    const unitSellNZD = Number(draft.unitSellNZD);
    if (!Number.isFinite(quantity) || quantity < 0) {
      setError('Enter a quantity of 0 or more.');
      return;
    }
    if (!Number.isFinite(unitSellNZD) || unitSellNZD < 0) {
      setError('Enter a sell rate of 0 or more.');
      return;
    }

    const totalNZD = round2(quantity * unitSellNZD);
    const formula = `=${quantity} * ${unitSellNZD}`;

    if (draft.rowId) {
      onSaveRows(
        rows.map((row) =>
          row.id === draft.rowId
            ? {
                ...row,
                description,
                quantity,
                unit: draft.unit.trim() || 'sum',
                unitCostNZD: Number.isFinite(unitCostNZD) ? unitCostNZD : row.unitCostNZD,
                markupPercent: Number.isFinite(markupPercent) ? markupPercent : row.markupPercent,
                unitSellNZD,
                totalNZD,
                formula
              }
            : row
        )
      );
    } else {
      const newRow: SpreadsheetRow = {
        id: `row-${Date.now()}`,
        sectionId: draft.sectionId,
        itemCode: 'CUSTOM',
        description,
        category: 'General',
        quantity,
        unit: draft.unit.trim() || 'sum',
        wastagePercent: 0,
        unitCostNZD: Number.isFinite(unitCostNZD) ? unitCostNZD : 250,
        markupPercent: Number.isFinite(markupPercent) ? markupPercent : 20,
        unitSellNZD,
        totalNZD,
        formula,
        notes: 'Custom line item entered directly into the quote lines editor.',
        supplier: 'The Roofing Store'
      };
      onSaveRows([...rows, newRow]);
    }
    closeSheet();
  };

  const removeRow = () => {
    if (!draft?.rowId || locked) return;
    onSaveRows(rows.filter((row) => row.id !== draft.rowId));
    closeSheet();
  };

  const actionItems = [
    {
      id: 'add-package',
      label: 'Add package',
      icon: <Plus className="h-4 w-4" />,
      onSelect: onAddSection,
      disabled: locked
    },
    {
      id: 'import',
      label: 'Import takeoff',
      icon: <FileSpreadsheet className="h-4 w-4" />,
      onSelect: onOpenImport,
      disabled: locked
    },
    {
      id: 'paste',
      label: 'Paste from Excel',
      icon: <FileSpreadsheet className="h-4 w-4" />,
      onSelect: onOpenPaste,
      disabled: locked
    },
    {
      id: 'export',
      label: 'Export CSV',
      onSelect: onExportCsv
    },
    {
      id: 'copy',
      label: 'Copy for Excel',
      onSelect: onCopyExcel
    }
  ];

  const editing = Boolean(draft?.rowId);

  return (
    <div className="space-y-4 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11" data-testid="quote-lines-editor">
      <Card padded={false}>
        <div className="flex flex-col gap-3 p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2">
              <Button variant="secondary" size="sm" onClick={onBack}>
                <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                <span>Back to quote</span>
              </Button>
              <span className="truncate font-mono text-xs tabular-nums text-muted">{quoteLabel}</span>
            </div>
            <div className="flex items-center gap-2">
              {!locked && sections.length > 0 ? (
                <Button variant="primary" size="sm" onClick={openAdd}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add line</span>
                </Button>
              ) : null}
              {!locked && sections.length === 0 ? (
                <Button variant="primary" size="sm" onClick={onAddSection}>
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  <span>Add package</span>
                </Button>
              ) : null}
              <ActionMenu
                label="Line actions"
                size="sm"
                variant="secondary"
                icon={<MoreHorizontal className="h-4 w-4" aria-hidden="true" />}
                items={actionItems}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-end justify-between gap-3 border-t border-line pt-3">
            <div className="min-w-0">
              <h1 className="text-lg font-semibold leading-6 text-ink">Quote lines</h1>
              <p className="mt-0.5 text-xs leading-4 text-muted">
                Edit one line at a time. Totals update when you save the line.
              </p>
            </div>
            <div className="text-left sm:text-right">
              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                <StatusChip tone={statusTone(statusLabel)}>{statusLabel}</StatusChip>
                <span className="text-xs font-semibold text-muted">Total incl. GST</span>
              </div>
              <div className="mt-0.5 font-mono text-2xl leading-7 font-semibold tabular-nums text-ink">
                {money(totalNZD)}
              </div>
              <div className="font-mono text-xs tabular-nums text-muted">
                Excl. {money(subtotalNZD)} · GST {money(gstNZD)}
              </div>
            </div>
          </div>

          {locked ? (
            <p className="rounded-md border border-line bg-raised px-3 py-2 text-[13px] leading-[18px] text-ink-2">
              This quote is locked. Create a draft version or variation to change lines.
            </p>
          ) : null}
        </div>
      </Card>

      {rows.length === 0 ? (
        <EmptyState
          title="No line items yet"
          description={
            locked
              ? 'This quote has no line items. Create a draft version or variation to add them.'
              : 'Add a line manually, import a takeoff from Measure, or run Smart Scope Takeoff to fill this quote.'
          }
          action={
            !locked && sections.length > 0 ? (
              <Button variant="primary" onClick={openAdd}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add line</span>
              </Button>
            ) : !locked ? (
              <Button variant="primary" onClick={onAddSection}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                <span>Add package</span>
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          {sections.map((section, sectionIndex) => {
            const sectionRows = rowsBySection.get(section.id) || [];
            const sectionTotal = sectionRows.reduce((sum, row) => sum + (row.totalNZD || 0), 0);
            return (
              <Card key={section.id} padded={false}>
                <div className="flex items-start justify-between gap-3 border-b border-line px-3 py-3 sm:px-4">
                  <div className="min-w-0">
                    <h2 className="text-sm font-semibold leading-5 text-ink">
                      <span className="mr-2 font-mono text-xs text-muted">
                        {String(sectionIndex + 1).padStart(2, '0')}
                      </span>
                      {section.title}
                    </h2>
                    <p className="mt-0.5 text-xs text-muted">
                      {sectionRows.length} {sectionRows.length === 1 ? 'line' : 'lines'}
                    </p>
                  </div>
                  <span className="shrink-0 font-mono text-sm font-semibold tabular-nums text-ink">
                    {money(sectionTotal)}
                  </span>
                </div>

                {sectionRows.length === 0 ? (
                  <p className="px-3 py-4 text-[13px] leading-[18px] text-muted sm:px-4">
                    No lines in this package yet.
                  </p>
                ) : (
                  <div className="divide-y divide-line">
                    {sectionRows.map((row) => (
                      <div
                        key={row.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 sm:flex-nowrap sm:gap-3 sm:px-4"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-medium leading-[18px] text-ink">
                            {row.description}
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs tabular-nums text-muted">
                            <span>
                              {row.quantity} × {row.unit}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{money(row.totalNZD)}</span>
                            {row.autoFilled ? <span>· Auto-priced</span> : null}
                          </div>
                        </div>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => openEdit(row)}
                          aria-label={`Edit ${row.description}`}
                        >
                          Edit
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(draft)}
        onClose={closeSheet}
        title={editing ? 'Edit line' : 'Add line'}
        description={locked ? 'This line is read-only because the quote is locked.' : 'Saving updates this quote line and its totals.'}
        size="md"
      >
        {draft ? (
          <form onSubmit={saveDraft} className="space-y-3">
            {error ? (
              <p role="alert" className="rounded-md border border-danger/30 bg-danger-tint px-3 py-2 text-xs text-danger">
                {error}
              </p>
            ) : null}

            <Field label="Description" htmlFor="quote-line-description" required>
              <Input
                id="quote-line-description"
                value={draft.description}
                onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                readOnly={locked}
                placeholder="e.g. Ridge cap flashing, 34 lm"
              />
            </Field>

            <div className="grid grid-cols-2 gap-3">
              <Field label="Quantity" htmlFor="quote-line-quantity" required>
                <Input
                  id="quote-line-quantity"
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  value={draft.quantity}
                  onChange={(event) => setDraft({ ...draft, quantity: event.target.value })}
                  readOnly={locked}
                />
              </Field>
              <Field label="Unit" htmlFor="quote-line-unit">
                <Input
                  id="quote-line-unit"
                  value={draft.unit}
                  onChange={(event) => setDraft({ ...draft, unit: event.target.value })}
                  readOnly={locked}
                  placeholder="sum, m, lm"
                />
              </Field>
            </div>

            {canSeeCosts ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <Field label="Cost per unit (NZD)" htmlFor="quote-line-cost">
                  <Input
                    id="quote-line-cost"
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    value={draft.unitCostNZD}
                    onChange={(event) => updateCost(event.target.value)}
                    readOnly={locked}
                  />
                </Field>
                <Field label="Markup %" htmlFor="quote-line-markup">
                  <Input
                    id="quote-line-markup"
                    type="number"
                    step="any"
                    inputMode="decimal"
                    value={draft.markupPercent}
                    onChange={(event) => updateMarkup(event.target.value)}
                    readOnly={locked}
                  />
                </Field>
                <Field label="Sell rate (NZD)" htmlFor="quote-line-sell">
                  <Input
                    id="quote-line-sell"
                    type="number"
                    min="0"
                    step="any"
                    inputMode="decimal"
                    value={draft.unitSellNZD}
                    onChange={(event) => updateSell(event.target.value)}
                    readOnly={locked}
                  />
                </Field>
              </div>
            ) : (
              <Field label="Sell rate (NZD)" htmlFor="quote-line-sell" hint="Price per unit before GST.">
                <Input
                  id="quote-line-sell"
                  type="number"
                  min="0"
                  step="any"
                  inputMode="decimal"
                  value={draft.unitSellNZD}
                  onChange={(event) => updateSell(event.target.value)}
                  readOnly={locked}
                />
              </Field>
            )}

            <ModalFooter>
              {editing && !locked ? (
                <Button
                  variant="danger"
                  onClick={removeRow}
                  className="sm:mr-auto"
                  type="button"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  <span>Remove line</span>
                </Button>
              ) : null}
              <Button variant="secondary" onClick={closeSheet} type="button">
                {locked ? 'Close' : 'Cancel'}
              </Button>
              {!locked ? (
                <Button variant="primary" type="submit">
                  <Check className="h-4 w-4" aria-hidden="true" />
                  <span>Save line</span>
                </Button>
              ) : null}
            </ModalFooter>
          </form>
        ) : null}
      </Modal>
    </div>
  );
};

export default QuoteLinesEditor;
