import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Activity,
  BarChart3,
  Building2,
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
  inspectorMobileSheetVariants,
  jobBackdropVariants,
  jobPickerVariants
} from '../ui/motion';
import {
  BENCH_BORDERS,
  BENCH_FOCUS_RING,
  BENCH_SAFE_AREA,
  BENCH_SURFACES,
  BENCH_TEXT
} from '../ui/tokens';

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
  variant = 'rail',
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
    { tab: 'status_board', label: 'Jobs', icon: FolderKanban },
    { tab: 'operation', label: 'Field dashboard', icon: Activity },
    { tab: 'business', label: 'Business', icon: BarChart3 },
    { tab: 'leads', label: 'Leads', icon: Users },
    { tab: 'schedule', label: 'Schedule', icon: Calendar },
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
    { tab: 'admin', label: 'Users & Roles', icon: Users, adminOnly: true },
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

  if (variant === 'bottom') {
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
    const moreActive =
      isCompanyOpen ||
      activeTab === 'business' ||
      (inJobShell &&
        ['site_context', 'flashings', 'takeoff_order', 'site_install'].includes(activeStage));
    const secondaryTools = JOB_TOOLS.filter((tool) =>
      ['flashings', 'takeoff_order', 'site_install'].includes(tool.id)
    );

    return (
      <>
        <nav
          aria-label="Mobile navigation"
          className={`fixed bottom-0 inset-x-0 z-40 ${BENCH_SURFACES.chrome} border-t ${BENCH_BORDERS.hairline} px-1.5 pt-1 ${BENCH_SAFE_AREA.bottom} flex items-center justify-around gap-1 select-none`}
        >
          {mobileNavItems.map((item) => {
            const Icon = item.icon;
            return (
              <motion.button
                key={item.id}
                type="button"
                {...getPressableProps(reduced)}
                onClick={() => {
                  setIsCompanyOpen(false);
                  item.onClick();
                }}
                aria-current={item.active ? 'page' : undefined}
                className={`relative flex-1 min-w-0 min-h-[48px] py-1 px-0.5 rounded-lg flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${BENCH_FOCUS_RING} ${
                  item.active ? 'text-white' : `${BENCH_TEXT.secondary} hover:text-white`
                }`}
              >
                {item.active && (
                  <motion.span
                    layoutId="mobileToolActivePill"
                    transition={reduced ? { duration: 0 } : TOOL_INDICATOR_TRANSITION}
                    className={`absolute inset-0 rounded-lg bg-sky-600/20 border ${BENCH_BORDERS.active} pointer-events-none`}
                  >
                    <span className="absolute top-0 inset-x-3 h-[2px] rounded-b bg-sky-400" />
                  </motion.span>
                )}
                <Icon
                  className={`w-[18px] h-[18px] relative z-10 ${
                    item.active ? 'text-sky-300' : BENCH_TEXT.muted
                  }`}
                />
                <span
                  className={`text-[11px] leading-tight tracking-tight truncate relative z-10 ${
                    item.active ? 'font-semibold text-white' : 'font-medium text-slate-300'
                  }`}
                >
                  {item.label}
                </span>
              </motion.button>
            );
          })}

          <motion.button
            type="button"
            {...getPressableProps(reduced)}
            onClick={() => setIsCompanyOpen((v) => !v)}
            aria-expanded={isCompanyOpen}
            className={`relative min-w-[50px] min-h-[48px] py-1 px-1.5 rounded-lg flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors border ${BENCH_FOCUS_RING} ${
              moreActive
                ? `text-white ${BENCH_SURFACES.elevated} ${BENCH_BORDERS.active}`
                : `${BENCH_TEXT.secondary} hover:text-white border-transparent`
            }`}
          >
            <MoreHorizontal className="w-[18px] h-[18px]" />
            <span className="text-[11px] font-medium leading-tight">More</span>
            {pendingApprovalsCount > 0 && (
              <span className="absolute top-1.5 right-2 w-2 h-2 rounded-full bg-amber-400" />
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
              className="fixed inset-0 z-50 bg-slate-950/75 flex items-end justify-center"
              onClick={() => setIsCompanyOpen(false)}
            >
              <motion.div
                variants={inspectorMobileSheetVariants}
                initial="closed"
                animate="open"
                exit="closed"
                onClick={(e) => e.stopPropagation()}
                className={`w-full max-h-[85dvh] ${BENCH_SURFACES.elevated} border-t ${BENCH_BORDERS.hairline} rounded-t-2xl px-3.5 pt-2.5 ${BENCH_SAFE_AREA.bottomSheet} overflow-y-auto overscroll-contain text-xs text-slate-100 space-y-3`}
              >
                <div className="w-10 h-1 bg-slate-600 rounded-full mx-auto" />
                <div className={`flex items-center justify-between border-b ${BENCH_BORDERS.subtle} pb-2.5`}>
                  <div>
                    <div className="text-sm font-semibold text-white">Job Brief &amp; Company</div>
                    <div className={`text-xs ${BENCH_TEXT.muted}`}>
                      {profile?.full_name || ROLE_LABELS[activeRole]}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsCompanyOpen(false)}
                    className={`min-h-[44px] min-w-[44px] rounded-lg ${BENCH_SURFACES.surface} border ${BENCH_BORDERS.hairline} flex items-center justify-center ${BENCH_TEXT.secondary} hover:text-white cursor-pointer`}
                    aria-label="Close menu"
                  >
                    <X className="w-5 h-5" />
                  </button>
                </div>

                <div>
                  <div className={`text-[11px] font-semibold uppercase tracking-wide ${BENCH_TEXT.muted} mb-1.5`}>
                    Job tools
                  </div>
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
                          className={`min-h-[48px] px-2 py-2 rounded-xl border text-left font-medium flex flex-col items-start justify-center gap-1 cursor-pointer ${
                            isActive
                              ? `bg-sky-600/20 text-white ${BENCH_BORDERS.active}`
                              : `${BENCH_SURFACES.surface} text-slate-100 ${BENCH_BORDERS.hairline}`
                          }`}
                        >
                          <Icon className={`w-4 h-4 ${isActive ? 'text-sky-300' : BENCH_TEXT.muted}`} />
                          <span className="truncate text-[11px]">{tool.toolLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Quick Actions */}
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsCompanyOpen(false);
                      onSelectTool('site_context');
                    }}
                    className={`min-h-[48px] px-2.5 py-2 rounded-xl border text-left font-semibold flex items-center gap-1.5 cursor-pointer ${
                      inJobShell && activeStage === 'site_context'
                        ? `bg-sky-600/20 ${BENCH_BORDERS.active} text-white`
                        : `${BENCH_SURFACES.surface} ${BENCH_BORDERS.hairline} text-slate-100`
                    }`}
                  >
                    <SlidersHorizontal className="w-4 h-4 text-sky-400 shrink-0" />
                    <span className="truncate">Job Brief</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCompanyOpen(false);
                      onQuickNewJob();
                    }}
                    className="min-h-[48px] px-2.5 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-4 h-4 shrink-0" />
                    <span className="truncate">New Job</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsCompanyOpen(false);
                      onOpenClientPortal(selectedProjectId);
                    }}
                    className="min-h-[48px] px-2.5 py-2 rounded-xl bg-emerald-950/70 border border-emerald-600/45 text-emerald-200 font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                  >
                    <Sparkles className="w-4 h-4 shrink-0" />
                    <span className="truncate">Portal</span>
                  </button>
                </div>

                {onLaunchMeasureIntake && (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setIsCompanyOpen(false);
                        onLaunchMeasureIntake('aerial');
                      }}
                      className="min-h-[48px] px-3 py-2 rounded-xl bg-cyan-950/60 border border-cyan-500/45 text-cyan-200 font-semibold flex items-center gap-2 cursor-pointer"
                    >
                      <Compass className="w-4 h-4 shrink-0" />
                      <span className="truncate">Aerial</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setIsCompanyOpen(false);
                        onLaunchMeasureIntake('plan_triage');
                      }}
                      className="min-h-[48px] px-3 py-2 rounded-xl bg-sky-950/60 border border-sky-500/45 text-sky-200 font-semibold flex items-center gap-2 cursor-pointer"
                    >
                      <FileUp className="w-4 h-4 shrink-0" />
                      <span className="truncate">Plan Triage</span>
                    </button>
                  </div>
                )}

                {/* Company Views Grid */}
                <div className="grid grid-cols-2 gap-2">
                  {visibleCompanyItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = !inJobShell && activeTab === item.tab;
                    return (
                      <button
                        key={item.tab}
                        type="button"
                        onClick={() => handleSelectCompany(item.tab)}
                        className={`min-h-[48px] px-3 py-2 rounded-xl border text-left font-medium flex items-center justify-between gap-2 cursor-pointer ${
                          isActive
                            ? `bg-sky-600/20 text-white ${BENCH_BORDERS.active}`
                            : `${BENCH_SURFACES.surface} text-slate-100 ${BENCH_BORDERS.hairline}`
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-sky-300' : BENCH_TEXT.muted}`} />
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
      className={`w-[72px] h-full ${BENCH_SURFACES.chrome} border-r ${BENCH_BORDERS.hairline} ${BENCH_TEXT.secondary} flex flex-col items-center justify-between py-2 px-1.5 shrink-0 select-none relative z-30`}
    >
      {/* Top Level 0 Operation + Primary Job Modes */}
      <nav aria-label="Primary Tools" className="w-full flex flex-col items-center gap-1">
        <motion.button
          type="button"
          {...getPressableProps(reduced)}
          onClick={() => onNavigateCompanyTab('operation')}
          title="Ops Field (Level 0 Home)"
          aria-current={!inJobShell && activeTab === 'operation' ? 'page' : undefined}
          className={`relative w-full py-2 px-1 rounded-lg flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors mb-1 border-b border-[color:var(--bench-border-subtle)] ${BENCH_FOCUS_RING} ${
            !inJobShell && activeTab === 'operation'
              ? 'text-white'
              : `${BENCH_TEXT.secondary} hover:text-white hover:bg-slate-900/90`
          }`}
        >
          {!inJobShell && activeTab === 'operation' && (
            <motion.span
              layoutId="desktopToolActivePill"
              transition={reduced ? { duration: 0 } : TOOL_INDICATOR_TRANSITION}
              className={`absolute inset-0 rounded-lg bg-sky-600/20 border ${BENCH_BORDERS.active} pointer-events-none`}
            >
              <span className="absolute left-0 inset-y-2 w-[2.5px] rounded-r bg-sky-400" />
            </motion.span>
          )}
          <Activity
            className={`w-4 h-4 relative z-10 ${
              !inJobShell && activeTab === 'operation' ? 'text-sky-300' : BENCH_TEXT.muted
            }`}
          />
          <span
            className={`text-[11px] leading-none tracking-tight whitespace-nowrap relative z-10 ${
              !inJobShell && activeTab === 'operation' ? 'font-semibold text-white' : 'font-medium'
            }`}
          >
            Field
          </span>
        </motion.button>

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
              className={`relative w-full py-2 px-1 rounded-lg flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors ${BENCH_FOCUS_RING} ${
                isToolActive
                  ? 'text-white'
                  : `${BENCH_TEXT.secondary} hover:text-white hover:bg-slate-900/90`
              }`}
            >
              {isToolActive && (
                <motion.span
                  layoutId="desktopToolActivePill"
                  transition={reduced ? { duration: 0 } : TOOL_INDICATOR_TRANSITION}
                  className={`absolute inset-0 rounded-lg bg-sky-600/20 border ${BENCH_BORDERS.active} pointer-events-none`}
                >
                  <span className="absolute left-0 inset-y-2 w-[2.5px] rounded-r bg-sky-400" />
                </motion.span>
              )}
              <Icon
                className={`w-4 h-4 relative z-10 ${
                  isToolActive ? 'text-sky-300' : BENCH_TEXT.muted
                }`}
              />
              <span
                className={`text-[11px] leading-none tracking-tight whitespace-nowrap relative z-10 ${
                  isToolActive ? 'font-semibold text-white' : 'font-medium'
                }`}
              >
                {tool.toolLabel}
              </span>
            </motion.button>
          );
        })}
      </nav>

      {/* Bottom Quick Job + Company Popover */}
      <div
        className={`w-full flex flex-col items-center gap-1.5 pt-2 border-t ${BENCH_BORDERS.subtle} relative`}
        ref={companyMenuRef}
      >
        <AnimatePresence>
          {isCompanyOpen && (
            <motion.div
              variants={jobPickerVariants}
              initial="closed"
              animate="open"
              exit="closed"
              className={`absolute left-[68px] bottom-0 w-56 ${BENCH_SURFACES.elevated} border ${BENCH_BORDERS.hairline} rounded-xl shadow-2xl p-1.5 z-50 max-h-[78vh] overflow-y-auto origin-bottom-left`}
            >
              <div className={`px-2.5 py-1.5 text-[11px] font-semibold ${BENCH_TEXT.secondary} border-b ${BENCH_BORDERS.subtle} mb-1 flex items-center justify-between`}>
                <span>Company</span>
                <span className={`font-mono ${BENCH_TEXT.muted}`}>{ROLE_LABELS[activeRole]}</span>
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
                          ? `bg-sky-600/20 text-white border ${BENCH_BORDERS.active}`
                          : `${BENCH_TEXT.secondary} hover:bg-slate-800/90 hover:text-white`
                      }`}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-sky-300' : BENCH_TEXT.muted}`} />
                        <span className="truncate">{item.label}</span>
                      </span>
                      {item.badge && (
                        <span className="text-[11px] font-mono font-bold text-amber-300 tabular-nums">
                          {item.badge}
                        </span>
                      )}
                    </button>
                  );
                })}

                <div className={`border-t ${BENCH_BORDERS.subtle} my-1 pt-1`}>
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
          className={`w-full py-1.5 px-1 rounded-lg bg-sky-600/20 hover:bg-sky-600/35 border ${BENCH_BORDERS.active} text-sky-200 hover:text-white flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${BENCH_FOCUS_RING}`}
        >
          <Plus className="w-3.5 h-3.5" />
          <span className="text-[11px] font-semibold leading-none">+ Job</span>
        </motion.button>

        <motion.button
          type="button"
          {...getPressableProps(reduced)}
          onClick={() => setIsCompanyOpen((v) => !v)}
          aria-expanded={isCompanyOpen}
          title="Company tools: Jobs Board, Price Book, Coil Stock, Admin"
          className={`relative w-full py-2 px-1 rounded-lg flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors border ${BENCH_FOCUS_RING} ${
            (!inJobShell && activeTab !== 'operation') || isCompanyOpen
              ? `${BENCH_SURFACES.elevated} text-white ${BENCH_BORDERS.active}`
              : `${BENCH_SURFACES.surface} ${BENCH_TEXT.secondary} hover:text-white ${BENCH_BORDERS.hairline}`
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span className="text-[11px] font-medium leading-none">Company</span>
          {pendingApprovalsCount > 0 && (
            <span className="absolute top-1.5 right-2 w-2 h-2 rounded-full bg-amber-400" />
          )}
        </motion.button>
      </div>
    </aside>
  );
};
