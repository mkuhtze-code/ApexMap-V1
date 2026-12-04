import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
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
  ActiveToolId,
  getJobAddressHeadline,
  JOB_STAGES,
  JobStageId,
  JobSummaryStats
} from '../utils/jobStages';
import { formatNZD } from '../utils/formatters';

interface Props {
  project: Project;
  projects: Project[];
  activeStage: ActiveToolId;
  stats: JobSummaryStats;
  onSelectStage: (stageId: JobStageId) => void;
  onSelectJob: (projectId: string) => void;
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

export const StageRail: React.FC<Props> = ({
  project,
  projects,
  activeStage,
  stats,
  onSelectStage,
  onSelectJob,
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

  const currentToolMeta =
    JOB_STAGES.find((s) => s.id === activeStage) || JOB_STAGES[0];

  return (
    <header className="bg-[#090e1a] border-b border-slate-800/90 text-slate-100 shrink-0 z-20">
      <div className="px-2.5 sm:px-4 h-11 flex items-center justify-between gap-2">
        {/* Left: Mobile Drawer + Inline Job Selector + Spec Metadata */}
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onOpenMobileRail}
            className="lg:hidden w-8 h-8 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-200 hover:bg-slate-800 cursor-pointer shrink-0"
            aria-label="Open Navigation"
          >
            <Menu className="w-4 h-4" />
          </button>

          {/* Persistent Quick Job Context Dropdown */}
          <select
            aria-label="Switch active job"
            value={project.id}
            onChange={(e) => onSelectJob(e.target.value)}
            className="h-8 max-w-[180px] sm:max-w-[240px] px-2 rounded-lg bg-slate-900 border border-slate-800 hover:border-slate-700 text-xs font-semibold text-white truncate cursor-pointer focus:outline-none focus:border-sky-500"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {getJobAddressHeadline(p)} · {p.clientName}
              </option>
            ))}
          </select>

          <span className="text-xs font-medium text-sky-300 whitespace-nowrap shrink-0 hidden sm:inline">
            / {currentToolMeta.toolLabel}
          </span>

          {/* Clean unboxed spec summary metadata */}
          <div className="hidden xl:flex items-center gap-1.5 text-[11px] text-slate-400 font-mono tabular-nums whitespace-nowrap truncate">
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>{stats.compliance.spec.displayName}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>{project.colorName}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>{project.windZone}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>{stats.totalAreaM2}m²</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span>{stats.pitchDeg}°</span>
          </div>
        </div>

        {/* Right: Light Progress Indicator + Conflict + Total + Quick Actions */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Light Non-Blocking Progress Segments */}
          <div
            className="hidden md:flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-900/70 border border-slate-800/80"
            aria-label="Job progress overview"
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
                  className={`h-2 rounded-xs transition-all cursor-pointer ${
                    isCurrent ? 'w-5 ring-1 ring-white/70' : 'w-2.5 opacity-80 hover:opacity-100'
                  } ${barColor}`}
                />
              );
            })}
          </div>

          {/* Conflict Alert (Only when actionable) */}
          {stats.conflicts.length > 0 && (
            <button
              type="button"
              onClick={() => onSelectStage('site_context')}
              title={stats.conflicts.join(' | ')}
              className="h-8 px-2 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
            >
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden lg:inline">Conflict</span>
            </button>
          )}

          {/* Totals Readout */}
          {stats.contractTotalNZD > 0 && (
            <span className="hidden sm:inline text-xs font-mono font-semibold text-slate-300 tabular-nums px-1.5 whitespace-nowrap">
              {formatNZD(stats.contractTotalNZD)}
            </span>
          )}

          {/* Command Palette */}
          <button
            type="button"
            onClick={onOpenCommandPalette}
            className="w-8 h-8 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-center justify-center text-slate-400 hover:text-white cursor-pointer shrink-0"
            title="Search & Tools (Cmd/Ctrl+K)"
          >
            <Search className="w-3.5 h-3.5" />
          </button>

          {/* Client Portal */}
          <button
            type="button"
            onClick={onOpenClientPortal}
            className="hidden sm:flex h-8 px-2.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-slate-200 hover:text-white text-xs font-semibold items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            title="Open Client Portal"
          >
            <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
            <span className="hidden md:inline">Portal</span>
          </button>

          {/* Contextual Single Primary Action (only when tool has a direct handoff CTA) */}
          {currentToolMeta.primaryCtaLabel && (
            <button
              type="button"
              onClick={onPrimaryCta}
              className="h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0 transition-colors"
            >
              {currentToolMeta.primaryCtaLabel}
            </button>
          )}

          {/* Overflow Menu */}
          <div className="relative" ref={moreRef}>
            <button
              type="button"
              onClick={() => setMoreOpen((v) => !v)}
              className="w-8 h-8 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer shrink-0"
              aria-label="Job Actions"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>

            {moreOpen && (
              <div className="absolute right-0 mt-1.5 w-52 bg-[#0d1424] border border-slate-700/90 rounded-xl shadow-2xl p-1.5 z-50 text-xs">
                <div className="px-2.5 py-1 text-[11px] font-mono text-slate-500 border-b border-slate-800 mb-1">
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
    </header>
  );
};
