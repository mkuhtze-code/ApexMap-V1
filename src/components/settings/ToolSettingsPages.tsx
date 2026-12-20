import React, { useEffect, useState } from 'react';
import type { CoilMaterial, RoofingProfile } from '../../types/crm';
import { STAGE_META, STAGE_ORDER } from '../../lib/authority';
import { ROUNDING_MODE_LABELS, type RoundingMode } from '../../lib/commercial';
import {
  getSupplierBranchNames,
  type CompanySettings,
  type DefaultProfileFamily
} from '../../lib/companySettings';
import { buildNumberingPreview, getToolSettings } from '../../lib/toolSettings';
import { previewServerNumbers, type NumberPreview } from '../../lib/numberingApi';

export type ToolSettingsSectionId =
  | 'quoting'
  | 'takeoff'
  | 'ordering'
  | 'crm'
  | 'numbering';

interface Props {
  section: ToolSettingsSectionId;
  draft: CompanySettings;
  onChange: React.Dispatch<React.SetStateAction<CompanySettings>>;
}

const PROFILE_OPTIONS: RoofingProfile[] = [
  'Archtech Super Seam 38mm',
  'Archtech Super Seam 45mm',
  'Archtech Snaplock 25mm',
  'Archtech Snaplock 38mm',
  'Archtech Angle Seam',
  'Archtech Double Angle Seam',
  'Archtech Roll Seam / Roll Cap',
  'Archtech Interlocking Panels',
  'Archtech Weatherboard Step Panels',
  'Archtech Flat Lock Panels',
  'TRS Corrugate 0.40mm',
  'TRS Corrugate 0.55mm',
  'TRS Plumbdeck Trapezoidal 0.40mm',
  'TRS Plumbdeck Trapezoidal 0.55mm',
  'TRS Trimform / Commercial Rib'
];

const MATERIAL_OPTIONS: CoilMaterial[] = [
  'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
  'Kiwicolour® Vitor+ 0.40mm (Residential Long-Run)',
  'Kiwicolour® Zenex+ Extreme Coastal',
  'The Roofing Store MagnaFlow®',
  'Duralume® Architectural Alloy',
  'UniCote® Lux Architectural Pattern',
  'Euramax® Premium Architectural Metal',
  'Architectural Copper (0.6mm)',
  'Terne-Coated Stainless Steel',
  'VMZinc® Anthra-Zinc',
  'Weathering Steel (CORTEN)'
];

const PROFILE_FAMILIES: DefaultProfileFamily[] = [
  'Standing Seam',
  'Corrugate',
  'Trapezoidal'
];

const inputClass =
  'w-full min-h-[44px] px-3 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:border-slate-800';
const monoClass = `${inputClass} font-mono tabular-nums`;

function WhoCanEdit() {
  return (
    <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400 shrink-0">
      Who can edit: Owner / Admin
    </span>
  );
}

function FieldRow({
  label,
  help,
  children
}: {
  label: string;
  help: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5 py-2.5 border-b border-slate-100 last:border-b-0">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <label className="text-xs font-semibold text-slate-800">{label}</label>
        <WhoCanEdit />
      </div>
      {children}
      <p className="text-[11px] leading-snug text-slate-500">{help}</p>
    </div>
  );
}

function ToggleRow({
  label,
  help,
  checked,
  onChange
}: {
  label: string;
  help: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="space-y-1.5 py-2.5 border-b border-slate-100 last:border-b-0">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <label className="text-xs font-semibold text-slate-800">{label}</label>
        <WhoCanEdit />
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`min-h-[44px] w-full rounded-lg border px-3 flex items-center justify-between gap-3 cursor-pointer ${
          checked
            ? 'border-emerald-200 bg-emerald-50 text-emerald-900'
            : 'border-slate-200 bg-slate-50 text-slate-700'
        }`}
      >
        <span className="text-sm font-semibold">{checked ? 'On' : 'Off'}</span>
        <span
          className={`h-6 w-11 rounded-full p-0.5 transition-colors ${
            checked ? 'bg-emerald-600' : 'bg-slate-300'
          }`}
        >
          <span
            className={`block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
              checked ? 'translate-x-5' : 'translate-x-0'
            }`}
          />
        </span>
      </button>
      <p className="text-[11px] leading-snug text-slate-500">{help}</p>
    </div>
  );
}

function SectionIntro({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-[11px] leading-snug text-slate-600">
      {children}
    </p>
  );
}

export const ToolSettingsPages: React.FC<Props> = ({ section, draft, onChange }) => {
  const tools = getToolSettings(draft);
  const supplierBranches = getSupplierBranchNames(draft);
  const [sourcesText, setSourcesText] = useState(() => tools.crm.sources.join('\n'));
  const [serverPreview, setServerPreview] = useState<NumberPreview[]>([]);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);

  useEffect(() => {
    setSourcesText(getToolSettings(draft).crm.sources.join('\n'));
    // Refresh the free-text box only when the tool page opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section]);

  const updateQuoting = (patch: Partial<CompanySettings['commercial']>) => {
    onChange((current) => ({
      ...current,
      commercial: { ...current.commercial, ...patch }
    }));
  };

  const updateToolQuoting = (patch: Partial<CompanySettings['toolSettings']['quoting']>) => {
    onChange((current) => ({
      ...current,
      toolSettings: {
        ...current.toolSettings,
        quoting: { ...current.toolSettings.quoting, ...patch }
      }
    }));
  };

  const updateToolTakeoff = (patch: Partial<CompanySettings['toolSettings']['takeoff']>) => {
    onChange((current) => ({
      ...current,
      toolSettings: {
        ...current.toolSettings,
        takeoff: { ...current.toolSettings.takeoff, ...patch }
      }
    }));
  };

  const updateToolOffcut = (
    patch: Partial<CompanySettings['toolSettings']['offcut']>
  ) => {
    onChange((current) => ({
      ...current,
      toolSettings: {
        ...current.toolSettings,
        offcut: { ...current.toolSettings.offcut, ...patch }
      }
    }));
  };

  const updateOffcutProfile = (
    key: string,
    patch: Partial<CompanySettings['toolSettings']['offcut']['profiles'][string]>
  ) => {
    onChange((current) => {
      const base = current.toolSettings.offcut.profiles[key] || {};
      return {
        ...current,
        toolSettings: {
          ...current.toolSettings,
          offcut: {
            ...current.toolSettings.offcut,
            profiles: {
              ...current.toolSettings.offcut.profiles,
              [key]: { ...base, ...patch }
            }
          }
        }
      };
    });
  };

  const updateToolOrdering = (patch: Partial<CompanySettings['toolSettings']['ordering']>) => {
    onChange((current) => ({
      ...current,
      toolSettings: {
        ...current.toolSettings,
        ordering: { ...current.toolSettings.ordering, ...patch }
      }
    }));
  };

  const updateToolCrm = (patch: Partial<CompanySettings['toolSettings']['crm']>) => {
    onChange((current) => ({
      ...current,
      toolSettings: {
        ...current.toolSettings,
        crm: { ...current.toolSettings.crm, ...patch }
      }
    }));
  };

  const updateToolNumbering = (
    patch: Partial<CompanySettings['toolSettings']['numbering']>
  ) => {
    onChange((current) => ({
      ...current,
      toolSettings: {
        ...current.toolSettings,
        numbering: { ...current.toolSettings.numbering, ...patch }
      }
    }));
  };

  const togglePipelineStage = (stage: (typeof STAGE_ORDER)[number]) => {
    onChange((current) => {
      const active = current.jobsPipeline.visibleBoardColumns.includes(stage);
      const next = active
        ? current.jobsPipeline.visibleBoardColumns.filter((item) => item !== stage)
        : [...current.jobsPipeline.visibleBoardColumns, stage];
      return {
        ...current,
        jobsPipeline: {
          ...current.jobsPipeline,
          visibleBoardColumns: STAGE_ORDER.filter((item) => next.includes(item))
        }
      };
    });
  };

  const fallbackPreview = buildNumberingPreview(draft.commercial, tools);
  const previewLabel: Record<string, string> = {
    quote: 'Next quote',
    job: 'Next job',
    po: 'Next purchase order',
    so: 'Next sales order',
    invoice: 'Next invoice',
    variation: 'Next variation'
  };
  const preview =
    serverPreview.length > 0
      ? serverPreview.map((row) => ({
          key: row.type,
          label: previewLabel[row.type] || row.type,
          value: row.number
        }))
      : fallbackPreview;

  const previewKey = JSON.stringify({
    quotePrefix: draft.commercial.quoteNumberPrefix,
    quoteNext: draft.commercial.quoteNumberNext,
    numbering: tools.numbering
  });

  useEffect(() => {
    if (section !== 'numbering') return;
    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(null);
    const timer = window.setTimeout(() => {
      previewServerNumbers(draft)
        .then((rows) => {
          if (cancelled) return;
          setServerPreview(rows);
          setPreviewError(null);
        })
        .catch((error) => {
          if (cancelled) return;
          setServerPreview([]);
          setPreviewError(
            error instanceof Error
              ? error.message
              : 'The number service could not be reached. The next number is issued when you save.'
          );
        })
        .finally(() => {
          if (!cancelled) setPreviewLoading(false);
        });
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // Refresh when the numbering page opens or a prefix/next value changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, previewKey]);

  if (section === 'quoting') {
    return (
      <div className="space-y-1">
        <SectionIntro>
          These values feed the existing quote builder. They change defaults only; the pricing
          formulas stay the same.
        </SectionIntro>
        <FieldRow
          label="Default margin (%)"
          help="Sets the starting margin for a new quote."
        >
          <input
            type="number"
            min={0}
            max={99}
            step={0.5}
            value={draft.commercial.defaultMarginPercent}
            onChange={(event) => updateQuoting({ defaultMarginPercent: Number(event.target.value) })}
            className={monoClass}
          />
        </FieldRow>
        <FieldRow
          label="Minimum GP (%)"
          help="Warns when a quote falls below this gross profit level. It does not block the quote."
        >
          <input
            type="number"
            min={0}
            max={99}
            step={0.5}
            value={tools.quoting.minimumGpPercent}
            onChange={(event) =>
              updateToolQuoting({ minimumGpPercent: Number(event.target.value) })
            }
            className={monoClass}
          />
        </FieldRow>
        <FieldRow
          label="Rounding"
          help="Rounds quote totals and line prices in the quote builder."
        >
          <select
            value={draft.commercial.roundingMode}
            onChange={(event) =>
              updateQuoting({ roundingMode: event.target.value as RoundingMode })
            }
            className={inputClass}
          >
            {(Object.keys(ROUNDING_MODE_LABELS) as RoundingMode[]).map((mode) => (
              <option key={mode} value={mode}>
                {ROUNDING_MODE_LABELS[mode]}
              </option>
            ))}
          </select>
        </FieldRow>
        <FieldRow
          label="Labour rate ($ per hour)"
          help="Default hourly labour rate for quoting and take-off reference."
        >
          <input
            type="number"
            min={0}
            max={1000}
            step={1}
            value={tools.quoting.labourRatePerHour}
            onChange={(event) =>
              updateToolQuoting({ labourRatePerHour: Number(event.target.value) })
            }
            className={monoClass}
          />
        </FieldRow>
        <ToggleRow
          label="GST on quotes"
          help="Off applies 0% GST through the existing quote GST rule. The GST rate is unchanged."
          checked={tools.quoting.gstEnabled}
          onChange={(next) => updateToolQuoting({ gstEnabled: next })}
        />
      </div>
    );
  }

  if (section === 'takeoff') {
    return (
      <div className="space-y-1">
        <SectionIntro>
          Defaults for new take-offs. The take-off formulas stay the same.
        </SectionIntro>
        <FieldRow
          label="Waste factor (%)"
          help="Adds this cutting allowance to take-off lengths."
        >
          <input
            type="number"
            min={0}
            max={50}
            step={0.5}
            value={tools.takeoff.wasteFactorPercent}
            onChange={(event) =>
              updateToolTakeoff({ wasteFactorPercent: Number(event.target.value) })
            }
            className={monoClass}
          />
        </FieldRow>
        <SectionIntro>
          Shared offcut plan. One pool serves roof faces, wall faces and flat stock. Flashings
          never come from profiled roof offcuts. When the switch is off, the old sheet layout is
          used and the screens show that it is active.
        </SectionIntro>
        <ToggleRow
          label="Shared offcut engine"
          help="On: the shared offcut engine picks every sheet. Off: today's layout is used and a fallback note shows on screen."
          checked={tools.offcut.enabled}
          onChange={(next) => updateToolOffcut({ enabled: next })}
        />
        <FieldRow
          label="Offcut priority"
          help="Offcuts first reuses an offcut before cutting a new sheet. Site first lets access, weather, wind or the start face override that order for one job. The plan records the reason."
        >
          <select
            value={tools.offcut.priority}
            onChange={(event) =>
              updateToolOffcut({ priority: event.target.value as 'offcuts_first' | 'site_first' })
            }
            className={inputClass}
          >
            <option value="offcuts_first">Offcuts first (default)</option>
            <option value="site_first">Site first</option>
          </select>
        </FieldRow>
        <FieldRow
          label="Minimum keep size (mm)"
          help="Pieces shorter or narrower than this are scrap. Applies to both length and width on every sheet length. Default 300 mm."
        >
          <input
            type="number"
            min={0}
            max={2000}
            step={10}
            value={tools.offcut.minKeepMm}
            onChange={(event) => updateToolOffcut({ minKeepMm: Number(event.target.value) })}
            className={monoClass}
          />
        </FieldRow>
        <FieldRow label="Kerf per cut (mm)" help="Blade width lost on each cut. Default 3 mm.">
          <input
            type="number"
            min={0}
            max={30}
            step={0.5}
            value={tools.offcut.kerfMm}
            onChange={(event) => updateToolOffcut({ kerfMm: Number(event.target.value) })}
            className={monoClass}
          />
        </FieldRow>
        <FieldRow label="End lap (mm)" help="Default sheet end lap used for offcut planning. Default 150 mm.">
          <input
            type="number"
            min={0}
            max={600}
            step={10}
            value={tools.offcut.endLapMm}
            onChange={(event) => updateToolOffcut({ endLapMm: Number(event.target.value) })}
            className={monoClass}
          />
        </FieldRow>
        <FieldRow label="Eave overhang (mm)" help="Default eave overhang used for offcut planning. Default 50 mm.">
          <input
            type="number"
            min={0}
            max={300}
            step={5}
            value={tools.offcut.overhangMm}
            onChange={(event) => updateToolOffcut({ overhangMm: Number(event.target.value) })}
            className={monoClass}
          />
        </FieldRow>
        {['corrugate_762', 'trapezoidal_5rib', 'standing_seam'].map((key) => {
          const rule = tools.offcut.profiles[key] || {};
          return (
            <FieldRow
              key={key}
              label={`Profile rule for ${key}`}
              help="Hidden fixing (for example tray profiles) must start at the first sheet on one end and lay one direction; mid-face starts and back-lay are refused. Long-run may back-lay from a full sheet part way along. Leave stocked lengths blank to form each sheet to its cut length."
            >
              <div className="flex flex-col gap-2">
                <div className="flex flex-col gap-2 sm:flex-row">
                  <input
                    type="text"
                    placeholder="Stocked lengths (mm), or blank to form to cut length"
                    defaultValue={(rule.stockLengthsMm || []).join(', ')}
                    onChange={(event) =>
                      updateOffcutProfile(key, {
                        stockLengthsMm: event.target.value
                          .split(',')
                          .map((v) => Math.round(Number(v.trim())))
                          .filter((n) => Number.isFinite(n) && n >= 300)
                      })
                    }
                    className={monoClass}
                  />
                  <label className="flex min-h-[44px] shrink-0 items-center gap-2 text-xs text-slate-700">
                    <input
                      type="checkbox"
                      checked={rule.symmetric === true}
                      onChange={(event) =>
                        updateOffcutProfile(key, { symmetric: event.target.checked })
                      }
                    />
                    May turn 180°
                  </label>
                </div>
                <select
                  aria-label={`Lay rule for ${key}`}
                  value={rule.layRule || (key === 'standing_seam' ? 'hidden_fixing' : 'long_run')}
                  onChange={(event) =>
                    updateOffcutProfile(key, {
                      layRule: event.target.value as 'hidden_fixing' | 'long_run'
                    })
                  }
                  className={inputClass}
                >
                  <option value="hidden_fixing">
                    Hidden fixing — start at first sheet, one direction, no back-lay
                  </option>
                  <option value="long_run">
                    Long-run — back-lay from a full sheet is allowed
                  </option>
                </select>
              </div>
            </FieldRow>
          );
        })}
        <FieldRow
          label="Default profile"
          help="Sets the roof profile that new take-offs start with."
        >
          <select
            value={draft.catalogueDefaults.defaultProfile}
            onChange={(event) =>
              onChange((current) => ({
                ...current,
                catalogueDefaults: {
                  ...current.catalogueDefaults,
                  defaultProfile: event.target.value as RoofingProfile
                }
              }))
            }
            className={inputClass}
          >
            {Array.from(new Set([...PROFILE_OPTIONS, draft.catalogueDefaults.defaultProfile])).map(
              (profile) => (
                <option key={profile} value={profile}>
                  {profile}
                </option>
              )
            )}
          </select>
        </FieldRow>
        <FieldRow
          label="Default material"
          help="Sets the coil material that new take-offs start with."
        >
          <select
            value={draft.catalogueDefaults.defaultMaterial}
            onChange={(event) =>
              onChange((current) => ({
                ...current,
                catalogueDefaults: {
                  ...current.catalogueDefaults,
                  defaultMaterial: event.target.value as CoilMaterial
                }
              }))
            }
            className={inputClass}
          >
            {Array.from(
              new Set([...MATERIAL_OPTIONS, draft.catalogueDefaults.defaultMaterial])
            ).map((material) => (
              <option key={material} value={material}>
                {material}
              </option>
            ))}
          </select>
        </FieldRow>
        <FieldRow
          label="Default roof pitch (°)"
          help="Sets the starting pitch on new take-offs and site forms."
        >
          <input
            type="number"
            min={1}
            max={65}
            step={0.5}
            value={draft.geometryDefaults.defaultPitchDeg}
            onChange={(event) =>
              onChange((current) => ({
                ...current,
                geometryDefaults: {
                  ...current.geometryDefaults,
                  defaultPitchDeg: Number(event.target.value)
                }
              }))
            }
            className={monoClass}
          />
        </FieldRow>
        <FieldRow
          label="Default pitch format"
          help="Shows pitch in degrees or as a slope ratio."
        >
          <select
            value={draft.geometryDefaults.pitchUnit}
            onChange={(event) =>
              onChange((current) => ({
                ...current,
                geometryDefaults: {
                  ...current.geometryDefaults,
                  pitchUnit: event.target.value === 'slope_ratio' ? 'slope_ratio' : 'deg'
                }
              }))
            }
            className={inputClass}
          >
            <option value="deg">Degrees (°)</option>
            <option value="slope_ratio">Slope ratio (1:N)</option>
          </select>
        </FieldRow>
        <FieldRow
          label="Default profile family"
          help="Sets the profile family used for geometry defaults."
        >
          <select
            value={draft.geometryDefaults.defaultProfileFamily}
            onChange={(event) =>
              onChange((current) => ({
                ...current,
                geometryDefaults: {
                  ...current.geometryDefaults,
                  defaultProfileFamily: event.target.value as DefaultProfileFamily
                }
              }))
            }
            className={inputClass}
          >
            {PROFILE_FAMILIES.map((family) => (
              <option key={family} value={family}>
                {family}
              </option>
            ))}
          </select>
        </FieldRow>
        <FieldRow
          label="Default supplier branch"
          help="Sets the branch rate and lead time that new take-offs start with."
        >
          <select
            value={draft.catalogueDefaults.defaultSupplier}
            onChange={(event) =>
              onChange((current) => ({
                ...current,
                catalogueDefaults: {
                  ...current.catalogueDefaults,
                  defaultSupplier: event.target.value
                }
              }))
            }
            className={inputClass}
          >
            {Array.from(
              new Set([...supplierBranches, draft.catalogueDefaults.defaultSupplier])
            ).map((branch) => (
              <option key={branch} value={branch}>
                {branch}
              </option>
            ))}
          </select>
        </FieldRow>
      </div>
    );
  }

  if (section === 'ordering') {
    const enabledMethods = draft.delivery.methods;
    return (
      <div className="space-y-1">
        <SectionIntro>
          Defaults for material orders and purchase orders. Supplier lead times stay in the
          supplier register.
        </SectionIntro>
        <FieldRow
          label="Default supplier branch"
          help="Sets the supplier branch that new orders start with."
        >
          <select
            value={draft.catalogueDefaults.defaultSupplier}
            onChange={(event) =>
              onChange((current) => ({
                ...current,
                catalogueDefaults: {
                  ...current.catalogueDefaults,
                  defaultSupplier: event.target.value
                }
              }))
            }
            className={inputClass}
          >
            {Array.from(
              new Set([...supplierBranches, draft.catalogueDefaults.defaultSupplier])
            ).map((branch) => (
              <option key={branch} value={branch}>
                {branch}
              </option>
            ))}
          </select>
        </FieldRow>
        <FieldRow
          label="Roll-forming lead time (days)"
          help="Sets how many days before delivery roll forming must start."
        >
          <input
            type="number"
            min={0}
            max={60}
            step={1}
            value={draft.rollForming.defaultLeadDays}
            onChange={(event) =>
              onChange((current) => ({
                ...current,
                rollForming: {
                  ...current.rollForming,
                  defaultLeadDays: Number(event.target.value)
                }
              }))
            }
            className={monoClass}
          />
        </FieldRow>
        <FieldRow
          label="Default delivery method"
          help="Sets the delivery method that new orders start with."
        >
          <select
            value={draft.delivery.defaultMethodId}
            onChange={(event) =>
              onChange((current) => ({
                ...current,
                delivery: {
                  ...current.delivery,
                  defaultMethodId: event.target.value
                }
              }))
            }
            className={inputClass}
          >
            {enabledMethods
              .filter((method) => method.enabled)
              .map((method) => (
                <option key={method.id} value={method.id}>
                  {method.label}
                </option>
              ))}
          </select>
        </FieldRow>
        <FieldRow
          label="Purchase order notes"
          help="Default note shown on new purchase orders for suppliers."
        >
          <textarea
            rows={3}
            value={tools.ordering.poNotes}
            onChange={(event) => updateToolOrdering({ poNotes: event.target.value })}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:border-slate-800"
          />
        </FieldRow>
      </div>
    );
  }

  if (section === 'crm') {
    const visibleStages = draft.jobsPipeline.visibleBoardColumns;
    return (
      <div className="space-y-1">
        <SectionIntro>
          Defaults for leads and the job pipeline. The workflow stage order does not change.
        </SectionIntro>
        <FieldRow
          label="Pipeline stages on the job board"
          help="Pick the stages that show as columns on the job board."
        >
          <div className="grid grid-cols-2 gap-1.5">
            {STAGE_ORDER.map((stage) => {
              const checked = visibleStages.includes(stage);
              return (
                <button
                  key={stage}
                  type="button"
                  onClick={() => togglePipelineStage(stage)}
                  className={`min-h-[40px] px-2.5 rounded-lg border text-left text-xs cursor-pointer ${
                    checked
                      ? 'border-sky-200 bg-sky-50 text-sky-900 font-semibold'
                      : 'border-slate-200 bg-white text-slate-600'
                  }`}
                >
                  {STAGE_META[stage].label}
                </button>
              );
            })}
          </div>
        </FieldRow>
        <FieldRow
          label="Default stage for a new job"
          help="Sets the first workflow stage when a new job is made."
        >
          <select
            value={draft.jobsPipeline.defaultStageOnCreate}
            onChange={(event) =>
              onChange((current) => ({
                ...current,
                jobsPipeline: {
                  ...current.jobsPipeline,
                  defaultStageOnCreate: event.target.value as CompanySettings['jobsPipeline']['defaultStageOnCreate']
                }
              }))
            }
            className={inputClass}
          >
            {STAGE_ORDER.map((stage) => (
              <option key={stage} value={stage}>
                {STAGE_META[stage].label}
              </option>
            ))}
          </select>
        </FieldRow>
        <FieldRow
          label="Follow-up days"
          help="Sets how many days until a new lead or quiet quote needs a follow-up."
        >
          <input
            type="number"
            min={1}
            max={60}
            step={1}
            value={tools.crm.followUpDays}
            onChange={(event) => updateToolCrm({ followUpDays: Number(event.target.value) })}
            className={monoClass}
          />
        </FieldRow>
        <FieldRow
          label="Lead sources"
          help="One source per line. These choices show in the lead intake form."
        >
          <textarea
            rows={4}
            value={sourcesText}
            onChange={(event) => {
              const text = event.target.value;
              setSourcesText(text);
              updateToolCrm({
                sources: text
                  .split('\n')
                  .map((item) => item.trim())
                  .filter(Boolean)
              });
            }}
            className="w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:border-slate-800"
          />
        </FieldRow>
      </div>
    );
  }

  return (
    <div className="space-y-1">
      <SectionIntro>
        Prefixes and next numbers for quotes, jobs, purchase orders, sales orders and invoices.
        The server issues the next number. Existing numbers do not change.
      </SectionIntro>
      <div className="grid grid-cols-2 gap-3 py-2.5 border-b border-slate-100">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
            <label className="text-xs font-semibold text-slate-800">Quote prefix</label>
            <WhoCanEdit />
          </div>
          <input
            type="text"
            maxLength={16}
            value={draft.commercial.quoteNumberPrefix}
            onChange={(event) => updateQuoting({ quoteNumberPrefix: event.target.value })}
            className={monoClass}
          />
          <p className="text-[11px] leading-snug text-slate-500">Starts every new quote number.</p>
        </div>
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
            <label className="text-xs font-semibold text-slate-800">Next quote number</label>
            <WhoCanEdit />
          </div>
          <input
            type="number"
            min={1}
            max={999999}
            step={1}
            value={draft.commercial.quoteNumberNext}
            onChange={(event) => updateQuoting({ quoteNumberNext: Number(event.target.value) })}
            className={monoClass}
          />
          <p className="text-[11px] leading-snug text-slate-500">The number after the prefix.</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 py-2.5 border-b border-slate-100">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
            <label className="text-xs font-semibold text-slate-800">Job prefix</label>
            <WhoCanEdit />
          </div>
          <input
            type="text"
            maxLength={16}
            value={tools.numbering.jobPrefix}
            onChange={(event) => updateToolNumbering({ jobPrefix: event.target.value })}
            className={monoClass}
          />
          <p className="text-[11px] leading-snug text-slate-500">Starts every new job number.</p>
        </div>
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
            <label className="text-xs font-semibold text-slate-800">Next job number</label>
            <WhoCanEdit />
          </div>
          <input
            type="number"
            min={1}
            max={999999}
            step={1}
            value={tools.numbering.jobNext}
            onChange={(event) => updateToolNumbering({ jobNext: Number(event.target.value) })}
            className={monoClass}
          />
          <p className="text-[11px] leading-snug text-slate-500">The number after the prefix.</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 py-2.5 border-b border-slate-100">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
            <label className="text-xs font-semibold text-slate-800">Purchase order prefix</label>
            <WhoCanEdit />
          </div>
          <input
            type="text"
            maxLength={16}
            value={tools.numbering.poPrefix}
            onChange={(event) => updateToolNumbering({ poPrefix: event.target.value })}
            className={monoClass}
          />
          <p className="text-[11px] leading-snug text-slate-500">
            Starts every new purchase order number.
          </p>
        </div>
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
            <label className="text-xs font-semibold text-slate-800">
              Next purchase order number
            </label>
            <WhoCanEdit />
          </div>
          <input
            type="number"
            min={1}
            max={999999}
            step={1}
            value={tools.numbering.poNext}
            onChange={(event) => updateToolNumbering({ poNext: Number(event.target.value) })}
            className={monoClass}
          />
          <p className="text-[11px] leading-snug text-slate-500">The number after the prefix.</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 py-2.5 border-b border-slate-100">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
            <label className="text-xs font-semibold text-slate-800">Sales order prefix</label>
            <WhoCanEdit />
          </div>
          <input
            type="text"
            maxLength={16}
            value={tools.numbering.soPrefix}
            onChange={(event) => updateToolNumbering({ soPrefix: event.target.value })}
            className={monoClass}
          />
          <p className="text-[11px] leading-snug text-slate-500">
            Starts every new sales order number.
          </p>
        </div>
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
            <label className="text-xs font-semibold text-slate-800">Next sales order number</label>
            <WhoCanEdit />
          </div>
          <input
            type="number"
            min={1}
            max={999999}
            step={1}
            value={tools.numbering.soNext}
            onChange={(event) => updateToolNumbering({ soNext: Number(event.target.value) })}
            className={monoClass}
          />
          <p className="text-[11px] leading-snug text-slate-500">The number after the prefix.</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 py-2.5 border-b border-slate-100">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
            <label className="text-xs font-semibold text-slate-800">Invoice prefix</label>
            <WhoCanEdit />
          </div>
          <input
            type="text"
            maxLength={16}
            value={tools.numbering.invoicePrefix}
            onChange={(event) => updateToolNumbering({ invoicePrefix: event.target.value })}
            className={monoClass}
          />
          <p className="text-[11px] leading-snug text-slate-500">
            Starts every new invoice number.
          </p>
        </div>
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
            <label className="text-xs font-semibold text-slate-800">Next invoice number</label>
            <WhoCanEdit />
          </div>
          <input
            type="number"
            min={1}
            max={999999}
            step={1}
            value={tools.numbering.invoiceNext}
            onChange={(event) => updateToolNumbering({ invoiceNext: Number(event.target.value) })}
            className={monoClass}
          />
          <p className="text-[11px] leading-snug text-slate-500">The number after the prefix.</p>
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3 py-2.5 border-b border-slate-100">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
            <label className="text-xs font-semibold text-slate-800">Variation prefix</label>
            <WhoCanEdit />
          </div>
          <input
            type="text"
            maxLength={16}
            value={tools.numbering.variationPrefix}
            onChange={(event) => updateToolNumbering({ variationPrefix: event.target.value })}
            className={monoClass}
          />
          <p className="text-[11px] leading-snug text-slate-500">Starts every new variation number.</p>
        </div>
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
            <label className="text-xs font-semibold text-slate-800">Next variation number</label>
            <WhoCanEdit />
          </div>
          <input
            type="number"
            min={1}
            max={999999}
            step={1}
            value={tools.numbering.variationNext}
            onChange={(event) => updateToolNumbering({ variationNext: Number(event.target.value) })}
            className={monoClass}
          />
          <p className="text-[11px] leading-snug text-slate-500">The number after the prefix.</p>
        </div>
      </div>
      <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
            Next number preview
          </span>
          <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
            {previewLoading ? 'Checking server...' : 'Read only'}
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
          {preview.map((row) => (
            <div key={row.key} className="rounded-lg border border-slate-200 bg-white px-2.5 py-2">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">
                {row.label}
              </div>
              <div className="mt-0.5 font-mono text-sm font-semibold text-slate-900 tabular-nums">
                {row.value}
              </div>
            </div>
          ))}
        </div>
        {previewError ? (
          <p className="text-[11px] leading-snug text-amber-700">
            {previewError}
          </p>
        ) : (
          <p className="text-[11px] leading-snug text-slate-500">
            The server issues the real next number when a document is saved. It starts after the
            highest existing number. Issued numbers are never reused.
          </p>
        )}
      </div>
    </div>
  );
};
