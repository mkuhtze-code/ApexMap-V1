import React, { useState, useEffect } from 'react';
import { Calendar, Smartphone } from 'lucide-react';
import { Project, Quote, SiteVisitInspection, TeamMember } from '../types/crm';
import { ScheduleCalendar } from './ScheduleCalendar';
import { OnsiteJobHub } from './OnsiteJobHub';
import {
  BENCH_BORDERS,
  BENCH_SURFACES,
  BENCH_TEXT
} from '../ui/tokens';

export type ScheduleSiteSubView = 'schedule' | 'onsite';

interface Props {
  initialView?: ScheduleSiteSubView;
  projects: Project[];
  quotes?: Quote[];
  teamMembers: TeamMember[];
  selectedProjectId: string;
  inspections: SiteVisitInspection[];
  onUpdateProject: (updated: Project) => void;
  onOpenProjectDetails: (projectId: string) => void;
  onAddInspection: (inspection: SiteVisitInspection) => void;
}

export const ScheduleSiteHub: React.FC<Props> = ({
  initialView = 'schedule',
  projects,
  quotes = [],
  teamMembers,
  selectedProjectId,
  inspections,
  onUpdateProject,
  onOpenProjectDetails,
  onAddInspection
}) => {
  const [subView, setSubView] = useState<ScheduleSiteSubView>(initialView);

  useEffect(() => {
    setSubView(initialView);
  }, [initialView]);

  const modeSwitcher = (
    <div className={`inline-flex items-center p-0.5 rounded-lg ${BENCH_SURFACES.surface} border ${BENCH_BORDERS.hairline}`}>
      <button
        type="button"
        onClick={() => setSubView('schedule')}
        className={`inline-flex items-center gap-1.5 px-2.5 min-h-[38px] sm:min-h-[30px] rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          subView === 'schedule'
            ? 'bg-sky-600/25 text-white border border-sky-500/45'
            : `${BENCH_TEXT.secondary} hover:text-white border border-transparent`
        }`}
      >
        <Calendar className="w-3.5 h-3.5" />
        <span>Schedule</span>
      </button>
      <button
        type="button"
        onClick={() => setSubView('onsite')}
        className={`inline-flex items-center gap-1.5 px-2.5 min-h-[38px] sm:min-h-[30px] rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          subView === 'onsite'
            ? 'bg-sky-600/25 text-white border border-sky-500/45'
            : `${BENCH_TEXT.secondary} hover:text-white border border-transparent`
        }`}
      >
        <Smartphone className="w-3.5 h-3.5" />
        <span>Field Sheet</span>
      </button>
    </div>
  );

  if (subView === 'schedule') {
    return (
      <ScheduleCalendar
        projects={projects}
        quotes={quotes}
        teamMembers={teamMembers}
        onUpdateProject={onUpdateProject}
        onOpenProjectDetails={onOpenProjectDetails}
        headerSwitcher={modeSwitcher}
      />
    );
  }

  return (
    <div className={`flex-1 min-h-0 flex flex-col ${BENCH_SURFACES.canvas} overflow-hidden`}>
      <div className={`flex items-center justify-between gap-2 ${BENCH_SURFACES.chrome} border-b ${BENCH_BORDERS.hairline} px-3 sm:px-4 py-2 shrink-0`}>
        {modeSwitcher}
        <span className={`text-xs ${BENCH_TEXT.secondary} truncate`}>
          On-site checklist, photos &amp; site updates
        </span>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5 sm:p-4">
        <OnsiteJobHub
          projects={projects}
          onUpdateProject={onUpdateProject}
          initialProjectId={selectedProjectId}
          teamMembers={teamMembers}
          inspections={inspections}
          onAddInspection={onAddInspection}
        />
      </div>
    </div>
  );
};
