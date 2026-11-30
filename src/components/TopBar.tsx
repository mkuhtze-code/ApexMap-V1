import React, { useState, useRef, useEffect } from 'react';
import {
  Search,
  Plus,
  ChevronDown,
  X,
  ShieldCheck,
  HardHat,
  ExternalLink,
  Check,
  Menu,
  LogOut,
  Database,
  ArrowLeft
} from 'lucide-react';
import { Project, Quote, Lead } from '../types/crm';
import { formatNZD } from '../utils/formatters';
import { NavTab } from './Sidebar';
import { PWAInstallButton } from './PWAInstallButton';
import { useAuth } from '../contexts/AuthContext';
import { canCreateProject, ROLE_LABELS } from '../lib/authority';
import { AppRoleName } from '../types/database';
import { GoogleSignInButton } from './GoogleSignInButton';

interface TopBarProps {
  activeTab: NavTab;
  setActiveTab: (tab: NavTab) => void;
  projects: Project[];
  selectedProjectId?: string;
  quotes: Quote[];
  leads: Lead[];
  isClientPortalMode: boolean;
  setIsClientPortalMode: (portal: boolean) => void;
  onSelectProject: (projectId: string) => void;
  onSelectQuote: (quoteId: string) => void;
  onQuickNewJob: () => void;
  onQuickNewQuote?: () => void;
  onQuickNewLead?: () => void;
  onBackToJob?: () => void;
  onOpenOneDrive?: () => void;
  onOpenSiteApprovals?: () => void;
  onSwitchPersona?: (role: 'pm' | 'site_staff' | 'client_pre' | 'client_active') => void;
  onOpenMobileMenu?: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  activeTab,
  setActiveTab,
  projects,
  selectedProjectId,
  quotes,
  leads,
  isClientPortalMode,
  setIsClientPortalMode,
  onSelectProject,
  onSelectQuote,
  onQuickNewJob,
  onBackToJob,
  onOpenSiteApprovals,
  onSwitchPersona,
  onOpenMobileMenu
}) => {
  const {
    googleUser,
    needsDriveAuth,
    isSigningInGoogle,
    connectGoogleDrive,
    supabaseConfigured,
    supabaseUser,
    profile,
    activeRole,
    isLocalFallbackMode,
    setDemoRole,
    connectSupabaseGoogle,
    signOutAll
  } = useAuth();

  const canCreate = canCreateProject(activeRole);
  const activeProject = projects.find((p) => p.id === selectedProjectId);

  const [searchQuery, setSearchQuery] = useState('');
  const [isSearchOpen, setIsSearchOpen] = useState(false);
  const [isPersonaMenuOpen, setIsPersonaMenuOpen] = useState(false);

  const searchRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const personaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (searchRef.current && !searchRef.current.contains(e.target as Node)) {
        setIsSearchOpen(false);
      }
      if (personaRef.current && !personaRef.current.contains(e.target as Node)) {
        setIsPersonaMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'k') {
        e.preventDefault();
        searchInputRef.current?.focus();
        setIsSearchOpen(true);
      } else if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        searchInputRef.current?.focus();
        setIsSearchOpen(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const matchingProjects = searchQuery.trim()
    ? projects
        .filter(
          (p) =>
            p.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
            p.projectNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
            p.clientName.toLowerCase().includes(searchQuery.toLowerCase()) ||
            p.siteAddress.toLowerCase().includes(searchQuery.toLowerCase())
        )
        .slice(0, 4)
    : [];

  const matchingQuotes = searchQuery.trim()
    ? quotes
        .filter(
          (q) =>
            q.quoteNumber.toLowerCase().includes(searchQuery.toLowerCase()) ||
            q.clientName.toLowerCase().includes(searchQuery.toLowerCase()) ||
            q.siteAddress.toLowerCase().includes(searchQuery.toLowerCase())
        )
        .slice(0, 3)
    : [];

  const matchingLeads = searchQuery.trim()
    ? leads
        .filter(
          (l) =>
            l.clientName.toLowerCase().includes(searchQuery.toLowerCase()) ||
            (l.companyOrArchitect &&
              l.companyOrArchitect.toLowerCase().includes(searchQuery.toLowerCase())) ||
            l.projectAddress.toLowerCase().includes(searchQuery.toLowerCase())
        )
        .slice(0, 3)
    : [];

  const hasResults =
    matchingProjects.length > 0 || matchingQuotes.length > 0 || matchingLeads.length > 0;

  const siteApprovalsPendingCount = projects.reduce(
    (acc, p) =>
      acc + (p.siteUpdateSubmissions || []).filter((s) => s.approvalStatus === 'pending').length,
    0
  );

  const getBreadcrumbParts = (): { section: string; detail?: string } => {
    if (isClientPortalMode) return { section: 'Client Portal' };
    switch (activeTab) {
      case 'status_board':
        return { section: 'Jobs' };
      case 'leads':
        return { section: 'Jobs', detail: 'Enquiries' };
      case 'projects':
        return {
          section: 'Jobs',
          detail: activeProject
            ? `${activeProject.projectNumber} · ${activeProject.title}`
            : 'Job Home'
        };
      case 'quotes':
        return {
          section: 'Jobs',
          detail: activeProject
            ? `${activeProject.projectNumber} · ${activeProject.clientName} — Quote`
            : 'Quote'
        };
      case 'exact_roofing':
        return {
          section: 'Jobs',
          detail: activeProject
            ? `${activeProject.projectNumber} · ${activeProject.clientName} — Studio`
            : 'Roof Studio'
        };
      case 'schedule':
      case 'site_visit':
        return { section: 'Schedule & Site' };
      case 'approvals':
        return { section: 'Approvals' };
      case 'catalogue':
      case 'flashing_library':
      case 'flashing_orders':
      case 'inventory':
      case 'automations':
        return { section: 'Library' };
      default:
        return { section: 'Jobs' };
    }
  };

  const breadcrumb = getBreadcrumbParts();
  const isInJobSubRoom =
    !isClientPortalMode && (activeTab === 'quotes' || activeTab === 'exact_roofing');

  return (
    <header className="h-14 bg-white/95 backdrop-blur-xs border-b border-slate-200 px-3 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-20 shadow-2xs">
      {/* Left: Mobile Drawer Toggle + Clean Context Breadcrumb + Sticky Job Context */}
      <div className="flex items-center gap-2.5 min-w-0">
        {onOpenMobileMenu && (
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="md:hidden p-2 -ml-1 rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
            aria-label="Open Menu"
          >
            <Menu className="w-5 h-5" />
          </button>
        )}

        {isInJobSubRoom && activeProject && onBackToJob && (
          <button
            type="button"
            onClick={onBackToJob}
            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors cursor-pointer shrink-0 whitespace-nowrap"
            title={`Return to ${activeProject.projectNumber} · ${activeProject.title}`}
          >
            <ArrowLeft className="w-3.5 h-3.5 text-slate-600" />
            <span className="hidden sm:inline">Back to Job</span>
          </button>
        )}

        <div className="flex items-center gap-1.5 text-xs text-slate-500 font-medium min-w-0">
          {breadcrumb.detail ? (
            <>
              <button
                type="button"
                onClick={() => {
                  setIsClientPortalMode(false);
                  setActiveTab('status_board');
                }}
                className="text-slate-500 hover:text-slate-900 cursor-pointer shrink-0 transition-colors"
              >
                {breadcrumb.section}
              </button>
              <span className="text-slate-300 shrink-0">/</span>
              <span className="text-sm font-semibold text-slate-900 truncate">
                {breadcrumb.detail}
              </span>
            </>
          ) : (
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-sm font-semibold text-slate-900 truncate">
                {breadcrumb.section}
              </span>
              {activeProject && activeTab !== 'status_board' && (
                <button
                  type="button"
                  onClick={() => {
                    setIsClientPortalMode(false);
                    setActiveTab('projects');
                  }}
                  className="hidden xl:inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-slate-100 hover:bg-slate-200/80 text-[11px] font-medium text-slate-600 hover:text-slate-900 transition-colors cursor-pointer truncate max-w-[230px]"
                  title="Jump back to active job"
                >
                  <span className="font-mono text-slate-700">{activeProject.projectNumber}</span>
                  <span>·</span>
                  <span className="truncate">{activeProject.clientName}</span>
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Center: Global Search */}
      <div ref={searchRef} className="relative flex-1 max-w-md hidden sm:block">
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            ref={searchInputRef}
            type="text"
            placeholder="Search jobs, quotes, addresses..."
            value={searchQuery}
            onFocus={() => setIsSearchOpen(true)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setIsSearchOpen(true);
            }}
            className="w-full pl-9 pr-14 py-1.5 text-xs bg-slate-50 hover:bg-slate-100/70 focus:bg-white border border-slate-200 focus:border-slate-800 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none transition-colors"
          />
          <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
            {searchQuery ? (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="text-slate-400 hover:text-slate-600 p-0.5 cursor-pointer"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            ) : (
              <kbd className="hidden lg:inline-block px-1.5 py-0.5 text-[10px] font-mono text-slate-400 bg-white border border-slate-200 rounded">
                ⌘K
              </kbd>
            )}
          </div>
        </div>

        {isSearchOpen && searchQuery.trim() && (
          <div className="absolute top-full left-0 right-0 mt-1.5 bg-white rounded-lg border border-slate-200 shadow-lg overflow-hidden z-50 text-xs divide-y divide-slate-100 max-h-96 overflow-y-auto">
            {hasResults ? (
              <>
                {matchingProjects.length > 0 && (
                  <div className="p-2">
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider px-2 block mb-1">
                      Jobs
                    </span>
                    {matchingProjects.map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          onSelectProject(p.id);
                          setIsClientPortalMode(false);
                          setActiveTab('projects');
                          setIsSearchOpen(false);
                          setSearchQuery('');
                        }}
                        className="w-full text-left p-2 rounded-md hover:bg-slate-50 cursor-pointer flex items-center justify-between transition-colors"
                      >
                        <div className="truncate pr-2">
                          <span className="font-semibold text-slate-900 block truncate">
                            {p.title}
                          </span>
                          <span className="text-slate-500 text-[11px] truncate block">
                            {p.projectNumber} · {p.clientName} · {p.siteAddress}
                          </span>
                        </div>
                        <span className="font-mono font-semibold text-slate-700 text-xs shrink-0 tabular-nums">
                          {formatNZD(p.contractValueNZD)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {matchingQuotes.length > 0 && (
                  <div className="p-2">
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider px-2 block mb-1">
                      Quotes
                    </span>
                    {matchingQuotes.map((q) => (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => {
                          onSelectQuote(q.id);
                          setIsClientPortalMode(false);
                          setActiveTab('quotes');
                          setIsSearchOpen(false);
                          setSearchQuery('');
                        }}
                        className="w-full text-left p-2 rounded-md hover:bg-slate-50 cursor-pointer flex items-center justify-between transition-colors"
                      >
                        <div className="truncate pr-2">
                          <span className="font-semibold text-slate-900 block truncate">
                            {q.quoteNumber} · {q.clientName}
                          </span>
                          <span className="text-slate-500 text-[11px] truncate block">
                            {q.siteAddress}
                          </span>
                        </div>
                        <span className="font-mono font-semibold text-slate-700 text-xs shrink-0 tabular-nums">
                          {formatNZD(q.totalNZD)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}

                {matchingLeads.length > 0 && (
                  <div className="p-2">
                    <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider px-2 block mb-1">
                      Enquiries
                    </span>
                    {matchingLeads.map((l) => (
                      <button
                        key={l.id}
                        type="button"
                        onClick={() => {
                          setIsClientPortalMode(false);
                          setActiveTab('leads');
                          setIsSearchOpen(false);
                          setSearchQuery('');
                        }}
                        className="w-full text-left p-2 rounded-md hover:bg-slate-50 cursor-pointer flex items-center justify-between transition-colors"
                      >
                        <div className="truncate pr-2">
                          <span className="font-semibold text-slate-900 block truncate">
                            {l.clientName}
                          </span>
                          <span className="text-slate-500 text-[11px] truncate block">
                            {l.companyOrArchitect} · {l.projectAddress}
                          </span>
                        </div>
                        <span className="font-mono font-medium text-slate-700 text-xs shrink-0 tabular-nums">
                          {formatNZD(l.estimatedValueNZD)}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <div className="p-4 text-center text-slate-400">
                No matching jobs, quotes, or enquiries found for &quot;{searchQuery}&quot;.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right: Calm Utilities & Single Primary CTA */}
      <div className="flex items-center gap-2 shrink-0">
        {supabaseConfigured && !supabaseUser && (
          <button
            type="button"
            onClick={() => {
              connectSupabaseGoogle();
            }}
            className="hidden md:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-700 bg-slate-50 hover:bg-slate-100 border border-slate-200 transition-colors cursor-pointer whitespace-nowrap"
            title="Sign in to workspace database"
          >
            <Database className="w-3.5 h-3.5 text-slate-500" />
            <span>Sign in DB</span>
          </button>
        )}

        {needsDriveAuth ? (
          <GoogleSignInButton
            compact
            onClick={() => {
              connectGoogleDrive();
            }}
            disabled={isSigningInGoogle}
            label={isSigningInGoogle ? 'Connecting...' : 'Connect Drive'}
          />
        ) : (
          <div className="hidden lg:inline-flex items-center gap-1.5 px-2 py-1 text-xs text-slate-600">
            <span className="font-medium truncate max-w-[130px]">
              {googleUser?.displayName || profile?.full_name || 'Drive Ready'}
            </span>
            <button
              type="button"
              onClick={() => {
                signOutAll();
              }}
              className="text-slate-400 hover:text-slate-700 cursor-pointer p-0.5"
              title="Sign out"
            >
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        <PWAInstallButton compact darkTheme={false} />

        {siteApprovalsPendingCount > 0 && (
          <button
            type="button"
            onClick={() => {
              if (onOpenSiteApprovals) {
                onOpenSiteApprovals();
              } else {
                setActiveTab('approvals');
              }
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold text-amber-800 bg-amber-50 hover:bg-amber-100 border border-amber-200 transition-colors cursor-pointer whitespace-nowrap tabular-nums"
            title="Pending site updates waiting for approval"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span className="hidden md:inline">Approvals</span>
            <span className="font-mono">{siteApprovalsPendingCount}</span>
          </button>
        )}

        {/* Single Clear Primary Button */}
        <button
          type="button"
          disabled={!canCreate}
          onClick={onQuickNewJob}
          title={
            canCreate
              ? 'Create a new job'
              : `Role "${ROLE_LABELS[activeRole]}" cannot create jobs`
          }
          className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap shrink-0 shadow-2xs ${
            canCreate
              ? 'text-white bg-sky-700 hover:bg-sky-800 cursor-pointer'
              : 'text-slate-400 bg-slate-100 cursor-not-allowed'
          }`}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>New Job</span>
        </button>

        {/* Quiet Workspace View Switcher */}
        <div ref={personaRef} className="relative">
          <button
            type="button"
            onClick={() => setIsPersonaMenuOpen(!isPersonaMenuOpen)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 bg-slate-100/80 hover:bg-slate-200/70 transition-colors cursor-pointer whitespace-nowrap"
            title="Switch workspace view"
          >
            <span>{isClientPortalMode ? 'Client View' : ROLE_LABELS[activeRole]}</span>
            <ChevronDown className="w-3 h-3 text-slate-400" />
          </button>

          {isPersonaMenuOpen && (
            <div className="absolute right-0 top-full mt-1.5 w-56 bg-white rounded-lg border border-slate-200 shadow-lg py-1.5 z-50 text-xs divide-y divide-slate-100">
              <div className="px-3 py-1 text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                Workspace View
              </div>
              <div className="py-1">
                <button
                  type="button"
                  onClick={() => {
                    setIsPersonaMenuOpen(false);
                    setIsClientPortalMode(false);
                    onSwitchPersona?.('pm');
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center justify-between text-slate-800 cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-3.5 h-3.5 text-slate-500" />
                    <span className="font-medium text-slate-900">Office / PM View</span>
                  </div>
                  {!isClientPortalMode && <Check className="w-3.5 h-3.5 text-sky-600" />}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPersonaMenuOpen(false);
                    setIsClientPortalMode(false);
                    setActiveTab('site_visit');
                    onSwitchPersona?.('site_staff');
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center gap-2 text-slate-800 cursor-pointer"
                >
                  <HardHat className="w-3.5 h-3.5 text-slate-500" />
                  <span>Site Crew View</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsPersonaMenuOpen(false);
                    setIsClientPortalMode(true);
                    onSwitchPersona?.('client_active');
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-slate-50 flex items-center justify-between text-slate-800 cursor-pointer"
                >
                  <div className="flex items-center gap-2">
                    <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
                    <span className="font-medium text-slate-900">Client Portal</span>
                  </div>
                  {isClientPortalMode && <Check className="w-3.5 h-3.5 text-sky-600" />}
                </button>
              </div>
              {isLocalFallbackMode && (
                <div className="p-2.5 space-y-1.5 bg-slate-50/70">
                  <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                    Preview Role
                  </div>
                  <select
                    aria-label="Preview authority role"
                    value={activeRole}
                    onChange={(e) => setDemoRole(e.target.value as AppRoleName)}
                    className="w-full px-2 py-1 text-xs font-medium bg-white border border-slate-200 rounded text-slate-800 cursor-pointer"
                  >
                    {(Object.keys(ROLE_LABELS) as AppRoleName[]).map((roleKey) => (
                      <option key={roleKey} value={roleKey}>
                        {ROLE_LABELS[roleKey]}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </header>
  );
};
