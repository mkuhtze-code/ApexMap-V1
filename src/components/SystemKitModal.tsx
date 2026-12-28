import React, { useEffect, useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Layers, X } from 'lucide-react';
import type { MasterPricingCatalogue, Project, Quote } from '../types/crm';
import type { RoofFacts } from '../types/systemKit';
import { SUPER_SEAM_38_KIT } from '../data/systemKits';
import { resolveSystemKit } from '../utils/systemKitResolver';
import { applySystemKitToQuote } from '../utils/systemKitQuote';
import { formatNZD } from '../utils/formatters';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  quote: Quote;
  project?: Project;
  catalogue: MasterPricingCatalogue;
  onApply: (quote: Quote) => void;
}

function initialFacts(quote: Quote, project?: Project): RoofFacts {
  return {
    roofAreaM2: quote.roofAreaM2 || project?.roofAreaM2 || 0,
    pitchDeg: project?.roofPitchDegrees ?? 22.5,
    storeys: 1,
    panWidthMm: 450,
    material: quote.material
  };
}

const NumberField: React.FC<{
  label: string;
  value: number | undefined;
  onChange: (value: number | undefined) => void;
  suffix?: string;
  step?: number;
  min?: number;
}> = ({ label, value, onChange, suffix, step = 1, min = 0 }) => (
  <label className="block">
    <span className="text-xs font-semibold text-ink-2">{label}</span>
    <div className="mt-1 flex items-center rounded-md border border-line bg-paper focus-within:border-cobalt">
      <input
        type="number"
        inputMode="decimal"
        min={min}
        step={step}
        value={value ?? ''}
        onChange={(event) => {
          const raw = event.target.value;
          onChange(raw === '' ? undefined : Number(raw));
        }}
        className="h-9 w-full bg-transparent px-2 text-[13px] text-ink outline-none"
      />
      {suffix && <span className="pr-2 text-xs text-muted">{suffix}</span>}
    </div>
  </label>
);

export const SystemKitModal: React.FC<Props> = ({
  isOpen,
  onClose,
  quote,
  project,
  catalogue,
  onApply
}) => {
  const [facts, setFacts] = useState<RoofFacts>(() => initialFacts(quote, project));

  useEffect(() => {
    if (isOpen) setFacts(initialFacts(quote, project));
  }, [isOpen, quote.id, project?.id]);

  const resolution = useMemo(() => {
    if (!isOpen) return null;
    if (!Number.isFinite(facts.roofAreaM2) || facts.roofAreaM2 <= 0) return null;
    if (!Number.isFinite(facts.pitchDeg)) return null;
    if (!Number.isInteger(facts.storeys) || facts.storeys < 1) return null;
    try {
      return resolveSystemKit(SUPER_SEAM_38_KIT, facts, catalogue);
    } catch {
      return null;
    }
  }, [isOpen, facts, catalogue]);

  if (!isOpen) return null;

  const stopExceptions = resolution?.exceptions.filter((item) => item.severity === 'stop') || [];
  const checkExceptions = resolution?.exceptions.filter((item) => item.severity === 'check') || [];
  const locked = quote.status === 'accepted' || Boolean(quote.isLocked);
  const canApply = Boolean(
    resolution && resolution.lines.length > 0 && stopExceptions.length === 0 && !locked
  );

  const setFact = (key: keyof RoofFacts, value: number | undefined) => {
    setFacts((current) => ({ ...current, [key]: value }));
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-end justify-center bg-ink/40 p-0 sm:items-center sm:p-6 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="System kit"
        className="flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-t-lg border border-line bg-surface  sm:rounded-lg"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-cobalt" />
              <h2 className="text-[15px] font-semibold text-ink">System kit</h2>
              <span className="rounded border border-line bg-raised px-1.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-ink-2">
                v{SUPER_SEAM_38_KIT.version}
              </span>
            </div>
            <p className="mt-0.5 truncate text-[12px] text-muted">
              {SUPER_SEAM_38_KIT.name} · rules {SUPER_SEAM_38_KIT.rulesVersion}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-line text-muted hover:bg-raised hover:text-ink"
            aria-label="Close system kit"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
          <div className="rounded-md border border-line bg-paper p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <div>
                <div className="text-[12px] font-semibold text-ink">Roof facts</div>
                <p className="text-xs text-muted">
                  Quantities come from these facts. Rates come from the price book.
                </p>
              </div>
              <span className="text-xs font-mono tabular-nums text-muted">
                {SUPER_SEAM_38_KIT.panWidthMm} mm pan · min {SUPER_SEAM_38_KIT.minPitchDeg} °
              </span>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <NumberField
                label="Roof area"
                value={facts.roofAreaM2}
                onChange={(value) => setFact('roofAreaM2', value ?? 0)}
                suffix="m²"
                step={0.1}
              />
              <NumberField
                label="Pitch"
                value={facts.pitchDeg}
                onChange={(value) => setFact('pitchDeg', value ?? 0)}
                suffix="°"
                step={0.5}
              />
              <NumberField
                label="Storeys"
                value={facts.storeys}
                onChange={(value) => setFact('storeys', Math.max(1, Math.round(value ?? 1)))}
                min={1}
              />
              <NumberField
                label="Ridge"
                value={facts.ridgeLm}
                onChange={(value) => setFact('ridgeLm', value)}
                suffix="lm"
                step={0.1}
              />
              <NumberField
                label="Hip"
                value={facts.hipLm}
                onChange={(value) => setFact('hipLm', value)}
                suffix="lm"
                step={0.1}
              />
              <NumberField
                label="Valley"
                value={facts.valleyLm}
                onChange={(value) => setFact('valleyLm', value)}
                suffix="lm"
                step={0.1}
              />
              <NumberField
                label="Barge"
                value={facts.bargeLm}
                onChange={(value) => setFact('bargeLm', value)}
                suffix="lm"
                step={0.1}
              />
              <NumberField
                label="Eaves"
                value={facts.eaveLm}
                onChange={(value) => setFact('eaveLm', value)}
                suffix="lm"
                step={0.1}
              />
              <NumberField
                label="Wall abutment"
                value={facts.abutmentLm}
                onChange={(value) => setFact('abutmentLm', value)}
                suffix="lm"
                step={0.1}
              />
              <NumberField
                label="Penetrations"
                value={facts.penetrationCount}
                onChange={(value) => setFact('penetrationCount', value)}
                suffix="ea"
              />
              <NumberField
                label="Outlets"
                value={facts.outletCount}
                onChange={(value) => setFact('outletCount', value)}
                suffix="ea"
              />
            </div>
          </div>

          {locked && (
            <div className="mt-3 rounded-md border border-danger/30 bg-danger-tint p-3 text-[12px] text-danger">
              This quote is locked. Create a new version before you apply a system kit.
            </div>
          )}

          {!resolution && (
            <div className="mt-3 rounded-md border border-warning/30 bg-warning-tint p-3 text-[12px] text-warning">
              Add a roof area and pitch to build the bill.
            </div>
          )}

          {stopExceptions.length > 0 && (
            <div className="mt-3 space-y-1.5 rounded-md border border-danger/30 bg-danger-tint p-3">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-danger">
                <AlertCircle className="h-4 w-4" />
                Stop before this quote goes out
              </div>
              {stopExceptions.map((item) => (
                <p key={`${item.ruleId}-${item.message}`} className="text-[12px] text-danger">
                  {item.message}
                </p>
              ))}
            </div>
          )}

          {checkExceptions.length > 0 && (
            <div className="mt-3 space-y-1.5 rounded-md border border-warning/30 bg-warning-tint p-3">
              <div className="flex items-center gap-1.5 text-[12px] font-semibold text-warning">
                <AlertCircle className="h-4 w-4" />
                Check these
              </div>
              {checkExceptions.map((item) => (
                <p key={`${item.ruleId}-${item.message}`} className="text-[12px] text-warning">
                  {item.message}
                </p>
              ))}
            </div>
          )}

          {resolution && resolution.questions.length > 0 && (
            <div className="mt-3 rounded-md border border-warning/30 bg-warning-tint p-3">
              <div className="text-[12px] font-semibold text-warning">Facts still needed</div>
              <ul className="mt-1 space-y-1">
                {resolution.questions.map((question) => (
                  <li key={question.fact} className="text-[12px] text-warning">
                    {question.message}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {resolution && resolution.lines.length > 0 && (
            <div className="mt-3 overflow-hidden rounded-md border border-line">
              <div className="flex items-center justify-between gap-2 border-b border-line bg-paper px-3 py-2">
                <div className="text-[12px] font-semibold text-ink">
                  Bill · {resolution.lines.length} lines
                </div>
                <div className="text-[12px] font-mono tabular-nums text-ink-2">
                  {formatNZD(resolution.subtotalNZD)} excl. GST
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[640px] text-left text-[12px]">
                  <thead className="bg-raised text-xs uppercase tracking-wide text-muted">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Section</th>
                      <th className="px-3 py-2 font-semibold">Line</th>
                      <th className="px-3 py-2 text-right font-semibold">Qty</th>
                      <th className="px-3 py-2 text-right font-semibold">Rate</th>
                      <th className="px-3 py-2 text-right font-semibold">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {resolution.lines.map((line) => (
                      <tr key={line.ruleId} className="align-top">
                        <td className="px-3 py-2 text-xs text-muted">{line.section}</td>
                        <td className="px-3 py-2">
                          <div className="font-medium text-ink">{line.description}</div>
                          <div className="mt-0.5 font-mono text-xs text-muted" title={line.formula}>
                            {line.ruleId} · {line.formula}
                          </div>
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-ink-2">
                          {line.quantity} {line.unit}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-ink-2">
                          {formatNZD(line.rateNZD)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums text-ink">
                          {formatNZD(line.totalNZD)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {resolution && resolution.assumptions.length > 0 && (
            <div className="mt-3 rounded-md border border-line bg-paper p-3">
              <div className="text-[12px] font-semibold text-ink">Assumptions</div>
              <ul className="mt-1 space-y-1">
                {resolution.assumptions.map((item) => (
                  <li key={item.ruleId} className="text-xs text-muted">
                    <span className="font-mono text-ink-2">{item.ruleId}</span> {item.note}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {resolution && resolution.skippedLines.length > 0 && (
            <details className="mt-3 rounded-md border border-line bg-paper p-3">
              <summary className="cursor-pointer text-[12px] font-semibold text-ink-2">
                {resolution.skippedLines.length} lines skipped
              </summary>
              <ul className="mt-1 space-y-1">
                {resolution.skippedLines.map((item) => (
                  <li key={item.ruleId} className="text-xs text-muted">
                    <span className="font-mono text-ink-2">{item.ruleId}</span> {item.reason}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface px-4 py-3">
          <div className="text-[12px] text-muted">
            {resolution ? (
              <>
                Kit subtotal{' '}
                <span className="font-mono font-semibold tabular-nums text-ink">
                  {formatNZD(resolution.subtotalNZD)}
                </span>{' '}
                excl. GST
              </>
            ) : (
              'No bill yet'
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="h-9 rounded-md border border-line bg-surface px-3 text-[12px] font-semibold text-ink-2 hover:bg-raised"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!canApply}
              onClick={() => {
                if (!resolution || locked) return;
                try {
                  onApply(applySystemKitToQuote({ quote, resolution, facts }));
                  onClose();
                } catch {
                  // The quote lock is shown above. Keep the modal open.
                }
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-cobalt px-3 text-[12px] font-semibold text-white hover:bg-cobalt-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              <CheckCircle2 className="h-4 w-4" />
              Apply to quote
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
