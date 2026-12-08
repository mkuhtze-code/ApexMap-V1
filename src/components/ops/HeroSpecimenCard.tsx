import React from 'react';
import {
  ArrowRight,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Compass,
  DollarSign,
  Layers,
  Ruler
} from 'lucide-react';
import { Lead, Project } from '../../types/crm';
import { JobSignal, LeadSignal } from '../../ops/signals';
import { BENCH_FOCUS_RING, BENCH_TEXT } from '../../ui/tokens';
import {
  deriveJobProgress,
  formatCompactMoney,
  getColorsteelSwatch,
  RoofSpecimenSvg
} from './JobEntity';
import { SignalSeverityMark } from './SignalNodeRow';
import { SelectedFieldEntity } from './VisionCoreTypes';

interface Props {
  selected: SelectedFieldEntity | null;
  orderedJobs: JobSignal[];
  projectById: Map<string, Project>;
  leadsById: Map<string, Lead>;
  linkedLeadByJobId: Map<string, LeadSignal>;
  onSelectEntity: (entity: SelectedFieldEntity) => void;
  onOpenJob: (signal: JobSignal) => void;
  onOpenLead: (leadSignal: LeadSignal) => void;
}

export const HeroSpecimenCard: React.FC<Props> = ({
  selected,
  orderedJobs,
  projectById,
  leadsById,
  linkedLeadByJobId,
  onSelectEntity,
  onOpenJob,
  onOpenLead
}) => {
  if (!selected) {
    return (
      <div className="archtech-vision-card-hero rounded-[20px] p-5 flex items-center justify-center text-xs text-slate-400 h-full">
        Select a node on the field to inspect its telemetry.
      </div>
    );
  }

  const cycleJob = (dir: -1 | 1) => {
    if (orderedJobs.length === 0) return;
    if (selected.kind !== 'job') {
      onSelectEntity({ kind: 'job', signal: orderedJobs[0] });
      return;
    }
    const idx = orderedJobs.findIndex((s) => s.jobId === selected.signal.jobId);
    const nextIdx = (Math.max(0, idx) + dir + orderedJobs.length) % orderedJobs.length;
    onSelectEntity({ kind: 'job', signal: orderedJobs[nextIdx] });
  };

  if (selected.kind === 'lead') {
    const ls = selected.leadSignal;
    const raw = leadsById.get(ls.leadId);
    const street = (ls.address || ls.clientName).split(',')[0];

    return (
      <div className="archtech-vision-card-hero rounded-[20px] p-5 flex flex-col justify-between gap-4 h-full relative overflow-hidden">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] text-indigo-300 font-medium">
              <Compass className="w-3.5 h-3.5 shrink-0" />
              <span>Enquiry Spotlight</span>
              <span className="text-slate-600">·</span>
              <SignalSeverityMark severity={ls.severity} label={ls.severityLabel} />
            </div>
            <h2 className="mt-1.5 text-xl font-bold text-white tracking-tight truncate">
              {street}
            </h2>
            <p className="text-xs text-slate-300 truncate">{ls.clientName}</p>
          </div>

          <button
            type="button"
            onClick={() => cycleJob(1)}
            className={`px-2.5 h-8 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/[0.1] text-[11px] font-medium text-slate-200 cursor-pointer shrink-0 ${BENCH_FOCUS_RING}`}
          >
            Inspect Builds →
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="archtech-vision-well rounded-2xl p-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] text-slate-400">Estimated Value</div>
              <div className={`text-base font-bold text-white mt-0.5 ${BENCH_TEXT.numeric}`}>
                {raw?.estimatedValueNZD ? formatCompactMoney(raw.estimatedValueNZD) : '—'}
              </div>
            </div>
            <DollarSign className="w-4 h-4 text-sky-400 shrink-0" />
          </div>
          <div className="archtech-vision-well rounded-2xl p-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] text-slate-400">Roof Scope</div>
              <div className={`text-base font-bold text-white mt-0.5 ${BENCH_TEXT.numeric}`}>
                {raw?.roofAreaM2 ? `${raw.roofAreaM2} m²` : 'TBC'}
              </div>
            </div>
            <Layers className="w-4 h-4 text-cyan-400 shrink-0" />
          </div>
          <div className="archtech-vision-well rounded-2xl p-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] text-slate-400">Pipeline Stage</div>
              <div className="text-xs font-semibold text-white mt-0.5 truncate">
                {ls.stageLabel}
              </div>
            </div>
            <Compass className="w-4 h-4 text-indigo-400 shrink-0" />
          </div>
          <div className="archtech-vision-well rounded-2xl p-3 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] text-slate-400">Follow-up</div>
              <div
                className={`text-xs font-semibold mt-0.5 ${BENCH_TEXT.numeric} ${
                  ls.isOverdue ? 'text-rose-400' : 'text-emerald-300'
                }`}
              >
                {ls.isOverdue ? `${ls.daysOverdue}d overdue` : ls.followUpLabel}
              </div>
            </div>
            <Calendar className="w-4 h-4 text-amber-400 shrink-0" />
          </div>
        </div>

        <div className="flex items-center justify-between gap-3 pt-1">
          <span className="text-[11px] text-slate-300 truncate">
            Next: <strong className="text-white">{ls.nextAction.label}</strong>
          </span>
          <button
            type="button"
            onClick={() => onOpenLead(ls)}
            className={`min-h-[44px] sm:min-h-0 sm:h-9 px-4 rounded-xl archtech-vision-badge text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 ${BENCH_FOCUS_RING}`}
          >
            <span>Explore details</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    );
  }

  const sig = selected.signal;
  const project = projectById.get(sig.jobId);
  const linkedLead = linkedLeadByJobId.get(sig.jobId);
  const swatch = getColorsteelSwatch(sig.colorName);
  const progress = deriveJobProgress(sig, project);
  const street = (sig.address || sig.title).split(',')[0];
  const jobIdx = orderedJobs.findIndex((s) => s.jobId === sig.jobId);
  const nextSchedule =
    sig.timeSummaryLabel ||
    sig.scheduleLabel ||
    (sig.rollFormDueAt ? `RF ${sig.rollFormDueAt.slice(5)}` : 'Unscheduled');

  return (
    <div className="archtech-vision-card-hero rounded-[20px] p-5 flex flex-col justify-between gap-3.5 h-full relative overflow-hidden">
      {/* Top Specimen Identity + Architectural Render Split (Image 1 Hero + Image 2 Inspector) */}
      <div className="grid grid-cols-12 gap-3 items-center min-h-[128px]">
        <div className="col-span-7 min-w-0 flex flex-col justify-between h-full">
          <div>
            <div className="flex items-center gap-2 text-[11px] text-slate-300">
              <span className={`font-semibold text-sky-300 ${BENCH_TEXT.numeric}`}>
                {sig.projectNumber}
              </span>
              <span className="text-slate-600">·</span>
              <SignalSeverityMark severity={sig.severity} label={sig.severityLabel} />
              <span className="text-slate-600">·</span>
              <span className="text-slate-200 truncate">{sig.stageLabel}</span>
            </div>

            <h2 className="mt-1.5 text-[21px] leading-tight font-bold text-white tracking-tight truncate">
              {street}
            </h2>
            <p className="mt-0.5 text-xs text-slate-300 truncate">
              {sig.clientName}
              {linkedLead ? ` · Enquiry: ${linkedLead.stageLabel}` : ''}
            </p>
          </div>

          <div className="mt-3 flex items-center gap-2">
            <span
              className="w-2.5 h-2.5 rounded-[3px] border border-white/30 shrink-0"
              style={{ backgroundColor: swatch.hex }}
            />
            <span className="text-[11px] font-medium text-slate-200 truncate">
              {sig.profile} · {swatch.label}
            </span>
          </div>
        </div>

        {/* Floating Luminous Architectural Roof Wireframe */}
        <div className="col-span-5 h-full flex flex-col justify-between items-end">
          <div className="flex items-center gap-1 z-10">
            <span className={`text-[10px] text-slate-400 mr-1 ${BENCH_TEXT.numeric}`}>
              {jobIdx >= 0 ? `${jobIdx + 1}/${orderedJobs.length}` : ''}
            </span>
            <button
              type="button"
              onClick={() => cycleJob(-1)}
              aria-label="Previous build"
              className={`w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.08] flex items-center justify-center text-slate-300 hover:text-white cursor-pointer ${BENCH_FOCUS_RING}`}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => cycleJob(1)}
              aria-label="Next build"
              className={`w-7 h-7 rounded-lg bg-white/[0.06] hover:bg-white/[0.14] border border-white/[0.08] flex items-center justify-center text-slate-300 hover:text-white cursor-pointer ${BENCH_FOCUS_RING}`}
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="w-full h-[84px] drop-shadow-[0_0_18px_rgba(56,189,248,0.28)]">
            <RoofSpecimenSvg signal={sig} project={project} swatchHex={swatch.hex} />
          </div>
        </div>
      </div>

      {/* Image 2 Signature 2x2 Recessed Telemetry Matrix */}
      <div className="grid grid-cols-2 gap-2.5">
        <div className="archtech-vision-well rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] text-slate-400">Contract</div>
            <div className={`text-sm font-bold text-white mt-0.5 ${BENCH_TEXT.numeric}`}>
              {formatCompactMoney(sig.contractValueNZD)}
            </div>
          </div>
          <DollarSign className="w-4 h-4 text-sky-400 shrink-0" />
        </div>

        <div className="archtech-vision-well rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] text-slate-400">Footprint &amp; Pitch</div>
            <div className={`text-sm font-bold text-white mt-0.5 ${BENCH_TEXT.numeric}`}>
              {sig.areaM2}m² · {sig.pitchDeg}°
            </div>
          </div>
          <Ruler className="w-4 h-4 text-cyan-400 shrink-0" />
        </div>

        <div className="archtech-vision-well rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] text-slate-400">Build Progress</div>
            <div className={`text-sm font-bold text-emerald-300 mt-0.5 ${BENCH_TEXT.numeric}`}>
              {progress}% · {sig.deliveryLabel || 'Set delivery'}
            </div>
          </div>
          <Layers className="w-4 h-4 text-emerald-400 shrink-0" />
        </div>

        <div className="archtech-vision-well rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] text-slate-400">Schedule Pulse</div>
            <div
              className={`text-xs font-semibold mt-0.5 truncate ${BENCH_TEXT.numeric} ${
                sig.timeSeverity === 'overdue'
                  ? 'text-rose-400'
                  : sig.timeSeverity === 'due_soon'
                  ? 'text-amber-300'
                  : 'text-slate-100'
              }`}
            >
              {nextSchedule}
            </div>
          </div>
          <Calendar className="w-4 h-4 text-amber-400 shrink-0" />
        </div>
      </div>

      {/* Next deterministic action + Explore button */}
      <div className="flex items-center justify-between gap-3 pt-0.5">
        <div className="min-w-0 text-[11px] text-slate-300 truncate">
          {sig.conflictMessages.length > 0 ? (
            <span className="text-rose-300 font-medium">{sig.conflictMessages[0]}</span>
          ) : (
            <span>
              Next: <strong className="text-white font-semibold">{sig.nextAction.label}</strong>
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => onOpenJob(sig)}
          className={`min-h-[44px] sm:min-h-0 sm:h-9 px-4 rounded-xl archtech-vision-badge hover:brightness-110 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-[filter] ${BENCH_FOCUS_RING}`}
        >
          <span>Open Job Workspace</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
