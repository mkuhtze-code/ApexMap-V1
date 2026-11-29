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

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">
            Schedule &amp; Site
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Coordinate crew install dates and capture on-site roof measures and updates.
          </p>
        </div>

        <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-200/70 border border-slate-200 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setSubView('schedule')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              subView === 'schedule'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Crew Schedule</span>
          </button>
          <button
            type="button"
            onClick={() => setSubView('onsite')}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
              subView === 'onsite'
                ? 'bg-white text-slate-900 shadow-2xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>Onsite Field Hub</span>
          </button>
        </div>
      </div>

      {subView === 'schedule' ? (
        <ScheduleCalendar
          projects={projects}
          teamMembers={teamMembers}
          onUpdateProject={onUpdateProject}
          onOpenProjectDetails={onOpenProjectDetails}
        />
      ) : (
        <OnsiteJobHub
          projects={projects}
          onUpdateProject={onUpdateProject}
          initialProjectId={selectedProjectId}
          teamMembers={teamMembers}
          inspections={inspections}
          onAddInspection={onAddInspection}
        />
      )}
    </div>
  );
};
