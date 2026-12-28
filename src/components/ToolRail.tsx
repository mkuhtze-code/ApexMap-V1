import React, { useState } from 'react';
import {
  BarChart3,
  BookOpen,
  Building2,
  Compass,
  FileText,
  FolderKanban,
  HardHat,
  LayoutGrid,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  Settings,
  UserCircle
} from 'lucide-react';
import { NavTab } from './Sidebar';
import { ActiveToolId } from '../utils/jobStages';
import { UI_FOCUS_RING } from '../ui/tokens';

interface Props {
  activeTab: NavTab;
  activeStage: ActiveToolId;
  inJobShell: boolean;
  onNavigate: (tab: NavTab) => void;
  onSelectTool: (tool: ActiveToolId) => void;
  onOpenSettings?: () => void;
  onOpenAccount?: () => void;
  userName?: string;
}

type RailItem =
  | {
      kind: 'nav';
      id: string;
      label: string;
      icon: React.FC<{ className?: string }>;
      tab: NavTab;
      active: boolean;
    }
  | {
      kind: 'tool';
      id: ActiveToolId;
      label: string;
      icon: React.FC<{ className?: string }>;
      active: boolean;
    };

// Display order follows the job line: Map -> Price -> Quote -> Order.
const TOOL_ITEMS: { id: ActiveToolId; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'measure_model', label: 'Measure', icon: Compass },
  { id: 'flashings', label: 'Flashings', icon: PenTool },
  { id: 'quote_proposal', label: 'Quote', icon: FileText },
  { id: 'takeoff_order', label: 'Order', icon: Package },
  { id: 'site_install', label: 'Site', icon: HardHat }
];

// wall_profiles belongs to Library so its active mark stays visible there.
const LIBRARY_TABS: NavTab[] = [
  'catalogue',
  'wall_profiles',
  'inventory',
  'flashing_library',
  'flashing_orders',
  'automations'
];
const COMPANY_TABS: NavTab[] = ['settings', 'account', 'admin', 'admin_mcp_keys', 'admin_learning'];
const JOBS_TABS: NavTab[] = ['status_board', 'leads', 'schedule', 'site_visit', 'approvals', 'quotes'];

/**
 * One flat desktop rail, Dokkit-width (248px, 68px collapsed).
 * Tools act on the active job. The foot owns Settings and Account.
 */
export const ToolRail: React.FC<Props> = ({
  activeTab,
  activeStage,
  inJobShell,
  onNavigate,
  onSelectTool,
  onOpenSettings,
  onOpenAccount,
  userName
}) => {
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem('archtech_tool_rail_collapsed') === '1';
    } catch {
      return false;
    }
  });

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('archtech_tool_rail_collapsed', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const toolContextActive =
    inJobShell || activeTab === 'exact_roofing' || activeTab === 'flashing_designer';

  const items: RailItem[] = [
    {
      kind: 'nav',
      id: 'field',
      label: 'Field',
      icon: LayoutGrid,
      tab: 'operation',
      active: activeTab === 'operation' && !inJobShell
    },
    {
      kind: 'nav',
      id: 'business',
      label: 'Business',
      icon: BarChart3,
      tab: 'business',
      active: activeTab === 'business' && !inJobShell
    },
    {
      kind: 'nav',
      id: 'jobs',
      label: 'Jobs',
      icon: FolderKanban,
      tab: 'status_board',
      active: JOBS_TABS.includes(activeTab) && !inJobShell
    },
    ...TOOL_ITEMS.map<RailItem>((tool) => ({
      kind: 'tool',
      id: tool.id,
      label: tool.label,
      icon: tool.icon,
      active: toolContextActive && activeStage === tool.id
    })),
    {
      kind: 'nav',
      id: 'library',
      label: 'Library',
      icon: BookOpen,
      tab: 'catalogue',
      active: LIBRARY_TABS.includes(activeTab) && !inJobShell
    },
    {
      kind: 'nav',
      id: 'company',
      label: 'Company',
      icon: Building2,
      tab: 'settings',
      active: COMPANY_TABS.includes(activeTab) && !inJobShell && activeTab !== 'settings' && activeTab !== 'account'
    }
  ];

  const rowBase = `relative flex min-h-11 w-full items-center rounded-md text-[13px] transition-colors active:bg-sunken ${UI_FOCUS_RING}`;
  const rowState = (active: boolean) =>
    active
      ? 'bg-cobalt-tint font-semibold text-cobalt'
      : 'font-medium text-ink-2 hover:bg-paper hover:text-ink';

  return (
    <aside
      aria-label="Primary tool rail"
      className={`flex h-full shrink-0 flex-col border-r border-line bg-surface transition-[width] duration-200 ${
        collapsed ? 'w-[var(--shell-rail-collapsed-width)]' : 'w-[var(--shell-rail-width)]'
      }`}
    >
      <nav aria-label="Tools" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-3">
        <div className="space-y-0.5">
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                title={collapsed ? item.label : undefined}
                aria-current={item.active ? 'page' : undefined}
                onClick={() => {
                  if (item.kind === 'tool') {
                    onSelectTool(item.id);
                  } else {
                    onNavigate(item.tab);
                  }
                }}
                className={`${rowBase} ${collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'} ${rowState(item.active)}`}
              >
                {item.active && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-y-2 left-0 w-0.5 rounded-r bg-cobalt"
                  />
                )}
                <Icon className="h-[18px] w-[18px] shrink-0" />
                {!collapsed && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </div>
      </nav>

      <div className="space-y-0.5 border-t border-line p-2">
        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            title={collapsed ? 'Settings' : undefined}
            aria-current={activeTab === 'settings' && !inJobShell ? 'page' : undefined}
            className={`${rowBase} ${collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'} ${rowState(
              activeTab === 'settings' && !inJobShell
            )}`}
          >
            <Settings aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
            {!collapsed && <span className="truncate">Settings</span>}
          </button>
        )}
        {onOpenAccount && (
          <button
            type="button"
            onClick={onOpenAccount}
            title={collapsed ? 'Account' : undefined}
            aria-current={activeTab === 'account' && !inJobShell ? 'page' : undefined}
            className={`${rowBase} ${collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'} ${rowState(
              activeTab === 'account' && !inJobShell
            )}`}
          >
            <UserCircle aria-hidden="true" className="h-[18px] w-[18px] shrink-0" />
            {!collapsed && <span className="min-w-0 flex-1 truncate">Account</span>}
            {!collapsed && userName ? (
              <span className="max-w-[84px] truncate text-[11px] font-normal text-muted">
                {userName}
              </span>
            ) : null}
          </button>
        )}
        <button
          type="button"
          onClick={toggleCollapsed}
          title={collapsed ? 'Expand rail' : 'Collapse rail'}
          aria-label={collapsed ? 'Expand rail' : 'Collapse rail'}
          className={`flex min-h-11 w-full items-center rounded-md text-xs font-medium text-muted transition-colors hover:bg-paper hover:text-ink active:bg-sunken ${UI_FOCUS_RING} ${
            collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5'
          }`}
        >
          {collapsed ? (
            <PanelLeftOpen aria-hidden="true" className="h-4 w-4 shrink-0" />
          ) : (
            <PanelLeftClose aria-hidden="true" className="h-4 w-4 shrink-0" />
          )}
          {!collapsed && <span>Collapse</span>}
        </button>
      </div>
    </aside>
  );
};
