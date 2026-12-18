import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Compass,
  PenTool,
  RotateCcw,
  ShieldOff,
  Sliders,
  Sparkles,
  Trash2
} from 'lucide-react';
import { FlashingProfile, Project } from '../../types/crm';
import {
  AssignableRoofLine,
  ExactRoofModelSnapshot,
  FlashingRebuildConflict,
  RoofFlashingAssignment
} from '../../types/exactRoofing';
import { FlashingDesigner } from '../FlashingDesigner';
import { FlashingWorkshop } from '../FlashingWorkshop';
import { FlashingAssignmentModal } from '../exactroofing/FlashingAssignmentModal';
import { getFlashingKindDisplayLabel } from '../../utils/exactRoofingFlashingBridge';
import { saveProfileToSharedFlashingLibrary } from '../../utils/exactRoofingFlashingBridge';
import {
  applyFlashingAssignmentOnProject,
  autoAssignStructuralFlashingsOnProject,
  createAssignmentFromProfileAndLine,
  getMergedProjectFlashingLibrary,
  getProjectAssignableLines,
  getProjectFlashingRuleContext,
  removeFlashingAssignmentOnProject,
  resolveFlashingConflictOnProject
} from '../../utils/flashingConflictActions';
import { getPressableProps } from '../../ui/motion';
import { UI_FOCUS_RING } from '../../ui/tokens';

export type FlashingStreamMode = 'assign' | 'designer' | 'workshop';

interface Props {
  project: Project;
  projects: Project[];
  activeMemberName: string;
  mode: FlashingStreamMode;
  onChangeMode: (mode: FlashingStreamMode) => void;
  selectedFlashingId: string | null;
  onSelectFlashingId: (profileId: string | null) => void;
  selectedLineId?: string | null;
  onSelectLineId?: (lineId: string | null) => void;
  onUpdateProject: (updated: Project) => void;
  onSaveToLibrary: (profile: FlashingProfile) => 'saved' | 'duplicate' | 'storage-error';
  onOpenMeasure?: () => void;
}

type AssignFilter = 'all' | 'unassigned' | 'conflicts';

export const FlashingsStreamShell: React.FC<Props> = ({
  project,
  projects,
  activeMemberName,
  mode,
  onChangeMode,
  selectedFlashingId,
  onSelectFlashingId,
  selectedLineId: controlledLineId,
  onSelectLineId,
  onUpdateProject,
  onSaveToLibrary,
  onOpenMeasure
}) => {
  const reduced = useReducedMotion();
  const [workshopView, setWorkshopView] = useState<'orders' | 'library'>('orders');
  const [assignFilter, setAssignFilter] = useState<AssignFilter>('all');
  const [modalLineId, setModalLineId] = useState<string | null>(null);
  const [designerAssignLine, setDesignerAssignLine] = useState<AssignableRoofLine | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    window.setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const model = project.roofPlanModel as ExactRoofModelSnapshot | undefined;
  const assignableLines = useMemo(() => getProjectAssignableLines(project), [project]);
  const flashingAssignments: RoofFlashingAssignment[] = useMemo(
    () => (Array.isArray(model?.flashingAssignments) ? model!.flashingAssignments! : []),
    [model]
  );
  const flashingConflicts: FlashingRebuildConflict[] = useMemo(
    () => (Array.isArray(model?.flashingConflicts) ? model!.flashingConflicts! : []),
    [model]
  );
  const outOfScopeSet = useMemo(
    () => new Set(Array.isArray(model?.outOfScopeLineIds) ? model!.outOfScopeLineIds! : []),
    [model]
  );
  const libraryProfiles = useMemo(() => getMergedProjectFlashingLibrary(project), [project]);
  const ruleContext = useMemo(() => getProjectFlashingRuleContext(project), [project]);
  const customProfiles = project.flashingProfiles || [];

  const assignmentByLineId = useMemo(() => {
    const map = new Map<string, RoofFlashingAssignment>();
    flashingAssignments.forEach((a) => map.set(a.lineId, a));
    return map;
  }, [flashingAssignments]);

  const conflictByLineId = useMemo(() => {
    const map = new Map<string, FlashingRebuildConflict>();
    flashingConflicts.forEach((c) => map.set(c.lineId, c));
    return map;
  }, [flashingConflicts]);

  const activeLineId = modalLineId ?? controlledLineId ?? null;
  const modalLine = useMemo(
    () => (modalLineId ? assignableLines.find((l) => l.lineId === modalLineId) || null : null),
    [assignableLines, modalLineId]
  );

  const unassignedLines = useMemo(
    () =>
      assignableLines.filter(
        (l) => !outOfScopeSet.has(l.lineId) && !assignmentByLineId.has(l.lineId) && !conflictByLineId.has(l.lineId)
      ),
    [assignableLines, outOfScopeSet, assignmentByLineId, conflictByLineId]
  );

  const structuralUnassignedCount = useMemo(
    () =>
      unassignedLines.filter((l) =>
        ['ridge', 'hip', 'valley', 'barge', 'apron', 'parapet'].includes(l.flashingKind)
      ).length,
    [unassignedLines]
  );

  const filteredLines = useMemo(() => {
    if (assignFilter === 'conflicts') {
      return assignableLines.filter((l) => conflictByLineId.has(l.lineId));
    }
    if (assignFilter === 'unassigned') {
      return unassignedLines;
    }
    return assignableLines;
  }, [assignableLines, assignFilter, conflictByLineId, unassignedLines]);

  const handleOpenLineAssignModal = (line: AssignableRoofLine) => {
    const existing = assignmentByLineId.get(line.lineId) || conflictByLineId.get(line.lineId)?.assignment;
    if (existing?.profileId) onSelectFlashingId(existing.profileId);
    onSelectLineId?.(line.lineId);
    setModalLineId(line.lineId);
  };

  const handleOpenLineInDesigner = (line: AssignableRoofLine, seedProfileId?: string | null) => {
    const existing = assignmentByLineId.get(line.lineId) || conflictByLineId.get(line.lineId)?.assignment;
    const nextProfileId = seedProfileId !== undefined ? seedProfileId : existing?.profileId || selectedFlashingId;
    if (nextProfileId !== undefined) onSelectFlashingId(nextProfileId);
    onSelectLineId?.(line.lineId);
    setDesignerAssignLine(line);
    setModalLineId(null);
    onChangeMode('designer');
  };

  const handleOpenLineInWorkshop = (profileId?: string | null, lineId?: string | null) => {
    if (profileId) onSelectFlashingId(profileId);
    if (lineId) onSelectLineId?.(lineId);
    onChangeMode('workshop');
  };

  const handleConflictAction = (
    lineId: string,
    action: 'keep_excluded' | 'rebuild_from_rule' | 'remove'
  ) => {
    const res = resolveFlashingConflictOnProject(project, lineId, action, activeMemberName);
    if (res.ok) {
      onUpdateProject(res.project);
    }
    flashNotice(res.message);
  };

  const handleAutoAssignStructural = () => {
    const res = autoAssignStructuralFlashingsOnProject(project, activeMemberName);
    if (res.ok && res.project !== project) {
      onUpdateProject(res.project);
    }
    flashNotice(res.message);
  };

  const handleSaveModalAssignment = (assignment: RoofFlashingAssignment) => {
    const res = applyFlashingAssignmentOnProject(project, assignment, activeMemberName);
    onSelectFlashingId(assignment.profileId);
    onSelectLineId?.(assignment.lineId);
    if (res.ok) onUpdateProject(res.project);
    flashNotice(res.message);
  };

  const handleRemoveModalAssignment = (lineId: string) => {
    const res = removeFlashingAssignmentOnProject(project, lineId, activeMemberName);
    if (res.ok) onUpdateProject(res.project);
    flashNotice(res.message);
  };

  const handleAssignFromDesigner = (profile: FlashingProfile) => {
    saveProfileToSharedFlashingLibrary(profile);
    onSaveToLibrary(profile);

    const existingProjProfiles = project.flashingProfiles || [];
    const nextProjProfiles = existingProjProfiles.some((p) => p.id === profile.id)
      ? existingProjProfiles.map((p) => (p.id === profile.id ? profile : p))
      : [profile, ...existingProjProfiles];
    const projectWithProfile: Project = { ...project, flashingProfiles: nextProjProfiles };

    onSelectFlashingId(profile.id);
    if (!designerAssignLine) {
      onUpdateProject(projectWithProfile);
      flashNotice(`Saved "${profile.name}" to project`);
      return;
    }

    const assignment = createAssignmentFromProfileAndLine(
      projectWithProfile,
      designerAssignLine,
      profile
    );
    const res = applyFlashingAssignmentOnProject(projectWithProfile, assignment, activeMemberName);
    onUpdateProject(res.project);
    setDesignerAssignLine(null);
    flashNotice(res.message);
    onChangeMode('assign');
  };

  const totalLinearMetres = useMemo(
    () =>
      flashingAssignments.reduce(
        (sum, a) => sum + (Number.isFinite(a.totalLinearMetres) ? a.totalLinearMetres : 0),
        0
      ),
    [flashingAssignments]
  );

  const selectedProfile = useMemo(
    () => libraryProfiles.find((p) => p.id === selectedFlashingId) || null,
    [libraryProfiles, selectedFlashingId]
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-paper overflow-hidden relative">
      {/* Compact Stream Header: Assign -> Design -> Workshop continuity */}
      <div
        className={`px-2 sm:px-3 py-1.5 bg-surface border-b border-line flex flex-wrap items-center justify-between gap-2 shrink-0 select-none`}
      >
        <div className="flex items-center gap-1">
          <motion.button
            type="button"
            {...getPressableProps(reduced)}
            onClick={() => onChangeMode('assign')}
            className={`min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 sm:px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors border ${UI_FOCUS_RING} ${
              mode === 'assign'
                ? 'bg-cobalt border-cobalt text-white'
                : `bg-surface text-ink-2 hover:text-ink border-line`
            }`}
          >
            <Sliders className="w-3.5 h-3.5 shrink-0" />
            <span>Assign</span>
            {flashingConflicts.length > 0 && (
              <span className="font-mono text-[11px] font-bold px-1 rounded bg-danger-tint text-danger tabular-nums">
                {flashingConflicts.length}
              </span>
            )}
          </motion.button>

          <motion.button
            type="button"
            {...getPressableProps(reduced)}
            onClick={() => {
              onChangeMode('designer');
            }}
            className={`min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 sm:px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors border ${UI_FOCUS_RING} ${
              mode === 'designer'
                ? 'bg-cobalt border-cobalt text-white'
                : `bg-surface text-ink-2 hover:text-ink border-line`
            }`}
          >
            <PenTool className="w-3.5 h-3.5 shrink-0" />
            <span>Design</span>
          </motion.button>

          <motion.button
            type="button"
            {...getPressableProps(reduced)}
            onClick={() => onChangeMode('workshop')}
            className={`min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 sm:px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors border ${UI_FOCUS_RING} ${
              mode === 'workshop'
                ? 'bg-cobalt border-cobalt text-white'
                : `bg-surface text-ink-2 hover:text-ink border-line`
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5 shrink-0" />
            <span>Workshop</span>
          </motion.button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
          {selectedProfile && (
            <span className="hidden md:inline text-cobalt truncate max-w-[200px]">
              Active: {selectedProfile.name}
            </span>
          )}
          {flashingConflicts.length > 0 && (
            <span className="text-danger font-semibold">
              {flashingConflicts.length} conflict{flashingConflicts.length === 1 ? '' : 's'}
            </span>
          )}
          {structuralUnassignedCount > 0 && (
            <span className="text-warning font-semibold">
              {structuralUnassignedCount} unassigned
            </span>
          )}
          <span className={`text-ink-2 hidden sm:inline`}>
            {flashingAssignments.length}/{assignableLines.length} edges · {totalLinearMetres.toFixed(1)} lm ·{' '}
            {customProfiles.length} custom
          </span>
        </div>
      </div>

      {notice && (
        <div className="px-3 py-1.5 bg-surface border-b border-line-strong text-xs text-cobalt flex items-center gap-2 shrink-0">
          <CheckCircle2 className="w-3.5 h-3.5 text-cobalt shrink-0" />
          <span className="truncate">{notice}</span>
        </div>
      )}

      {/* Nested Mode Body */}
      <div className="flex-1 min-h-0 overflow-hidden flex flex-col">
        {mode === 'assign' && (
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5 sm:p-4 space-y-3">
            {/* Conflict Resolution Deck (rebuilt/stale overrides from geometry edits) */}
            {flashingConflicts.length > 0 && (
              <section
                aria-label="Flashing rebuild conflicts"
                className="rounded-xl border border-danger/30 bg-danger-tint p-3 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-danger">
                    <AlertTriangle className="w-4 h-4 text-danger shrink-0" />
                    <span>
                      {flashingConflicts.length} flashing override conflict
                      {flashingConflicts.length === 1 ? '' : 's'} requiring resolution
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-danger">
                    Conflicted overrides stay excluded from BOM until resolved
                  </span>
                </div>

                <div className="space-y-2">
                  {flashingConflicts.map((c) => {
                    const line = assignableLines.find((l) => l.lineId === c.lineId) || null;
                    return (
                      <div
                        key={c.id}
                        className={`rounded-lg border ${
                          c.keptOverride
                            ? 'border-warning/30 bg-warning-tint'
                            : 'border-danger/30 bg-surface'
                        } p-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-semibold text-ink">{c.lineLabel}</span>
                            <span className="font-mono text-[11px] text-danger">
                              {c.previousKind} → {c.currentKind}
                            </span>
                            {c.profileName && (
                              <span className="font-mono text-[11px] text-ink-2">
                                {c.profileName}
                                {c.productCode ? ` (${c.productCode})` : ''}
                              </span>
                            )}
                            {c.keptOverride && (
                              <span className="font-mono text-[11px] text-warning font-semibold">
                                Kept override · Excl. BOM
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-ink-2">{c.message}</p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {line && (
                            <button
                              type="button"
                              onClick={() => handleConflictAction(c.lineId, 'rebuild_from_rule')}
                              className="min-h-[36px] px-2.5 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Rebuild from rule</span>
                            </button>
                          )}
                          {line && (
                            <button
                              type="button"
                              onClick={() => handleOpenLineAssignModal(line)}
                              className="min-h-[36px] px-2.5 rounded-lg bg-cobalt-tint hover:bg-cobalt-tint border border-line-strong text-cobalt text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <Sliders className="w-3.5 h-3.5" />
                              <span>Reassign</span>
                            </button>
                          )}
                          {!c.keptOverride && (
                            <button
                              type="button"
                              onClick={() => handleConflictAction(c.lineId, 'keep_excluded')}
                              className="min-h-[36px] px-2.5 rounded-lg bg-raised hover:bg-sunken border border-line text-warning text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <ShieldOff className="w-3.5 h-3.5" />
                              <span>Keep (excl. BOM)</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleConflictAction(c.lineId, 'remove')}
                            className="min-h-[36px] px-2.5 rounded-lg bg-danger-tint hover:bg-danger-tint border border-danger/30 text-danger text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>Remove</span>
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Roof Edge Assignments Instrument */}
            {assignableLines.length === 0 ? (
              <div
                className={`rounded-xl border border-line bg-surface p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
              >
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-ink">No roof edges modeled yet</div>
                  <p className="text-xs text-ink-2">
                    Model roof geometry in Measure first to assign ridges, barges, valleys, and aprons—or design custom bench flashings directly.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {onOpenMeasure && (
                    <button
                      type="button"
                      onClick={onOpenMeasure}
                      className="min-h-[40px] px-3 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Compass className="w-3.5 h-3.5" />
                      <span>Open Measure</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onChangeMode('designer')}
                    className="min-h-[40px] px-3 rounded-lg bg-raised hover:bg-sunken border border-line text-ink text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <PenTool className="w-3.5 h-3.5" />
                    <span>Design Profile</span>
                  </button>
                </div>
              </div>
            ) : (
              <section
                aria-label="Roof edge flashing assignments"
                className={`rounded-xl border border-line bg-surface overflow-hidden`}
              >
                <div
                  className={`px-3 py-2 border-b border-line flex flex-wrap items-center justify-between gap-2`}
                >
                  <div className="flex items-center gap-1 bg-paper border border-line p-0.5 rounded-lg text-xs">
                    {(
                      [
                        { id: 'all' as const, label: `All (${assignableLines.length})` },
                        { id: 'unassigned' as const, label: `Unassigned (${unassignedLines.length})` },
                        { id: 'conflicts' as const, label: `Conflicts (${flashingConflicts.length})` }
                      ]
                    ).map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => setAssignFilter(f.id)}
                        className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                          assignFilter === f.id
                            ? 'bg-raised text-ink font-semibold'
                            : 'text-muted hover:text-ink'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    {unassignedLines.length > 0 && (
                      <button
                        type="button"
                        onClick={handleAutoAssignStructural}
                        className="min-h-[34px] px-2.5 rounded-lg bg-success-tint hover:bg-success-tint border border-success/30 text-success text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-success" />
                        <span>Auto-assign from rules ({unassignedLines.length})</span>
                      </button>
                    )}
                  </div>
                </div>

                {filteredLines.length === 0 ? (
                  <div className="px-3 py-6 text-center text-xs text-muted">
                    No roof edges match this filter.
                  </div>
                ) : (
                  <div className="divide-y divide-line">
                    {filteredLines.map((line) => {
                      const assigned = assignmentByLineId.get(line.lineId);
                      const conflict = conflictByLineId.get(line.lineId);
                      const isOutOfScope = outOfScopeSet.has(line.lineId);
                      const isLineSelected = activeLineId === line.lineId;
                      const profileForActions =
                        assigned?.profileId || conflict?.profileId || null;

                      return (
                        <div
                          key={line.lineId}
                          className={`px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 transition-colors ${
                            isLineSelected
                              ? 'bg-cobalt-tint'
                              : conflict
                              ? 'bg-danger-tint'
                              : 'hover:bg-raised'
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-semibold text-ink">{line.label}</span>
                              <span className="font-mono text-[11px] text-cobalt">
                                {getFlashingKindDisplayLabel(line.flashingKind)}
                              </span>
                              <span className="font-mono text-[11px] text-ink-2 tabular-nums">
                                {line.trueSlopeLengthM.toFixed(2)} m
                              </span>
                              {line.pitchesDeg.length > 0 && (
                                <span className="font-mono text-[11px] text-muted tabular-nums">
                                  {line.pitchesDeg.map((p) => `${p}°`).join('/')}
                                </span>
                              )}
                              {isOutOfScope && (
                                <span className="font-mono text-[11px] text-muted">
                                  Out of scope
                                </span>
                              )}
                            </div>

                            <div className="text-xs font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              {conflict ? (
                                <span className="text-danger">
                                  Conflict: {conflict.profileName} ({conflict.previousKind} → {conflict.currentKind})
                                  {conflict.keptOverride ? ' · Kept (excl. BOM)' : ''}
                                </span>
                              ) : assigned ? (
                                <>
                                  <span className="text-success font-semibold font-sans">
                                    {assigned.profileName}
                                  </span>
                                  {assigned.productCode && (
                                    <span className="text-muted">{assigned.productCode}</span>
                                  )}
                                  <span className="text-muted">
                                    {assigned.quantity}× {assigned.pieceLengthLm.toFixed(2)}m ={' '}
                                    {assigned.totalLinearMetres.toFixed(2)} lm
                                  </span>
                                  <span className="text-muted">
                                    ({assigned.source === 'rule' ? 'Rule' : 'Manual'})
                                  </span>
                                </>
                              ) : (
                                <span className="text-warning font-sans">Unassigned edge</span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleOpenLineAssignModal(line)}
                              className="min-h-[34px] px-2.5 rounded-lg bg-cobalt-tint hover:bg-cobalt-tint border border-line-strong text-cobalt text-xs font-semibold cursor-pointer transition-colors"
                            >
                              {assigned ? 'Edit Rule' : 'Assign'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenLineInDesigner(line, profileForActions)}
                              className="min-h-[34px] px-2.5 rounded-lg bg-raised hover:bg-sunken border border-line text-ink text-xs font-semibold cursor-pointer transition-colors"
                            >
                              Design
                            </button>
                            {profileForActions && (
                              <button
                                type="button"
                                onClick={() => handleOpenLineInWorkshop(profileForActions, line.lineId)}
                                className="min-h-[34px] px-2.5 rounded-lg bg-raised hover:bg-sunken border border-line text-ink text-xs font-semibold cursor-pointer transition-colors"
                              >
                                Workshop
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* Custom Job Flashing Profiles Strip */}
            <section
              aria-label="Job custom flashing profiles"
              className={`rounded-xl border border-line bg-surface p-3 space-y-2`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-ink">
                  Project Profiles ({customProfiles.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setDesignerAssignLine(null);
                    onChangeMode('designer');
                  }}
                  className="text-xs font-semibold text-cobalt hover:text-cobalt cursor-pointer"
                >
                  + Design new profile
                </button>
              </div>
              {customProfiles.length === 0 ? (
                <p className="text-xs text-muted">
                  No custom job flashing profiles saved yet. Open Design to draw or customize any E2/AS1 preset.
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {customProfiles.map((prof) => {
                    const isSelected = prof.id === selectedFlashingId;
                    return (
                      <div
                        key={prof.id}
                        className={`rounded-lg border p-2.5 flex items-center justify-between gap-2 ${
                          isSelected
                            ? 'bg-cobalt-tint border-line-strong'
                            : 'bg-paper border-line'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-ink truncate">{prof.name}</div>
                          <div className="text-[11px] font-mono text-muted tabular-nums">
                            {prof.segments.length} legs · {prof.developedBlankWidthMm || prof.developedLengthMm || 0}mm blank
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setDesignerAssignLine(null);
                              onSelectFlashingId(prof.id);
                              onChangeMode('designer');
                            }}
                            className="px-2 py-1 rounded bg-raised hover:bg-sunken text-xs text-ink font-medium cursor-pointer"
                          >
                            Design
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenLineInWorkshop(prof.id)}
                            className="px-2 py-1 rounded bg-raised hover:bg-sunken text-xs text-ink font-medium cursor-pointer"
                          >
                            Cut List
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {mode === 'designer' && (
          <div className="flex-1 min-h-0 p-0 sm:p-1.5 overflow-hidden flex flex-col">
            <FlashingDesigner
              embedded
              project={project}
              activeMemberName={activeMemberName}
              initialProfileId={selectedFlashingId}
              onSelectProfileId={onSelectFlashingId}
              onUpdateProject={onUpdateProject}
              onSaveToLibrary={onSaveToLibrary}
              assignmentContext={
                designerAssignLine
                  ? {
                      lineLabel: designerAssignLine.label,
                      flashingKindLabel: getFlashingKindDisplayLabel(designerAssignLine.flashingKind),
                      trueSlopeLengthM: designerAssignLine.trueSlopeLengthM,
                      defaultCategory: designerAssignLine.suggestedCategory,
                      defaultName: `${designerAssignLine.label} Flashing`
                    }
                  : undefined
              }
              onAssignProfile={handleAssignFromDesigner}
              onClose={() => {
                setDesignerAssignLine(null);
                onChangeMode('workshop');
              }}
            />
          </div>
        )}

        {mode === 'workshop' && (
          <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 sm:p-4">
            <FlashingWorkshop
              view={workshopView}
              onChangeView={setWorkshopView}
              projects={projects}
              activeMemberName={activeMemberName}
              project={project}
              roofAssignments={flashingAssignments}
              initialProfileId={selectedFlashingId}
              onUpdateProject={onUpdateProject}
            />
          </div>
        )}
      </div>

      {/* Edge Flashing Rule / Library Assignment Modal */}
      <FlashingAssignmentModal
        isOpen={Boolean(modalLine)}
        line={modalLine}
        existingAssignment={modalLine ? assignmentByLineId.get(modalLine.lineId) : undefined}
        libraryProfiles={libraryProfiles}
        project={project}
        flashingRuleSet={model?.appliedRulesSnapshot}
        flashingRuleContext={ruleContext}
        onClose={() => setModalLineId(null)}
        onOpenDrawingSuite={(line, seedProfileId) => handleOpenLineInDesigner(line, seedProfileId)}
        onSaveAssignment={handleSaveModalAssignment}
        onRemoveAssignment={handleRemoveModalAssignment}
      />
    </div>
  );
};
