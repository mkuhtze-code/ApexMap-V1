import React, { useState, useEffect } from 'react';
import { Calendar, Camera, Plus, Smartphone } from 'lucide-react';
import { Project, Quote, SiteVisitInspection, TeamMember } from '../types/crm';
import { ScheduleCalendar } from './ScheduleCalendar';
import { OnsiteJobHub, type QuickCaptureType } from './OnsiteJobHub';
import { Button, EmptyState, PageHeader, Tabs } from '../ui/primitives';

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
  const [addEventSignal, setAddEventSignal] = useState(0);
  const [captureRequest, setCaptureRequest] = useState<QuickCaptureType | null>(null);

  useEffect(() => {
    setSubView(initialView);
  }, [initialView]);

  const isSchedule = subView === 'schedule';

  return (
    <div data-testid="site-visits-hub" className="app-page flex-1 min-h-0 space-y-4 overflow-y-auto overscroll-contain bg-paper text-ink max-lg:[&_button]:min-h-11">
      <PageHeader
        title={isSchedule ? 'Schedule' : 'Site visits'}
        description={
          isSchedule
            ? 'Crew, deliveries and site visits for the week.'
            : 'On-site checklist, photos and site updates.'
        }
        actions={
          isSchedule ? (
            <Button variant="primary" size="md" onClick={() => setAddEventSignal((n) => n + 1)}>
              <Plus aria-hidden="true" className="h-4 w-4" />
              <span>Add event</span>
            </Button>
          ) : (
            <Button
              variant="primary"
              size="md"
              onClick={() => setCaptureRequest('photo')}
              disabled={projects.length === 0}
            >
              <Camera aria-hidden="true" className="h-4 w-4" />
              <span>Log site update</span>
            </Button>
          )
        }
      />

      <Tabs
        label="Schedule and site visits"
        value={subView}
        onChange={(next) => setSubView(next as ScheduleSiteSubView)}
        items={[
          {
            id: 'schedule',
            label: 'Schedule',
            icon: <Calendar aria-hidden="true" className="h-3.5 w-3.5" />
          },
          {
            id: 'onsite',
            label: 'Site visits',
            icon: <Smartphone aria-hidden="true" className="h-3.5 w-3.5" />
          }
        ]}
      />

      {isSchedule ? (
        <ScheduleCalendar
          projects={projects}
          quotes={quotes}
          teamMembers={teamMembers}
          onUpdateProject={onUpdateProject}
          onOpenProjectDetails={onOpenProjectDetails}
          addEventSignal={addEventSignal}
        />
      ) : projects.length === 0 ? (
        <EmptyState
          title="No jobs to visit yet."
          description="Site visits sit inside a job. Create a job first, then log photos, checks and updates here."
          action={
            <Button variant="secondary" size="sm" onClick={() => setSubView('schedule')}>
              View schedule
            </Button>
          }
        />
      ) : (
        <OnsiteJobHub
          embedded
          projects={projects}
          initialProjectId={selectedProjectId}
          teamMembers={teamMembers}
          inspections={inspections}
          onAddInspection={onAddInspection}
          onUpdateProject={onUpdateProject}
          openCaptureRequest={captureRequest}
          onOpenCaptureRequestHandled={() => setCaptureRequest(null)}
        />
      )}
    </div>
  );
};
