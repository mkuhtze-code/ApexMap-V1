import React from 'react';
import {
  ArrowRight,
  ChevronLeft,
  Clock,
  Cloud,
  ExternalLink,
  FolderKanban,
  MoreHorizontal,
  Search,
  Settings,
  ShieldAlert,
  Truck,
  UserCheck,
  UserPlus
} from 'lucide-react';
import { Project } from '../types/crm';
import { JobSignalSeverity } from '../ops/signals';
import { formatNZD } from '../utils/formatters';
import { JobFlowStep } from '../utils/jobFlow';
import { JobFlowStrip } from './JobFlowStrip';
import { ActionMenu, ActionMenuItem, Button, IconButton } from '../ui/primitives';

interface Props {
  project: Project;
  flowSteps: JobFlowStep[];
  severity: JobSignalSeverity;
  nextActionLabel: string;
  contractValueNZD: number;
  pendingApprovalsCount?: number;
  assignedLabel?: string;
  canAssign?: boolean;
  onOpenAssign?: () => void;
  onBack: () => void;
  onNextAction: () => void;
  onSearch: () => void;
  onOpenClientPortal: () => void;
  onOpenSiteApprovals: () => void;
  onOpenLogistics: () => void;
  onOpenLogTime: () => void;
  onOpenOneDrive: () => void;
  onOpenAllJobs: () => void;
  onOpenSettings?: () => void;
  onSwitchPersona: () => void;
}

interface MenuItem {
  id: string;
  label: string;
  icon: React.FC<{ className?: string }>;
  onClick: () => void;
  hint?: string;
  badge?: number;
  divider?: boolean;
}

/**
 * One light bar for the whole job. Identity, state and the next action.
 * The four-step line sits inline on desktop and collapses to one step label
 * on phone. The actions menu is the shared collision-safe ActionMenu.
 */
export const JobBar: React.FC<Props> = ({
  project,
  flowSteps,
  severity,
  nextActionLabel,
  contractValueNZD,
  pendingApprovalsCount,
  assignedLabel,
  canAssign = false,
  onOpenAssign,
  onBack,
  onNextAction,
  onSearch,
  onOpenClientPortal,
  onOpenSiteApprovals,
  onOpenLogistics,
  onOpenLogTime,
  onOpenOneDrive,
  onOpenAllJobs,
  onOpenSettings,
  onSwitchPersona
}) => {
  const street = (project.siteAddress || project.title || 'Job').split(',')[0].trim();
  const dot =
    severity === 'blocked' ? 'bg-danger' : severity === 'attention' ? 'bg-warning' : 'bg-success';

  const currentIndex = flowSteps.findIndex((step) => step.state === 'current');
  const allDone = flowSteps.length > 0 && flowSteps.every((step) => step.state === 'done');
  const currentStep = currentIndex >= 0 ? flowSteps[currentIndex] : undefined;
  const mobileStepLabel = [
    allDone
      ? 'All steps done'
      : currentStep
        ? `Step ${currentIndex + 1} of ${flowSteps.length} · ${currentStep.label}`
        : '',
    contractValueNZD > 0 ? formatNZD(contractValueNZD) : ''
  ]
    .filter(Boolean)
    .join(' · ');

  const items: MenuItem[] = [
    {
      id: 'portal',
      label: 'Client portal',
      icon: ExternalLink,
      onClick: onOpenClientPortal
    },
    {
      id: 'approvals',
      label: 'Site approvals',
      icon: ShieldAlert,
      onClick: onOpenSiteApprovals,
      badge: pendingApprovalsCount
    },
    {
      id: 'logistics',
      label: 'Logistics and dates',
      icon: Truck,
      onClick: onOpenLogistics
    }
  ];

  if (canAssign && onOpenAssign) {
    items.push({
      id: 'assign',
      label: 'Assign job',
      icon: UserPlus,
      hint: assignedLabel || 'Unassigned',
      onClick: onOpenAssign
    });
  }

  items.push(
    {
      id: 'time',
      label: 'Log site hours',
      icon: Clock,
      onClick: onOpenLogTime
    },
    {
      id: 'onedrive',
      label: 'OneDrive sync',
      icon: Cloud,
      onClick: onOpenOneDrive
    },
    {
      id: 'jobs',
      label: 'Jobs list',
      icon: FolderKanban,
      onClick: onOpenAllJobs
    }
  );

  if (onOpenSettings) {
    items.push({ id: 'settings', label: 'Settings', icon: Settings, onClick: onOpenSettings });
  }

  items.push({
    id: 'preview',
    label: 'Preview client view',
    icon: UserCheck,
    onClick: onSwitchPersona,
    divider: true
  });

  const actionItems: ActionMenuItem[] = items.map((item) => {
    const Icon = item.icon;
    return {
      id: item.id,
      label: item.label,
      icon: <Icon className="h-3.5 w-3.5 shrink-0" />,
      hint: item.hint,
      badge: item.badge,
      divider: item.divider,
      onSelect: item.onClick
    };
  });

  return (
    <header className="shrink-0 border-b border-line bg-surface">
      <div className="jobbar-inner flex h-14 min-w-0 items-center gap-1.5 px-2 sm:gap-2 sm:px-3 md:h-12">
        <IconButton label="Back" size="sm" onClick={onBack}>
          <ChevronLeft aria-hidden="true" className="h-4 w-4" />
        </IconButton>

        <div className="jobbar-identity flex min-w-0 flex-1 items-center gap-2 md:max-w-[150px] md:flex-none lg:max-w-[230px]">
          <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
          <div className="min-w-0 flex-1">
            <div className="flex min-w-0 items-center gap-2">
              <span className="truncate text-sm font-semibold leading-5 text-ink">{street}</span>
              <span className="hidden shrink-0 font-mono text-[11px] tabular-nums text-muted lg:inline">
                {project.projectNumber}
              </span>
            </div>
            {mobileStepLabel ? (
              <span className="block truncate text-xs leading-4 text-muted md:hidden">
                {mobileStepLabel}
              </span>
            ) : null}
          </div>
        </div>

        <div className="hidden min-w-0 flex-1 md:block">
          <JobFlowStrip steps={flowSteps} tone="light" size="sm" />
        </div>

        {contractValueNZD > 0 ? (
          <span className="hidden shrink-0 font-mono text-xs tabular-nums text-ink-2 md:inline">
            {formatNZD(contractValueNZD)}
          </span>
        ) : null}

        <div className="hidden lg:block">
          <IconButton
            label="Search jobs and tools (Cmd/Ctrl+K)"
            size="sm"
            onClick={onSearch}
          >
            <Search aria-hidden="true" className="h-4 w-4" />
          </IconButton>
        </div>

        <Button
          variant="primary"
          size="sm"
          onClick={onNextAction}
          title={nextActionLabel}
          aria-label={`Next step: ${nextActionLabel}`}
          className="jobbar-primary max-w-[156px] sm:max-w-[200px]"
        >
          <span className="min-w-0 truncate">{nextActionLabel}</span>
          <ArrowRight aria-hidden="true" className="h-3 w-3 shrink-0" />
        </Button>

        <div className="shrink-0">
          <ActionMenu
            label="Job actions"
            menuLabel={`Job actions for ${project.projectNumber}`}
            items={actionItems}
            iconOnly
            icon={<MoreHorizontal aria-hidden="true" className="h-5 w-5 sm:h-4 sm:w-4" />}
            triggerClassName="text-ink-2"
            header={
              <span className="font-mono">
                {project.projectNumber} · {project.region}
              </span>
            }
          />
        </div>
      </div>
    </header>
  );
};
