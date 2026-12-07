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
import { BENCH_BORDERS, BENCH_FOCUS_RING, BENCH_SURFACES, BENCH_TEXT } from '../../ui/tokens';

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
    <div className="flex-1 min-h-0 flex flex-col bg-[var(--bench-canvas)] overflow-hidden relative">
      {/* Compact Stream Header: Assign -> Design -> Workshop continuity */}
      <div
        className={`px-2 sm:px-3 py-1.5 ${BENCH_SURFACES.chrome} border-b ${BENCH_BORDERS.hairline} flex flex-wrap items-center justify-between gap-2 shrink-0 select-none`}
      >
        <div className="flex items-center gap-1">
          <motion.button
            type="button"
            {...getPressableProps(reduced)}
            onClick={() => onChangeMode('assign')}
            className={`min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 sm:px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors border ${BENCH_FOCUS_RING} ${
              mode === 'assign'
                ? 'bg-sky-600 border-sky-500 text-white'
                : `${BENCH_SURFACES.surface} text-slate-300 hover:text-white ${BENCH_BORDERS.hairline}`
            }`}
          >
            <Sliders className="w-3.5 h-3.5 shrink-0" />
            <span>Assign</span>
            {flashingConflicts.length > 0 && (
              <span className="font-mono text-[11px] font-bold px-1 rounded bg-rose-500/25 text-rose-200 tabular-nums">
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
            className={`min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 sm:px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors border ${BENCH_FOCUS_RING} ${
              mode === 'designer'
                ? 'bg-sky-600 border-sky-500 text-white'
                : `${BENCH_SURFACES.surface} text-slate-300 hover:text-white ${BENCH_BORDERS.hairline}`
            }`}
          >
            <PenTool className="w-3.5 h-3.5 shrink-0" />
            <span>Design</span>
          </motion.button>

          <motion.button
            type="button"
            {...getPressableProps(reduced)}
            onClick={() => onChangeMode('workshop')}
            className={`min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 sm:px-3 rounded-lg text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors border ${BENCH_FOCUS_RING} ${
              mode === 'workshop'
                ? 'bg-sky-600 border-sky-500 text-white'
                : `${BENCH_SURFACES.surface} text-slate-300 hover:text-white ${BENCH_BORDERS.hairline}`
            }`}
          >
            <ClipboardList className="w-3.5 h-3.5 shrink-0" />
            <span>Workshop</span>
          </motion.button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums">
          {selectedProfile && (
            <span className="hidden md:inline text-sky-300 truncate max-w-[200px]">
              Active: {selectedProfile.name}
            </span>
          )}
          {flashingConflicts.length > 0 && (
            <span className="text-rose-300 font-semibold">
              {flashingConflicts.length} conflict{flashingConflicts.length === 1 ? '' : 's'}
            </span>
          )}
          {structuralUnassignedCount > 0 && (
            <span className="text-amber-300 font-semibold">
              {structuralUnassignedCount} unassigned
            </span>
          )}
          <span className={`${BENCH_TEXT.secondary} hidden sm:inline`}>
            {flashingAssignments.length}/{assignableLines.length} edges · {totalLinearMetres.toFixed(1)} lm ·{' '}
            {customProfiles.length} custom
          </span>
        </div>
      </div>

      {notice && (
        <div className="px-3 py-1.5 bg-slate-900 border-b border-sky-500/40 text-xs text-sky-200 flex items-center gap-2 shrink-0">
          <CheckCircle2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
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
                className="rounded-xl border border-rose-500/45 bg-rose-950/20 p-3 space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-rose-200">
                    <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
                    <span>
                      {flashingConflicts.length} flashing override conflict
                      {flashingConflicts.length === 1 ? '' : 's'} requiring resolution
                    </span>
                  </div>
                  <span className="text-[11px] font-mono text-rose-300/80">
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
                            ? 'border-amber-500/40 bg-amber-950/20'
                            : 'border-rose-500/35 bg-[#0b101d]'
                        } p-2.5 flex flex-col lg:flex-row lg:items-center justify-between gap-2.5`}
                      >
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-semibold text-white">{c.lineLabel}</span>
                            <span className="font-mono text-[11px] text-rose-300">
                              {c.previousKind} → {c.currentKind}
                            </span>
                            {c.profileName && (
                              <span className="font-mono text-[11px] text-slate-300">
                                {c.profileName}
                                {c.productCode ? ` (${c.productCode})` : ''}
                              </span>
                            )}
                            {c.keptOverride && (
                              <span className="font-mono text-[11px] text-amber-300 font-semibold">
                                Kept override · Excl. BOM
                              </span>
                            )}
                          </div>
                          <p className="text-xs text-slate-300">{c.message}</p>
                        </div>

                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {line && (
                            <button
                              type="button"
                              onClick={() => handleConflictAction(c.lineId, 'rebuild_from_rule')}
                              className="min-h-[36px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Rebuild from rule</span>
                            </button>
                          )}
                          {line && (
                            <button
                              type="button"
                              onClick={() => handleOpenLineAssignModal(line)}
                              className="min-h-[36px] px-2.5 rounded-lg bg-sky-600/25 hover:bg-sky-600/40 border border-sky-500/45 text-sky-200 text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <Sliders className="w-3.5 h-3.5" />
                              <span>Reassign</span>
                            </button>
                          )}
                          {!c.keptOverride && (
                            <button
                              type="button"
                              onClick={() => handleConflictAction(c.lineId, 'keep_excluded')}
                              className="min-h-[36px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-amber-200 text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
                            >
                              <ShieldOff className="w-3.5 h-3.5" />
                              <span>Keep (excl. BOM)</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => handleConflictAction(c.lineId, 'remove')}
                            className="min-h-[36px] px-2.5 rounded-lg bg-rose-950/70 hover:bg-rose-900 border border-rose-700/60 text-rose-200 text-xs font-semibold flex items-center gap-1 cursor-pointer transition-colors"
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
                className={`rounded-xl border ${BENCH_BORDERS.hairline} ${BENCH_SURFACES.surface} p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}
              >
                <div className="space-y-1">
                  <div className="text-sm font-semibold text-white">No roof edges modeled yet</div>
                  <p className="text-xs text-slate-300">
                    Model roof geometry in Measure first to assign ridges, barges, valleys, and aprons—or design custom bench flashings directly.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {onOpenMeasure && (
                    <button
                      type="button"
                      onClick={onOpenMeasure}
                      className="min-h-[40px] px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                    >
                      <Compass className="w-3.5 h-3.5" />
                      <span>Open Measure</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onChangeMode('designer')}
                    className="min-h-[40px] px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <PenTool className="w-3.5 h-3.5" />
                    <span>Design Profile</span>
                  </button>
                </div>
              </div>
            ) : (
              <section
                aria-label="Roof edge flashing assignments"
                className={`rounded-xl border ${BENCH_BORDERS.hairline} ${BENCH_SURFACES.surface} overflow-hidden`}
              >
                <div
                  className={`px-3 py-2 border-b ${BENCH_BORDERS.subtle} flex flex-wrap items-center justify-between gap-2`}
                >
                  <div className="flex items-center gap-1 bg-slate-950/80 border border-slate-800 p-0.5 rounded-lg text-xs">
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
                            ? 'bg-slate-800 text-white font-semibold'
                            : 'text-slate-400 hover:text-white'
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
                        className="min-h-[34px] px-2.5 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/35 border border-emerald-500/45 text-emerald-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
                      >
                        <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Auto-assign from rules ({unassignedLines.length})</span>
                      </button>
                    )}
                  </div>
                </div>

                {filteredLines.length === 0 ? (
                  <div className="px-3 py-6 text-center text-xs text-slate-400">
                    No roof edges match this filter.
                  </div>
                ) : (
                  <div className="divide-y divide-slate-800/80">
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
                              ? 'bg-sky-950/35'
                              : conflict
                              ? 'bg-rose-950/15'
                              : 'hover:bg-slate-900/70'
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <span className="font-semibold text-white">{line.label}</span>
                              <span className="font-mono text-[11px] text-sky-300">
                                {getFlashingKindDisplayLabel(line.flashingKind)}
                              </span>
                              <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                                {line.trueSlopeLengthM.toFixed(2)} m
                              </span>
                              {line.pitchesDeg.length > 0 && (
                                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                                  {line.pitchesDeg.map((p) => `${p}°`).join('/')}
                                </span>
                              )}
                              {isOutOfScope && (
                                <span className="font-mono text-[11px] text-slate-500">
                                  Out of scope
                                </span>
                              )}
                            </div>

                            <div className="text-xs font-mono tabular-nums flex flex-wrap items-center gap-x-2 gap-y-0.5">
                              {conflict ? (
                                <span className="text-rose-300">
                                  Conflict: {conflict.profileName} ({conflict.previousKind} → {conflict.currentKind})
                                  {conflict.keptOverride ? ' · Kept (excl. BOM)' : ''}
                                </span>
                              ) : assigned ? (
                                <>
                                  <span className="text-emerald-300 font-semibold font-sans">
                                    {assigned.profileName}
                                  </span>
                                  {assigned.productCode && (
                                    <span className="text-slate-400">{assigned.productCode}</span>
                                  )}
                                  <span className="text-slate-400">
                                    {assigned.quantity}× {assigned.pieceLengthLm.toFixed(2)}m ={' '}
                                    {assigned.totalLinearMetres.toFixed(2)} lm
                                  </span>
                                  <span className="text-slate-500">
                                    ({assigned.source === 'rule' ? 'Rule' : 'Manual'})
                                  </span>
                                </>
                              ) : (
                                <span className="text-amber-300 font-sans">Unassigned edge</span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleOpenLineAssignModal(line)}
                              className="min-h-[34px] px-2.5 rounded-lg bg-sky-600/20 hover:bg-sky-600/35 border border-sky-500/45 text-sky-200 text-xs font-semibold cursor-pointer transition-colors"
                            >
                              {assigned ? 'Edit Rule' : 'Assign'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleOpenLineInDesigner(line, profileForActions)}
                              className="min-h-[34px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold cursor-pointer transition-colors"
                            >
                              Design
                            </button>
                            {profileForActions && (
                              <button
                                type="button"
                                onClick={() => handleOpenLineInWorkshop(profileForActions, line.lineId)}
                                className="min-h-[34px] px-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-semibold cursor-pointer transition-colors"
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
              className={`rounded-xl border ${BENCH_BORDERS.hairline} ${BENCH_SURFACES.surface} p-3 space-y-2`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-white">
                  Project Profiles ({customProfiles.length})
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setDesignerAssignLine(null);
                    onChangeMode('designer');
                  }}
                  className="text-xs font-semibold text-sky-300 hover:text-sky-200 cursor-pointer"
                >
                  + Design new profile
                </button>
              </div>
              {customProfiles.length === 0 ? (
                <p className="text-xs text-slate-400">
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
                            ? 'bg-sky-950/35 border-sky-500/60'
                            : 'bg-slate-950/70 border-slate-800'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">{prof.name}</div>
                          <div className="text-[11px] font-mono text-slate-400 tabular-nums">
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
                            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 font-medium cursor-pointer"
                          >
                            Design
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenLineInWorkshop(prof.id)}
                            className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 font-medium cursor-pointer"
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
              suiteNav={{
                onGoAssign: () => {
                  setDesignerAssignLine(null);
                  onChangeMode('assign');
                },
                onGoWorkshop: (pid) => {
                  if (pid !== undefined) onSelectFlashingId(pid);
                  setDesignerAssignLine(null);
                  onChangeMode('workshop');
                }
              }}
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
              theme="dark"
              roofAssignments={flashingAssignments}
              initialProfileId={selectedFlashingId}
              suiteNav={{
                onGoAssign: () => onChangeMode('assign'),
                onGoDesign: (pid) => {
                  if (pid !== undefined) onSelectFlashingId(pid);
                  setDesignerAssignLine(null);
                  onChangeMode('designer');
                }
              }}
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
        suiteNav={{
          onGoWorkshop: (pid) => {
            setModalLineId(null);
            handleOpenLineInWorkshop(pid || null, modalLine?.lineId || null);
          }
        }}
      />
    </div>
  );
};
