import React, { useState, useEffect } from 'react';
import { Calendar, Smartphone } from 'lucide-react';
import { Project, Quote, SiteVisitInspection, TeamMember } from '../types/crm';
import { ScheduleCalendar } from './ScheduleCalendar';
import { OnsiteJobHub } from './OnsiteJobHub';
import { cn } from '../ui/primitives';
import { UI_FOCUS_RING } from '../ui/tokens';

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
    <div className="inline-flex items-center gap-0.5 rounded-md border border-line bg-sunken p-0.5">
      <button
        type="button"
        onClick={() => setSubView('schedule')}
        aria-pressed={subView === 'schedule'}
        className={cn(
          'inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-3 text-xs font-semibold transition-colors md:min-h-[32px]',
          subView === 'schedule'
            ? 'border-cobalt/30 bg-cobalt-tint text-cobalt'
            : 'border-transparent text-ink-2 hover:bg-raised hover:text-ink',
          UI_FOCUS_RING
        )}
      >
        <Calendar aria-hidden="true" className="h-3.5 w-3.5" />
        <span>Schedule</span>
      </button>
      <button
        type="button"
        onClick={() => setSubView('onsite')}
        aria-pressed={subView === 'onsite'}
        className={cn(
          'inline-flex min-h-[44px] shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-md border px-3 text-xs font-semibold transition-colors md:min-h-[32px]',
          subView === 'onsite'
            ? 'border-cobalt/30 bg-cobalt-tint text-cobalt'
            : 'border-transparent text-ink-2 hover:bg-raised hover:text-ink',
          UI_FOCUS_RING
        )}
      >
        <Smartphone aria-hidden="true" className="h-3.5 w-3.5" />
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
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-paper">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-surface px-3 py-2 sm:px-4">
        {modeSwitcher}
        <span className="truncate text-xs text-muted">
          On-site checklist, photos &amp; site updates
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4">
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
