import React from 'react';
import { Calendar, Camera, CheckCircle2, CloudRain, Hammer, Layers, ShieldCheck } from 'lucide-react';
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
      title: 'Strip & Underlay',
      summary: 'Edge protection, section strip, breathable underlay',
      icon: Hammer,
      done: pct >= 30 || isComplete,
      active: isOnsite && pct < 30
    },
    {
      day: 'Day 2',
      title: 'Weather-Tight Sheets',
      summary: 'New long-run sheets & flashings sealed overnight',
      icon: Layers,
      done: pct >= 70 || isComplete,
      active: isOnsite && pct >= 30 && pct < 70
    },
    {
      day: 'Day 3+',
      title: 'Finish & Sign-off',
      summary: 'Ridges, penetrations, magnetic sweep & PS3',
      icon: ShieldCheck,
      done: isComplete,
      active: isOnsite && pct >= 70
    }
  ];

  return (
    <div className="space-y-3">
      {/* Today's Plan Single-Line Summary */}
      <div className="px-3 py-2.5 rounded-xl bg-slate-950/90 border border-sky-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 min-w-0">
          <CloudRain className="w-4 h-4 text-sky-400 shrink-0" />
          <span className="font-semibold text-sky-300 shrink-0">Today&apos;s plan:</span>
          <span className="text-slate-100 truncate">
            {latestTodayPlan
              ? latestTodayPlan.note
              : isComplete
              ? 'Roof complete, swept, and PS3 signed off.'
              : isOnsite
              ? 'Section-by-section install — weather-tight before close.'
              : 'Weather-tight staged re-roof sequence confirmed.'}
          </span>
        </div>
        {(latestTodayPlan?.date || showDeliveryDate || showInstallDate) && (
          <span className="text-[11px] font-mono text-slate-400 shrink-0 flex items-center gap-2 tabular-nums">
            <Calendar className="w-3.5 h-3.5 text-slate-500" />
            {latestTodayPlan?.date ? (
              <span>{formatDate(latestTodayPlan.date)}</span>
            ) : showInstallDate && project.installStartDate ? (
              <span>Start {formatDate(project.installStartDate)}</span>
            ) : showDeliveryDate && project.deliveryDate ? (
              <span>Delivery {formatDate(project.deliveryDate)}</span>
            ) : null}
          </span>
        )}
      </div>

      {/* Simple Day 1 / Day 2 / Day 3+ Visual Strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
        {days.map((step) => {
          const Icon = step.icon;
          return (
            <div
              key={step.day}
              className={`px-3 py-2.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                step.done
                  ? 'bg-emerald-950/20 border-emerald-500/35'
                  : step.active
                  ? 'bg-sky-950/25 border-sky-500/45'
                  : 'bg-slate-900/60 border-slate-800'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 mt-0.5 ${
                  step.done ? 'text-emerald-400' : step.active ? 'text-sky-400' : 'text-slate-500'
                }`}
              />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-[11px] text-slate-400">{step.day}</span>
                  {step.done ? (
                    <span className="text-[11px] font-semibold text-emerald-400 flex items-center gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Done</span>
                    </span>
                  ) : step.active ? (
                    <span className="text-[11px] font-semibold text-sky-300">Active</span>
                  ) : null}
                </div>
                <div className="font-bold text-white mt-0.5">{step.title}</div>
                <div className="text-[11px] text-slate-400 mt-0.5">{step.summary}</div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Approved Site Progress Log */}
      {approvedNotes.length > 1 && (
        <div className="space-y-1">
          {approvedNotes.slice(1, 4).map((n) => (
            <div
              key={n.id}
              className="px-3 py-1.5 rounded-lg bg-slate-900/70 border border-slate-800 text-xs flex items-center justify-between gap-2"
            >
              <span className="text-slate-200 truncate">{n.note}</span>
              <span className="text-[11px] font-mono text-slate-500 shrink-0 tabular-nums">
                {formatDate(n.date)}
              </span>
            </div>
          ))}
        </div>
      )}

      {/* Approved Site Photos */}
      {showPhotos && approvedPhotos.length > 0 && (
        <div className="space-y-1.5">
          <div className="text-[11px] font-semibold text-slate-400 flex items-center gap-1.5">
            <Camera className="w-3.5 h-3.5" />
            <span>Site Photos ({approvedPhotos.length})</span>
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
                <div className="px-2 py-1 text-[10px] text-slate-300 truncate">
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
