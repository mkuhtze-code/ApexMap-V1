import React, { useMemo, useRef, useState } from 'react';
import { Check, Download, FileUp, Pencil, Plus, RotateCcw, Trash2, X } from 'lucide-react';
import type { MasterPricingCatalogue } from '../../types/crm';
import { useAuth } from '../../contexts/AuthContext';
import { canEditPricingCatalogue, ROLE_LABELS } from '../../lib/authority';
import {
  createDefaultWallProfiles,
  normaliseWallProfile,
  WALL_PROFILE_CATEGORY_LABELS,
  WALL_PROFILE_CATEGORY_OPTIONS,
  WALL_PROFILE_FINISH_LABELS,
  WALL_PROFILE_FINISH_OPTIONS,
  type WallProfile,
  type WallProfileCategory,
  type WallProfileFinish
} from '../../types/wallProfiles';
import {
  mergeWallProfilesIntoLibrary,
  readWallProfilesFromCatalogue,
  removeWallProfileFromList,
  setActiveWallProfiles,
  upsertWallProfileToList,
  writeCachedWallProfiles
} from '../../utils/wallProfileLibrary';
import {
  buildWallProfileCsvTemplate,
  parseWallProfileCsv,
  type WallProfileCsvPreview
} from '../../utils/wallProfileCsv';

interface Props {
  catalogue: MasterPricingCatalogue;
  onUpdateCatalogue: (updated: MasterPricingCatalogue) => void;
}

const CATEGORY_OPTIONS = WALL_PROFILE_CATEGORY_OPTIONS;
const FINISH_OPTIONS = WALL_PROFILE_FINISH_OPTIONS;

const inputClass =
  'w-full bg-white border border-slate-300 rounded-lg px-2 py-1 text-xs font-semibold text-slate-900 focus:outline-hidden focus:border-sky-500';

const Field: React.FC<{ label: string; children: React.ReactNode; hint?: string }> = ({
  label,
  children,
  hint
}) => (
  <label className="space-y-0.5 block">
    <span className="text-[11px] font-bold text-slate-500 block">{label}</span>
    {children}
    {hint ? <span className="text-[10px] text-slate-400 block">{hint}</span> : null}
  </label>
);

export const WallProfileLibraryManager: React.FC<Props> = ({ catalogue, onUpdateCatalogue }) => {
  const { activeRole } = useAuth();
  const canEdit = canEditPricingCatalogue(activeRole);
  const fileRef = useRef<HTMLInputElement>(null);

  const profiles = useMemo(
    () => readWallProfilesFromCatalogue(catalogue),
    [catalogue]
  );
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<WallProfile | null>(null);
  const [message, setMessage] = useState<string>('');
  const [preview, setPreview] = useState<WallProfileCsvPreview | null>(null);
  const [importText, setImportText] = useState<string>('');

  const persist = (next: WallProfile[]) => {
    const clean = next.map((p) => normaliseWallProfile(p));
    writeCachedWallProfiles(clean);
    setActiveWallProfiles(clean);
    onUpdateCatalogue({ ...catalogue, wallProfiles: clean });
  };

  const startNew = () => {
    if (!canEdit) return;
    const base = createDefaultWallProfiles()[0];
    const next: WallProfile = {
      ...base,
      id: `wp-${Date.now().toString(36)}`,
      name: 'New Wall Profile',
      isSample: false,
      note: ''
    };
    setEditingId(next.id);
    setDraft(next);
    setMessage('');
  };

  const startEdit = (profile: WallProfile) => {
    if (!canEdit) return;
    setEditingId(profile.id);
    setDraft({ ...profile });
    setMessage('');
  };

  const saveDraft = () => {
    if (!draft) return;
    const next = upsertWallProfileToList(profiles, draft);
    persist(next);
    setEditingId(null);
    setDraft(null);
    setMessage(`Saved ${draft.name}.`);
  };

  const removeProfile = (profile: WallProfile) => {
    if (!canEdit) return;
    const next = removeWallProfileFromList(profiles, profile.id);
    persist(next);
    if (editingId === profile.id) {
      setEditingId(null);
      setDraft(null);
    }
    setMessage(`Removed ${profile.name}.`);
  };

  const restoreDefaults = () => {
    if (!canEdit) return;
    const defaults = createDefaultWallProfiles();
    persist(defaults);
    setMessage('Restored the New Zealand starter profiles. Edited copies of those names are replaced.');
  };

  const downloadTemplate = () => {
    const text = buildWallProfileCsvTemplate();
    if (typeof document === 'undefined') return;
    const blob = new Blob([text], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'wall-profile-template.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  };

  const handleCsvText = (text: string) => {
    setImportText(text);
    setPreview(text.trim().length > 0 ? parseWallProfileCsv(text) : null);
  };

  const handleFile = async (file: File | null) => {
    if (!file) return;
    const text = await file.text();
    handleCsvText(text);
  };

  const confirmImport = () => {
    if (!preview || !canEdit) return;
    const incoming = preview.rows
      .filter((r) => r.profile && r.status !== 'error')
      .map((r) => r.profile!)
      .filter((p): p is WallProfile => Boolean(p));
    if (incoming.length === 0) {
      setMessage('Nothing to import. Fix the rows marked as errors.');
      return;
    }
    const merged = mergeWallProfilesIntoLibrary(profiles, incoming);
    persist(merged.profiles);
    setMessage(
      `Imported ${incoming.length} profile rows: ${merged.added} new, ${merged.updated} updated.`
    );
    setPreview(null);
    setImportText('');
    if (fileRef.current) fileRef.current.value = '';
  };

  const updateDraft = (patch: Partial<WallProfile>) => {
    setDraft((curr) => (curr ? { ...curr, ...patch } : curr));
  };

  return (
    <div className="space-y-4">
      <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900">Wall Cladding Profiles</h2>
            <p className="text-[11px] text-slate-500">
              Every wall take-off, sheet layout and 3D wall uses these values. They save with the
              company price book, so no database change is needed.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={downloadTemplate}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer hover:bg-slate-50"
            >
              <Download className="w-3.5 h-3.5" />
              CSV template
            </button>
            {canEdit && (
              <>
                <button
                  type="button"
                  onClick={startNew}
                  className="px-2.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add profile
                </button>
                <button
                  type="button"
                  onClick={restoreDefaults}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer hover:bg-slate-50"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  NZ starters
                </button>
              </>
            )}
          </div>
        </div>

        {!canEdit && (
          <p className="text-[11px] font-semibold text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1.5">
            Your role ({ROLE_LABELS[activeRole]}) can pick profiles but not change the library.
            Ask an Admin to edit.
          </p>
        )}
        {message && (
          <p className="text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-2 py-1.5">
            {message}
          </p>
        )}
      </div>

      {draft && (
        <div className="bg-white p-4 rounded-xl border border-sky-300 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900">
              {profiles.some((p) => p.id === draft.id) ? 'Edit profile' : 'New profile'}
            </h3>
            <button
              type="button"
              onClick={() => {
                setDraft(null);
                setEditingId(null);
              }}
              className="text-slate-400 hover:text-slate-700 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <Field label="Name">
              <input
                className={inputClass}
                value={draft.name}
                onChange={(e) => updateDraft({ name: e.target.value })}
              />
            </Field>
            <Field label="Supplier">
              <input
                className={inputClass}
                value={draft.supplier}
                onChange={(e) => updateDraft({ supplier: e.target.value })}
              />
            </Field>
            <Field label="Category">
              <select
                className={inputClass}
                value={draft.category}
                onChange={(e) => updateDraft({ category: e.target.value as WallProfileCategory })}
              >
                {CATEGORY_OPTIONS.map((c) => (
                  <option key={c} value={c}>
                    {WALL_PROFILE_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Direction">
              <select
                className={inputClass}
                value={draft.direction}
                onChange={(e) =>
                  updateDraft({ direction: e.target.value === 'vertical' ? 'vertical' : 'horizontal' })
                }
              >
                <option value="horizontal">Horizontal</option>
                <option value="vertical">Vertical</option>
              </select>
            </Field>

            <Field label="Cover width (mm)">
              <input
                type="number"
                className={inputClass}
                value={draft.coverWidthMm}
                onChange={(e) => updateDraft({ coverWidthMm: Number(e.target.value) })}
              />
            </Field>
            <Field label="Thickness (mm)">
              <input
                type="number"
                step="0.1"
                className={inputClass}
                value={draft.sheetThicknessMm}
                onChange={(e) => updateDraft({ sheetThicknessMm: Number(e.target.value) })}
              />
            </Field>
            <Field label="Course height (mm)">
              <input
                type="number"
                className={inputClass}
                value={draft.courseHeightMm}
                onChange={(e) => updateDraft({ courseHeightMm: Number(e.target.value) })}
              />
            </Field>
            <Field label="Stock lengths (mm)" hint="Comma list, e.g. 4800, 6000">
              <input
                className={inputClass}
                value={draft.stockLengthsMm.join(', ')}
                onChange={(e) =>
                  updateDraft({
                    stockLengthsMm: e.target.value
                      .split(/[,; ]+/)
                      .map((v) => Number(v))
                      .filter((v) => Number.isFinite(v) && v >= 300)
                  })
                }
              />
            </Field>

            <Field label="Rib height (mm)">
              <input
                type="number"
                className={inputClass}
                value={draft.ribHeightMm}
                onChange={(e) => updateDraft({ ribHeightMm: Number(e.target.value) })}
              />
            </Field>
            <Field label="Rib centres (mm)">
              <input
                type="number"
                className={inputClass}
                value={draft.ribCentresMm}
                onChange={(e) => updateDraft({ ribCentresMm: Number(e.target.value) })}
              />
            </Field>
            <Field label="End lap (mm)">
              <input
                type="number"
                className={inputClass}
                value={draft.endLapMm}
                onChange={(e) => updateDraft({ endLapMm: Number(e.target.value) })}
              />
            </Field>
            <Field label="Finish">
              <select
                className={inputClass}
                value={draft.finish}
                onChange={(e) => updateDraft({ finish: e.target.value as WallProfileFinish })}
              >
                {FINISH_OPTIONS.map((f) => (
                  <option key={f} value={f}>
                    {WALL_PROFILE_FINISH_LABELS[f]}
                  </option>
                ))}
              </select>
            </Field>

            <Field label="Colour name">
              <input
                className={inputClass}
                value={draft.colourName}
                onChange={(e) => updateDraft({ colourName: e.target.value })}
              />
            </Field>
            <Field label="Colour (hex)">
              <input
                className={inputClass}
                value={draft.colourHex}
                onChange={(e) => updateDraft({ colourHex: e.target.value })}
              />
            </Field>
            <Field label="Price per lm (NZD)">
              <input
                type="number"
                step="0.01"
                className={inputClass}
                value={draft.pricePerLm}
                onChange={(e) => updateDraft({ pricePerLm: Number(e.target.value) })}
              />
            </Field>
            <Field label="Flashing per lm (NZD)">
              <input
                type="number"
                step="0.01"
                className={inputClass}
                value={draft.flashingRatePerLm}
                onChange={(e) => updateDraft({ flashingRatePerLm: Number(e.target.value) })}
              />
            </Field>

            <Field label="Cavity depth (mm)">
              <input
                type="number"
                className={inputClass}
                value={draft.cavityDepthMm}
                onChange={(e) => updateDraft({ cavityDepthMm: Number(e.target.value) })}
              />
            </Field>
            <Field label="Batten width (mm)">
              <input
                type="number"
                className={inputClass}
                value={draft.battenWidthMm}
                onChange={(e) => updateDraft({ battenWidthMm: Number(e.target.value) })}
              />
            </Field>
            <Field label="Batten depth (mm)">
              <input
                type="number"
                className={inputClass}
                value={draft.battenDepthMm}
                onChange={(e) => updateDraft({ battenDepthMm: Number(e.target.value) })}
              />
            </Field>
            <Field label="Batten centres (mm)">
              <input
                type="number"
                className={inputClass}
                value={draft.battenCentresMm}
                onChange={(e) => updateDraft({ battenCentresMm: Number(e.target.value) })}
              />
            </Field>

            <Field label="Fixings per m²">
              <input
                type="number"
                step="0.1"
                className={inputClass}
                value={draft.fixingsPerM2}
                onChange={(e) => updateDraft({ fixingsPerM2: Number(e.target.value) })}
              />
            </Field>
            <Field label="Batten rate per lm (NZD)">
              <input
                type="number"
                step="0.01"
                className={inputClass}
                value={draft.battenRatePerLm}
                onChange={(e) => updateDraft({ battenRatePerLm: Number(e.target.value) })}
              />
            </Field>
            <Field label="Cavity rate per m² (NZD)">
              <input
                type="number"
                step="0.01"
                className={inputClass}
                value={draft.cavityRatePerM2}
                onChange={(e) => updateDraft({ cavityRatePerM2: Number(e.target.value) })}
              />
            </Field>
            <Field label="Waste allowance (%)">
              <input
                type="number"
                step="0.5"
                className={inputClass}
                value={draft.wasteAllowancePercent}
                onChange={(e) => updateDraft({ wasteAllowancePercent: Number(e.target.value) })}
              />
            </Field>
          </div>

          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-[11px] font-bold text-slate-600">
              <input
                type="checkbox"
                checked={draft.underlay !== false}
                onChange={(e) => updateDraft({ underlay: e.target.checked })}
                className="accent-sky-600"
              />
              Underlay behind this cladding
            </label>
            <button
              type="button"
              onClick={saveDraft}
              className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              Save profile
            </button>
          </div>
        </div>
      )}

      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-[11px] uppercase tracking-wider text-slate-500">
            <tr>
              <th className="text-left px-3 py-2">Profile</th>
              <th className="text-left px-3 py-2">Category</th>
              <th className="text-right px-3 py-2">Cover</th>
              <th className="text-right px-3 py-2">Thickness</th>
              <th className="text-left px-3 py-2">Finish / colour</th>
              <th className="text-right px-3 py-2">Stock</th>
              <th className="text-right px-3 py-2">$/lm</th>
              <th className="px-3 py-2"></th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {profiles.map((p) => (
              <tr key={p.id} className={editingId === p.id ? 'bg-sky-50' : ''}>
                <td className="px-3 py-2">
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    <span
                      className="inline-block w-3 h-3 rounded-sm border border-slate-300"
                      style={{ backgroundColor: p.colourHex }}
                    />
                    {p.name}
                    {p.isSample && (
                      <span className="text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 rounded px-1">
                        sample
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500">{p.supplier || 'No supplier'}</div>
                </td>
                <td className="px-3 py-2 text-slate-700">
                  {WALL_PROFILE_CATEGORY_LABELS[p.category]}
                  <div className="text-[11px] text-slate-400">{p.direction}</div>
                </td>
                <td className="px-3 py-2 text-right font-mono">{p.coverWidthMm}</td>
                <td className="px-3 py-2 text-right font-mono">{p.sheetThicknessMm}</td>
                <td className="px-3 py-2 text-slate-700">
                  {WALL_PROFILE_FINISH_LABELS[p.finish]} · {p.colourName}
                </td>
                <td className="px-3 py-2 text-right font-mono">
                  {p.stockLengthsMm.join(' / ')}
                </td>
                <td className="px-3 py-2 text-right font-mono">{p.pricePerLm.toFixed(2)}</td>
                <td className="px-3 py-2">
                  <div className="flex items-center justify-end gap-1">
                    {canEdit && (
                      <>
                        <button
                          type="button"
                          onClick={() => startEdit(p)}
                          title="Edit profile"
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-600 cursor-pointer"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeProfile(p)}
                          title="Remove profile"
                          className="p-1.5 rounded-lg border border-slate-200 hover:bg-rose-50 text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="bg-white p-4 rounded-xl border border-slate-200 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900">Import supplier price file (CSV)</h3>
            <p className="text-[11px] text-slate-500">
              Nothing saves until you check the preview and press Import. Unknown column names are
              matched where possible, and bad rows are listed with a reason.
            </p>
          </div>
          {canEdit && (
            <label className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-700 flex items-center gap-1.5 cursor-pointer hover:bg-slate-50">
              <FileUp className="w-3.5 h-3.5" />
              Choose CSV
              <input
                ref={fileRef}
                type="file"
                accept=".csv,text/csv,text/plain"
                className="hidden"
                onChange={(e) => void handleFile(e.target.files?.[0] || null)}
              />
            </label>
          )}
        </div>

        {canEdit && (
          <textarea
            value={importText}
            onChange={(e) => handleCsvText(e.target.value)}
            placeholder="Or paste CSV rows here to preview them."
            className="w-full h-24 bg-slate-50 border border-slate-300 rounded-lg p-2 text-[11px] font-mono text-slate-800"
          />
        )}

        {preview && (
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
              <span className="text-emerald-700">{preview.okCount} ready</span>
              <span className="text-amber-700">{preview.warningCount} with warnings</span>
              <span className="text-rose-700">{preview.errorCount} cannot import</span>
              <span className="text-slate-500">
                Columns found: {preview.headersFound.join(', ') || 'none'}
              </span>
            </div>
            {preview.missingColumns.length > 0 && (
              <p className="text-[11px] font-bold text-rose-700">
                Missing required columns: {preview.missingColumns.join(', ')}
              </p>
            )}
            <div className="max-h-64 overflow-auto border border-slate-200 rounded-lg">
              <table className="w-full text-[11px]">
                <thead className="bg-slate-50 text-slate-500 uppercase">
                  <tr>
                    <th className="text-left px-2 py-1">Line</th>
                    <th className="text-left px-2 py-1">Profile</th>
                    <th className="text-left px-2 py-1">Cover</th>
                    <th className="text-left px-2 py-1">Finish</th>
                    <th className="text-left px-2 py-1">$/lm</th>
                    <th className="text-left px-2 py-1">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {preview.rows.map((row) => (
                    <tr key={`pv-${row.line}`}>
                      <td className="px-2 py-1 font-mono">{row.line}</td>
                      <td className="px-2 py-1 font-semibold text-slate-800">{row.name}</td>
                      <td className="px-2 py-1 font-mono">
                        {row.profile?.coverWidthMm ?? '—'}
                      </td>
                      <td className="px-2 py-1">
                        {row.profile ? WALL_PROFILE_FINISH_LABELS[row.profile.finish] : '—'}
                      </td>
                      <td className="px-2 py-1 font-mono">
                        {row.profile ? row.profile.pricePerLm.toFixed(2) : '—'}
                      </td>
                      <td className="px-2 py-1">
                        <span
                          className={
                            row.status === 'ok'
                              ? 'text-emerald-700 font-bold'
                              : row.status === 'warning'
                              ? 'text-amber-700 font-bold'
                              : 'text-rose-700 font-bold'
                          }
                        >
                          {row.status}
                        </span>
                        {row.messages.length > 0 && (
                          <span className="text-slate-500"> · {row.messages.join(' ')}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {canEdit && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={confirmImport}
                  disabled={preview.rows.every((r) => r.status === 'error')}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Import {preview.okCount + preview.warningCount} rows
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreview(null);
                    setImportText('');
                  }}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-bold text-slate-700 cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
