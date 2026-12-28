import React, { useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  Calendar,
  ClipboardCheck,
  Compass,
  Database,
  FileSpreadsheet,
  FileText,
  FileUp,
  FolderKanban,
  HardHat,
  KeyRound,
  LayoutGrid,
  Layers,
  Mail,
  Map as MapIcon,
  MoreHorizontal,
  Package,
  PenTool,
  Plus,
  Settings,
  SlidersHorizontal,
  Sparkles,
  UserCircle,
  Users
} from 'lucide-react';
import { Project } from '../types/crm';
import { NavTab } from './Sidebar';
import { ActiveToolId, JOB_TOOLS } from '../utils/jobStages';
import { useAuth } from '../contexts/AuthContext';
import { canManageUsers, ROLE_LABELS } from '../lib/authority';
import { BottomSheet, cn } from '../ui/primitives';
import { UI_FOCUS_RING } from '../ui/tokens';

interface Props {
  variant?: 'rail' | 'bottom';
  projects: Project[];
  selectedProjectId: string;
  activeTab: NavTab;
  activeStage: ActiveToolId;
  inJobShell: boolean;
  onSelectTool: (tool: ActiveToolId) => void;
  onNavigateTab: (tab: NavTab) => void;
  onLaunchMeasureIntake?: (mode: 'aerial' | 'plan_triage') => void;
  onNavigateCompanyTab: (tab: NavTab) => void;
  onOpenClientPortal: (projectId?: string) => void;
  onQuickNewJob: () => void;
  onOpenSettings?: () => void;
}

const TOOL_ICONS: Record<ActiveToolId, React.FC<{ className?: string }>> = {
  site_context: SlidersHorizontal,
  measure_model: Compass,
  flashings: PenTool,
  takeoff_order: Package,
  quote_proposal: FileText,
  site_install: HardHat
};

const TILE_BASE =
  'flex min-h-[48px] cursor-pointer items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-semibold transition-colors';
const TILE_SECONDARY = 'border-line-strong bg-surface text-ink hover:bg-raised';

/**
 * Phone bottom tab bar and More sheet. Light only.
 * Order stays Jobs, Field, Measure, Quote, More.
 */
export const JobRail: React.FC<Props> = ({
  projects,
  selectedProjectId,
  activeTab,
  activeStage,
  inJobShell,
  onSelectTool,
  onNavigateTab,
  onLaunchMeasureIntake,
  onNavigateCompanyTab,
  onOpenClientPortal,
  onQuickNewJob,
  onOpenSettings
}) => {
  const { activeRole, profile } = useAuth();
  const [isCompanyOpen, setIsCompanyOpen] = useState(false);

  const pendingApprovalsCount = useMemo(
    () =>
      projects.reduce(
        (sum, p) =>
          sum + (p.siteUpdateSubmissions || []).filter((s) => s.approvalStatus === 'pending').length,
        0
      ),
    [projects]
  );

  const companyItems: {
    tab: NavTab;
    label: string;
    icon: React.FC<{ className?: string }>;
    badge?: number;
    adminOnly?: boolean;
  }[] = [
    { tab: 'status_board', label: 'Jobs', icon: FolderKanban },
    { tab: 'operation', label: 'Field', icon: Activity },
    { tab: 'business', label: 'Business', icon: BarChart3 },
    { tab: 'leads', label: 'Leads', icon: Users },
    { tab: 'schedule', label: 'Schedule', icon: Calendar },
    {
      tab: 'approvals',
      label: 'Site approvals',
      icon: ClipboardCheck,
      badge: pendingApprovalsCount > 0 ? pendingApprovalsCount : undefined
    },
    { tab: 'catalogue', label: 'Price Book', icon: FileSpreadsheet },
    { tab: 'inventory', label: 'Coil & Stock', icon: Database },
    { tab: 'flashing_library', label: 'Flashing Library', icon: PenTool },
    { tab: 'flashing_orders', label: 'Flashing Orders', icon: Layers },
    { tab: 'automations', label: 'Email Automations', icon: Mail },
    { tab: 'admin_learning', label: 'Aerial Learning', icon: MapIcon, adminOnly: true },
    { tab: 'admin', label: 'Team', icon: Users, adminOnly: true },
    { tab: 'admin_mcp_keys', label: 'MCP API Keys', icon: KeyRound, adminOnly: true },
    { tab: 'settings', label: 'Settings', icon: Settings },
    { tab: 'account', label: 'Account & Role', icon: UserCircle }
  ];

  const visibleCompanyItems = companyItems.filter(
    (item) =>
      (!item.adminOnly || canManageUsers(activeRole)) &&
      (item.tab !== 'settings' || activeRole !== 'client') &&
      (item.tab !== 'business' || activeRole !== 'client')
  );

  const handleSelectCompany = (tab: NavTab) => {
    setIsCompanyOpen(false);
    onNavigateCompanyTab(tab);
  };

  const mobileNavItems = [
    {
      id: 'jobs',
      label: 'Jobs',
      icon: FolderKanban,
      active: !inJobShell && activeTab === 'status_board',
      onClick: () => onNavigateTab('status_board')
    },
    {
      id: 'field',
      label: 'Field',
      icon: LayoutGrid,
      active: !inJobShell && activeTab === 'operation',
      onClick: () => onNavigateTab('operation')
    },
    {
      id: 'measure',
      label: 'Measure',
      icon: Compass,
      active: inJobShell && activeStage === 'measure_model',
      onClick: () => onSelectTool('measure_model')
    },
    {
      id: 'quote',
      label: 'Quote',
      icon: FileText,
      active: inJobShell && activeStage === 'quote_proposal',
      onClick: () => onSelectTool('quote_proposal')
    }
  ];

  const settingsActive = !inJobShell && activeTab === 'settings';
  const moreActive =
    isCompanyOpen ||
    (inJobShell
      ? activeStage !== 'measure_model' && activeStage !== 'quote_proposal'
      : activeTab !== 'status_board' && activeTab !== 'operation' && !settingsActive);
  const openSettings = onOpenSettings ?? (() => onNavigateCompanyTab('settings'));

  const secondaryTools = JOB_TOOLS.filter((tool) =>
    ['flashings', 'takeoff_order', 'site_install'].includes(tool.id)
  );

  return (
    <>
      <nav aria-label="Mobile navigation" className="app-dock select-none">
        <div className="app-dock__tabs" role="group" aria-label="Primary destinations">
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setIsCompanyOpen(false);
                  item.onClick();
                }}
                aria-current={item.active ? 'page' : undefined}
                className={cn('app-dock__tab cursor-pointer', item.active && 'is-active', UI_FOCUS_RING)}
              >
                <Icon aria-hidden="true" className="h-5 w-5 shrink-0" strokeWidth={1.75} />
                <span className="app-dock__tab-label">{item.label}</span>
              </button>
            );
          })}

          <button
            type="button"
            onClick={() => setIsCompanyOpen((v) => !v)}
            aria-expanded={isCompanyOpen}
            aria-label={
              pendingApprovalsCount > 0
                ? `More, ${pendingApprovalsCount} site approvals pending`
                : 'More'
            }
            className={cn('app-dock__tab cursor-pointer', moreActive && 'is-active', UI_FOCUS_RING)}
          >
            <span className="relative inline-flex">
              <MoreHorizontal aria-hidden="true" className="h-5 w-5 shrink-0" strokeWidth={1.75} />
              {pendingApprovalsCount > 0 ? (
                <span
                  aria-hidden="true"
                  className="absolute -right-1 -top-0.5 h-2 w-2 rounded-full bg-warning"
                />
              ) : null}
            </span>
            <span className="app-dock__tab-label">More</span>
          </button>
        </div>

        <div className={cn('app-dock__action', settingsActive && 'is-active')} aria-label="Fixed actions">
          <button
            type="button"
            onClick={() => {
              setIsCompanyOpen(false);
              openSettings();
            }}
            aria-label="Settings"
            title="Settings"
            aria-current={settingsActive ? 'page' : undefined}
            className={cn(
              'inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md transition-colors hover:bg-raised hover:text-ink active:bg-sunken',
              settingsActive ? 'text-cobalt' : 'text-ink-2',
              UI_FOCUS_RING
            )}
          >
            <Settings aria-hidden="true" className="h-5 w-5 shrink-0" strokeWidth={1.75} />
          </button>
        </div>
      </nav>

      <BottomSheet
        open={isCompanyOpen}
        onClose={() => setIsCompanyOpen(false)}
        title="Job Brief & Company"
        description={profile?.full_name || ROLE_LABELS[activeRole]}
      >
        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
            Job tools
          </h3>
          <div className="grid grid-cols-3 gap-2">
            {secondaryTools.map((tool) => {
              const Icon = TOOL_ICONS[tool.id];
              const isActive = inJobShell && activeStage === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => {
                    setIsCompanyOpen(false);
                    onSelectTool(tool.id);
                  }}
                  className={cn(
                    'flex min-h-[48px] cursor-pointer flex-col items-start justify-center gap-1 rounded-lg border px-2 py-2 text-left font-semibold transition-colors',
                    isActive
                      ? 'border-cobalt bg-cobalt-tint text-cobalt hover:bg-cobalt-tint'
                      : 'border-line bg-surface text-ink hover:bg-raised',
                    UI_FOCUS_RING
                  )}
                >
                  <Icon
                    aria-hidden="true"
                    className={cn('h-4 w-4', isActive ? 'text-cobalt' : 'text-muted')}
                  />
                  <span className="truncate text-xs">{tool.toolLabel}</span>
                </button>
              );
            })}
          </div>
        </section>

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
            Quick actions
          </h3>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                setIsCompanyOpen(false);
                onSelectTool('site_context');
              }}
              className={cn(
                TILE_BASE,
                inJobShell && activeStage === 'site_context'
                  ? 'border-cobalt bg-cobalt-tint text-cobalt hover:bg-cobalt-tint'
                  : TILE_SECONDARY,
                UI_FOCUS_RING
              )}
            >
              <SlidersHorizontal
                aria-hidden="true"
                className={cn(
                  'h-4 w-4 shrink-0',
                  inJobShell && activeStage === 'site_context' ? 'text-cobalt' : 'text-muted'
                )}
              />
              <span className="truncate">Job Brief</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsCompanyOpen(false);
                onQuickNewJob();
              }}
              className={cn(
                TILE_BASE,
                'border-transparent bg-cobalt text-white hover:bg-cobalt-hover',
                UI_FOCUS_RING
              )}
            >
              <Plus aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span className="truncate">New Job</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setIsCompanyOpen(false);
                onOpenClientPortal(selectedProjectId);
              }}
              className={cn(TILE_BASE, TILE_SECONDARY, UI_FOCUS_RING)}
            >
              <Sparkles aria-hidden="true" className="h-4 w-4 shrink-0 text-muted" />
              <span className="truncate">Portal</span>
            </button>
          </div>
        </section>

        {onLaunchMeasureIntake ? (
          <section>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
              Start a measure
            </h3>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsCompanyOpen(false);
                  onLaunchMeasureIntake('aerial');
                }}
                className={cn(TILE_BASE, TILE_SECONDARY, UI_FOCUS_RING)}
              >
                <Compass aria-hidden="true" className="h-4 w-4 shrink-0 text-muted" />
                <span className="truncate">Aerial</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsCompanyOpen(false);
                  onLaunchMeasureIntake('plan_triage');
                }}
                className={cn(TILE_BASE, TILE_SECONDARY, UI_FOCUS_RING)}
              >
                <FileUp aria-hidden="true" className="h-4 w-4 shrink-0 text-muted" />
                <span className="truncate">Plan Triage</span>
              </button>
            </div>
          </section>
        ) : null}

        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted">
            Company views
          </h3>
          <div className="grid grid-cols-2 gap-2">
            {visibleCompanyItems.map((item) => {
              const Icon = item.icon;
              const isActive = !inJobShell && activeTab === item.tab;
              return (
                <button
                  key={item.tab}
                  type="button"
                  onClick={() => handleSelectCompany(item.tab)}
                  className={cn(
                    'flex min-h-[48px] cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs font-medium transition-colors',
                    isActive
                      ? 'border-cobalt bg-cobalt-tint text-cobalt hover:bg-cobalt-tint'
                      : 'border-line bg-surface text-ink hover:bg-raised',
                    UI_FOCUS_RING
                  )}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <Icon
                      aria-hidden="true"
                      className={cn(
                        'h-4 w-4 shrink-0',
                        isActive ? 'text-cobalt' : 'text-muted'
                      )}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>
                  {item.badge ? (
                    <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-warning">
                      {item.badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        </section>
      </BottomSheet>
    </>
  );
};
