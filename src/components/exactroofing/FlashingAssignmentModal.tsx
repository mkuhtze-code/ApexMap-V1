import React, { useMemo, useState, useEffect } from 'react';
import { FlashingProfile, Project } from '../../types/crm';
import {
  AssignableRoofLine,
  FlashingRuleContext,
  FlashingRuleSet,
  RoofFlashingAssignment
} from '../../types/exactRoofing';
import { ProfileThumbnail } from '../FlashingWorkshop';
import {
  extractAssignmentFlashingSpecs,
  findMatchingCategoryRank,
  getDefaultMitreNotes,
  getFlashingKindDisplayLabel
} from '../../utils/exactRoofingFlashingBridge';
import { computeFlashingPieceBreakdown } from '../../utils/exactRoofingEngine';
import { loadFlashingRuleSet, recommendFlashingForRoofLine } from '../../utils/flashingRules';
import { Button, IconButton } from '../../ui/primitives';
import { Check, Pencil, PenTool, Search, Sparkles, Trash2, X } from 'lucide-react';

interface Props {
  isOpen: boolean;
  line: AssignableRoofLine | null;
  existingAssignment?: RoofFlashingAssignment;
  libraryProfiles: FlashingProfile[];
  project?: Project;
  flashingRuleSet?: FlashingRuleSet;
  flashingRuleContext?: Pick<FlashingRuleContext, 'roofProfileFamily' | 'windZone' | 'ventedRidge'> &
    Partial<Pick<FlashingRuleContext, 'pitchDeg' | 'abutmentCladding'>>;
  onClose: () => void;
  onOpenDrawingSuite: (line: AssignableRoofLine, seedProfileId?: string | null) => void;
  onSaveAssignment: (assignment: RoofFlashingAssignment) => void;
  onRemoveAssignment?: (lineId: string) => void;
  suiteNav?: {
    onGoWorkshop?: (profileId?: string | null) => void;
  };
}

const PHONE_TARGET = 'min-h-11 min-w-11';

export const FlashingAssignmentModal: React.FC<Props> = ({
  isOpen,
  line,
  existingAssignment,
  libraryProfiles,
  project,
  flashingRuleSet,
  flashingRuleContext,
  onClose,
  onOpenDrawingSuite,
  onSaveAssignment,
  onRemoveAssignment,
  suiteNav
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedProfileId, setSelectedProfileId] = useState<string>('');
  const [stickLengthM, setStickLengthM] = useState<number>(4.0);
  const [quantity, setQuantity] = useState<number>(1);
  const [colorName, setColorName] = useState<string>(project?.colorName || 'FlaxPod');
  const [notes, setNotes] = useState<string>('');

  const recommendation = useMemo(() => {
    if (!line) return null;
    const rules = flashingRuleSet?.rules || loadFlashingRuleSet().rules;
    const ctx = flashingRuleContext || {
      roofProfileFamily: project?.profile || 'corrugate',
      windZone: project?.windZone || 'H',
      ventedRidge: 'none' as const
    };
    return recommendFlashingForRoofLine(line, ctx as any, rules, libraryProfiles);
  }, [line, flashingRuleSet, flashingRuleContext, project?.profile, project?.windZone, libraryProfiles]);

  const sortedProfiles = useMemo(() => {
    if (!line) return libraryProfiles;
    const recId = recommendation?.profile?.id;
    const filtered = libraryProfiles.filter((p) => {
      if (!searchQuery.trim()) return true;
      const q = searchQuery.toLowerCase();
      return (
        p.name.toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q) ||
        (p.girthTier || '').toLowerCase().includes(q)
      );
    });
    return [...filtered].sort((a, b) => {
      if (recId) {
        if (a.id === recId && b.id !== recId) return -1;
        if (b.id === recId && a.id !== recId) return 1;
      }
      const rankDiff =
        findMatchingCategoryRank(a.category, line.suggestedCategory) -
        findMatchingCategoryRank(b.category, line.suggestedCategory);
      if (rankDiff !== 0) return rankDiff;
      return a.name.localeCompare(b.name);
    });
  }, [libraryProfiles, line, searchQuery, recommendation?.profile?.id]);

  // Initialize form whenever line or existing assignment changes
  useEffect(() => {
    if (!isOpen || !line) return;

    if (existingAssignment) {
      setSelectedProfileId(existingAssignment.profileId);
      setStickLengthM(existingAssignment.pieceLengthLm);
      setQuantity(existingAssignment.quantity);
      setColorName(existingAssignment.colorName || project?.colorName || 'FlaxPod');
      setNotes(existingAssignment.notes || getDefaultMitreNotes(line.flashingKind));
    } else {
      const firstBest = recommendation?.profile || sortedProfiles[0];
      setSelectedProfileId(firstBest?.id || '');
      setStickLengthM(recommendation?.stickPlan.pieceLengthLm || line.recommendedPieceLengthM);
      setQuantity(recommendation?.stickPlan.quantity || line.recommendedQuantity);
      setColorName(project?.colorName || firstBest?.colorName || 'FlaxPod');
      setNotes(recommendation?.shopNotes || getDefaultMitreNotes(line.flashingKind));
    }
    setSearchQuery('');
  }, [isOpen, line?.lineId]);

  if (!isOpen || !line) return null;

  const selectedProfile =
    libraryProfiles.find((p) => p.id === selectedProfileId) || sortedProfiles[0] || null;
  const totalLinearMetres = +(Math.max(1, quantity) * Math.max(0.2, stickLengthM)).toFixed(2);
  const kindDisplay = getFlashingKindDisplayLabel(line.flashingKind);

  const handleRecalcForStickCap = (maxStickM: number) => {
    const breakdown = computeFlashingPieceBreakdown(
      line.trueSlopeLengthM,
      line.flashingKind,
      maxStickM
    );
    setQuantity(breakdown.recommendedQuantity);
    setStickLengthM(breakdown.recommendedPieceLengthM);
  };

  const handleApplyRecommendation = () => {
    if (!recommendation?.profile) return;
    setSelectedProfileId(recommendation.profile.id);
    setStickLengthM(recommendation.stickPlan.pieceLengthLm);
    setQuantity(recommendation.stickPlan.quantity);
    if (recommendation.shopNotes) setNotes(recommendation.shopNotes);
  };

  const handleConfirm = () => {
    if (!selectedProfile) return;
    const specs = extractAssignmentFlashingSpecs(selectedProfile, line.flashingKind);
    const pieceLengthMm = Math.max(100, Math.round(Number(stickLengthM) * 1000));
    const cleanLenLm = +(pieceLengthMm / 1000).toFixed(3);
    const qty = Math.max(1, Math.round(quantity));
    const avgPitchDeg =
      line.pitchesDeg.length > 0
        ? +(line.pitchesDeg.reduce((s, p) => s + p, 0) / line.pitchesDeg.length).toFixed(1)
        : undefined;

    onSaveAssignment({
      id: existingAssignment?.id || `assign-${line.lineId}`,
      lineId: line.lineId,
      lineLabel: line.label,
      flashingKind: line.flashingKind,
      profileId: selectedProfile.id,
      profileName: selectedProfile.name,
      productCode: existingAssignment?.productCode || specs.productCode,
      developedBlankWidthMm: specs.developedBlankWidthMm,
      girthTier: specs.girthTier,
      bendCount: specs.bendCount,
      keyAnglesDeg: specs.keyAnglesDeg,
      hasHemCrush: specs.hasHemCrush,
      material: selectedProfile.material || project?.material || '0.55mm ColorCote Vitor+',
      colorName: colorName.trim() || 'FlaxPod',
      planLengthM: line.planLengthM,
      trueSlopeLengthM: line.trueSlopeLengthM,
      pieceLengthLm: cleanLenLm,
      pieceLengthMm,
      quantity: qty,
      totalLinearMetres: +(qty * cleanLenLm).toFixed(3),
      notes: notes.trim() || undefined,
      source: 'user',
      assignedAt: new Date().toISOString(),
      orderedToWorkshop: false,
      orderedToCrm: false,
      ...(typeof avgPitchDeg === 'number' ? { pitchDeg: avgPitchDeg } : {}),
      ...(recommendation
        ? {
            recommendationReason: recommendation.reason,
            recommendationConfidence: recommendation.confidence,
            leftEndTreatment:
              selectedProfile.endTreatments?.left?.type || recommendation.leftEndTreatment,
            rightEndTreatment:
              selectedProfile.endTreatments?.right?.type || recommendation.rightEndTreatment
          }
        : {})
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-[75] bg-ink/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={`Assign flashing to ${line.label}`}
        className="w-full sm:max-w-3xl bg-surface border border-line text-ink rounded-t-lg sm:rounded-lg  flex flex-col max-h-[92dvh] overflow-hidden max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_input]:min-h-11 max-lg:[&_textarea]:min-h-11"
      >
        {/* Header */}
        <div className="px-4 sm:px-5 py-3 sm:py-4 border-b border-line bg-surface flex items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="text-xs font-bold uppercase tracking-wider text-cobalt">
              {kindDisplay}
            </div>
            <h3 className="text-base sm:text-lg font-extrabold text-ink truncate">
              {line.label}
            </h3>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted font-mono tabular-nums">
              <span>Plan: {line.planLengthM.toFixed(2)} m</span>
              <span className="text-muted">·</span>
              <span className="text-success font-bold">
                True Slope Run: {line.trueSlopeLengthM.toFixed(2)} m
              </span>
              {line.pitchesDeg.length > 0 && (
                <>
                  <span className="text-muted">·</span>
                  <span>
                    Pitch: {line.pitchesDeg.map((p) => `${p} °`).join(' / ')}
                  </span>
                </>
              )}
              {line.lapAllowanceM > 0 && (
                <>
                  <span className="text-muted">·</span>
                  <span>Lap Allow: +{line.lapAllowanceM.toFixed(2)} m</span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div
              className="hidden sm:flex items-center p-0.5 rounded-lg bg-paper border border-line text-xs font-bold"
              role="navigation"
              aria-label="Flashing Suite Flow"
            >
              <span className="px-3 min-h-9 inline-flex items-center rounded-md bg-cobalt-tint text-cobalt">
                Assign
              </span>
              <button
                type="button"
                onClick={() => onOpenDrawingSuite(line, selectedProfile?.id || null)}
                className="px-3 min-h-11 md:min-h-9 inline-flex items-center rounded-md text-ink-2 hover:text-ink hover:bg-raised cursor-pointer"
              >
                Design
              </button>
              {suiteNav?.onGoWorkshop && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    suiteNav.onGoWorkshop?.(selectedProfile?.id || null);
                  }}
                  className="px-3 min-h-11 md:min-h-9 inline-flex items-center rounded-md text-ink-2 hover:text-ink hover:bg-raised cursor-pointer"
                >
                  Workshop
                </button>
              )}
            </div>
            <IconButton
              onClick={onClose}
              label="Close Flashing Modal"
              className="min-h-11 min-w-11"
            >
              <X className="w-4 h-4" />
            </IconButton>
          </div>
        </div>

        {/* Mobile Assign -> Design -> Workshop switcher */}
        <div className="sm:hidden px-4 py-2 border-b border-line bg-paper flex items-center justify-between gap-2">
          <div
            className="flex items-center p-0.5 rounded-lg bg-surface border border-line text-xs font-bold w-full"
            role="navigation"
            aria-label="Flashing Suite Flow"
          >
            <span className="flex-1 min-h-11 inline-flex items-center justify-center text-center rounded-md bg-cobalt-tint text-cobalt">
              Assign
            </span>
            <button
              type="button"
              onClick={() => onOpenDrawingSuite(line, selectedProfile?.id || null)}
              className="flex-1 min-h-11 inline-flex items-center justify-center text-center rounded-md text-ink-2 hover:text-ink cursor-pointer"
            >
              Design
            </button>
            {suiteNav?.onGoWorkshop && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  suiteNav.onGoWorkshop?.(selectedProfile?.id || null);
                }}
                className="flex-1 min-h-11 inline-flex items-center justify-center text-center rounded-md text-ink-2 hover:text-ink cursor-pointer"
              >
                Workshop
              </button>
            )}
          </div>
        </div>

        {/* Purpose line */}
        <div
          data-testid="flashing-assignment-purpose"
          className="px-4 sm:px-5 py-2 border-b border-line bg-paper text-xs leading-snug text-ink-2"
        >
          <span className="font-semibold text-ink">Flashing assignment.</span> Picks the flashing
          profile for one roof line. Next: choose a profile, check the cut length, then assign it.
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {recommendation?.profile && (
            <div className="p-3.5 rounded-lg bg-success-tint border border-success/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="space-y-1 min-w-0">
                <div className="flex items-center gap-2 text-xs font-bold text-success">
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Recommended ({recommendation.confidence === 'high' ? 'High Match' : recommendation.confidence === 'medium' ? 'Good Match' : 'Fallback'}): {recommendation.profile.name}
                  </span>
                </div>
                <p className="text-xs text-ink-2 leading-relaxed">
                  {recommendation.reason} · Cut {recommendation.stickPlan.quantity} × {recommendation.stickPlan.pieceLengthLm} m ({recommendation.stickPlan.totalLinearMetres} lm)
                </p>
              </div>
              {selectedProfile?.id !== recommendation.profile.id && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={handleApplyRecommendation}
                  className="shrink-0"
                >
                  Use Recommended
                </Button>
              )}
            </div>
          )}

          {/* Primary CTA: Launch Flashing Drawing Suite */}
          <div className="p-3.5 rounded-lg bg-cobalt-tint border border-line-strong flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="text-xs font-extrabold text-ink">
                Need a custom bend profile for {line.label}?
              </div>
              <p className="text-xs text-ink-2">
                Sketch legs &amp; hems in the Flashing Drawing Suite and assign directly back to this roof line.
              </p>
            </div>
            <Button
              type="button"
              variant="primary"
              size="sm"
              onClick={() => onOpenDrawingSuite(line, null)}
              className="shrink-0"
            >
              <PenTool className="w-3.5 h-3.5" />
              <span>Draw New Flashing</span>
            </Button>
          </div>

          {/* Search Library Profiles */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <label
              htmlFor="flashing-assignment-search"
              className="text-xs font-bold uppercase tracking-wider text-muted"
            >
              Select From Flashing Library ({sortedProfiles.length})
            </label>
            <div className="relative w-full sm:w-64">
              <Search className="w-3.5 h-3.5 text-muted absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="flashing-assignment-search"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search barge, ridge, valley..."
                className="w-full min-h-11 bg-surface border border-line-strong focus:border-cobalt focus:ring-2 focus:ring-cobalt/30 rounded-lg pl-9 pr-3 py-2 text-base sm:text-xs text-ink placeholder:text-muted outline-none"
              />
            </div>
          </div>

          {/* Empty / failed library state */}
          {sortedProfiles.length === 0 && (
            <div className="rounded-xl border border-warning/30 bg-warning-tint p-3 text-xs text-ink-2">
              <span className="font-semibold text-warning">No flashing profiles match.</span>{' '}
              {searchQuery.trim()
                ? 'Clear the search, or draw a new flashing for this line.'
                : 'The library is empty. Draw a new flashing for this line, then it will appear here.'}
            </div>
          )}

          {/* Profiles Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {sortedProfiles.map((profile) => {
              const isSelected = selectedProfile?.id === profile.id;
              const isCategoryMatch =
                findMatchingCategoryRank(profile.category, line.suggestedCategory) === 0;
              const blankMm = Math.round(
                profile.developedBlankWidthMm ||
                  profile.developedLengthMm ||
                  profile.segments.reduce((sum, s) => sum + s.lengthMm, 0)
              );

              return (
                <div
                  key={profile.id}
                  onClick={() => setSelectedProfileId(profile.id)}
                  className={`rounded-lg border p-2.5 transition-all cursor-pointer flex flex-col gap-2 ${
                    isSelected
                      ? 'bg-cobalt-tint border-cobalt shadow-none'
                      : 'bg-surface border-line hover:border-line-strong'
                  }`}
                >
                  <div className="bg-white rounded-xl overflow-hidden">
                    <ProfileThumbnail profile={profile} />
                  </div>

                  <div className="space-y-1 flex-1">
                    <div className="flex items-start justify-between gap-1.5">
                      <div className="text-xs font-extrabold text-ink leading-snug line-clamp-2">
                        {profile.name}
                      </div>
                      {isSelected && (
                        <span className="w-5 h-5 rounded-md bg-cobalt text-white flex items-center justify-center shrink-0">
                          <Check className="w-3 h-3" />
                        </span>
                      )}
                    </div>
                    <div className="text-xs font-mono text-muted tabular-nums">
                      {blankMm} mm blank · {Math.max(0, (profile.segments?.length || 1) - 1)} bends
                      {isCategoryMatch ? ' · Match' : ''}
                    </div>
                  </div>

                  <div className="flex items-center justify-between gap-1 pt-1 border-t border-line">
                    <span className="text-xs text-muted truncate">
                      {profile.segments.length} legs · {profile.category || 'Custom'}
                    </span>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenDrawingSuite(line, profile.id);
                      }}
                      className={`${PHONE_TARGET} md:min-h-8 md:min-w-0 inline-flex items-center justify-center gap-1 rounded-lg px-2 text-xs font-bold text-cobalt hover:bg-cobalt-tint cursor-pointer shrink-0`}
                      title="Customize this profile in Flashing Drawing Suite"
                    >
                      <Pencil className="w-3 h-3" />
                      <span>Edit</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Stick Breakdown & Fabrication Spec */}
          {selectedProfile && (
            <div className="bg-paper border border-line rounded-lg p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-extrabold text-ink">
                  Order Cut Spec · {selectedProfile.name}
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs text-muted">Auto-split max stick:</span>
                  {[3.0, 4.0, 6.0].map((maxLen) => (
                    <button
                      key={maxLen}
                      type="button"
                      onClick={() => handleRecalcForStickCap(maxLen)}
                      className={`${PHONE_TARGET} md:min-h-8 md:min-w-0 px-2 rounded-lg bg-surface border border-line hover:bg-raised text-xs font-mono font-bold text-cobalt cursor-pointer`}
                    >
                      {maxLen.toFixed(0)} m
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div>
                  <label
                    htmlFor="flashing-stick-length"
                    className="text-xs font-bold uppercase text-muted block mb-1"
                  >
                    Stick Length (m)
                  </label>
                  <input
                    id="flashing-stick-length"
                    type="number"
                    min="0.5"
                    max="8.0"
                    step="0.05"
                    value={stickLengthM}
                    onChange={(e) => setStickLengthM(Math.max(0.2, Number(e.target.value)))}
                    className="w-full min-h-11 bg-surface border border-line-strong focus:border-cobalt focus:ring-2 focus:ring-cobalt/30 rounded-lg px-3 py-2 text-base sm:text-sm font-mono font-bold text-ink outline-none tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="flashing-quantity"
                    className="text-xs font-bold uppercase text-muted block mb-1"
                  >
                    Quantity (pcs)
                  </label>
                  <input
                    id="flashing-quantity"
                    type="number"
                    min="1"
                    max="200"
                    step="1"
                    value={quantity}
                    onChange={(e) => setQuantity(Math.max(1, Math.round(Number(e.target.value))))}
                    className="w-full min-h-11 bg-surface border border-line-strong focus:border-cobalt focus:ring-2 focus:ring-cobalt/30 rounded-lg px-3 py-2 text-base sm:text-sm font-mono font-bold text-ink outline-none tabular-nums"
                  />
                </div>

                <div>
                  <label
                    htmlFor="flashing-colour"
                    className="text-xs font-bold uppercase text-muted block mb-1"
                  >
                    Colour Finish
                  </label>
                  <input
                    id="flashing-colour"
                    type="text"
                    value={colorName}
                    onChange={(e) => setColorName(e.target.value)}
                    placeholder="e.g. FlaxPod"
                    className="w-full min-h-11 bg-surface border border-line-strong focus:border-cobalt focus:ring-2 focus:ring-cobalt/30 rounded-lg px-3 py-2 text-base sm:text-sm font-semibold text-ink outline-none"
                  />
                </div>

                <div className="min-h-11 bg-surface border border-line rounded-lg px-3 py-2 flex flex-col justify-center">
                  <span className="text-xs font-bold uppercase text-muted">
                    Total Order Run
                  </span>
                  <span className="text-sm font-mono font-extrabold text-success tabular-nums">
                    {totalLinearMetres.toFixed(2)} lm
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="flashing-notes"
                  className="text-xs font-bold uppercase text-muted block mb-1"
                >
                  End Mitres &amp; Fabrication Notes
                </label>
                <input
                  id="flashing-notes"
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="e.g. 45° Apex Mitre, Eaves Stop-End..."
                  className="w-full min-h-11 bg-surface border border-line-strong focus:border-cobalt focus:ring-2 focus:ring-cobalt/30 rounded-lg px-3 py-2 text-base sm:text-xs text-ink placeholder:text-muted outline-none"
                />
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-5 py-3 border-t border-line bg-surface flex flex-wrap items-center justify-between gap-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          {existingAssignment && onRemoveAssignment ? (
            <Button
              type="button"
              variant="danger"
              size="sm"
              onClick={() => {
                onRemoveAssignment(line.lineId);
                onClose();
              }}
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Unassign</span>
            </Button>
          ) : (
            <div className="hidden sm:block" />
          )}

          <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
            <Button type="button" variant="secondary" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={!selectedProfile}
              onClick={handleConfirm}
            >
              <Check className="w-4 h-4" />
              <span>Assign Flashing to {line.label}</span>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
