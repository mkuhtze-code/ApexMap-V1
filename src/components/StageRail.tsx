import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  AlertTriangle,
  ChevronLeft,
  Clock,
  Cloud,
  ExternalLink,
  FolderKanban,
  MoreHorizontal,
  Search,
  Settings,
  ShieldAlert,
  UserCheck,
  UserCircle
} from 'lucide-react';
import { Project, Quote } from '../types/crm';
import {
  ActiveToolId,
  JOB_STAGES,
  JobStageId,
  JobSummaryStats
} from '../utils/jobStages';
import { JobSignal } from '../ops/signals';
import { formatNZD } from '../utils/formatters';
import { useAuth } from '../contexts/AuthContext';
import { ROLE_LABELS } from '../lib/authority';
import { JobPickerPopover } from './JobPickerPopover';
import { getPressableProps, jobPickerVariants } from '../ui/motion';
import {
  BENCH_BORDERS,
  BENCH_FOCUS_RING,
  BENCH_SAFE_AREA,
  BENCH_SURFACES,
  BENCH_TEXT
} from '../ui/tokens';

interface Props {
  project: Project;
  projects: Project[];
  quotes: Quote[];
  activeStage: ActiveToolId;
  stats: JobSummaryStats;
  jobSignal?: JobSignal;
  recentProjectIds?: string[];
  jobPickerOpenSignal?: number;
  onSelectStage: (stageId: JobStageId) => void;
  onSelectJob: (projectId: string) => void;
  onBackToOperation?: () => void;
  onQuickNewJob: () => void;
  onPrimaryCta: () => void;
  onOpenCommandPalette: () => void;
  onOpenClientPortal: () => void;
  onOpenAllJobs: () => void;
  onOpenSettings?: () => void;
  onOpenAccount?: () => void;
  onOpenLogTime: () => void;
  onOpenOneDrive: () => void;
  onOpenSiteApprovals: () => void;
  onSwitchPersona: () => void;
  pendingApprovalsCount?: number;
}

export const StageRail: React.FC<Props> = ({
  project,
  projects,
  quotes,
  activeStage,
  stats,
  jobSignal,
  recentProjectIds = [],
  jobPickerOpenSignal = 0,
  onSelectStage,
  onSelectJob,
  onBackToOperation,
  onQuickNewJob,
  onPrimaryCta,
  onOpenCommandPalette,
  onOpenClientPortal,
  onOpenAllJobs,
  onOpenSettings,
  onOpenAccount,
  onOpenLogTime,
  onOpenOneDrive,
  onOpenSiteApprovals,
  onSwitchPersona,
  pendingApprovalsCount = 0
}) => {
  const { activeRole, profile } = useAuth();
  const reduced = useReducedMotion();
  const [moreOpen, setMoreOpen] = useState(false);
  const moreRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!moreOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [moreOpen]);

  const currentToolMeta =
    JOB_STAGES.find((s) => s.id === activeStage) || JOB_STAGES[0];
  const displayName = profile?.full_name || ROLE_LABELS[activeRole];
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join('') || 'AR';

  return (
    <header className={`${BENCH_SURFACES.chrome} border-b ${BENCH_BORDERS.hairline} ${BENCH_TEXT.primary} ${BENCH_SAFE_AREA.top} shrink-0 z-30 select-none`}>
      <div className="px-2 sm:px-3.5 min-h-[52px] sm:min-h-0 sm:h-11 py-1 sm:py-0 flex items-center justify-between gap-1.5 sm:gap-2">
        {/* Left: Back to Operation | Address-First Job Chip | Stage + Live Telemetry */}
        <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1">
          <button
            type="button"
            onClick={onBackToOperation || onOpenAllJobs}
            className={`min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-8 px-1.5 sm:px-2.5 rounded-lg ${BENCH_SURFACES.surface} hover:bg-slate-800 border ${BENCH_BORDERS.hairline} flex items-center justify-center gap-1 shrink-0 cursor-pointer transition-colors text-slate-200 hover:text-white ${BENCH_FOCUS_RING}`}
            title="Collapse to Ops Field"
            aria-label="Collapse to Ops Field"
          >
            <ChevronLeft className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-sky-400 shrink-0" />
            <Activity className="w-3.5 h-3.5 text-sky-400 hidden sm:inline shrink-0" />
            <span className="hidden md:inline text-xs font-medium whitespace-nowrap">
              Ops Field
            </span>
          </button>

          <JobPickerPopover
            activeProject={project}
            projects={projects}
            quotes={quotes}
            recentProjectIds={recentProjectIds}
            conflictCount={
              jobSignal
                ? jobSignal.geometryConflictCount +
                  jobSignal.flashingConflictCount +
                  jobSignal.completenessBlockerCount
                : stats.conflicts.length
            }
            externalOpenSignal={jobPickerOpenSignal}
            onSelectJob={onSelectJob}
            onQuickNewJob={onQuickNewJob}
          />

          <span className="text-xs font-semibold text-sky-300 whitespace-nowrap shrink-0 hidden sm:inline">
            / {currentToolMeta.toolLabel}
          </span>

          {/* Scannable Unboxed Roof Spec Telemetry */}
          <div className={`hidden xl:flex items-center gap-1.5 text-[11px] ${BENCH_TEXT.muted} ${BENCH_TEXT.numeric} whitespace-nowrap truncate`}>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className={BENCH_TEXT.secondary}>{stats.compliance.spec.displayName}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>{project.colorName}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>{project.windZone}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="text-white font-semibold">{stats.totalAreaM2}m²</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>{stats.pitchDeg}°</span>
          </div>
        </div>

        {/* Right: Stage Status | Conflict | Value | Search | Sticky CTA | Account (sm+) | Actions */}
        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          {/* Light Non-Blocking Status Segments (click jumps without gates) */}
          <div
            className={`hidden md:flex items-center gap-1 px-2 py-1 rounded-md ${BENCH_SURFACES.surface} border ${BENCH_BORDERS.subtle}`}
            aria-label="Job workflow indicators"
          >
            {JOB_STAGES.map((st) => {
              const entry = stats.stageStatuses[st.id];
              const isCurrent = activeStage === st.id;
              const barColor =
                entry?.state === 'attention'
                  ? 'bg-amber-400'
                  : entry?.state === 'complete'
                  ? 'bg-emerald-400'
                  : entry?.state === 'in_progress'
                  ? 'bg-sky-400'
                  : 'bg-slate-600';

              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onSelectStage(st.id)}
                  title={`${st.toolLabel}${entry?.badgeText ? ` · ${entry.badgeText}` : ''}`}
                  className={`h-1.5 rounded-xs transition-all cursor-pointer ${
                    isCurrent ? 'w-4 ring-1 ring-white/80' : 'w-2 opacity-75 hover:opacity-100'
                  } ${barColor}`}
                />
              );
            })}
          </div>

          {/* Clickable Geometry Conflict Chip (navigates to Measure canvas) */}
          {stats.conflicts.length > 0 && (
            <motion.button
              type="button"
              {...getPressableProps(reduced)}
              onClick={() => onSelectStage('measure_model')}
              title={stats.conflicts.join(' | ')}
              className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-8 px-2 rounded-lg bg-amber-500/18 hover:bg-amber-500/28 border border-amber-400/50 text-amber-200 text-xs sm:text-[11px] font-semibold flex items-center justify-center gap-1 cursor-pointer whitespace-nowrap shrink-0 tabular-nums"
            >
              <AlertTriangle className="w-4 h-4 sm:w-3.5 sm:h-3.5 shrink-0" />
              <span className="sm:hidden text-[11px] font-mono">{stats.conflicts.length}</span>
              <span className="hidden lg:inline">
                {stats.conflicts.length} Conflict{stats.conflicts.length > 1 ? 's' : ''}
              </span>
            </motion.button>
          )}

          {/* Contract Value Readout */}
          {stats.contractTotalNZD > 0 && (
            <span className={`hidden lg:inline text-xs ${BENCH_TEXT.numeric} font-semibold ${BENCH_TEXT.secondary} px-1 whitespace-nowrap`}>
              {formatNZD(stats.contractTotalNZD)}
            </span>
          )}

          {/* Global Command Palette */}
          <motion.button
            type="button"
            {...getPressableProps(reduced)}
            onClick={onOpenCommandPalette}
            className={`min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-8 sm:px-2 rounded-lg ${BENCH_SURFACES.surface} hover:bg-slate-800 border ${BENCH_BORDERS.hairline} flex items-center justify-center gap-1.5 ${BENCH_TEXT.secondary} hover:text-white cursor-pointer shrink-0 whitespace-nowrap ${BENCH_FOCUS_RING}`}
            title="Search jobs & tools (Cmd/Ctrl+K)"
            aria-label="Search jobs and tools"
          >
            <Search className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
            <span className={`hidden xl:inline text-[11px] font-mono ${BENCH_TEXT.muted}`}>⌘K</span>
          </motion.button>

          {/* Single Sticky Primary Action (only for tools with a next handoff CTA) */}
          {currentToolMeta.primaryCtaLabel && (
            <motion.button
              type="button"
              {...getPressableProps(reduced)}
              onClick={onPrimaryCta}
              className={`min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 sm:px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors max-w-[118px] sm:max-w-none truncate ${BENCH_FOCUS_RING}`}
            >
              {currentToolMeta.primaryCtaLabel}
            </motion.button>
          )}

          {/* Account / Role Trigger (on mobile accessible via Overflow menu to keep 360px bar clean) */}
          <motion.button
            type="button"
            {...getPressableProps(reduced)}
            onClick={() => (onOpenAccount ? onOpenAccount() : setMoreOpen((v) => !v))}
            title={`${displayName} · ${ROLE_LABELS[activeRole]}`}
            className={`hidden sm:flex h-8 w-8 rounded-lg ${BENCH_SURFACES.surface} hover:bg-slate-800 border ${BENCH_BORDERS.hairline} items-center justify-center text-[11px] font-mono font-bold text-slate-100 hover:text-white cursor-pointer shrink-0 ${BENCH_FOCUS_RING}`}
            aria-label="Account and Role"
          >
            {initials}
          </motion.button>

          {/* Job Actions Overflow */}
          <div className="relative" ref={moreRef}>
            <motion.button
              type="button"
              {...getPressableProps(reduced)}
              onClick={() => setMoreOpen((v) => !v)}
              className={`min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:w-8 sm:h-8 rounded-lg ${BENCH_SURFACES.surface} hover:bg-slate-800 border ${BENCH_BORDERS.hairline} flex items-center justify-center ${BENCH_TEXT.secondary} hover:text-white cursor-pointer shrink-0 ${BENCH_FOCUS_RING}`}
              aria-label="Job Actions"
              aria-expanded={moreOpen}
            >
              <MoreHorizontal className="w-4 h-4" />
            </motion.button>

            <AnimatePresence>
              {moreOpen && (
                <motion.div
                  variants={jobPickerVariants}
                  initial="closed"
                  animate="open"
                  exit="closed"
                  className={`absolute right-0 mt-1.5 w-60 sm:w-56 ${BENCH_SURFACES.elevated} border ${BENCH_BORDERS.hairline} rounded-xl shadow-2xl p-1.5 z-50 text-xs origin-top-right`}
                >
                  <div className={`px-2.5 py-1.5 text-[11px] font-mono ${BENCH_TEXT.muted} border-b ${BENCH_BORDERS.subtle} mb-1 truncate`}>
                    {project.projectNumber} · {project.region}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onOpenClientPortal();
                    }}
                    className="w-full min-h-[44px] sm:min-h-0 px-2.5 py-2 rounded-lg text-left text-emerald-300 hover:bg-slate-800/90 flex items-center gap-2.5 cursor-pointer"
                  >
                    <ExternalLink className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    <span className="font-medium">Client Portal</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onOpenSiteApprovals();
                    }}
                    className="w-full min-h-[44px] sm:min-h-0 px-2.5 py-2 rounded-lg text-left text-slate-100 hover:bg-slate-800/90 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="flex items-center gap-2.5">
                      <ShieldAlert className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-amber-400" />
                      <span>Site Approvals</span>
                    </span>
                    {pendingApprovalsCount > 0 && (
                      <span className="font-mono font-bold text-amber-300 tabular-nums">
                        {pendingApprovalsCount}
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onOpenLogTime();
                    }}
                    className="w-full min-h-[44px] sm:min-h-0 px-2.5 py-2 rounded-lg text-left text-slate-100 hover:bg-slate-800/90 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Clock className={`w-4 h-4 sm:w-3.5 sm:h-3.5 ${BENCH_TEXT.muted}`} />
                    <span>Log Site Hours</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onOpenOneDrive();
                    }}
                    className="w-full min-h-[44px] sm:min-h-0 px-2.5 py-2 rounded-lg text-left text-slate-100 hover:bg-slate-800/90 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Cloud className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-sky-400" />
                    <span>OneDrive Sync</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onOpenAllJobs();
                    }}
                    className="w-full min-h-[44px] sm:min-h-0 px-2.5 py-2 rounded-lg text-left text-slate-100 hover:bg-slate-800/90 flex items-center gap-2.5 cursor-pointer"
                  >
                    <FolderKanban className={`w-4 h-4 sm:w-3.5 sm:h-3.5 ${BENCH_TEXT.muted}`} />
                    <span>Jobs List Probe</span>
                  </button>
                  {onOpenSettings && activeRole !== 'client' && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        onOpenSettings();
                      }}
                      className="w-full min-h-[44px] sm:min-h-0 px-2.5 py-2 rounded-lg text-left text-slate-100 hover:bg-slate-800/90 flex items-center gap-2.5 cursor-pointer"
                    >
                      <Settings className={`w-4 h-4 sm:w-3.5 sm:h-3.5 ${BENCH_TEXT.muted}`} />
                      <span>Settings</span>
                    </button>
                  )}
                  {onOpenAccount && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        onOpenAccount();
                      }}
                      className="w-full min-h-[44px] sm:min-h-0 px-2.5 py-2 rounded-lg text-left text-slate-100 hover:bg-slate-800/90 flex items-center gap-2.5 cursor-pointer"
                    >
                      <UserCircle className={`w-4 h-4 sm:w-3.5 sm:h-3.5 ${BENCH_TEXT.muted}`} />
                      <span>Account ({ROLE_LABELS[activeRole]})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onSwitchPersona();
                    }}
                    className={`w-full min-h-[44px] sm:min-h-0 px-2.5 py-2 rounded-lg text-left ${BENCH_TEXT.secondary} hover:text-white hover:bg-slate-800/90 flex items-center gap-2.5 cursor-pointer border-t ${BENCH_BORDERS.subtle} mt-1 pt-2`}
                  >
                    <UserCheck className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                    <span>Preview Client View</span>
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>
    </header>
  );
};
