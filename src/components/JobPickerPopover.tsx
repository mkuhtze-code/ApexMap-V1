import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  AlertTriangle,
  Building2,
  Check,
  ChevronDown,
  Plus,
  Search,
  X
} from 'lucide-react';
import { Project, Quote } from '../types/crm';
import {
  computeJobSummaryStats,
  getJobAddressHeadline
} from '../utils/jobStages';
import {
  EASE_PRECISION,
  getPressableProps,
  jobBackdropVariants,
  jobPickerVariants
} from '../ui/motion';

interface Props {
  activeProject: Project;
  projects: Project[];
  quotes: Quote[];
  recentProjectIds?: string[];
  conflictCount?: number;
  externalOpenSignal?: number;
  onSelectJob: (projectId: string) => void;
  onQuickNewJob: () => void;
}

export const JobPickerPopover: React.FC<Props> = ({
  activeProject,
  projects,
  quotes,
  recentProjectIds = [],
  conflictCount = 0,
  externalOpenSignal = 0,
  onSelectJob,
  onQuickNewJob
}) => {
  const reduced = useReducedMotion();
  const [isOpen, setIsOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [highlightIdx, setHighlightIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (externalOpenSignal > 0) {
      setIsOpen(true);
    }
  }, [externalOpenSignal]);

  useEffect(() => {
    if (isOpen) {
      setHighlightIdx(0);
      const t = window.setTimeout(() => inputRef.current?.focus(), 25);
      return () => window.clearTimeout(t);
    } else {
      setQuery('');
    }
  }, [isOpen]);

  const orderedProjects = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      return projects.filter(
        (p) =>
          p.siteAddress.toLowerCase().includes(q) ||
          p.clientName.toLowerCase().includes(q) ||
          p.projectNumber.toLowerCase().includes(q) ||
          p.title.toLowerCase().includes(q) ||
          p.profile.toLowerCase().includes(q)
      );
    }
    const rankMap = new Map<string, number>();
    recentProjectIds.forEach((id, i) => rankMap.set(id, i));
    return [...projects].sort((a, b) => {
      if (a.id === activeProject.id) return -1;
      if (b.id === activeProject.id) return 1;
      const ra = rankMap.get(a.id);
      const rb = rankMap.get(b.id);
      if (ra !== undefined && rb !== undefined) return ra - rb;
      if (ra !== undefined) return -1;
      if (rb !== undefined) return 1;
      return 0;
    });
  }, [projects, query, recentProjectIds, activeProject.id]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setHighlightIdx((i) => Math.min(Math.max(orderedProjects.length - 1, 0), i + 1));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setHighlightIdx((i) => Math.max(0, i - 1));
      } else if (e.key === 'Enter' && orderedProjects[highlightIdx]) {
        e.preventDefault();
        onSelectJob(orderedProjects[highlightIdx].id);
        setIsOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, orderedProjects, highlightIdx, onSelectJob]);

  const addressHeadline = getJobAddressHeadline(activeProject);

  return (
    <>
      {/* Persistent Top Bar Job Chip */}
      <motion.button
        ref={triggerRef}
        type="button"
        {...getPressableProps(reduced)}
        onClick={() => setIsOpen((v) => !v)}
        aria-expanded={isOpen}
        aria-haspopup="listbox"
        title={`${addressHeadline} · ${activeProject.clientName} (${activeProject.projectNumber}) — Switch job (J)`}
        className={`h-8 max-w-[190px] sm:max-w-[260px] px-2.5 rounded-lg border flex items-center gap-2 text-left cursor-pointer transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
          isOpen
            ? 'bg-slate-800 border-sky-500/70 text-white'
            : 'bg-slate-900/90 hover:bg-slate-800/90 border-slate-800 hover:border-slate-700 text-slate-100'
        }`}
      >
        <Building2 className="w-3.5 h-3.5 text-sky-400 shrink-0" />
        <span className="text-xs font-semibold text-white truncate">
          {addressHeadline}
        </span>
        <span className="hidden md:inline text-[11px] text-slate-400 truncate max-w-[90px]">
          {activeProject.clientName}
        </span>
        {conflictCount > 0 && (
          <span
            className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
            aria-label={`${conflictCount} conflict`}
          />
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform duration-150 ${
            isOpen ? 'rotate-180 text-sky-300' : ''
          }`}
        />
      </motion.button>

      {/* Continuous Searchable Job Picker Overlay */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="job-picker-backdrop"
            variants={jobBackdropVariants}
            initial="closed"
            animate="open"
            exit="closed"
            onClick={() => setIsOpen(false)}
            className="fixed inset-0 z-[70] bg-slate-950/65 backdrop-blur-[2px] flex items-start justify-start sm:justify-center pt-12 px-2.5 sm:px-4"
          >
            <motion.div
              key="job-picker-panel"
              variants={jobPickerVariants}
              initial="closed"
              animate="open"
              exit="closed"
              role="dialog"
              aria-label="Switch active job"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg bg-[#0c1220] border border-slate-700/90 rounded-xl shadow-2xl overflow-hidden text-slate-100 flex flex-col max-h-[75dvh]"
            >
              {/* Search & New Job Row */}
              <div className="px-3 py-2.5 border-b border-slate-800 bg-[#080c16] flex items-center gap-2">
                <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setHighlightIdx(0);
                  }}
                  placeholder="Filter jobs by address, client, or #..."
                  className="flex-1 bg-transparent text-xs font-medium text-white placeholder-slate-500 focus:outline-none min-w-0"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className="p-1 text-slate-400 hover:text-white cursor-pointer"
                    aria-label="Clear filter"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
                <motion.button
                  type="button"
                  {...getPressableProps(reduced)}
                  onClick={() => {
                    setIsOpen(false);
                    onQuickNewJob();
                  }}
                  className="h-7 px-2.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>New Job</span>
                </motion.button>
              </div>

              {/* Fast Scannable Job List */}
              <div
                role="listbox"
                className="flex-1 overflow-y-auto p-1.5 space-y-0.5"
              >
                {orderedProjects.map((proj, idx) => {
                  const isCurrent = proj.id === activeProject.id;
                  const isHighlighted = idx === highlightIdx;
                  const stats = computeJobSummaryStats(proj, quotes);
                  const addr = getJobAddressHeadline(proj);

                  return (
                    <button
                      key={proj.id}
                      type="button"
                      role="option"
                      aria-selected={isCurrent}
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onClick={() => {
                        onSelectJob(proj.id);
                        setIsOpen(false);
                      }}
                      className={`relative w-full px-2.5 py-2 rounded-lg text-left flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                        isCurrent
                          ? 'bg-sky-600/18 text-white border border-sky-500/45'
                          : isHighlighted
                          ? 'bg-slate-800/85 text-white border border-slate-700/80'
                          : 'text-slate-300 hover:bg-slate-900/90 border border-transparent'
                      }`}
                    >
                      {isCurrent && (
                        <motion.span
                          layoutId={reduced ? undefined : 'activeJobIndicator'}
                          transition={{ duration: 0.16, ease: EASE_PRECISION }}
                          className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-sky-400"
                        />
                      )}
                      <div className="min-w-0 pl-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-xs font-semibold text-white truncate">
                            {addr}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500 shrink-0">
                            {proj.projectNumber}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-400 truncate">
                          {proj.clientName} · {stats.compliance.spec.displayName}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0 tabular-nums font-mono text-[11px]">
                        {stats.conflicts.length > 0 && (
                          <span
                            className="flex items-center gap-0.5 text-amber-300"
                            title={stats.conflicts[0]}
                          >
                            <AlertTriangle className="w-3 h-3" />
                            <span>{stats.conflicts.length}</span>
                          </span>
                        )}
                        <span className="text-slate-300 font-semibold">
                          {stats.totalAreaM2}m²
                        </span>
                        <span className="text-slate-500 w-7 text-right">
                          {stats.pitchDeg}°
                        </span>
                        {isCurrent && (
                          <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                        )}
                      </div>
                    </button>
                  );
                })}

                {orderedProjects.length === 0 && (
                  <div className="py-8 text-center text-xs text-slate-500">
                    No jobs matching &ldquo;{query}&rdquo;.
                  </div>
                )}
              </div>

              {/* Concise Footer Hints */}
              <div className="px-3 py-1.5 border-t border-slate-800/80 bg-[#080c16] flex items-center justify-between text-[10px] text-slate-500 font-mono">
                <span>↑↓ select · Enter open · Esc close</span>
                <span>{projects.length} jobs</span>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
