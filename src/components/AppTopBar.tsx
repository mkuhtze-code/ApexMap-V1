import React from 'react';
import { ChevronDown, Search } from 'lucide-react';
import { Project } from '../types/crm';
import { ArchtechLogo } from './ArchtechLogo';
import { UI_FOCUS_RING } from '../ui/tokens';

interface Props {
  project?: Project;
  /** Quiet one-line location on inner screens, e.g. Jobs / ARCH-2026-041 / Measure. */
  location?: string;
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
 * One global bar on every staff screen: logo, active job, search and account.
 * Light only. Settings lives in the rail foot on desktop and the dock action
 * slot on phone, so there is exactly one fixed settings entry point.
 */
export const AppTopBar: React.FC<Props> = ({
  project,
  location,
  userName,
  showSignIn = false,
  onSignIn,
  onOpenJob,
  onOpenJobs,
  onOpenSearch,
  onOpenAccount
}) => {
  const street = project?.siteAddress?.split(',')[0]?.trim();

  return (
    <header data-testid="app-topbar" className="shrink-0 border-b border-line bg-surface pt-[var(--safe-area-top)]">
      <div className="flex h-14 min-w-0 items-center gap-1.5 px-3 sm:gap-3 sm:px-4">
        <div className="flex h-full shrink-0 items-center md:w-[200px] md:border-r md:border-line md:pr-4">
          <ArchtechLogo
            variant="light"
            alt="Archtech Architectural Roofing & Cladding"
            className="h-7 w-auto max-w-[112px] sm:max-w-[136px] md:h-8 md:max-w-[168px]"
          />
        </div>

        <button
          type="button"
          onClick={project ? onOpenJob : onOpenJobs}
          title={project ? `Open ${street || project.projectNumber}` : 'Open the jobs list'}
          className={`flex min-h-11 min-w-0 flex-1 items-center gap-1.5 rounded px-1.5 py-1.5 text-left hover:bg-raised active:bg-sunken md:min-h-0 md:flex-none md:gap-2 ${UI_FOCUS_RING}`}
        >
          <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-cobalt" />
          <span className="truncate text-sm font-semibold text-ink">
            {project ? project.projectNumber : 'All jobs'}
          </span>
          <span className="hidden truncate text-xs text-muted lg:inline">
            {project ? street : 'Pick a job'}
          </span>
          <ChevronDown aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted" />
        </button>

        {location ? (
          <div
            data-testid="topbar-location-desktop"
            className="hidden min-w-0 flex-1 items-center gap-1.5 px-1 text-xs text-muted md:flex"
            aria-label="Current location"
          >
            <span className="truncate">{location}</span>
          </div>
        ) : null}

        <div className="ml-auto flex shrink-0 items-center gap-0.5 sm:gap-1.5">
          <button
            type="button"
            onClick={onOpenSearch}
            title="Search jobs and tools (Cmd/Ctrl+K)"
            aria-label="Search jobs and tools"
            className={`inline-flex h-11 w-11 items-center justify-center gap-2 rounded border border-line bg-surface text-left text-xs text-muted transition-colors hover:border-line-strong hover:bg-raised hover:text-ink active:bg-sunken md:h-9 md:w-auto md:justify-start md:px-2.5 ${UI_FOCUS_RING}`}
          >
            <Search aria-hidden="true" className="h-4 w-4 shrink-0 md:h-3.5 md:w-3.5" />
            <span className="hidden md:inline">Search jobs, quotes, tools</span>
            <kbd className="hidden shrink-0 rounded border border-line bg-raised px-1 py-0.5 font-mono text-[11px] text-muted lg:inline">
              ⌘K
            </kbd>
          </button>

          {showSignIn && onSignIn && (
            <button
              type="button"
              onClick={onSignIn}
              title="Sign in with your email and password"
              className={`inline-flex h-11 shrink-0 items-center rounded border border-line bg-surface px-2.5 text-xs font-semibold text-ink transition-colors hover:bg-raised active:bg-sunken md:h-9 ${UI_FOCUS_RING}`}
            >
              Sign in
            </button>
          )}

          <button
            type="button"
            onClick={onOpenAccount}
            title="Account"
            aria-label="Account"
            className={`inline-flex h-11 w-11 shrink-0 items-center justify-center gap-2 rounded px-0 hover:bg-raised active:bg-sunken md:h-9 md:w-auto md:px-1.5 ${UI_FOCUS_RING}`}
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
      {location ? (
        <div
          data-testid="topbar-location"
          aria-label="Current location"
          className="flex min-w-0 items-center border-t border-line/70 px-3 py-1 md:hidden"
        >
          <span className="truncate text-[11px] leading-4 text-muted">{location}</span>
        </div>
      ) : null}
    </header>
  );
};
