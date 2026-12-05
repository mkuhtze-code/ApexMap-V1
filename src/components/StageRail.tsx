import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  Clock,
  Cloud,
  ExternalLink,
  FolderKanban,
  MoreHorizontal,
  Search,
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
import { formatNZD } from '../utils/formatters';
import { useAuth } from '../contexts/AuthContext';
import { ROLE_LABELS } from '../lib/authority';
import { ArchtechLogo } from './ArchtechLogo';
import { JobPickerPopover } from './JobPickerPopover';
import { getPressableProps, jobPickerVariants } from '../ui/motion';

interface Props {
  project: Project;
  projects: Project[];
  quotes: Quote[];
  activeStage: ActiveToolId;
  stats: JobSummaryStats;
  recentProjectIds?: string[];
  jobPickerOpenSignal?: number;
  onSelectStage: (stageId: JobStageId) => void;
  onSelectJob: (projectId: string) => void;
  onQuickNewJob: () => void;
  onPrimaryCta: () => void;
  onOpenCommandPalette: () => void;
  onOpenClientPortal: () => void;
  onOpenAllJobs: () => void;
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
  recentProjectIds = [],
  jobPickerOpenSignal = 0,
  onSelectStage,
  onSelectJob,
  onQuickNewJob,
  onPrimaryCta,
  onOpenCommandPalette,
  onOpenClientPortal,
  onOpenAllJobs,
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
    <header className="bg-[#080d18] border-b border-slate-800/90 text-slate-100 shrink-0 z-30 select-none">
      <div className="px-2 sm:px-3.5 h-11 flex items-center justify-between gap-2">
        {/* Left: Compact Brand Mark | Address-First Job Chip | Live Model Telemetry */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onOpenAllJobs}
            className="w-7 h-7 rounded-md bg-slate-900/90 hover:bg-slate-800 border border-slate-800 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
            title="All Jobs Board"
          >
            <ArchtechLogo variant="icon" className="h-4 w-4" />
          </button>

          <JobPickerPopover
            activeProject={project}
            projects={projects}
            quotes={quotes}
            recentProjectIds={recentProjectIds}
            conflictCount={stats.conflicts.length}
            externalOpenSignal={jobPickerOpenSignal}
            onSelectJob={onSelectJob}
            onQuickNewJob={onQuickNewJob}
          />

          <span className="text-xs font-semibold text-sky-300 whitespace-nowrap shrink-0 hidden sm:inline">
            / {currentToolMeta.toolLabel}
          </span>

          {/* Scannable Unboxed Roof Spec Telemetry */}
          <div className="hidden xl:flex items-center gap-1.5 text-[11px] text-slate-400 font-mono tabular-nums whitespace-nowrap truncate">
            <span aria-hidden="true" className="text-slate-700">·</span>
            <span className="text-slate-300">{stats.compliance.spec.displayName}</span>
            <span aria-hidden="true" className="text-slate-700">·</span>
            <span>{project.colorName}</span>
            <span aria-hidden="true" className="text-slate-700">·</span>
            <span>{project.windZone}</span>
            <span aria-hidden="true" className="text-slate-700">·</span>
            <span className="text-slate-200 font-semibold">{stats.totalAreaM2}m²</span>
            <span aria-hidden="true" className="text-slate-700">·</span>
            <span>{stats.pitchDeg}°</span>
          </div>
        </div>

        {/* Right: Light Stage Status Dots | Conflict | Value | Search | Sticky Primary CTA | Account | Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Light Non-Blocking Status Segments (click jumps without gates) */}
          <div
            className="hidden md:flex items-center gap-1 px-2 py-1 rounded-md bg-slate-900/60 border border-slate-800/80"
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
                  : 'bg-slate-700';

              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => onSelectStage(st.id)}
                  title={`${st.toolLabel}${entry?.badgeText ? ` · ${entry.badgeText}` : ''}`}
                  className={`h-1.5 rounded-xs transition-all cursor-pointer ${
                    isCurrent ? 'w-4 ring-1 ring-white/75' : 'w-2 opacity-75 hover:opacity-100'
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
              className="h-8 px-2 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/45 text-amber-300 text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0 tabular-nums"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">
                {stats.conflicts.length} Conflict{stats.conflicts.length > 1 ? 's' : ''}
              </span>
            </motion.button>
          )}

          {/* Contract Value Readout */}
          {stats.contractTotalNZD > 0 && (
            <span className="hidden lg:inline text-xs font-mono font-semibold text-slate-300 tabular-nums px-1 whitespace-nowrap">
              {formatNZD(stats.contractTotalNZD)}
            </span>
          )}

          {/* Global Command Palette */}
          <motion.button
            type="button"
            {...getPressableProps(reduced)}
            onClick={onOpenCommandPalette}
            className="h-8 px-2 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-center gap-1.5 text-slate-300 hover:text-white cursor-pointer shrink-0 whitespace-nowrap"
            title="Search jobs & tools (Cmd/Ctrl+K)"
            aria-label="Search jobs and tools"
          >
            <Search className="w-3.5 h-3.5" />
            <span className="hidden xl:inline text-[10px] font-mono text-slate-500">⌘K</span>
          </motion.button>

          {/* Single Sticky Primary Action (only for tools with a next handoff CTA) */}
          {currentToolMeta.primaryCtaLabel && (
            <motion.button
              type="button"
              {...getPressableProps(reduced)}
              onClick={onPrimaryCta}
              className="h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              {currentToolMeta.primaryCtaLabel}
            </motion.button>
          )}

          {/* Account / Role Trigger */}
          <motion.button
            type="button"
            {...getPressableProps(reduced)}
            onClick={() => (onOpenAccount ? onOpenAccount() : setMoreOpen((v) => !v))}
            title={`${displayName} · ${ROLE_LABELS[activeRole]}`}
            className="h-8 w-8 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-center justify-center text-[11px] font-mono font-bold text-slate-200 hover:text-white cursor-pointer shrink-0"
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
              className="w-8 h-8 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer shrink-0"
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
                  className="absolute right-0 mt-1.5 w-52 bg-[#0d1424] border border-slate-700/90 rounded-xl shadow-2xl p-1.5 z-50 text-xs origin-top-right"
                >
                  <div className="px-2.5 py-1 text-[11px] font-mono text-slate-500 border-b border-slate-800 mb-1 truncate">
                    {project.projectNumber} · {project.region}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onOpenClientPortal();
                    }}
                    className="w-full px-2.5 py-2 rounded-lg text-left text-emerald-300 hover:bg-slate-800/90 flex items-center gap-2 cursor-pointer"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Client Portal</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onOpenSiteApprovals();
                    }}
                    className="w-full px-2.5 py-2 rounded-lg text-left text-slate-200 hover:bg-slate-800/90 flex items-center justify-between gap-2 cursor-pointer"
                  >
                    <span className="flex items-center gap-2">
                      <ShieldAlert className="w-3.5 h-3.5 text-amber-400" />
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
                    className="w-full px-2.5 py-2 rounded-lg text-left text-slate-200 hover:bg-slate-800/90 flex items-center gap-2 cursor-pointer"
                  >
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    <span>Log Site Hours</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onOpenOneDrive();
                    }}
                    className="w-full px-2.5 py-2 rounded-lg text-left text-slate-200 hover:bg-slate-800/90 flex items-center gap-2 cursor-pointer"
                  >
                    <Cloud className="w-3.5 h-3.5 text-sky-400" />
                    <span>OneDrive Sync</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onOpenAllJobs();
                    }}
                    className="w-full px-2.5 py-2 rounded-lg text-left text-slate-200 hover:bg-slate-800/90 flex items-center gap-2 cursor-pointer"
                  >
                    <FolderKanban className="w-3.5 h-3.5 text-slate-400" />
                    <span>All Jobs Board</span>
                  </button>
                  {onOpenAccount && (
                    <button
                      type="button"
                      onClick={() => {
                        setMoreOpen(false);
                        onOpenAccount();
                      }}
                      className="w-full px-2.5 py-2 rounded-lg text-left text-slate-200 hover:bg-slate-800/90 flex items-center gap-2 cursor-pointer"
                    >
                      <UserCircle className="w-3.5 h-3.5 text-slate-400" />
                      <span>Account ({ROLE_LABELS[activeRole]})</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setMoreOpen(false);
                      onSwitchPersona();
                    }}
                    className="w-full px-2.5 py-2 rounded-lg text-left text-slate-400 hover:text-white hover:bg-slate-800/90 flex items-center gap-2 cursor-pointer border-t border-slate-800 mt-1 pt-2"
                  >
                    <UserCheck className="w-3.5 h-3.5" />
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
