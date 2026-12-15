import React from 'react';
import { ChevronDown, Search, Settings } from 'lucide-react';
import { Project } from '../types/crm';
import { ArchtechLogo } from './ArchtechLogo';
import { UI_FOCUS_RING } from '../ui/tokens';

interface Props {
  project?: Project;
  userName?: string;
  showSignIn?: boolean;
  onSignIn?: () => void;
  onOpenJob: () => void;
  onOpenJobs: () => void;
  onOpenSearch: () => void;
  onOpenAccount: () => void;
  onOpenSettings?: () => void;
}

function initialsOf(name?: string): string {
  if (!name) return 'AR';
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('') || 'AR'
  );
}

/**
 * One global bar. Logo, active job, search and account.
 * No second header, no breadcrumb buttons, no job actions.
 */
export const AppTopBar: React.FC<Props> = ({
  project,
  userName,
  showSignIn = false,
  onSignIn,
  onOpenJob,
  onOpenJobs,
  onOpenSearch,
  onOpenAccount,
  onOpenSettings
}) => {
  const street = project?.siteAddress?.split(',')[0]?.trim();

  return (
    <header className="h-14 shrink-0 border-b border-line bg-surface">
      <div className="flex h-full items-center gap-3 px-3 sm:px-4">
        <div className="flex h-full w-[200px] shrink-0 items-center border-r border-line pr-4">
          <ArchtechLogo
            variant="light"
            alt="Archtech Architectural Roofing & Cladding"
            className="h-8 w-auto max-w-[168px]"
          />
        </div>

        <button
          type="button"
          onClick={project ? onOpenJob : onOpenJobs}
          title={project ? `Open ${street || project.projectNumber}` : 'Open the jobs list'}
          className={`flex min-w-0 items-center gap-2 rounded px-1.5 py-1.5 text-left hover:bg-raised ${UI_FOCUS_RING}`}
        >
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-cobalt" />
          <span className="truncate text-sm font-semibold text-ink">
            {project ? project.projectNumber : 'All jobs'}
          </span>
          <span className="hidden truncate text-xs text-muted md:inline">
            {project ? street : 'Pick a job'}
          </span>
          <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted" />
        </button>

        <div className="ml-auto flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onOpenSearch}
            title="Search jobs and tools (Cmd/Ctrl+K)"
            className={`flex h-9 items-center gap-2 rounded border border-line bg-surface px-2.5 text-left text-xs text-muted hover:border-line-strong hover:text-ink ${UI_FOCUS_RING}`}
          >
            <Search aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden md:inline">Search jobs, quotes, tools</span>
            <kbd className="hidden shrink-0 rounded border border-line bg-raised px-1 py-0.5 font-mono text-[11px] text-muted lg:inline">
              ⌘K
            </kbd>
          </button>

          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              title="Settings"
              aria-label="Open settings"
              className={`flex h-9 w-9 items-center justify-center rounded border border-line bg-surface text-muted hover:border-line-strong hover:text-ink ${UI_FOCUS_RING}`}
            >
              <Settings aria-hidden="true" className="h-4 w-4" />
            </button>
          )}

          {showSignIn && onSignIn && (
            <button
              type="button"
              onClick={onSignIn}
              title="Sign in with your email and password"
              className={`flex h-9 items-center gap-1.5 rounded border border-line bg-surface px-2.5 text-xs font-semibold text-ink hover:bg-raised ${UI_FOCUS_RING}`}
            >
              Sign in
            </button>
          )}

          <button
            type="button"
            onClick={onOpenAccount}
            title="Account"
            className={`flex h-9 items-center gap-2 rounded px-1.5 hover:bg-raised ${UI_FOCUS_RING}`}
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-full bg-cobalt-tint text-[11px] font-semibold text-cobalt">
              {initialsOf(userName)}
            </span>
            <span className="hidden max-w-[140px] truncate text-left text-[11px] font-semibold text-ink lg:block">
              {userName || 'Archtech team'}
            </span>
          </button>
        </div>
      </div>
    </header>
  );
};
