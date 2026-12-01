/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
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
import { Sidebar, NavTab, StudioSubTool } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import { JobStatusBoard } from './components/JobStatusBoard';
import { LeadPipeline } from './components/LeadPipeline';
import { ProjectProgress } from './components/ProjectProgress';
import { QuoteBuilder } from './components/QuoteBuilder';
import { ClientPortal } from './components/ClientPortal';
import { OnsiteJobHub } from './components/OnsiteJobHub';
import { ScheduleSiteHub } from './components/ScheduleSiteHub';
import { LibraryHub, LibrarySubTab } from './components/LibraryHub';
import { FlashingDesigner } from './components/FlashingDesigner';
import { AccountPage } from './components/AccountPage';
import { AdminUsersPage } from './components/AdminUsersPage';
import { AdminLearningPage } from './components/AdminLearningPage';
import { LogTimeModal } from './components/LogTimeModal';
import { NewJobModal } from './components/NewJobModal';
import { OneDriveSyncModal } from './components/OneDriveSyncModal';
import { SiteApprovalQueueModal } from './components/SiteApprovalQueueModal';
import { ApprovalQueueView } from './components/ApprovalQueueView';
import { SmartCommandPalette } from './components/SmartCommandPalette';
import { ExactRoofingHub } from './components/exactroofing/ExactRoofingHub';
import { OfflineIndicator } from './components/OfflineIndicator';
import { useDeviceDetection } from './hooks/useDeviceDetection';
import { applyBomToQuoteObject } from './utils/exactRoofingBomBridge';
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
import { canManageUsers } from './lib/authority';
import { DEFAULT_ARCHITECTURAL_PROFILES } from './utils/sheetMetalGeometry';
import {
  createProjectWithFoundation,
  fetchVisibleProjects,
  updateProjectWithEvents,
  upsertQuoteMeta
} from './lib/projectsRepository';

export default function App() {
  const { isMobile } = useDeviceDetection();
  const { supabaseConfigured, supabaseUser, profile, activeRole, isAuthReady } = useAuth();
  // State with LocalStorage persistence (non-project modules retained in Phase 1)
  const [leads, setLeads] = useState<Lead[]>(() => {
    const saved = localStorage.getItem('archtech_leads');
    return saved ? JSON.parse(saved) : INITIAL_LEADS;
  });

  const [projects, setProjects] = useState<Project[]>(() => {
    if (!supabaseConfigured) {
      const saved = localStorage.getItem('archtech_projects');
      if (saved) {
        try {
          return JSON.parse(saved);
        } catch {
          return INITIAL_PROJECTS;
        }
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

  const [catalogue, setCatalogue] = useState<MasterPricingCatalogue>(() => {
    const saved = localStorage.getItem('archtech_pricing_catalogue');
    return saved ? JSON.parse(saved) : INITIAL_PRICING_CATALOGUE;
  });

  const [teamMembers, setTeamMembers] = useState<TeamMember[]>(() => {
    const saved = localStorage.getItem('archtech_team_members');
    return saved ? JSON.parse(saved) : INITIAL_TEAM_MEMBERS;
  });

  // App Layout & Navigation state
  const [activeTab, setActiveTab] = useState<NavTab>('status_board');
  const [studioSubTool, setStudioSubTool] = useState<StudioSubTool>('studio');
  const [isClientPortalMode, setIsClientPortalMode] = useState<boolean>(false);
  const [activePortalProjectId, setActivePortalProjectId] = useState<string>(projects[0]?.id || '');
  const [activePortalQuoteId, setActivePortalQuoteId] = useState<string | undefined>(undefined);
  const [selectedProjectId, setSelectedProjectId] = useState<string>(projects[0]?.id || '');
  const [selectedQuoteId, setSelectedQuoteId] = useState<string | undefined>(undefined);
  const [prefillQuoteLead, setPrefillQuoteLead] = useState<Lead | null>(null);
  const [exactRoofingInitialIntake, setExactRoofingInitialIntake] = useState<'aerial' | 'plan_triage' | null>(null);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState<boolean>(false);
  const [isMobileNavOpen, setIsMobileNavOpen] = useState<boolean>(false);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState<boolean>(
    () => Boolean((window as unknown as { __gmpQuotaExceeded?: boolean }).__gmpQuotaExceeded)
  );

  useEffect(() => {
    const handleQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', handleQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', handleQuotaExceeded);
  }, []);

  const gmpQuotaBanner = gmpQuotaExceeded ? (
    <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
      <span>
        Google Maps Platform quota reached. If you are the app owner, visit{' '}
        <a
          href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
          target="_blank"
          rel="noopener noreferrer"
          className="underline font-semibold text-amber-950 hover:text-amber-800"
        >
          maps developer site
        </a>{' '}
        for instructions to update your account.
      </span>
    </div>
  ) : null;

  const activeProject = projects.find((p) => p.id === selectedProjectId) || projects[0];
  const activeProjectQuote = resolveProjectScopedQuote(quotes, activeProject, selectedQuoteId);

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
    setActiveTab('exact_roofing');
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
      const qId = urlParams.get('quoteId');
      const pId = urlParams.get('projectId') || urlParams.get('portalProject');
      const tabParam = urlParams.get('tab');
      if (qId) {
        setActivePortalQuoteId(qId);
        const targetQ = quotes.find(q => q.id === qId);
        if (targetQ?.projectId) {
          setActivePortalProjectId(targetQ.projectId);
        }
        setIsClientPortalMode(true);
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
      } else if (
        tabParam === 'flashing_designer' ||
        tabParam === 'flashing_orders' ||
        tabParam === 'flashing_library' ||
        tabParam === 'account' ||
        tabParam === 'admin' ||
        tabParam === 'admin_learning'
      ) {
        setActiveTab(tabParam);
      }
    } catch {
      // ignore
    }
  }, []);

  // Dynamically sync Web App Manifest when viewing Exact Roofing Engine
  useEffect(() => {
    const manifestEl = document.getElementById('app-manifest');
    if (!manifestEl) return;
    const cleanPath = window.location.pathname.replace(/\/+$/, '');
    if (
      activeTab === 'exact_roofing' ||
      ['/roof', '/exact-roofing'].includes(cleanPath)
    ) {
      manifestEl.setAttribute('href', '/manifest-roofing.webmanifest');
    } else if (['/site', '/field'].includes(cleanPath)) {
      manifestEl.setAttribute('href', '/manifest-site.webmanifest');
    } else {
      manifestEl.setAttribute('href', '/manifest.webmanifest');
    }
  }, [activeTab]);

  // Modals state
  const [isLogTimeModalOpen, setIsLogTimeModalOpen] = useState<boolean>(false);
  const [isNewJobModalOpen, setIsNewJobModalOpen] = useState<boolean>(false);
  const [isOneDriveModalOpen, setIsOneDriveModalOpen] = useState<boolean>(false);
  const [isSiteApprovalsModalOpen, setIsSiteApprovalsModalOpen] = useState<boolean>(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState<boolean>(false);

  // Global Keyboard listener for Command Palette (Cmd+K / Ctrl+K)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen(prev => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Hydrate visible projects from Supabase once auth resolves
  useEffect(() => {
    if (!isAuthReady) return;
    if (!supabaseConfigured || !supabaseUser) return;

    let cancelled = false;
    fetchVisibleProjects({ hasSupabaseSession: true }).then((res) => {
      if (cancelled) return;
      if (res.source === 'supabase') {
        setProjects(res.projects);
        if (res.projects.length > 0) {
          setSelectedProjectId((prev) =>
            res.projects.some((p) => p.id === prev) ? prev : res.projects[0].id
          );
          setActivePortalProjectId((prev) =>
            res.projects.some((p) => p.id === prev) ? prev : res.projects[0].id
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
    if (!supabaseConfigured || !supabaseUser) {
      localStorage.setItem('archtech_projects', JSON.stringify(projects));
    }
  }, [projects, supabaseConfigured, supabaseUser]);

  useEffect(() => {
    localStorage.setItem('archtech_coils', JSON.stringify(coils));
  }, [coils]);

  useEffect(() => {
    localStorage.setItem('archtech_accessories', JSON.stringify(accessories));
  }, [accessories]);

  useEffect(() => {
    localStorage.setItem('archtech_quotes', JSON.stringify(quotes));
  }, [quotes]);

  useEffect(() => {
    localStorage.setItem('archtech_pricing_catalogue', JSON.stringify(catalogue));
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
      prev.map((p) => (p.id === updated.id ? updated : p))
    );

    void updateProjectWithEvents({
      previous: previousProject,
      updated,
      actorId: supabaseUser?.id || profile?.id,
      actorName: profile?.full_name || teamMembers[0]?.name,
      actorRole: activeRole,
      enforceStrictSequence: true
    }).then((res) => {
      if (res.transitionError && previousProject) {
        setProjects((prev) =>
          prev.map((p) => (p.id === updated.id ? previousProject : p))
        );
        return;
      }
      if (res.dbSaved) {
        setProjects((prev) =>
          prev.map((p) => (p.id === res.project.id ? res.project : p))
        );
      }
    });
  };

  const handleAddProject = async (
    newProject: Project,
    options?: { createDriveFolder?: boolean }
  ) => {
    const result = await createProjectWithFoundation({
      project: newProject,
      actorId: supabaseUser?.id || profile?.id,
      actorName: profile?.full_name || teamMembers[0]?.name,
      actorRole: activeRole,
      createDriveFolder: options?.createDriveFolder
    });

    setProjects((prev) => [result.project, ...prev]);
    setSelectedProjectId(result.project.id);
  };

  const handleOpenClientPortal = (projectId: string) => {
    setActivePortalProjectId(projectId);
    setActivePortalQuoteId(undefined);
    setIsClientPortalMode(true);
  };

  const handleOpenQuoteInPortal = (quoteId: string, projectId?: string) => {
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
    setActiveTab('projects');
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
    void upsertQuoteMeta({
      projectId: quote.projectId,
      quoteNumber: quote.quoteNumber,
      status: quote.status,
      version: quote.version || 1,
      total: Number(quote.totalNZD) || 0,
      actorId: supabaseUser?.id || profile?.id,
      actorName: profile?.full_name || teamMembers[0]?.name
    });
  };

  const handleUpdateQuote = (updated: Quote) => {
    setQuotes((prev) => prev.map((q) => (q.id === updated.id ? updated : q)));
    syncQuoteMetadata(updated);
  };

  const handleAddQuote = (newQuote: Quote) => {
    setQuotes((prev) => [newQuote, ...prev]);
    syncQuoteMetadata(newQuote);
  };

  const handlePushBomToQuoteFromStudio = (opts: {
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
          notes: `ApexMap Studio ${effectiveEnvelope.kind === 'measured' ? 'Measured' : 'Estimated'} Rev ${effectiveEnvelope.revision} (${effectiveEnvelope.areaM2}m² · ${effectiveEnvelope.totalSheets} sheets)`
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
      handleAddQuote(populated);
      setSelectedQuoteId(populated.id);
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
  const handleUpdateCatalogue = (updated: MasterPricingCatalogue) => {
    setCatalogue(updated);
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

  const cleanRoutePath = window.location.pathname.replace(/\/+$/, '');
  const isFieldRoute = ['/site', '/field'].includes(cleanRoutePath);
  const isExactRoofingRoute = ['/roof', '/exact-roofing'].includes(cleanRoutePath);

  if (isFieldRoute) {
    return (
      <div className="min-h-screen min-h-[100dvh] bg-slate-50 text-slate-900 font-sans antialiased overflow-x-hidden pb-[env(safe-area-inset-bottom)]">
        <OnsiteJobHub projects={projects} onUpdateProject={handleUpdateProject} initialProjectId={selectedProjectId} teamMembers={teamMembers} onOpenAdvanced={() => { window.location.hash = '#more'; }} />
        <OfflineIndicator />
      </div>
    );
  }

  if (isExactRoofingRoute) {
    return (
      <div className="h-[100dvh] w-full flex flex-col bg-[#070b14] text-white font-sans antialiased overflow-hidden p-1.5 sm:p-2">
        {gmpQuotaBanner}
        <ExactRoofingHub
          project={activeProject}
          projects={projects}
          quotes={quotes}
          activeQuote={activeProjectQuote}
          onSelectProject={(id) => {
            setSelectedProjectId(id);
            setSelectedQuoteId(undefined);
            setPrefillQuoteLead(null);
          }}
          activeMemberName={teamMembers[0]?.name || 'Archtech team'}
          onOpenMobileMenu={() => setIsMobileNavOpen(true)}
          onUpdateProject={handleUpdateProject}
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
        {isMobileNavOpen && (
          <div
            className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-xs flex animate-in fade-in"
            onClick={() => setIsMobileNavOpen(false)}
          >
            <div onClick={(e) => e.stopPropagation()} className="h-full flex">
              <Sidebar
                activeTab="exact_roofing"
                setActiveTab={(tab) => {
                  setIsMobileNavOpen(false);
                  window.history.pushState({}, '', `/?tab=${tab}`);
                  setActiveTab(tab);
                }}
                studioSubTool={studioSubTool}
                onSelectStudioTool={(tool) => {
                  setIsMobileNavOpen(false);
                  handleSelectStudioTool(tool);
                }}
                projects={projects}
                selectedProject={activeProject}
                leads={leads}
                quotes={quotes}
                isCollapsed={false}
                setIsCollapsed={() => setIsMobileNavOpen(false)}
                isClientPortalMode={false}
                setIsClientPortalMode={(portal) => {
                  setIsMobileNavOpen(false);
                  setIsClientPortalMode(portal);
                }}
                onQuickNewJob={() => {
                  setIsMobileNavOpen(false);
                  setIsNewJobModalOpen(true);
                }}
              />
            </div>
          </div>
        )}
        <OfflineIndicator />
      </div>
    );
  }

  const isMobileFullscreenRoofing = isMobile && activeTab === 'exact_roofing' && !isClientPortalMode;
  const isDesktopRoofingStudio =
    !isMobile &&
    (activeTab === 'exact_roofing' || activeTab === 'flashing_designer') &&
    !isClientPortalMode;

  return (
    <div
      className={
        isDesktopRoofingStudio
          ? 'h-[100dvh] w-full bg-[#070b14] text-slate-900 flex font-sans antialiased overflow-hidden'
          : 'min-h-screen bg-slate-50 text-slate-900 flex font-sans antialiased overflow-x-hidden'
      }
    >
      {/* Desktop Persistent Sidebar */}
      {!isMobile && (
        <Sidebar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          studioSubTool={studioSubTool}
          onSelectStudioTool={handleSelectStudioTool}
          projects={projects}
          selectedProject={activeProject}
          leads={leads}
          quotes={quotes}
          isCollapsed={isSidebarCollapsed}
          setIsCollapsed={setIsSidebarCollapsed}
          isClientPortalMode={isClientPortalMode}
          setIsClientPortalMode={setIsClientPortalMode}
          onQuickNewJob={() => setIsNewJobModalOpen(true)}
        />
      )}

      {/* Mobile Slide-Over Navigation Drawer */}
      {isMobile && isMobileNavOpen && (
        <div
          className="fixed inset-0 z-[90] bg-black/70 backdrop-blur-xs flex animate-in fade-in"
          onClick={() => setIsMobileNavOpen(false)}
        >
          <div onClick={(e) => e.stopPropagation()} className="h-full flex">
            <Sidebar
              activeTab={activeTab}
              setActiveTab={(tab) => {
                setActiveTab(tab);
                setIsMobileNavOpen(false);
              }}
              studioSubTool={studioSubTool}
              onSelectStudioTool={(tool) => {
                handleSelectStudioTool(tool);
                setIsMobileNavOpen(false);
              }}
              projects={projects}
              selectedProject={activeProject}
              leads={leads}
              quotes={quotes}
              isCollapsed={false}
              setIsCollapsed={() => setIsMobileNavOpen(false)}
              isClientPortalMode={isClientPortalMode}
              setIsClientPortalMode={(portal) => {
                setIsClientPortalMode(portal);
                setIsMobileNavOpen(false);
              }}
              onQuickNewJob={() => {
                setIsMobileNavOpen(false);
                setIsNewJobModalOpen(true);
              }}
            />
          </div>
        </div>
      )}

      {/* Main Workspace Frame */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {gmpQuotaBanner}
        {/* Top Bar Navigation (Hidden when Exact Roofing Engine runs fullscreen on mobile) */}
        {!isMobileFullscreenRoofing && (
          <TopBar
            activeTab={activeTab}
            setActiveTab={setActiveTab}
            studioSubTool={studioSubTool}
            projects={projects}
            selectedProjectId={activeProject?.id}
            quotes={quotes}
            leads={leads}
            isClientPortalMode={isClientPortalMode}
            setIsClientPortalMode={setIsClientPortalMode}
            onSelectProject={(id) => {
              setSelectedProjectId(id);
              setSelectedQuoteId(undefined);
              setPrefillQuoteLead(null);
              setActiveTab('projects');
            }}
            onSelectQuote={(id) => {
              const q = quotes.find((item) => item.id === id);
              if (q?.projectId) setSelectedProjectId(q.projectId);
              setSelectedQuoteId(id);
              setPrefillQuoteLead(null);
              setActiveTab('quotes');
            }}
            onBackToJob={
              activeProject
                ? () => {
                    setIsClientPortalMode(false);
                    setActiveTab('projects');
                  }
                : undefined
            }
            onQuickNewJob={() => setIsNewJobModalOpen(true)}
            onQuickNewQuote={() => {
              setSelectedQuoteId(undefined);
              setPrefillQuoteLead(null);
              setIsClientPortalMode(false);
              setActiveTab('quotes');
            }}
            onQuickNewLead={() => {
              setIsClientPortalMode(false);
              setActiveTab('leads');
            }}
            onOpenOneDrive={() => setIsOneDriveModalOpen(true)}
            onOpenSiteApprovals={() => setIsSiteApprovalsModalOpen(true)}
            onSwitchPersona={handleSwitchPersona}
            onOpenMobileMenu={() => setIsMobileNavOpen(true)}
          />
        )}

        {/* Viewport Content Canvas */}
        <main
          className={
            isMobileFullscreenRoofing
              ? 'flex-1 min-h-0 w-full p-0 overflow-hidden flex flex-col'
              : isDesktopRoofingStudio
              ? 'flex-1 min-h-0 w-full p-2 flex flex-col overflow-hidden bg-[#070b14]'
              : 'flex-1 p-3 sm:p-6 lg:p-7 max-w-[1700px] w-full mx-auto'
          }
        >
          {isClientPortalMode ? (
            <ClientPortal
              projects={projects}
              activeProjectId={activePortalProjectId}
              quotes={quotes}
              activeQuoteId={activePortalQuoteId}
              catalogue={catalogue}
              onUpdateProject={handleUpdateProject}
              onUpdateQuote={handleUpdateQuote}
              onAddQuote={handleAddQuote}
              onReturnToStaff={() => setIsClientPortalMode(false)}
            />
          ) : (
            <>
              {(activeTab === 'status_board' || activeTab === 'leads') && (
                <JobStatusBoard
                  projects={projects}
                  onUpdateProject={handleUpdateProject}
                  onOpenProjectDetails={handleOpenProjectDetails}
                  onAddNewProject={() => setIsNewJobModalOpen(true)}
                  leadsCount={leads.length}
                  initialView={activeTab === 'leads' ? 'enquiries' : 'list'}
                  leadsContent={
                    <LeadPipeline
                      leads={leads}
                      onUpdateLead={handleUpdateLead}
                      onAddLead={handleAddLead}
                      onCreateQuoteFromLead={handleCreateQuoteFromLead}
                    />
                  }
                />
              )}

              {activeTab === 'exact_roofing' && (
                <ExactRoofingHub
                  project={activeProject}
                  projects={projects}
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
              )}

              {(activeTab === 'schedule' || activeTab === 'site_visit') && (
                <ScheduleSiteHub
                  initialView={activeTab === 'site_visit' ? 'onsite' : 'schedule'}
                  projects={projects}
                  teamMembers={teamMembers}
                  selectedProjectId={activeProject?.id}
                  inspections={inspections}
                  onUpdateProject={handleUpdateProject}
                  onOpenProjectDetails={handleOpenProjectDetails}
                  onAddInspection={handleAddInspection}
                />
              )}

              {activeTab === 'projects' && (
                <ProjectProgress
                  projects={projects}
                  quotes={quotes}
                  onUpdateProject={handleUpdateProject}
                  onOpenClientPortal={handleOpenClientPortal}
                  selectedProjectId={activeProject?.id}
                  onSelectProject={(id) => {
                    setSelectedProjectId(id);
                    setSelectedQuoteId(undefined);
                    setPrefillQuoteLead(null);
                  }}
                  teamMembers={teamMembers}
                  onBackToJobs={() => setActiveTab('status_board')}
                  onOpenExactRoofing={(projectId, opts) => {
                    setSelectedProjectId(projectId);
                    setSelectedQuoteId(undefined);
                    setPrefillQuoteLead(null);
                    setStudioSubTool(opts?.openAerial ? 'aerial' : 'studio');
                    setExactRoofingInitialIntake(opts?.openAerial ? 'aerial' : null);
                    setActiveTab('exact_roofing');
                  }}
                  onOpenQuoteSummary={(quoteId, projectId) => {
                    const targetProjectId = projectId || activeProject?.id;
                    if (targetProjectId) setSelectedProjectId(targetProjectId);
                    setSelectedQuoteId(quoteId);
                    setPrefillQuoteLead(null);
                    setActiveTab('quotes');
                  }}
                  onOpenApprovals={() => setActiveTab('approvals')}
                />
              )}

              {activeTab === 'quotes' && (
                <QuoteBuilder
                  quotes={quotes}
                  leads={leads}
                  projects={projects}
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
                />
              )}

              {activeTab === 'approvals' && (
                <ApprovalQueueView
                  projects={projects}
                  onUpdateProject={handleUpdateProject}
                  onOpenProjectDetails={handleOpenProjectDetails}
                />
              )}

              {activeTab === 'flashing_designer' && activeProject && (
                <FlashingDesigner
                  embedded={!isMobile}
                  project={activeProject}
                  activeMemberName={profile?.full_name || teamMembers[0]?.name || 'Lead Detailer'}
                  onUpdateProject={handleUpdateProject}
                  onSaveToLibrary={handleSaveFlashingToLibrary}
                  onClose={() => setActiveTab('flashing_library')}
                />
              )}

              {(activeTab === 'catalogue' ||
                activeTab === 'flashing_library' ||
                activeTab === 'flashing_orders' ||
                activeTab === 'inventory' ||
                activeTab === 'automations') && (
                <LibraryHub
                  initialSection={activeTab as LibrarySubTab}
                  catalogue={catalogue}
                  onUpdateCatalogue={handleUpdateCatalogue}
                  projects={projects}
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
              )}

              {activeTab === 'account' && (
                <AccountPage
                  onOpenAdminUsers={
                    canManageUsers(activeRole) ? () => setActiveTab('admin') : undefined
                  }
                />
              )}

              {activeTab === 'admin' && (
                <AdminUsersPage
                  teamMembers={teamMembers}
                  onUpdateTeamMembers={setTeamMembers}
                  onReturnToJobs={() => setActiveTab('status_board')}
                />
              )}

              {activeTab === 'admin_learning' && (
                <AdminLearningPage
                  projects={projects}
                  onReturnToJobs={() => setActiveTab('status_board')}
                  onOpenAdminUsers={
                    canManageUsers(activeRole) ? () => setActiveTab('admin') : undefined
                  }
                />
              )}
            </>
          )}
        </main>

        {/* Trade Footer (Hidden in fullscreen mobile & desktop CAD modes) */}
        {!isMobileFullscreenRoofing && !isDesktopRoofingStudio && (
          <footer className="bg-white border-t border-slate-200 mt-auto py-3 px-6 text-xs text-slate-500 flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <span className="font-bold text-slate-900">Archtech Architectural Roofing</span>
              <span>·</span>
              <span>Job Management & Client CRM Suite</span>
              <span>·</span>
              <span className="text-emerald-700 font-semibold">SiteWise Green Approved</span>
            </div>
            <div className="flex items-center gap-3">
              <span>Primary Supplier: <a href="https://www.theroofingstore.co.nz" target="_blank" rel="noreferrer" className="text-slate-900 font-medium hover:underline">The Roofing Store</a></span>
              <span>·</span>
              <span>Quality Workmanship & Weather Guarantee</span>
            </div>
          </footer>
        )}
      </div>

      <OfflineIndicator />

      {/* Labour Time Logging Modal */}
      <LogTimeModal
        isOpen={isLogTimeModalOpen}
        onClose={() => setIsLogTimeModalOpen(false)}
        projects={projects}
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
        projects={projects}
        onUpdateProject={handleUpdateProject}
        activeProjectId={activeProject?.id}
      />

      {/* Global Smart Command Palette (Cmd+K / Ctrl+K) */}
      <SmartCommandPalette
        isOpen={isCommandPaletteOpen}
        onClose={() => setIsCommandPaletteOpen(false)}
        quotes={quotes}
        projects={projects}
        leads={leads}
        onSelectQuote={(id) => {
          const q = quotes.find((item) => item.id === id);
          if (q?.projectId) setSelectedProjectId(q.projectId);
          setSelectedQuoteId(id);
          setPrefillQuoteLead(null);
          setIsClientPortalMode(false);
          setActiveTab('quotes');
        }}
        onSelectProject={(id) => {
          setSelectedProjectId(id);
          setSelectedQuoteId(undefined);
          setPrefillQuoteLead(null);
          setIsClientPortalMode(false);
          setActiveTab('projects');
        }}
        onSelectLead={(id) => {
          setIsClientPortalMode(false);
          setActiveTab('leads');
        }}
        onOpenExactRoofing={() => {
          setIsClientPortalMode(false);
          setActiveTab('exact_roofing');
        }}
        onOpenSmartTakeoff={() => {
          setIsClientPortalMode(false);
          setActiveTab('quotes');
        }}
        onOpenCodeAudit={() => {
          setIsClientPortalMode(false);
          setActiveTab('quotes');
        }}
        onOpenAIPolisher={() => {
          setIsClientPortalMode(false);
          setActiveTab('quotes');
        }}
      />
    </div>
  );
}