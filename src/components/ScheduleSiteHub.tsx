import React, { useState, useEffect } from 'react';
import { Calendar, Smartphone } from 'lucide-react';
import { Project, SiteVisitInspection, TeamMember } from '../types/crm';
import { ScheduleCalendar } from './ScheduleCalendar';
import { OnsiteJobHub } from './OnsiteJobHub';

export type ScheduleSiteSubView = 'schedule' | 'onsite';

interface Props {
  initialView?: ScheduleSiteSubView;
  projects: Project[];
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
    <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 border border-slate-200">
      <button
        type="button"
        onClick={() => setSubView('schedule')}
        className={`inline-flex items-center gap-1.5 px-2.5 min-h-[32px] rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          subView === 'schedule'
            ? 'bg-white text-slate-900 shadow-2xs'
            : 'text-slate-600 hover:text-slate-900'
        }`}
      >
        <Calendar className="w-3.5 h-3.5" />
        <span>Schedule</span>
      </button>
      <button
        type="button"
        onClick={() => setSubView('onsite')}
        className={`inline-flex items-center gap-1.5 px-2.5 min-h-[32px] rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
          subView === 'onsite'
            ? 'bg-white text-slate-900 shadow-2xs'
            : 'text-slate-600 hover:text-slate-900'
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
        teamMembers={teamMembers}
        onUpdateProject={onUpdateProject}
        onOpenProjectDetails={onOpenProjectDetails}
        headerSwitcher={modeSwitcher}
      />
    );
  }

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between gap-2 bg-white border border-slate-200 rounded-xl px-3 py-2">
        {modeSwitcher}
        <span className="text-[11px] font-medium text-slate-500 truncate">
          On-site checklist, photos &amp; site updates
        </span>
      </div>

      <OnsiteJobHub
        projects={projects}
        onUpdateProject={onUpdateProject}
        initialProjectId={selectedProjectId}
        teamMembers={teamMembers}
        inspections={inspections}
        onAddInspection={onAddInspection}
      />
    </div>
  );
};
