import React from 'react';
import { ArrowRight } from 'lucide-react';
import { Lead, Project } from '../../types/crm';
import { JobSignal, LeadSignal } from '../../ops/signals';
import { BENCH_FOCUS_RING, BENCH_TEXT } from '../../ui/tokens';
import {
  deriveJobProgress,
  formatCompactMoney,
  getColorsteelSwatch,
  RoofSpecimenSvg
} from './JobEntity';
import { SelectedFieldItem } from './OrbitalRadarCanvas';
import { SignalSeverityMark } from './SignalNodeRow';

interface Props {
  selectedItem: SelectedFieldItem | null;
  projectById: Map<string, Project>;
  leadsById: Map<string, Lead>;
  linkedLeadByJobId: Map<string, LeadSignal>;
  onOpenJob: (signal: JobSignal) => void;
  onOpenLead: (leadSignal: LeadSignal) => void;
}

export const SpecimenSpotlight: React.FC<Props> = ({
  selectedItem,
  projectById,
  leadsById,
  linkedLeadByJobId,
  onOpenJob,
  onOpenLead
}) => {
  if (!selectedItem) {
    return (
      <div className="h-full rounded-2xl border border-white/[0.08] bg-[#071123]/85 backdrop-blur-xl p-5 flex items-center justify-center text-xs text-slate-400">
        Select any node on the orbital radar to inspect its roof specimen.
      </div>
    );
  }

  if (selectedItem.kind === 'lead') {
    const ls = selectedItem.leadSignal;
    const raw = leadsById.get(ls.leadId);
    return (
      <div
        className="h-full rounded-2xl border border-indigo-400/25 bg-[#071124]/90 backdrop-blur-xl p-4 flex flex-col justify-between gap-3"
        style={{
          backgroundImage:
            'radial-gradient(circle at 88% 12%, rgba(99, 102, 241, 0.16), transparent 48%)'
        }}
      >
        <div className="space-y-3">
          <div className="flex items-center justify-between text-[11px]">
            <div className="flex items-center gap-1.5 text-indigo-300">
              <SignalSeverityMark severity={ls.severity} label={ls.severityLabel} />
              <span>·</span>
              <span>Enquiry</span>
              <span>·</span>
              <span>{ls.stageLabel}</span>
            </div>
            <span className={`text-slate-400 ${BENCH_TEXT.numeric}`}>{raw?.region || ''}</span>
          </div>

          <div>
            <h2 className="text-lg font-semibold text-white leading-tight truncate">
              {(ls.address || ls.clientName).split(',')[0]}
            </h2>
            <div className="mt-0.5 text-xs text-slate-400 truncate">
              {ls.clientName}
              {raw?.companyOrArchitect ? ` · ${raw.companyOrArchitect}` : ''}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3">
              <div className="text-[10px] text-slate-400">Est. Value</div>
              <div className={`mt-1 text-base font-semibold text-white ${BENCH_TEXT.numeric}`}>
                {formatCompactMoney(raw?.estimatedValueNZD || 0)}
              </div>
              <div className={`text-[11px] text-indigo-300 ${BENCH_TEXT.numeric}`}>
                {raw?.roofAreaM2 || 0} m² · {raw?.pitchDegrees || 0}°
              </div>
            </div>
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-3">
              <div className="text-[10px] text-slate-400">Next Follow-Up</div>
              <div
                className={`mt-1 text-base font-semibold ${BENCH_TEXT.numeric} ${
                  ls.isOverdue ? 'text-rose-300' : 'text-white'
                }`}
              >
                {ls.followUpLabel}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {raw?.windZone || 'Wind'} · {raw?.exposureZone || 'Exposure'}
              </div>
            </div>
            <div className="col-span-2 rounded-xl bg-white/[0.03] border border-white/[0.07] p-3">
              <div className="text-[10px] text-slate-400">Specified Profile &amp; Alloy</div>
              <div className="mt-1 text-xs font-medium text-slate-200 truncate">
                {raw?.profilePreferred || 'Pending profile'}
              </div>
              <div className="text-[11px] text-slate-400 truncate">
                {raw?.materialPreferred || 'Material pending'}
              </div>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onOpenLead(ls)}
          className={`w-full min-h-[44px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors ${BENCH_FOCUS_RING}`}
        >
          <span>{ls.nextAction.label}</span>
          <ArrowRight className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  const sig = selectedItem.signal;
  const project = projectById.get(sig.jobId);
  const linkedLead = linkedLeadByJobId.get(sig.jobId);
  const swatch = getColorsteelSwatch(sig.colorName);
  const progress = deriveJobProgress(sig, project);

  return (
    <div
      className="h-full rounded-2xl border border-sky-400/20 bg-[#071124]/90 backdrop-blur-xl p-4 flex flex-col justify-between gap-3"
      style={{
        backgroundImage:
          'radial-gradient(circle at 86% 10%, rgba(56, 189, 248, 0.16), transparent 50%)'
      }}
    >
      <div className="space-y-2.5">
        {/* Identity Header */}
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 text-[11px]">
              <SignalSeverityMark severity={sig.severity} label={sig.severityLabel} />
              <span className="text-slate-600">·</span>
              <span className="text-sky-300 font-medium">{sig.stageLabel}</span>
              <span className="text-slate-600">·</span>
              <span className={`text-slate-400 ${BENCH_TEXT.numeric}`}>
                {sig.projectNumber}
              </span>
            </div>
            <h2 className="mt-1 text-lg font-semibold text-white leading-tight truncate">
              {(sig.address || sig.title).split(',')[0]}
            </h2>
            <div className="text-xs text-slate-400 truncate">
              {project?.region || sig.clientName}
              {project?.architect ? ` · ${project.architect}` : ''}
            </div>
          </div>

          <div className="text-right shrink-0">
            <div className={`text-lg font-semibold text-sky-300 ${BENCH_TEXT.numeric}`}>
              {progress}%
            </div>
            <div className="text-[10px] text-slate-400">Progress</div>
          </div>
        </div>

        {/* High-Fidelity Architectural Roof Blueprint Window */}
        <div
          className="h-[104px] rounded-xl border border-white/[0.08] bg-[#040914] px-3 py-2 relative flex items-center justify-center overflow-hidden"
          style={{
            backgroundImage:
              'radial-gradient(rgba(148,163,184,0.14) 1px, transparent 1px)',
            backgroundSize: '12px 12px'
          }}
        >
          <RoofSpecimenSvg signal={sig} project={project} swatchHex={swatch.hex} />
          <div className="absolute bottom-2 right-2.5 flex items-center gap-1.5 text-[10px] text-slate-300">
            <span
              aria-hidden="true"
              className="w-2 h-2 rounded-[2px] border border-white/25"
              style={{ backgroundColor: swatch.hex }}
            />
            <span className="truncate max-w-[150px]">{sig.colorName}</span>
          </div>
        </div>

        {/* 2x2 Precision Glass Telemetry Cells */}
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-2.5">
            <div className="text-[10px] text-slate-400">Contract Value</div>
            <div className={`mt-0.5 text-sm font-semibold text-white ${BENCH_TEXT.numeric}`}>
              {formatCompactMoney(sig.contractValueNZD)}
            </div>
            <div className={`text-[10px] text-sky-300 ${BENCH_TEXT.numeric}`}>
              {sig.areaM2} m² · {sig.pitchDeg}° pitch
            </div>
          </div>

          <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-2.5">
            <div className="text-[10px] text-slate-400">Logistics &amp; Dates</div>
            <div
              className={`mt-0.5 text-xs font-semibold truncate ${
                sig.timeSeverity === 'overdue'
                  ? 'text-rose-300'
                  : sig.logisticsFlags.missingDeliveryMethod ||
                    sig.logisticsFlags.missingSiteAccessNote
                  ? 'text-amber-300'
                  : 'text-emerald-300'
              }`}
            >
              {sig.deliveryLabel || 'Delivery unset'}
            </div>
            <div className={`text-[10px] text-slate-400 truncate ${BENCH_TEXT.numeric}`}>
              {sig.timeSummaryLabel ||
                (sig.rollFormDueAt
                  ? `RF ${sig.rollFormDueAt.slice(5)}`
                  : sig.scheduleLabel || 'Not scheduled')}
            </div>
          </div>

          <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-2.5">
            <div className="text-[10px] text-slate-400">Readiness Circuit</div>
            <div className={`mt-1 flex items-center gap-2 text-[10px] ${BENCH_TEXT.numeric}`}>
              {[
                {
                  l: 'G',
                  ok: sig.hasGeometry && sig.geometryConflictCount === 0,
                  bad: sig.geometryConflictCount > 0
                },
                {
                  l: 'F',
                  ok: sig.flashingsReady,
                  bad: sig.flashingConflictCount > 0
                },
                { l: 'O', ok: sig.orderReady, bad: false },
                {
                  l: 'Q',
                  ok: sig.quoteStatus === 'accepted',
                  warn: sig.quoteStatus === 'sent'
                }
              ].map((g) => (
                <span key={g.l} className="inline-flex items-center gap-1 text-slate-300">
                  <span
                    className={`w-2 h-2 rounded-[2px] ${
                      g.bad
                        ? 'bg-rose-400'
                        : g.ok
                        ? 'bg-emerald-400'
                        : g.warn
                        ? 'bg-sky-400'
                        : 'bg-slate-700'
                    }`}
                  />
                  {g.l}
                </span>
              ))}
            </div>
            <div className="text-[10px] text-slate-400 truncate mt-0.5">
              {sig.profile.replace('Archtech ', '')}
            </div>
          </div>

          <div className="rounded-xl bg-white/[0.03] border border-white/[0.07] p-2.5">
            <div className="text-[10px] text-slate-400">
              {sig.conflictMessages.length > 0 ? 'Conflict' : 'Client & Enquiry'}
            </div>
            {sig.conflictMessages.length > 0 ? (
              <div className="mt-0.5 text-[11px] font-medium text-rose-300 line-clamp-2">
                {sig.conflictMessages[0]}
              </div>
            ) : (
              <>
                <div className="mt-0.5 text-xs font-semibold text-slate-200 truncate">
                  {sig.clientName}
                </div>
                <div className="text-[10px] text-indigo-300 truncate">
                  {linkedLead ? `Enquiry: ${linkedLead.stageLabel}` : project?.windZone || 'NZBC'}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Primary Action CTA */}
      <button
        type="button"
        onClick={() => onOpenJob(sig)}
        className={`w-full min-h-[44px] px-4 rounded-xl text-white text-xs font-semibold inline-flex items-center justify-center gap-2 cursor-pointer transition-colors ${
          sig.severity === 'blocked'
            ? 'bg-rose-600 hover:bg-rose-500'
            : 'bg-sky-600 hover:bg-sky-500'
        } ${BENCH_FOCUS_RING}`}
      >
        <span>{sig.nextAction.label}</span>
        <ArrowRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
