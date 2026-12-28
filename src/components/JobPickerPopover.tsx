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
import {
  BENCH_BORDERS,
  BENCH_FOCUS_RING,
  BENCH_SURFACES,
  BENCH_TEXT
} from '../ui/tokens';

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
        className={`min-h-[44px] sm:min-h-0 sm:h-8 min-w-0 max-w-full sm:max-w-[260px] px-2.5 rounded-lg border flex items-center gap-2 text-left cursor-pointer transition-colors ${BENCH_FOCUS_RING} ${
          isOpen
            ? `${BENCH_SURFACES.elevated} ${BENCH_BORDERS.active} text-white`
            : `${BENCH_SURFACES.surface} hover:bg-ink ${BENCH_BORDERS.hairline} hover:border-line ${BENCH_TEXT.primary}`
        }`}
      >
        <Building2 className="w-3.5 h-3.5 text-cobalt shrink-0" />
        <span className="text-[13px] sm:text-xs font-semibold text-white truncate min-w-0">
          {addressHeadline}
        </span>
        <span className={`hidden md:inline text-xs ${BENCH_TEXT.muted} truncate max-w-[90px]`}>
          {activeProject.clientName}
        </span>
        {conflictCount > 0 && (
          <span
            className="w-2 h-2 rounded-full bg-warning-tint shrink-0"
            aria-label={`${conflictCount} conflict`}
          />
        )}
        <ChevronDown
          className={`w-3.5 h-3.5 ${BENCH_TEXT.muted} shrink-0 transition-transform duration-150 ${
            isOpen ? 'rotate-180 text-cobalt' : ''
          }`}
        />
      </motion.button>

      {/* Mobile Full-Screen Sheet / Desktop Searchable Popover */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            key="job-picker-backdrop"
            variants={jobBackdropVariants}
            initial="closed"
            animate="open"
            exit="closed"
            onClick={() => setIsOpen(false)}
            className="fixed inset-0 z-[70] bg-ink/80 flex items-stretch sm:items-start justify-center p-0 sm:pt-12 sm:px-4 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11"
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
              className={`w-full h-[100dvh] sm:h-auto sm:max-h-[75dvh] sm:max-w-lg ${BENCH_SURFACES.elevated} border-0 sm:border ${BENCH_BORDERS.hairline} rounded-none sm:rounded-xl  overflow-hidden text-muted flex flex-col pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:pt-0 sm:pb-0`}
            >
              {/* Mobile Sheet Header */}
              <div className={`sm:hidden px-3 py-2 border-b ${BENCH_BORDERS.hairline} ${BENCH_SURFACES.chrome} flex items-center justify-between gap-2 shrink-0`}>
                <div className="min-w-0">
                  <div className="text-sm font-semibold text-white">Select Active Job</div>
                  <div className={`text-xs ${BENCH_TEXT.muted} tabular-nums`}>
                    {projects.length} jobs in register
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setIsOpen(false)}
                  className={`min-h-[44px] min-w-[44px] rounded-lg ${BENCH_SURFACES.surface} border ${BENCH_BORDERS.hairline} flex items-center justify-center ${BENCH_TEXT.secondary} hover:text-white cursor-pointer`}
                  aria-label="Close job picker"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Search & New Job Row */}
              <div className={`px-3 py-2 sm:py-2.5 border-b ${BENCH_BORDERS.hairline} ${BENCH_SURFACES.input} flex items-center gap-2 shrink-0`}>
                <Search className={`w-4 h-4 ${BENCH_TEXT.muted} shrink-0`} />
                <input
                  ref={inputRef}
                  type="text"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setHighlightIdx(0);
                  }}
                  placeholder="Filter by address, client, or job #..."
                  className="flex-1 min-h-[44px] sm:min-h-0 bg-transparent text-sm sm:text-xs font-medium text-white placeholder-line focus:outline-none min-w-0"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    className={`min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 p-1.5 flex items-center justify-center ${BENCH_TEXT.muted} hover:text-white cursor-pointer`}
                    aria-label="Clear filter"
                  >
                    <X className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  </button>
                )}
                <motion.button
                  type="button"
                  {...getPressableProps(reduced)}
                  onClick={() => {
                    setIsOpen(false);
                    onQuickNewJob();
                  }}
                  className="min-h-[44px] sm:min-h-0 sm:h-8 px-3 sm:px-2.5 rounded-lg bg-cobalt-tint hover:bg-cobalt text-white text-xs sm:text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-4 h-4 sm:w-3.5 sm:h-3.5" />
                  <span>New Job</span>
                </motion.button>
              </div>

              {/* Fast Scannable Job List */}
              <div
                role="listbox"
                className="flex-1 overflow-y-auto overscroll-contain p-2 sm:p-1.5 space-y-1 sm:space-y-0.5"
              >
                {orderedProjects.map((proj, idx) => {
                  const isCurrent = proj.id === activeProject.id;
                  const isHighlighted = idx === highlightIdx;
                  const stats = computeJobSummaryStats(proj, quotes);
                  const addr = getJobAddressHeadline(proj);

                  return (
                    <motion.button
                      key={proj.id}
                      type="button"
                      role="option"
                      aria-selected={isCurrent}
                      {...getPressableProps(reduced)}
                      onMouseEnter={() => setHighlightIdx(idx)}
                      onClick={() => {
                        onSelectJob(proj.id);
                        setIsOpen(false);
                      }}
                      className={`relative w-full min-h-[56px] sm:min-h-0 px-3 sm:px-2.5 py-2.5 sm:py-2 rounded-xl sm:rounded-lg text-left flex items-center justify-between gap-2.5 cursor-pointer transition-colors ${
                        isCurrent
                          ? `bg-cobalt text-white border ${BENCH_BORDERS.active}`
                          : isHighlighted
                          ? `bg-ink text-white border ${BENCH_BORDERS.hairline}`
                          : `${BENCH_TEXT.secondary} hover:bg-ink/90 border border-transparent`
                      }`}
                    >
                      {isCurrent && (
                        <motion.span
                          layoutId={reduced ? undefined : 'activeJobIndicator'}
                          transition={{ duration: 0.16, ease: EASE_PRECISION }}
                          className="absolute left-0 top-2 bottom-2 w-[3px] rounded-r bg-cobalt-tint"
                        />
                      )}
                      <div className="min-w-0 pl-1.5">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="text-sm sm:text-xs font-semibold text-white truncate">
                            {addr}
                          </span>
                          <span className={`text-xs sm:text-xs font-mono ${BENCH_TEXT.muted} shrink-0`}>
                            {proj.projectNumber}
                          </span>
                        </div>
                        <div className={`text-xs sm:text-xs ${BENCH_TEXT.secondary} truncate mt-0.5 sm:mt-0`}>
                          {proj.clientName} · {stats.compliance.spec.displayName}
                        </div>
                      </div>

                      <div className={`flex items-center gap-2 shrink-0 ${BENCH_TEXT.numeric} text-xs sm:text-xs`}>
                        {stats.conflicts.length > 0 && (
                          <span
                            className="flex items-center gap-0.5 text-warning"
                            title={stats.conflicts[0]}
                          >
                            <AlertTriangle className="w-3.5 h-3.5 sm:w-3 sm:h-3" />
                            <span>{stats.conflicts.length}</span>
                          </span>
                        )}
                        <span className="text-muted font-semibold">
                          {stats.totalAreaM2} m²
                        </span>
                        <span className={`${BENCH_TEXT.muted} w-8 sm:w-7 text-right`}>
                          {stats.pitchDeg} °
                        </span>
                        {isCurrent && (
                          <Check className="w-4 h-4 sm:w-3.5 sm:h-3.5 text-cobalt shrink-0" />
                        )}
                      </div>
                    </motion.button>
                  );
                })}

                {orderedProjects.length === 0 && (
                  <div className={`py-10 text-center text-sm sm:text-xs ${BENCH_TEXT.muted}`}>
                    No jobs matching &ldquo;{query}&rdquo;.
                  </div>
                )}
              </div>

              {/* Concise Footer Hints (Desktop keyboard hints) */}
              <div className={`hidden sm:flex px-3 py-1.5 border-t ${BENCH_BORDERS.subtle} ${BENCH_SURFACES.input} items-center justify-between text-xs ${BENCH_TEXT.muted} font-mono`}>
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
