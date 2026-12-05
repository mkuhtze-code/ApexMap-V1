import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Building2,
  Calendar,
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
  MoreHorizontal,
  Package,
  PenTool,
  Plus,
  Settings,
  SlidersHorizontal,
  Sparkles,
  UserCircle,
  Users,
  X
} from 'lucide-react';
import { Project } from '../types/crm';
import { NavTab } from './Sidebar';
import { ActiveToolId, JOB_TOOLS } from '../utils/jobStages';
import { useAuth } from '../contexts/AuthContext';
import { canManageUsers, ROLE_LABELS } from '../lib/authority';
import {
  TOOL_INDICATOR_TRANSITION,
  getPressableProps,
  jobBackdropVariants,
  jobPickerVariants
} from '../ui/motion';

interface Props {
  variant?: 'rail' | 'bottom';
  projects: Project[];
  selectedProjectId: string;
  activeTab: NavTab;
  activeStage: ActiveToolId;
  inJobShell: boolean;
  onSelectTool: (tool: ActiveToolId) => void;
  onNavigateCompanyTab: (tab: NavTab) => void;
  onOpenClientPortal: (projectId?: string) => void;
  onQuickNewJob: () => void;
}

const TOOL_ICONS: Record<ActiveToolId, React.FC<{ className?: string }>> = {
  site_context: SlidersHorizontal,
  measure_model: Compass,
  flashings: PenTool,
  takeoff_order: Package,
  quote_proposal: FileText,
  site_install: HardHat
};

// Mobile sticky bottom bar prioritizes the 5 primary bench tools + Brief in sheet
const MOBILE_PRIMARY_TOOL_IDS: ActiveToolId[] = [
  'measure_model',
  'flashings',
  'takeoff_order',
  'quote_proposal',
  'site_install'
];

export const JobRail: React.FC<Props> = ({
  variant = 'rail',
  projects,
  selectedProjectId,
  activeTab,
  activeStage,
  inJobShell,
  onSelectTool,
  onNavigateCompanyTab,
  onOpenClientPortal,
  onQuickNewJob
}) => {
  const { activeRole, profile } = useAuth();
  const reduced = useReducedMotion();
  const [isCompanyOpen, setIsCompanyOpen] = useState(false);
  const companyMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isCompanyOpen || variant === 'bottom') return;
    const handleOutside = (e: MouseEvent) => {
      if (companyMenuRef.current && !companyMenuRef.current.contains(e.target as Node)) {
        setIsCompanyOpen(false);
      }
    };
    window.addEventListener('mousedown', handleOutside);
    return () => window.removeEventListener('mousedown', handleOutside);
  }, [isCompanyOpen, variant]);

  useEffect(() => {
    if (!isCompanyOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsCompanyOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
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
  };

  if (variant === 'bottom') {
    const mobileTools = MOBILE_PRIMARY_TOOL_IDS.map((id) =>
      JOB_TOOLS.find((t) => t.id === id)
    ).filter((t): t is (typeof JOB_TOOLS)[number] => Boolean(t));

    return (
      <>
        <nav
          aria-label="Mobile Field Tools"
          className="fixed bottom-0 inset-x-0 z-40 bg-[#080d18]/95 backdrop-blur-md border-t border-slate-800/90 px-1 pt-1 pb-[max(4px,env(safe-area-inset-bottom))] flex items-center justify-around gap-0.5 select-none"
        >
          {mobileTools.map((tool) => {
            const Icon = TOOL_ICONS[tool.id];
            const isToolActive = inJobShell && activeStage === tool.id;
            return (
              <motion.button
                key={tool.id}
                type="button"
                {...getPressableProps(reduced)}
                onClick={() => {
                  setIsCompanyOpen(false);
                  onSelectTool(tool.id);
                }}
                aria-current={isToolActive ? 'page' : undefined}
                className={`relative flex-1 min-w-0 min-h-[44px] py-1 px-1 rounded-lg flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                  isToolActive ? 'text-white' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {isToolActive && (
                  <motion.span
                    layoutId="mobileToolActivePill"
                    transition={reduced ? { duration: 0 } : TOOL_INDICATOR_TRANSITION}
                    className="absolute inset-0 rounded-lg bg-sky-600/20 border border-sky-500/40 pointer-events-none"
                  />
                )}
                <Icon
                  className={`w-4 h-4 relative z-10 ${
                    isToolActive ? 'text-sky-400' : 'text-slate-400'
                  }`}
                />
                <span className="text-[10px] font-medium leading-none truncate relative z-10">
                  {tool.toolLabel}
                </span>
              </motion.button>
            );
          })}

          <motion.button
            type="button"
            {...getPressableProps(reduced)}
            onClick={() => setIsCompanyOpen((v) => !v)}
            aria-expanded={isCompanyOpen}
            className={`relative min-w-[50px] min-h-[44px] py-1 px-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
              !inJobShell || isCompanyOpen || (inJobShell && activeStage === 'site_context')
                ? 'text-white bg-slate-800/80 border border-slate-700'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            }`}
          >
            <MoreHorizontal className="w-4 h-4" />
            <span className="text-[10px] font-medium leading-none">More</span>
            {pendingApprovalsCount > 0 && (
              <span className="absolute top-1.5 right-2 w-1.5 h-1.5 rounded-full bg-amber-400" />
            )}
          </motion.button>
        </nav>

        <AnimatePresence>
          {isCompanyOpen && (
            <motion.div
              variants={jobBackdropVariants}
              initial="closed"
              animate="open"
              exit="closed"
              className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-2xs flex items-end justify-center"
              onClick={() => setIsCompanyOpen(false)}
            >
              <motion.div
                variants={jobPickerVariants}
                initial="closed"
                animate="open"
                exit="closed"
                onClick={(e) => e.stopPropagation()}
                className="w-full max-h-[82dvh] bg-[#0d1424] border-t border-slate-700/90 rounded-t-2xl p-3 pb-[max(16px,env(safe-area-inset-bottom))] overflow-y-auto text-xs text-slate-200 space-y-3"
              >
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <div>
                    <div className="font-semibold text-white">Job Brief &amp; Company</div>
                    <div className="text-[11px] text-slate-400">
                      {profile?.full_name || ROLE_LABELS[activeRole]}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsCompanyOpen(false)}
                    className="w-9 h-9 rounded-lg bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-300 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Quick Actions */}
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setIsCompanyOpen(false);
                      onSelectTool('site_context');
                    }}
                    className={`min-h-[44px] px-2.5 py-2 rounded-lg border text-left font-semibold flex items-center gap-1.5 cursor-pointer ${
                      inJobShell && activeStage === 'site_context'
                        ? 'bg-sky-600/20 border-sky-500/40 text-white'
                        : 'bg-slate-900 border-slate-800 text-slate-200'
                    }`}
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-sky-400 shrink-0" />
                    <span className="truncate">Job Brief</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCompanyOpen(false);
                      onQuickNewJob();
                    }}
                    className="min-h-[44px] px-2.5 py-2 rounded-lg bg-sky-600 text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">New Job</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCompanyOpen(false);
                      onOpenClientPortal(selectedProjectId);
                    }}
                    className="min-h-[44px] px-2.5 py-2 rounded-lg bg-emerald-950/60 border border-emerald-700/40 text-emerald-300 font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">Portal</span>
                  </button>
                </div>

                {/* Company Views Grid */}
                <div className="grid grid-cols-2 gap-1.5">
                  {visibleCompanyItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = !inJobShell && activeTab === item.tab;
                    return (
                      <button
                        key={item.tab}
                        type="button"
                        onClick={() => handleSelectCompany(item.tab)}
                        className={`min-h-[44px] px-2.5 py-2 rounded-lg border text-left font-medium flex items-center justify-between gap-2 cursor-pointer ${
                          isActive
                            ? 'bg-sky-600/20 text-sky-300 border-sky-500/40'
                            : 'bg-slate-900/80 text-slate-200 border-slate-800'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Icon className="w-3.5 h-3.5 shrink-0 text-slate-400" />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {item.badge && (
                          <span className="font-mono font-bold text-amber-300 tabular-nums shrink-0">
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </>
    );
  }

  return (
    <aside
      aria-label="Primary Tool Rail"
      className="w-[68px] h-full bg-[#070b14] border-r border-slate-800/90 text-slate-200 flex flex-col items-center justify-between py-2 px-1.5 shrink-0 select-none relative z-30"
    >
      {/* Top & Primary First-Class Tools */}
      <nav aria-label="Primary Tools" className="w-full flex flex-col items-center gap-1">
        {JOB_TOOLS.map((tool) => {
          const Icon = TOOL_ICONS[tool.id];
          const isToolActive = inJobShell && activeStage === tool.id;
          return (
            <motion.button
              key={tool.id}
              type="button"
              {...getPressableProps(reduced)}
              onClick={() => onSelectTool(tool.id)}
              title={tool.shortcut ? `${tool.toolLabel} (${tool.shortcut})` : tool.toolLabel}
              aria-current={isToolActive ? 'page' : undefined}
              className={`relative w-full py-2 px-1 rounded-lg flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${
                isToolActive
                  ? 'text-white'
                  : 'text-slate-400 hover:text-slate-100 hover:bg-slate-900/90'
              }`}
            >
              {isToolActive && (
                <motion.span
                  layoutId="desktopToolActivePill"
                  transition={reduced ? { duration: 0 } : TOOL_INDICATOR_TRANSITION}
                  className="absolute inset-0 rounded-lg bg-sky-600/20 border border-sky-500/40 pointer-events-none"
                />
              )}
              <Icon
                className={`w-4 h-4 relative z-10 ${
                  isToolActive ? 'text-sky-400' : 'text-slate-400'
                }`}
              />
              <span className="text-[10px] font-medium leading-none tracking-tight whitespace-nowrap relative z-10">
                {tool.toolLabel}
              </span>
            </motion.button>
          );
        })}
      </nav>

      {/* Bottom Quick Job + Company Popover */}
      <div
        className="w-full flex flex-col items-center gap-1.5 pt-2 border-t border-slate-800/80 relative"
        ref={companyMenuRef}
      >
        <AnimatePresence>
          {isCompanyOpen && (
            <motion.div
              variants={jobPickerVariants}
              initial="closed"
              animate="open"
              exit="closed"
              className="absolute left-[64px] bottom-0 w-56 bg-[#0d1424] border border-slate-700/90 rounded-xl shadow-2xl p-1.5 z-50 max-h-[78vh] overflow-y-auto origin-bottom-left"
            >
              <div className="px-2.5 py-1.5 text-[11px] font-semibold text-slate-400 border-b border-slate-800/80 mb-1 flex items-center justify-between">
                <span>Company</span>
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
                        <span className="text-[10px] font-mono font-bold text-amber-300 tabular-nums">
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
                    }}
                    className="w-full px-2.5 py-2 rounded-lg text-xs font-medium flex items-center gap-2 text-emerald-300 hover:bg-emerald-950/50 cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5 shrink-0" />
                    <span>Client Portal</span>
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        <motion.button
          type="button"
          {...getPressableProps(reduced)}
          onClick={onQuickNewJob}
          title="New Roofing Job"
          className="w-full py-1.5 px-1 rounded-lg bg-sky-600/15 hover:bg-sky-600/30 border border-sky-500/35 text-sky-300 hover:text-white flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors"
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="text-[10px] font-semibold leading-none">+ Job</span>
        </motion.button>

        <motion.button
          type="button"
          {...getPressableProps(reduced)}
          onClick={() => setIsCompanyOpen((v) => !v)}
          aria-expanded={isCompanyOpen}
          title="Company tools: Jobs Board, Price Book, Coil Stock, Admin"
          className={`relative w-full py-2 px-1 rounded-lg flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors border ${
            !inJobShell || isCompanyOpen
              ? 'bg-slate-800 text-white border-slate-700'
              : 'bg-slate-900/70 text-slate-400 hover:text-white border-slate-800 hover:border-slate-700'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span className="text-[10px] font-medium leading-none">Company</span>
          {pendingApprovalsCount > 0 && (
            <span className="absolute top-1.5 right-2 w-1.5 h-1.5 rounded-full bg-amber-400" />
          )}
        </motion.button>
      </div>
    </aside>
  );
};
