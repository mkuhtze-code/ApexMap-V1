/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { Suspense, useState, useEffect, useMemo, useRef } from 'react';
import { MotionConfig } from 'motion/react';
import { Activity, ChevronLeft, PanelLeftOpen, Search } from 'lucide-react';
import { 
  Lead, 
  Project, 
  CoilStock, 
  AccessoryStock, 
  Quote, 
  EmailAutomationRule, 
  OutboxEmail,
  SiteVisitInspection,
  MasterPricingCatalogue,
  TimeEntry,
  ActivityLogItem,
  TeamMember,
  FlashingProfile
} from './types/crm';
import { 
  INITIAL_LEADS, 
  INITIAL_PROJECTS, 
  INITIAL_COIL_STOCK, 
  INITIAL_ACCESSORY_STOCK, 
  INITIAL_QUOTES, 
  INITIAL_EMAIL_RULES, 
  INITIAL_OUTBOX, 
  INITIAL_SITE_INSPECTIONS,
  INITIAL_TEAM_MEMBERS 
} from './data/initialData';
import { INITIAL_PRICING_CATALOGUE } from './data/pricingCatalogue';
import {
  loadPricingState,
  readCachedCatalogue,
  schedulePricingSync,
  writeCachedCatalogue,
  writeCachedMatrix,
  type PricingLoadStatus
} from './lib/pricingCatalogueStore';
import {
  OPEN_BACK_OFFICE_EVENT,
  checkPriceBook,
  setPriceBookRuntime,
  stampCataloguePriceBookRevision,
  stampQuotePriceBookRevision
} from './utils/priceBookGate';
import { PriceBookStop } from './components/PriceBookStop';
import { OPEN_FLASHING_DRAWINGS_EVENT } from './utils/flashingDrawings';
import { NavTab, StudioSubTool } from './types/navigation';
import { JobRail } from './components/JobRail';
import { AppTopBar } from './components/AppTopBar';
import { ToolRail } from './components/ToolRail';
import { ArchtechLogo } from './components/ArchtechLogo';
import {
  ActiveToolId,
  JobStageId,
  readRecentNav,
  RecentNavState,
  recordRecentJob,
  recordRecentTool,
  computeJobSummaryStats,
  JOB_STAGES,
  resolveDefaultStageForJob,
  writeLastStageForJob
} from './utils/jobStages';
import { ClientVariationPage } from './components/ClientVariationPage';
import { fetchClientQuote, fetchClientQuoteStatuses } from './lib/clientQuoteApi';
import type { LibrarySubTab } from './components/LibraryHub';
import type { SettingsSectionId } from './components/SettingsPage';
import { LogTimeModal } from './components/LogTimeModal';
import { NewJobModal } from './components/NewJobModal';
import { OneDriveSyncModal } from './components/OneDriveSyncModal';
import { JobFilesSheet } from './components/JobFilesSheet';
import { SiteApprovalQueueModal } from './components/SiteApprovalQueueModal';
import { OfflineIndicator } from './components/OfflineIndicator';
import { useDeviceDetection } from './hooks/useDeviceDetection';
import { applyBomToQuoteObject } from './utils/exactRoofingBomBridge';
import { createProjectFromAcceptedQuote, openLiveJobCardOnAcceptance } from './utils/liveJobCard';
import { buildQuoteMetaFacts } from './lib/quoteFacts';
import {
  buildBlankDraftQuoteForProject,
  resolveProjectScopedQuote
} from './utils/projectScoping';
import {
  EnvelopeRevisionKind,
  EnvelopeSnapshot,
  RoofBomSummary,
  ExactRoofModelSnapshot
} from './types/exactRoofing';
import { RoofingProfile, CoilMaterial } from './types/crm';
import { useAuth } from './contexts/AuthContext';
import { useCompanySettings, useUserPreferences } from './hooks/useCompanySettings';
import { useCrews } from './hooks/useCrews';
import { canManageUsers, ROLE_LABELS } from './lib/authority';
import { resolveAuthority } from './lib/teamAuthority';
import {
  allocateServerNumber,
  collectLocalExistingNumbers,
  failedNumberMessage,
  voidServerNumber
} from './lib/numberingApi';
import { filterProjectsForAuthority } from './lib/jobAssignments';
import { DEFAULT_ARCHITECTURAL_PROFILES } from './utils/sheetMetalGeometry';
import {
  buildOperationPulseFromProjects,
  findLinkedProjectForLead,
  JobSignal,
  LeadSignal
} from './ops/signals';
import { OpsFieldFilter, OpsProbeView } from './ops/fieldModel';
import { ScreenBoundary, ScreenSkeleton } from './ui/screenStates';
import {
  createProjectWithFoundation,
  fetchJobPlansAndOrders,
  fetchJobQuoteVersions,
  fetchJobStage3Rows,
  fetchVisibleProjects,
  isUuid,
  persistJobQuoteVersion,
  resolveProjectJobDataForJob,
  resolveProjectQuoteVersions,
  resolveProjectStage3DataForJob,
  updateProjectWithEvents,
  upsertQuoteMeta
} from './lib/projectsRepository';
import { mergeQuoteVersionsById } from './lib/jobQuoteVersions';
import {
  applyOfflineQueueOverlay,
  enqueueOfflineChange,
  OFFLINE_SYNCED_EVENT,
  reportSaveError
} from './lib/offlineQueue';

const OpsField = React.lazy(() =>
  import('./components/ops/OpsField').then((m) => ({ default: m.OpsField }))
);
const JobShell = React.lazy(() => import('./components/JobShell').then((m) => ({ default: m.JobShell })));
const QuoteBuilder = React.lazy(() => import('./components/QuoteBuilder').then((m) => ({ default: m.QuoteBuilder })));
const ClientPortal = React.lazy(() => import('./components/ClientPortal').then((m) => ({ default: m.ClientPortal })));
const OnsiteJobHub = React.lazy(() => import('./components/OnsiteJobHub').then((m) => ({ default: m.OnsiteJobHub })));
const ScheduleSiteHub = React.lazy(() => import('./components/ScheduleSiteHub').then((m) => ({ default: m.ScheduleSiteHub })));
const FlashingDesigner = React.lazy(() => import('./components/FlashingDesigner').then((m) => ({ default: m.FlashingDesigner })));
const AccountPage = React.lazy(() => import('./components/AccountPage').then((m) => ({ default: m.AccountPage })));
const AuthPage = React.lazy(() => import('./components/AuthPage').then((m) => ({ default: m.AuthPage })));
const TeamPage = React.lazy(() => import('./components/TeamPage').then((m) => ({ default: m.TeamPage })));
const AdminMcpKeysPage = React.lazy(() => import('./components/AdminMcpKeysPage').then((m) => ({ default: m.AdminMcpKeysPage })));
const AdminLearningPage = React.lazy(() => import('./components/AdminLearningPage').then((m) => ({ default: m.AdminLearningPage })));
const SmartCommandPalette = React.lazy(() => import('./components/SmartCommandPalette').then((m) => ({ default: m.SmartCommandPalette })));
const BusinessDashboard = React.lazy(() => import('./components/business/BusinessDashboard').then((m) => ({ default: m.BusinessDashboard })));
const JobStatusBoard = React.lazy(() => import('./components/JobStatusBoard').then((m) => ({ default: m.JobStatusBoard })));
const LeadPipeline = React.lazy(() => import('./components/LeadPipeline').then((m) => ({ default: m.LeadPipeline })));
const SalesOrdersList = React.lazy(() => import('./components/SalesOrdersList').then((m) => ({ default: m.SalesOrdersList })));
const JobCostReportView = React.lazy(() => import('./components/JobCostReportView').then((m) => ({ default: m.JobCostReportView })));
const ApprovalQueueView = React.lazy(() => import('./components/ApprovalQueueView').then((m) => ({ default: m.ApprovalQueueView })));
const ExactRoofingHub = React.lazy(() => import('./components/exactroofing/ExactRoofingHub').then((m) => ({ default: m.ExactRoofingHub })));
const LibraryHub = React.lazy(() => import('./components/LibraryHub').then((m) => ({ default: m.LibraryHub })));
const SettingsPage = React.lazy(() => import('./components/SettingsPage').then((m) => ({ default: m.SettingsPage })));

function mergeQuoteReplies(
  existing: Quote['clientReplies'],
  incoming: Quote['clientReplies']
): NonNullable<Quote['clientReplies']> {
  const byId = new Map<string, NonNullable<Quote['clientReplies']>[number]>();
  for (const reply of existing || []) byId.set(reply.id, reply);
  for (const reply of incoming || []) byId.set(reply.id, reply);
  return Array.from(byId.values()).sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt)
  );
}

export default function App() {
  const { isMobile, viewportHeight } = useDeviceDetection();
  useEffect(() => {
    document.body.dataset.shell = isMobile ? 'phone' : 'desktop';
    return () => {
      delete document.body.dataset.shell;
    };
  }, [isMobile]);
  const {
    supabaseConfigured,
    supabaseUser,
    profile,
    activeRole,
    authorityOverrides,
    isAuthReady,
    passwordRecovery
  } = useAuth();
  const companySettings = useCompanySettings();
  const userPrefs = useUserPreferences();
  const { crews } = useCrews();
  const authority = resolveAuthority(activeRole, authorityOverrides);
  // State with LocalStorage persistence (non-project modules retained in Phase 1)
  const [leads, setLeads] = useState<Lead[]>(() => {
    const saved = localStorage.getItem('archtech_leads');
    return saved ? JSON.parse(saved) : INITIAL_LEADS;
  });

  const [projects, setProjects] = useState<Project[]>(() => {
    const saved = localStorage.getItem('archtech_projects');
    if (saved) {
      try {
        const parsed: Project[] = JSON.parse(saved);
        // The wall render demo job stays available even on devices with saved data.
        return parsed.some((p) => p.id === 'proj-wall-demo')
          ? parsed
          : [...parsed, ...INITIAL_PROJECTS.filter((p) => p.id === 'proj-wall-demo')];
      } catch {
        return INITIAL_PROJECTS;
      }
    }
    return INITIAL_PROJECTS;
  });

  const [coils, setCoils] = useState<CoilStock[]>(() => {
    const saved = localStorage.getItem('archtech_coils');
    return saved ? JSON.parse(saved) : INITIAL_COIL_STOCK;
  });

  const [accessories, setAccessories] = useState<AccessoryStock[]>(() => {
    const saved = localStorage.getItem('archtech_accessories');
    return saved ? JSON.parse(saved) : INITIAL_ACCESSORY_STOCK;
  });

  const [quotes, setQuotes] = useState<Quote[]>(() => {
    const saved = localStorage.getItem('archtech_quotes');
    return saved ? JSON.parse(saved) : INITIAL_QUOTES;
  });
  const quotesRef = useRef<Quote[]>(quotes);
  const syncQuoteMetadataRef = useRef<(quote: Quote) => void>(() => undefined);
  const projectsRef = useRef<Project[]>(projects);
  const handleUpdateProjectRef = useRef<(updated: Project) => void>(() => undefined);

  useEffect(() => {
    quotesRef.current = quotes;
  }, [quotes]);

  useEffect(() => {
    projectsRef.current = projects;
  }, [projects]);

  const [emailRules, setEmailRules] = useState<EmailAutomationRule[]>(() => {
    const saved = localStorage.getItem('archtech_email_rules');
    return saved ? JSON.parse(saved) : INITIAL_EMAIL_RULES;
  });

  const [outbox, setOutbox] = useState<OutboxEmail[]>(() => {
    const saved = localStorage.getItem('archtech_outbox');
    return saved ? JSON.parse(saved) : INITIAL_OUTBOX;
  });

  const [inspections, setInspections] = useState<SiteVisitInspection[]>(() => {
    const saved = localStorage.getItem('archtech_inspections');
    return saved ? JSON.parse(saved) : INITIAL_SITE_INSPECTIONS;
  });

  const [catalogue, setCatalogue] = useState<MasterPricingCatalogue>(() =>
    readCachedCatalogue(INITIAL_PRICING_CATALOGUE)
  );
  const [priceBookLoad, setPriceBookLoad] = useState<{
    status: PricingLoadStatus;
    error?: string;
  }>({ status: 'local' });
  const priceBookGate = checkPriceBook(catalogue, {
    catalogue,
    loadStatus: priceBookLoad.status,
    loadError: priceBookLoad.error
  });
  // The company copy is loaded once per session before device edits are pushed up.
  const pricingHydrated = useRef(false);

  // Large job/quote JSON writes are coalesced off the interaction path and flushed on exit.
  const pendingAppStorageRef = useRef<Map<string, unknown>>(new Map());
  const appStorageTimerRef = useRef<number | null>(null);
  const flushAppStorageRef = useRef<() => void>(() => undefined);
  flushAppStorageRef.current = () => {
    if (appStorageTimerRef.current !== null) {
      window.clearTimeout(appStorageTimerRef.current);
      appStorageTimerRef.current = null;
    }
    pendingAppStorageRef.current.forEach((value, key) => {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch {
        // ignore quota error
      }
    });
    pendingAppStorageRef.current.clear();
  };
  const scheduleAppStorageWrite = (key: string, value: unknown) => {
    pendingAppStorageRef.current.set(key, value);
    if (appStorageTimerRef.current !== null) {
      window.clearTimeout(appStorageTimerRef.current);
    }
    appStorageTimerRef.current = window.setTimeout(() => {
      appStorageTimerRef.current = null;
      flushAppStorageRef.current();
    }, 400);
  };
  useEffect(() => {
    const flushOnExit = () => flushAppStorageRef.current();
    window.addEventListener('pagehide', flushOnExit);
    window.addEventListener('beforeunload', flushOnExit);
    return () => {
      window.removeEventListener('pagehide', flushOnExit);
      window.removeEventListener('beforeunload', flushOnExit);
      flushAppStorageRef.current();
    };
  }, []);

  const [teamMembers, setTeamMembers] = useState<TeamMember[]>(() => {
    const saved = localStorage.getItem('archtech_team_members');
    return saved ? JSON.parse(saved) : INITIAL_TEAM_MEMBERS;
  });

  // App Layout & Navigation state (Level 0 Operation -> Level 1 Job Organism)
  const [activeTab, setActiveTab] = useState<NavTab>('operation');
  const [settingsInitialSection, setSettingsInitialSection] = useState<SettingsSectionId | undefined>(undefined);
  const [studioSubTool, setStudioSubTool] = useState<StudioSubTool>('studio');
  const [isClientPortalMode, setIsClientPortalMode] = useState<boolean>(false);
  const [activePortalProjectId, setActivePortalProjectId] = useState<string>(projects[0]?.id || '');
  const [activePortalQuoteId, setActivePortalQuoteId] = useState<string | undefined>(undefined);
  const [sharedQuoteState, setSharedQuoteState] = useState<'idle' | 'loading' | 'error'>('idle');
  const [sharedQuoteError, setSharedQuoteError] = useState('');
  const [sharedQuote, setSharedQuote] = useState<Quote | null>(null);
  const [sharedProject, setSharedProject] = useState<Project | null>(null);
  const [clientQuoteNotice, setClientQuoteNotice] = useState<string | null>(null);
  const [variationLink, setVariationLink] = useState<{ id: string; token: string } | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(projects[0]?.id || '');
  const [filesProjectId, setFilesProjectId] = useState<string | null>(null);
  const [selectedQuoteId, setSelectedQuoteId] = useState<string | undefined>(undefined);
  const [prefillQuoteLead, setPrefillQuoteLead] = useState<Lead | null>(null);
  const [exactRoofingInitialIntake, setExactRoofingInitialIntake] = useState<'aerial' | 'plan_triage' | null>(null);
  const [initialFlashingMode, setInitialFlashingMode] = useState<'assign' | 'designer' | 'workshop' | null>(null);
  const [flashingDesignerFocus, setFlashingDesignerFocus] = useState(false);
  const [isMobileNavOpen, setIsMobileNavOpen] = useState<boolean>(false);
  const [opsFieldFilter, setOpsFieldFilter] = useState<OpsFieldFilter>('all');
  const [jobPickerOpenSignal, setJobPickerOpenSignal] = useState<number>(0);
  // Where the job was opened from, plus whether it was opened directly on a stage.
  // Back from a direct stage returns to the job; back from the job returns to its origin.
  const [jobBackOrigin, setJobBackOrigin] = useState<NavTab>('operation');
  const [jobStageJump, setJobStageJump] = useState<boolean>(false);
  const [recentNav, setRecentNav] = useState<RecentNavState>(() => readRecentNav());
  const [activeTool, setActiveTool] = useState<ActiveToolId>(() => {
    const initialProj = projects[0];
    return initialProj ? resolveDefaultStageForJob(initialProj, quotes) : 'measure_model';
  });
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState<boolean>(
    () => Boolean((window as unknown as { __gmpQuotaExceeded?: boolean }).__gmpQuotaExceeded)
  );

  useEffect(() => {
    const handleQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  const openSettings = (section?: SettingsSectionId) => {
    setIsClientPortalMode(false);
    setSettingsInitialSection(section);
    setActiveTab('settings');
  };

  const gmpQuotaBanner = gmpQuotaExceeded ? (
    <div className="sticky top-0 z-50 border-b border-line bg-surface px-4 py-2.5 text-center text-xs text-ink-2 md:text-sm">
      <span>
        <span className="font-semibold text-warning">Google Maps Platform quota reached.</span> If
        you are the app owner, visit{' '}
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-cobalt underline hover:text-cobalt-hover"
        >
          maps developer site
        </a>{' '}
        for instructions to update your account.
      </span>
    </div>
  ) : null;

  const actorId = supabaseUser?.id || profile?.id || null;
  const visibleProjects = useMemo(
    () =>
      filterProjectsForAuthority(projects, {
        role: activeRole,
        overrides: authorityOverrides,
        actorId,
        crews
      }),
    [projects, activeRole, authorityOverrides, actorId, crews]
  );
  const activeProject =
    visibleProjects.find((p) => p.id === selectedProjectId) || visibleProjects[0];
  const filesProject = filesProjectId
    ? visibleProjects.find((p) => p.id === filesProjectId) || null
    : null;
  const activeProjectQuote = resolveProjectScopedQuote(quotes, activeProject, selectedQuoteId);

  const operationPulse = useMemo(
    () => buildOperationPulseFromProjects(visibleProjects, quotes, companySettings),
    [visibleProjects, quotes, companySettings]
  );

  const handleFocusJobFromSignal = (signal: JobSignal) => {
    setSelectedProjectId(signal.jobId);
    setSelectedQuoteId(undefined);
    setPrefillQuoteLead(null);
    setIsClientPortalMode(false);
    setRecentNav(recordRecentJob(signal.jobId));
    setJobBackOrigin((prev) => (activeTab === 'projects' ? prev : activeTab));
    setJobStageJump(true);
    const targetProject = projects.find((p) => p.id === signal.jobId);
    const nextStage =
      signal.severity === 'blocked'
        ? signal.nextAction.targetTool
        : targetProject
        ? resolveDefaultStageForJob(targetProject, quotes)
        : signal.nextAction.targetTool;
    setActiveTool(nextStage);
    if (signal.nextAction.intakeMode) {
      setExactRoofingInitialIntake(signal.nextAction.intakeMode);
    }
    setInitialFlashingMode(signal.nextAction.flashingModeHint ?? null);
    setActiveTab('projects');
  };

  const handleSelectLeadEntity = (leadSignal: LeadSignal) => {
    if (leadSignal.linkedJobId) {
      handleQuickJobAction(
        leadSignal.linkedJobId,
        leadSignal.nextAction.targetTool || 'measure_model',
        leadSignal.nextAction.intakeMode
      );
      return;
    }
    if (leadSignal.nextAction.mode === 'create_quote') {
      const rawLead = leads.find((l) => l.id === leadSignal.leadId);
      if (rawLead) {
        handleCreateQuoteFromLead(rawLead);
        return;
      }
    }
    setIsClientPortalMode(false);
    setActiveTab('leads');
  };

  const activeJobStage: JobStageId = activeTool;

  const handleSelectTool = (toolId: ActiveToolId, explicitProjectId?: string) => {
    const targetProjectId = explicitProjectId || activeProject?.id;
    setIsClientPortalMode(false);
    setActiveTool(toolId);
    setRecentNav(recordRecentTool(toolId));
    if (targetProjectId) {
      writeLastStageForJob(targetProjectId, toolId);
      setActiveTab('projects');
    } else if (toolId === 'measure_model') {
      setActiveTab('exact_roofing');
    } else if (toolId === 'quote_proposal') {
      setActiveTab('quotes');
    }
  };

  const handleSelectJobStage = (projectId: string, stageId: JobStageId) => {
    handleSelectTool(stageId, projectId);
  };

  // One obvious way back: a stage opened directly from a list returns to the
  // job's own stage first; back from the job returns to where it was opened.
  const handleJobBack = () => {
    setIsClientPortalMode(false);
    if (activeProject && jobStageJump) {
      setJobStageJump(false);
      const fallbackStage = computeJobSummaryStats(activeProject, quotes).incompleteStageId;
      handleSelectJobStage(activeProject.id, fallbackStage);
      return;
    }
    setActiveTab(jobBackOrigin === 'projects' ? 'status_board' : jobBackOrigin);
  };

  const handleLaunchMeasureIntake = (
    mode: 'aerial' | 'plan_triage',
    explicitProjectId?: string
  ) => {
    const targetProjectId = explicitProjectId || activeProject?.id;
    setIsClientPortalMode(false);
    if (targetProjectId) {
      setSelectedProjectId(targetProjectId);
      setSelectedQuoteId(undefined);
      setPrefillQuoteLead(null);
      setRecentNav(recordRecentJob(targetProjectId));
    }
    setStudioSubTool(mode);
    setExactRoofingInitialIntake(mode);
    if (targetProjectId) {
      setJobBackOrigin((prev) => (activeTab === 'projects' ? prev : activeTab));
      setJobStageJump(true);
    }
    handleSelectTool('measure_model', targetProjectId);
  };

  const handleQuickJobAction = (
    projectId: string,
    toolId: ActiveToolId,
    intakeMode?: 'aerial' | 'plan_triage',
    flashingModeHint?: 'assign' | 'designer' | 'workshop'
  ) => {
    setIsClientPortalMode(false);
    setSelectedProjectId(projectId);
    setSelectedQuoteId(undefined);
    setPrefillQuoteLead(null);
    setRecentNav(recordRecentJob(projectId));
    setJobBackOrigin((prev) => (activeTab === 'projects' ? prev : activeTab));
    setJobStageJump(true);
    if (intakeMode) {
      setStudioSubTool(intakeMode);
      setExactRoofingInitialIntake(intakeMode);
    }
    setInitialFlashingMode(flashingModeHint ?? null);
    handleSelectTool(toolId, projectId);
  };

  const handleSelectStudioTool = (tool: StudioSubTool) => {
    setIsClientPortalMode(false);
    setStudioSubTool(tool);
    if (tool === 'plan_triage') {
      setExactRoofingInitialIntake('plan_triage');
    } else if (tool === 'aerial') {
      setExactRoofingInitialIntake('aerial');
    } else {
      setExactRoofingInitialIntake(null);
    }
    if (activeProject) {
      handleSelectTool('measure_model', activeProject.id);
    } else {
      setActiveTab('exact_roofing');
    }
  };

  const handleSaveFlashingToLibrary = (
    flashing: FlashingProfile
  ): 'saved' | 'duplicate' | 'storage-error' => {
    const cleanName = flashing.name.trim();
    if (!cleanName) return 'duplicate';
    try {
      const raw = localStorage.getItem('archtech_flashing_library');
      const existing: FlashingProfile[] = raw
        ? (JSON.parse(raw) as FlashingProfile[])
        : DEFAULT_ARCHITECTURAL_PROFILES;
      if (existing.some((item) => item.name.trim().toLowerCase() === cleanName.toLowerCase())) {
        return 'duplicate';
      }
      localStorage.setItem(
        'archtech_flashing_library',
        JSON.stringify([flashing, ...existing])
      );
      return 'saved';
    } catch {
      return 'storage-error';
    }
  };

  // Deep linking via URL parameters (e.g. ?quoteId=... or ?tab=exact_roofing)
  useEffect(() => {
    try {
      const urlParams = new URLSearchParams(window.location.search);
      const variationIdParam = urlParams.get('variationId');
      const variationTokenParam = urlParams.get('token') || '';
      if (variationIdParam) {
        setVariationLink({ id: variationIdParam, token: variationTokenParam });
        return;
      }
      const qId = urlParams.get('quoteId');
      const pId = urlParams.get('projectId') || urlParams.get('portalProject');
      const tabParam = urlParams.get('tab');
      if (qId) {
        const token = urlParams.get('token') || '';
        const localQuote = quotes.find((q) => q.id === qId);
        setActivePortalQuoteId(qId);
        if (localQuote?.projectId) {
          setActivePortalProjectId(localQuote.projectId);
        }
        setIsClientPortalMode(true);

        if (token) {
          // A secure link always asks the server. Local device data must not
          // keep an old or replaced link alive.
          setSharedQuoteState('loading');
          setSharedQuoteError('');
          setSharedQuote(null);
          setSharedProject(null);
          void fetchClientQuote(qId, token)
            .then((shared) => {
              if (!shared) {
                setSharedQuoteError(
                  'This quote link is not valid or has expired. Ask Archtech for a new link.'
                );
                setSharedQuoteState('error');
                return;
              }
              setSharedQuoteState('idle');
              setSharedQuote(shared.quote);
              setSharedProject(shared.project);
              setActivePortalProjectId(shared.project.id);
            })
            .catch((err) => {
              setSharedQuoteError(
                err instanceof Error ? err.message : 'The quote could not be loaded.'
              );
              setSharedQuoteState('error');
            });
        }
      } else if (pId) {
        setActivePortalProjectId(pId);
        setIsClientPortalMode(true);
      } else if (tabParam === 'exact_roofing') {
        setStudioSubTool('studio');
        setActiveTab('exact_roofing');
      } else if (tabParam === 'plan_triage') {
        setStudioSubTool('plan_triage');
        setExactRoofingInitialIntake('plan_triage');
        setActiveTab('exact_roofing');
      } else if (tabParam === 'aerial') {
        setStudioSubTool('aerial');
        setExactRoofingInitialIntake('aerial');
        setActiveTab('exact_roofing');
      } else if (tabParam === 'business' || tabParam === 'home') {
        setActiveTab('business');
      } else if (
        tabParam === 'operation' ||
        tabParam === 'projects' ||
        tabParam === 'status_board' ||
        tabParam === 'leads' ||
        tabParam === 'schedule' ||
        tabParam === 'site_visit' ||
        tabParam === 'approvals' ||
        tabParam === 'catalogue' ||
        tabParam === 'inventory' ||
        tabParam === 'automations' ||
        tabParam === 'admin_mcp_keys' ||
        tabParam === 'sales_orders' ||
        tabParam === 'job_cost' ||
        tabParam === 'flashing_designer' ||
        tabParam === 'flashing_orders' ||
        tabParam === 'flashing_library' ||
        tabParam === 'flashing_drawings' ||
        tabParam === 'wall_profiles' ||
        tabParam === 'settings' ||
        tabParam === 'account' ||
        tabParam === 'signin' ||
        tabParam === 'admin' ||
        tabParam === 'admin_learning'
      ) {
        setActiveTab(tabParam);
      }
        } catch {
      // ignore
    }
  }, []);

  // Keep the office copy in step with client views and acceptances.
  useEffect(() => {
    let cancelled = false;

    const syncClientActivity = async () => {
      // A client link visitor has no staff quotes to sync.
      if (
        typeof window !== 'undefined' &&
        new URLSearchParams(window.location.search).get('token')
      ) {
        return;
      }

      const published = quotesRef.current.filter(
        (quote) => quote.clientToken && quote.status !== 'draft'
      );
      if (published.length === 0) return;

      try {
        const updates = await fetchClientQuoteStatuses(published.map((quote) => quote.id));
        if (cancelled || updates.length === 0) return;

        const acceptedNow = updates.filter(
          (update) =>
            update.status === 'accepted' &&
            !quotesRef.current.some(
              (quote) => quote.id === update.id && quote.status === 'accepted'
            )
        );

        const newReplies = updates.flatMap((update) => {
          const localQuote = quotesRef.current.find((quote) => quote.id === update.id);
          return (update.replies || [])
            .filter(
              (reply) =>
                !(localQuote?.clientReplies || []).some((existing) => existing.id === reply.id)
            )
            .map((reply) => ({ update, reply }));
        });

        const updatedById = new Map<string, Quote>();
        for (const quote of quotesRef.current) {
          const update = updates.find((item) => item.id === quote.id);
          if (!update) continue;
          const mergedReplies = mergeQuoteReplies(quote.clientReplies, update.replies);
          const latestChange = mergedReplies
            .slice()
            .reverse()
            .find(
              (reply) =>
                reply.kind === 'change_request' || reply.kind === 'pricing_request'
            );
          const latestDecline = mergedReplies
            .slice()
            .reverse()
            .find((reply) => reply.kind === 'decline');
          const quoteWithReplies: Quote = {
            ...quote,
            ...(mergedReplies.length ? { clientReplies: mergedReplies } : {}),
            ...(latestChange && !quote.clientAmendmentRequest
              ? { clientAmendmentRequest: latestChange.message }
              : {})
          };

          let nextQuote = quoteWithReplies;
          if (
            quote.status !== 'accepted' &&
            quote.status !== 'declined' &&
            quote.status !== 'superseded' &&
            quote.status !== 'cancelled'
          ) {
            if (update.status === 'superseded') {
              nextQuote = {
                ...quoteWithReplies,
                status: 'superseded',
                isLocked: true,
                supersededById: update.supersededByQuoteId || quote.supersededById,
                supersededAt: update.supersededAt || update.updatedAt
              };
            } else if (update.status === 'accepted') {
              nextQuote = {
                ...quoteWithReplies,
                status: 'accepted',
                isLocked: true,
                acceptedBy: update.acceptedBy,
                signedAt: update.acceptedAt?.slice(0, 10) || quote.signedAt,
                clientSignature: update.acceptedBy?.name || quote.clientSignature
              };
            } else if (update.status === 'viewed_by_client' || update.status === 'viewed') {
              nextQuote = { ...quoteWithReplies, status: 'viewed_by_client' };
            } else if (update.status === 'declined') {
              nextQuote = {
                ...quoteWithReplies,
                status: 'declined',
                declinedReason: quote.declinedReason || latestDecline?.message
              };
            }
          }
          updatedById.set(quote.id, nextQuote);
        }

        setQuotes((prev) => prev.map((quote) => updatedById.get(quote.id) || quote));
        for (const nextQuote of updatedById.values()) {
          const before = quotesRef.current.find((quote) => quote.id === nextQuote.id);
          if (
            before &&
            (before.status !== nextQuote.status ||
              (before.clientReplies?.length || 0) !== (nextQuote.clientReplies?.length || 0) ||
              before.supersededById !== nextQuote.supersededById ||
              before.acceptedBy?.timestamp !== nextQuote.acceptedBy?.timestamp)
          ) {
            syncQuoteMetadataRef.current(nextQuote);
          }
        }

        if (newReplies.length > 0) {
          const latest = newReplies[newReplies.length - 1];
          const localQuote = quotesRef.current.find(
            (quote) => quote.id === latest.update.id
          );
          setClientQuoteNotice(
            `New client reply on ${localQuote?.quoteNumber || 'a quote'} (Version ${
              latest.reply.version
            }.0): ${latest.reply.message.slice(0, 140)}`
          );
        }

        if (acceptedNow.length > 0) {
          const accepted = acceptedNow[0];
          const localQuote = quotesRef.current.find((quote) => quote.id === accepted.id);
          const acceptedQuote = updatedById.get(accepted.id);
          const project = localQuote?.projectId
            ? projectsRef.current.find((item) => item.id === localQuote.projectId)
            : undefined;
          const openedProject = acceptedQuote
            ? project
              ? openLiveJobCardOnAcceptance(project, acceptedQuote, {
                  openedAt: accepted.acceptedAt,
                  source: 'client_link'
                })
              : createProjectFromAcceptedQuote(acceptedQuote, {
                  openedAt: accepted.acceptedAt,
                  source: 'client_link'
                })
            : undefined;
          if (openedProject) {
            handleUpdateProjectRef.current(openedProject);
          }
          setClientQuoteNotice(
            `${localQuote?.quoteNumber || 'A quote'} was accepted by ${
              accepted.acceptedBy?.name || localQuote?.clientName || 'the client'
            }.${openedProject ? ' Job card opened live.' : ''}`
          );
          if (openedProject) {
            setSelectedProjectId(openedProject.id);
            setSelectedQuoteId(localQuote?.id);
            setPrefillQuoteLead(null);
            setIsClientPortalMode(false);
            setRecentNav(recordRecentJob(openedProject.id));
            writeLastStageForJob(openedProject.id, 'site_install');
            setActiveTool('site_install');
            setActiveTab('projects');
          }
        }
      } catch {
        // Keep working offline. The next focus or tick retries.
      }
    };

    void syncClientActivity();
    const timer = window.setInterval(syncClientActivity, 10000);
    const onFocus = () => {
      void syncClientActivity();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, []);



  // Dynamically sync Web App Manifest when viewing Exact Roofing Engine
  useEffect(() => {
    const manifestEl = document.getElementById('app-manifest');
    if (!manifestEl) return;
    const cleanPath = window.location.pathname.replace(/\/+$/, '');
    if (
      activeTab === 'exact_roofing' ||
      (activeTab === 'projects' && activeJobStage === 'measure_model') ||
      ['/roof', '/exact-roofing'].includes(cleanPath)
    ) {
      manifestEl.setAttribute('href', '/manifest-roofing.webmanifest');
    } else if (['/site', '/field'].includes(cleanPath)) {
      manifestEl.setAttribute('href', '/manifest-site.webmanifest');
    } else {
      manifestEl.setAttribute('href', '/manifest.webmanifest');
    }
  }, [activeTab, activeJobStage]);

  // Modals state
  const [isLogTimeModalOpen, setIsLogTimeModalOpen] = useState<boolean>(false);
  const [isNewJobModalOpen, setIsNewJobModalOpen] = useState<boolean>(false);
  const [isOneDriveModalOpen, setIsOneDriveModalOpen] = useState<boolean>(false);
  const [isSiteApprovalsModalOpen, setIsSiteApprovalsModalOpen] = useState<boolean>(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState<boolean>(false);

  // Global Keyboard Shortcuts: Cmd+K palette, / focus search, J jobs, M measure, F flashings, O order, Q quotes, S site
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen((prev) => !prev);
        return;
      }

      if (isClientPortalMode || isCommandPaletteOpen) return;

      const target = e.target as HTMLElement | null;
      const tagName = target?.tagName?.toUpperCase() || '';
      if (
        ['INPUT', 'TEXTAREA', 'SELECT'].includes(tagName) ||
        target?.isContentEditable ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey
      ) {
        return;
      }

      if (
        e.key === 'Escape' &&
        !isClientPortalMode &&
        activeTab === 'projects' &&
        Boolean(activeProject) &&
        !isLogTimeModalOpen &&
        !isNewJobModalOpen &&
        !isOneDriveModalOpen &&
        !isSiteApprovalsModalOpen &&
        !document.querySelector('[role="dialog"]') &&
        activeJobStage !== 'measure_model' &&
        activeJobStage !== 'flashings'
      ) {
        e.preventDefault();
        setIsClientPortalMode(false);
        setActiveTab('operation');
        return;
      }

      const key = e.key.toLowerCase();
      if (e.key === '/' || key === 'j') {
        e.preventDefault();
        setJobPickerOpenSignal((c) => c + 1);
      } else if (key === 'm') {
        e.preventDefault();
        handleSelectTool('measure_model');
      } else if (key === 'f') {
        e.preventDefault();
        handleSelectTool('flashings');
      } else if (key === 'o') {
        e.preventDefault();
        handleSelectTool('takeoff_order');
      } else if (key === 'q') {
        e.preventDefault();
        handleSelectTool('quote_proposal');
      } else if (key === 's') {
        e.preventDefault();
        handleSelectTool('site_install');
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    isClientPortalMode,
    isCommandPaletteOpen,
    isMobile,
    activeProject,
    activeTab,
    activeJobStage,
    isLogTimeModalOpen,
    isNewJobModalOpen,
    isOneDriveModalOpen,
    isSiteApprovalsModalOpen
  ]);

  // A recovery link opens the sign-in screen, so leaving it lands on sign-in.
  useEffect(() => {
    if (passwordRecovery) {
      setIsClientPortalMode(false);
      setActiveTab('signin');
    }
  }, [passwordRecovery]);

  // Hydrate visible projects from Supabase once auth resolves
  useEffect(() => {
    if (!isAuthReady) return;
    if (!supabaseConfigured || !supabaseUser) return;

    let cancelled = false;
    fetchVisibleProjects({ hasSupabaseSession: true }).then(async (res) => {
      if (cancelled) return;
      if (res.source === 'supabase') {
        const mergedProjects = applyOfflineQueueOverlay(res.projects);
        const jobIds = mergedProjects.map((p) => p.id);
        const [versionResult, stage2Result, stage3Result] = await Promise.all([
          fetchJobQuoteVersions(jobIds),
          fetchJobPlansAndOrders(jobIds),
          fetchJobStage3Rows(jobIds)
        ]);
        if (cancelled) return;
        const versionRowsByJob = new Map<string, typeof versionResult.rows>();
        for (const row of versionResult.rows) {
          const list = versionRowsByJob.get(row.job_id) || [];
          list.push(row);
          versionRowsByJob.set(row.job_id, list);
        }
        const layoutRowsByJob = new Map<string, typeof stage2Result.layoutRows>();
        for (const row of stage2Result.layoutRows) {
          const list = layoutRowsByJob.get(row.job_id) || [];
          list.push(row);
          layoutRowsByJob.set(row.job_id, list);
        }
        const salesRowsByJob = new Map<string, typeof stage2Result.salesOrderRows>();
        for (const row of stage2Result.salesOrderRows) {
          const list = salesRowsByJob.get(row.job_id) || [];
          list.push(row);
          salesRowsByJob.set(row.job_id, list);
        }
        const purchaseRowsByJob = new Map<string, typeof stage2Result.purchaseOrderRows>();
        for (const row of stage2Result.purchaseOrderRows) {
          const list = purchaseRowsByJob.get(row.job_id) || [];
          list.push(row);
          purchaseRowsByJob.set(row.job_id, list);
        }
        const activityRowsByJob = new Map<string, typeof stage3Result.activityRows>();
        for (const row of stage3Result.activityRows) {
          const list = activityRowsByJob.get(row.job_id) || [];
          list.push(row);
          activityRowsByJob.set(row.job_id, list);
        }
        const invoiceRowsByJob = new Map<string, typeof stage3Result.invoiceRows>();
        for (const row of stage3Result.invoiceRows) {
          const list = invoiceRowsByJob.get(row.job_id) || [];
          list.push(row);
          invoiceRowsByJob.set(row.job_id, list);
        }
        const surveyRowsByJob = new Map<string, typeof stage3Result.surveyRows>();
        for (const row of stage3Result.surveyRows) {
          const list = surveyRowsByJob.get(row.job_id) || [];
          list.push(row);
          surveyRowsByJob.set(row.job_id, list);
        }
        const remoteQuotes: Quote[] = [];
        const hydratedProjects = mergedProjects.map((project) => {
          const resolved = resolveProjectQuoteVersions(
            project,
            versionRowsByJob.get(project.id) || []
          );
          remoteQuotes.push(...resolved.quotes);
          const stage2 = resolveProjectJobDataForJob(resolved.project, {
            layoutRows: layoutRowsByJob.get(project.id) || [],
            salesOrderRows: salesRowsByJob.get(project.id) || [],
            purchaseOrderRows: purchaseRowsByJob.get(project.id) || []
          });
          const stage3 = resolveProjectStage3DataForJob(stage2.project, {
            activityRows: activityRowsByJob.get(project.id) || [],
            invoiceRows: invoiceRowsByJob.get(project.id) || [],
            surveyRows: surveyRowsByJob.get(project.id) || []
          });
          return stage3.project;
        });
        setProjects(hydratedProjects);
        if (remoteQuotes.length > 0) {
          setQuotes((prev) => mergeQuoteVersionsById(prev, remoteQuotes, true));
        }
        if (hydratedProjects.length > 0) {
          setSelectedProjectId((prev) =>
            hydratedProjects.some((p) => p.id === prev) ? prev : hydratedProjects[0].id
          );
          setActivePortalProjectId((prev) =>
            hydratedProjects.some((p) => p.id === prev) ? prev : hydratedProjects[0].id
          );
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [isAuthReady, supabaseConfigured, supabaseUser]);

  // Sync to local storage
  useEffect(() => {
    localStorage.setItem('archtech_leads', JSON.stringify(leads));
  }, [leads]);

  useEffect(() => {
    scheduleAppStorageWrite('archtech_projects', projects);
  }, [projects]);

  // A queued job change has synced: replace the optimistic copy with the server copy.
  useEffect(() => {
    const onSynced = (event: Event) => {
      const detail = (
        event as CustomEvent<{ item?: { kind?: string }; project?: Project }>
      ).detail;
      const syncedProject = detail?.project;
      if (
        !syncedProject ||
        (detail?.item?.kind !== 'project_update' && detail?.item?.kind !== 'project_create')
      ) {
        return;
      }
      setProjects((prev) =>
        prev.some((project) => project.id === syncedProject.id)
          ? prev.map((project) =>
              project.id === syncedProject.id ? syncedProject : project
            )
          : [syncedProject, ...prev]
      );
    };
    window.addEventListener(OFFLINE_SYNCED_EVENT, onSynced);
    return () => window.removeEventListener(OFFLINE_SYNCED_EVENT, onSynced);
  }, []);

  useEffect(() => {
    localStorage.setItem('archtech_coils', JSON.stringify(coils));
  }, [coils]);

  useEffect(() => {
    localStorage.setItem('archtech_accessories', JSON.stringify(accessories));
  }, [accessories]);

  useEffect(() => {
    scheduleAppStorageWrite('archtech_quotes', quotes);
  }, [quotes]);

  useEffect(() => {
    if (!isAuthReady) return;
    if (!supabaseConfigured || !supabaseUser) {
      setPriceBookLoad({ status: 'local' });
      pricingHydrated.current = true;
      return;
    }
    let cancelled = false;
    loadPricingState().then((res) => {
      if (cancelled) return;
      setPriceBookLoad({ status: res.status, error: res.error });
      if (res.catalogue) setCatalogue(res.catalogue);
      if (res.matrix) writeCachedMatrix(res.matrix);
      pricingHydrated.current = true;
    });
    return () => {
      cancelled = true;
    };
  }, [isAuthReady, supabaseConfigured, supabaseUser]);

  useEffect(() => {
    setPriceBookRuntime({
      catalogue,
      loadStatus: priceBookLoad.status,
      loadError: priceBookLoad.error
    });
  }, [catalogue, priceBookLoad]);

  useEffect(() => {
    const openBackOffice = () => {
      setIsClientPortalMode(false);
      setActiveTab('catalogue');
    };
    window.addEventListener(OPEN_BACK_OFFICE_EVENT, openBackOffice);
    return () => window.removeEventListener(OPEN_BACK_OFFICE_EVENT, openBackOffice);
  }, []);

  useEffect(() => {
    const openFlashingDrawings = () => {
      setIsClientPortalMode(false);
      setSettingsInitialSection('flashing_drawings');
      setActiveTab('settings');
    };
    window.addEventListener(OPEN_FLASHING_DRAWINGS_EVENT, openFlashingDrawings);
    return () => window.removeEventListener(OPEN_FLASHING_DRAWINGS_EVENT, openFlashingDrawings);
  }, []);

  useEffect(() => {
    writeCachedCatalogue(catalogue);
    if (!pricingHydrated.current) return;
    schedulePricingSync({ catalogue });
  }, [catalogue]);

  useEffect(() => {
    localStorage.setItem('archtech_email_rules', JSON.stringify(emailRules));
  }, [emailRules]);

  useEffect(() => {
    localStorage.setItem('archtech_outbox', JSON.stringify(outbox));
  }, [outbox]);

  useEffect(() => {
    localStorage.setItem('archtech_inspections', JSON.stringify(inspections));
  }, [inspections]);

  useEffect(() => {
    localStorage.setItem('archtech_team_members', JSON.stringify(teamMembers));
  }, [teamMembers]);

  // Lead Handlers
  const handleUpdateLead = (updated: Lead) => {
    setLeads((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
  };

  const handleAddLead = (newLead: Lead) => {
    setLeads((prev) => [newLead, ...prev]);
  };

  const handleCreateQuoteFromLead = (lead: Lead) => {
    setSelectedQuoteId(undefined);
    setPrefillQuoteLead(lead);
    setIsClientPortalMode(false);
    setActiveTab('quotes');
  };

  // Project Handlers
  const handleUpdateProject = (updated: Project) => {
    const previousProject = projects.find((p) => p.id === updated.id);
    setProjects((prev) =>
      prev.some((p) => p.id === updated.id)
        ? prev.map((p) => (p.id === updated.id ? updated : p))
        : [updated, ...prev]
    );

    const actorId = supabaseUser?.id || profile?.id;
    const actorName = profile?.full_name || teamMembers[0]?.name;
    const remoteJob = supabaseConfigured && Boolean(actorId) && isUuid(updated.id);
    const queuedPayload = {
      projectId: updated.id,
      updated,
      previousStage: previousProject?.jobStage,
      actorId,
      actorName,
      actorRole: activeRole,
      enforceStrictSequence: true
    };
    const label = `Job ${updated.projectNumber}`;

    if (remoteJob && typeof navigator !== 'undefined' && !navigator.onLine) {
      enqueueOfflineChange({ kind: 'project_update', label, payload: queuedPayload });
      return;
    }

    void updateProjectWithEvents({
      previous: previousProject,
      updated,
      actorId,
      actorName,
      actorRole: activeRole,
      enforceStrictSequence: true
    }).then((res) => {
      if (res.transitionError && previousProject) {
        setProjects((prev) =>
          prev.map((p) => (p.id === updated.id ? previousProject : p))
        );
        reportSaveError(`Could not change stage for ${updated.projectNumber}: ${res.transitionError}`);
        return;
      }
      if (res.dbSaved) {
        setProjects((prev) =>
          prev.map((p) => (p.id === res.project.id ? res.project : p))
        );
        return;
      }
      if (remoteJob) {
        if (res.dbError) {
          enqueueOfflineChange(
            { kind: 'project_update', label, payload: queuedPayload },
            { status: 'failed', lastError: res.dbError }
          );
        } else {
          reportSaveError(`Could not save ${updated.projectNumber}.`);
        }
      }
    });
  };

  handleUpdateProjectRef.current = handleUpdateProject;

  const handleAddProject = async (
    newProject: Project,
    options?: { createDriveFolder?: boolean }
  ) => {
    const actorId = supabaseUser?.id || profile?.id;
    const actorName = profile?.full_name || teamMembers[0]?.name;
    const remoteJob = supabaseConfigured && Boolean(actorId) && isUuid(newProject.id);
    if (remoteJob && typeof navigator !== 'undefined' && !navigator.onLine) {
      throw new Error('Connect to the internet so the server can issue a new job number.');
    }

    // The server issues the job number before anything is saved. If the save
    // fails, the number is marked void and the message says so plainly.
    const allocation = await allocateServerNumber(
      'job',
      companySettings,
      collectLocalExistingNumbers(),
      newProject.id
    );
    const numberedProject: Project = { ...newProject, projectNumber: allocation.number };
    const label = `New job ${numberedProject.projectNumber}`;

    let result: Awaited<ReturnType<typeof createProjectWithFoundation>>;
    try {
      result = await createProjectWithFoundation({
        project: numberedProject,
        actorId,
        actorName,
        actorRole: activeRole,
        createDriveFolder: options?.createDriveFolder
      });
    } catch (error) {
      await voidServerNumber(allocation.id, 'The job save failed.').catch(() => undefined);
      throw new Error(
        failedNumberMessage(
          allocation,
          error instanceof Error ? error.message : 'The job did not save.'
        )
      );
    }

    if (remoteJob && !result.dbSaved) {
      await voidServerNumber(
        allocation.id,
        result.dbError || 'The job did not save to the server.'
      ).catch(() => undefined);
      throw new Error(
        failedNumberMessage(allocation, result.dbError || 'The job did not save to the server.')
      );
    }

    setProjects((prev) => [result.project, ...prev]);
    setSelectedProjectId(result.project.id);
  };

  const handleOpenClientPortal = (projectId: string, quoteId?: string) => {
    setSharedQuote(null);
    setSharedProject(null);
    setActivePortalProjectId(projectId);
    setActivePortalQuoteId(quoteId);
    setIsClientPortalMode(true);
  };

  const handleOpenQuoteInPortal = (quoteId: string, projectId?: string) => {
    setSharedQuote(null);
    setSharedProject(null);
    setActivePortalQuoteId(quoteId);
    if (projectId) {
      setActivePortalProjectId(projectId);
    } else {
      const q = quotes.find(item => item.id === quoteId);
      if (q?.projectId) setActivePortalProjectId(q.projectId);
    }
    setIsClientPortalMode(true);
  };

  const handleOpenProjectDetails = (projectId: string) => {
    setSelectedProjectId(projectId);
    setSelectedQuoteId(undefined);
    setPrefillQuoteLead(null);
    setIsClientPortalMode(false);
    setRecentNav(recordRecentJob(projectId));
    setJobBackOrigin((prev) => (activeTab === 'projects' || activeTab === 'exact_roofing' ? prev : activeTab));
    setJobStageJump(false);
    setActiveTab('projects');
  };

  const handleOpenQuoteFromDashboard = (quoteId: string) => {
    const quote = quotes.find((item) => item.id === quoteId);
    if (quote?.projectId) {
      setSelectedProjectId(quote.projectId);
      setRecentNav(recordRecentJob(quote.projectId));
    }
    setSelectedQuoteId(quoteId);
    setPrefillQuoteLead(null);
    setIsClientPortalMode(false);
    setJobBackOrigin((prev) => (activeTab === 'projects' ? prev : activeTab));
    setJobStageJump(true);
    if (quote?.projectId) {
      handleSelectTool('quote_proposal', quote.projectId);
    } else {
      setActiveTool('quote_proposal');
      setActiveTab('quotes');
    }
  };

  const handleSwitchPersona = (role: 'pm' | 'site_staff' | 'client_pre' | 'client_active') => {
    if (role === 'pm') {
      setIsClientPortalMode(false);
    } else if (role === 'site_staff') {
      setIsClientPortalMode(false);
      setActiveTab('site_visit');
    } else if (role === 'client_pre') {
      setIsClientPortalMode(true);
      const scopedPreQuote =
        (activeProjectQuote && (activeProjectQuote.status === 'sent' || activeProjectQuote.status === 'expired')
          ? activeProjectQuote
          : undefined) ||
        quotes.find(q => q.status === 'sent' || q.status === 'expired') ||
        quotes[0];
      if (scopedPreQuote) {
        setActivePortalQuoteId(scopedPreQuote.id);
        if (scopedPreQuote.projectId) setActivePortalProjectId(scopedPreQuote.projectId);
      }
    } else if (role === 'client_active') {
      setIsClientPortalMode(true);
      setActivePortalQuoteId(undefined);
      setActivePortalProjectId(activeProject?.id || projects[0]?.id || '');
    }
  };

  const handleSaveTimeEntry = (entry: TimeEntry) => {
    const targetProject = projects.find((p) => p.id === entry.projectId);
    if (!targetProject) return;

    const activityItem: ActivityLogItem = {
      id: `act-${Date.now()}`,
      entityId: targetProject.id,
      entityType: 'project',
      type: 'time_logged',
      title: `Logged ${entry.hours} hrs: ${entry.taskType}`,
      details: `${entry.foreman} recorded ${entry.hours} hrs on site. Notes: ${entry.notes || 'Routine task execution'}.`,
      author: entry.foreman,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
    };

    const updatedProject: Project = {
      ...targetProject,
      timeEntries: [entry, ...(targetProject.timeEntries || [])],
      activityFeed: [activityItem, ...(targetProject.activityFeed || [])]
    };

    handleUpdateProject(updatedProject);
  };

  // Inventory Handlers
  const handleUpdateCoil = (updated: CoilStock) => {
    setCoils((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
  };

  const handleAddCoil = (newCoil: CoilStock) => {
    setCoils((prev) => [newCoil, ...prev]);
  };

  const handleUpdateAccessory = (updated: AccessoryStock) => {
    setAccessories((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
  };

  // Quote Handlers
  const syncQuoteMetadata = (quote: Quote) => {
    if (!quote.projectId) return;
    const actorId = supabaseUser?.id || profile?.id;
    const actorName = profile?.full_name || teamMembers[0]?.name;
    const project = projectsRef.current.find((p) => p.id === quote.projectId);
    const payload = {
      projectId: quote.projectId,
      quoteNumber: quote.quoteNumber,
      status: quote.status,
      version: quote.version || 1,
      total: Number(quote.totalNZD) || 0,
      actorId,
      actorName,
      facts: buildQuoteMetaFacts(quote),
      quote,
      project
    };
    const remoteQuote =
      supabaseConfigured && Boolean(actorId) && isUuid(quote.projectId);
    if (!remoteQuote) {
      void upsertQuoteMeta(payload);
      return;
    }
    const label = `Quote ${quote.quoteNumber}`;
    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      enqueueOfflineChange({ kind: 'quote_meta', label, payload });
      return;
    }
    void upsertQuoteMeta(payload).then((row) => {
      void persistJobQuoteVersion({
        projectId: quote.projectId as string,
        quote,
        project,
        actorId
      });
      if (!row) {
        enqueueOfflineChange(
          { kind: 'quote_meta', label, payload },
          { status: 'failed', lastError: 'Quote details did not save to the server.' }
        );
      }
    });
  };
  syncQuoteMetadataRef.current = syncQuoteMetadata;

  const handleUpdateQuote = (updated: Quote) => {
    const quoteToSave = updated.priceBookRevision
      ? updated
      : stampQuotePriceBookRevision(updated, catalogue);
    setQuotes((prev) => prev.map((q) => (q.id === quoteToSave.id ? quoteToSave : q)));
    syncQuoteMetadata(quoteToSave);
  };

  const handleAddQuote = async (newQuote: Quote): Promise<Quote> => {
    const existingQuote = quotesRef.current.find((q) => q.id === newQuote.id);
    const exists = Boolean(existingQuote);
    if (!newQuote.priceBookRevision) {
      newQuote = stampQuotePriceBookRevision(newQuote, catalogue);
    }
    const isRevision =
      (newQuote.version || 1) > 1 ||
      Boolean(newQuote.baseQuoteNumber) ||
      Boolean(newQuote.supersedesId) ||
      /-v\d+(?:\.\d+)?/i.test(newQuote.quoteNumber || '');
    let quoteToSave = existingQuote
      ? {
          ...newQuote,
          quoteNumber: existingQuote.quoteNumber,
          baseQuoteNumber: existingQuote.baseQuoteNumber
        }
      : newQuote;
    if (!exists && !isRevision) {
      const allocation = await allocateServerNumber(
        'quote',
        companySettings,
        collectLocalExistingNumbers(),
        newQuote.id
      );
      quoteToSave = {
        ...newQuote,
        quoteNumber: allocation.number,
        baseQuoteNumber: allocation.number
      };
    }
    setQuotes((prev) => {
      const index = prev.findIndex((q) => q.id === quoteToSave.id);
      if (index < 0) return [quoteToSave, ...prev];
      return prev.map((q, i) => (i === index ? quoteToSave : q));
    });
    syncQuoteMetadata(quoteToSave);
    return quoteToSave;
  };

  const handlePushBomToQuoteFromStudio = async (opts: {
    targetQuoteId: string | 'new';
    profile: RoofingProfile;
    material: CoilMaterial;
    colorName: string;
    markupPercent: number;
    includeHardware: boolean;
    includeUnderlay: boolean;
    includeLabourEstimate: boolean;
    replaceExistingSections: boolean;
    revisionKind: EnvelopeRevisionKind;
    envelope: EnvelopeSnapshot;
    stillCaptureFailed?: boolean;
    bom: RoofBomSummary;
    snapshot: ExactRoofModelSnapshot;
    project?: Project;
  }) => {
    if (!opts.envelope || !opts.envelope.areaSanityOk) {
      throw new Error('Refusing Quote push: valid EnvelopeSnapshot is required.');
    }
    const effectiveEnvelope = opts.envelope;
    const effectiveBom = effectiveEnvelope.bom;
    const replaceExisting = opts.replaceExistingSections ?? true;
    const targetProject = opts.project || activeProject;
    const matchedExisting =
      opts.targetQuoteId !== 'new'
        ? quotes.find(
            (q) =>
              q.id === opts.targetQuoteId &&
              (!targetProject || !q.projectId || q.projectId === targetProject.id)
          )
        : undefined;

    if (opts.targetQuoteId === 'new' || !matchedExisting) {
      const baseQuote: Quote = buildBlankDraftQuoteForProject(
        targetProject || {
          id: 'standalone',
          projectNumber: 'JOB-DRAFT',
          title: 'New Roofing Quote',
          clientName: 'New Roofing Client',
          clientEmail: '',
          architect: '',
          headContractor: '',
          siteAddress: 'Auckland Site',
          region: 'Auckland',
          roofAreaM2: effectiveEnvelope.areaM2,
          profile: opts.profile,
          material: opts.material,
          colorName: opts.colorName,
          windZone: 'High',
          exposureZone: 'Zone C (Medium)',
          contractValueNZD: 0,
          startDate: new Date().toISOString().split('T')[0],
          targetCompletionDate: new Date(Date.now() + 30 * 86400000).toISOString().split('T')[0],
          progressPercent: 0,
          status: 'pre_construction',
          milestones: [],
          variations: [],
          photos: [],
          ps3Status: 'pending'
        },
        {
          id: `q-${Date.now()}`,
          quoteNumber: `QT-${Math.floor(1000 + Math.random() * 9000)}`,
          projectId: targetProject?.id,
          profile: opts.profile,
          material: opts.material,
          colorName: opts.colorName,
          roofAreaM2: effectiveEnvelope.areaM2,
          markupPercent: opts.markupPercent,
          notes: `ApexMap Studio ${effectiveEnvelope.kind === 'measured' ? 'Measured' : 'Estimated'} Rev ${effectiveEnvelope.revision} (${effectiveEnvelope.areaM2} m² · ${effectiveEnvelope.totalSheets} sheets)`
        }
      );

      const populated = applyBomToQuoteObject({
        quote: baseQuote,
        envelope: effectiveEnvelope,
        bom: effectiveBom,
        snapshot: {
          ...opts.snapshot,
          envelopeSnapshot: effectiveEnvelope
        },
        includeHardware: opts.includeHardware,
        includeUnderlay: opts.includeUnderlay,
        includeLabourEstimate: opts.includeLabourEstimate,
        replaceExistingSections: replaceExisting
      });
      const savedQuote = await handleAddQuote(populated);
      setSelectedQuoteId(savedQuote.id);
    } else {
      const updated = applyBomToQuoteObject({
        quote: {
          ...matchedExisting,
          projectId: matchedExisting.projectId || targetProject?.id,
          profile: opts.profile,
          material: opts.material,
          colorName: opts.colorName,
          markupPercent: opts.markupPercent
        },
        envelope: effectiveEnvelope,
        bom: effectiveBom,
        snapshot: {
          ...opts.snapshot,
          envelopeSnapshot: effectiveEnvelope
        },
        includeHardware: opts.includeHardware,
        includeUnderlay: opts.includeUnderlay,
        includeLabourEstimate: opts.includeLabourEstimate,
        replaceExistingSections: replaceExisting
      });
      handleUpdateQuote(updated);
      setSelectedQuoteId(updated.id);
    }

    if (targetProject) {
      setSelectedProjectId(targetProject.id);
      handleUpdateProject({
        ...targetProject,
        roofPlanModel: {
          ...opts.snapshot,
          envelopeSnapshot: effectiveEnvelope
        } as any,
        roofAreaM2: effectiveEnvelope.areaM2 || targetProject.roofAreaM2
      });
    }
    setPrefillQuoteLead(null);
    setActiveTab('quotes');
  };

  // Pricing Catalogue Handler
  // The back office is the one place prices change. Every price book row edit
  // raises the simple revision number that quotes and orders record.
  const handleUpdateCatalogue = (updated: MasterPricingCatalogue) => {
    setCatalogue((previous) => stampCataloguePriceBookRevision(previous, updated));
  };

  // Email Automation Handlers
  const handleUpdateRule = (updated: EmailAutomationRule) => {
    setEmailRules((prev) => prev.map((r) => (r.id === updated.id ? updated : r)));
  };

  const handleSendManualEmail = (email: OutboxEmail) => {
    setOutbox((prev) => [email, ...prev]);
  };

  // Site Inspection Handlers
  const handleAddInspection = (newInspection: SiteVisitInspection) => {
    setInspections((prev) => [newInspection, ...prev]);
  };

  if (activeTab === 'signin' && !isClientPortalMode) {
    return (
      <div className="min-h-[100dvh] bg-paper font-sans text-ink antialiased">
        <OfflineIndicator />
        <div className="mx-auto w-full max-w-md p-4 sm:p-6">
          <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}>
            <AuthPage onDone={() => setActiveTab('operation')} />
          </Suspense>
        </div>
      </div>
    );
  }

  const cleanRoutePath = window.location.pathname.replace(/\/+$/, '');
  const isFieldRoute = ['/site', '/field'].includes(cleanRoutePath);
  const isExactRoofingRoute = ['/roof', '/exact-roofing'].includes(cleanRoutePath);

  const renderPhoneDock = (opts: {
    inJobShell: boolean;
    activeStage: ActiveToolId;
    activeTab: NavTab;
  }) => (
    <JobRail
      variant="bottom"
      projects={visibleProjects}
      selectedProjectId={activeProject?.id || ''}
      activeTab={opts.activeTab}
      activeStage={opts.activeStage}
      inJobShell={opts.inJobShell}
      onSelectTool={(toolId) => handleSelectTool(toolId)}
      onNavigateTab={(tab) => {
        setIsClientPortalMode(false);
        setActiveTab(tab);
      }}
      onLaunchMeasureIntake={(mode) => handleLaunchMeasureIntake(mode)}
      onNavigateCompanyTab={(tab) => {
        setIsClientPortalMode(false);
        if (tab === 'settings') setSettingsInitialSection(undefined);
        setActiveTab(tab);
      }}
      onOpenClientPortal={(projId) =>
        handleOpenClientPortal(projId || activeProject?.id || projects[0]?.id || '')
      }
      onQuickNewJob={() => {
        if (authority.createJobs) setIsNewJobModalOpen(true);
      }}
      onOpenSettings={() => {
        setIsClientPortalMode(false);
        openSettings();
      }}
    />
  );

  if (isFieldRoute) {
    return (
      <div className="app-shell flex flex-col bg-paper font-sans text-ink antialiased">
        <OfflineIndicator />
        <AppTopBar
          project={activeProject}
          userName={profile?.full_name || teamMembers[0]?.name}
          showSignIn={supabaseConfigured && !supabaseUser}
          onSignIn={() => {
            setIsClientPortalMode(false);
            setActiveTab('signin');
          }}
          onOpenJob={() => {
            if (activeProject) handleOpenProjectDetails(activeProject.id);
          }}
          onOpenJobs={() => {
            setIsClientPortalMode(false);
            setActiveTab('status_board');
          }}
          onOpenSearch={() => setIsCommandPaletteOpen(true)}
          onOpenAccount={() => {
            setIsClientPortalMode(false);
            setActiveTab('account');
          }}
        />
        <div className="flex min-h-0 min-w-0 flex-1">
          {!isMobile && (
            <ToolRail
              activeTab={isExactRoofingRoute ? 'exact_roofing' : activeTab}
              activeStage={activeJobStage}
              inJobShell={false}
              onNavigate={(tab) => {
                setIsClientPortalMode(false);
                setActiveTab(tab);
              }}
              onSelectTool={(toolId) => handleSelectTool(toolId)}
              onOpenSettings={() => openSettings()}
              onOpenAccount={() => {
                setIsClientPortalMode(false);
                setActiveTab('account');
              }}
              userName={profile?.full_name || teamMembers[0]?.name}
            />
          )}
          <div
            className={`flex min-h-0 min-w-0 flex-1 flex-col ${
              isMobile && !(flashingDesignerFocus && viewportHeight < 520)
                ? 'pb-[calc(var(--shell-dock-height)+var(--safe-area-bottom))]'
                : ''
            }`}
          >
            <main className="app-main">
              <div className="app-page">
                <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}>
                  <OnsiteJobHub
                    projects={visibleProjects}
                    onUpdateProject={handleUpdateProject}
                    initialProjectId={selectedProjectId}
                    teamMembers={teamMembers}
                    onOpenAdvanced={() => {
                      window.location.hash = '#more';
                    }}
                  />
                </Suspense>
              </div>
            </main>
          </div>
        </div>
        {isMobile &&
          renderPhoneDock({
            inJobShell: false,
            activeStage: activeJobStage,
            activeTab: activeTab === 'signin' ? 'operation' : activeTab
          })}
      </div>
    );
  }

  if (isExactRoofingRoute) {
    return (
      <div className="app-shell flex flex-col bg-paper font-sans text-ink antialiased">
        <OfflineIndicator />
        {gmpQuotaBanner}
        <AppTopBar
          project={activeProject}
          userName={profile?.full_name || teamMembers[0]?.name}
          showSignIn={supabaseConfigured && !supabaseUser}
          onSignIn={() => {
            setIsClientPortalMode(false);
            setActiveTab('signin');
          }}
          onOpenJob={() => {
            if (activeProject) handleOpenProjectDetails(activeProject.id);
          }}
          onOpenJobs={() => {
            setIsClientPortalMode(false);
            setActiveTab('status_board');
          }}
          onOpenSearch={() => setIsCommandPaletteOpen(true)}
          onOpenAccount={() => {
            setIsClientPortalMode(false);
            setActiveTab('account');
          }}
        />
        <div className="flex min-h-0 min-w-0 flex-1">
          {!isMobile && (
            <ToolRail
              activeTab="exact_roofing"
              activeStage="measure_model"
              inJobShell
              onNavigate={(tab) => {
                setIsClientPortalMode(false);
                setActiveTab(tab);
              }}
              onSelectTool={(toolId) => handleSelectTool(toolId)}
              onOpenSettings={() => openSettings()}
              onOpenAccount={() => {
                setIsClientPortalMode(false);
                setActiveTab('account');
              }}
              userName={profile?.full_name || teamMembers[0]?.name}
            />
          )}
          <div
            className={`flex min-h-0 min-w-0 flex-1 flex-col ${
              isMobile ? 'pb-[calc(var(--shell-dock-height)+var(--safe-area-bottom))]' : ''
            }`}
          >
            <main className="app-main flex min-h-0 flex-col">
              <div className="app-page flex min-h-0 flex-1 flex-col">
                <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}>
                  <ExactRoofingHub
                    project={activeProject}
                    projects={visibleProjects}
                    quotes={quotes}
                    activeQuote={activeProjectQuote}
                    onSelectProject={(id) => {
                      setSelectedProjectId(id);
                      setSelectedQuoteId(undefined);
                      setPrefillQuoteLead(null);
                    }}
                    activeMemberName={teamMembers[0]?.name || 'Archtech team'}
                    onUpdateProject={handleUpdateProject}
                    onUpdateQuote={handleUpdateQuote}
                    onPushBomToQuote={handlePushBomToQuoteFromStudio}
                    onOpenFlashingOrders={() => {
                      window.history.pushState({}, '', '/?tab=flashing_orders');
                      setActiveTab('flashing_orders');
                    }}
                    onSaveToProject={(planes, layout, flashingAssignments, snapshot) => {
                      if (activeProject) {
                        const updatedP = {
                          ...activeProject,
                          roofAreaM2: snapshot?.bom?.totalRoofAreaM2 || activeProject.roofAreaM2,
                          roofPlanModel: {
                            ...(activeProject.roofPlanModel || {}),
                            ...(snapshot || {}),
                            planes,
                            layout,
                            flashingAssignments,
                            savedAt: new Date().toISOString()
                          }
                        };
                        handleUpdateProject(updatedP as any);
                      }
                    }}
                  />
                </Suspense>
              </div>
            </main>
          </div>
        </div>
        {isMobile &&
          renderPhoneDock({
            inJobShell: true,
            activeStage: 'measure_model',
            activeTab: 'exact_roofing'
          })}
      </div>
    );
  }

  const inJobShell = !isClientPortalMode && activeTab === 'projects' && Boolean(activeProject);
  const sharedLinkToken =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('token') || undefined
      : undefined;
  const sharedLinkMode = Boolean(sharedLinkToken);

  if (variationLink) {
    return (
      <ClientVariationPage variationId={variationLink.id} token={variationLink.token} />
    );
  }

  if (isClientPortalMode && sharedQuoteState !== 'idle') {
    return (
      <div className="min-h-screen bg-paper text-ink font-sans flex items-center justify-center p-6">
        <div className="w-full max-w-md rounded-lg border border-line bg-surface p-6 text-center space-y-4">
          {sharedQuoteState === 'loading' ? (
            <>
              <div className="text-sm font-semibold text-ink">Opening your quote…</div>
              <p className="text-xs text-muted">Checking the secure link with Archtech.</p>
            </>
          ) : (
            <>
              <div className="text-sm font-semibold text-danger">Quote link not available</div>
              <p className="text-xs text-muted">{sharedQuoteError}</p>
              {!sharedLinkMode && (
                <button
                  type="button"
                  onClick={() => {
                    setSharedQuoteState('idle');
                    setSharedQuoteError('');
                    setIsClientPortalMode(false);
                    window.history.replaceState({}, '', window.location.pathname);
                  }}
                  className="h-9 px-4 rounded-lg bg-cobalt hover:bg-cobalt-hover text-xs font-semibold text-white cursor-pointer"
                >
                  Back to app
                </button>
              )}
            </>
          )}
        </div>
      </div>
    );
  }

  if (isClientPortalMode) {
    // In shared-link mode the server copy is the only source of truth.
    const portalQuote = sharedQuote || undefined;
    const portalProject = sharedProject || undefined;
    const portalQuotes = sharedLinkMode
      ? portalQuote
        ? [portalQuote]
        : []
      : quotes;
    const portalProjects = sharedLinkMode
      ? portalProject
        ? [portalProject]
        : []
      : projects;

    return (
      <div className="min-h-screen min-h-[100dvh] bg-paper text-ink font-sans antialiased">
        <OfflineIndicator />
        {gmpQuotaBanner}
        <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}>
        <ClientPortal
          projects={portalProjects}
          activeProjectId={portalProject?.id || activePortalProjectId}
          quotes={portalQuotes}
          activeQuoteId={portalQuote?.id || activePortalQuoteId}
          clientToken={sharedLinkToken}
          catalogue={catalogue}
          hideStaffLink={sharedLinkMode}
          onUpdateProject={(updated) => {
            if (sharedProject && updated.id === sharedProject.id) {
              setSharedProject(updated);
            } else {
              handleUpdateProject(updated);
            }
          }}
          onUpdateQuote={(updated) => {
            if (sharedQuote && updated.id === sharedQuote.id) {
              setSharedQuote(updated);
            } else {
              handleUpdateQuote(updated);
            }
          }}
          onAddQuote={handleAddQuote}
          onReturnToStaff={() => {
            if (!sharedLinkMode) setIsClientPortalMode(false);
          }}
        />
        </Suspense>
      </div>
    );
  }

  // A recovery link opens the set-new-password screen, whatever tab was last used.
  if (passwordRecovery) {
    return (
      <div className="min-h-screen min-h-[100dvh] bg-paper text-ink font-sans antialiased flex items-center justify-center p-6">
        <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}><AuthPage /></Suspense>
      </div>
    );
  }

  const COMPANY_TAB_LABELS: Partial<Record<NavTab, string>> = {
    operation: 'Ops Field',
    status_board: 'Jobs List',
    leads: 'Leads Board',
    schedule: 'Schedule',
    site_visit: 'Site Visits',
    approvals: 'Site Approvals',
    catalogue: 'Price Book',
    inventory: 'Coil & Stock',
    flashing_library: 'Flashing Library',
    flashing_orders: 'Flashing Orders',
    flashing_drawings: 'Flashing Drawings',
    wall_profiles: 'Suppliers & Profiles',
    flashing_designer: 'Flashing Designer',
    automations: 'Email Automations',
    admin_learning: 'Aerial Learning',
    admin: 'Team',
    admin_mcp_keys: 'MCP API Keys',
    business: 'Business',
    settings: 'Settings',
    account: 'Account & Role',
    signin: 'Sign In',
    quotes: 'Quotes',
    sales_orders: 'Sales Orders',
    job_cost: 'Job Cost Report',
    exact_roofing: 'Measure'
  };

  // One quiet location line on inner screens; top-level Field and Jobs stay bare.
  const activeStageMeta = JOB_STAGES.find((stage) => stage.id === activeJobStage);
  const topBarLocation = isClientPortalMode
    ? undefined
    : inJobShell && activeProject
    ? flashingDesignerFocus
      ? undefined
      : `${COMPANY_TAB_LABELS[jobBackOrigin] ?? 'Jobs'} / ${activeProject.projectNumber} / ${activeStageMeta?.label ?? 'Job'}`
    : activeTab === 'operation' || activeTab === 'status_board'
    ? undefined
    : COMPANY_TAB_LABELS[activeTab];

  const isLensTab =
    activeTab === 'operation' ||
    activeTab === 'business' ||
    activeTab === 'status_board' ||
    activeTab === 'leads' ||
    activeTab === 'schedule' ||
    activeTab === 'site_visit';

  const isFullscreenCanvas =
    inJobShell ||
    isLensTab ||
    activeTab === 'exact_roofing' ||
    activeTab === 'flashing_designer';

  return (
    <MotionConfig reducedMotion="user">
      <div
        data-ui-density={userPrefs.uiDensity}
        className="app-shell flex flex-col bg-paper font-sans text-ink antialiased"
      >
        <OfflineIndicator />
        {!priceBookGate.ok &&
          activeTab !== 'catalogue' &&
          activeTab !== 'signin' &&
          activeTab !== 'account' && (
            <div
              data-testid="price-book-app-stop"
              className="fixed inset-0 z-[80] overflow-y-auto bg-paper px-3 py-6 sm:px-6 sm:py-10"
            >
              <div className="mx-auto w-full max-w-2xl space-y-4">
                <div className="flex items-center gap-2 text-ink">
                  <ArchtechLogo className="h-6 w-auto" />
                  <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-muted">
                    Shared price book check
                  </span>
                </div>
                <PriceBookStop
                  result={priceBookGate}
                  action="App start check: quoting, orders and cut packs are stopped until the shared price book is ready."
                  onOpenBackOffice={() => {
                    setIsClientPortalMode(false);
                    setActiveTab('catalogue');
                  }}
                />
              </div>
            </div>
          )}
        {!(flashingDesignerFocus && (isMobile || viewportHeight < 520)) && (
        <AppTopBar
          project={activeProject}
          location={topBarLocation}
          userName={profile?.full_name || teamMembers[0]?.name}
          showSignIn={supabaseConfigured && !supabaseUser}
          onSignIn={() => {
            setIsClientPortalMode(false);
            setActiveTab('signin');
          }}
          onOpenJob={() => {
            if (activeProject) handleOpenProjectDetails(activeProject.id);
          }}
          onOpenJobs={() => {
            setIsClientPortalMode(false);
            setActiveTab('status_board');
          }}
          onOpenSearch={() => setIsCommandPaletteOpen(true)}
          onOpenAccount={() => {
            setIsClientPortalMode(false);
            setActiveTab('account');
          }}
        />
        )}

        <div className="flex min-h-0 min-w-0 flex-1">
          {!isMobile && !(flashingDesignerFocus && viewportHeight < 520) && (
            <ToolRail
              activeTab={activeTab}
              activeStage={activeJobStage}
              inJobShell={inJobShell}
              onNavigate={(tab) => {
                setIsClientPortalMode(false);
                setActiveTab(tab);
              }}
              onSelectTool={(toolId) => handleSelectTool(toolId)}
              onOpenSettings={() => openSettings()}
              onOpenAccount={() => {
                setIsClientPortalMode(false);
                setActiveTab('account');
              }}
              userName={profile?.full_name || teamMembers[0]?.name}
            />
          )}

          {/* Main Workspace Frame (Mobile adds bottom clearance for sticky thumb rail) */}
          <div
            data-testid="app-workspace"
            className={`flex min-h-0 min-w-0 flex-1 flex-col ${
              isMobile && !flashingDesignerFocus
                ? 'pb-[calc(var(--shell-dock-height)+var(--safe-area-bottom))]'
                : ''
            }`}
          >
          {clientQuoteNotice && (
            <div className="flex items-center justify-between gap-3 border-b border-success/30 bg-success-tint px-3 py-2 text-xs text-success">
              <span>{clientQuoteNotice}</span>
              <button
                type="button"
                onClick={() => setClientQuoteNotice(null)}
                className="shrink-0 font-semibold underline"
              >
                Dismiss
              </button>
            </div>
          )}
          {gmpQuotaBanner}

          {/* Persistent Active Job Shell (stays mounted across Field & Probe visits to keep 2D/3D canvas continuous) */}
          {activeProject && (
            <div className={inJobShell ? 'flex-1 flex min-w-0 min-h-0' : 'hidden'}>
              <div className="flex-1 flex flex-col min-w-0 min-h-0">
                <Suspense fallback={<ScreenSkeleton label="Loading job" withHeader={false} />}>
                <ScreenBoundary label="Job">
                <JobShell
                  project={activeProject}
                  projects={visibleProjects}
                  quotes={quotes}
                  leads={leads}
                  catalogue={catalogue}
                  teamMembers={teamMembers}
                  inspections={inspections}
                  activeStage={activeJobStage}
                  activeMemberName={profile?.full_name || teamMembers[0]?.name || 'Archtech team'}
                  selectedQuoteId={selectedQuoteId}
                  initialIntakeMode={exactRoofingInitialIntake}
                  initialFlashingMode={initialFlashingMode}
                  recentProjectIds={recentNav.recentProjectIds}
                  jobPickerOpenSignal={inJobShell ? jobPickerOpenSignal : 0}
                  isShellActive={inJobShell}
                  onClearInitialIntakeMode={() => setExactRoofingInitialIntake(null)}
                  onClearInitialFlashingMode={() => setInitialFlashingMode(null)}
                  onSelectStage={(stage) => handleSelectJobStage(activeProject.id, stage)}
                  onSelectJob={(projectId) => handleOpenProjectDetails(projectId)}
                  onBackToOperation={handleJobBack}
                  onQuickNewJob={() => {
                    if (authority.createJobs) setIsNewJobModalOpen(true);
                  }}
                  onOpenAccount={() => {
                    setIsClientPortalMode(false);
                    setActiveTab('account');
                  }}
                  onUpdateProject={handleUpdateProject}
                  onUpdateQuote={handleUpdateQuote}
                  onAddQuote={handleAddQuote}
                  onAddInspection={handleAddInspection}
                  onSaveFlashingToLibrary={handleSaveFlashingToLibrary}
                  onPushBomToQuote={(opts) => {
                    handlePushBomToQuoteFromStudio(opts);
                    setActiveTab('projects');
                    handleSelectJobStage(activeProject.id, 'quote_proposal');
                  }}
                  onSaveRoofToProject={(planes, layout, flashingAssignments, snapshot) => {
                    const updatedP = {
                      ...activeProject,
                      roofAreaM2: snapshot?.bom?.totalRoofAreaM2 || activeProject.roofAreaM2,
                      roofPlanModel: {
                        ...(activeProject.roofPlanModel || {}),
                        ...(snapshot || {}),
                        planes,
                        layout,
                        flashingAssignments,
                        savedAt: new Date().toISOString()
                      }
                    };
                    handleUpdateProject(updatedP as any);
                  }}
                  onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
                  onOpenClientPortal={(projId, quoteId) =>
                    handleOpenClientPortal(projId, quoteId)
                  }
                  onOpenAllJobs={() => setActiveTab('status_board')}
                  onOpenCatalogue={() => setActiveTab('catalogue')}
                  onOpenApprovals={() => setActiveTab('approvals')}
                  onOpenLogTime={() => setIsLogTimeModalOpen(true)}
                  onOpenOneDrive={() => setIsOneDriveModalOpen(true)}
                  onOpenSiteApprovals={() => setIsSiteApprovalsModalOpen(true)}
                  onSwitchPersona={() => handleSwitchPersona('client_pre')}
                  onFlashingDesignerFocusChange={setFlashingDesignerFocus}
                />
                </ScreenBoundary>
                </Suspense>
              </div>
            </div>
          )}

          {!inJobShell && (
            /* Level 0 Stark Ops Field (home), Secondary Probes & Company Utility Views */
            <>
              <main
                className={
                  isLensTab
                    ? 'flex-1 min-h-0 w-full flex flex-col overflow-hidden bg-paper'
                    : activeTab === 'exact_roofing' || activeTab === 'flashing_designer'
                    ? 'app-main flex flex-col'
                    : 'app-main'
                }
              >
              <div
                className={
                  isLensTab || activeTab === 'exact_roofing' || activeTab === 'flashing_designer'
                    ? 'contents'
                    : 'app-page'
                }
              >
              {activeTab === 'operation' && (
                <ScreenBoundary label="Field">
                <Suspense fallback={<ScreenSkeleton label="Loading Field" />}>
                <OpsField
                  pulse={operationPulse}
                  leads={leads}
                  projects={visibleProjects}
                  quotes={quotes}
                  companySettings={companySettings}
                  activeProjectId={activeProject?.id}
                  activeProjectLabel={
                    activeProject
                      ? activeProject.siteAddress.split(',')[0] || activeProject.projectNumber
                      : undefined
                  }
                  canCreateJob={authority.createJobs}
                  initialFilter={opsFieldFilter}
                  onFocusJob={handleFocusJobFromSignal}
                  onQuickJobAction={handleQuickJobAction}
                  onSelectLeadEntity={handleSelectLeadEntity}
                  onQuickNewJob={() => {
                    if (authority.createJobs) setIsNewJobModalOpen(true);
                  }}
                  onResumeActiveJob={activeProject ? () => setActiveTab('projects') : undefined}
                  onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
                  onOpenProbe={(probe: OpsProbeView) => {
                    setIsClientPortalMode(false);
                    setActiveTab(probe);
                  }}
                />
                </Suspense>
                </ScreenBoundary>
              )}

              {activeTab === 'business' && (
                <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}>
                <BusinessDashboard
                  quotes={quotes}
                  projects={visibleProjects}
                  onOpenJob={handleOpenProjectDetails}
                  onOpenQuote={handleOpenQuoteFromDashboard}
                />
                </Suspense>
              )}

              {activeTab === 'status_board' && (
                <ScreenBoundary label="Jobs">
                <Suspense fallback={<ScreenSkeleton label="Loading Jobs" />}>
                <JobStatusBoard
                  projects={visibleProjects}
                  quotes={quotes}
                  selectedProjectId={activeProject?.id}
                  onUpdateProject={handleUpdateProject}
                  onUpdateQuote={handleUpdateQuote}
                  onOpenProjectDetails={handleOpenProjectDetails}
                  onQuickJobAction={handleQuickJobAction}
                  onOpenJobFiles={(projectId) => setFilesProjectId(projectId)}
                  onAddNewProject={() => setIsNewJobModalOpen(true)}
                  initialView="list"
                />
                </Suspense>
                </ScreenBoundary>
              )}

              {activeTab === 'leads' && (
                <ScreenBoundary label="Leads">
                <Suspense fallback={<ScreenSkeleton label="Loading Leads" />}>
                <LeadPipeline
                  leads={leads}
                  projects={visibleProjects}
                  quotes={quotes}
                  onUpdateLead={handleUpdateLead}
                  onAddLead={handleAddLead}
                  onCreateQuoteFromLead={handleCreateQuoteFromLead}
                  onFocusProject={(projectId, tool, intakeMode) => {
                    if (tool) {
                      handleQuickJobAction(projectId, tool, intakeMode);
                    } else {
                      handleOpenProjectDetails(projectId);
                    }
                  }}
                  onOpenSettings={() => openSettings('jobs')}
                />
                </Suspense>
                </ScreenBoundary>
              )}

              {activeTab === 'exact_roofing' && (
                <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}>
                <ExactRoofingHub
                  project={activeProject}
                  projects={visibleProjects}
                  quotes={quotes}
                  activeQuote={activeProjectQuote}
                  onSelectProject={(id) => {
                    setSelectedProjectId(id);
                    setSelectedQuoteId(undefined);
                    setPrefillQuoteLead(null);
                  }}
                  activeMemberName={teamMembers[0]?.name || 'Archtech team'}
                  onOpenMobileMenu={() => setIsMobileNavOpen(true)}
                  onBackToJob={(projectId) => {
                    setSelectedProjectId(projectId);
                    setActiveTab('projects');
                  }}
                  onUpdateProject={handleUpdateProject}
                  onUpdateQuote={handleUpdateQuote}
                  onPushBomToQuote={handlePushBomToQuoteFromStudio}
                  onOpenFlashingOrders={() => setActiveTab('flashing_orders')}
                  initialIntakeMode={exactRoofingInitialIntake}
                  onClearInitialIntakeMode={() => setExactRoofingInitialIntake(null)}
                  onSaveToProject={(planes, layout, flashingAssignments, snapshot) => {
                    if (activeProject) {
                      const updatedP = {
                        ...activeProject,
                        roofAreaM2: snapshot?.bom?.totalRoofAreaM2 || activeProject.roofAreaM2,
                        roofPlanModel: {
                          ...(activeProject.roofPlanModel || {}),
                          ...(snapshot || {}),
                          planes,
                          layout,
                          flashingAssignments,
                          savedAt: new Date().toISOString()
                        }
                      };
                      handleUpdateProject(updatedP as any);
                    }
                  }}
                />
                </Suspense>
              )}

              {(activeTab === 'schedule' || activeTab === 'site_visit') && (
                <ScreenBoundary label={activeTab === 'site_visit' ? 'Site visits' : 'Schedule'}>
                <Suspense fallback={<ScreenSkeleton label="Loading schedule" />}>
                <ScheduleSiteHub
                  initialView={activeTab === 'site_visit' ? 'onsite' : 'schedule'}
                  projects={visibleProjects}
                  quotes={quotes}
                  teamMembers={teamMembers}
                  selectedProjectId={activeProject?.id}
                  inspections={inspections}
                  onUpdateProject={handleUpdateProject}
                  onOpenProjectDetails={handleOpenProjectDetails}
                  onAddInspection={handleAddInspection}
                />
                </Suspense>
                </ScreenBoundary>
              )}

              {activeTab === 'sales_orders' && (
                <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}>
                <SalesOrdersList
                  projects={visibleProjects}
                  onOpenJob={handleOpenProjectDetails}
                />
                </Suspense>
              )}

              {activeTab === 'job_cost' && (
                <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}>
                <JobCostReportView
                  projects={visibleProjects}
                  quotes={quotes}
                  onOpenJob={handleOpenProjectDetails}
                />
                </Suspense>
              )}

              {activeTab === 'quotes' && (
                <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}>
                <QuoteBuilder
                  quotes={quotes}
                  leads={leads}
                  projects={visibleProjects}
                  catalogue={catalogue}
                  onUpdateQuote={handleUpdateQuote}
                  onAddQuote={handleAddQuote}
                  onUpdateProject={handleUpdateProject}
                  prefillLead={prefillQuoteLead}
                  onClearPrefillLead={() => setPrefillQuoteLead(null)}
                  onNavigateToCatalogue={() => setActiveTab('catalogue')}
                  onOpenClientPortalQuote={handleOpenQuoteInPortal}
                  initialQuoteId={selectedQuoteId}
                  initialProjectId={activeProject?.id}
                  onBackToJob={(projectId) => {
                    setSelectedProjectId(projectId);
                    setActiveTab('projects');
                  }}
                  onOpenLiveJobCard={(projectId) => {
                    setSelectedProjectId(projectId);
                    handleSelectTool('site_install', projectId);
                  }}
                />
                </Suspense>
              )}

              {activeTab === 'approvals' && (
                <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}>
                <ApprovalQueueView
                  projects={visibleProjects}
                  onUpdateProject={handleUpdateProject}
                  onOpenProjectDetails={handleOpenProjectDetails}
                  canApprove={authority.approveItems}
                />
                </Suspense>
              )}

              {activeTab === 'flashing_designer' && activeProject && (
                <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}>
                <FlashingDesigner
                  embedded={!isMobile}
                  project={activeProject}
                  activeMemberName={profile?.full_name || teamMembers[0]?.name || 'Lead Detailer'}
                  onUpdateProject={handleUpdateProject}
                  onSaveToLibrary={handleSaveFlashingToLibrary}
                  onClose={() => setActiveTab('flashing_library')}
                />
                </Suspense>
              )}

              {(activeTab === 'catalogue' ||
                activeTab === 'wall_profiles' ||
                activeTab === 'flashing_library' ||
                activeTab === 'flashing_orders' ||
                activeTab === 'flashing_drawings' ||
                activeTab === 'inventory' ||
                activeTab === 'automations') && (
                <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}>
                <LibraryHub
                  initialSection={activeTab as LibrarySubTab}
                  catalogue={catalogue}
                  onUpdateCatalogue={handleUpdateCatalogue}
                  projects={visibleProjects}
                  activeMemberName={profile?.full_name || teamMembers[0]?.name || 'Archtech team'}
                  coils={coils}
                  accessories={accessories}
                  onUpdateCoil={handleUpdateCoil}
                  onAddCoil={handleAddCoil}
                  onUpdateAccessory={handleUpdateAccessory}
                  emailRules={emailRules}
                  outbox={outbox}
                  leads={leads}
                  onUpdateRule={handleUpdateRule}
                  onSendManualEmail={handleSendManualEmail}
                  onSectionChange={(section) => setActiveTab(section)}
                  onBackToJob={selectedProjectId ? () => setActiveTab('projects') : undefined}
                />
                </Suspense>
              )}

              {activeTab === 'settings' && (
                <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}>
                <SettingsPage
                  initialSection={settingsInitialSection}
                  onOpenCatalogue={() => setActiveTab('catalogue')}
                  onOpenAccount={() => setActiveTab('account')}
                  onOpenUsersAdmin={
                    canManageUsers(activeRole) ? () => setActiveTab('admin') : undefined
                  }
                  onReturnToJobs={() => setActiveTab('projects')}
                />
                </Suspense>
              )}

              {activeTab === 'signin' && (
                <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}><AuthPage onDone={() => setActiveTab('operation')} /></Suspense>
              )}

              {activeTab === 'account' && (
                <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}>
                <AccountPage
                  onOpenSettings={() => openSettings()}
                  onOpenSignIn={() => setActiveTab('signin')}
                  onOpenAdminUsers={
                    canManageUsers(activeRole) ? () => setActiveTab('admin') : undefined
                  }
                />
                </Suspense>
              )}

              {activeTab === 'admin' && (
                <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}>
                <TeamPage
                  teamMembers={teamMembers}
                  projects={visibleProjects}
                  onUpdateTeamMembers={setTeamMembers}
                  onReturnToJobs={() => setActiveTab('projects')}
                />
                </Suspense>
              )}

              {activeTab === 'admin_mcp_keys' && (
                <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}>
                <AdminMcpKeysPage
                  onOpenUsersAdmin={() => setActiveTab('admin')}
                  onReturnToJobs={() => setActiveTab('projects')}
                />
                </Suspense>
              )}

              {activeTab === 'admin_learning' && (
                <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}>
                <AdminLearningPage
                  projects={visibleProjects}
                  onReturnToJobs={() => setActiveTab('projects')}
                  onOpenAdminUsers={
                    canManageUsers(activeRole) ? () => setActiveTab('admin') : undefined
                  }
                />
                </Suspense>
              )}
              </div>
            </main>
            </>
          )}
          </div>
        </div>

        {/* One fixed phone dock: Jobs, Field, Measure, Quote, More + Settings.
            The flashing designer focus view hides it so the drawing owns the screen. */}
        {isMobile &&
          !flashingDesignerFocus &&
          renderPhoneDock({
            inJobShell,
            activeStage: activeJobStage,
            activeTab
          })}


      {/* Labour Time Logging Modal */}
      <LogTimeModal
        isOpen={isLogTimeModalOpen}
        onClose={() => setIsLogTimeModalOpen(false)}
        projects={visibleProjects}
        activeProjectId={selectedProjectId}
        initialHours={1.5}
        onSaveTimeEntry={handleSaveTimeEntry}
      />

      {/* New Trade Job Modal */}
      <NewJobModal
        isOpen={isNewJobModalOpen}
        onClose={() => setIsNewJobModalOpen(false)}
        onAddProject={handleAddProject}
      />

      {/* Job files sheet (Google Drive job folder) */}
      {filesProject && (
        <JobFilesSheet
          project={filesProject}
          onClose={() => setFilesProjectId(null)}
          onUpdateProject={handleUpdateProject}
        />
      )}

      {/* OneDrive Cloud Sync Hub Modal */}
      <OneDriveSyncModal
        isOpen={isOneDriveModalOpen}
        onClose={() => setIsOneDriveModalOpen(false)}
        activeQuote={activeProjectQuote}
        activeProject={activeProject}
        onSyncQuote={handleUpdateQuote}
      />

      {/* Internal Site Approvals Gate Modal (PM Review & Publish) */}
      <SiteApprovalQueueModal
        isOpen={isSiteApprovalsModalOpen}
        onClose={() => setIsSiteApprovalsModalOpen(false)}
        projects={visibleProjects}
        onUpdateProject={handleUpdateProject}
        activeProjectId={activeProject?.id}
        canApprove={authority.approveItems}
      />

      {/* Global Smart Command Palette (Cmd+K / Ctrl+K) */}
      <Suspense fallback={<div className="p-4 text-sm text-muted">Loading…</div>}>
      <SmartCommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        quotes={quotes}
        projects={visibleProjects}
        leads={leads}
        recentProjectIds={recentNav.recentProjectIds}
        recentTools={recentNav.recentTools}
        onJumpToStage={(stage) => handleSelectTool(stage)}
        onLaunchAerial={() => handleLaunchMeasureIntake('aerial')}
        onLaunchPlanTriage={() => handleLaunchMeasureIntake('plan_triage')}
        onOpenCompanyTab={(tab) => {
          setIsClientPortalMode(false);
          setActiveTab(tab);
        }}
        onOpenClientPortal={() =>
          handleOpenClientPortal(activeProject?.id || projects[0]?.id || '', activeProjectQuote?.id)
        }
        onSelectQuote={(id) => {
          const q = quotes.find((item) => item.id === id);
          if (q?.projectId) {
            setSelectedProjectId(q.projectId);
            setRecentNav(recordRecentJob(q.projectId));
          }
          setSelectedQuoteId(id);
          setPrefillQuoteLead(null);
          setIsClientPortalMode(false);
          if (q?.projectId || activeProject) {
            handleSelectTool('quote_proposal', q?.projectId || activeProject!.id);
          } else {
            setActiveTab('quotes');
          }
        }}
        onSelectProject={(id) => {
          handleOpenProjectDetails(id);
        }}
        onSelectLead={(leadId) => {
          const rawLead = leads.find((l) => l.id === leadId);
          const linked = rawLead ? findLinkedProjectForLead(rawLead, projects) : undefined;
          if (linked) {
            handleOpenProjectDetails(linked.id);
            return;
          }
          setOpsFieldFilter('leads');
          setIsClientPortalMode(false);
          setActiveTab('operation');
        }}
      />
      </Suspense>
      </div>
    </MotionConfig>
  );
}