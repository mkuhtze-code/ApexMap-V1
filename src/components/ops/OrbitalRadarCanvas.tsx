import React, { useMemo } from 'react';
import { Lead, Project } from '../../types/crm';
import { JobSignal, LeadSignal, OperationPulse } from '../../ops/signals';
import { BENCH_FOCUS_RING, BENCH_TEXT } from '../../ui/tokens';
import { deriveJobProgress, formatCompactMoney, getColorsteelSwatch } from './JobEntity';

export type OrbitBucket = 'execution' | 'commercial' | 'enquiries';

export type SelectedFieldItem =
  | { kind: 'job'; signal: JobSignal }
  | { kind: 'lead'; leadSignal: LeadSignal };

interface OrbitalNode {
  id: string;
  orbit: OrbitBucket;
  kind: 'job' | 'lead';
  shortLabel: string;
  metricBadge: string;
  severity: 'blocked' | 'attention' | 'healthy';
  swatchHex: string;
  xPct: number;
  yPct: number;
  rightSide: boolean;
  stageMatchKey: string;
  jobSignal?: JobSignal;
  leadSignal?: LeadSignal;
}

interface Props {
  pulse: OperationPulse;
  projects: Project[];
  unlinkedLeads: LeadSignal[];
  leadsById: Map<string, Lead>;
  totalContractNZD: number;
  totalAreaM2: number;
  selectedItem: SelectedFieldItem | null;
  hoveredId: string | null;
  activeOrbitFilter: OrbitBucket | null;
  activeStageFilter: string | null;
  searchQuery: string;
  onHoverId: (id: string | null) => void;
  onInspectItem: (item: SelectedFieldItem) => void;
  onOpenJob: (signal: JobSignal) => void;
  onOpenLead: (leadSignal: LeadSignal) => void;
  onClearFilters: () => void;
}

const ORBIT_RADII: Record<OrbitBucket, number> = {
  execution: 19,
  commercial: 31,
  enquiries: 42
};

const ORBIT_PHASE_DEG: Record<OrbitBucket, number> = {
  execution: -90,
  commercial: -48,
  enquiries: -22
};

function classifyOrbit(sig: JobSignal): OrbitBucket {
  if (
    sig.severity === 'blocked' ||
    sig.timeSeverity === 'overdue' ||
    sig.stage === 'active_onsite' ||
    sig.stage === 'qa_snagging' ||
    sig.stage === 'completed' ||
    sig.stage === 'pre_start'
  ) {
    return 'execution';
  }
  return 'commercial';
}

function getStageBucketKey(stage: JobSignal['stage']): string {
  switch (stage) {
    case 'enquiry_measure':
      return 'measure';
    case 'quoting':
    case 'quote_sent':
      return 'quoting';
    case 'pre_start':
      return 'pre_start';
    case 'active_onsite':
      return 'onsite';
    case 'qa_snagging':
    case 'completed':
      return 'qa_done';
  }
}

export const OrbitalRadarCanvas: React.FC<Props> = ({
  pulse,
  projects,
  unlinkedLeads,
  leadsById,
  totalContractNZD,
  totalAreaM2,
  selectedItem,
  hoveredId,
  activeOrbitFilter,
  activeStageFilter,
  searchQuery,
  onHoverId,
  onInspectItem,
  onOpenJob,
  onOpenLead,
  onClearFilters
}) => {
  const projectById = useMemo(() => {
    const map = new Map<string, Project>();
    projects.forEach((p) => map.set(p.id, p));
    return map;
  }, [projects]);

  const nodes = useMemo(() => {
    const buckets: Record<OrbitBucket, Omit<OrbitalNode, 'xPct' | 'yPct' | 'rightSide'>[]> = {
      execution: [],
      commercial: [],
      enquiries: []
    };

    pulse.signals.forEach((sig) => {
      const orbit = classifyOrbit(sig);
      const proj = projectById.get(sig.jobId);
      const progress = deriveJobProgress(sig, proj);
      const street = (sig.address || sig.title).split(',')[0];
      const words = street.replace(/^\d+\s+/, '').split(/\s+/);
      const shortLabel = words.slice(0, 2).join(' ');

      buckets[orbit].push({
        id: `job:${sig.jobId}`,
        orbit,
        kind: 'job',
        shortLabel: shortLabel || sig.projectNumber,
        metricBadge: `${progress}%`,
        severity: sig.severity,
        swatchHex: getColorsteelSwatch(sig.colorName).hex,
        stageMatchKey: getStageBucketKey(sig.stage),
        jobSignal: sig
      });
    });

    unlinkedLeads.forEach((ls) => {
      const raw = leadsById.get(ls.leadId);
      const street = (ls.address || ls.clientName).split(',')[0];
      const words = street.replace(/^\d+\s+/, '').split(/\s+/);
      const shortLabel = words.slice(0, 2).join(' ');
      buckets.enquiries.push({
        id: `lead:${ls.leadId}`,
        orbit: 'enquiries',
        kind: 'lead',
        shortLabel: shortLabel || ls.clientName.split(' ')[0],
        metricBadge: formatCompactMoney(raw?.estimatedValueNZD || 0),
        severity: ls.severity,
        swatchHex: '#818cf8',
        stageMatchKey: 'enquiries',
        leadSignal: ls
      });
    });

    const positioned: OrbitalNode[] = [];
    (['execution', 'commercial', 'enquiries'] as OrbitBucket[]).forEach((orbit) => {
      const list = buckets[orbit];
      const r = ORBIT_RADII[orbit];
      const phase = ORBIT_PHASE_DEG[orbit];
      const count = list.length;

      list.forEach((item, idx) => {
        const angleDeg = phase + (idx / Math.max(count, 1)) * 360;
        const rad = (angleDeg * Math.PI) / 180;
        const xPct = 50 + r * Math.cos(rad);
        const yPct = 50 + r * Math.sin(rad);
        positioned.push({
          ...item,
          xPct,
          yPct,
          rightSide: Math.cos(rad) >= -0.05
        });
      });
    });

    return positioned;
  }, [pulse.signals, unlinkedLeads, projectById, leadsById]);

  const selectedId =
    selectedItem?.kind === 'job'
      ? `job:${selectedItem.signal.jobId}`
      : selectedItem?.kind === 'lead'
      ? `lead:${selectedItem.leadSignal.leadId}`
      : null;

  const activeFocusId = hoveredId || selectedId;
  const activeNode = nodes.find((n) => n.id === activeFocusId) || null;
  const q = searchQuery.trim().toLowerCase();

  const isHighlighted = (node: OrbitalNode): boolean => {
    if (q) {
      const hay = [
        node.shortLabel,
        node.jobSignal?.address,
        node.jobSignal?.clientName,
        node.jobSignal?.projectNumber,
        node.leadSignal?.address,
        node.leadSignal?.clientName
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (activeOrbitFilter && node.orbit !== activeOrbitFilter) return false;
    if (activeStageFilter && node.stageMatchKey !== activeStageFilter) return false;
    return true;
  };

  return (
    <div
      className="relative w-full h-full min-h-[340px] rounded-2xl border border-sky-400/15 bg-[#050c1b]/95 overflow-hidden select-none flex items-center justify-center"
      style={{
        backgroundImage:
          'radial-gradient(circle at 50% 50%, rgba(14, 165, 233, 0.14) 0%, rgba(30, 58, 138, 0.08) 42%, transparent 72%)'
      }}
    >
      {/* Top-Left Orbit Legend */}
      <div className="absolute top-3 left-3.5 z-10 flex items-center gap-3 text-[10px] text-slate-400">
        <span className="inline-flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
          <span>Execution</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-cyan-300" />
          <span>Design / Quote</span>
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="w-1.5 h-1.5 rounded-full bg-indigo-400" />
          <span>Enquiries</span>
        </span>
      </div>

      {/* Top-Right Interaction Hint */}
      <div className="absolute top-3 right-3.5 z-10 text-[10px] text-slate-500">
        Hover inspect · Double-click open
      </div>

      {/* True Square Polar Field */}
      <div className="relative w-full max-w-[460px] aspect-square">
        {/* Concentric Orbital Grid & Target Vectors */}
        <svg viewBox="0 0 100 100" className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true">
          {/* Crosshairs */}
          <line x1="6" y1="50" x2="94" y2="50" stroke="rgba(148,163,184,0.1)" strokeWidth="0.25" />
          <line x1="50" y1="6" x2="50" y2="94" stroke="rgba(148,163,184,0.1)" strokeWidth="0.25" />

          {/* Orbital Rings */}
          <circle
            cx="50"
            cy="50"
            r={ORBIT_RADII.execution}
            fill="none"
            stroke="rgba(56,189,248,0.22)"
            strokeWidth="0.35"
          />
          <circle
            cx="50"
            cy="50"
            r={ORBIT_RADII.commercial}
            fill="none"
            stroke="rgba(34,211,238,0.18)"
            strokeDasharray="1.2 1.2"
            strokeWidth="0.35"
          />
          <circle
            cx="50"
            cy="50"
            r={ORBIT_RADII.enquiries}
            fill="none"
            stroke="rgba(129,140,248,0.16)"
            strokeDasharray="0.8 1.4"
            strokeWidth="0.35"
          />

          {/* Faint Radial Spokes + Illuminated Focus Beam */}
          {nodes.map((node) => {
            const isActive = activeFocusId === node.id;
            const lit = isHighlighted(node);
            const beamColor =
              node.severity === 'blocked'
                ? '#fb7185'
                : node.kind === 'lead'
                ? '#818cf8'
                : '#38bdf8';

            return (
              <line
                key={`spoke-${node.id}`}
                x1="50"
                y1="50"
                x2={node.xPct}
                y2={node.yPct}
                stroke={isActive ? beamColor : 'rgba(148,163,184,0.12)'}
                strokeWidth={isActive ? 0.65 : 0.25}
                strokeOpacity={isActive ? 0.9 : lit ? 0.4 : 0.12}
              />
            );
          })}

          {/* Target Reticle on Active Orbital Node */}
          {activeNode && (
            <circle
              cx={activeNode.xPct}
              cy={activeNode.yPct}
              r={4.2}
              fill="none"
              stroke={
                activeNode.severity === 'blocked'
                  ? '#fb7185'
                  : activeNode.kind === 'lead'
                  ? '#818cf8'
                  : '#38bdf8'
              }
              strokeWidth="0.45"
              strokeDasharray="1.5 1"
            />
          )}
        </svg>

        {/* Center Archtech Nucleus */}
        <button
          type="button"
          onClick={onClearFilters}
          title="Reset spotlight filters"
          style={{ left: '50%', top: '50%' }}
          className={`absolute -translate-x-1/2 -translate-y-1/2 w-[92px] h-[92px] rounded-full border ${
            pulse.totals.blocked > 0
              ? 'border-rose-400/50 bg-[#140e1d]/90'
              : 'border-sky-400/45 bg-[#08152b]/95'
          } backdrop-blur-md flex flex-col items-center justify-center text-center cursor-pointer transition-transform hover:scale-105 z-10 ${BENCH_FOCUS_RING}`}
        >
          <span className="text-[9px] font-medium text-sky-300">Archtech Core</span>
          <span className={`text-sm font-semibold text-white leading-tight ${BENCH_TEXT.numeric}`}>
            {formatCompactMoney(totalContractNZD)}
          </span>
          <span className={`text-[9px] text-slate-400 ${BENCH_TEXT.numeric}`}>
            {totalAreaM2.toLocaleString()} m²
          </span>
        </button>

        {/* Orbital Nodes */}
        {nodes.map((node) => {
          const isSelected = selectedId === node.id;
          const isHovered = hoveredId === node.id;
          const lit = isHighlighted(node);

          const dotBg =
            node.severity === 'blocked'
              ? 'bg-rose-400 shadow-[0_0_12px_rgba(251,113,133,0.85)]'
              : node.kind === 'lead'
              ? 'bg-indigo-400 shadow-[0_0_10px_rgba(129,140,248,0.7)]'
              : node.orbit === 'execution'
              ? 'bg-sky-400 shadow-[0_0_10px_rgba(56,189,248,0.75)]'
              : 'bg-cyan-300 shadow-[0_0_10px_rgba(103,232,249,0.7)]';

          return (
            <button
              key={node.id}
              type="button"
              onClick={() => {
                if (node.kind === 'job' && node.jobSignal) {
                  onInspectItem({ kind: 'job', signal: node.jobSignal });
                } else if (node.kind === 'lead' && node.leadSignal) {
                  onInspectItem({ kind: 'lead', leadSignal: node.leadSignal });
                }
              }}
              onDoubleClick={() => {
                if (node.kind === 'job' && node.jobSignal) {
                  onOpenJob(node.jobSignal);
                } else if (node.kind === 'lead' && node.leadSignal) {
                  onOpenLead(node.leadSignal);
                }
              }}
              onMouseEnter={() => {
                onHoverId(node.id);
                if (node.kind === 'job' && node.jobSignal) {
                  onInspectItem({ kind: 'job', signal: node.jobSignal });
                } else if (node.kind === 'lead' && node.leadSignal) {
                  onInspectItem({ kind: 'lead', leadSignal: node.leadSignal });
                }
              }}
              onMouseLeave={() => onHoverId(null)}
              style={{ left: `${node.xPct}%`, top: `${node.yPct}%` }}
              className={`absolute -translate-x-1/2 -translate-y-1/2 z-20 cursor-pointer group focus:outline-none ${
                lit ? 'opacity-100' : 'opacity-20 hover:opacity-85'
              } transition-opacity duration-150`}
            >
              {/* Luminous Orbit Dot */}
              <span
                className={`block w-3 h-3 rounded-full border border-white/75 transition-transform duration-150 ${dotBg} ${
                  isSelected || isHovered ? 'scale-125 ring-2 ring-white/40' : 'group-hover:scale-125'
                }`}
              />

              {/* Outward Radiating Short Beacon Label (never a stacked list row!) */}
              <span
                className={`absolute top-1/2 -translate-y-1/2 whitespace-nowrap pointer-events-none px-1.5 py-0.5 rounded-md transition-colors ${
                  node.rightSide ? 'left-4 text-left' : 'right-4 text-right'
                } ${
                  isSelected || isHovered
                    ? 'bg-[#0b1933]/95 border border-sky-400/50 text-white'
                    : 'bg-[#050c1b]/75 text-slate-300 group-hover:text-white'
                }`}
              >
                <span className="text-[10px] font-medium leading-none">{node.shortLabel}</span>
                <span className={`ml-1 text-[9px] text-sky-300 ${BENCH_TEXT.numeric}`}>
                  {node.metricBadge}
                </span>
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};
