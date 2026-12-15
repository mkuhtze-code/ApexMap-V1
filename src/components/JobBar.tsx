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
import { UI_FOCUS_RING } from '../ui/tokens';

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
  badge?: number;
  divider?: boolean;
}

/**
 * One light bar for the whole job. No second header, no tool tabs.
 * The rail switches tools. This bar holds identity, state and the next action.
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
    },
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
  ];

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
      <div className="flex min-h-14 items-center gap-1.5 px-2 sm:h-12 sm:gap-2 sm:px-3">
        <button
          type="button"
          onClick={onBack}
          title="Back"
          aria-label="Back"
          className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-ink-2 transition-colors hover:bg-raised hover:text-ink sm:h-8 sm:w-8 sm:rounded ${UI_FOCUS_RING}`}
        >
          <ChevronLeft aria-hidden="true" className="h-4 w-4" />
        </button>

        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${dot}`} />
          <span className="truncate text-sm font-semibold text-ink">{street}</span>
          <span className="hidden shrink-0 font-mono text-[11px] tabular-nums text-muted md:inline">
            {project.projectNumber}
          </span>
        </div>

        <span className="hidden shrink-0 font-mono text-xs tabular-nums text-ink-2 xl:inline">
          {formatNZD(contractValueNZD)}
        </span>

        <button
          type="button"
          onClick={onSearch}
          title="Search jobs and tools (Cmd/Ctrl+K)"
          aria-label="Search jobs and tools"
          className={`hidden h-8 w-8 shrink-0 items-center justify-center rounded text-ink-2 transition-colors hover:bg-raised hover:text-ink sm:flex ${UI_FOCUS_RING}`}
        >
          <Search aria-hidden="true" className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onNextAction}
          title={nextActionLabel}
          aria-label={`Next step: ${nextActionLabel}`}
          className={`inline-flex min-h-11 max-w-[148px] shrink-0 items-center gap-1 rounded-lg bg-cobalt px-2.5 text-xs font-semibold text-white transition-colors hover:bg-cobalt-hover sm:min-h-0 sm:h-8 sm:max-w-[240px] sm:rounded ${UI_FOCUS_RING}`}
        >
          <span className="truncate">{nextActionLabel}</span>
          <ArrowRight aria-hidden="true" className="h-3 w-3 shrink-0" />
        </button>

        <div className="relative shrink-0" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label="Job actions"
            aria-expanded={menuOpen}
            className={`flex h-11 w-11 items-center justify-center rounded-lg text-ink-2 transition-colors hover:bg-raised hover:text-ink sm:h-8 sm:w-8 sm:rounded ${UI_FOCUS_RING}`}
          >
            <MoreHorizontal aria-hidden="true" className="h-5 w-5 sm:h-4 sm:w-4" />
          </button>

          {menuOpen && (
            <div className="absolute right-0 top-full z-50 mt-1 w-60 rounded-md border border-line bg-surface p-1 shadow-lg">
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
                    className={`flex min-h-11 w-full items-center gap-2 rounded-lg px-2.5 text-left text-[13px] font-medium text-ink-2 transition-colors hover:bg-raised hover:text-ink sm:min-h-0 sm:h-9 sm:rounded sm:px-2 sm:text-xs ${UI_FOCUS_RING} ${
                      item.divider ? 'mt-1 border-t border-line pt-1' : ''
                    }`}
                  >
                    <Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted" />
                    <span className="truncate">{item.label}</span>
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
      <div className="border-t border-line px-3 py-2 sm:px-4">
        <JobFlowStrip steps={flowSteps} tone="light" size="sm" />
      </div>
      {canAssign && onOpenAssign && (
        <div className="border-t border-line px-2 py-1.5 sm:px-3">
          <button
            type="button"
            onClick={onOpenAssign}
            className={`flex min-h-10 w-full items-center gap-2 rounded-lg px-2 text-left text-xs text-ink-2 transition-colors hover:bg-raised sm:min-h-8 ${UI_FOCUS_RING}`}
          >
            <UserPlus aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted" />
            <span className="font-semibold text-ink">Assign to</span>
            <span className="min-w-0 flex-1 truncate">{assignedLabel || 'Unassigned'}</span>
            <span className="shrink-0 text-[11px] font-semibold text-cobalt">Change</span>
          </button>
        </div>
      )}
    </header>
  );
};
