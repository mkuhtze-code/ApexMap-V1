import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Quote, Project, Lead } from '../types/crm';
import { formatNZD } from '../utils/formatters';
import {
  ActiveToolId,
  getJobAddressHeadline,
  JOB_TOOLS
} from '../utils/jobStages';
import { NavTab } from './Sidebar';
import {
  Activity,
  Building,
  Calendar,
  Clock,
  Compass,
  Database,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FileUp,
  FolderKanban,
  HardHat,
  Package,
  PenTool,
  Search,
  Settings,
  SlidersHorizontal,
  Users,
  X
} from 'lucide-react';
import { jobBackdropVariants, jobPickerVariants } from '../ui/motion';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  quotes: Quote[];
  projects: Project[];
  leads: Lead[];
  recentProjectIds?: string[];
  recentTools?: ActiveToolId[];
  onSelectQuote?: (quoteId: string) => void;
  onSelectProject?: (projectId: string) => void;
  onSelectLead?: (leadId: string) => void;
  onOpenCompanyTab?: (tab: NavTab) => void;
  onOpenClientPortal?: () => void;
  onJumpToStage?: (stage: ActiveToolId) => void;
  onLaunchAerial?: () => void;
  onLaunchPlanTriage?: () => void;
  // Backward-compatible optional handlers
  onOpenExactRoofing?: () => void;
  onOpenSmartTakeoff?: () => void;
  onOpenCodeAudit?: () => void;
  onOpenAIPolisher?: () => void;
  onExportExcel?: () => void;
}

interface PaletteItem {
  key: string;
  section: 'recent' | 'tools' | 'jobs' | 'quotes' | 'leads';
  onSelect: () => void;
}

const TOOL_ICON_MAP: Record<ActiveToolId, React.FC<{ className?: string }>> = {
  site_context: SlidersHorizontal,
  measure_model: Compass,
  flashings: PenTool,
  takeoff_order: Package,
  quote_proposal: FileText,
  site_install: HardHat
};

export const SmartCommandPalette: React.FC<Props> = ({
  isOpen,
  onClose,
  quotes,
  projects,
  leads,
  recentProjectIds = [],
  recentTools = [],
  onSelectQuote,
  onSelectProject,
  onSelectLead,
  onOpenCompanyTab,
  onOpenClientPortal,
  onJumpToStage,
  onLaunchAerial,
  onLaunchPlanTriage,
  onOpenExactRoofing
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const reduced = useReducedMotion();

  useEffect(() => {
    if (isOpen) {
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 30);
    } else {
      setQuery('');
      setActiveIndex(0);
    }
  }, [isOpen]);

  const q = query.toLowerCase().trim();

  const toolEntries = useMemo(() => {
    const jobToolItems = JOB_TOOLS.map((t) => ({
      id: t.id,
      label: t.toolLabel,
      hint: t.description,
      shortcut: t.shortcut,
      icon: TOOL_ICON_MAP[t.id],
      onClick: () => {
        if (onJumpToStage) {
          onJumpToStage(t.id);
        } else if (t.id === 'measure_model' && onOpenExactRoofing) {
          onOpenExactRoofing();
        }
        onClose();
      }
    }));

    const intakeToolItems = [
      ...(onLaunchAerial
        ? [
            {
              id: 'aerial',
              label: 'Aerial',
              hint: 'LINZ aerial roof takeoff',
              shortcut: undefined as string | undefined,
              icon: Compass,
              onClick: () => {
                onLaunchAerial();
                onClose();
              }
            }
          ]
        : []),
      ...(onLaunchPlanTriage
        ? [
            {
              id: 'plan_triage',
              label: 'Plan Triage',
              hint: 'Import & trace architectural plans',
              shortcut: undefined as string | undefined,
              icon: FileUp,
              onClick: () => {
                onLaunchPlanTriage();
                onClose();
              }
            }
          ]
        : [])
    ];

    const companyToolItems = [
      ...(onOpenCompanyTab
        ? [
            {
              id: 'operation',
              label: 'Ops Field',
              hint: 'Spatial operations field home',
              shortcut: undefined as string | undefined,
              icon: Activity,
              onClick: () => {
                onOpenCompanyTab('operation');
                onClose();
              }
            },
            {
              id: 'status_board',
              label: 'Probe: Jobs List',
              hint: 'Secondary stage table & board',
              shortcut: undefined as string | undefined,
              icon: FolderKanban,
              onClick: () => {
                onOpenCompanyTab('status_board');
                onClose();
              }
            },
            {
              id: 'leads',
              label: 'Probe: Leads Board',
              hint: 'Secondary enquiry pipeline',
              shortcut: undefined as string | undefined,
              icon: Users,
              onClick: () => {
                onOpenCompanyTab('leads');
                onClose();
              }
            },
            {
              id: 'schedule',
              label: 'Probe: Schedule Grid',
              hint: 'Secondary weekly crew & crane grid',
              shortcut: undefined as string | undefined,
              icon: Calendar,
              onClick: () => {
                onOpenCompanyTab('schedule');
                onClose();
              }
            },
            {
              id: 'catalogue',
              label: 'Price Book',
              hint: 'TRS rates & profiles',
              shortcut: undefined as string | undefined,
              icon: FileSpreadsheet,
              onClick: () => {
                onOpenCompanyTab('catalogue');
                onClose();
              }
            },
            {
              id: 'inventory',
              label: 'Coil & Stock',
              hint: 'Colorsteel coil stock',
              shortcut: undefined as string | undefined,
              icon: Database,
              onClick: () => {
                onOpenCompanyTab('inventory');
                onClose();
              }
            },
            {
              id: 'settings',
              label: 'Settings',
              hint: 'Personal & company defaults',
              shortcut: undefined as string | undefined,
              icon: Settings,
              onClick: () => {
                onOpenCompanyTab('settings');
                onClose();
              }
            }
          ]
        : []),
      ...(onOpenClientPortal
        ? [
            {
              id: 'client_portal',
              label: 'Client Portal',
              hint: 'Homeowner & builder view',
              shortcut: undefined as string | undefined,
              icon: ExternalLink,
              onClick: () => {
                onOpenClientPortal();
                onClose();
              }
            }
          ]
        : [])
    ];

    const combined = [...jobToolItems, ...intakeToolItems, ...companyToolItems];
    if (!q) return combined;
    return combined.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.hint.toLowerCase().includes(q) ||
        (item.shortcut && item.shortcut.toLowerCase() === q)
    );
  }, [q, onJumpToStage, onLaunchAerial, onLaunchPlanTriage, onOpenExactRoofing, onOpenCompanyTab, onOpenClientPortal, onClose]);

  const recentJobs = useMemo(() => {
    if (q) return [];
    return recentProjectIds
      .map((id) => projects.find((p) => p.id === id))
      .filter((p): p is Project => Boolean(p))
      .slice(0, 3);
  }, [q, recentProjectIds, projects]);

  const recentToolMetas = useMemo(() => {
    if (q) return [];
    return recentTools
      .map((tid) => JOB_TOOLS.find((t) => t.id === tid))
      .filter((t): t is (typeof JOB_TOOLS)[number] => Boolean(t))
      .slice(0, 3);
  }, [q, recentTools]);

  const filteredProjects = useMemo(
    () =>
      projects
        .filter(
          (proj) =>
            !q ||
            proj.title.toLowerCase().includes(q) ||
            proj.clientName.toLowerCase().includes(q) ||
            proj.siteAddress.toLowerCase().includes(q) ||
            proj.projectNumber.toLowerCase().includes(q)
        )
        .slice(0, 5),
    [projects, q]
  );

  const filteredQuotes = useMemo(
    () =>
      quotes
        .filter(
          (quote) =>
            !q ||
            quote.quoteNumber.toLowerCase().includes(q) ||
            quote.clientName.toLowerCase().includes(q) ||
            quote.siteAddress.toLowerCase().includes(q) ||
            (quote.profile && quote.profile.toLowerCase().includes(q))
        )
        .slice(0, 5),
    [quotes, q]
  );

  const filteredLeads = useMemo(
    () =>
      leads
        .filter(
          (lead) =>
            !q ||
            lead.clientName.toLowerCase().includes(q) ||
            lead.projectAddress.toLowerCase().includes(q) ||
            (lead.companyOrArchitect && lead.companyOrArchitect.toLowerCase().includes(q))
        )
        .slice(0, 3),
    [leads, q]
  );

  const flatItems: PaletteItem[] = useMemo(() => {
    const items: PaletteItem[] = [];
    recentToolMetas.forEach((tool) => {
      items.push({
        key: `rec-tool-${tool.id}`,
        section: 'recent',
        onSelect: () => {
          onJumpToStage?.(tool.id);
          onClose();
        }
      });
    });
    recentJobs.forEach((proj) => {
      items.push({
        key: `rec-job-${proj.id}`,
        section: 'recent',
        onSelect: () => {
          onSelectProject?.(proj.id);
          onClose();
        }
      });
    });
    toolEntries.forEach((item) => {
      items.push({
        key: `tool-${item.id}`,
        section: 'tools',
        onSelect: item.onClick
      });
    });
    filteredProjects.forEach((pItem) => {
      items.push({
        key: `proj-${pItem.id}`,
        section: 'jobs',
        onSelect: () => {
          onSelectProject?.(pItem.id);
          onClose();
        }
      });
    });
    filteredQuotes.forEach((qItem) => {
      items.push({
        key: `quote-${qItem.id}`,
        section: 'quotes',
        onSelect: () => {
          onSelectQuote?.(qItem.id);
          onClose();
        }
      });
    });
    filteredLeads.forEach((lItem) => {
      items.push({
        key: `lead-${lItem.id}`,
        section: 'leads',
        onSelect: () => {
          onSelectLead?.(lItem.id);
          onClose();
        }
      });
    });
    return items;
  }, [
    recentToolMetas,
    recentJobs,
    toolEntries,
    filteredProjects,
    filteredQuotes,
    filteredLeads,
    onJumpToStage,
    onSelectProject,
    onSelectQuote,
    onSelectLead,
    onClose
  ]);

  useEffect(() => {
    setActiveIndex(0);
  }, [q]);

  useEffect(() => {
    itemRefs.current[activeIndex]?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setActiveIndex((idx) =>
          flatItems.length === 0 ? 0 : (idx + 1) % flatItems.length
        );
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setActiveIndex((idx) =>
          flatItems.length === 0 ? 0 : (idx - 1 + flatItems.length) % flatItems.length
        );
      } else if (e.key === 'Enter') {
        const chosen = flatItems[activeIndex];
        if (chosen) {
          e.preventDefault();
          chosen.onSelect();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, flatItems, activeIndex, onClose]);

  const indexForKey = (key: string) => flatItems.findIndex((i) => i.key === key);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          variants={jobBackdropVariants}
          initial={reduced ? false : 'closed'}
          animate="open"
          exit={reduced ? undefined : 'closed'}
          className="fixed inset-0 z-50 bg-ink/75 flex items-stretch sm:items-start justify-center p-0 sm:pt-20 sm:p-4 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11"
          onClick={onClose}
        >
          <motion.div
            variants={jobPickerVariants}
            initial={reduced ? false : 'closed'}
            animate="open"
            exit={reduced ? undefined : 'closed'}
            className="bg-[var(--bench-elevated)] text-muted rounded-none sm:rounded-lg border-0 sm:border sm:border-[color:var(--bench-border)]  max-w-2xl w-full overflow-hidden text-xs flex flex-col h-[100dvh] sm:h-auto sm:max-h-[82vh] pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:pt-0 sm:pb-0"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Search Input */}
            <div className="px-3 sm:px-4 py-2 sm:py-3 border-b border-[color:var(--bench-border)] flex items-center gap-2 sm:gap-3 bg-[var(--bench-input)] shrink-0">
              <Search className="w-4 h-4 text-muted shrink-0" />
              <input
                ref={inputRef}
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Jump to tool, job address, quote, or lead..."
                className="w-full min-h-[44px] sm:min-h-0 bg-transparent text-sm font-medium text-white placeholder-line focus:outline-none"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 text-muted hover:text-white p-1.5 flex items-center justify-center cursor-pointer"
                  aria-label="Clear search"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="sm:hidden min-h-[44px] px-3 rounded-lg bg-[var(--bench-surface)] border border-[color:var(--bench-border)] text-muted font-semibold cursor-pointer shrink-0"
              >
                Close
              </button>
              <span className="hidden sm:inline text-xs font-mono bg-[var(--bench-surface)] px-2 py-0.5 rounded border border-[color:var(--bench-border)] text-muted shrink-0">
                ESC
              </span>
            </div>

            {/* Results */}
            <div className="overflow-y-auto overscroll-contain p-3 sm:p-4 space-y-4 flex-1">
              {/* Recent Items */}
              {(recentJobs.length > 0 || recentToolMetas.length > 0) && (
                <div>
                  <div className="text-xs font-semibold text-muted mb-1.5 px-1 flex items-center gap-1.5">
                    <Clock className="w-3.5 h-3.5 text-muted" />
                    <span>Recent</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {recentToolMetas.map((tool) => {
                      const idx = indexForKey(`rec-tool-${tool.id}`);
                      const isActive = activeIndex === idx;
                      return (
                        <button
                          key={`rec-tool-${tool.id}`}
                          ref={(el) => {
                            if (idx >= 0) itemRefs.current[idx] = el;
                          }}
                          type="button"
                          onMouseEnter={() => idx >= 0 && setActiveIndex(idx)}
                          onClick={() => {
                            onJumpToStage?.(tool.id);
                            onClose();
                          }}
                          className={`min-h-[44px] sm:min-h-0 sm:h-8 px-3 sm:px-2.5 rounded-lg border font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                            isActive
                              ? 'bg-cobalt border-cobalt/30 text-white'
                              : 'bg-[var(--bench-surface)] hover:bg-[var(--bench-elevated)] border-[color:var(--bench-border)] text-muted'
                          }`}
                        >
                          <span>{tool.toolLabel}</span>
                          {tool.shortcut && (
                            <span className="text-xs font-mono text-muted">
                              {tool.shortcut}
                            </span>
                          )}
                        </button>
                      );
                    })}
                    {recentJobs.map((proj) => {
                      const idx = indexForKey(`rec-job-${proj.id}`);
                      const isActive = activeIndex === idx;
                      return (
                        <button
                          key={`rec-job-${proj.id}`}
                          ref={(el) => {
                            if (idx >= 0) itemRefs.current[idx] = el;
                          }}
                          type="button"
                          onMouseEnter={() => idx >= 0 && setActiveIndex(idx)}
                          onClick={() => {
                            onSelectProject?.(proj.id);
                            onClose();
                          }}
                          className={`min-h-[44px] sm:min-h-0 sm:h-8 px-3 sm:px-2.5 rounded-lg border font-medium flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors ${
                            isActive
                              ? 'bg-cobalt border-cobalt/30 text-white'
                              : 'bg-[var(--bench-surface)] hover:bg-[var(--bench-elevated)] border-[color:var(--bench-border)] text-cobalt'
                          }`}
                        >
                          <Building className="w-3.5 h-3.5 text-muted" />
                          <span>{getJobAddressHeadline(proj)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Direct Tools */}
              {toolEntries.length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-muted mb-1.5 px-1">
                    Tools
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {toolEntries.map((item) => {
                      const Icon = item.icon;
                      const idx = indexForKey(`tool-${item.id}`);
                      const isActive = activeIndex === idx;
                      return (
                        <button
                          key={item.id}
                          ref={(el) => {
                            if (idx >= 0) itemRefs.current[idx] = el;
                          }}
                          type="button"
                          onMouseEnter={() => idx >= 0 && setActiveIndex(idx)}
                          onClick={item.onClick}
                          className={`min-h-[44px] sm:min-h-0 px-3 sm:px-2.5 py-2 rounded-lg border flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                            isActive
                              ? 'bg-cobalt border-cobalt/30 text-white'
                              : 'bg-[var(--bench-surface)] hover:bg-[var(--bench-elevated)] border-[color:var(--bench-border)] hover:border-[color:var(--bench-border-strong)]'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <Icon className="w-4 sm:w-3.5 h-4 sm:h-3.5 text-cobalt shrink-0" />
                            <span className="font-semibold text-muted truncate">
                              {item.label}
                            </span>
                          </span>
                          {item.shortcut && (
                            <span className="text-xs font-mono text-muted shrink-0">
                              {item.shortcut}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Jobs */}
              {filteredProjects.length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-muted mb-1.5 px-1">
                    Jobs
                  </div>
                  <div className="space-y-1">
                    {filteredProjects.map((pItem) => {
                      const idx = indexForKey(`proj-${pItem.id}`);
                      const isActive = activeIndex === idx;
                      return (
                        <button
                          key={pItem.id}
                          ref={(el) => {
                            if (idx >= 0) itemRefs.current[idx] = el;
                          }}
                          type="button"
                          onMouseEnter={() => idx >= 0 && setActiveIndex(idx)}
                          onClick={() => {
                            onSelectProject?.(pItem.id);
                            onClose();
                          }}
                          className={`w-full min-h-[48px] sm:min-h-0 px-3 py-2 rounded-lg border flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                            isActive
                              ? 'bg-cobalt-tint border-cobalt/30'
                              : 'bg-[var(--bench-surface)]/75 hover:bg-[var(--bench-elevated)] border-transparent hover:border-[color:var(--bench-border)]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Building className="w-4 h-4 text-muted shrink-0" />
                            <div className="min-w-0">
                              <div className="font-semibold text-white truncate">
                                {getJobAddressHeadline(pItem)}
                              </div>
                              <div className="text-xs text-muted truncate">
                                {pItem.clientName} · {pItem.profile}
                              </div>
                            </div>
                          </div>
                          <span className="text-xs font-mono text-muted tabular-nums shrink-0">
                            {pItem.roofAreaM2} m²
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Quotes */}
              {filteredQuotes.length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-muted mb-1.5 px-1">
                    Quotes
                  </div>
                  <div className="space-y-1">
                    {filteredQuotes.map((qItem) => {
                      const idx = indexForKey(`quote-${qItem.id}`);
                      const isActive = activeIndex === idx;
                      return (
                        <button
                          key={qItem.id}
                          ref={(el) => {
                            if (idx >= 0) itemRefs.current[idx] = el;
                          }}
                          type="button"
                          onMouseEnter={() => idx >= 0 && setActiveIndex(idx)}
                          onClick={() => {
                            onSelectQuote?.(qItem.id);
                            onClose();
                          }}
                          className={`w-full min-h-[48px] sm:min-h-0 px-3 py-2 rounded-lg border flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                            isActive
                              ? 'bg-cobalt-tint border-cobalt/30'
                              : 'bg-[var(--bench-surface)]/75 hover:bg-[var(--bench-elevated)] border-transparent hover:border-[color:var(--bench-border)]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <FileText className="w-4 h-4 text-warning shrink-0" />
                            <div className="min-w-0">
                              <div className="font-semibold text-white truncate">
                                {qItem.quoteNumber} · {qItem.clientName}
                              </div>
                              <div className="text-xs text-muted truncate">
                                {qItem.siteAddress} · {qItem.status}
                              </div>
                            </div>
                          </div>
                          <span className="font-mono font-semibold text-muted tabular-nums shrink-0">
                            {formatNZD(qItem.totalNZD)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Leads */}
              {filteredLeads.length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-muted mb-1.5 px-1">
                    Leads
                  </div>
                  <div className="space-y-1">
                    {filteredLeads.map((lItem) => {
                      const idx = indexForKey(`lead-${lItem.id}`);
                      const isActive = activeIndex === idx;
                      return (
                        <button
                          key={lItem.id}
                          ref={(el) => {
                            if (idx >= 0) itemRefs.current[idx] = el;
                          }}
                          type="button"
                          onMouseEnter={() => idx >= 0 && setActiveIndex(idx)}
                          onClick={() => {
                            onSelectLead?.(lItem.id);
                            onClose();
                          }}
                          className={`w-full min-h-[48px] sm:min-h-0 px-3 py-2 rounded-lg border flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                            isActive
                              ? 'bg-cobalt-tint border-cobalt/30'
                              : 'bg-[var(--bench-surface)]/75 hover:bg-[var(--bench-elevated)] border-transparent hover:border-[color:var(--bench-border)]'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Users className="w-4 h-4 text-success shrink-0" />
                            <div className="min-w-0">
                              <div className="font-semibold text-white truncate">
                                {lItem.clientName}
                              </div>
                              <div className="text-xs text-muted truncate">
                                {lItem.projectAddress}
                              </div>
                            </div>
                          </div>
                          <span className="text-xs text-muted shrink-0">
                            {lItem.stage}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {q &&
                toolEntries.length === 0 &&
                filteredProjects.length === 0 &&
                filteredQuotes.length === 0 &&
                filteredLeads.length === 0 && (
                  <div className="py-8 text-center text-muted">
                    No tools, jobs, quotes, or leads match &ldquo;{query}&rdquo;.
                  </div>
                )}
            </div>

            {/* Footer */}
            <div className="px-4 py-2.5 bg-[var(--bench-chrome)] border-t border-[color:var(--bench-border)] text-xs text-muted flex items-center justify-between pb-[calc(0.625rem+env(safe-area-inset-bottom))] sm:pb-2.5">
              <span>↑↓ Navigate · Enter Open · M Measure · F Flashings · O Order · Q Quote · S Site</span>
              <span className="font-mono hidden sm:inline">⌘K</span>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
