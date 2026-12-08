import React, { useMemo } from 'react';
import { JobSignal, LeadSignal, OperationPulse } from '../../ops/signals';
import { BENCH_TEXT } from '../../ui/tokens';
import { formatCompactMoney } from './JobEntity';
import {
  FieldSpotlightFilter,
  PortfolioMetrics,
  SelectedFieldEntity
} from './VisionCoreTypes';

interface Props {
  pulse: OperationPulse;
  orderedJobs: JobSignal[];
  unlinkedLeads: LeadSignal[];
  metrics: PortfolioMetrics;
  selected: SelectedFieldEntity | null;
  hoveredId: string | null;
  activeFilter: FieldSpotlightFilter;
  searchQuery: string;
  onHoverId: (id: string | null) => void;
  onSelectEntity: (entity: SelectedFieldEntity) => void;
  onOpenJob: (signal: JobSignal) => void;
  onOpenLead: (leadSignal: LeadSignal) => void;
}

type StreamHubId = 'attention' | 'fabrication' | 'commercial' | 'onsite';

interface PositionedNode {
  id: string;
  hubId: StreamHubId;
  entity: SelectedFieldEntity;
  label: string;
  sublabel: string;
  severity: JobSignal['severity'];
  isBlocked: boolean;
  matches: boolean;
  x: number;
  y: number;
}

const HUBS: { id: StreamHubId; label: string; y: number }[] = [
  { id: 'attention', label: 'Action', y: 56 },
  { id: 'fabrication', label: 'Fabrication', y: 122 },
  { id: 'commercial', label: 'Commercial', y: 188 },
  { id: 'onsite', label: 'On-Site', y: 254 }
];

function classifyHub(sig: JobSignal): StreamHubId {
  if (sig.severity === 'blocked' || sig.timeSeverity === 'overdue') return 'attention';
  if (sig.stage === 'active_onsite' || sig.stage === 'qa_snagging' || sig.stage === 'completed') {
    return 'onsite';
  }
  if (sig.stage === 'quoting' || sig.stage === 'quote_sent') return 'commercial';
  return 'fabrication';
}

export const SynapticTopologyField: React.FC<Props> = ({
  pulse,
  orderedJobs,
  unlinkedLeads,
  metrics,
  selected,
  hoveredId,
  activeFilter,
  searchQuery,
  onHoverId,
  onSelectEntity,
  onOpenJob,
  onOpenLead
}) => {
  const q = searchQuery.trim().toLowerCase();

  const doesJobMatch = (sig: JobSignal): boolean => {
    if (q) {
      const hay = `${sig.address || ''} ${sig.title} ${sig.clientName || ''} ${sig.projectNumber} ${sig.profile}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (activeFilter === 'blocked') {
      return sig.severity === 'blocked' || sig.timeSeverity === 'overdue';
    }
    if (activeFilter === 'commercial') {
      return (
        sig.stage === 'quoting' ||
        sig.stage === 'quote_sent' ||
        sig.quoteStatus === 'sent' ||
        sig.quoteStatus === 'accepted'
      );
    }
    if (activeFilter === 'schedule') {
      return Boolean(sig.rollFormDueAt || sig.installWindowStart || sig.scheduleLabel);
    }
    if (activeFilter === 'enquiries') {
      return false;
    }
    return true;
  };

  const doesLeadMatch = (ls: LeadSignal): boolean => {
    if (q) {
      const hay = `${ls.address || ''} ${ls.clientName} ${ls.stageLabel}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    if (activeFilter === 'enquiries') return true;
    if (activeFilter === 'blocked') return ls.severity === 'blocked';
    if (activeFilter !== 'all') return false;
    return true;
  };

  const { nodes, hubCounts } = useMemo(() => {
    const items: Omit<PositionedNode, 'x' | 'y'>[] = [
      ...orderedJobs.map((sig) => ({
        id: `job:${sig.jobId}`,
        hubId: classifyHub(sig),
        entity: { kind: 'job', signal: sig } as SelectedFieldEntity,
        label: (sig.address || sig.title).split(',')[0].slice(0, 17),
        sublabel: formatCompactMoney(sig.contractValueNZD),
        severity: sig.severity,
        isBlocked: sig.severity === 'blocked',
        matches: doesJobMatch(sig)
      })),
      ...unlinkedLeads.slice(0, 4).map((ls) => ({
        id: `lead:${ls.leadId}`,
        hubId: 'commercial' as StreamHubId,
        entity: { kind: 'lead', leadSignal: ls } as SelectedFieldEntity,
        label: (ls.address || ls.clientName).split(',')[0].slice(0, 17),
        sublabel: ls.stageLabel,
        severity: ls.severity,
        isBlocked: ls.severity === 'blocked',
        matches: doesLeadMatch(ls)
      }))
    ];

    const total = Math.max(items.length, 1);
    const counts: Record<StreamHubId, number> = {
      attention: 0,
      fabrication: 0,
      commercial: 0,
      onsite: 0
    };
    items.forEach((it) => {
      counts[it.hubId] += 1;
    });

    // Fan nodes smoothly in a balanced curved arc on the right side (Image 2 signature fan-out)
    const positioned: PositionedNode[] = items
      .slice()
      .sort((a, b) => {
        const ha = HUBS.findIndex((h) => h.id === a.hubId);
        const hb = HUBS.findIndex((h) => h.id === b.hubId);
        return ha - hb;
      })
      .map((it, idx) => {
        const t = total === 1 ? 0.5 : idx / (total - 1);
        const y = 30 + t * 246;
        const arcOffset = Math.sin(t * Math.PI) * 34;
        const x = 352 + arcOffset;
        return { ...it, x, y };
      });

    return { nodes: positioned, hubCounts: counts };
  }, [orderedJobs, unlinkedLeads, activeFilter, q]);

  const selectedNodeId =
    selected?.kind === 'job'
      ? `job:${selected.signal.jobId}`
      : selected?.kind === 'lead'
      ? `lead:${selected.leadSignal.leadId}`
      : null;

  const activeNodeId = hoveredId || selectedNodeId;
  const activeNode = nodes.find((n) => n.id === activeNodeId) || nodes[0];
  const coreX = 88;
  const coreY = 142;
  const hubX = 216;

  return (
    <div className="archtech-vision-card rounded-[20px] p-4 flex flex-col justify-between h-full relative overflow-hidden">
      {/* Subtle studio emerald/sapphire radial floor glow behind sphere */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -left-10 top-6 w-64 h-64 rounded-full bg-[radial-gradient(circle,rgba(14,165,233,0.18)_0%,rgba(16,185,129,0.06)_50%,transparent_75%)]"
      />

      <div className="flex items-center justify-between gap-2 z-10">
        <div>
          <h3 className="text-xs font-semibold text-white tracking-tight">
            Operations Nerve Field
          </h3>
          <p className="text-[11px] text-slate-400">
            Click node to spotlight · Double-click to open
          </p>
        </div>
        <span className={`text-[11px] font-semibold text-amber-300 ${BENCH_TEXT.numeric}`}>
          {nodes.filter((n) => n.matches).length}/{nodes.length} active
        </span>
      </div>

      {/* Pure Interactive Vector Synaptic Graph + Radar Core */}
      <div className="relative flex-1 min-h-[215px] my-1">
        <svg
          viewBox="0 0 530 300"
          className="w-full h-full select-none"
          role="img"
          aria-label="Operations synaptic topology graph"
        >
          <defs>
            <radialGradient id="visionSphereCore" cx="38%" cy="32%" r="65%">
              <stop offset="0%" stopColor="#e0f2fe" />
              <stop offset="35%" stopColor="#38bdf8" />
              <stop offset="72%" stopColor="#0075ff" />
              <stop offset="100%" stopColor="#08143b" />
            </radialGradient>
            <radialGradient id="visionSphereAura" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="rgba(56, 189, 248, 0.34)" />
              <stop offset="65%" stopColor="rgba(0, 117, 255, 0.1)" />
              <stop offset="100%" stopColor="rgba(0, 117, 255, 0)" />
            </radialGradient>
            <linearGradient id="goldFilament" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#fde68a" stopOpacity="0.95" />
              <stop offset="55%" stopColor="#f59e0b" stopOpacity="0.85" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.8" />
            </linearGradient>
          </defs>

          {/* Image 3 Concentric Radar Rings + Image 2 Pulsing Sphere Halo */}
          <circle cx={coreX} cy={coreY} r={76} fill="url(#visionSphereAura)" />
          <circle
            cx={coreX}
            cy={coreY}
            r={66}
            fill="none"
            stroke="rgba(56, 189, 248, 0.14)"
            strokeDasharray="3 4"
          />
          <circle
            cx={coreX}
            cy={coreY}
            r={48}
            fill="none"
            stroke="rgba(125, 211, 252, 0.25)"
          />
          <circle
            cx={coreX}
            cy={coreY}
            r={34}
            fill="none"
            stroke="rgba(251, 191, 36, 0.35)"
            strokeWidth={1.2}
          />
          {/* Crosshairs */}
          <line
            x1={coreX - 72}
            y1={coreY}
            x2={coreX + 72}
            y2={coreY}
            stroke="rgba(148,163,184,0.12)"
          />
          <line
            x1={coreX}
            y1={coreY - 72}
            x2={coreX}
            y2={coreY + 72}
            stroke="rgba(148,163,184,0.12)"
          />

          {/* Core -> Hub Bezier Filaments */}
          {HUBS.map((hub) => {
            const isHubActive = activeNode?.hubId === hub.id;
            const d = `M ${coreX + 26} ${coreY} C ${coreX + 78} ${coreY}, ${hubX - 70} ${hub.y}, ${hubX - 38} ${hub.y}`;
            return (
              <path
                key={`core-hub-${hub.id}`}
                d={d}
                fill="none"
                stroke={isHubActive ? '#fbbf24' : 'rgba(148, 163, 184, 0.25)'}
                strokeWidth={isHubActive ? 1.8 : 1}
              />
            );
          })}

          {/* Hub -> Node Curved Gold/Cyan Bezier Filaments (Image 2 signature) */}
          {nodes.map((node) => {
            const hub = HUBS.find((h) => h.id === node.hubId) || HUBS[1];
            const isActive = activeNode?.id === node.id;
            const c1x = hubX + 78;
            const c2x = node.x - 58;
            const d = `M ${hubX + 38} ${hub.y} C ${c1x} ${hub.y}, ${c2x} ${node.y}, ${node.x - 8} ${node.y}`;
            return (
              <path
                key={`fil-${node.id}`}
                d={d}
                fill="none"
                stroke={
                  isActive
                    ? 'url(#goldFilament)'
                    : node.isBlocked
                    ? 'rgba(251, 113, 133, 0.45)'
                    : node.matches
                    ? 'rgba(251, 191, 36, 0.34)'
                    : 'rgba(148, 163, 184, 0.12)'
                }
                strokeWidth={isActive ? 2 : 1.05}
              />
            );
          })}

          {/* Central 3D Luminous Core Sphere */}
          <circle cx={coreX} cy={coreY} r={24} fill="url(#visionSphereCore)" />
          <text
            x={coreX}
            y={coreY + 4}
            textAnchor="middle"
            className="fill-white text-[12px] font-bold font-mono tabular-nums pointer-events-none"
          >
            {metrics.fleetReadinessPct}%
          </text>

          {/* Stream Hubs (Image 2 Compact Center Nodes) */}
          {HUBS.map((hub) => {
            const isHubActive = activeNode?.hubId === hub.id;
            const count = hubCounts[hub.id];
            return (
              <g key={hub.id} transform={`translate(${hubX}, ${hub.y})`}>
                <rect
                  x={-40}
                  y={-18}
                  width={80}
                  height={36}
                  rx={10}
                  fill={isHubActive ? 'rgba(251, 191, 36, 0.14)' : 'rgba(6, 11, 40, 0.92)'}
                  stroke={isHubActive ? '#fbbf24' : 'rgba(255, 255, 255, 0.12)'}
                  strokeWidth={isHubActive ? 1.4 : 1}
                />
                <text
                  x={-30}
                  y={-1}
                  className="fill-white text-[11px] font-bold font-mono tabular-nums"
                >
                  {count}
                </text>
                <text
                  x={-30}
                  y={11}
                  className="fill-slate-400 text-[9px] font-medium"
                >
                  {hub.label}
                </text>
              </g>
            );
          })}

          {/* Spatial Build / Enquiry Leaves (Minimal Luminous Dots + Labels, Zero Lists) */}
          {nodes.map((node) => {
            const isActive = activeNode?.id === node.id;
            const dotColor = node.isBlocked
              ? '#fb7185'
              : node.entity.kind === 'lead'
              ? '#a5b4fc'
              : node.severity === 'healthy'
              ? '#34d399'
              : '#38bdf8';

            return (
              <g
                key={node.id}
                transform={`translate(${node.x}, ${node.y})`}
                className="cursor-pointer"
                opacity={node.matches ? 1 : 0.28}
                onMouseEnter={() => onHoverId(node.id)}
                onMouseLeave={() => onHoverId(null)}
                onClick={() => onSelectEntity(node.entity)}
                onDoubleClick={() => {
                  if (node.entity.kind === 'job') onOpenJob(node.entity.signal);
                  else onOpenLead(node.entity.leadSignal);
                }}
              >
                <rect x={-12} y={-11} width={155} height={22} fill="transparent" />
                {isActive && (
                  <circle cx={0} cy={0} r={9} fill={dotColor} fillOpacity={0.25} />
                )}
                <circle
                  cx={0}
                  cy={0}
                  r={isActive ? 5 : 3.8}
                  fill={dotColor}
                  stroke={isActive ? '#ffffff' : 'none'}
                  strokeWidth={1.3}
                />
                <text
                  x={11}
                  y={3.5}
                  className={`text-[10.5px] font-medium ${
                    isActive ? 'fill-white font-semibold' : 'fill-slate-200'
                  }`}
                >
                  {node.label}
                </text>
                <text
                  x={124}
                  y={3.5}
                  textAnchor="end"
                  className={`text-[9.5px] font-mono tabular-nums ${
                    node.isBlocked ? 'fill-rose-300' : 'fill-sky-300'
                  }`}
                >
                  {node.sublabel}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Image 3 Bottom Core Telemetry Trio */}
      <div className="grid grid-cols-3 gap-2 pt-2 border-t border-white/[0.06] z-10">
        <div>
          <div className={`text-sm font-bold text-sky-300 ${BENCH_TEXT.numeric}`}>
            {metrics.totalAreaM2.toLocaleString()}m²
          </div>
          <div className="text-[10px] text-slate-400">Footprint</div>
        </div>
        <div>
          <div className={`text-sm font-bold text-cyan-300 ${BENCH_TEXT.numeric}`}>
            {pulse.totals.inMotion}
          </div>
          <div className="text-[10px] text-slate-400">In Motion</div>
        </div>
        <div>
          <div
            className={`text-sm font-bold ${BENCH_TEXT.numeric} ${
              metrics.totalConflicts > 0 ? 'text-rose-400' : 'text-emerald-400'
            }`}
          >
            {metrics.totalConflicts}
          </div>
          <div className="text-[10px] text-slate-400">Conflicts</div>
        </div>
      </div>
    </div>
  );
};
