import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Plus,
  RotateCcw,
  ShieldAlert,
  Sliders,
  Trash2,
  X
} from 'lucide-react';
import {
  FlashingRule,
  FlashingRuleSet,
  RoofLineFlashingKind,
  RoofProfileFamily,
  VentedRidgeOption,
  WindZoneCode
} from '../../types/exactRoofing';
import { Button, IconButton, StatusChip } from '../../ui/primitives';

interface Props {
  isOpen: boolean;
  ruleSet: FlashingRuleSet;
  readOnly?: boolean;
  onClose: () => void;
  onSaveRuleSet: (next: FlashingRuleSet) => void;
  onResetSeeds: () => FlashingRuleSet;
  onReapplyFlashings?: (next: FlashingRuleSet) => void;
}

const PROFILE_FAMILIES: { value: RoofProfileFamily; label: string }[] = [
  { value: 'corrugate', label: 'Corrugate' },
  { value: 'trapezoidal', label: 'Trapezoidal' },
  { value: 'standing_seam', label: 'Standing Seam' },
  { value: '*', label: 'All Profiles (*)' }
];

const LINE_KINDS: { value: RoofLineFlashingKind | '*'; label: string }[] = [
  { value: 'ridge', label: 'Ridge' },
  { value: 'hip', label: 'Hip' },
  { value: 'barge', label: 'Barge' },
  { value: 'valley', label: 'Valley' },
  { value: 'apron', label: 'Apron' },
  { value: 'eave', label: 'Eave Drip' },
  { value: 'dormer_ridge', label: 'Dormer Ridge' },
  { value: 'dormer_barge', label: 'Dormer Barge' },
  { value: 'dormer_valley', label: 'Dormer Valley' },
  { value: 'dormer_apron', label: 'Dormer Apron' },
  { value: '*', label: 'Any Line (*)' }
];

const WIND_ZONES: WindZoneCode[] = ['L', 'M', 'H', 'VH', 'EH'];

const VENTED_OPTIONS: { value: VentedRidgeOption | '*'; label: string }[] = [
  { value: 'none', label: 'Standard (None)' },
  { value: 'RV10P', label: 'RV10P Vented' },
  { value: '*', label: 'Any (*)' }
];

const LIBRARY_PRESET_IDS = [
  { id: 'preset-ventilated-ridge', label: 'Ventilated Ridge / Hip Cap' },
  { id: 'preset-barge-roll', label: 'Barge Flashing / Roll' },
  { id: 'preset-valley-gutter', label: 'Valley Gutter' },
  { id: 'preset-apron-kick', label: 'Apron Flashing w/ Kick' },
  { id: 'preset-standing-seam-soaker', label: 'Standing Seam Soaker Apron' },
  { id: 'preset-penetration-back-tray', label: 'Skylight / Penetration Back-Tray' },
  { id: 'preset-saddle-collar', label: 'Pipe / Flue Saddle Apron Collar' },
  { id: 'preset-eave-drip-starter', label: 'Eave Drip Starter' },
  { id: 'preset-parapet-capping', label: 'Parapet Box Capping' },
  { id: 'preset-window-head', label: 'Window Head & Anti-Capillary' }
];

const FIELD_CLASS =
  'min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 py-2 text-sm text-ink outline-none transition-colors placeholder:text-muted focus:border-cobalt focus:outline-none focus:ring-2 focus:ring-cobalt/30 disabled:cursor-not-allowed disabled:bg-raised disabled:text-muted md:min-h-10';

function profileFamilyLabel(value: RoofProfileFamily | string): string {
  return PROFILE_FAMILIES.find((f) => f.value === value)?.label || String(value);
}

function lineKindLabel(value: RoofLineFlashingKind | '*' | string): string {
  return LINE_KINDS.find((k) => k.value === value)?.label || String(value);
}

function presetLabel(id: string): string {
  return LIBRARY_PRESET_IDS.find((p) => p.id === id)?.label || id;
}

function windPhrase(rule: FlashingRule): string {
  if (!rule.windMin && !rule.windMax) return 'any wind zone';
  if (rule.windMin && rule.windMax) return `wind zones ${rule.windMin} to ${rule.windMax}`;
  if (rule.windMin) return `wind zones ${rule.windMin} and above`;
  return `wind zones up to ${rule.windMax}`;
}

function ventedPhrase(rule: FlashingRule): string {
  if (!rule.ventedRidge || rule.ventedRidge === '*') return 'any vented ridge option';
  return VENTED_OPTIONS.find((v) => v.value === rule.ventedRidge)?.label.toLowerCase() || String(rule.ventedRidge);
}

function ruleSentence(rule: FlashingRule): string {
  const family = rule.profileFamily === '*' ? 'roofs of every profile' : `${profileFamilyLabel(rule.profileFamily)} roofs`;
  return `${lineKindLabel(rule.lineKind)} lines on ${family} get ${presetLabel(rule.libraryProfileId)}.`;
}

const RULE_FIELD_GROUPS = {
  label: 'text-sm font-semibold text-ink',
  meta: 'text-xs leading-[18px] text-ink-2',
  detail: 'text-xs leading-[18px] text-muted'
} as const;

export const FlashingRulesModal: React.FC<Props> = ({
  isOpen,
  ruleSet,
  readOnly = false,
  onClose,
  onSaveRuleSet,
  onResetSeeds,
  onReapplyFlashings
}) => {
  const [draftRules, setDraftRules] = useState<FlashingRule[]>(ruleSet.rules);
  const [selectedRuleId, setSelectedRuleId] = useState<string | null>(
    ruleSet.rules[0]?.id || null
  );
  const [filterFamily, setFilterFamily] = useState<'all' | RoofProfileFamily>('all');
  const [confirmingReset, setConfirmingReset] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) return;
    const cloned = ruleSet.rules.map((r) => ({ ...r }));
    setDraftRules(cloned);
    setSelectedRuleId((prev) =>
      prev && cloned.some((r) => r.id === prev) ? prev : cloned[0]?.id || null
    );
    setConfirmingReset(false);
  }, [isOpen, ruleSet]);

  if (!isOpen) return null;

  const filteredRules =
    filterFamily === 'all'
      ? draftRules
      : draftRules.filter((r) => r.profileFamily === filterFamily);

  const activeRule = draftRules.find((r) => r.id === selectedRuleId) || null;
  const activeOff = activeRule ? !activeRule.enabled : false;

  const updateRule = (id: string, patch: Partial<FlashingRule>) => {
    if (readOnly) return;
    setDraftRules((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleAddRule = () => {
    if (readOnly) return;
    const newId = `custom-rule-${Date.now()}`;
    const nextRule: FlashingRule = {
      id: newId,
      label: 'Custom Flashing Rule',
      enabled: true,
      profileFamily: filterFamily !== 'all' && filterFamily !== '*' ? filterFamily : 'corrugate',
      lineKind: 'ridge',
      windMin: null,
      windMax: null,
      ventedRidge: 'none',
      libraryProfileId: 'preset-ventilated-ridge',
      productCode: 'RIDGE-CUSTOM',
      coverMm: 180,
      priority: 120,
      preferredStickMm: 2400,
      maxStickMm: 3000,
      joinAllowanceMm: 150,
      endAllowanceMm: 30,
      shopNotes: '180mm cover; 150mm lap, 30mm end turn.'
    };
    setDraftRules((prev) => [nextRule, ...prev]);
    setSelectedRuleId(newId);
  };

  const handleDuplicateRule = (rule: FlashingRule) => {
    if (readOnly) return;
    const dupId = `rule-copy-${Date.now()}`;
    const dup: FlashingRule = {
      ...rule,
      id: dupId,
      label: `${rule.label} (Copy)`,
      priority: rule.priority + 1
    };
    setDraftRules((prev) => [dup, ...prev]);
    setSelectedRuleId(dupId);
  };

  const handleDeleteRule = (id: string) => {
    if (readOnly) return;
    setDraftRules((prev) => {
      const next = prev.filter((r) => r.id !== id);
      if (selectedRuleId === id) {
        setSelectedRuleId(next[0]?.id || null);
      }
      return next;
    });
  };

  const buildNextRuleSet = (): FlashingRuleSet => ({
    version: Number(ruleSet.version || 1) + 1,
    updatedAt: new Date().toISOString(),
    rules: draftRules
  });

  const handleSave = () => {
    if (readOnly) {
      onClose();
      return;
    }
    const next = buildNextRuleSet();
    onSaveRuleSet(next);
    onClose();
  };

  const handleSaveAndReapply = () => {
    if (readOnly) return;
    const next = buildNextRuleSet();
    onSaveRuleSet(next);
    onReapplyFlashings?.(next);
    onClose();
  };

  const handleConfirmResetSeeds = () => {
    if (readOnly) return;
    const reset = onResetSeeds();
    setDraftRules(reset.rules.map((r) => ({ ...r })));
    setSelectedRuleId(reset.rules[0]?.id || null);
    setConfirmingReset(false);
  };

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/40 p-2 backdrop-blur-xs animate-in fade-in sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Flashing rules"
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-xl border border-line bg-surface text-ink shadow-none max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_input]:min-h-11 max-lg:[&_textarea]:min-h-11"
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-surface px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-line bg-raised text-cobalt">
              <Sliders className="h-4 w-4" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm font-semibold tracking-[-0.01em] text-ink">
                Flashing rules
              </h2>
              <p className="text-xs leading-[18px] text-muted">
                Choose which flashing each roof line gets. Rules apply by profile family, wind
                zone and priority; manual lines stay protected.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {readOnly && (
              <StatusChip tone="due">
                <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                Locked snapshot (read-only)
              </StatusChip>
            )}
            <IconButton label="Close Flashing Rules" size="sm" onClick={onClose}>
              <X className="h-4 w-4" aria-hidden="true" />
            </IconButton>
          </div>
        </div>

        <div className="border-b border-line bg-raised px-4 py-2.5 text-xs leading-[18px] text-ink-2">
          <span className="font-semibold text-ink">What this does.</span> Each rule turns a roof
          line type into a flashing product for the lines it matches.{' '}
          <span className="font-semibold text-ink">Next:</span> pick a rule, check what it applies
          to and produces, then save or save and re-apply to this job.
        </div>

        {/* Body */}
        <div className="grid min-h-0 flex-1 grid-cols-1 overflow-hidden md:grid-cols-12">
          {/* Rule List */}
          <div className="flex min-h-0 flex-col border-b border-line md:col-span-5 md:border-r md:border-b-0">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-paper px-3 py-2">
              <select
                aria-label="Filter rules by profile family"
                value={filterFamily}
                onChange={(e) => setFilterFamily(e.target.value as 'all' | RoofProfileFamily)}
                className="min-h-11 cursor-pointer rounded-md border border-line-strong bg-surface px-2.5 text-xs font-semibold text-ink outline-none focus:border-cobalt focus:ring-2 focus:ring-cobalt/30 md:min-h-9"
              >
                <option value="all">All Profile Families ({draftRules.length})</option>
                {PROFILE_FAMILIES.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label}
                  </option>
                ))}
              </select>

              {!readOnly && (
                <Button size="sm" variant="secondary" onClick={handleAddRule}>
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Add rule</span>
                </Button>
              )}
            </div>

            <div className="max-h-[38dvh] flex-1 space-y-1.5 overflow-y-auto p-2 md:max-h-none">
              {filteredRules.length === 0 ? (
                <div className="rounded-lg border border-line bg-paper p-3 text-xs leading-[18px] text-muted">
                  No rules match this profile family. Choose All Profile Families or add a rule for
                  this family.
                </div>
              ) : (
                filteredRules.map((r) => {
                  const isSelected = r.id === selectedRuleId;
                  return (
                    <div
                      key={r.id}
                      role="button"
                      tabIndex={0}
                      aria-current={isSelected ? 'true' : undefined}
                      onClick={() => setSelectedRuleId(r.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedRuleId(r.id);
                        }
                      }}
                      className={`min-h-11 cursor-pointer rounded-lg border p-3 text-left transition-colors ${
                        isSelected
                          ? 'border-cobalt bg-cobalt-tint'
                          : 'border-line bg-surface hover:bg-raised'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className={RULE_FIELD_GROUPS.meta}>
                            <span className="font-semibold text-ink">Applies to:</span>{' '}
                            {profileFamilyLabel(r.profileFamily)} roofs · {lineKindLabel(r.lineKind)}{' '}
                            lines · {windPhrase(r)} · {ventedPhrase(r)}
                          </div>
                          <div className="text-sm font-semibold leading-5 text-ink">
                            {ruleSentence(r)}
                          </div>
                          <div className={RULE_FIELD_GROUPS.detail}>
                            <span className="font-semibold text-ink-2">Produces:</span>{' '}
                            {presetLabel(r.libraryProfileId)} ({r.productCode}) · {r.coverMm} mm
                            cover · sticks {r.preferredStickMm} / {r.maxStickMm} mm · priority{' '}
                            {r.priority}
                          </div>
                          {!r.enabled && (
                            <div className="flex items-start gap-1.5 rounded-md border border-warning/30 bg-warning-tint px-2 py-1.5 text-xs leading-[18px] text-warning">
                              <AlertTriangle
                                className="mt-0.5 h-3.5 w-3.5 shrink-0"
                                aria-hidden="true"
                              />
                              <span>
                                This rule is off. Matching lines get no flashing from this rule;
                                another rule may still match them.
                              </span>
                            </div>
                          )}
                        </div>
                        <Button
                          size="sm"
                          variant={r.enabled ? 'secondary' : 'ghost'}
                          disabled={readOnly}
                          aria-pressed={r.enabled}
                          onClick={(e) => {
                            e.stopPropagation();
                            updateRule(r.id, { enabled: !r.enabled });
                          }}
                          className={
                            r.enabled
                              ? 'border-success/40 bg-success-tint text-success'
                              : 'border-warning/30 bg-warning-tint text-warning'
                          }
                        >
                          {r.enabled ? 'On' : 'Off'}
                        </Button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* Rule Editor stays inside this same modal */}
          <div className="space-y-3 overflow-y-auto p-4 md:col-span-7">
            {!activeRule ? (
              <div className="rounded-lg border border-line bg-paper p-4 text-xs leading-[18px] text-muted">
                No rule selected. Pick a rule on the left or add a rule to set its cover width,
                wind range, stick limits and shop notes.
              </div>
            ) : (
              <>
                <div className="space-y-2 border-b border-line pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-mono text-[11px] font-semibold uppercase tracking-wide text-cobalt">
                        Rule ID: {activeRule.id}
                      </div>
                      <div className="text-sm font-semibold text-ink">{activeRule.label}</div>
                    </div>
                    {!readOnly && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => handleDuplicateRule(activeRule)}
                        >
                          <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Duplicate</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          onClick={() => handleDeleteRule(activeRule.id)}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Delete</span>
                        </Button>
                      </div>
                    )}
                  </div>
                  <div className="rounded-lg border border-line bg-paper px-3 py-2">
                    <p className="text-sm font-semibold leading-5 text-ink">
                      {ruleSentence(activeRule)}
                    </p>
                    <p className="mt-1 text-xs leading-[18px] text-ink-2">
                      <span className="font-semibold text-ink">Applies to:</span>{' '}
                      {profileFamilyLabel(activeRule.profileFamily)} roofs ·{' '}
                      {lineKindLabel(activeRule.lineKind)} lines · {windPhrase(activeRule)} ·{' '}
                      {ventedPhrase(activeRule)}
                      {activeRule.pitchMinDeg != null || activeRule.pitchMaxDeg != null
                        ? ` · pitch ${activeRule.pitchMinDeg ?? 0} ° to ${activeRule.pitchMaxDeg ?? 85} °`
                        : ''}
                      {activeRule.abutmentCladding ? ` · abutment ${activeRule.abutmentCladding}` : ''}
                    </p>
                    <p className="mt-1 text-xs leading-[18px] text-muted">
                      <span className="font-semibold text-ink-2">Produces:</span>{' '}
                      {presetLabel(activeRule.libraryProfileId)} ({activeRule.productCode}),{' '}
                      {activeRule.coverMm} mm cover, sticks {activeRule.preferredStickMm} /{' '}
                      {activeRule.maxStickMm} mm, join allowance {activeRule.joinAllowanceMm} mm,
                      end allowance {activeRule.endAllowanceMm} mm.
                    </p>
                  </div>
                  {activeOff && (
                    <div className="flex items-start gap-2 rounded-lg border border-warning/30 bg-warning-tint px-3 py-2 text-xs leading-[18px] text-warning">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                      <span>
                        <span className="font-semibold">This rule is off.</span> It will not
                        assign {presetLabel(activeRule.libraryProfileId)} to{' '}
                        {lineKindLabel(activeRule.lineKind)} lines. Turn it on, or save with it off
                        if another rule should win.
                      </span>
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 text-xs sm:grid-cols-2">
                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-xs font-semibold text-ink-2">Rule name</span>
                    <input
                      type="text"
                      disabled={readOnly}
                      value={activeRule.label}
                      onChange={(e) => updateRule(activeRule.id, { label: e.target.value })}
                      className={`${FIELD_CLASS} font-semibold`}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-ink-2">Profile family</span>
                    <select
                      disabled={readOnly}
                      value={activeRule.profileFamily}
                      onChange={(e) =>
                        updateRule(activeRule.id, {
                          profileFamily: e.target.value as RoofProfileFamily
                        })
                      }
                      className={FIELD_CLASS}
                    >
                      {PROFILE_FAMILIES.map((f) => (
                        <option key={f.value} value={f.value}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-ink-2">Roof line kind</span>
                    <select
                      disabled={readOnly}
                      value={activeRule.lineKind}
                      onChange={(e) =>
                        updateRule(activeRule.id, {
                          lineKind: e.target.value as RoofLineFlashingKind | '*'
                        })
                      }
                      className={FIELD_CLASS}
                    >
                      {LINE_KINDS.map((k) => (
                        <option key={k.value} value={k.value}>
                          {k.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-ink-2">Wind zone min</span>
                    <select
                      disabled={readOnly}
                      value={activeRule.windMin ?? ''}
                      onChange={(e) =>
                        updateRule(activeRule.id, {
                          windMin: e.target.value ? (e.target.value as WindZoneCode) : null
                        })
                      }
                      className={FIELD_CLASS}
                    >
                      <option value="">Any wind zone</option>
                      {WIND_ZONES.map((wz) => (
                        <option key={wz} value={wz}>
                          {wz}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-ink-2">Wind zone max</span>
                    <select
                      disabled={readOnly}
                      value={activeRule.windMax ?? ''}
                      onChange={(e) =>
                        updateRule(activeRule.id, {
                          windMax: e.target.value ? (e.target.value as WindZoneCode) : null
                        })
                      }
                      className={FIELD_CLASS}
                    >
                      <option value="">Any wind zone</option>
                      {WIND_ZONES.map((wz) => (
                        <option key={wz} value={wz}>
                          {wz}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-ink-2">Vented ridge option</span>
                    <select
                      disabled={readOnly}
                      value={activeRule.ventedRidge ?? '*'}
                      onChange={(e) =>
                        updateRule(activeRule.id, {
                          ventedRidge:
                            e.target.value === '*' ? null : (e.target.value as VentedRidgeOption)
                        })
                      }
                      className={FIELD_CLASS}
                    >
                      {VENTED_OPTIONS.map((vo) => (
                        <option key={vo.value} value={vo.value}>
                          {vo.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-ink-2">
                      Flashings library product
                    </span>
                    <select
                      disabled={readOnly}
                      value={activeRule.libraryProfileId}
                      onChange={(e) =>
                        updateRule(activeRule.id, { libraryProfileId: e.target.value })
                      }
                      className={FIELD_CLASS}
                    >
                      {LIBRARY_PRESET_IDS.map((lp) => (
                        <option key={lp.id} value={lp.id}>
                          {lp.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-ink-2">Product code</span>
                    <input
                      type="text"
                      disabled={readOnly}
                      value={activeRule.productCode}
                      onChange={(e) => updateRule(activeRule.id, { productCode: e.target.value })}
                      className={`${FIELD_CLASS} font-mono font-semibold`}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-ink-2">Cover width (mm)</span>
                    <input
                      type="number"
                      min={50}
                      max={600}
                      disabled={readOnly}
                      value={activeRule.coverMm}
                      onChange={(e) =>
                        updateRule(activeRule.id, {
                          coverMm: Math.max(50, Math.round(Number(e.target.value) || 150))
                        })
                      }
                      className={`${FIELD_CLASS} font-mono font-semibold`}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-ink-2">
                      Priority (higher wins ties)
                    </span>
                    <input
                      type="number"
                      disabled={readOnly}
                      value={activeRule.priority}
                      onChange={(e) =>
                        updateRule(activeRule.id, {
                          priority: Math.round(Number(e.target.value) || 0)
                        })
                      }
                      className={`${FIELD_CLASS} font-mono font-semibold`}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-ink-2">Preferred stick (mm)</span>
                    <input
                      type="number"
                      min={300}
                      max={6000}
                      step={50}
                      disabled={readOnly}
                      value={activeRule.preferredStickMm}
                      onChange={(e) =>
                        updateRule(activeRule.id, {
                          preferredStickMm: Math.max(
                            300,
                            Math.round(Number(e.target.value) || 2400)
                          )
                        })
                      }
                      className={`${FIELD_CLASS} font-mono font-semibold`}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-ink-2">Max stick (mm)</span>
                    <input
                      type="number"
                      min={600}
                      max={8000}
                      step={50}
                      disabled={readOnly}
                      value={activeRule.maxStickMm}
                      onChange={(e) =>
                        updateRule(activeRule.id, {
                          maxStickMm: Math.max(600, Math.round(Number(e.target.value) || 3000))
                        })
                      }
                      className={`${FIELD_CLASS} font-mono font-semibold`}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-ink-2">
                      Join lap allowance (mm)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={500}
                      step={10}
                      disabled={readOnly}
                      value={activeRule.joinAllowanceMm}
                      onChange={(e) =>
                        updateRule(activeRule.id, {
                          joinAllowanceMm: Math.max(
                            0,
                            Math.round(Number(e.target.value) || 0)
                          )
                        })
                      }
                      className={`${FIELD_CLASS} font-mono font-semibold`}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-ink-2">
                      End turn allowance (mm)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={300}
                      step={5}
                      disabled={readOnly}
                      value={activeRule.endAllowanceMm}
                      onChange={(e) =>
                        updateRule(activeRule.id, {
                          endAllowanceMm: Math.max(
                            0,
                            Math.round(Number(e.target.value) || 0)
                          )
                        })
                      }
                      className={`${FIELD_CLASS} font-mono font-semibold`}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-ink-2">Pitch min (° optional)</span>
                    <input
                      type="number"
                      min={0}
                      max={85}
                      step={0.5}
                      placeholder="Any"
                      disabled={readOnly}
                      value={activeRule.pitchMinDeg ?? ''}
                      onChange={(e) =>
                        updateRule(activeRule.id, {
                          pitchMinDeg: e.target.value === '' ? null : Number(e.target.value)
                        })
                      }
                      className={`${FIELD_CLASS} font-mono font-semibold`}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-ink-2">Pitch max (° optional)</span>
                    <input
                      type="number"
                      min={0}
                      max={85}
                      step={0.5}
                      placeholder="Any"
                      disabled={readOnly}
                      value={activeRule.pitchMaxDeg ?? ''}
                      onChange={(e) =>
                        updateRule(activeRule.id, {
                          pitchMaxDeg: e.target.value === '' ? null : Number(e.target.value)
                        })
                      }
                      className={`${FIELD_CLASS} font-mono font-semibold`}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-ink-2">
                      Abutment cladding (optional)
                    </span>
                    <input
                      type="text"
                      placeholder="e.g. weatherboard, brick, plaster, *"
                      disabled={readOnly}
                      value={activeRule.abutmentCladding ?? ''}
                      onChange={(e) =>
                        updateRule(activeRule.id, {
                          abutmentCladding: e.target.value.trim() ? e.target.value : null
                        })
                      }
                      className={`${FIELD_CLASS} font-semibold`}
                    />
                  </label>

                  <label className="space-y-1">
                    <span className="text-xs font-semibold text-ink-2">
                      Recommendation reason
                    </span>
                    <input
                      type="text"
                      placeholder="Plain-language E2/AS1 reason shown to detailers"
                      disabled={readOnly}
                      value={activeRule.reason ?? ''}
                      onChange={(e) =>
                        updateRule(activeRule.id, {
                          reason: e.target.value || undefined
                        })
                      }
                      className={FIELD_CLASS}
                    />
                  </label>

                  <label className="space-y-1 sm:col-span-2">
                    <span className="text-xs font-semibold text-ink-2">
                      Shop / fabrication notes
                    </span>
                    <textarea
                      rows={2}
                      disabled={readOnly}
                      value={activeRule.shopNotes}
                      onChange={(e) => updateRule(activeRule.id, { shopNotes: e.target.value })}
                      className={FIELD_CLASS}
                    />
                  </label>
                </div>
              </>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-surface px-4 py-3">
          <div>
            {!readOnly &&
              (confirmingReset ? (
                <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-warning/30 bg-warning-tint px-2.5 py-1.5">
                  <span className="text-xs font-semibold text-warning">
                    Restore factory seed rules? Your custom rules will be removed.
                  </span>
                  <Button size="sm" variant="danger" onClick={handleConfirmResetSeeds}>
                    Confirm reset
                  </Button>
                  <Button size="sm" variant="secondary" onClick={() => setConfirmingReset(false)}>
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => setConfirmingReset(true)}>
                  <RotateCcw className="h-3.5 w-3.5 text-warning" aria-hidden="true" />
                  <span>Reset seeds</span>
                </Button>
              ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" variant="secondary" onClick={onClose}>
              {readOnly ? 'Close' : 'Cancel'}
            </Button>
            {!readOnly && onReapplyFlashings && (
              <Button size="sm" variant="secondary" onClick={handleSaveAndReapply}>
                Save &amp; re-apply flashings
              </Button>
            )}
            {!readOnly && (
              <Button size="sm" variant="primary" onClick={handleSave}>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Save rules</span>
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
