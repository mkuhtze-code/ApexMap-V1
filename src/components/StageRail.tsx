import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Clock,
  Cloud,
  ExternalLink,
  FolderKanban,
  Menu,
  MoreHorizontal,
  Search,
  ShieldAlert,
  UserCheck
} from 'lucide-react';
import { Project } from '../types/crm';
import {
  getJobAddressHeadline,
  JOB_STAGES,
  JobStageId,
  JobSummaryStats
} from '../utils/jobStages';
import { formatNZD } from '../utils/formatters';

interface Props {
  project: Project;
  activeStage: JobStageId;
  stats: JobSummaryStats;
  onSelectStage: (stageId: JobStageId) => void;
  onPrimaryCta: () => void;
  onOpenMobileRail: () => void;
  onOpenCommandPalette: () => void;
  onOpenClientPortal: () => void;
  onOpenAllJobs: () => void;
  onOpenLogTime: () => void;
  onOpenOneDrive: () => void;
  onOpenSiteApprovals: () => void;
  onSwitchPersona: () => void;
  pendingApprovalsCount?: number;
}

const STAGE_SHORTCUT_HINT: Partial<Record<JobStageId, string>> = {
  measure_model: 'M',
  flashings: 'F',
  takeoff_order: 'O'
};

export const StageRail: React.FC<Props> = ({
  project,
  activeStage,
  stats,
  onSelectStage,
  onPrimaryCta,
  onOpenMobileRail,
  onOpenCommandPalette,
  onOpenClientPortal,
  onOpenAllJobs,
  onOpenLogTime,
  onOpenOneDrive,
  onOpenSiteApprovals,
  onSwitchPersona,
  pendingApprovalsCount = 0
}) => {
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

  const currentStageMeta =
    JOB_STAGES.find((s) => s.id === activeStage) || JOB_STAGES[0];

  const addressHeadline = getJobAddressHeadline(project);

  return (
    <header className="bg-[#090e1a] border-b border-slate-800/90 text-slate-100 shrink-0 z-20">
      {/* Row 1: Compact Context + Conflicts + Totals + Single Primary CTA */}
      <div className="px-2.5 sm:px-4 py-1.5 flex items-center justify-between gap-2 border-b border-slate-800/70">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileRail}
            className="lg:hidden w-9 h-9 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-200 hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Open Jobs Navigation"
          >
            <Menu className="w-4 h-4" />
          </button>

          <div className="min-w-0 flex items-center gap-2 flex-wrap">
            <h1 className="text-xs sm:text-sm font-bold text-white truncate max-w-[200px] sm:max-w-[320px]">
              {addressHeadline}
            </h1>
            <span className="text-[11px] text-slate-400 truncate hidden sm:inline">
              {project.clientName}
            </span>
            <span className="text-[11px] text-slate-600 hidden md:inline">·</span>
            <span className="text-[11px] text-slate-400 font-mono tabular-nums hidden md:inline whitespace-nowrap">
              {stats.compliance.spec.displayName} · {project.colorName} · {project.windZone} ·{' '}
              {stats.totalAreaM2}m² · {stats.pitchDeg}°
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Thin conflict indicator */}
          {stats.conflicts.length > 0 && (
            <button
              type="button"
              onClick={() => onSelectStage('site_context')}
              title={stats.conflicts.join(' | ')}
              className="h-8 px-2 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden xl:inline max-w-[190px] truncate">
                {stats.conflicts[0]}
              </span>
              <span className="xl:hidden">{stats.conflicts.length}</span>
            </button>
          )}

          {/* Totals strip */}
          {stats.contractTotalNZD > 0 && (
            <span className="hidden sm:inline text-xs font-mono font-semibold text-slate-300 tabular-nums px-2">
              {formatNZD(stats.contractTotalNZD)}
            </span>
          )}

          {/* Search trigger */}
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="hidden sm:flex w-8 h-8 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 items-center justify-center text-slate-400 hover:text-white cursor-pointer"
            title="Command Palette (Cmd/Ctrl+K)"
          >
            <Search className="w-3.5 h-3.5" />
          </button>

          {/* Client Portal quick preview */}
          <button
            type="button"
            onClick={onOpenClientPortal}
            className="hidden md:flex h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-300 hover:text-white text-[11px] font-semibold items-center gap-1.5 cursor-pointer whitespace-nowrap"
            title="Preview Client Portal for this job"
          >
            <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
            <span>Client Portal</span>
          </button>

          {/* Single Primary CTA */}
          <button
            type="button"
            onClick={onPrimaryCta}
            className="h-8 sm:h-9 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
          >
            {currentStageMeta.primaryCtaLabel}
          </button>

          {/* Overflow Menu */}
          <div className="relative" ref={moreRef}>
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              className="w-8 h-8 sm:w-9 sm:h-9 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer"
              aria-label="Job Actions"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {moreOpen && (
              <div className="absolute right-0 mt-1.5 w-52 bg-[#0d1424] border border-slate-700/90 rounded-xl shadow-2xl p-1.5 z-50 text-xs">
                <div className="px-2.5 py-1 text-[10px] font-mono text-slate-500 border-b border-slate-800 mb-1">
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
                  <span>Client Portal Preview</span>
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
                    <span className="font-mono font-bold text-amber-300">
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
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    onSwitchPersona();
                  }}
                  className="w-full px-2.5 py-2 rounded-lg text-left text-slate-400 hover:text-white hover:bg-slate-800/90 flex items-center gap-2 cursor-pointer border-t border-slate-800 mt-1 pt-2"
                >
                  <UserCheck className="w-3.5 h-3.5" />
                  <span>Switch Demo Persona</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Row 2: 6-Stage Horizontal StageRail */}
      <nav
        aria-label="Job Stages"
        className="px-2 sm:px-4 py-1 flex items-center gap-1 overflow-x-auto"
      >
        {JOB_STAGES.map((stage) => {
          const entry = stats.stageStatuses[stage.id];
          const isActive = activeStage === stage.id;
          const shortcutHint = STAGE_SHORTCUT_HINT[stage.id];

          return (
            <button
              key={stage.id}
              type="button"
              onClick={() => onSelectStage(stage.id)}
              title={
                shortcutHint
                  ? `${stage.label} (Shortcut: ${shortcutHint})`
                  : stage.description
              }
              className={`h-8 px-2.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap shrink-0 border ${
                isActive
                  ? 'bg-slate-800 text-white border-slate-700'
                  : 'bg-transparent text-slate-400 hover:text-slate-100 hover:bg-slate-900 border-transparent'
              }`}
            >
              <span
                className={`text-[10px] font-mono tabular-nums ${
                  isActive
                    ? 'text-sky-400'
                    : entry?.state === 'complete'
                    ? 'text-emerald-400'
                    : entry?.state === 'attention'
                    ? 'text-amber-400'
                    : 'text-slate-600'
                }`}
              >
                {entry?.state === 'complete' && !isActive ? (
                  <Check className="w-3 h-3 inline" />
                ) : (
                  stage.order
                )}
              </span>

              <span>{stage.label}</span>

              {entry?.state === 'attention' && (
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" />
              )}

              {entry?.badgeText && entry.state !== 'attention' && (
                <span className="text-[10px] font-mono text-slate-500 hidden xl:inline tabular-nums">
                  {entry.badgeText}
                </span>
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
};
