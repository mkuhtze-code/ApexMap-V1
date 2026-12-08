import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  Calendar,
  FolderKanban,
  LayoutGrid,
  Plus,
  Search,
  Smartphone,
  Users,
  X
} from 'lucide-react';
import { Lead, Project, Quote } from '../../types/crm';
import { JobSignal, LeadSignal, OperationPulse } from '../../ops/signals';
import {
  buildOpsFieldModel,
  OpsFieldFilter,
  OpsProbeView,
  sortJobEntitiesDeterministically
} from '../../ops/fieldModel';
import { CompanySettings } from '../../lib/companySettings';
import { getPressableProps } from '../../ui/motion';
import { BENCH_FOCUS_RING, BENCH_TEXT } from '../../ui/tokens';
import { deriveJobProgress } from './JobEntity';
import {
  FieldSpotlightFilter,
  PortfolioMetrics,
  SelectedFieldEntity
} from './VisionCoreTypes';
import { VisionKpiStrip } from './VisionKpiStrip';
import { HeroSpecimenCard } from './HeroSpecimenCard';
import { SynapticTopologyField } from './SynapticTopologyField';
import { ReadinessAndDotWaveColumn } from './ReadinessAndDotWaveColumn';
import { PipelineSplineOverviewCard } from './PipelineSplineOverviewCard';
import { EqualizerAndQuantumDeck } from './EqualizerAndQuantumDeck';

interface Props {
  pulse: OperationPulse;
  leads: Lead[];
  projects: Project[];
  quotes: Quote[];
  companySettings: CompanySettings;
  activeProjectId?: string;
  activeProjectLabel?: string;
  canCreateJob?: boolean;
  initialFilter?: OpsFieldFilter;
  onFocusJob: (signal: JobSignal) => void;
  onSelectLeadEntity: (leadSignal: LeadSignal) => void;
  onQuickNewJob: () => void;
  onResumeActiveJob?: () => void;
  onOpenCommandPalette?: () => void;
  onOpenProbe: (probe: OpsProbeView) => void;
}

export const OpsField: React.FC<Props> = ({
  pulse,
  leads,
  projects,
  quotes,
  companySettings,
  activeProjectId,
  activeProjectLabel,
  canCreateJob = true,
  initialFilter = 'all',
  onFocusJob,
  onSelectLeadEntity,
  onQuickNewJob,
  onResumeActiveJob,
  onOpenCommandPalette,
  onOpenProbe
}) => {
  const reduced = useReducedMotion();
  const [searchQuery, setSearchQuery] = useState('');
  const [sheetsOpen, setSheetsOpen] = useState(false);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [activeFilter, setActiveFilter] = useState<FieldSpotlightFilter>(() => {
    if (initialFilter === 'leads') return 'enquiries';
    if (initialFilter === 'commercial') return 'commercial';
    if (initialFilter === 'blocked') return 'blocked';
    if (initialFilter === 'time' || initialFilter === 'logistics') return 'schedule';
    return 'all';
  });
  const sheetsRef = useRef<HTMLDivElement>(null);

  const orderedJobs = useMemo(
    () => sortJobEntitiesDeterministically(pulse.signals),
    [pulse.signals]
  );

  const [selected, setSelected] = useState<SelectedFieldEntity | null>(() => {
    const preferred =
      (activeProjectId
        ? orderedJobs.find((s) => s.jobId === activeProjectId)
        : undefined) || orderedJobs[0];
    return preferred ? { kind: 'job', signal: preferred } : null;
  });

  useEffect(() => {
    setSelected((prev) => {
      if (prev?.kind === 'job') {
        const refreshed = pulse.signals.find((s) => s.jobId === prev.signal.jobId);
        if (refreshed) return { kind: 'job', signal: refreshed };
      }
      const fallback =
        (activeProjectId
          ? orderedJobs.find((s) => s.jobId === activeProjectId)
          : undefined) || orderedJobs[0];
      return fallback ? { kind: 'job', signal: fallback } : null;
    });
  }, [pulse.signals, orderedJobs, activeProjectId]);

  useEffect(() => {
    if (!sheetsOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (sheetsRef.current && !sheetsRef.current.contains(e.target as Node)) {
        setSheetsOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSheetsOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [sheetsOpen]);

  const fieldModel = useMemo(
    () =>
      buildOpsFieldModel({
        pulse,
        leads,
        projects,
        quotes,
        companySettings,
        filter: 'all',
        query: ''
      }),
    [pulse, leads, projects, quotes, companySettings]
  );

  const projectById = useMemo(() => {
    const map = new Map<string, Project>();
    projects.forEach((p) => map.set(p.id, p));
    return map;
  }, [projects]);

  const leadsById = useMemo(() => {
    const map = new Map<string, Lead>();
    leads.forEach((l) => map.set(l.id, l));
    return map;
  }, [leads]);

  const metrics: PortfolioMetrics = useMemo(() => {
    const totalContractNZD = pulse.signals.reduce(
      (sum, s) => sum + (s.contractValueNZD || 0),
      0
    );
    const totalAreaM2 = pulse.signals.reduce((sum, s) => sum + (s.areaM2 || 0), 0);
    const avgPitchDeg =
      pulse.signals.length > 0
        ? Math.round(
            pulse.signals.reduce((sum, s) => sum + (s.pitchDeg || 0), 0) /
              pulse.signals.length
          )
        : 0;

    const avgProgressPct =
      pulse.signals.length > 0
        ? Math.round(
            pulse.signals.reduce(
              (sum, s) => sum + deriveJobProgress(s, projectById.get(s.jobId)),
              0
            ) / pulse.signals.length
          )
        : 0;

    const geoReady = pulse.signals.filter(
      (s) => s.hasGeometry && s.geometryConflictCount === 0
    ).length;
    const flshReady = pulse.signals.filter((s) => s.flashingsReady).length;
    const ordReady = pulse.signals.filter((s) => s.orderReady).length;
    const qtReady = pulse.signals.filter(
      (s) =>
        s.quoteStatus === 'accepted' ||
        s.quoteStatus === 'sent' ||
        s.quoteStatus === 'viewed' ||
        s.quoteStatus === 'viewed_by_client'
    ).length;

    const totalGates = pulse.signals.length * 4;
    const readyGates = geoReady + flshReady + ordReady + qtReady;
    const fleetReadinessPct =
      totalGates > 0 ? Math.round((readyGates / totalGates) * 100) : 0;

    const totalConflicts = pulse.signals.reduce(
      (sum, s) =>
        sum + s.geometryConflictCount + s.flashingConflictCount + s.completenessBlockerCount,
      0
    );

    const onSchedulePct =
      pulse.totals.jobs > 0
        ? Math.round(
            ((pulse.totals.jobs - pulse.totals.overdueSchedule) / pulse.totals.jobs) * 100
          )
        : 100;

    const openLeads = leads.filter((l) => l.stage !== 'won' && l.stage !== 'lost');
    const openLeadValueNZD = openLeads.reduce(
      (sum, l) => sum + (l.estimatedValueNZD || 0),
      0
    );

    return {
      totalContractNZD,
      totalAreaM2,
      avgPitchDeg,
      avgProgressPct,
      readyGates,
      totalGates,
      fleetReadinessPct,
      onSchedulePct,
      geoReady,
      flshReady,
      ordReady,
      qtReady,
      openLeadsCount: openLeads.length,
      openLeadValueNZD,
      totalConflicts
    };
  }, [pulse.signals, pulse.totals.jobs, pulse.totals.overdueSchedule, projectById, leads]);

  const sheetOptions: {
    id: OpsProbeView;
    label: string;
    detail: string;
    icon: React.FC<{ className?: string }>;
  }[] = [
    {
      id: 'status_board',
      label: 'Jobs Table',
      detail: 'Classic sortable stage sheet',
      icon: FolderKanban
    },
    {
      id: 'leads',
      label: 'Enquiries Board',
      detail: 'Enquiry stages & follow-ups',
      icon: Users
    },
    {
      id: 'schedule',
      label: 'Crew Calendar',
      detail: 'Weekly crew & HIAB dates',
      icon: Calendar
    },
    {
      id: 'site_visit',
      label: 'Site Inspection',
      detail: 'Field checklists & QA photos',
      icon: Smartphone
    }
  ];

  const selectedJobId = selected?.kind === 'job' ? selected.signal.jobId : undefined;
  const hasActiveFilter = activeFilter !== 'all' || searchQuery.trim().length > 0;

  return (
    <div className="archtech-vision-canvas flex-1 min-h-0 flex flex-col text-slate-100 overflow-hidden">
      {/* Slim Atmospheric Command Header */}
      <header className="h-13 px-4 sm:px-6 bg-[#04091d]/75 backdrop-blur-xl border-b border-white/[0.07] flex items-center justify-between gap-3 shrink-0 z-20">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-8 h-8 rounded-xl archtech-vision-badge flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4 text-white" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold text-white tracking-tight truncate">
                Archtech Operations
              </h1>
              {hasActiveFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setActiveFilter('all');
                    setSearchQuery('');
                  }}
                  className="hidden sm:inline-flex items-center gap-1 text-[11px] font-medium text-cyan-300 hover:text-white cursor-pointer"
                >
                  <span>Reset spotlight</span>
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            <p className={`hidden sm:block text-[10px] text-slate-400 ${BENCH_TEXT.numeric}`}>
              {pulse.totals.jobs} active builds · {metrics.openLeadsCount} open enquiries
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="relative hidden md:block w-52 lg:w-60">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Spotlight build, client..."
              aria-label="Spotlight search"
              className="w-full h-8 pl-8 pr-7 rounded-xl archtech-vision-well text-xs text-white placeholder-slate-400 focus:outline-none focus:border-sky-400"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {onOpenCommandPalette && (
            <button
              type="button"
              onClick={onOpenCommandPalette}
              title="Command Palette (Cmd/Ctrl+K)"
              className={`min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-slate-300 hover:text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer ${BENCH_FOCUS_RING}`}
            >
              <Search className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline text-[11px] font-mono text-slate-400">⌘K</span>
            </button>
          )}

          <div className="relative" ref={sheetsRef}>
            <button
              type="button"
              onClick={() => setSheetsOpen((v) => !v)}
              aria-expanded={sheetsOpen}
              className={`min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer border transition-colors ${BENCH_FOCUS_RING} ${
                sheetsOpen
                  ? 'bg-[#0075ff]/25 border-sky-400/50 text-white'
                  : 'bg-white/[0.04] border-white/[0.08] text-slate-300 hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Sheets</span>
            </button>

            {sheetsOpen && (
              <div className="absolute right-0 mt-2 w-60 archtech-vision-card rounded-2xl p-1.5 z-50 text-xs shadow-2xl">
                <div className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-400 border-b border-white/[0.06] mb-1">
                  Classic Tabular Views
                </div>
                {sheetOptions.map((opt) => {
                  const Icon = opt.icon;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => {
                        setSheetsOpen(false);
                        onOpenProbe(opt.id);
                      }}
                      className="w-full min-h-[44px] sm:min-h-0 px-2.5 py-2 rounded-xl text-left hover:bg-white/[0.07] flex items-start gap-2.5 cursor-pointer transition-colors"
                    >
                      <Icon className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                      <div className="min-w-0">
                        <div className="font-semibold text-white">{opt.label}</div>
                        <div className="text-[11px] text-slate-400">{opt.detail}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {onResumeActiveJob && activeProjectLabel && (
            <button
              type="button"
              onClick={onResumeActiveJob}
              title={`Open ${activeProjectLabel}`}
              className={`min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-xl bg-white/[0.05] hover:bg-white/[0.1] border border-sky-400/40 text-sky-200 hover:text-white text-xs font-semibold cursor-pointer whitespace-nowrap truncate max-w-[130px] sm:max-w-[180px] ${BENCH_FOCUS_RING}`}
            >
              <span className="sm:hidden">Resume</span>
              <span className="hidden sm:inline">Focus {activeProjectLabel}</span>
            </button>
          )}

          {canCreateJob && (
            <motion.button
              type="button"
              {...getPressableProps(reduced)}
              onClick={onQuickNewJob}
              className={`min-h-[44px] sm:min-h-0 sm:h-8 px-3.5 rounded-xl archtech-vision-badge hover:brightness-110 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${BENCH_FOCUS_RING}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Job</span>
            </motion.button>
          )}
        </div>
      </header>

      {/* FULL CURATED BENTO DASHBOARD BODY */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 sm:p-5 flex flex-col gap-3.5">
        {/* Mobile Search Bar */}
        <div className="md:hidden relative shrink-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Spotlight build, client..."
            aria-label="Spotlight search"
            className="w-full min-h-[44px] pl-9 pr-8 rounded-2xl archtech-vision-well text-xs text-white placeholder-slate-400 focus:outline-none focus:border-sky-400"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* ROW 1: 4 Vision-UI Luminous KPI Tiles */}
        <VisionKpiStrip
          pulse={pulse}
          metrics={metrics}
          activeFilter={activeFilter}
          onToggleFilter={setActiveFilter}
        />

        {/* ROW 2: Hero Specimen (Left 5 cols) + Synaptic Nerve Field (Center 4 cols) + Readiness & Dot Wave (Right 3 cols) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 min-h-[320px]">
          <div className="lg:col-span-5 min-h-[300px]">
            <HeroSpecimenCard
              selected={selected}
              orderedJobs={orderedJobs}
              projectById={projectById}
              leadsById={leadsById}
              linkedLeadByJobId={fieldModel.linkedLeadByJobId}
              onSelectEntity={setSelected}
              onOpenJob={onFocusJob}
              onOpenLead={onSelectLeadEntity}
            />
          </div>

          <div className="lg:col-span-4 min-h-[300px]">
            <SynapticTopologyField
              pulse={pulse}
              orderedJobs={orderedJobs}
              unlinkedLeads={fieldModel.unlinkedLeads}
              metrics={metrics}
              selected={selected}
              hoveredId={hoveredId}
              activeFilter={activeFilter}
              searchQuery={searchQuery}
              onHoverId={setHoveredId}
              onSelectEntity={setSelected}
              onOpenJob={onFocusJob}
              onOpenLead={onSelectLeadEntity}
            />
          </div>

          <div className="lg:col-span-3 min-h-[300px]">
            <ReadinessAndDotWaveColumn
              pulse={pulse}
              orderedJobs={orderedJobs}
              projectById={projectById}
              metrics={metrics}
              selectedJobId={selectedJobId}
              onSelectJob={(sig) => setSelected({ kind: 'job', signal: sig })}
            />
          </div>
        </div>

        {/* ROW 3: Dual-Curve Pipeline Spline (Left 5 cols) + Recessed Equalizer & Quantum Gate Matrix Deck (Right 7 cols) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5 min-h-[250px]">
          <div className="lg:col-span-5 min-h-[245px]">
            <PipelineSplineOverviewCard
              pulse={pulse}
              orderedJobs={orderedJobs}
              metrics={metrics}
              selectedJobId={selectedJobId}
              onSelectJob={(sig) => setSelected({ kind: 'job', signal: sig })}
            />
          </div>

          <div className="lg:col-span-7 min-h-[245px]">
            <EqualizerAndQuantumDeck
              pulse={pulse}
              orderedJobs={orderedJobs}
              projectById={projectById}
              metrics={metrics}
              selectedJobId={selectedJobId}
              onSelectJob={(sig) => setSelected({ kind: 'job', signal: sig })}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
