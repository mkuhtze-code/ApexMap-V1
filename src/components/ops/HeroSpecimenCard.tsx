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

export type SelectedFieldEntity =
  | { kind: 'job'; signal: JobSignal }
  | { kind: 'lead'; leadSignal: LeadSignal };

interface Props {
  selected: SelectedFieldEntity | null;
  orderedJobs: JobSignal[];
  projectById: Map<string, Project>;
  leadsById: Map<string, Lead>;
  linkedLeadByJobId: Map<string, LeadSignal>;
  onSelectEntity: (entity: SelectedFieldEntity) => void;
  onOpenJob: (signal: JobSignal) => void;
  onQuickAction: (signal: JobSignal) => void;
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
  onQuickAction,
  onOpenLead
}) => {
  if (!selected) {
    return (
      <div className="archtech-vision-card-hero rounded-xl p-4 flex items-center justify-center text-xs text-slate-400">
        Select a job or lead to preview its roof metrics and next action.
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
      <div className="archtech-vision-card-hero rounded-xl p-4 flex flex-col justify-between gap-3.5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] text-slate-300 font-medium">
              <Compass className="w-3.5 h-3.5 shrink-0 text-slate-400" />
              <span>Lead</span>
              <span className="text-slate-600">·</span>
              <SignalSeverityMark severity={ls.severity} label={ls.severityLabel} />
            </div>
            <h2 className="mt-1 text-lg font-bold text-white tracking-tight truncate">
              {street}
            </h2>
            <p className="text-xs text-slate-300 truncate">{ls.clientName}</p>
          </div>

          <button
            type="button"
            onClick={() => cycleJob(1)}
            className={`px-2.5 h-8 rounded-lg bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-slate-200 cursor-pointer shrink-0 ${BENCH_FOCUS_RING}`}
          >
            Show jobs →
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="archtech-vision-well rounded-lg p-2.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] text-slate-400">Est. value</div>
              <div className={`text-sm font-bold text-white mt-0.5 ${BENCH_TEXT.numeric}`}>
                {raw?.estimatedValueNZD ? formatCompactMoney(raw.estimatedValueNZD) : '—'}
              </div>
            </div>
            <DollarSign className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </div>
          <div className="archtech-vision-well rounded-lg p-2.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] text-slate-400">Roof area</div>
              <div className={`text-sm font-bold text-white mt-0.5 ${BENCH_TEXT.numeric}`}>
                {raw?.roofAreaM2 ? `${raw.roofAreaM2} m²` : 'TBC'}
              </div>
            </div>
            <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </div>
          <div className="archtech-vision-well rounded-lg p-2.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] text-slate-400">Stage</div>
              <div className="text-xs font-semibold text-white mt-0.5 truncate">
                {ls.stageLabel}
              </div>
            </div>
            <Compass className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </div>
          <div className="archtech-vision-well rounded-lg p-2.5 flex items-center justify-between gap-2">
            <div>
              <div className="text-[10px] text-slate-400">Follow-up</div>
              <div
                className={`text-xs font-semibold mt-0.5 ${BENCH_TEXT.numeric} ${
                  ls.isOverdue ? 'text-rose-400' : 'text-emerald-400'
                }`}
              >
                {ls.isOverdue ? `${ls.daysOverdue}d overdue` : ls.followUpLabel}
              </div>
            </div>
            <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={() => onOpenLead(ls)}
            className={`min-h-[40px] sm:min-h-0 sm:h-8 px-3.5 rounded-lg bg-sky-700 hover:bg-sky-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0 transition-colors ${BENCH_FOCUS_RING}`}
          >
            <span>{ls.nextAction.label}</span>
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
    (sig.rollFormDueAt ? `Roll-form ${sig.rollFormDueAt.slice(5)}` : 'Unscheduled');
  const totalConflicts = sig.geometryConflictCount + sig.flashingConflictCount;

  return (
    <div className="archtech-vision-card-hero rounded-xl p-4 flex flex-col justify-between gap-3">
      <div className="grid grid-cols-12 gap-3 items-start">
        <div className="col-span-7 min-w-0 flex flex-col justify-between">
          <div>
            <div className="flex items-center gap-1.5 text-[11px] text-slate-300 flex-wrap">
              <span className={`font-semibold text-slate-200 ${BENCH_TEXT.numeric}`}>
                {sig.projectNumber}
              </span>
              <span className="text-slate-600">·</span>
              <SignalSeverityMark severity={sig.severity} label={sig.severityLabel} />
              <span className="text-slate-600">·</span>
              <span className="text-slate-200 truncate">{sig.stageLabel}</span>
            </div>

            <h2 className="mt-1 text-lg leading-tight font-bold text-white tracking-tight truncate">
              {street}
            </h2>
            <p className="mt-0.5 text-xs text-slate-300 truncate">
              {sig.clientName}
              {linkedLead ? ` · Lead: ${linkedLead.stageLabel}` : ''}
            </p>
          </div>

          <div className="mt-2.5 flex items-center gap-2">
            <span
              className="w-2.5 h-2.5 rounded-[3px] border border-white/25 shrink-0"
              style={{ backgroundColor: swatch.hex }}
            />
            <span className="text-[11px] font-medium text-slate-300 truncate">
              {sig.profile} · {swatch.label}
            </span>
          </div>
        </div>

        <div className="col-span-5 flex flex-col justify-between items-end gap-2">
          <div className="flex items-center gap-1">
            <span className={`text-[10px] text-slate-400 mr-1 ${BENCH_TEXT.numeric}`}>
              {jobIdx >= 0 ? `${jobIdx + 1}/${orderedJobs.length}` : ''}
            </span>
            <button
              type="button"
              onClick={() => cycleJob(-1)}
              aria-label="Previous job"
              className={`w-7 h-7 rounded-md bg-slate-800/80 hover:bg-slate-700 border border-slate-700 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer ${BENCH_FOCUS_RING}`}
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => cycleJob(1)}
              aria-label="Next job"
              className={`w-7 h-7 rounded-md bg-slate-800/80 hover:bg-slate-700 border border-slate-700 flex items-center justify-center text-slate-300 hover:text-white cursor-pointer ${BENCH_FOCUS_RING}`}
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="w-full h-[70px]">
            <RoofSpecimenSvg signal={sig} project={project} swatchHex={swatch.hex} />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <div className="archtech-vision-well rounded-lg px-3 py-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] text-slate-400">Roof area &amp; pitch</div>
            <div className={`text-sm font-bold text-white mt-0.5 ${BENCH_TEXT.numeric}`}>
              {sig.areaM2} m² · {sig.pitchDeg} °
            </div>
          </div>
          <Ruler className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </div>

        <div className="archtech-vision-well rounded-lg px-3 py-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] text-slate-400">Contract</div>
            <div className={`text-sm font-bold text-white mt-0.5 ${BENCH_TEXT.numeric}`}>
              {formatCompactMoney(sig.contractValueNZD)}
            </div>
          </div>
          <DollarSign className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </div>

        <div className="archtech-vision-well rounded-lg px-3 py-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] text-slate-400">Progress &amp; delivery</div>
            <div className={`text-xs font-semibold text-slate-200 mt-0.5 truncate ${BENCH_TEXT.numeric}`}>
              {progress}% · {sig.deliveryLabel || 'Delivery unset'}
            </div>
          </div>
          <Layers className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </div>

        <div className="archtech-vision-well rounded-lg px-3 py-2 flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-[10px] text-slate-400">Schedule</div>
            <div
              className={`text-xs font-semibold mt-0.5 truncate ${BENCH_TEXT.numeric} ${
                sig.timeSeverity === 'overdue'
                  ? 'text-rose-400'
                  : sig.timeSeverity === 'due_soon'
                  ? 'text-amber-300'
                  : 'text-slate-200'
              }`}
            >
              {nextSchedule}
            </div>
          </div>
          <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
        </div>
      </div>

      {(totalConflicts > 0 || sig.completenessBlockerCount > 0 || sig.conflictMessages.length > 0) && (
        <div className="rounded-lg bg-rose-950/35 border border-rose-500/35 px-3 py-2 text-[11px] text-rose-200 space-y-0.5">
          {sig.conflictMessages.length > 0 ? (
            sig.conflictMessages.map((msg, i) => (
              <div key={i} className="truncate">
                {msg}
              </div>
            ))
          ) : (
            <div>
              {totalConflicts} conflict{totalConflicts === 1 ? '' : 's'}
              {sig.completenessBlockerCount > 0
                ? ` · ${sig.completenessBlockerCount} blocker${sig.completenessBlockerCount === 1 ? '' : 's'}`
                : ''}
            </div>
          )}
        </div>
      )}

      <div className="flex items-center justify-between gap-2 pt-0.5 flex-wrap">
        <button
          type="button"
          onClick={() => onQuickAction(sig)}
          className={`min-h-[38px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-600/80 text-sky-300 hover:text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${BENCH_FOCUS_RING}`}
        >
          <span>{sig.nextAction.label}</span>
          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
        </button>

        <button
          type="button"
          onClick={() => onOpenJob(sig)}
          className={`min-h-[38px] sm:min-h-0 sm:h-8 px-3.5 rounded-lg bg-sky-700 hover:bg-sky-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 transition-colors ${BENCH_FOCUS_RING}`}
        >
          <span>Open job</span>
          <ArrowRight className="w-3.5 h-3.5 shrink-0" />
        </button>
      </div>
    </div>
  );
};
