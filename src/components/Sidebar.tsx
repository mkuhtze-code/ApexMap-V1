import React, { useEffect, useRef, useState } from 'react';
import {
  FolderKanban,
  Compass,
  Layers,
  Calendar,
  ShieldCheck,
  BookOpen,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Plus,
  Users,
  LogIn,
  Database
} from 'lucide-react';
import { Project, Lead, Quote } from '../types/crm';
import { ArchtechLogo } from './ArchtechLogo';
import { useAuth } from '../contexts/AuthContext';
import { resolveAuthority } from '../lib/teamAuthority';
import {
  canCreateProject,
  canManageLearning,
  canManageUsers,
  ROLE_LABELS,
  sanitizeExternalUrl
} from '../lib/authority';

export type NavTab =
  | 'operation'
  | 'business'
  | 'status_board'
  | 'leads'
  | 'projects'
  | 'quotes'
  | 'sales_orders'
  | 'job_cost'
  | 'approvals'
  | 'exact_roofing'
  | 'schedule'
  | 'site_visit'
  | 'flashing_designer'
  | 'flashing_library'
  | 'flashing_orders'
  | 'flashing_drawings'
  | 'inventory'
  | 'catalogue'
  | 'wall_profiles'
  | 'automations'
  | 'client_portal'
  | 'settings'
  | 'account'
  | 'signin'
  | 'admin'
  | 'admin_mcp_keys'
  | 'admin_learning';

export type StudioSubTool = 'studio' | 'plan_triage' | 'aerial';

interface SidebarProps {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  studioSubTool?: StudioSubTool;
  onSelectStudioTool?: (tool: StudioSubTool) => void;
  projects: Project[];
  selectedProject?: Project;
  leads?: Lead[];
  quotes?: Quote[];
  pendingApprovalsCount?: number;
  isCollapsed: boolean;
  setIsCollapsed: (collapsed: boolean) => void;
  isClientPortalMode: boolean;
  setIsClientPortalMode: (portal: boolean) => void;
  onQuickNewJob: () => void;
}

type GroupId = 'jobs' | 'studio' | 'flashings' | 'schedule_site' | 'approvals' | 'library';

interface NavChildItem {
  id: string;
  label: string;
  subtitle?: string;
  count?: number;
  active: boolean;
  onSelect: () => void;
}

interface NavGroupConfig {
  id: GroupId;
  label: string;
  icon: React.FC<{ className?: string }>;
  active: boolean;
  count?: number;
  accentCount?: boolean;
  directAction?: () => void;
  children?: NavChildItem[];
}

function resolveOwningGroup(tab: NavTab): GroupId | null {
  if (['status_board', 'projects', 'leads', 'quotes', 'sales_orders', 'job_cost'].includes(tab)) return 'jobs';
  if (tab === 'exact_roofing') return 'studio';
  if (['flashing_designer', 'flashing_library', 'flashing_orders'].includes(tab)) return 'flashings';
  if (['schedule', 'site_visit'].includes(tab)) return 'schedule_site';
  if (tab === 'approvals') return 'approvals';
  if (['catalogue', 'inventory', 'automations'].includes(tab)) return 'library';
  return null;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  setActiveTab,
  studioSubTool = 'studio',
  onSelectStudioTool,
  projects,
  selectedProject,
  leads = [],
  pendingApprovalsCount,
  isCollapsed,
  setIsCollapsed,
  isClientPortalMode,
  setIsClientPortalMode,
  onQuickNewJob
}) => {
  const { activeRole, authorityOverrides, profile, supabaseConfigured, supabaseUser } = useAuth();

  const canCreate = resolveAuthority(activeRole, authorityOverrides).createJobs;
  const isAdminUser = canManageUsers(activeRole);
  const canLearnAdmin = canManageLearning(activeRole);

  const computedPendingApprovals =
    pendingApprovalsCount ??
    projects.reduce(
      (acc, p) =>
        acc + (p.siteUpdateSubmissions || []).filter((s) => s.approvalStatus === 'pending').length,
      0
    );

  const activeProjectsCount = projects.filter((p) => p.status !== 'completed').length;

  const [expandedGroup, setExpandedGroup] = useState<GroupId | null>(
    () => resolveOwningGroup(activeTab) ?? 'jobs'
  );
  const [flyoutState, setFlyoutState] = useState<{
    groupId: GroupId;
    top: number;
  } | null>(null);

  const flyoutRef = useRef<HTMLDivElement | null>(null);
  const railItemRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const hoverCloseTimerRef = useRef<number | null>(null);

  // Keep owning accordion open when activeTab changes from elsewhere (TopBar, Job Home, Cmd+K)
  useEffect(() => {
    const owner = resolveOwningGroup(activeTab);
    if (owner && owner !== 'approvals') {
      setExpandedGroup(owner);
    }
  }, [activeTab]);

  // Close collapsed flyout on outside click or Escape
  useEffect(() => {
    if (!flyoutState) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFlyoutState(null);
      }
    };
    const handlePointerDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (flyoutRef.current && flyoutRef.current.contains(target)) return;
      const triggerBtn = railItemRefs.current[flyoutState.groupId];
      if (triggerBtn && triggerBtn.contains(target)) return;
      setFlyoutState(null);
    };
    window.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handlePointerDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handlePointerDown);
    };
  }, [flyoutState]);

  useEffect(() => {
    if (!isCollapsed) {
      setFlyoutState(null);
    }
  }, [isCollapsed]);

  useEffect(() => {
    return () => {
      if (hoverCloseTimerRef.current) {
        window.clearTimeout(hoverCloseTimerRef.current);
      }
    };
  }, []);

  const clearHoverTimer = () => {
    if (hoverCloseTimerRef.current) {
      window.clearTimeout(hoverCloseTimerRef.current);
      hoverCloseTimerRef.current = null;
    }
  };

  const scheduleFlyoutClose = () => {
    clearHoverTimer();
    hoverCloseTimerRef.current = window.setTimeout(() => {
      setFlyoutState(null);
    }, 150);
  };

  const openFlyoutForGroup = (groupId: GroupId) => {
    clearHoverTimer();
    const btn = railItemRefs.current[groupId];
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    const maxTop = typeof window !== 'undefined' ? window.innerHeight - 230 : rect.top;
    setFlyoutState({
      groupId,
      top: Math.max(12, Math.min(rect.top, maxTop))
    });
  };

  const navigateTo = (tab: NavTab) => {
    setIsClientPortalMode(false);
    setActiveTab(tab);
    setFlyoutState(null);
  };

  const navigateStudio = (tool: StudioSubTool) => {
    setIsClientPortalMode(false);
    if (onSelectStudioTool) {
      onSelectStudioTool(tool);
    } else {
      setActiveTab('exact_roofing');
    }
    setFlyoutState(null);
  };

  const navGroups: NavGroupConfig[] = [
    {
      id: 'jobs',
      label: 'Jobs',
      icon: FolderKanban,
      active:
        !isClientPortalMode &&
        ['status_board', 'projects', 'leads', 'quotes', 'sales_orders', 'job_cost'].includes(activeTab),
      count: activeProjectsCount > 0 ? activeProjectsCount : undefined,
      children: [
        {
          id: 'status_board',
          label: 'Status Board',
          count: activeProjectsCount > 0 ? activeProjectsCount : undefined,
          active: !isClientPortalMode && activeTab === 'status_board',
          onSelect: () => navigateTo('status_board')
        },
        {
          id: 'projects',
          label: 'Active Job',
          subtitle: selectedProject?.projectNumber,
          active: !isClientPortalMode && activeTab === 'projects',
          onSelect: () => navigateTo('projects')
        },
        {
          id: 'leads',
          label: 'Leads & Enquiries',
          count: leads.length > 0 ? leads.length : undefined,
          active: !isClientPortalMode && activeTab === 'leads',
          onSelect: () => navigateTo('leads')
        },
        {
          id: 'quotes',
          label: 'Quotes',
          subtitle: selectedProject ? 'Job scoped' : undefined,
          active: !isClientPortalMode && activeTab === 'quotes',
          onSelect: () => navigateTo('quotes')
        },
        {
          id: 'sales_orders',
          label: 'Sales Orders',
          subtitle: 'Accepted quotes',
          active: !isClientPortalMode && activeTab === 'sales_orders',
          onSelect: () => navigateTo('sales_orders')
        },
        {
          id: 'job_cost',
          label: 'Job Cost Report',
          subtitle: 'Live cost and GP',
          active: !isClientPortalMode && activeTab === 'job_cost',
          onSelect: () => navigateTo('job_cost')
        }
      ]
    },
    {
      id: 'studio',
      label: 'Studio',
      icon: Compass,
      active: !isClientPortalMode && activeTab === 'exact_roofing',
      children: [
        {
          id: 'studio_cad',
          label: 'ApexMap Studio',
          subtitle: 'CAD & takeoff',
          active:
            !isClientPortalMode &&
            activeTab === 'exact_roofing' &&
            studioSubTool === 'studio',
          onSelect: () => navigateStudio('studio')
        },
        {
          id: 'plan_triage',
          label: 'Plan Triage',
          subtitle: 'PDF intake',
          active:
            !isClientPortalMode &&
            activeTab === 'exact_roofing' &&
            studioSubTool === 'plan_triage',
          onSelect: () => navigateStudio('plan_triage')
        },
        {
          id: 'aerial_measure',
          label: 'Aerial Measure',
          subtitle: 'LINZ NZ',
          active:
            !isClientPortalMode &&
            activeTab === 'exact_roofing' &&
            studioSubTool === 'aerial',
          onSelect: () => navigateStudio('aerial')
        }
      ]
    },
    {
      id: 'flashings',
      label: 'Flashings',
      icon: Layers,
      active:
        !isClientPortalMode &&
        ['flashing_designer', 'flashing_library', 'flashing_orders'].includes(activeTab),
      children: [
        {
          id: 'flashing_designer',
          label: 'Flashing Designer',
          subtitle: '2D / Blank / 3D',
          active: !isClientPortalMode && activeTab === 'flashing_designer',
          onSelect: () => navigateTo('flashing_designer')
        },
        {
          id: 'flashing_library',
          label: 'Flashing Library',
          active: !isClientPortalMode && activeTab === 'flashing_library',
          onSelect: () => navigateTo('flashing_library')
        },
        {
          id: 'flashing_orders',
          label: 'Orders & Workshop',
          active: !isClientPortalMode && activeTab === 'flashing_orders',
          onSelect: () => navigateTo('flashing_orders')
        }
      ]
    },
    {
      id: 'schedule_site',
      label: 'Schedule & Site',
      icon: Calendar,
      active: !isClientPortalMode && ['schedule', 'site_visit'].includes(activeTab),
      children: [
        {
          id: 'schedule',
          label: 'Schedule',
          active: !isClientPortalMode && activeTab === 'schedule',
          onSelect: () => navigateTo('schedule')
        },
        {
          id: 'site_visit',
          label: 'On-Site / Field',
          active: !isClientPortalMode && activeTab === 'site_visit',
          onSelect: () => navigateTo('site_visit')
        }
      ]
    },
    {
      id: 'approvals',
      label: 'Approvals',
      icon: ShieldCheck,
      active: !isClientPortalMode && activeTab === 'approvals',
      count: computedPendingApprovals > 0 ? computedPendingApprovals : undefined,
      accentCount: computedPendingApprovals > 0,
      directAction: () => navigateTo('approvals')
    },
    {
      id: 'library',
      label: 'Library',
      icon: BookOpen,
      active:
        !isClientPortalMode &&
        ['catalogue', 'inventory', 'automations'].includes(activeTab),
      children: [
        {
          id: 'catalogue',
          label: 'Price Book',
          active: !isClientPortalMode && activeTab === 'catalogue',
          onSelect: () => navigateTo('catalogue')
        },
        {
          id: 'inventory',
          label: 'Coil & Stock',
          active: !isClientPortalMode && activeTab === 'inventory',
          onSelect: () => navigateTo('inventory')
        },
        {
          id: 'automations',
          label: 'Automations',
          active: !isClientPortalMode && activeTab === 'automations',
          onSelect: () => navigateTo('automations')
        }
      ]
    }
  ];

  const displayName = profile?.full_name || 'Marcus Kuhtze';
  const avatarSrc = sanitizeExternalUrl(profile?.avatar_url);
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const activeFlyoutGroup = flyoutState
    ? navGroups.find((g) => g.id === flyoutState.groupId)
    : undefined;

  return (
    <aside
      className={`archtech-sidebar-shell bg-slate-900 text-slate-200 border-r border-slate-800 flex flex-col shrink-0 min-h-0 h-full z-30 select-none relative ${
        isCollapsed ? 'w-16' : 'w-64'
      }`}
    >
      {/* Brand Header */}
      <div className="h-14 px-3 flex items-center justify-between border-b border-slate-800/80 bg-slate-950/40 shrink-0">
        {!isCollapsed ? (
          <div className="flex items-center gap-2 overflow-hidden py-1 max-w-[172px]">
            <ArchtechLogo variant="dark" className="h-7 w-auto max-w-[160px] object-left" />
          </div>
        ) : (
          <div className="mx-auto flex items-center justify-center py-1">
            <ArchtechLogo variant="icon" className="w-7 h-7 object-contain" />
          </div>
        )}

        <button
          type="button"
          onClick={() => setIsCollapsed(!isCollapsed)}
          className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-800 rounded-md transition-colors cursor-pointer shrink-0"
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

      {/* Primary Spine Navigation */}
      <nav className="flex-1 overflow-y-auto px-2.5 py-3.5 space-y-1" aria-label="Main Navigation">
        {navGroups.map((group) => {
          const Icon = group.icon;
          const hasChildren = Boolean(group.children && group.children.length > 0);
          const isOpen = !isCollapsed && hasChildren && expandedGroup === group.id;
          const isFlyoutOpen = isCollapsed && flyoutState?.groupId === group.id;

          return (
            <div
              key={group.id}
              className="space-y-0.5"
              onMouseEnter={() => {
                if (isCollapsed && hasChildren) {
                  openFlyoutForGroup(group.id);
                }
              }}
              onMouseLeave={() => {
                if (isCollapsed && hasChildren) {
                  scheduleFlyoutClose();
                }
              }}
            >
              <button
                ref={(el) => {
                  railItemRefs.current[group.id] = el;
                }}
                type="button"
                onClick={() => {
                  if (group.directAction) {
                    group.directAction();
                    return;
                  }
                  if (isCollapsed) {
                    if (isFlyoutOpen) {
                      setFlyoutState(null);
                    } else {
                      openFlyoutForGroup(group.id);
                    }
                    return;
                  }
                  setExpandedGroup((prev) => (prev === group.id ? null : group.id));
                }}
                aria-expanded={hasChildren && !isCollapsed ? isOpen : undefined}
                aria-haspopup={hasChildren && isCollapsed ? 'menu' : undefined}
                title={isCollapsed ? group.label : undefined}
                className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-[13px] font-medium transition-colors text-left cursor-pointer group relative ${
                  group.active
                    ? 'bg-slate-800/95 text-white font-semibold'
                    : isFlyoutOpen
                    ? 'bg-slate-800/70 text-white'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800/60'
                }`}
              >
                {group.active && (
                  <span
                    className="w-1 h-4 rounded-full bg-sky-400 shrink-0 -ml-1"
                    aria-hidden="true"
                  />
                )}
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isCollapsed && !group.active ? 'mx-auto' : ''
                  } ${
                    group.active
                      ? 'text-sky-400'
                      : 'text-slate-400 group-hover:text-slate-200'
                  }`}
                />

                {!isCollapsed && (
                  <div className="flex-1 min-w-0 flex items-center justify-between gap-2">
                    <span className="truncate whitespace-nowrap">{group.label}</span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {group.count !== undefined && (
                        <span
                          className={`text-[11px] font-mono tabular-nums ${
                            group.accentCount
                              ? 'text-amber-300 font-semibold'
                              : group.active
                              ? 'text-sky-300 font-semibold'
                              : 'text-slate-400'
                          }`}
                        >
                          {group.count}
                        </span>
                      )}
                      {hasChildren && (
                        <ChevronDown
                          className={`w-3.5 h-3.5 text-slate-400 transition-transform duration-200 ${
                            isOpen ? 'rotate-180 text-slate-200' : ''
                          }`}
                        />
                      )}
                    </div>
                  </div>
                )}

                {isCollapsed && group.accentCount && group.count !== undefined && (
                  <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-400" />
                )}
              </button>

              {/* Inline Staggered Accordion Children (Expanded Sidebar) */}
              {!isCollapsed && hasChildren && group.children && (
                <div className="archtech-accordion" data-open={isOpen ? 'true' : 'false'}>
                  <div className="archtech-accordion-inner">
                    <div className="ml-4 pl-2.5 border-l border-slate-800/90 py-1 space-y-0.5">
                      {group.children.map((child, idx) => (
                        <button
                          key={child.id}
                          type="button"
                          onClick={child.onSelect}
                          style={{ '--stagger-index': idx } as React.CSSProperties}
                          className={`archtech-nav-child w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-xs transition-colors cursor-pointer text-left ${
                            child.active
                              ? 'bg-sky-600/20 text-sky-200 font-semibold'
                              : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50 font-medium'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`w-1.5 h-1.5 rounded-full shrink-0 transition-colors ${
                                child.active ? 'bg-sky-400' : 'bg-slate-600'
                              }`}
                            />
                            <span className="truncate whitespace-nowrap">{child.label}</span>
                          </div>
                          {child.count !== undefined ? (
                            <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                              {child.count}
                            </span>
                          ) : child.subtitle ? (
                            <span className="text-[10px] font-mono text-slate-500 truncate max-w-[82px] shrink-0">
                              {child.subtitle}
                            </span>
                          ) : null}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </nav>

      {/* Collapsed Rail Floating Flyout Menu */}
      {isCollapsed && flyoutState && activeFlyoutGroup?.children && (
        <div
          ref={flyoutRef}
          role="menu"
          aria-label={`${activeFlyoutGroup.label} navigation`}
          style={{ top: `${flyoutState.top}px`, left: '68px' }}
          onMouseEnter={clearHoverTimer}
          onMouseLeave={scheduleFlyoutClose}
          className="archtech-flyout fixed z-50 w-56 rounded-xl bg-slate-900 border border-slate-700/80 shadow-2xl py-2 px-1.5 text-slate-200"
        >
          <div className="px-2.5 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400 border-b border-slate-800 mb-1">
            {activeFlyoutGroup.label}
          </div>
          <div className="space-y-0.5">
            {activeFlyoutGroup.children.map((child) => (
              <button
                key={child.id}
                type="button"
                role="menuitem"
                onClick={child.onSelect}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-lg text-xs cursor-pointer transition-colors text-left ${
                  child.active
                    ? 'bg-sky-600/25 text-sky-200 font-semibold'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                <span className="truncate whitespace-nowrap">{child.label}</span>
                {child.count !== undefined ? (
                  <span className="text-[11px] font-mono tabular-nums text-slate-400 shrink-0">
                    {child.count}
                  </span>
                ) : child.subtitle ? (
                  <span className="text-[10px] font-mono text-slate-500 shrink-0">
                    {child.subtitle}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Primary Action + Role-Gated Admin Utility */}
      <div className="px-2.5 py-2.5 border-t border-slate-800/80 space-y-1.5 shrink-0">
        {!isCollapsed && (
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
        )}

        {isAdminUser && (
          <button
            type="button"
            onClick={() => navigateTo('admin')}
            title={isCollapsed ? 'Admin · Team' : undefined}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              !isClientPortalMode && activeTab === 'admin'
                ? 'bg-slate-800 text-white font-semibold'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
            }`}
          >
            <Users
              className={`w-4 h-4 shrink-0 ${isCollapsed ? 'mx-auto' : ''} ${
                !isClientPortalMode && activeTab === 'admin' ? 'text-sky-400' : 'text-slate-400'
              }`}
            />
            {!isCollapsed && (
              <span className="truncate whitespace-nowrap">Team</span>
            )}
          </button>
        )}

        {canLearnAdmin && (
          <button
            type="button"
            onClick={() => navigateTo('admin_learning')}
            title={isCollapsed ? 'Admin · Aerial Learning' : undefined}
            className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
              !isClientPortalMode && activeTab === 'admin_learning'
                ? 'bg-slate-800 text-white font-semibold'
                : 'text-slate-300 hover:text-white hover:bg-slate-800/70'
            }`}
          >
            <Database
              className={`w-4 h-4 shrink-0 ${isCollapsed ? 'mx-auto' : ''} ${
                !isClientPortalMode && activeTab === 'admin_learning'
                  ? 'text-sky-400'
                  : 'text-slate-400'
              }`}
            />
            {!isCollapsed && (
              <span className="truncate whitespace-nowrap">Aerial Learning</span>
            )}
          </button>
        )}
      </div>

      {/* Bottom Account Identity & Auth */}
      <div className="p-2.5 border-t border-slate-800 bg-slate-950/50 text-xs shrink-0 space-y-2">
        {supabaseConfigured && !supabaseUser && !isCollapsed && (
          <button
            type="button"
            onClick={() => navigateTo('signin')}
            className="w-full py-1.5 px-2.5 rounded-lg bg-sky-700 hover:bg-sky-600 text-white font-semibold text-[11px] flex items-center justify-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap"
          >
            <LogIn className="w-3.5 h-3.5 shrink-0" />
            <span>Sign in</span>
          </button>
        )}

        <button
          type="button"
          onClick={() => navigateTo('account')}
          title={
            isCollapsed
              ? `${displayName} (${ROLE_LABELS[activeRole]}) — Open Account`
              : 'Open personal account & preferences'
          }
          className={`w-full flex items-center gap-2.5 p-1.5 rounded-lg transition-colors cursor-pointer text-left ${
            !isClientPortalMode && activeTab === 'account'
              ? 'bg-slate-800 ring-1 ring-sky-500/40'
              : 'hover:bg-slate-800/70'
          }`}
        >
          {avatarSrc ? (
            <img
              src={avatarSrc}
              alt={displayName}
              className={`w-7 h-7 rounded-full object-cover border border-slate-700 shrink-0 ${
                isCollapsed ? 'mx-auto' : ''
              }`}
            />
          ) : (
            <div
              className={`w-7 h-7 rounded-full bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-200 font-semibold shrink-0 text-[11px] ${
                isCollapsed ? 'mx-auto' : ''
              }`}
            >
              {initials}
            </div>
          )}

          {!isCollapsed && (
            <div className="min-w-0 flex-1">
              <span className="block font-semibold text-slate-100 text-xs truncate">
                {displayName}
              </span>
              <span className="text-[11px] text-slate-400 block truncate">
                {ROLE_LABELS[activeRole]}
              </span>
            </div>
          )}
        </button>
      </div>
    </aside>
  );
};