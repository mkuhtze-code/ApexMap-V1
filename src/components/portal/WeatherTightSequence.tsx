import React from 'react';
import { Calendar, Camera, CheckCircle2, CloudRain, ShieldCheck } from 'lucide-react';
import { Project, ProjectProgressNote, SitePhoto } from '../../types/crm';
import { formatDate } from '../../utils/formatters';

interface Props {
  project: Project;
  approvedNotes: ProjectProgressNote[];
  approvedPhotos: SitePhoto[];
  showPhotos: boolean;
  showInstallDate: boolean;
  showDeliveryDate: boolean;
}

export const WeatherTightSequence: React.FC<Props> = ({
  project,
  approvedNotes,
  approvedPhotos,
  showPhotos,
  showInstallDate,
  showDeliveryDate
}) => {
  const pct = project.progressPercent || 0;
  const isComplete = project.status === 'completed' || pct >= 95;
  const isOnsite = project.status === 'in_progress' || project.status === 'snagging' || (pct > 0 && !isComplete);

  const latestTodayPlan = approvedNotes[0];

  const days = [
    {
      day: 'Day 1',
      title: 'Edge protection & strip / open',
      detail:
        'Scaffold safety rail check, controlled removal of old roofing section-by-section, timber purlin check & breathable underlay roll-out.',
      done: pct >= 30 || isComplete,
      active: isOnsite && pct < 30
    },
    {
      day: 'Day 2',
      title: 'Underlay, flashings & first sheets',
      detail:
        'Roof planes progressively enclosed with new long-run sheets and apron/barge flashings. Your home stays weather-tight overnight.',
      done: pct >= 70 || isComplete,
      active: isOnsite && pct >= 30 && pct < 70
    },
    {
      day: 'Day 3+',
      title: 'Complete roof & magnetic sweep',
      detail:
        'Final ridge/hip cappings, penetration boots, gutter cleanout, full magnetic swarf sweep of lawns & driveways, and LBP PS3 sign-off.',
      done: isComplete,
      active: isOnsite && pct >= 70
    }
  ];

  return (
    <div className="space-y-4">
      {/* Live Today's Plan Banner */}
      <div className="p-3.5 rounded-xl bg-slate-950/90 border border-sky-500/30 space-y-1.5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-bold text-sky-300 flex items-center gap-1.5">
            <CloudRain className="w-4 h-4" />
            <span>Today&apos;s plan on site</span>
          </span>
          {latestTodayPlan?.date && (
            <span className="text-[11px] font-mono text-slate-400">
              {formatDate(latestTodayPlan.date)} · {latestTodayPlan.author}
            </span>
          )}
        </div>
        <p className="text-xs sm:text-sm text-slate-100 leading-relaxed">
          {latestTodayPlan
            ? latestTodayPlan.note
            : isComplete
            ? 'All roofing works, flashings, and magnetic clean-up completed and signed off.'
            : isOnsite
            ? 'Crew working strictly section-by-section so exposed framing is covered before close of day.'
            : 'Pre-start sequence confirmed: materials scheduled and roof strip will only open areas we can make weather-tight the same day.'}
        </p>
      </div>

      {/* Weather-tight guarantee callout */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-lg bg-emerald-950/30 border border-emerald-500/25 text-xs text-emerald-200">
        <span className="flex items-center gap-2 font-medium">
          <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
          <span>Home remains weather-tight overnight at every stage of the re-roof.</span>
        </span>
        {(showDeliveryDate || showInstallDate) && (
          <span className="text-[11px] font-mono text-emerald-300/90 flex items-center gap-2 tabular-nums">
            <Calendar className="w-3.5 h-3.5" />
            {showDeliveryDate && project.deliveryDate && (
              <span>Materials: {formatDate(project.deliveryDate)}</span>
            )}
            {showInstallDate && project.installStartDate && (
              <span>Install start: {formatDate(project.installStartDate)}</span>
            )}
          </span>
        )}
      </div>

      {/* Visual Day-by-Day NZ Sequence */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
        {days.map((step) => (
          <div
            key={step.day}
            className={`p-3 rounded-xl border text-xs space-y-1.5 ${
              step.done
                ? 'bg-emerald-950/20 border-emerald-500/35'
                : step.active
                ? 'bg-sky-950/25 border-sky-500/45'
                : 'bg-slate-900/60 border-slate-800'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-mono font-bold text-[11px] text-slate-400 uppercase">
                {step.day}
              </span>
              {step.done ? (
                <span className="text-[11px] font-semibold text-emerald-400 flex items-center gap-1">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Done</span>
                </span>
              ) : step.active ? (
                <span className="text-[11px] font-semibold text-sky-300">Active</span>
              ) : (
                <span className="text-[11px] text-slate-500">Scheduled</span>
              )}
            </div>
            <div className="font-bold text-white">{step.title}</div>
            <p className="text-[11px] text-slate-400 leading-relaxed">{step.detail}</p>
          </div>
        ))}
      </div>

      {/* Approved Site Progress History */}
      {approvedNotes.length > 1 && (
        <div className="space-y-1.5 pt-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Recent Site Log
          </div>
          <div className="space-y-1.5">
            {approvedNotes.slice(1, 5).map((n) => (
              <div
                key={n.id}
                className="px-3 py-2 rounded-lg bg-slate-900/70 border border-slate-800 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-1"
              >
                <span className="text-slate-200">{n.note}</span>
                <span className="text-[11px] font-mono text-slate-500 shrink-0">
                  {formatDate(n.date)} · {n.author}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Approved Site Photos */}
      {showPhotos && approvedPhotos.length > 0 && (
        <div className="space-y-2 pt-1">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
            <Camera className="w-3.5 h-3.5" />
            <span>Verified Site Photos ({approvedPhotos.length})</span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {approvedPhotos.slice(0, 8).map((ph) => (
              <div
                key={ph.id}
                className="rounded-lg overflow-hidden bg-slate-900 border border-slate-800"
              >
                <img
                  src={ph.url}
                  alt={ph.caption}
                  className="w-full aspect-video object-cover"
                />
                <div className="p-1.5 text-[10px] text-slate-300 truncate">
                  {ph.caption || ph.phase}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
