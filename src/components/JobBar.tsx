import React, { useEffect, useRef, useState } from 'react';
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
import { Button, IconButton } from '../ui/primitives';
import { UI_ELEVATION, UI_FOCUS_RING } from '../ui/tokens';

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
  label: string;
  icon: React.FC<{ className?: string }>;
  onClick: () => void;
  hint?: string;
  badge?: number;
  divider?: boolean;
}

/**
 * One light bar for the whole job. No second header, no flow strip row,
 * no assign row. The rail switches tools. This bar holds identity, state
 * and the next action. The four-step line sits inline on desktop and
 * collapses to one step label on phone.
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
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [menuOpen]);

  const street = (project.siteAddress || project.title || 'Job').split(',')[0].trim();
  const dot =
    severity === 'blocked' ? 'bg-danger' : severity === 'attention' ? 'bg-warning' : 'bg-success';

  const currentIndex = flowSteps.findIndex((step) => step.state === 'current');
  const allDone = flowSteps.length > 0 && flowSteps.every((step) => step.state === 'done');
  const currentStep = currentIndex >= 0 ? flowSteps[currentIndex] : undefined;
  const mobileStepLabel = allDone
    ? 'All steps done'
    : currentStep
      ? `Step ${currentIndex + 1} of ${flowSteps.length} · ${currentStep.label}`
      : '';

  const closeThen = (action: () => void) => () => {
    setMenuOpen(false);
    action();
  };

  const items: MenuItem[] = [
    {
      label: 'Client portal',
      icon: ExternalLink,
      onClick: closeThen(onOpenClientPortal)
    },
    {
      label: 'Site approvals',
      icon: ShieldAlert,
      onClick: closeThen(onOpenSiteApprovals),
      badge: pendingApprovalsCount
    },
    {
      label: 'Logistics and dates',
      icon: Truck,
      onClick: closeThen(onOpenLogistics)
    }
  ];

  if (canAssign && onOpenAssign) {
    items.push({
      label: 'Assign job',
      icon: UserPlus,
      hint: assignedLabel || 'Unassigned',
      onClick: closeThen(onOpenAssign)
    });
  }

  items.push(
    {
      label: 'Log site hours',
      icon: Clock,
      onClick: closeThen(onOpenLogTime)
    },
    {
      label: 'OneDrive sync',
      icon: Cloud,
      onClick: closeThen(onOpenOneDrive)
    },
    {
      label: 'Jobs list',
      icon: FolderKanban,
      onClick: closeThen(onOpenAllJobs)
    }
  );

  if (onOpenSettings) {
    items.push({ label: 'Settings', icon: Settings, onClick: closeThen(onOpenSettings) });
  }

  items.push({
    label: 'Preview client view',
    icon: UserCheck,
    onClick: closeThen(onSwitchPersona),
    divider: true
  });

  return (
    <header className="shrink-0 border-b border-line bg-surface">
      <div className="flex h-14 items-center gap-1.5 px-2 sm:gap-2 sm:px-3 md:h-12">
        <IconButton label="Back" size="sm" onClick={onBack}>
          <ChevronLeft aria-hidden="true" className="h-4 w-4" />
        </IconButton>

        <div className="flex min-w-0 flex-1 items-center gap-2 md:max-w-[150px] md:flex-none lg:max-w-[230px]">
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

        <span className="hidden shrink-0 font-mono text-xs tabular-nums text-ink-2 xl:inline">
          {formatNZD(contractValueNZD)}
        </span>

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
          className="max-w-[136px] sm:max-w-[200px]"
        >
          <span className="min-w-0 truncate">{nextActionLabel}</span>
          <ArrowRight aria-hidden="true" className="h-3 w-3 shrink-0" />
        </Button>

        <div className="relative shrink-0" ref={menuRef}>
          <IconButton
            label="Job actions"
            size="sm"
            onClick={() => setMenuOpen((open) => !open)}
            aria-expanded={menuOpen}
          >
            <MoreHorizontal aria-hidden="true" className="h-5 w-5 sm:h-4 sm:w-4" />
          </IconButton>

          {menuOpen && (
            <div
              className={`absolute right-0 top-full z-50 mt-1 w-64 rounded-lg border border-line bg-surface p-1 ${UI_ELEVATION.overlay}`}
            >
              <div className="px-2 py-1.5 font-mono text-[11px] text-muted">
                {project.projectNumber} · {project.region}
              </div>
              {items.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={item.onClick}
                    className={`flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md px-2.5 text-left text-[13px] font-medium text-ink-2 transition-colors hover:bg-raised hover:text-ink sm:min-h-0 sm:h-9 sm:px-2 sm:text-xs ${UI_FOCUS_RING} ${
                      item.divider ? 'mt-1 border-t border-line pt-1' : ''
                    }`}
                  >
                    <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted" />
                    <span className="min-w-0 flex-1 truncate">{item.label}</span>
                    {item.hint ? (
                      <span className="max-w-[104px] truncate text-[11px] font-normal text-muted">
                        {item.hint}
                      </span>
                    ) : null}
                    {item.badge ? (
                      <span className="ml-auto font-mono text-[11px] tabular-nums text-warning">
                        {item.badge}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
