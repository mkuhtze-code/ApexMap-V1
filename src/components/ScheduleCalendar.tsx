import React, { useState, useMemo } from 'react';
import { Project, Quote, SiteScheduleEvent, TeamMember } from '../types/crm';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Plus,
  Search,
  X,
  ArrowRight
} from 'lucide-react';
import { useCompanySettings } from '../hooks/useCompanySettings';
import {
  addBusinessDaysIso,
  getActiveScheduleEventTypes,
  getEnabledDeliveryMethods,
  resolveDeliveryMethodById,
  WORKING_DAY_LABELS
} from '../lib/companySettings';
import { buildJobSignal, JobSignal, JobSignalSeverity } from '../ops/signals';
import {
  BENCH_BORDERS,
  BENCH_FOCUS_RING,
  BENCH_SURFACES,
  BENCH_TEXT
} from '../ui/tokens';
import {
  LensEmptyState,
  SignalMetaItem,
  SignalNodeRow,
  SignalSeverityMark
} from './ops/SignalNodeRow';

interface Props {
  projects: Project[];
  quotes?: Quote[];
  teamMembers: TeamMember[];
  onUpdateProject: (updated: Project) => void;
  onOpenProjectDetails: (projectId: string) => void;
  headerSwitcher?: React.ReactNode;
}

type ScheduleViewMode = 'week_grid' | 'crew_lanes' | 'list';
type ScheduleSeverityFilter = 'all' | JobSignalSeverity | 'crane_logistics';

const EVENT_TYPE_DOT_CLASS: Record<string, string> = {
  'HIAB Crane Delivery': 'bg-indigo-400',
  'Scaffold Inspection': 'bg-amber-400',
  'Rollforming Start': 'bg-sky-400',
  'Underlay Dry-In': 'bg-cyan-400',
  'Council Inspection': 'bg-emerald-400',
  'PS3 Handover': 'bg-teal-400',
  Default: 'bg-slate-400'
};

export const ScheduleCalendar: React.FC<Props> = ({
  projects,
  quotes = [],
  teamMembers,
  onUpdateProject,
  onOpenProjectDetails,
  headerSwitcher
}) => {
  const companySettings = useCompanySettings();
  const activeEventTypes = useMemo(
    () => getActiveScheduleEventTypes(companySettings),
    [companySettings]
  );
  const enabledDeliveryMethods = useMemo(
    () => getEnabledDeliveryMethods(companySettings),
    [companySettings]
  );

  const [viewMode, setViewMode] = useState<ScheduleViewMode>(
    companySettings.schedule.defaultView
  );
  const [currentWeekOffset, setCurrentWeekOffset] = useState(0);
  const [selectedCrewFilter, setSelectedCrewFilter] = useState<string>('all');
  const [selectedTypeFilter, setSelectedTypeFilter] = useState<string>('all');
  const [severityFilter, setSeverityFilter] = useState<ScheduleSeverityFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // New Event Modal State
  const [isAddEventOpen, setIsAddEventOpen] = useState(false);
  const [targetProjectId, setTargetProjectId] = useState<string>(projects[0]?.id || '');
  const [eventTitle, setEventTitle] = useState('');
  const [eventType, setEventType] = useState<SiteScheduleEvent['type']>(
    activeEventTypes[0]?.id || 'Rollforming Start'
  );
  const [eventDate, setEventDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [assignedCrew, setAssignedCrew] = useState<string[]>([
    companySettings.schedule.crewLabels[0] || teamMembers[0]?.name || 'Marcus Kuhtze'
  ]);
  const [eventNotes, setEventNotes] = useState('');

  // Quick Reschedule & Logistics Edit Modal
  const [editingEvent, setEditingEvent] = useState<{
    event: SiteScheduleEvent;
    projectId: string;
    deliveryMethodId: string;
    rollFormDueDate: string;
    deliveryDate: string;
    installStartDate: string;
    siteAccessNote: string;
  } | null>(null);

  const openEditEventModal = (event: SiteScheduleEvent, project?: Project) => {
    const resolvedMethod = project?.deliveryMethodId
      ? resolveDeliveryMethodById(companySettings, project.deliveryMethodId)
      : undefined;
    setEditingEvent({
      event,
      projectId: project?.id || '',
      deliveryMethodId: resolvedMethod?.id || project?.deliveryMethodId || '',
      rollFormDueDate: project?.rollFormDueDate || '',
      deliveryDate: project?.deliveryDate || '',
      installStartDate: project?.installStartDate || '',
      siteAccessNote: project?.siteAccessNote || ''
    });
  };

  const signalByProjectId = useMemo(() => {
    const map = new Map<string, JobSignal>();
    projects.forEach((p) => {
      map.set(p.id, buildJobSignal(p, { quotes, companySettings }));
    });
    return map;
  }, [projects, quotes, companySettings]);

  const weekDays = useMemo(() => {
    const today = new Date();
    const currentDay = today.getDay();
    const distanceToMonday = (currentDay + 6) % 7;
    const monday = new Date(today);
    monday.setDate(today.getDate() - distanceToMonday + currentWeekOffset * 7);

    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const isoDate = d.toISOString().slice(0, 10);
      const isToday = d.toDateString() === today.toDateString();
      const dayMeta = WORKING_DAY_LABELS.find((w) => w.dayIndex === d.getDay());
      const isWorkingDay = dayMeta
        ? companySettings.schedule.workingDays[dayMeta.key]
        : true;
      days.push({
        date: d,
        isoDate,
        dayName: d.toLocaleDateString('en-NZ', { weekday: 'short' }),
        dayNumber: d.getDate(),
        monthName: d.toLocaleDateString('en-NZ', { month: 'short' }),
        isToday,
        isWorkingDay
      });
    }
    return days;
  }, [currentWeekOffset, companySettings.schedule.workingDays]);

  const allEventsWithProject = useMemo(() => {
    const list: Array<{
      event: SiteScheduleEvent;
      project?: Project;
      signal?: JobSignal;
      isSynthetic?: boolean;
    }> = [];

    projects.forEach((p) => {
      const signal = signalByProjectId.get(p.id);

      if (p.fieldSchedule && p.fieldSchedule.length > 0) {
        p.fieldSchedule.forEach((evt) => {
          list.push({ event: evt, project: p, signal });
        });
      }

      if (p.startDate) {
        list.push({
          event: {
            id: `start-${p.id}`,
            projectId: p.id,
            title: 'Site Setup & Substrate Handover',
            date: p.startDate,
            type: 'Rollforming Start',
            crewAssigned: ['Marcus Kuhtze', 'Tane Williams'],
            notes: `Project start for ${p.title}`
          },
          project: p,
          signal,
          isSynthetic: true
        });
      }

      if (p.targetCompletionDate) {
        list.push({
          event: {
            id: `handover-${p.id}`,
            projectId: p.id,
            title: 'Final PS3 Handover & Council Sign-off',
            date: p.targetCompletionDate,
            type: 'PS3 Handover',
            crewAssigned: ['Marcus Kuhtze (LBP)'],
            notes: 'Target completion date'
          },
          project: p,
          signal,
          isSynthetic: true
        });
      }
    });

    const seen = new Set<string>();
    return list.filter((item) => {
      if (seen.has(item.event.id)) return false;
      seen.add(item.event.id);
      return true;
    });
  }, [projects, signalByProjectId]);

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allEventsWithProject.filter(({ event, project, signal }) => {
      const matchesSearch =
        !q ||
        event.title.toLowerCase().includes(q) ||
        (project?.projectNumber || '').toLowerCase().includes(q) ||
        (project?.title || '').toLowerCase().includes(q) ||
        (project?.siteAddress || '').toLowerCase().includes(q);

      const matchesCrew =
        selectedCrewFilter === 'all' ||
        event.crewAssigned.some((c) =>
          c.toLowerCase().includes(selectedCrewFilter.toLowerCase())
        );

      const matchesType =
        selectedTypeFilter === 'all' || event.type === selectedTypeFilter;

      const matchesSeverity =
        severityFilter === 'all'
          ? true
          : severityFilter === 'crane_logistics'
          ? Boolean(
              signal?.logisticsFlags.requiresCrane ||
                signal?.logisticsFlags.missingDeliveryMethod ||
                signal?.logisticsFlags.missingSiteAccessNote ||
                event.type === 'HIAB Crane Delivery'
            )
          : signal?.severity === severityFilter;

      return matchesSearch && matchesCrew && matchesType && matchesSeverity;
    });
  }, [
    allEventsWithProject,
    searchQuery,
    selectedCrewFilter,
    selectedTypeFilter,
    severityFilter
  ]);

  const eventsByDate = useMemo(() => {
    const map: Record<string, typeof filteredEvents> = {};
    filteredEvents.forEach((item) => {
      if (!map[item.event.date]) map[item.event.date] = [];
      map[item.event.date].push(item);
    });
    return map;
  }, [filteredEvents]);

  const blockedEventsCount = useMemo(
    () =>
      allEventsWithProject.filter((item) => item.signal?.severity === 'blocked')
        .length,
    [allEventsWithProject]
  );
  const attentionEventsCount = useMemo(
    () =>
      allEventsWithProject.filter((item) => item.signal?.severity === 'attention')
        .length,
    [allEventsWithProject]
  );

  const crewNames = (list: string[]) => list.join(', ');

  const handleCreateEvent = () => {
    if (!eventTitle.trim()) return;
    const targetProject = projects.find((p) => p.id === targetProjectId) || projects[0];
    if (!targetProject) return;

    const newEvent: SiteScheduleEvent = {
      id: `sched-${Date.now()}`,
      projectId: targetProject.id,
      title: eventTitle.trim(),
      date: eventDate,
      type: eventType,
      crewAssigned: assignedCrew,
      notes: eventNotes.trim() || undefined
    };

    const resolvedHiab =
      eventType === 'HIAB Crane Delivery' && !targetProject.deliveryMethodId
        ? enabledDeliveryMethods.find((m) => m.id === 'hiab') ||
          enabledDeliveryMethods.find((m) => m.requiresCraneBooking)
        : undefined;

    const updatedProject: Project = {
      ...targetProject,
      ...(resolvedHiab ? { deliveryMethodId: resolvedHiab.id } : {}),
      ...(eventType === 'HIAB Crane Delivery' &&
      !targetProject.siteAccessNote?.trim() &&
      eventNotes.trim()
        ? { siteAccessNote: eventNotes.trim() }
        : {}),
      fieldSchedule: [newEvent, ...(targetProject.fieldSchedule || [])],
      activityFeed: [
        {
          id: `act-${Date.now()}`,
          entityId: targetProject.id,
          entityType: 'project',
          type: 'milestone',
          title: `Scheduled: ${newEvent.title} (${newEvent.date})`,
          details: `${newEvent.type} allocated to ${crewNames(newEvent.crewAssigned)}.`,
          author: teamMembers[0]?.name || 'Operations',
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
        },
        ...(targetProject.activityFeed || [])
      ]
    };

    onUpdateProject(updatedProject);
    setEventTitle('');
    setEventNotes('');
    setIsAddEventOpen(false);
  };

  const handleSaveRescheduledEvent = () => {
    if (!editingEvent) return;
    const project = projects.find((p) => p.id === editingEvent.projectId);
    if (!project) return;

    const existsInFieldSchedule = (project.fieldSchedule || []).some(
      (evt) => evt.id === editingEvent.event.id
    );

    const updatedSchedule = existsInFieldSchedule
      ? (project.fieldSchedule || []).map((evt) =>
          evt.id === editingEvent.event.id ? editingEvent.event : evt
        )
      : [editingEvent.event, ...(project.fieldSchedule || [])];

    onUpdateProject({
      ...project,
      deliveryMethodId: editingEvent.deliveryMethodId || undefined,
      rollFormDueDate: editingEvent.rollFormDueDate || undefined,
      deliveryDate: editingEvent.deliveryDate || undefined,
      installStartDate: editingEvent.installStartDate || undefined,
      siteAccessNote: editingEvent.siteAccessNote.trim() || undefined,
      fieldSchedule: updatedSchedule
    });
    setEditingEvent(null);
  };

  return (
    <div className={`flex-1 min-h-0 flex flex-col ${BENCH_SURFACES.canvas} ${BENCH_TEXT.primary} overflow-hidden`}>
      {/* Thin Operational Schedule Toolbar */}
      <div className={`${BENCH_SURFACES.chrome} border-b ${BENCH_BORDERS.hairline} px-3 sm:px-4 py-2 shrink-0 space-y-2`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            {headerSwitcher}
            <div className={`flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs ${BENCH_TEXT.numeric}`}>
              <span className="text-sm font-semibold tracking-tight text-white font-sans">
                Schedule
              </span>
              <span className="text-slate-600" aria-hidden="true">·</span>
              <span className={BENCH_TEXT.secondary}>{filteredEvents.length} events</span>
              {blockedEventsCount > 0 && (
                <>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="text-rose-300 font-semibold">
                    {blockedEventsCount} blocked
                  </span>
                </>
              )}
              {attentionEventsCount > 0 && (
                <>
                  <span className="text-slate-600" aria-hidden="true">·</span>
                  <span className="text-amber-300 font-semibold">
                    {attentionEventsCount} attention
                  </span>
                </>
              )}
              <span className="hidden lg:inline text-slate-600" aria-hidden="true">·</span>
              <span className={`hidden lg:inline ${BENCH_TEXT.muted}`}>
                {companySettings.schedule.dayStart}–{companySettings.schedule.dayEnd} ({companySettings.schedule.defaultDurationHours}h)
              </span>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <div className={`flex items-center ${BENCH_SURFACES.surface} p-0.5 rounded-lg border ${BENCH_BORDERS.hairline}`}>
              {(
                [
                  { id: 'week_grid', label: 'Week' },
                  { id: 'crew_lanes', label: 'Crew' },
                  { id: 'list', label: 'List' }
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setViewMode(tab.id)}
                  className={`min-h-[38px] sm:min-h-[30px] px-2.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                    viewMode === tab.id
                      ? 'bg-sky-600/25 text-white border border-sky-500/45'
                      : `${BENCH_TEXT.secondary} hover:text-white border border-transparent`
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setIsAddEventOpen(true)}
              className={`inline-flex items-center gap-1.5 px-3 min-h-[44px] sm:min-h-[32px] bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer ${BENCH_FOCUS_RING}`}
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Event</span>
            </button>
          </div>
        </div>

        {/* Week Navigation + Filters */}
        <div className={`pt-2 border-t ${BENCH_BORDERS.subtle} flex flex-col lg:flex-row lg:items-center justify-between gap-2`}>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCurrentWeekOffset((prev) => prev - 1)}
              className={`min-h-[40px] min-w-[40px] sm:min-h-[32px] sm:min-w-[32px] inline-flex items-center justify-center ${BENCH_SURFACES.surface} hover:bg-slate-800 border ${BENCH_BORDERS.hairline} rounded-lg ${BENCH_TEXT.secondary} hover:text-white transition-colors cursor-pointer`}
              title="Previous Week"
              aria-label="Previous Week"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={() => setCurrentWeekOffset(0)}
              className={`px-2.5 min-h-[40px] sm:min-h-[32px] text-xs font-semibold ${BENCH_SURFACES.surface} hover:bg-slate-800 border ${BENCH_BORDERS.hairline} rounded-lg text-slate-200 cursor-pointer`}
            >
              This Week
            </button>

            <button
              type="button"
              onClick={() => setCurrentWeekOffset((prev) => prev + 1)}
              className={`min-h-[40px] min-w-[40px] sm:min-h-[32px] sm:min-w-[32px] inline-flex items-center justify-center ${BENCH_SURFACES.surface} hover:bg-slate-800 border ${BENCH_BORDERS.hairline} rounded-lg ${BENCH_TEXT.secondary} hover:text-white transition-colors cursor-pointer`}
              title="Next Week"
              aria-label="Next Week"
            >
              <ChevronRight className="w-4 h-4" />
            </button>

            <span className={`text-xs font-semibold text-slate-200 ml-1 ${BENCH_TEXT.numeric}`}>
              {weekDays[0].dayNumber} {weekDays[0].monthName} – {weekDays[6].dayNumber}{' '}
              {weekDays[6].monthName} {weekDays[6].date.getFullYear()}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'blocked', label: 'Blocked' },
                { id: 'attention', label: 'Attention' },
                { id: 'crane_logistics', label: 'Crane & Delivery' }
              ] as const
            ).map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => setSeverityFilter(btn.id)}
                className={`min-h-[40px] sm:min-h-0 sm:h-8 px-2.5 rounded-lg text-xs font-medium cursor-pointer border transition-colors ${BENCH_FOCUS_RING} ${
                  severityFilter === btn.id
                    ? `bg-sky-600/20 ${BENCH_BORDERS.active} text-white`
                    : `${BENCH_SURFACES.surface} ${BENCH_BORDERS.hairline} ${BENCH_TEXT.secondary} hover:text-white`
                }`}
              >
                {btn.label}
              </button>
            ))}

            <div className="relative flex-1 sm:flex-initial min-w-[150px]">
              <Search className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 ${BENCH_TEXT.muted} pointer-events-none`} />
              <input
                type="text"
                placeholder="Search job or site..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                aria-label="Search scheduled events"
                className={`w-full sm:w-44 min-h-[40px] sm:min-h-0 sm:h-8 pl-8 pr-2.5 ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg text-xs text-white placeholder-slate-400 focus:outline-none focus:border-sky-500`}
              />
            </div>

            <select
              value={selectedCrewFilter}
              onChange={(e) => setSelectedCrewFilter(e.target.value)}
              aria-label="Filter by crew"
              className={`min-h-[40px] sm:min-h-0 sm:h-8 ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2 text-xs font-medium text-slate-200 focus:outline-none focus:border-sky-500 cursor-pointer`}
            >
              <option value="all">All Crew</option>
              {teamMembers.map((m) => (
                <option key={m.id} value={m.name}>
                  {m.name.split(' ')[0]} ({m.role.split(' ')[0]})
                </option>
              ))}
            </select>

            <select
              value={selectedTypeFilter}
              onChange={(e) => setSelectedTypeFilter(e.target.value)}
              aria-label="Filter by event type"
              className={`min-h-[40px] sm:min-h-0 sm:h-8 ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2 text-xs font-medium text-slate-200 focus:outline-none focus:border-sky-500 cursor-pointer`}
            >
              <option value="all">All Types</option>
              {activeEventTypes.map((et) => (
                <option key={et.id} value={et.id}>
                  {et.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Lens Body */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5 sm:p-4">
        <div className="max-w-[1600px] mx-auto">
          {/* 1. WEEK GRID */}
          {viewMode === 'week_grid' && (
            <div className="grid grid-cols-1 md:grid-cols-7 gap-2.5">
              {weekDays.map((day) => {
                const dayEvents = eventsByDate[day.isoDate] || [];
                return (
                  <div
                    key={day.isoDate}
                    className={`flex flex-col rounded-xl border transition-colors ${
                      day.isToday
                        ? 'bg-sky-950/20 border-sky-500/50'
                        : !day.isWorkingDay
                        ? `${BENCH_SURFACES.chrome} ${BENCH_BORDERS.subtle} opacity-75`
                        : `${BENCH_SURFACES.surface} ${BENCH_BORDERS.hairline}`
                    }`}
                  >
                    {/* Day Header */}
                    <div
                      className={`px-2.5 py-2 border-b flex items-center justify-between text-xs ${
                        day.isToday
                          ? 'bg-sky-950/40 border-sky-500/35'
                          : `${BENCH_SURFACES.chrome} ${BENCH_BORDERS.subtle}`
                      }`}
                    >
                      <div className="flex items-baseline gap-1.5">
                        <span className="font-semibold text-white uppercase tracking-wide text-[11px]">
                          {day.dayName}
                        </span>
                        <span className={`text-[11px] ${BENCH_TEXT.muted} ${BENCH_TEXT.numeric}`}>
                          {day.dayNumber} {day.monthName}
                        </span>
                        {!day.isWorkingDay && (
                          <span className={`text-[10px] ${BENCH_TEXT.muted}`}>· Off</span>
                        )}
                      </div>
                      {day.isToday && (
                        <span className="text-[10px] font-semibold text-sky-300 uppercase tracking-wider">
                          Today
                        </span>
                      )}
                    </div>

                    {/* Day Events */}
                    <div className="p-2 space-y-2 flex-1 min-h-[120px] flex flex-col justify-between">
                      <div className="space-y-2">
                        {dayEvents.length > 0 ? (
                          dayEvents.map(({ event, project, signal }) => {
                            const typeDot =
                              EVENT_TYPE_DOT_CLASS[event.type] || EVENT_TYPE_DOT_CLASS.Default;

                            return (
                              <div
                                key={event.id}
                                role="button"
                                tabIndex={0}
                                onClick={() => {
                                  if (project) {
                                    onOpenProjectDetails(project.id);
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (e.target !== e.currentTarget) return;
                                  if ((e.key === 'Enter' || e.key === ' ') && project) {
                                    e.preventDefault();
                                    onOpenProjectDetails(project.id);
                                  }
                                }}
                                className={`p-2 rounded-lg ${BENCH_SURFACES.elevated} hover:bg-slate-800/80 border ${
                                  signal?.severity === 'blocked'
                                    ? 'border-rose-500/45'
                                    : BENCH_BORDERS.hairline
                                } text-xs space-y-1 transition-colors cursor-pointer ${BENCH_FOCUS_RING}`}
                              >
                                <div className="flex items-center justify-between gap-1.5">
                                  <span className="inline-flex items-center gap-1.5 min-w-0">
                                    <span className={`w-1.5 h-1.5 rounded-[2px] shrink-0 ${typeDot}`} />
                                    <span className={`text-[11px] font-medium ${BENCH_TEXT.secondary} truncate`}>
                                      {event.type}
                                    </span>
                                  </span>

                                  {project && (
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openEditEventModal(event, project);
                                      }}
                                      className={`min-h-[32px] min-w-[32px] sm:min-h-[22px] sm:min-w-[22px] inline-flex items-center justify-center rounded ${BENCH_TEXT.muted} hover:text-white hover:bg-slate-700/60 cursor-pointer`}
                                      title="Reschedule & logistics"
                                      aria-label={`Reschedule ${event.title}`}
                                    >
                                      <Clock className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>

                                <div className="font-semibold text-white line-clamp-2 leading-tight">
                                  {event.title}
                                </div>

                                {project && (
                                  <div className="flex items-center justify-between gap-1.5 pt-0.5 text-[11px]">
                                    <span className={`${BENCH_TEXT.numeric} text-sky-300 truncate`}>
                                      {project.projectNumber}
                                    </span>
                                    {signal && (
                                      <SignalSeverityMark
                                        severity={signal.severity}
                                        label={signal.severityLabel}
                                      />
                                    )}
                                  </div>
                                )}

                                {(signal?.deliveryLabel || signal?.logisticsFlags.missingDeliveryMethod) && (
                                  <div
                                    className={`text-[10px] truncate ${
                                      signal.logisticsFlags.missingSiteAccessNote ||
                                      signal.logisticsFlags.missingDeliveryMethod
                                        ? 'text-amber-300'
                                        : signal.logisticsFlags.requiresCrane
                                        ? 'text-sky-300'
                                        : BENCH_TEXT.secondary
                                    }`}
                                  >
                                    {signal.deliveryLabel
                                      ? `${signal.deliveryLabel}${
                                          signal.logisticsFlags.missingSiteAccessNote
                                            ? ' · access note needed'
                                            : ''
                                        }`
                                      : 'Delivery unset'}
                                  </div>
                                )}

                                {event.crewAssigned && event.crewAssigned.length > 0 && (
                                  <div className={`text-[10px] ${BENCH_TEXT.muted} pt-1 border-t ${BENCH_BORDERS.subtle} truncate`}>
                                    {event.crewAssigned.map((c) => c.split(' ')[0]).join(' · ')}
                                  </div>
                                )}
                              </div>
                            );
                          })
                        ) : (
                          <div className={`h-full flex items-center justify-center text-center py-4 text-[11px] ${BENCH_TEXT.muted}`}>
                            No site events
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setEventDate(day.isoDate);
                          setIsAddEventOpen(true);
                        }}
                        className={`w-full min-h-[38px] sm:min-h-[26px] text-[11px] font-medium ${BENCH_TEXT.muted} hover:text-white hover:bg-slate-800/70 rounded-md border border-dashed ${BENCH_BORDERS.hairline} transition-colors cursor-pointer`}
                      >
                        + Add Event
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* 2. CREW LANES */}
          {viewMode === 'crew_lanes' && (
            <>
              {/* Mobile Crew Stack */}
              <div className="md:hidden space-y-2.5">
                {teamMembers.map((member) => {
                  const memberWeekEvents = weekDays.flatMap((d) =>
                    (eventsByDate[d.isoDate] || [])
                      .filter(({ event }) =>
                        event.crewAssigned.some((c) =>
                          c.toLowerCase().includes(member.name.toLowerCase())
                        )
                      )
                      .map((item) => ({ ...item, day: d }))
                  );

                  return (
                    <div
                      key={member.id}
                      className={`${BENCH_SURFACES.surface} border ${BENCH_BORDERS.hairline} rounded-xl overflow-hidden`}
                    >
                      <div className={`${BENCH_SURFACES.chrome} border-b ${BENCH_BORDERS.subtle} px-3 py-2 flex items-center justify-between`}>
                        <div>
                          <div className="text-xs font-semibold text-white">{member.name}</div>
                          <div className={`text-[11px] ${BENCH_TEXT.muted}`}>{member.role}</div>
                        </div>
                        <span className={`text-xs ${BENCH_TEXT.numeric} ${BENCH_TEXT.secondary}`}>
                          {memberWeekEvents.length}
                        </span>
                      </div>
                      <div className="divide-y divide-[color:var(--bench-border-subtle)]">
                        {memberWeekEvents.length > 0 ? (
                          memberWeekEvents.map(({ event, project, signal, day }) => (
                            <div
                              key={`${member.id}-${event.id}-${day.isoDate}`}
                              role="button"
                              tabIndex={0}
                              onClick={() => project && onOpenProjectDetails(project.id)}
                              onKeyDown={(e) => {
                                if ((e.key === 'Enter' || e.key === ' ') && project) {
                                  e.preventDefault();
                                  onOpenProjectDetails(project.id);
                                }
                              }}
                              className="min-h-[52px] px-3 py-2 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-800/60"
                            >
                              <div className="min-w-0">
                                <div className="text-xs font-semibold text-white truncate">
                                  {event.title}
                                </div>
                                <div className={`text-[11px] ${BENCH_TEXT.secondary} flex flex-wrap items-center gap-x-1.5`}>
                                  <span className={BENCH_TEXT.numeric}>
                                    {day.dayName} {day.dayNumber} {day.monthName}
                                  </span>
                                  {project && (
                                    <>
                                      <span className="text-slate-600">·</span>
                                      <span className={`${BENCH_TEXT.numeric} text-sky-300`}>
                                        {project.projectNumber}
                                      </span>
                                    </>
                                  )}
                                  {signal?.deliveryLabel && (
                                    <>
                                      <span className="text-slate-600">·</span>
                                      <span className={signal.logisticsFlags.missingSiteAccessNote ? 'text-amber-300' : BENCH_TEXT.muted}>
                                        {signal.deliveryLabel}
                                      </span>
                                    </>
                                  )}
                                </div>
                              </div>
                              {signal && (
                                <SignalSeverityMark
                                  severity={signal.severity}
                                  label={signal.severityLabel}
                                />
                              )}
                            </div>
                          ))
                        ) : (
                          <div className={`px-3 py-3 text-[11px] ${BENCH_TEXT.muted}`}>
                            Available this week
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Desktop Crew Table */}
              <div className={`hidden md:block ${BENCH_SURFACES.surface} rounded-xl border ${BENCH_BORDERS.hairline} overflow-hidden`}>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left border-collapse min-w-[850px]">
                    <thead>
                      <tr className={`${BENCH_SURFACES.chrome} border-b ${BENCH_BORDERS.hairline} ${BENCH_TEXT.secondary}`}>
                        <th className="p-3 font-semibold text-white w-48 shrink-0">Crew Member</th>
                        {weekDays.map((d) => (
                          <th
                            key={d.isoDate}
                            className={`p-2.5 text-center font-semibold ${
                              d.isToday ? 'bg-sky-950/35 text-sky-200' : ''
                            }`}
                          >
                            <div className="text-[11px] uppercase tracking-wide">{d.dayName}</div>
                            <div className={`text-[10px] ${BENCH_TEXT.muted} ${BENCH_TEXT.numeric} font-normal`}>
                              {d.dayNumber} {d.monthName}
                            </div>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[color:var(--bench-border-subtle)]">
                      {teamMembers.map((member) => (
                        <tr key={member.id} className="hover:bg-slate-800/35 transition-colors">
                          <td className={`p-3 align-top border-r ${BENCH_BORDERS.subtle}`}>
                            <div className="font-semibold text-white text-xs">{member.name}</div>
                            <div className={`text-[11px] ${BENCH_TEXT.muted}`}>{member.role}</div>
                          </td>

                          {weekDays.map((d) => {
                            const dayEvents = (eventsByDate[d.isoDate] || []).filter(({ event }) =>
                              event.crewAssigned.some((c) =>
                                c.toLowerCase().includes(member.name.toLowerCase())
                              )
                            );

                            return (
                              <td
                                key={d.isoDate}
                                className={`p-2 align-top border-r ${BENCH_BORDERS.subtle} last:border-0 ${
                                  d.isToday ? 'bg-sky-950/15' : ''
                                }`}
                              >
                                {dayEvents.length > 0 ? (
                                  <div className="space-y-1.5">
                                    {dayEvents.map(({ event, project, signal }) => (
                                      <div
                                        key={event.id}
                                        role="button"
                                        tabIndex={0}
                                        onClick={() =>
                                          project && onOpenProjectDetails(project.id)
                                        }
                                        onKeyDown={(e) => {
                                          if ((e.key === 'Enter' || e.key === ' ') && project) {
                                            e.preventDefault();
                                            onOpenProjectDetails(project.id);
                                          }
                                        }}
                                        className={`p-1.5 ${BENCH_SURFACES.elevated} hover:bg-slate-800 border ${
                                          signal?.severity === 'blocked'
                                            ? 'border-rose-500/45'
                                            : BENCH_BORDERS.hairline
                                        } rounded-lg text-[11px] cursor-pointer space-y-0.5 ${BENCH_FOCUS_RING}`}
                                        title={project ? `${event.title} (${project.title})` : event.title}
                                      >
                                        <div className="font-semibold text-white truncate">
                                          {event.title}
                                        </div>
                                        <div className="flex items-center justify-between gap-1">
                                          <span className={`${BENCH_TEXT.muted} ${BENCH_TEXT.numeric} truncate`}>
                                            {project?.projectNumber || event.type}
                                          </span>
                                          {signal && (
                                            <SignalSeverityMark
                                              severity={signal.severity}
                                              label={signal.severityLabel}
                                            />
                                          )}
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                ) : (
                                  <span className={`text-[10px] ${BENCH_TEXT.muted} block text-center py-2`}>
                                    —
                                  </span>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {/* 3. COMPACT SIGNAL LIST */}
          {viewMode === 'list' && (
            <>
              {filteredEvents.length > 0 ? (
                <div className={`${BENCH_SURFACES.surface} border ${BENCH_BORDERS.hairline} rounded-xl overflow-hidden divide-y divide-[color:var(--bench-border-subtle)]`}>
                  {filteredEvents.map(({ event, project, signal }) => {
                    const metaItems: SignalMetaItem[] = [
                      { key: 'date', text: event.date, mono: true, tone: 'accent' },
                      { key: 'type', text: event.type },
                      ...(signal?.deliveryLabel
                        ? [
                            {
                              key: 'delivery',
                              text: signal.logisticsFlags.missingSiteAccessNote
                                ? `${signal.deliveryLabel} (no access note)`
                                : signal.deliveryLabel,
                              tone: (signal.logisticsFlags.missingSiteAccessNote
                                ? 'danger'
                                : signal.logisticsFlags.requiresCrane
                                ? 'accent'
                                : 'default') as SignalMetaItem['tone']
                            }
                          ]
                        : []),
                      ...(signal?.timeSummaryLabel
                        ? [
                            {
                              key: 'time_summary',
                              text: signal.timeSummaryLabel,
                              mono: true,
                              tone: (signal.timeSeverity === 'overdue'
                                ? 'danger'
                                : signal.timeSeverity === 'due_soon'
                                ? 'accent'
                                : 'positive') as SignalMetaItem['tone']
                            }
                          ]
                        : []),
                      ...(project
                        ? [{ key: 'addr', text: project.siteAddress }]
                        : []),
                      {
                        key: 'crew',
                        text: crewNames(event.crewAssigned),
                        hiddenOnMobile: true
                      }
                    ];

                    return (
                      <SignalNodeRow
                        key={event.id}
                        title={event.title}
                        code={project?.projectNumber}
                        subtitle={project?.title}
                        severity={signal?.severity || 'healthy'}
                        severityLabel={signal ? signal.severityLabel : 'Scheduled'}
                        metaItems={metaItems}
                        onSelect={() => {
                          if (project) {
                            onOpenProjectDetails(project.id);
                          } else {
                            openEditEventModal(event, undefined);
                          }
                        }}
                        trailingControls={
                          project ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                openEditEventModal(event, project);
                              }}
                              className={`min-h-[44px] md:min-h-[30px] px-2.5 rounded-lg ${BENCH_SURFACES.elevated} hover:bg-slate-800 border ${BENCH_BORDERS.hairline} text-xs font-medium ${BENCH_TEXT.secondary} hover:text-white inline-flex items-center gap-1 cursor-pointer ${BENCH_FOCUS_RING}`}
                            >
                              <Clock className="w-3.5 h-3.5" />
                              <span>Edit / Logistics</span>
                            </button>
                          ) : undefined
                        }
                        actionLabel={project ? 'Open Job' : undefined}
                        onAction={
                          project ? () => onOpenProjectDetails(project.id) : undefined
                        }
                      />
                    );
                  })}
                </div>
              ) : (
                <LensEmptyState
                  message="No site events match the current filter."
                  actionLabel="Clear filters"
                  onAction={() => {
                    setSearchQuery('');
                    setSelectedCrewFilter('all');
                    setSelectedTypeFilter('all');
                    setSeverityFilter('all');
                  }}
                />
              )}
            </>
          )}
        </div>
      </div>

      {/* MODAL: ADD SITE SCHEDULE EVENT */}
      {isAddEventOpen && (
        <div
          className="fixed inset-0 bg-slate-950/75 z-50 flex items-center justify-center p-3 sm:p-4"
          onClick={() => setIsAddEventOpen(false)}
        >
          <div
            className={`${BENCH_SURFACES.elevated} rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl border ${BENCH_BORDERS.hairline} text-slate-100`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={`flex items-center justify-between border-b ${BENCH_BORDERS.subtle} pb-3`}>
              <div className="flex items-center gap-2">
                <CalendarIcon className="w-4 h-4 text-sky-400" />
                <h3 className="text-sm font-semibold text-white">Schedule Trade Event</h3>
              </div>
              <button
                type="button"
                onClick={() => setIsAddEventOpen(false)}
                aria-label="Close modal"
                className={`min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] rounded-lg ${BENCH_SURFACES.surface} border ${BENCH_BORDERS.hairline} flex items-center justify-center ${BENCH_TEXT.secondary} hover:text-white cursor-pointer`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase block mb-1`}>
                  Target Job
                </label>
                <select
                  value={targetProjectId}
                  onChange={(e) => setTargetProjectId(e.target.value)}
                  className={`w-full min-h-[44px] sm:min-h-[36px] ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2.5 font-medium text-white focus:outline-none focus:border-sky-500`}
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.projectNumber} · {p.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase block mb-1`}>
                  Event Title
                </label>
                <input
                  type="text"
                  placeholder="e.g. HIAB Crane Tray Lift onto South Roof Pitch"
                  value={eventTitle}
                  onChange={(e) => setEventTitle(e.target.value)}
                  className={`w-full min-h-[44px] sm:min-h-[36px] ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2.5 font-semibold text-white placeholder-slate-500 focus:outline-none focus:border-sky-500`}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase block mb-1`}>
                    Event Type
                  </label>
                  <select
                    value={eventType}
                    onChange={(e) => {
                      const nextType = e.target.value as SiteScheduleEvent['type'];
                      setEventType(nextType);
                      if (
                        nextType === 'HIAB Crane Delivery' &&
                        !eventNotes.trim() &&
                        companySettings.delivery.defaultSiteAccessNote
                      ) {
                        setEventNotes(companySettings.delivery.defaultSiteAccessNote);
                      }
                    }}
                    className={`w-full min-h-[44px] sm:min-h-[36px] ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2.5 text-white focus:outline-none focus:border-sky-500`}
                  >
                    {activeEventTypes.map((et) => (
                      <option key={et.id} value={et.id}>
                        {et.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase block mb-1`}>
                    Date
                  </label>
                  <input
                    type="date"
                    value={eventDate}
                    onChange={(e) => setEventDate(e.target.value)}
                    className={`w-full min-h-[44px] sm:min-h-[36px] ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2.5 ${BENCH_TEXT.numeric} text-white focus:outline-none focus:border-sky-500`}
                  />
                </div>
              </div>

              <div>
                <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase block mb-1`}>
                  Assign Crew ({companySettings.schedule.defaultDurationHours}h default block)
                </label>
                <div className={`grid grid-cols-2 gap-2 ${BENCH_SURFACES.surface} p-2.5 rounded-lg border ${BENCH_BORDERS.hairline}`}>
                  {Array.from(
                    new Set([
                      ...companySettings.schedule.crewLabels,
                      ...teamMembers.map((m) => m.name)
                    ])
                  ).map((label) => {
                    const matchedMember = teamMembers.find((m) => m.name === label);
                    const display = matchedMember
                      ? `${matchedMember.name.split(' ')[0]} (${matchedMember.role.split(' ')[0]})`
                      : label;
                    return (
                      <label
                        key={label}
                        className="flex items-center gap-2 cursor-pointer text-slate-200 min-h-[32px]"
                      >
                        <input
                          type="checkbox"
                          checked={assignedCrew.includes(label)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setAssignedCrew((prev) => [...prev, label]);
                            } else {
                              setAssignedCrew((prev) => prev.filter((n) => n !== label));
                            }
                          }}
                          className="rounded text-sky-500 focus:ring-sky-500"
                        />
                        <span className="truncate">{display}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase block mb-1`}>
                  Site Notes / Instructions
                </label>
                <textarea
                  rows={2}
                  placeholder="e.g. Traffic management approved for 07:30 AM arrival"
                  value={eventNotes}
                  onChange={(e) => setEventNotes(e.target.value)}
                  className={`w-full ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg p-2.5 text-white placeholder-slate-500 focus:outline-none focus:border-sky-500`}
                />
              </div>
            </div>

            <div className={`flex justify-end gap-2 pt-2 border-t ${BENCH_BORDERS.subtle}`}>
              <button
                type="button"
                onClick={() => setIsAddEventOpen(false)}
                className={`min-h-[44px] sm:min-h-[34px] px-3 rounded-lg border ${BENCH_BORDERS.hairline} ${BENCH_TEXT.secondary} hover:text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer`}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleCreateEvent}
                className={`min-h-[44px] sm:min-h-[34px] px-4 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer ${BENCH_FOCUS_RING}`}
              >
                Save Schedule Event
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: EDIT / RESCHEDULE EVENT & LOGISTICS */}
      {editingEvent && (
        <div
          className="fixed inset-0 bg-slate-950/75 z-50 flex items-center justify-center p-3 sm:p-4"
          onClick={() => setEditingEvent(null)}
        >
          <div
            className={`${BENCH_SURFACES.elevated} rounded-2xl max-w-lg w-full p-5 space-y-4 shadow-2xl border ${BENCH_BORDERS.hairline} text-slate-100 max-h-[90vh] overflow-y-auto`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={`flex items-center justify-between border-b ${BENCH_BORDERS.subtle} pb-3`}>
              <h3 className="text-sm font-semibold text-white">Edit Event &amp; Job Logistics</h3>
              <button
                type="button"
                onClick={() => setEditingEvent(null)}
                aria-label="Close modal"
                className={`min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] rounded-lg ${BENCH_SURFACES.surface} border ${BENCH_BORDERS.hairline} flex items-center justify-center ${BENCH_TEXT.secondary} hover:text-white cursor-pointer`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase block mb-1`}>
                  Event Title
                </label>
                <input
                  type="text"
                  value={editingEvent.event.title}
                  onChange={(e) =>
                    setEditingEvent({
                      ...editingEvent,
                      event: { ...editingEvent.event, title: e.target.value }
                    })
                  }
                  className={`w-full min-h-[44px] sm:min-h-[36px] ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2.5 font-semibold text-white focus:outline-none focus:border-sky-500`}
                />
              </div>

              <div>
                <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase block mb-1`}>
                  Event Date
                </label>
                <input
                  type="date"
                  value={editingEvent.event.date}
                  onChange={(e) =>
                    setEditingEvent({
                      ...editingEvent,
                      event: { ...editingEvent.event, date: e.target.value }
                    })
                  }
                  className={`w-full min-h-[44px] sm:min-h-[36px] ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2.5 ${BENCH_TEXT.numeric} text-white focus:outline-none focus:border-sky-500`}
                />
              </div>

              {editingEvent.projectId && (
                <div className={`pt-2.5 border-t ${BENCH_BORDERS.subtle} space-y-2.5`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`text-[11px] font-semibold uppercase tracking-wide text-sky-300`}>
                      Job Delivery &amp; Key Checkpoints
                    </span>
                    <span className={`text-[10px] ${BENCH_TEXT.muted}`}>
                      Lead {companySettings.rollForming.defaultLeadDays} working days
                    </span>
                  </div>

                  <div>
                    <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase block mb-1`}>
                      Delivery Method
                    </label>
                    <select
                      value={editingEvent.deliveryMethodId}
                      onChange={(e) => {
                        const nextId = e.target.value;
                        const method = resolveDeliveryMethodById(companySettings, nextId);
                        setEditingEvent({
                          ...editingEvent,
                          deliveryMethodId: nextId,
                          siteAccessNote:
                            !editingEvent.siteAccessNote.trim() &&
                            method?.requiresAccessNote &&
                            companySettings.delivery.defaultSiteAccessNote.trim()
                              ? companySettings.delivery.defaultSiteAccessNote.trim()
                              : editingEvent.siteAccessNote
                        });
                      }}
                      className={`w-full min-h-[44px] sm:min-h-[36px] ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2.5 text-white focus:outline-none focus:border-sky-500`}
                    >
                      <option value="">Unassigned</option>
                      {enabledDeliveryMethods.map((method) => (
                        <option key={method.id} value={method.id}>
                          {method.label}
                          {method.requiresCraneBooking ? ' (Crane)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <div>
                      <div className="flex items-center justify-between gap-1 mb-1">
                        <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase`}>
                          Roll-form Due
                        </label>
                        {editingEvent.deliveryDate && (
                          <button
                            type="button"
                            onClick={() =>
                              setEditingEvent({
                                ...editingEvent,
                                rollFormDueDate: addBusinessDaysIso(
                                  editingEvent.deliveryDate,
                                  -Math.max(0, companySettings.rollForming.defaultLeadDays),
                                  companySettings.schedule.workingDays
                                )
                              })
                            }
                            className="text-[10px] text-sky-300 hover:text-white cursor-pointer"
                          >
                            Auto (-{companySettings.rollForming.defaultLeadDays}d)
                          </button>
                        )}
                      </div>
                      <input
                        type="date"
                        value={editingEvent.rollFormDueDate}
                        onChange={(e) =>
                          setEditingEvent({
                            ...editingEvent,
                            rollFormDueDate: e.target.value
                          })
                        }
                        className={`w-full min-h-[44px] sm:min-h-[36px] ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2 ${BENCH_TEXT.numeric} text-white focus:outline-none focus:border-sky-500`}
                      />
                    </div>

                    <div>
                      <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase block mb-1`}>
                        Delivery Date
                      </label>
                      <input
                        type="date"
                        value={editingEvent.deliveryDate}
                        onChange={(e) =>
                          setEditingEvent({
                            ...editingEvent,
                            deliveryDate: e.target.value
                          })
                        }
                        className={`w-full min-h-[44px] sm:min-h-[36px] ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2 ${BENCH_TEXT.numeric} text-white focus:outline-none focus:border-sky-500`}
                      />
                    </div>

                    <div>
                      <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase block mb-1`}>
                        Install Start
                      </label>
                      <input
                        type="date"
                        value={editingEvent.installStartDate}
                        onChange={(e) =>
                          setEditingEvent({
                            ...editingEvent,
                            installStartDate: e.target.value
                          })
                        }
                        className={`w-full min-h-[44px] sm:min-h-[36px] ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2 ${BENCH_TEXT.numeric} text-white focus:outline-none focus:border-sky-500`}
                      />
                    </div>
                  </div>

                  <div>
                    <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase block mb-1`}>
                      Site Access / Crane Note
                    </label>
                    <input
                      type="text"
                      placeholder="Gate clearance, hardstand, overhead lines..."
                      value={editingEvent.siteAccessNote}
                      onChange={(e) =>
                        setEditingEvent({
                          ...editingEvent,
                          siteAccessNote: e.target.value
                        })
                      }
                      className={`w-full min-h-[44px] sm:min-h-[36px] ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2.5 text-white placeholder-slate-500 focus:outline-none focus:border-sky-500`}
                    />
                  </div>
                </div>
              )}

              <div>
                <label className={`text-[11px] font-semibold ${BENCH_TEXT.secondary} uppercase block mb-1`}>
                  Event Notes
                </label>
                <textarea
                  rows={2}
                  value={editingEvent.event.notes || ''}
                  onChange={(e) =>
                    setEditingEvent({
                      ...editingEvent,
                      event: { ...editingEvent.event, notes: e.target.value }
                    })
                  }
                  className={`w-full ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg p-2.5 text-white focus:outline-none focus:border-sky-500`}
                />
              </div>
            </div>

            <div className={`flex flex-wrap justify-between items-center gap-2 pt-2 border-t ${BENCH_BORDERS.subtle}`}>
              {editingEvent.projectId && (
                <button
                  type="button"
                  onClick={() => {
                    onOpenProjectDetails(editingEvent.projectId);
                    setEditingEvent(null);
                  }}
                  className="text-xs font-semibold text-sky-300 hover:text-white flex items-center gap-1 cursor-pointer min-h-[36px]"
                >
                  <span>Open Job</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}

              <div className="flex gap-2 ml-auto">
                <button
                  type="button"
                  onClick={() => setEditingEvent(null)}
                  className={`min-h-[44px] sm:min-h-[34px] px-3 rounded-lg border ${BENCH_BORDERS.hairline} ${BENCH_TEXT.secondary} hover:text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer`}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSaveRescheduledEvent}
                  className={`min-h-[44px] sm:min-h-[34px] px-4 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs font-semibold transition-colors cursor-pointer ${BENCH_FOCUS_RING}`}
                >
                  Save Changes
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
