import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  Calendar,
  Compass,
  FolderKanban,
  Layers,
  LayoutGrid,
  Plus,
  Search,
  ShieldCheck,
  Smartphone,
  TrendingUp,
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
import {
  BENCH_FOCUS_RING,
  BENCH_SURFACES,
  BENCH_TEXT
} from '../../ui/tokens';
import {
  formatCompactMoney,
  JobEntity,
  LeadEntity,
  SemiCircularGauge
} from './JobEntity';
import {
  OrbitalRadarCanvas,
  OrbitBucket,
  SelectedFieldItem
} from './OrbitalRadarCanvas';
import { SpecimenSpotlight } from './SpecimenSpotlight';
import {
  GaugesAndSplineColumn,
  HorizonAndEnquiriesBar,
  PixelGateMatrixCard,
  StageEqualizerCard
} from './TelemetryVisuals';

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
  const [activeOrbitFilter, setActiveOrbitFilter] = useState<OrbitBucket | null>(() => {
    if (initialFilter === 'leads') return 'enquiries';
    if (initialFilter === 'commercial') return 'commercial';
    if (initialFilter === 'blocked' || initialFilter === 'time' || initialFilter === 'logistics') {
      return 'execution';
    }
    return null;
  });
  const [activeStageFilter, setActiveStageFilter] = useState<string | null>(null);
  const sheetsRef = useRef<HTMLDivElement>(null);

  const orderedJobs = useMemo(
    () => sortJobEntitiesDeterministically(pulse.signals),
    [pulse.signals]
  );

  const [selectedItem, setSelectedItem] = useState<SelectedFieldItem | null>(() => {
    const preferred =
      (activeProjectId
        ? orderedJobs.find((s) => s.jobId === activeProjectId)
        : undefined) || orderedJobs[0];
    return preferred ? { kind: 'job', signal: preferred } : null;
  });

  useEffect(() => {
    setSelectedItem((prev) => {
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

  const metrics = useMemo(() => {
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

    const openLeads = leads.filter((l) => l.stage !== 'won' && l.stage !== 'lost');
    const openLeadValueNZD = openLeads.reduce(
      (sum, l) => sum + (l.estimatedValueNZD || 0),
      0
    );

    return {
      totalContractNZD,
      totalAreaM2,
      avgPitchDeg,
      readyGates,
      totalGates,
      fleetReadinessPct,
      openLeadsCount: openLeads.length,
      openLeadValueNZD
    };
  }, [pulse.signals, leads]);

  const sheetOptions: {
    id: OpsProbeView;
    label: string;
    detail: string;
    icon: React.FC<{ className?: string }>;
  }[] = [
    {
      id: 'status_board',
      label: 'Jobs Table',
      detail: 'Classic sortable stage board',
      icon: FolderKanban
    },
    {
      id: 'leads',
      label: 'Enquiries Board',
      detail: 'Enquiry stages & follow-up notes',
      icon: Users
    },
    {
      id: 'schedule',
      label: 'Crew Calendar',
      detail: 'Weekly crew & crane schedule',
      icon: Calendar
    },
    {
      id: 'site_visit',
      label: 'Site Inspection',
      detail: 'Field checklists & QA photos',
      icon: Smartphone
    }
  ];

  const clearSpotlights = () => {
    setActiveOrbitFilter(null);
    setActiveStageFilter(null);
    setSearchQuery('');
  };

  return (
    <div
      className="flex-1 min-h-0 flex flex-col bg-[#030712] text-slate-100 overflow-hidden"
      style={{
        backgroundImage:
          'radial-gradient(ellipse at 12% 10%, rgba(29, 78, 216, 0.22), transparent 52%), radial-gradient(ellipse at 86% 88%, rgba(14, 165, 233, 0.14), transparent 50%)'
      }}
    >
      {/* Slim Command Header (Zero Filter Tabs) */}
      <header className="h-12 px-3 sm:px-5 bg-[#050b17]/85 backdrop-blur-md border-b border-white/[0.08] flex items-center justify-between gap-3 shrink-0 z-20">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-sky-500/15 border border-sky-400/40 flex items-center justify-center shrink-0">
            <Activity className="w-3.5 h-3.5 text-sky-400" />
          </div>
          <div className="flex items-baseline gap-2.5 min-w-0">
            <h1 className="text-sm font-semibold text-white tracking-tight whitespace-nowrap">
              Archtech Observatory
            </h1>
            {(activeOrbitFilter || activeStageFilter || searchQuery.trim()) && (
              <button
                type="button"
                onClick={clearSpotlights}
                className="hidden sm:inline-flex items-center gap-1 text-[11px] font-medium text-sky-300 hover:text-white cursor-pointer"
              >
                <span>Clear spotlight</span>
                <X className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          <div className="relative hidden md:block w-48 lg:w-56">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Spotlight site, client..."
              aria-label="Spotlight search"
              className={`w-full h-8 pl-8 pr-7 rounded-lg ${BENCH_SURFACES.input} border border-white/[0.09] text-xs text-white placeholder-slate-400 focus:outline-none focus:border-sky-500`}
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear search"
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-white cursor-pointer"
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
              className={`min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.09] text-slate-300 hover:text-white text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap ${BENCH_FOCUS_RING}`}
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
              className={`min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer border transition-colors ${BENCH_FOCUS_RING} ${
                sheetsOpen
                  ? 'bg-sky-600/20 border-sky-400/50 text-white'
                  : 'bg-white/[0.04] border-white/[0.09] text-slate-300 hover:text-white'
              }`}
            >
              <LayoutGrid className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Sheets</span>
            </button>

            {sheetsOpen && (
              <div
                className={`absolute right-0 mt-1.5 w-60 ${BENCH_SURFACES.elevated} border border-white/[0.1] rounded-xl shadow-2xl p-1.5 z-50 text-xs`}
              >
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
                      className="w-full min-h-[44px] sm:min-h-0 px-2.5 py-2 rounded-lg text-left hover:bg-slate-800/80 flex items-start gap-2.5 cursor-pointer transition-colors"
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
              className={`min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 rounded-lg bg-white/[0.05] hover:bg-white/[0.09] border border-sky-400/45 text-sky-200 hover:text-white text-xs font-semibold cursor-pointer whitespace-nowrap truncate max-w-[140px] sm:max-w-[180px] ${BENCH_FOCUS_RING}`}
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
              className={`min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 ${BENCH_FOCUS_RING}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Job</span>
            </motion.button>
          )}
        </div>
      </header>

      {/* DESKTOP ZERO-LIST VISUAL COCKPIT (lg+) */}
      <div className="hidden lg:flex flex-1 min-h-0 flex-col p-3 gap-3 overflow-hidden">
        {/* ROW 1: 4 Glass KPI Metric Tiles */}
        <div className="grid grid-cols-4 gap-3 shrink-0">
          <button
            type="button"
            onClick={() => setActiveOrbitFilter((prev) => (prev === 'execution' ? null : 'execution'))}
            className={`rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer bg-[#071124]/85 backdrop-blur-xl ${
              activeOrbitFilter === 'execution'
                ? 'border-sky-400/70'
                : 'border-white/[0.08] hover:border-sky-400/40'
            } ${BENCH_FOCUS_RING}`}
          >
            <div>
              <div className="text-[11px] text-slate-400">Contract Pipeline</div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className={`text-lg font-semibold text-white ${BENCH_TEXT.numeric}`}>
                  {formatCompactMoney(metrics.totalContractNZD)}
                </span>
                <span className={`text-[11px] text-sky-300 ${BENCH_TEXT.numeric}`}>
                  {pulse.totals.jobs} builds
                </span>
              </div>
            </div>
            <div className="w-9 h-9 rounded-xl bg-sky-500/20 border border-sky-400/35 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4 text-sky-300" />
            </div>
          </button>

          <button
            type="button"
            onClick={clearSpotlights}
            className={`rounded-2xl border border-white/[0.08] hover:border-cyan-400/40 px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer bg-[#071124]/85 backdrop-blur-xl ${BENCH_FOCUS_RING}`}
          >
            <div>
              <div className="text-[11px] text-slate-400">Roof Footprint</div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className={`text-lg font-semibold text-white ${BENCH_TEXT.numeric}`}>
                  {metrics.totalAreaM2.toLocaleString()} m²
                </span>
                <span className={`text-[11px] text-cyan-300 ${BENCH_TEXT.numeric}`}>
                  ~{metrics.avgPitchDeg}° pitch
                </span>
              </div>
            </div>
            <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center shrink-0">
              <Layers className="w-4 h-4 text-cyan-300" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveOrbitFilter((prev) => (prev === 'commercial' ? null : 'commercial'))}
            className={`rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer bg-[#071124]/85 backdrop-blur-xl ${
              activeOrbitFilter === 'commercial'
                ? 'border-emerald-400/70'
                : 'border-white/[0.08] hover:border-emerald-400/40'
            } ${BENCH_FOCUS_RING}`}
          >
            <div>
              <div className="text-[11px] text-slate-400">Readiness &amp; Safety</div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className={`text-lg font-semibold text-white ${BENCH_TEXT.numeric}`}>
                  {metrics.fleetReadinessPct}%
                </span>
                <span
                  className={`text-[11px] ${BENCH_TEXT.numeric} ${
                    pulse.totals.blocked > 0 ? 'text-rose-300' : 'text-emerald-300'
                  }`}
                >
                  {pulse.totals.blocked > 0
                    ? `${pulse.totals.blocked} blocked`
                    : '0 conflicts'}
                </span>
              </div>
            </div>
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-4 h-4 text-emerald-300" />
            </div>
          </button>

          <button
            type="button"
            onClick={() => setActiveOrbitFilter((prev) => (prev === 'enquiries' ? null : 'enquiries'))}
            className={`rounded-2xl border px-3.5 py-2.5 flex items-center justify-between gap-2 text-left transition-colors cursor-pointer bg-[#071124]/85 backdrop-blur-xl ${
              activeOrbitFilter === 'enquiries'
                ? 'border-indigo-400/70'
                : 'border-white/[0.08] hover:border-indigo-400/40'
            } ${BENCH_FOCUS_RING}`}
          >
            <div>
              <div className="text-[11px] text-slate-400">Enquiry Pipeline</div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className={`text-lg font-semibold text-white ${BENCH_TEXT.numeric}`}>
                  {formatCompactMoney(metrics.openLeadValueNZD)}
                </span>
                <span className={`text-[11px] text-indigo-300 ${BENCH_TEXT.numeric}`}>
                  {fieldModel.unlinkedLeads.length} unlinked
                </span>
              </div>
            </div>
            <div className="w-9 h-9 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center shrink-0">
              <Compass className="w-4 h-4 text-indigo-300" />
            </div>
          </button>
        </div>

        {/* ROW 2: Polar Orbital Radar + Specimen Spotlight + Dual Gauges & Spline */}
        <div className="flex-1 min-h-[340px] grid grid-cols-12 gap-3 overflow-hidden">
          <div className="col-span-5 min-h-0">
            <OrbitalRadarCanvas
              pulse={pulse}
              projects={projects}
              unlinkedLeads={fieldModel.unlinkedLeads}
              leadsById={leadsById}
              totalContractNZD={metrics.totalContractNZD}
              totalAreaM2={metrics.totalAreaM2}
              selectedItem={selectedItem}
              hoveredId={hoveredId}
              activeOrbitFilter={activeOrbitFilter}
              activeStageFilter={activeStageFilter}
              searchQuery={searchQuery}
              onHoverId={setHoveredId}
              onInspectItem={setSelectedItem}
              onOpenJob={onFocusJob}
              onOpenLead={onSelectLeadEntity}
              onClearFilters={clearSpotlights}
            />
          </div>

          <div className="col-span-4 min-h-0">
            <SpecimenSpotlight
              selectedItem={selectedItem}
              projectById={projectById}
              leadsById={leadsById}
              linkedLeadByJobId={fieldModel.linkedLeadByJobId}
              onOpenJob={onFocusJob}
              onOpenLead={onSelectLeadEntity}
            />
          </div>

          <div className="col-span-3 min-h-0">
            <GaugesAndSplineColumn
              pulse={pulse}
              projects={projects}
              fleetReadinessPct={metrics.fleetReadinessPct}
              readyGates={metrics.readyGates}
              totalGates={metrics.totalGates}
            />
          </div>
        </div>

        {/* ROW 3: Vertical Equalizer Bars + Pure 2D Gate Heat Matrix + Horizon Beacons */}
        <div className="grid grid-cols-12 gap-3 shrink-0">
          <div className="col-span-4">
            <StageEqualizerCard
              pulse={pulse}
              activeStageFilter={activeStageFilter}
              onToggleStage={(key) =>
                setActiveStageFilter((prev) => (prev === key ? null : key))
              }
            />
          </div>
          <div className="col-span-4">
            <PixelGateMatrixCard
              pulse={pulse}
              selectedJobId={
                selectedItem?.kind === 'job' ? selectedItem.signal.jobId : undefined
              }
              onInspectJob={(sig) => setSelectedItem({ kind: 'job', signal: sig })}
            />
          </div>
          <div className="col-span-4">
            <HorizonAndEnquiriesBar
              pulse={pulse}
              unlinkedLeads={fieldModel.unlinkedLeads}
              onInspectJob={(sig) => setSelectedItem({ kind: 'job', signal: sig })}
              onInspectLead={(ls) => setSelectedItem({ kind: 'lead', leadSignal: ls })}
            />
          </div>
        </div>
      </div>

      {/* MOBILE / TABLET TACTICAL OBSERVATORY (< lg) */}
      <div className="flex flex-col lg:hidden flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-3">
        <div className="relative">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Spotlight site, client..."
            aria-label="Spotlight search"
            className={`w-full min-h-[44px] pl-9 pr-8 rounded-xl ${BENCH_SURFACES.input} border border-white/[0.09] text-xs text-white placeholder-slate-400 focus:outline-none focus:border-sky-500`}
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Clear search"
              className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div className="rounded-2xl border border-sky-400/20 bg-[#071124]/90 p-3 flex items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-[11px] text-slate-400">Active Portfolio</div>
            <div className={`text-xl font-semibold text-white ${BENCH_TEXT.numeric}`}>
              {formatCompactMoney(metrics.totalContractNZD)}
            </div>
            <div className={`text-[11px] text-sky-300 ${BENCH_TEXT.numeric}`}>
              {metrics.totalAreaM2.toLocaleString()} m² · {pulse.totals.jobs} builds
            </div>
          </div>
          <SemiCircularGauge
            percent={metrics.fleetReadinessPct}
            label="Ready"
            tone={pulse.totals.blocked > 0 ? 'rose' : 'emerald'}
            size="sm"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {orderedJobs.map((sig) => {
            const match =
              !searchQuery.trim() ||
              (sig.address || sig.title).toLowerCase().includes(searchQuery.toLowerCase()) ||
              (sig.clientName || '').toLowerCase().includes(searchQuery.toLowerCase());
            return (
              <JobEntity
                key={`mob-${sig.jobId}`}
                signal={sig}
                project={projectById.get(sig.jobId)}
                linkedLead={fieldModel.linkedLeadByJobId.get(sig.jobId)}
                isFocused={activeProjectId === sig.jobId}
                spotlightDimmed={!match}
                onFocus={onFocusJob}
              />
            );
          })}
        </div>

        {fieldModel.unlinkedLeads.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            {fieldModel.unlinkedLeads.map((ls) => {
              const raw = leadsById.get(ls.leadId);
              return (
                <LeadEntity
                  key={`mob-lead-${ls.leadId}`}
                  leadSignal={ls}
                  areaM2={raw?.roofAreaM2}
                  estimatedValueNZD={raw?.estimatedValueNZD}
                  onSelect={onSelectLeadEntity}
                />
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
