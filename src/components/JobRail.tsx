import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Building2,
  Calendar,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Compass,
  Database,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  HardHat,
  KeyRound,
  Layers,
  Mail,
  Map as MapIcon,
  Package,
  PenTool,
  Plus,
  Search,
  Settings,
  ShieldAlert,
  SlidersHorizontal,
  Sparkles,
  UserCircle,
  Users,
  X
} from 'lucide-react';
import { Project, Quote } from '../types/crm';
import { NavTab } from './Sidebar';
import {
  ActiveToolId,
  computeJobSummaryStats,
  getJobAddressHeadline,
  JOB_TOOLS
} from '../utils/jobStages';
import { useAuth } from '../contexts/AuthContext';
import { canManageUsers, ROLE_LABELS } from '../lib/authority';
import { ArchtechLogo } from './ArchtechLogo';

interface Props {
  projects: Project[];
  quotes: Quote[];
  selectedProjectId: string;
  activeTab: NavTab;
  activeStage: ActiveToolId;
  inJobShell: boolean;
  isCollapsed: boolean;
  setIsCollapsed: (val: boolean) => void;
  focusSearchTrigger?: number;
  onSelectJob: (projectId: string) => void;
  onSelectTool: (tool: ActiveToolId) => void;
  onNavigateCompanyTab: (tab: NavTab) => void;
  onOpenClientPortal: (projectId?: string) => void;
  onQuickNewJob: () => void;
  onOpenCommandPalette: () => void;
  onCloseMobile?: () => void;
}

const TOOL_ICONS: Record<ActiveToolId, React.FC<{ className?: string }>> = {
  site_context: SlidersHorizontal,
  measure_model: Compass,
  flashings: PenTool,
  takeoff_order: Package,
  quote_proposal: FileText,
  site_install: HardHat
};

export const JobRail: React.FC<Props> = ({
  projects,
  quotes,
  selectedProjectId,
  activeTab,
  activeStage,
  inJobShell,
  isCollapsed,
  setIsCollapsed,
  focusSearchTrigger = 0,
  onSelectJob,
  onSelectTool,
  onNavigateCompanyTab,
  onOpenClientPortal,
  onQuickNewJob,
  onOpenCommandPalette,
  onCloseMobile
}) => {
  const { activeRole, profile } = useAuth();
  const [filter, setFilter] = useState('');
  const [isCompanyOpen, setIsCompanyOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const companyMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focusSearchTrigger > 0) {
      if (isCollapsed) setIsCollapsed(false);
      setTimeout(() => searchInputRef.current?.focus(), 40);
    }
  }, [focusSearchTrigger, isCollapsed, setIsCollapsed]);

  useEffect(() => {
    if (!isCompanyOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (companyMenuRef.current && !companyMenuRef.current.contains(e.target as Node)) {
        setIsCompanyOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [isCompanyOpen]);

  const pendingApprovalsCount = useMemo(
    () =>
      projects.reduce(
        (sum, p) =>
          sum + (p.siteUpdateSubmissions || []).filter((s) => s.approvalStatus === 'pending').length,
        0
      ),
    [projects]
  );

  const filteredProjects = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return projects;
    return projects.filter(
      (p) =>
        p.siteAddress.toLowerCase().includes(q) ||
        p.clientName.toLowerCase().includes(q) ||
        p.projectNumber.toLowerCase().includes(q) ||
        p.title.toLowerCase().includes(q)
    );
  }, [projects, filter]);

  const activeJob = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) || projects[0],
    [projects, selectedProjectId]
  );

  const companyItems: {
    tab: NavTab;
    label: string;
    icon: React.FC<{ className?: string }>;
    badge?: number;
    adminOnly?: boolean;
  }[] = [
    { tab: 'status_board', label: 'All Jobs Board', icon: FolderKanban },
    { tab: 'leads', label: 'Leads & Enquiries', icon: Users },
    { tab: 'schedule', label: 'Crew Schedule', icon: Calendar },
    {
      tab: 'approvals',
      label: 'Site Approvals',
      icon: ClipboardCheck,
      badge: pendingApprovalsCount > 0 ? pendingApprovalsCount : undefined
    },
    { tab: 'catalogue', label: 'Price Book', icon: FileSpreadsheet },
    { tab: 'inventory', label: 'Coil & Stock', icon: Database },
    { tab: 'flashing_library', label: 'Flashing Library', icon: PenTool },
    { tab: 'flashing_orders', label: 'Flashing Orders', icon: Layers },
    { tab: 'automations', label: 'Email Automations', icon: Mail },
    { tab: 'admin_learning', label: 'Aerial Learning', icon: MapIcon, adminOnly: true },
    { tab: 'admin', label: 'Users & Roles', icon: Settings, adminOnly: true },
    { tab: 'admin_mcp_keys', label: 'MCP API Keys', icon: KeyRound, adminOnly: true },
    { tab: 'account', label: 'Account & Role', icon: UserCircle }
  ];

  const visibleCompanyItems = companyItems.filter(
    (item) => !item.adminOnly || canManageUsers(activeRole)
  );

  const handleSelectCompany = (tab: NavTab) => {
    setIsCompanyOpen(false);
    onNavigateCompanyTab(tab);
    onCloseMobile?.();
  };

  return (
    <aside
      className={`${
        isCollapsed ? 'w-14' : 'w-64'
      } h-full bg-[#070b14] border-r border-slate-800/90 text-slate-200 flex flex-col shrink-0 transition-all duration-150 select-none relative z-30`}
    >
      {/* Top Bar */}
      <div className="h-11 px-2.5 border-b border-slate-800/80 flex items-center justify-between gap-1.5 shrink-0">
        {!isCollapsed ? (
          <ArchtechLogo variant="dark" className="h-6 w-auto object-left shrink-0" />
        ) : (
          <button
            type="button"
            onClick={() => setIsCollapsed(false)}
            className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-300 hover:bg-slate-800/80 cursor-pointer mx-auto"
            title="Expand Navigation"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        )}

        {!isCollapsed && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => {
                onQuickNewJob();
                onCloseMobile?.();
              }}
              className="h-7 px-2 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-semibold flex items-center gap-1 cursor-pointer whitespace-nowrap"
              title="New Roofing Job"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Job</span>
            </button>
            {onCloseMobile ? (
              <button
                type="button"
                onClick={onCloseMobile}
                className="w-7 h-7 rounded-md flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                title="Close Drawer"
              >
                <X className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setIsCollapsed(true)}
                className="w-7 h-7 rounded-md flex items-center justify-center text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                title="Collapse Navigation"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Persistent Active Job Selector Chip (Axis 1 Anchor) */}
      {!isCollapsed && activeJob && (
        <div className="px-2 pt-2 pb-1.5 border-b border-slate-800/70 shrink-0">
          <div className="text-[11px] font-medium text-slate-400 px-1 mb-1 flex items-center justify-between">
            <span>Current Job</span>
            <span className="font-mono text-slate-500">{activeJob.projectNumber}</span>
          </div>
          <select
            aria-label="Current active job"
            value={activeJob.id}
            onChange={(e) => onSelectJob(e.target.value)}
            className="w-full h-8 px-2 rounded-lg bg-slate-900 border border-slate-700/90 text-xs font-semibold text-white focus:outline-none focus:border-sky-500 cursor-pointer truncate"
          >
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {getJobAddressHeadline(p)} — {p.clientName}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Axis 2: First-Class Tools (1-click direct entry from anywhere) */}
      <nav aria-label="Primary Tools" className="px-1.5 py-2 border-b border-slate-800/70 space-y-0.5 shrink-0">
        {!isCollapsed && (
          <div className="px-2 pb-1 text-[11px] font-semibold text-slate-500 flex items-center justify-between">
            <span>Tools</span>
            <button
              type="button"
              onClick={onOpenCommandPalette}
              className="text-[10px] font-mono text-slate-400 hover:text-white cursor-pointer"
              title="Command Palette (Cmd/Ctrl+K)"
            >
              ⌘K
            </button>
          </div>
        )}

        {JOB_TOOLS.map((tool) => {
          const Icon = TOOL_ICONS[tool.id];
          const isToolActive = inJobShell && activeStage === tool.id;
          return (
            <button
              key={tool.id}
              type="button"
              onClick={() => {
                onSelectTool(tool.id);
                onCloseMobile?.();
              }}
              title={tool.shortcut ? `${tool.toolLabel} (${tool.shortcut})` : tool.toolLabel}
              className={`w-full rounded-lg transition-colors cursor-pointer flex items-center ${
                isCollapsed
                  ? 'h-9 w-10 mx-auto justify-center'
                  : 'h-8 px-2.5 justify-between gap-2'
              } ${
                isToolActive
                  ? 'bg-sky-600/20 text-white border border-sky-500/40'
                  : 'text-slate-300 hover:bg-slate-900 hover:text-white border border-transparent'
              }`}
            >
              <span className="flex items-center gap-2 min-w-0">
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    isToolActive ? 'text-sky-400' : 'text-slate-400'
                  }`}
                />
                {!isCollapsed && (
                  <span className="text-xs font-medium truncate whitespace-nowrap">
                    {tool.toolLabel}
                  </span>
                )}
              </span>
              {!isCollapsed && tool.shortcut && (
                <span className="text-[10px] font-mono text-slate-500 shrink-0">
                  {tool.shortcut}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* Search & Fast Job Switcher List */}
      {!isCollapsed ? (
        <div className="px-2 pt-2 pb-1 shrink-0">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 text-slate-500 absolute left-2.5 pointer-events-none" />
            <input
              ref={searchInputRef}
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Switch job ( / )"
              className="w-full h-8 pl-8 pr-7 rounded-lg bg-slate-900/90 border border-slate-800 text-xs text-slate-100 placeholder-slate-500 focus:outline-none focus:border-sky-500/70"
            />
            {filter && (
              <button
                type="button"
                onClick={() => setFilter('')}
                className="absolute right-2 text-slate-500 hover:text-slate-200 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="p-1.5 border-b border-slate-800/70 flex flex-col items-center gap-1">
          <button
            type="button"
            onClick={onQuickNewJob}
            className="w-9 h-9 rounded-lg bg-sky-600 hover:bg-sky-500 text-white flex items-center justify-center cursor-pointer"
            title="New Job"
          >
            <Plus className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="flex-1 overflow-y-auto py-1 px-1.5 space-y-0.5">
        {!isCollapsed && (
          <div className="px-2 py-1 flex items-center justify-between text-[11px] font-semibold text-slate-500">
            <span>Jobs ({filteredProjects.length})</span>
            {pendingApprovalsCount > 0 && (
              <button
                type="button"
                onClick={() => handleSelectCompany('approvals')}
                className="text-amber-400 hover:text-amber-300 font-semibold flex items-center gap-1 cursor-pointer"
              >
                <ShieldAlert className="w-3 h-3" />
                <span>{pendingApprovalsCount}</span>
              </button>
            )}
          </div>
        )}

        {filteredProjects.map((proj) => {
          const isSelected = proj.id === selectedProjectId;
          const stats = computeJobSummaryStats(proj, quotes);
          const address = getJobAddressHeadline(proj);

          if (isCollapsed) {
            return (
              <button
                key={proj.id}
                type="button"
                onClick={() => {
                  onSelectJob(proj.id);
                  onCloseMobile?.();
                }}
                title={`${address} · ${proj.clientName}`}
                className={`w-10 h-9 mx-auto rounded-lg flex items-center justify-center text-[11px] font-bold transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-slate-800 text-white border border-sky-500/60'
                    : 'text-slate-400 hover:bg-slate-900 hover:text-slate-100'
                }`}
              >
                {address.slice(0, 2).toUpperCase()}
              </button>
            );
          }

          return (
            <button
              key={proj.id}
              type="button"
              onClick={() => {
                onSelectJob(proj.id);
                onCloseMobile?.();
              }}
              className={`w-full text-left px-2.5 py-1.5 rounded-lg transition-colors cursor-pointer flex flex-col gap-0.5 border ${
                isSelected
                  ? 'bg-slate-800/90 text-white border-slate-700'
                  : 'text-slate-400 hover:bg-slate-900/90 hover:text-slate-100 border-transparent'
              }`}
            >
              <div className="flex items-center justify-between gap-1.5 min-w-0">
                <span
                  className={`text-xs font-semibold truncate ${
                    isSelected ? 'text-white' : 'text-slate-200'
                  }`}
                >
                  {address}
                </span>
                {stats.conflicts.length > 0 && (
                  <AlertTriangle
                    className="w-3 h-3 text-amber-400 shrink-0"
                    aria-label={stats.conflicts[0]}
                  />
                )}
              </div>
              <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500 truncate tabular-nums">
                <span className="truncate">{proj.clientName}</span>
                <span className="shrink-0 font-mono text-slate-400">
                  {stats.totalAreaM2}m²
                </span>
              </div>
            </button>
          );
        })}

        {!isCollapsed && filteredProjects.length === 0 && (
          <div className="px-3 py-4 text-center text-xs text-slate-500">
            No matching jobs.
          </div>
        )}
      </div>

      {/* Bottom Company Overflow & Role Strip */}
      <div className="p-2 border-t border-slate-800/80 space-y-1.5 shrink-0" ref={companyMenuRef}>
        {isCompanyOpen && (
          <div
            className={`absolute ${
              isCollapsed ? 'left-14 bottom-2' : 'left-2 right-2 bottom-14'
            } bg-[#0d1424] border border-slate-700/90 rounded-xl shadow-2xl p-1.5 z-50 max-h-[75vh] overflow-y-auto`}
          >
            <div className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-400 border-b border-slate-800/80 mb-1 flex items-center justify-between">
              <span>Company Tools</span>
              <span className="font-mono text-slate-500">{ROLE_LABELS[activeRole]}</span>
            </div>
            <div className="space-y-0.5">
              {visibleCompanyItems.map((item) => {
                const Icon = item.icon;
                const isActive = !inJobShell && activeTab === item.tab;
                return (
                  <button
                    key={item.tab}
                    type="button"
                    onClick={() => handleSelectCompany(item.tab)}
                    className={`w-full px-2.5 py-2 rounded-lg text-xs font-medium flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                      isActive
                        ? 'bg-sky-600/20 text-sky-300 border border-sky-500/30'
                        : 'text-slate-300 hover:bg-slate-800/90 hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2 min-w-0">
                      <Icon className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                      <span className="truncate">{item.label}</span>
                    </span>
                    {item.badge && (
                      <span className="text-[10px] font-mono font-bold text-amber-300">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}

              <div className="border-t border-slate-800 my-1 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsCompanyOpen(false);
                    onOpenClientPortal(selectedProjectId);
                    onCloseMobile?.();
                  }}
                  className="w-full px-2.5 py-2 rounded-lg text-xs font-medium flex items-center gap-2 text-emerald-300 hover:bg-emerald-950/50 cursor-pointer"
                >
                  <Sparkles className="w-3.5 h-3.5 shrink-0" />
                  <span>Client Portal</span>
                </button>
              </div>
            </div>
          </div>
        )}

        <button
          type="button"
          onClick={() => setIsCompanyOpen((v) => !v)}
          className={`w-full h-9 rounded-lg px-2.5 flex items-center justify-between gap-2 text-xs font-semibold transition-colors cursor-pointer border ${
            !inJobShell || isCompanyOpen
              ? 'bg-slate-800 text-white border-slate-700'
              : 'bg-slate-900/80 text-slate-300 hover:text-white border-slate-800 hover:border-slate-700'
          }`}
          title="Company tools: Jobs Board, Price Book, Coil Stock, Admin"
        >
          <span className="flex items-center gap-2 min-w-0">
            <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
            {!isCollapsed && (
              <span className="truncate">
                Company
                {!inJobShell && activeTab !== 'projects'
                  ? ` · ${
                      visibleCompanyItems.find((i) => i.tab === activeTab)?.label || 'Tools'
                    }`
                  : ''}
              </span>
            )}
          </span>
          {!isCollapsed && (
            <span className="text-[10px] font-mono text-slate-400 shrink-0">
              {pendingApprovalsCount > 0 ? `${pendingApprovalsCount}!` : '···'}
            </span>
          )}
        </button>

        {!isCollapsed && (
          <div className="px-1.5 flex items-center justify-between text-[10px] text-slate-500">
            <span className="truncate">{profile?.full_name || ROLE_LABELS[activeRole]}</span>
            <span className="font-mono text-slate-600 shrink-0">M · F · O · Q · S</span>
          </div>
        )}
      </div>
    </aside>
  );
};
