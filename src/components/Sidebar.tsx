import React from 'react';
import {
  FolderKanban,
  Calendar,
  ShieldCheck,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  Plus
} from 'lucide-react';
import { Project, Lead, Quote } from '../types/crm';
import { ArchtechLogo } from './ArchtechLogo';
import { useAuth } from '../contexts/AuthContext';
import { canCreateProject, ROLE_LABELS } from '../lib/authority';

export type NavTab =
  | 'status_board'
  | 'leads'
  | 'projects'
  | 'quotes'
  | 'approvals'
  | 'exact_roofing'
  | 'schedule'
  | 'site_visit'
  | 'flashing_library'
  | 'flashing_orders'
  | 'inventory'
  | 'catalogue'
  | 'automations'
  | 'client_portal';

interface SidebarProps {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  projects: Project[];
  leads?: Lead[];
  quotes?: Quote[];
  pendingApprovalsCount?: number;
  isCollapsed: boolean;
  setIsCollapsed: (collapsed: boolean) => void;
  isClientPortalMode: boolean;
  setIsClientPortalMode: (portal: boolean) => void;
  onQuickNewJob: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  projects,
  pendingApprovalsCount,
  isCollapsed,
  setIsCollapsed,
  isClientPortalMode,
  setIsClientPortalMode,
  onQuickNewJob
}) => {
  const { activeRole, profile } = useAuth();
  const canCreate = canCreateProject(activeRole);

  const computedPendingApprovals =
    pendingApprovalsCount ??
    projects.reduce(
      (acc, p) =>
        acc + (p.siteUpdateSubmissions || []).filter((s) => s.approvalStatus === 'pending').length,
      0
    );

  const activeProjectsCount = projects.filter((p) => p.status !== 'completed').length;

  const isJobsActive =
    !isClientPortalMode &&
    ['status_board', 'projects', 'leads', 'quotes', 'exact_roofing'].includes(activeTab);

  const isScheduleSiteActive =
    !isClientPortalMode && ['schedule', 'site_visit'].includes(activeTab);

  const isApprovalsActive = !isClientPortalMode && activeTab === 'approvals';

  const isLibraryActive =
    !isClientPortalMode &&
    ['catalogue', 'flashing_library', 'flashing_orders', 'inventory', 'automations'].includes(
      activeTab
    );

  const navItems: {
    key: NavTab;
    label: string;
    icon: React.FC<{ className?: string }>;
    active: boolean;
    count?: number;
    accentCount?: boolean;
  }[] = [
    {
      key: 'status_board',
      label: 'Jobs',
      icon: FolderKanban,
      active: isJobsActive,
      count: activeProjectsCount > 0 ? activeProjectsCount : undefined
    },
    {
      key: 'schedule',
      label: 'Schedule & Site',
      icon: Calendar,
      active: isScheduleSiteActive
    },
    {
      key: 'approvals',
      label: 'Approvals',
      icon: ShieldCheck,
      active: isApprovalsActive,
      count: computedPendingApprovals > 0 ? computedPendingApprovals : undefined,
      accentCount: computedPendingApprovals > 0
    },
    {
      key: 'catalogue',
      label: 'Library',
      icon: BookOpen,
      active: isLibraryActive
    }
  ];

  const initials = (profile?.full_name || 'MK')
    .split(' ')
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <aside
      className={`bg-slate-900 text-slate-200 border-r border-slate-800 flex flex-col shrink-0 min-h-0 h-full transition-all duration-200 z-30 select-none ${
        isCollapsed ? 'w-16' : 'w-60'
      }`}
    >
      {/* Brand Header */}
      <div className="h-14 px-3 flex items-center justify-between border-b border-slate-800/80 bg-slate-950/40">
        {!isCollapsed ? (
          <div className="flex items-center gap-2 overflow-hidden py-1 max-w-[160px]">
            <ArchtechLogo variant="dark" className="h-7 w-auto max-w-[150px] object-left" />
          </div>
        ) : (
          <div className="mx-auto flex items-center justify-center py-1">
            <ArchtechLogo variant="icon" className="w-7 h-7 object-contain" />
          </div>
        )}

        <button
          type="button"
          onClick={() => setIsCollapsed(!isCollapsed)}
          className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-md transition-colors cursor-pointer"
          title={isCollapsed ? 'Expand navigation' : 'Collapse navigation'}
          aria-label={isCollapsed ? 'Expand navigation' : 'Collapse navigation'}
        >
          {isCollapsed ? (
            <ChevronRight className="w-4 h-4" />
          ) : (
            <ChevronLeft className="w-4 h-4" />
          )}
        </button>
      </div>

      {/* Primary Navigation: Calm 4-Item Spine */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-4 space-y-1" aria-label="Main Navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => {
                setIsClientPortalMode(false);
                setActiveTab(item.key);
              }}
              className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-[13px] font-medium transition-colors text-left cursor-pointer group ${
                item.active
                  ? 'bg-sky-600/95 text-white font-semibold shadow-2xs ring-1 ring-sky-400/30'
                  : 'text-slate-300 hover:text-white hover:bg-slate-800/80'
              }`}
              title={isCollapsed ? item.label : undefined}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${
                  item.active ? 'text-white' : 'text-slate-400 group-hover:text-slate-200'
                }`}
              />

              {!isCollapsed && (
                <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
                  <span className="truncate">{item.label}</span>
                  {item.count !== undefined && (
                    <span
                      className={`text-[11px] font-mono tabular-nums shrink-0 ${
                        item.active
                          ? 'text-sky-100 font-semibold'
                          : item.accentCount
                          ? 'text-amber-300 font-semibold'
                          : 'text-slate-400'
                      }`}
                    >
                      {item.count}
                    </span>
                  )}
                </div>
              )}
            </button>
          );
        })}
      </nav>

      {/* Primary Action */}
      {!isCollapsed && (
        <div className="p-3 border-t border-slate-800/80">
          <button
            type="button"
            onClick={onQuickNewJob}
            disabled={!canCreate}
            title={
              canCreate
                ? 'Create a new job'
                : `Role "${ROLE_LABELS[activeRole]}" cannot create jobs`
            }
            className={`w-full py-2 px-3 text-xs font-semibold rounded-lg flex items-center justify-center gap-2 transition-colors border whitespace-nowrap ${
              canCreate
                ? 'bg-slate-800 hover:bg-slate-700 text-white cursor-pointer border-slate-700/60'
                : 'bg-slate-900 text-slate-500 cursor-not-allowed border-slate-800'
            }`}
          >
            <Plus className="w-3.5 h-3.5 text-sky-400" />
            <span>New Job</span>
          </button>
        </div>
      )}

      {/* User Identity */}
      <div className="p-3 border-t border-slate-800 bg-slate-950/40 text-xs">
        {!isCollapsed ? (
          <div className="flex items-center gap-2.5 overflow-hidden">
            <div className="w-7 h-7 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 font-semibold shrink-0 text-[11px]">
              {initials}
            </div>
            <div className="truncate">
              <span className="block font-semibold text-slate-200 text-xs truncate">
                {profile?.full_name || 'Marcus Kuhtze'}
              </span>
              <span className="text-[11px] text-slate-400 block truncate">
                {ROLE_LABELS[activeRole]}
              </span>
            </div>
          </div>
        ) : (
          <div
            className="w-7 h-7 mx-auto rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 font-semibold text-[11px]"
            title={`${profile?.full_name || 'Marcus Kuhtze'} (${ROLE_LABELS[activeRole]})`}
          >
            {initials}
          </div>
        )}
      </div>
    </aside>
  );
};