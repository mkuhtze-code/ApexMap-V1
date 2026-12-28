import React, { useState, useEffect, useMemo } from 'react';
import { displayOrderStatus } from '../utils/jobFlow';
import { 
  Project, 
  SiteVisitInspection, 
  JobChecklistItem, 
  ArchitecturalPlan,
  TeamMember,
  TeamRole,
  AccessLayer,
  SiteMeetingRecord,
  SiteMeasureRecord,
  SnaggingItem,
  OnsiteMaterialOrder,
  SiteScheduleEvent,
  ActivityLogItem
} from '../types/crm';
import { formatDate } from '../utils/formatters';
import { writeMaterialOrder } from '../utils/orderWriter';
import { usePriceBookRuntime } from '../hooks/usePriceBookGate';
import {
  checkOrderLinesPriceBook,
  getPriceBookRevision,
  priceBookBlockedMessage
} from '../utils/priceBookGate';
import { 
  Camera, 
  FileText, 
  Ruler, 
  AlertTriangle, 
  Hammer, 
  Plus, 
  Check, 
  X, 
  ChevronDown, 
  ChevronRight, 
  ChevronUp,
  MapPin, 
  Wind, 
  Droplets, 
  Clock, 
  Calendar, 
  Users, 
  ShoppingCart, 
  Layers, 
  CheckCircle2, 
  Maximize2, 
  Minimize2, 
  Download, 
  Send, 
  Sparkles, 
  Sliders, 
  Eye, 
  Trash2, 
  ShieldCheck, 
  ArrowRight,
  Filter,
  CheckSquare,
  CornerDownRight,
  ExternalLink,
  MessageSquare
} from 'lucide-react';
import { ArchtechLogo } from './ArchtechLogo';
import { Button } from '../ui/primitives';

interface Props {
  projects: Project[];
  inspections: SiteVisitInspection[];
  onAddInspection: (inspection: SiteVisitInspection) => void;
  onUpdateProject: (project: Project) => void;
  initialProjectId?: string;
  teamMembers?: TeamMember[];
  onUpdateTeamMembers?: (members: TeamMember[]) => void;
}

type QuickCaptureType = 'note' | 'photo' | 'measure' | 'issue' | 'daily_log';

export const MobileSiteVisit: React.FC<Props> = ({
  projects,
  inspections,
  onAddInspection,
  onUpdateProject,
  initialProjectId,
  teamMembers = [],
  onUpdateTeamMembers
}) => {
  // Selected project state
  const [selectedProjectId, setSelectedProjectId] = useState<string>(initialProjectId || projects[0]?.id || '');
  const selectedProject = projects.find((p) => p.id === selectedProjectId) || projects[0];
  const priceBookRuntime = usePriceBookRuntime();

  // -------------------------------------------------------------------
  // IDENTITY & QUIET ACCESS LAYER
  // -------------------------------------------------------------------
  const [activeMemberId, setActiveMemberId] = useState<string>(() => {
    return localStorage.getItem('archtech_active_field_member') || teamMembers[0]?.id || 'team-1';
  });

  const activeMember = useMemo(() => {
    return teamMembers.find(m => m.id === activeMemberId) || teamMembers[0] || {
      id: 'team-1',
      name: 'Marcus Kuhtze',
      role: 'Managing Director (LBP)' as TeamRole,
      accessLayer: 'full' as AccessLayer,
      lbpNumber: 'BP 114820',
      phone: '+64 21 849 201',
      email: 'marcus@archtech.co.nz',
      authority: {
        canSignPS3: true,
        canApproveMilestones: true,
        canOrderMaterials: true,
        canConductSiteMeetings: true,
        canLogMeasures: true,
        canManageSnagging: true,
        canEditAuthorities: true
      }
    };
  }, [teamMembers, activeMemberId]);

  // Derived or user-overridden access layer (Light, Standard, Full, Office)
  const currentAccessLayer: AccessLayer = activeMember.accessLayer || (
    activeMember.role === 'Installer / Tradesman' || activeMember.role === 'Apprentice' ? 'light' :
    activeMember.role === 'Machine / Rollforming Lead' || activeMember.role === 'Site Foreman' ? 'standard' :
    activeMember.role === 'Project Coordinator' ? 'office' : 'full'
  );

  const handleSelectMember = (id: string) => {
    setActiveMemberId(id);
    localStorage.setItem('archtech_active_field_member', id);
  };

  // -------------------------------------------------------------------
  // MAIN VIEW MODE: "Today on Site" (Primary) vs "Job Depth" (Secondary)
  // -------------------------------------------------------------------
  const [viewMode, setViewMode] = useState<'today' | 'job'>('today');

  // Filter chips in the "Today on Site" stream
  const [streamFilter, setStreamFilter] = useState<'all' | 'notes' | 'photos' | 'measures' | 'issues' | 'logs'>('all');

  // Low friction feedback toast
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // -------------------------------------------------------------------
  // QUICK CAPTURE STATE (Low-friction drawer / modal)
  // -------------------------------------------------------------------
  const [activeCaptureType, setActiveCaptureType] = useState<QuickCaptureType | null>(null);

  // Quick Note
  const [quickNoteText, setQuickNoteText] = useState('');
  
  // Quick Photo
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoUrlInput, setPhotoUrlInput] = useState('');
  
  // Quick Measure
  const [measureLabel, setMeasureLabel] = useState('Ridge cut length');
  const [measureValueLm, setMeasureValueLm] = useState<number>(14.2);
  const [measurePitchDeg, setMeasurePitchDeg] = useState<number>(15);
  const [measureNotes, setMeasureNotes] = useState('');

  // Quick Issue / Blocker
  const [issueTitle, setIssueTitle] = useState('');
  const [issueLocation, setIssueLocation] = useState('South Parapet');
  const [issueSeverity, setIssueSeverity] = useState<SnaggingItem['severity']>('Moderate (Aesthetic / Flashing)');
  const [issueAssignee, setIssueAssignee] = useState(teamMembers[1]?.name || 'Tane Williams');

  // Quick Daily Log
  const [logTraysCount, setLogTraysCount] = useState<number>(24);
  const [logLinearMetres, setLogLinearMetres] = useState<number>(180);
  const [logSeamingPercent, setLogSeamingPercent] = useState<number>(50);
  const [logTradesmenCount, setLogTradesmenCount] = useState<number>(4);
  const [logNotes, setLogNotes] = useState('');

  // -------------------------------------------------------------------
  // JOB DEPTH EXPANDABLE SECTIONS
  // -------------------------------------------------------------------
  const [expandedSection, setExpandedSection] = useState<string | null>('measures');

  // Plans zoom viewer
  const [selectedPlan, setSelectedPlan] = useState<ArchitecturalPlan | null>(null);

  // Material Order Quick Builder
  const [isNewOrderOpen, setIsNewOrderOpen] = useState(false);
  const [orderSupplier, setOrderSupplier] = useState<OnsiteMaterialOrder['supplier']>('The Roofing Store (Albany)');
  const [orderUrgency, setOrderUrgency] = useState<OnsiteMaterialOrder['urgency']>('Urgent Same-Day HIAB');
  const [orderItemDesc, setOrderItemDesc] = useState('');
  const [orderItemQty, setOrderItemQty] = useState(250);
  const [orderItemUnit, setOrderItemUnit] = useState('pcs');

  // PWA install prompt
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isPwaInstalled, setIsPwaInstalled] = useState(false);

  useEffect(() => {
    const handleBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstall);
    if (window.matchMedia('(display-mode: standalone)').matches) {
      setIsPwaInstalled(true);
    }
    return () => window.removeEventListener('beforeinstallprompt', handleBeforeInstall);
  }, []);

  const handleInstallPwa = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') setIsPwaInstalled(true);
      setDeferredPrompt(null);
    } else {
      showToast('Add to Home Screen from your browser menu for instant offline access');
    }
  };

  // -------------------------------------------------------------------
  // RECENT REALITY STREAM ENTRIES
  // Combines activity feed, site notes, recent measures, daily tallies
  // -------------------------------------------------------------------
  const activityItems = selectedProject?.activityFeed || [];

  const filteredFeed = useMemo(() => {
    if (streamFilter === 'all') return activityItems;
    if (streamFilter === 'notes') return activityItems.filter(i => i.type === 'note' || i.type === 'site_visit');
    if (streamFilter === 'measures') return activityItems.filter(i => i.title.toLowerCase().includes('measure') || i.details.toLowerCase().includes('ridge'));
    if (streamFilter === 'issues') return activityItems.filter(i => i.title.toLowerCase().includes('snag') || i.title.toLowerCase().includes('issue') || i.details.toLowerCase().includes('defect'));
    if (streamFilter === 'logs') return activityItems.filter(i => i.type === 'time_logged' || i.title.toLowerCase().includes('daily'));
    return activityItems;
  }, [activityItems, streamFilter]);

  // Current open blockers / snags
  const openIssues = (selectedProject?.snaggingItems || []).filter(i => i.status !== 'Resolved & Verified');

  // -------------------------------------------------------------------
  // LOW-FRICTION SAVE HANDLERS
  // -------------------------------------------------------------------

  // Save Quick Note
  const handleSaveQuickNote = () => {
    if (!quickNoteText.trim()) return;

    const newLogItem: ActivityLogItem = {
      id: `note-${Date.now()}`,
      entityId: selectedProject.id,
      entityType: 'project',
      type: 'note',
      title: 'Field Note',
      details: quickNoteText.trim(),
      author: activeMember.name,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
    };

    const updatedProject: Project = {
      ...selectedProject,
      activityFeed: [newLogItem, ...(selectedProject.activityFeed || [])]
    };

    onUpdateProject(updatedProject);
    setQuickNoteText('');
    setActiveCaptureType(null);
    showToast('Note captured');
  };

  // Save Quick Photo
  const handleSaveQuickPhoto = () => {
    const url = photoUrlInput.trim() || 'https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=800&q=80';
    const caption = photoCaption.trim() || 'Site work in progress';

    const newLogItem: ActivityLogItem = {
      id: `photo-${Date.now()}`,
      entityId: selectedProject.id,
      entityType: 'project',
      type: 'site_visit',
      title: `Photo: ${caption}`,
      details: `${caption} (Saved by ${activeMember.name})`,
      author: activeMember.name,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
    };

    const updatedProject: Project = {
      ...selectedProject,
      activityFeed: [newLogItem, ...(selectedProject.activityFeed || [])]
    };

    onUpdateProject(updatedProject);
    setPhotoCaption('');
    setPhotoUrlInput('');
    setActiveCaptureType(null);
    showToast('Photo logged');
  };

  // Save Quick Measure
  const handleSaveQuickMeasure = () => {
    const newMeasureRecord: SiteMeasureRecord = {
      id: `meas-${Date.now()}`,
      projectId: selectedProject.id,
      measuredBy: activeMember.name,
      date: new Date().toISOString().slice(0, 10),
      ridgeLengthLm: measureValueLm,
      eavesLengthLm: selectedProject.siteMeasures?.[0]?.eavesLengthLm || 42.0,
      bargeLengthLm: selectedProject.siteMeasures?.[0]?.bargeLengthLm || 18.2,
      valleyLengthLm: selectedProject.siteMeasures?.[0]?.valleyLengthLm || 12.0,
      roofPitchDegrees: measurePitchDeg,
      panTrayCount: selectedProject.siteMeasures?.[0]?.panTrayCount || 76,
      longestTrayLm: measureValueLm,
      laserScanCompleted: true,
      substrateMoisturePercent: 13.8,
      flashingGirthNotes: measureNotes || 'Confirmed on roof with tape / laser',
      customNotes: `${measureLabel}: ${measureValueLm} m at ${measurePitchDeg} °`
    };

    const newLogItem: ActivityLogItem = {
      id: `act-meas-${Date.now()}`,
      entityId: selectedProject.id,
      entityType: 'project',
      type: 'site_visit',
      title: `Measure: ${measureLabel} · ${measureValueLm} m`,
      details: `${measureLabel} measured at ${measureValueLm} lm (Pitch: ${measurePitchDeg} °). Notes: ${measureNotes || 'None'}`,
      author: activeMember.name,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
    };

    const updatedProject: Project = {
      ...selectedProject,
      siteMeasures: [newMeasureRecord, ...(selectedProject.siteMeasures || [])],
      activityFeed: [newLogItem, ...(selectedProject.activityFeed || [])]
    };

    onUpdateProject(updatedProject);
    setMeasureNotes('');
    setActiveCaptureType(null);
    showToast(`Measure saved: ${measureValueLm} m`);
  };

  // Save Quick Issue / Blocker
  const handleSaveQuickIssue = () => {
    if (!issueTitle.trim()) return;

    const newSnag: SnaggingItem = {
      id: `snag-${Date.now()}`,
      projectId: selectedProject.id,
      title: issueTitle.trim(),
      location: issueLocation.trim() || 'Roof detail',
      severity: issueSeverity,
      reportedBy: activeMember.name,
      assignedTo: issueAssignee,
      createdAt: new Date().toISOString().slice(0, 10),
      status: 'Open'
    };

    const newLogItem: ActivityLogItem = {
      id: `act-snag-${Date.now()}`,
      entityId: selectedProject.id,
      entityType: 'project',
      type: 'site_visit',
      title: `Blocker: ${newSnag.title}`,
      details: `${newSnag.severity} at ${newSnag.location}. Assigned to ${newSnag.assignedTo}.`,
      author: activeMember.name,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
    };

    const updatedProject: Project = {
      ...selectedProject,
      snaggingItems: [newSnag, ...(selectedProject.snaggingItems || [])],
      activityFeed: [newLogItem, ...(selectedProject.activityFeed || [])]
    };

    onUpdateProject(updatedProject);
    setIssueTitle('');
    setActiveCaptureType(null);
    showToast('Issue recorded on fix list');
  };

  // Save Quick Daily Log
  const handleSaveQuickDailyLog = () => {
    const newLogItem: ActivityLogItem = {
      id: `log-${Date.now()}`,
      entityId: selectedProject.id,
      entityType: 'project',
      type: 'time_logged',
      title: `Work today: ${logTraysCount} trays (${logLinearMetres} m)`,
      details: `${logTraysCount} trays laid (${logLinearMetres} lm). Double seaming at ${logSeamingPercent}%. Crew: ${logTradesmenCount} on site. Notes: ${logNotes || 'Smooth progress, good weather.'}`,
      author: activeMember.name,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
    };

    const updatedProject: Project = {
      ...selectedProject,
      activityFeed: [newLogItem, ...(selectedProject.activityFeed || [])]
    };

    onUpdateProject(updatedProject);
    setLogNotes('');
    setActiveCaptureType(null);
    showToast('Daily progress logged');
  };

  // Resolve an Issue
  const handleToggleIssueStatus = (issueId: string) => {
    const updated = (selectedProject.snaggingItems || []).map(s => {
      if (s.id === issueId) {
        const isNowResolved = s.status !== 'Resolved & Verified';
        return {
          ...s,
          status: (isNowResolved ? 'Resolved & Verified' : 'Open') as SnaggingItem['status'],
          resolvedAt: isNowResolved ? new Date().toISOString().replace('T', ' ').slice(0, 16) : undefined
        };
      }
      return s;
    });

    const target = selectedProject.snaggingItems?.find(s => s.id === issueId);

    const updatedProject: Project = {
      ...selectedProject,
      snaggingItems: updated,
      activityFeed: [
        {
          id: `act-${Date.now()}`,
          entityId: selectedProject.id,
          entityType: 'project',
          type: 'site_visit',
          title: `Fixed: ${target?.title || 'Issue'}`,
          details: `Marked resolved by ${activeMember.name}.`,
          author: activeMember.name,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
        },
        ...(selectedProject.activityFeed || [])
      ]
    };

    onUpdateProject(updatedProject);
    showToast('Fix item updated');
  };

  // Quiet milestone sign-off (Contextual)
  const handleToggleMilestone = (milestoneId: string) => {
    if (!activeMember.authority.canApproveMilestones && !activeMember.authority.canSignPS3) {
      showToast('Sign-off requires Site Lead or Supervisor authority');
      return;
    }

    const updated = (selectedProject.milestones || []).map(m => {
      if (m.id === milestoneId) {
        const next = !m.completed;
        return {
          ...m,
          completed: next,
          completedAt: next ? new Date().toISOString().slice(0, 10) : undefined,
          inspectorName: next ? activeMember.name : undefined
        };
      }
      return m;
    });

    const target = selectedProject.milestones?.find(m => m.id === milestoneId);

    const updatedProject: Project = {
      ...selectedProject,
      milestones: updated,
      activityFeed: [
        {
          id: `act-${Date.now()}`,
          entityId: selectedProject.id,
          entityType: 'project',
          type: 'milestone',
          title: `Signed: ${target?.title || 'Milestone'}`,
          details: `Signed off by ${activeMember.name} (${activeMember.role}).`,
          author: activeMember.name,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
        },
        ...(selectedProject.activityFeed || [])
      ]
    };

    onUpdateProject(updatedProject);
    showToast('Milestone signed');
  };

  // Submit quick material order to The Roofing Store
  const handleSendMaterialOrder = () => {
    if (!orderItemDesc.trim()) return;

    if (!activeMember.authority.canOrderMaterials && !activeMember.authority.canSignPS3) {
      showToast('Ordering requires Leading Hand or Site Lead authority');
      return;
    }

    const orderNum = `TRS-${Math.floor(1000 + Math.random() * 9000)}`;
    const orderLines = [
      {
        id: `item-${Date.now()}`,
        itemDescription: orderItemDesc.trim(),
        category: 'Fixings & Metal',
        quantity: orderItemQty,
        unit: orderItemUnit,
        urgencyReason: 'On-site need'
      }
    ];
    const priceBookGate = checkOrderLinesPriceBook(
      orderLines,
      priceBookRuntime.catalogue,
      priceBookRuntime
    );
    if (!priceBookGate.ok) {
      showToast(priceBookBlockedMessage(priceBookGate));
      return;
    }
    const result = writeMaterialOrder(selectedProject, {
      orderedBy: activeMember.name,
      supplier: orderSupplier,
      urgency: orderUrgency,
      deliveryEtaOverride:
        orderUrgency === 'Urgent Same-Day HIAB' ? 'Today ~2:30 PM' : 'Tomorrow 07:30 AM',
      deliverySiteAddress: selectedProject.siteAddress,
      manualLines: orderLines,
      manualReason: `On-site quick order: ${orderItemDesc.trim()}`
    });
    if (!result.ok || !result.order) {
      const primary = result.issues[0];
      showToast(`Order blocked: ${primary?.message || 'resolve take-off blockers or stale counts first.'}`);
      return;
    }
    const newOrder: OnsiteMaterialOrder = {
      ...result.order,
      orderNumber: orderNum,
      priceBookRevision: getPriceBookRevision(priceBookRuntime.catalogue)
    };

    const updatedProject: Project = {
      ...selectedProject,
      materialOrders: [newOrder, ...(selectedProject.materialOrders || [])],
      activityFeed: [
        {
          id: `act-${Date.now()}`,
          entityId: selectedProject.id,
          entityType: 'project',
          type: 'material_order',
          title: `Order saved for ${orderSupplier}: ${orderItemDesc}`,
          details: `${orderItemQty} ${orderItemUnit} · ${orderUrgency}. Saved as ready to send by ${activeMember.name}. Not sent.`,
          author: activeMember.name,
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
        },
        ...(selectedProject.activityFeed || [])
      ]
    };

    onUpdateProject(updatedProject);
    setOrderItemDesc('');
    setIsNewOrderOpen(false);
    showToast(`Order saved as ready to send for ${orderSupplier}. Not sent.`);
  };

  return (
    <div className="max-w-4xl mx-auto pb-24 text-ink font-sans selection:bg-cobalt-tint space-y-3">
      {/* Archtech Brand Header */}
      <div className="bg-surface text-ink rounded-lg p-3 sm:p-3.5 flex items-center justify-between gap-3 border border-line">
        <div className="flex items-center gap-2.5 min-w-0">
          <ArchtechLogo variant="light" className="h-8 sm:h-9 w-auto max-w-[200px] object-left" />
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-xs font-mono px-2 py-0.5 rounded bg-cobalt-tint text-cobalt font-bold border border-cobalt/30 uppercase tracking-wider">
            Site QA Hub
          </span>
        </div>
      </div>

      {/* ------------------------------------------------------------- */}
      {/* 1. QUIET HEADER: CONTEXT & ACCESS LAYER (NO FORMAL JARGON)    */}
      {/* ------------------------------------------------------------- */}
      <header className="mb-4 bg-surface  border border-line rounded-lg p-4  transition-all">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          
          {/* Active Job & Context */}
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="font-mono text-xs font-bold text-muted bg-sunken px-2 py-0.5 rounded">
                {selectedProject?.projectNumber}
              </span>
              <span className="text-xs text-muted">·</span>
              <span className="text-xs font-semibold text-ink-2 truncate max-w-xs">
                {selectedProject?.clientName}
              </span>
              <span className="text-xs text-muted">·</span>
              <div className="flex items-center gap-1 text-xs text-muted">
                <MapPin className="w-3 h-3 text-muted" />
                <span className="truncate max-w-[180px]">{selectedProject?.siteAddress?.split(',')[0]}</span>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <h1 className="text-lg sm:text-xl font-bold tracking-tight text-ink">
                {selectedProject?.title}
              </h1>
            </div>
          </div>

          {/* Job Switcher & Quiet User Selector */}
          <div className="flex items-center gap-2 self-start sm:self-auto">
            {/* Quick Job Switcher */}
            <select
              value={selectedProjectId}
              onChange={(e) => setSelectedProjectId(e.target.value)}
              className="bg-raised hover:bg-sunken border border-line rounded-md px-2.5 py-1.5 text-xs font-medium text-ink-2 focus:outline-none focus:ring-1 focus:ring-brand cursor-pointer"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.projectNumber} · {p.title.slice(0, 20)}
                </option>
              ))}
            </select>

            {/* Active User Switcher (Quiet Authority) */}
            <div className="relative flex items-center gap-1.5 bg-raised border border-line rounded-md px-2.5 py-1.5">
              <div className="w-4 h-4 rounded-full bg-ink text-white font-bold text-xs flex items-center justify-center">
                {activeMember.name.slice(0, 1)}
              </div>
              <select
                value={activeMemberId}
                onChange={(e) => handleSelectMember(e.target.value)}
                className="bg-transparent text-xs font-medium text-ink focus:outline-none cursor-pointer pr-1"
                title="Switch active user or change access layer"
              >
                {teamMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name.split(' ')[0]} ({m.role.split(' ')[0]})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Quiet Context Ribbon: Weather, Crew, Readiness */}
        <div className="mt-3 pt-3 border-t border-line flex flex-wrap items-center justify-between gap-y-2 gap-x-4 text-xs text-muted">
          <div className="flex items-center gap-3">
            <span className="flex items-center gap-1.5 font-medium text-ink-2">
              <Wind className="w-3.5 h-3.5 text-muted" />
              19°C · 14 km/h WNW · dry
            </span>
            <span>·</span>
            <span className="flex items-center gap-1">
              <Users className="w-3.5 h-3.5 text-muted" />
              4 on site today
            </span>
            <span>·</span>
            <span className="text-success font-medium">
              Substrate &lt;18% MC verified
            </span>
          </div>

          {/* Surface Mode Toggle: "Today on Site" vs "Job Depth" */}
          <div className="flex items-center bg-sunken p-0.5 rounded-md border border-line">
            <button
              onClick={() => setViewMode('today')}
              className={`min-h-[44px] rounded-md px-3 py-1 text-xs font-semibold transition-all cursor-pointer md:min-h-[32px] ${
                viewMode === 'today'
                  ? 'border border-cobalt/30 bg-cobalt-tint text-cobalt'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              Today on Site
            </button>
            <button
              onClick={() => setViewMode('job')}
              className={`min-h-[44px] rounded-md px-3 py-1 text-xs font-semibold transition-all cursor-pointer md:min-h-[32px] ${
                viewMode === 'job'
                  ? 'border border-cobalt/30 bg-cobalt-tint text-cobalt'
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              Job Details & Systems
            </button>
          </div>
        </div>
      </header>

      {/* ------------------------------------------------------------- */}
      {/* 2. PRIMARY SURFACE: "TODAY ON SITE"                           */}
      {/* ------------------------------------------------------------- */}
      {viewMode === 'today' && (
        <div className="space-y-4">
          
          {/* Quick Capture Canvas (Top of page, glove-friendly, low friction) */}
          <div className="bg-surface rounded-lg border border-line  p-4 transition-all">
            <div className="text-xs font-bold text-muted uppercase tracking-wider mb-2">
              Quick Capture
            </div>

            {/* Quick Action Bar (5 big buttons) */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
              <button
                onClick={() => setActiveCaptureType('note')}
                className="flex items-center justify-center gap-2 py-3 px-3 rounded-md bg-raised hover:bg-sunken border border-line text-ink text-xs font-semibold transition-all cursor-pointer group active:scale-[0.98]"
              >
                <FileText className="w-4 h-4 text-ink-2 group-hover:text-ink" />
                <span>Quick Note</span>
              </button>

              <button
                onClick={() => setActiveCaptureType('photo')}
                className="flex items-center justify-center gap-2 py-3 px-3 rounded-md bg-raised hover:bg-sunken border border-line text-ink text-xs font-semibold transition-all cursor-pointer group active:scale-[0.98]"
              >
                <Camera className="w-4 h-4 text-ink-2 group-hover:text-ink" />
                <span>Photo</span>
              </button>

              <button
                onClick={() => setActiveCaptureType('measure')}
                className="flex items-center justify-center gap-2 py-3 px-3 rounded-md bg-raised hover:bg-sunken border border-line text-ink text-xs font-semibold transition-all cursor-pointer group active:scale-[0.98]"
              >
                <Ruler className="w-4 h-4 text-ink-2 group-hover:text-ink" />
                <span>Measure</span>
              </button>

              <button
                onClick={() => setActiveCaptureType('issue')}
                className="flex items-center justify-center gap-2 py-3 px-3 rounded-md bg-surface hover:bg-danger-tint border border-danger/30 text-danger text-xs font-semibold transition-all cursor-pointer group active:scale-[0.98]"
              >
                <AlertTriangle className="w-4 h-4 text-danger group-hover:text-danger" />
                <span>Issue / Blocker</span>
              </button>

              <button
                onClick={() => setActiveCaptureType('daily_log')}
                className="flex items-center justify-center gap-2 py-3 px-3 rounded-md bg-raised hover:bg-sunken border border-line text-ink text-xs font-semibold transition-all cursor-pointer group active:scale-[0.98] col-span-2 sm:col-span-1"
              >
                <Hammer className="w-4 h-4 text-ink-2 group-hover:text-ink" />
                <span>Work Done</span>
              </button>
            </div>
          </div>

          {/* ----------------------------------------------------------- */}
          {/* TODAY'S FOCUS & ACTIVE BLOCKERS                             */}
          {/* ----------------------------------------------------------- */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            
            {/* What's Happening Today */}
            <div className="bg-surface rounded-lg border border-line  p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-muted uppercase tracking-wider">
                  Today's Focus
                </span>
                <span className="text-xs font-semibold text-muted">
                  {new Date().toLocaleDateString('en-NZ', { weekday: 'short', day: 'numeric', month: 'short' })}
                </span>
              </div>

              <div className="space-y-2 text-xs">
                <div className="p-2.5 rounded-lg bg-raised border border-line flex items-start gap-2.5">
                  <div className="w-2 h-2 rounded-full bg-cobalt mt-1.5 shrink-0" />
                  <div>
                    <span className="font-semibold text-ink block">Rollform & lay south wing trays</span>
                    <span className="text-muted text-xs">MagnaFlow 0.55 Anthracite · 14.5 m trays with sliding clips</span>
                  </div>
                </div>

                <div className="p-2.5 rounded-lg bg-raised border border-line flex items-start gap-2.5">
                  <div className="w-2 h-2 rounded-full bg-cobalt mt-1.5 shrink-0" />
                  <div>
                    <span className="font-semibold text-ink block">Double-lock mechanical seaming</span>
                    <span className="text-muted text-xs">Archtech seamer machine on site with Wiremu</span>
                  </div>
                </div>
              </div>
            </div>

            {/* Blockers & Fix Items (Reality over paperwork) */}
            <div className="bg-surface rounded-lg border border-line  p-4 space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-muted uppercase tracking-wider flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-full ${openIssues.length > 0 ? 'bg-warning' : 'bg-success'}`} />
                  Open Blockers ({openIssues.length})
                </span>
                <button
                  onClick={() => setActiveCaptureType('issue')}
                  className="text-xs font-semibold text-ink-2 hover:text-ink cursor-pointer"
                >
                  + Add item
                </button>
              </div>

              {openIssues.length > 0 ? (
                <div className="space-y-1.5 text-xs max-h-48 overflow-y-auto">
                  {openIssues.map((issue) => (
                    <div
                      key={issue.id}
                      className="p-2.5 rounded-lg bg-surface border border-line flex items-center justify-between gap-2"
                    >
                      <div className="space-y-0.5">
                        <span className="font-semibold text-ink block line-clamp-1">{issue.title}</span>
                        <div className="text-xs text-muted flex items-center gap-2">
                          <span>{issue.location}</span>
                          <span>·</span>
                          <span>Assigned: {issue.assignedTo}</span>
                        </div>
                      </div>

                      <button
                        onClick={() => handleToggleIssueStatus(issue.id)}
                        className="min-h-[44px] shrink-0 cursor-pointer rounded-md border border-line bg-surface px-2 py-1 text-xs font-medium text-ink-2 transition-colors hover:bg-success-tint hover:text-success md:min-h-[32px]"
                        title="Mark resolved"
                      >
                        Done
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-4 text-center text-xs text-muted bg-raised rounded-lg">
                  No open blockers today. Work is clear.
                </div>
              )}
            </div>
          </div>

          {/* ----------------------------------------------------------- */}
          {/* STREAM OF REALITY (CHRONOLOGICAL NOTES, LOGS, PHOTOS)       */}
          {/* ----------------------------------------------------------- */}
          <div className="bg-surface rounded-lg border border-line  p-4 sm:p-5 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <span className="text-xs font-bold text-muted uppercase tracking-wider">
                Recent On-Site Activity & Captures
              </span>

              {/* Filter chips */}
              <div className="flex items-center gap-1 overflow-x-auto pb-1 sm:pb-0">
                {(['all', 'notes', 'photos', 'measures', 'issues', 'logs'] as const).map((f) => (
                  <button
                    key={f}
                    onClick={() => setStreamFilter(f)}
                    className={`min-h-[44px] shrink-0 cursor-pointer rounded-md px-2.5 py-1 text-xs font-medium capitalize transition-colors md:min-h-[32px] ${
                      streamFilter === f
                        ? 'border border-cobalt/30 bg-cobalt-tint font-semibold text-cobalt'
                        : 'bg-raised text-ink-2 hover:bg-sunken'
                    }`}
                  >
                    {f}
                  </button>
                ))}
              </div>
            </div>

            {/* Stream feed */}
            <div className="divide-y divide-line">
              {filteredFeed.length > 0 ? (
                filteredFeed.slice(0, 15).map((item) => (
                  <div key={item.id} className="py-3 first:pt-1 last:pb-1 flex items-start gap-3">
                    <div className="w-8 h-8 rounded-full bg-sunken text-ink-2 font-bold text-xs flex items-center justify-center shrink-0 mt-0.5">
                      {item.author.slice(0, 1)}
                    </div>

                    <div className="flex-1 space-y-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-xs font-bold text-ink">{item.title}</span>
                        <span className="text-xs text-muted font-mono shrink-0">
                          {item.timestamp?.slice(5, 16)}
                        </span>
                      </div>

                      <p className="text-xs text-ink-2 whitespace-pre-line leading-relaxed">
                        {item.details}
                      </p>

                      <div className="text-xs text-muted flex items-center gap-1.5">
                        <span>by {item.author}</span>
                      </div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="py-8 text-center text-xs text-muted">
                  No entries matching this filter.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 3. SECONDARY SURFACE: "JOB DEPTH & SYSTEMS"                   */}
      {/* Progressive disclosure on demand (No rigid 9-tab row)         */}
      {/* ------------------------------------------------------------- */}
      {viewMode === 'job' && (
        <div className="space-y-3">
          
          {/* SECTION 1: MEASURES & GEOMETRY */}
          <JobDepthDrawer
            title="Measures & Geometry"
            summary={`${selectedProject?.roofPitchDegrees || 15} ° pitch · 76 trays · longest cut 14.5 m`}
            isOpen={expandedSection === 'measures'}
            onToggle={() => setExpandedSection(expandedSection === 'measures' ? null : 'measures')}
            icon={<Ruler className="w-4 h-4 text-ink-2" />}
          >
            <div className="space-y-4 pt-2">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="p-3 bg-raised rounded-lg border border-line">
                  <span className="text-xs font-bold text-muted uppercase block">Ridge Length</span>
                  <div className="text-base font-bold text-ink mt-0.5">
                    {selectedProject?.siteMeasures?.[0]?.ridgeLengthLm || 38.5} m
                  </div>
                </div>

                <div className="p-3 bg-raised rounded-lg border border-line">
                  <span className="text-xs font-bold text-muted uppercase block">Eaves Length</span>
                  <div className="text-base font-bold text-ink mt-0.5">
                    {selectedProject?.siteMeasures?.[0]?.eavesLengthLm || 42.0} m
                  </div>
                </div>

                <div className="p-3 bg-raised rounded-lg border border-line">
                  <span className="text-xs font-bold text-muted uppercase block">Roof Pitch</span>
                  <div className="text-base font-bold text-ink mt-0.5">
                    {selectedProject?.roofPitchDegrees || 15} °
                  </div>
                </div>

                <div className="p-3 bg-raised rounded-lg border border-line">
                  <span className="text-xs font-bold text-muted uppercase block">Pan Trays Count</span>
                  <div className="text-base font-bold text-ink mt-0.5">
                    {selectedProject?.siteMeasures?.[0]?.panTrayCount || 76} trays
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between text-xs text-ink-2 bg-raised p-3 rounded-lg border border-line">
                <div>
                  <strong>Longest tray:</strong> {selectedProject?.siteMeasures?.[0]?.longestTrayLm || 14.5} m (Thermal sliding clips required)
                </div>
                <button
                  onClick={() => setActiveCaptureType('measure')}
                  className="min-h-[44px] cursor-pointer rounded-md border border-line-strong bg-surface px-3 py-1 font-semibold text-ink hover:bg-sunken md:min-h-[32px]"
                >
                  Log New Measure
                </button>
              </div>
            </div>
          </JobDepthDrawer>

          {/* SECTION 2: FIX LIST & SNAGS */}
          <JobDepthDrawer
            title="Fix List & Quality Check"
            summary={`${openIssues.length} open items · ${selectedProject?.snaggingItems?.length || 2} total`}
            isOpen={expandedSection === 'issues'}
            onToggle={() => setExpandedSection(expandedSection === 'issues' ? null : 'issues')}
            icon={<AlertTriangle className="w-4 h-4 text-ink-2" />}
          >
            <div className="space-y-3 pt-2">
              <div className="flex justify-between items-center text-xs">
                <span className="text-muted">Items needing attention before sign-off</span>
                <button
                  onClick={() => setActiveCaptureType('issue')}
                  className="text-xs font-semibold text-ink hover:underline cursor-pointer"
                >
                  + Add to fix list
                </button>
              </div>

              <div className="space-y-2">
                {(selectedProject?.snaggingItems || []).map((snag) => (
                  <div
                    key={snag.id}
                    className="p-3 rounded-lg bg-raised border border-line flex items-center justify-between gap-3 text-xs"
                  >
                    <div>
                      <span className={`font-semibold ${snag.status === 'Resolved & Verified' ? 'line-through text-muted' : 'text-ink'}`}>
                        {snag.title}
                      </span>
                      <div className="text-xs text-muted mt-0.5">
                        {snag.location} · Assigned to {snag.assignedTo} · {snag.severity}
                      </div>
                    </div>

                    <button
                      onClick={() => handleToggleIssueStatus(snag.id)}
                      className={`min-h-[44px] cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold transition-colors md:min-h-[32px] ${
                        snag.status === 'Resolved & Verified'
                          ? 'bg-success-tint text-success'
                          : 'border border-line-strong bg-surface text-ink-2 hover:bg-success-tint'
                      }`}
                    >
                      {snag.status === 'Resolved & Verified' ? '✓ Resolved' : 'Mark Fixed'}
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </JobDepthDrawer>

          {/* SECTION 3: MATERIALS & REPLENISHMENT (THE ROOFING STORE DIRECT) */}
          {(currentAccessLayer === 'standard' || currentAccessLayer === 'full' || currentAccessLayer === 'office') && (
            <JobDepthDrawer
              title="Materials & The Roofing Store Orders"
              summary={`${selectedProject?.materialOrders?.length || 1} orders saved · Not yet sent`}
              isOpen={expandedSection === 'materials'}
              onToggle={() => setExpandedSection(expandedSection === 'materials' ? null : 'materials')}
              icon={<ShoppingCart className="w-4 h-4 text-ink-2" />}
            >
              <div className="space-y-3 pt-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-muted">Urgent site replenishment from The Roofing Store</span>
                  <Button variant="primary" size="sm" onClick={() => setIsNewOrderOpen(true)}>
                    + New Material Order
                  </Button>
                </div>

                <div className="space-y-2">
                  {(selectedProject?.materialOrders || []).map((ord) => (
                    <div key={ord.id} className="p-3 bg-raised rounded-lg border border-line text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-ink">{ord.orderNumber}</span>
                        <span className="px-2 py-0.5 rounded bg-success-tint text-success text-xs font-bold">
                          {displayOrderStatus(ord.status)}
                        </span>
                      </div>
                      <div className="text-ink-2">
                        {ord.items.map(i => `${i.quantity} ${i.unit} ${i.itemDescription}`).join(', ')}
                      </div>
                      <div className="text-xs text-muted flex items-center justify-between pt-1">
                        <span>{ord.supplier} ({ord.urgency})</span>
                        <span>ETA: {ord.deliveryEta}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </JobDepthDrawer>
          )}

          {/* SECTION 4: DRAWINGS & PLANS */}
          <JobDepthDrawer
            title="Drawings & Detail Sheets"
            summary={`${selectedProject?.architecturalPlans?.length || selectedProject?.plans?.length || 3} sheets loaded`}
            isOpen={expandedSection === 'drawings'}
            onToggle={() => setExpandedSection(expandedSection === 'drawings' ? null : 'drawings')}
            icon={<FileText className="w-4 h-4 text-ink-2" />}
          >
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 pt-2">
              {(selectedProject?.architecturalPlans || selectedProject?.plans || []).map((plan) => (
                <div
                  key={plan.id}
                  onClick={() => setSelectedPlan(plan)}
                  className="group cursor-pointer overflow-hidden rounded-lg border border-line bg-raised transition-all hover:border-line-strong"
                >
                  <div className="h-28 bg-sunken relative overflow-hidden">
                    <img
                      src={plan.fileUrl}
                      alt={plan.title}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform"
                    />
                    <span className="absolute top-1.5 left-1.5 bg-surface/90 text-ink font-mono text-xs px-1.5 py-0.5 rounded">
                      {plan.sheetNumber}
                    </span>
                  </div>
                  <div className="p-2">
                    <div className="text-xs font-bold text-ink truncate">{plan.title}</div>
                    <div className="text-xs text-muted">{plan.revision}</div>
                  </div>
                </div>
              ))}
            </div>
          </JobDepthDrawer>

          {/* SECTION 5: MEETINGS & DECISIONS */}
          {(currentAccessLayer === 'standard' || currentAccessLayer === 'full' || currentAccessLayer === 'office') && (
            <JobDepthDrawer
              title="Site Meetings & Agreements"
              summary={`${selectedProject?.siteMeetings?.length || 0} recorded with architect & builder`}
              isOpen={expandedSection === 'meetings'}
              onToggle={() => setExpandedSection(expandedSection === 'meetings' ? null : 'meetings')}
              icon={<Users className="w-4 h-4 text-ink-2" />}
            >
              <div className="space-y-3 pt-2 text-xs">
                {(selectedProject?.siteMeetings && selectedProject.siteMeetings.length > 0) ? (
                  selectedProject.siteMeetings.map((m) => (
                    <div key={m.id} className="p-3 bg-raised rounded-lg border border-line space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-ink">{m.meetingType}</span>
                        <span className="text-xs text-muted">{m.date}</span>
                      </div>
                      <p className="text-ink-2 whitespace-pre-line">{m.notes}</p>
                    </div>
                  ))
                ) : (
                  <div className="p-4 text-center text-xs text-muted bg-raised rounded-lg">
                    No formal site meetings recorded yet.
                  </div>
                )}
              </div>
            </JobDepthDrawer>
          )}

          {/* SECTION 6: PROGRESS & SIGN-OFFS (QUIET CONTEXTUAL AUTHORITY) */}
          <JobDepthDrawer
            title="Progress & Trade Sign-offs"
            summary={`${selectedProject?.progressPercent || 45}% complete · Ready for handover sign-off`}
            isOpen={expandedSection === 'progress'}
            onToggle={() => setExpandedSection(expandedSection === 'progress' ? null : 'progress')}
            icon={<CheckCircle2 className="w-4 h-4 text-ink-2" />}
          >
            <div className="space-y-4 pt-2">
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs font-semibold text-ink">
                  <span>Overall Execution</span>
                  <span>{selectedProject?.progressPercent || 45}%</span>
                </div>
                <div className="w-full h-2 bg-sunken rounded-full overflow-hidden">
                  <div
                    className="h-full bg-cobalt rounded-full transition-all duration-300"
                    style={{ width: `${selectedProject?.progressPercent || 45}%` }}
                  />
                </div>
              </div>

              {/* Milestone checklist */}
              <div className="space-y-2 text-xs">
                {(selectedProject?.milestones || []).map((m) => (
                  <div
                    key={m.id}
                    className="p-3 bg-raised rounded-lg border border-line flex items-center justify-between gap-3"
                  >
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className={`w-2 h-2 rounded-full ${m.completed ? 'bg-success' : 'bg-line-strong'}`} />
                        <span className="font-semibold text-ink">{m.title}</span>
                      </div>
                      {m.description && <p className="text-xs text-muted pl-4">{m.description}</p>}
                      {m.completed && m.inspectorName && (
                        <span className="text-xs text-success pl-4 block">
                          Signed by {m.inspectorName} on {m.completedAt}
                        </span>
                      )}
                    </div>

                    {/* Quiet Authority Signoff button */}
                    {activeMember.authority.canApproveMilestones || activeMember.authority.canSignPS3 ? (
                      <button
                        onClick={() => handleToggleMilestone(m.id)}
                        className={`min-h-[44px] shrink-0 cursor-pointer rounded-md px-3 py-1 text-xs font-semibold transition-colors md:min-h-[32px] ${
                          m.completed
                            ? 'bg-success-tint text-success'
                            : 'bg-cobalt text-white hover:bg-cobalt-hover'
                        }`}
                      >
                        {m.completed ? 'Signed ✓' : 'Sign Off'}
                      </button>
                    ) : (
                      <span className="text-xs text-muted font-medium">
                        {m.completed ? 'Completed' : 'Pending signoff'}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          </JobDepthDrawer>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 4. LOW-FRICTION QUICK CAPTURE MODAL / SHEET                   */}
      {/* ------------------------------------------------------------- */}
      {activeCaptureType && (
        <div className="fixed inset-0 bg-ink/40  z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in duration-150">
          <div className="bg-surface rounded-t-xl sm:rounded-xl max-w-lg w-full p-4 sm:p-5 space-y-4 shadow-overlay border border-line animate-in slide-in-from-bottom-4 duration-200">
            
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div className="flex items-center gap-2">
                {activeCaptureType === 'note' && <FileText className="w-4 h-4 text-ink-2" />}
                {activeCaptureType === 'photo' && <Camera className="w-4 h-4 text-ink-2" />}
                {activeCaptureType === 'measure' && <Ruler className="w-4 h-4 text-ink-2" />}
                {activeCaptureType === 'issue' && <AlertTriangle className="w-4 h-4 text-danger" />}
                {activeCaptureType === 'daily_log' && <Hammer className="w-4 h-4 text-ink-2" />}
                <h3 className="text-sm font-bold text-ink capitalize">
                  {activeCaptureType === 'daily_log' ? 'Work Done Today' : `Capture ${activeCaptureType}`}
                </h3>
              </div>
              <button onClick={() => setActiveCaptureType(null)} aria-label="Close capture sheet" className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* A. QUICK NOTE */}
            {activeCaptureType === 'note' && (
              <div className="space-y-3">
                <textarea
                  rows={4}
                  autoFocus
                  value={quickNoteText}
                  onChange={(e) => setQuickNoteText(e.target.value)}
                  placeholder="What's happening on site right now? (e.g. East parapet flashed, builder confirmed gutter fall...)"
                  className="w-full bg-raised border border-line rounded-md p-3 text-xs text-ink focus:outline-none focus:bg-surface focus:ring-1 focus:ring-brand"
                />
                <Button variant="primary" fullWidth onClick={handleSaveQuickNote}>
                  Save Note
                </Button>
              </div>
            )}

            {/* B. QUICK PHOTO */}
            {activeCaptureType === 'photo' && (
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-bold text-muted uppercase block mb-1">Caption / Detail</label>
                  <input
                    type="text"
                    value={photoCaption}
                    onChange={(e) => setPhotoCaption(e.target.value)}
                    placeholder="e.g. Valley gutter expansion lap check"
                    className="w-full bg-raised border border-line rounded-md p-2.5 text-xs text-ink"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-muted uppercase block mb-1">Photo URL or Camera Snap</label>
                  <input
                    type="text"
                    value={photoUrlInput}
                    onChange={(e) => setPhotoUrlInput(e.target.value)}
                    placeholder="https://... (or leave blank for demo photo)"
                    className="w-full bg-raised border border-line rounded-md p-2.5 text-xs text-ink"
                  />
                </div>
                <Button variant="primary" fullWidth onClick={handleSaveQuickPhoto}>
                  Save Photo
                </Button>
              </div>
            )}

            {/* C. QUICK MEASURE */}
            {activeCaptureType === 'measure' && (
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-bold text-muted uppercase block mb-1">Measure Name</label>
                  <input
                    type="text"
                    value={measureLabel}
                    onChange={(e) => setMeasureLabel(e.target.value)}
                    className="w-full bg-raised border border-line rounded-md p-2.5 text-xs text-ink"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-muted uppercase block mb-1">Length (lm)</label>
                    <input
                      type="number"
                      step="0.1"
                      value={measureValueLm}
                      onChange={(e) => setMeasureValueLm(parseFloat(e.target.value) || 0)}
                      className="w-full bg-raised border border-line rounded-md p-2 text-xs font-bold text-ink"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-muted uppercase block mb-1">Pitch (°)</label>
                    <input
                      type="number"
                      step="0.5"
                      value={measurePitchDeg}
                      onChange={(e) => setMeasurePitchDeg(parseFloat(e.target.value) || 0)}
                      className="w-full bg-raised border border-line rounded-md p-2 text-xs font-bold text-ink"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-muted uppercase block mb-1">Notes / Detail</label>
                  <input
                    type="text"
                    value={measureNotes}
                    onChange={(e) => setMeasureNotes(e.target.value)}
                    placeholder="e.g. Parapet safety hem required"
                    className="w-full bg-raised border border-line rounded-md p-2 text-xs text-ink"
                  />
                </div>

                <Button variant="primary" fullWidth onClick={handleSaveQuickMeasure}>
                  Save Measure
                </Button>
              </div>
            )}

            {/* D. QUICK ISSUE / BLOCKER */}
            {activeCaptureType === 'issue' && (
              <div className="space-y-3">
                <div>
                  <label className="text-xs font-bold text-muted uppercase block mb-1">What needs fixing?</label>
                  <input
                    type="text"
                    value={issueTitle}
                    onChange={(e) => setIssueTitle(e.target.value)}
                    placeholder="e.g. Builder needs to caulk valley backer board before we lay tray"
                    className="w-full bg-raised border border-line rounded-md p-2.5 text-xs text-ink"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-muted uppercase block mb-1">Roof Location</label>
                    <input
                      type="text"
                      value={issueLocation}
                      onChange={(e) => setIssueLocation(e.target.value)}
                      className="w-full bg-raised border border-line rounded-md p-2 text-xs"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-muted uppercase block mb-1">Assignee</label>
                    <select
                      value={issueAssignee}
                      onChange={(e) => setIssueAssignee(e.target.value)}
                      className="w-full bg-raised border border-line rounded-md p-2 text-xs"
                    >
                      {teamMembers.map(m => (
                        <option key={m.id} value={m.name}>{m.name.split(' ')[0]}</option>
                      ))}
                    </select>
                  </div>
                </div>

                <Button variant="primary" fullWidth onClick={handleSaveQuickIssue}>
                  Add to Fix List
                </Button>
              </div>
            )}

            {/* E. QUICK DAILY WORK LOG */}
            {activeCaptureType === 'daily_log' && (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-muted uppercase block mb-1">Trays Laid</label>
                    <input
                      type="number"
                      value={logTraysCount}
                      onChange={(e) => setLogTraysCount(parseInt(e.target.value) || 0)}
                      className="w-full bg-raised border border-line rounded-md p-2 text-xs font-bold text-ink"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-muted uppercase block mb-1">Linear Metres (lm)</label>
                    <input
                      type="number"
                      value={logLinearMetres}
                      onChange={(e) => setLogLinearMetres(parseInt(e.target.value) || 0)}
                      className="w-full bg-raised border border-line rounded-md p-2 text-xs font-bold text-ink"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-muted uppercase block mb-1">Seaming Progress (%)</label>
                    <input
                      type="number"
                      value={logSeamingPercent}
                      onChange={(e) => setLogSeamingPercent(parseInt(e.target.value) || 0)}
                      className="w-full bg-raised border border-line rounded-md p-2 text-xs"
                    />
                  </div>

                  <div>
                    <label className="text-xs font-bold text-muted uppercase block mb-1">Crew On Site</label>
                    <input
                      type="number"
                      value={logTradesmenCount}
                      onChange={(e) => setLogTradesmenCount(parseInt(e.target.value) || 1)}
                      className="w-full bg-raised border border-line rounded-md p-2 text-xs"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-muted uppercase block mb-1">Notes</label>
                  <textarea
                    rows={2}
                    value={logNotes}
                    onChange={(e) => setLogNotes(e.target.value)}
                    placeholder="Weather, delays, good progress notes..."
                    className="w-full bg-raised border border-line rounded-md p-2 text-xs"
                  />
                </div>

                <Button variant="primary" fullWidth onClick={handleSaveQuickDailyLog}>
                  Record Work Done
                </Button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 5. NEW MATERIAL ORDER MODAL (THE ROOFING STORE)               */}
      {/* ------------------------------------------------------------- */}
      {isNewOrderOpen && (
        <div className="fixed inset-0 bg-ink/40  z-50 flex items-center justify-center p-4">
          <div className="bg-surface rounded-xl max-w-md w-full p-4 sm:p-5 space-y-4 shadow-overlay border border-line">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div className="flex items-center gap-2">
                <ShoppingCart className="w-4 h-4 text-ink-2" />
                <h3 className="text-sm font-bold text-ink">Order from The Roofing Store</h3>
              </div>
              <button onClick={() => setIsNewOrderOpen(false)} aria-label="Close order sheet" className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="text-xs font-bold text-muted uppercase block mb-1">Branch</label>
                <select
                  value={orderSupplier}
                  onChange={(e) => setOrderSupplier(e.target.value as any)}
                  className="w-full bg-raised border border-line rounded-md p-2 text-xs text-ink"
                >
                  <option value="The Roofing Store (Albany)">The Roofing Store (Albany)</option>
                  <option value="The Roofing Store (East Tamaki)">The Roofing Store (East Tamaki)</option>
                  <option value="The Roofing Store (Highbrook)">The Roofing Store (Highbrook)</option>
                  <option value="The Roofing Store (Hamilton)">The Roofing Store (Hamilton)</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-muted uppercase block mb-1">Urgency</label>
                <select
                  value={orderUrgency}
                  onChange={(e) => setOrderUrgency(e.target.value as any)}
                  className="w-full bg-raised border border-line rounded-md p-2 text-xs text-ink"
                >
                  <option value="Urgent Same-Day HIAB">Urgent Same-Day HIAB</option>
                  <option value="Foreman Branch Collection">Foreman Branch Collection</option>
                  <option value="Standard Delivery">Standard Delivery</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-muted uppercase block mb-1">Material Needed</label>
                <input
                  type="text"
                  placeholder="e.g. Super Seam 38 stainless sliding clips (box of 250)"
                  value={orderItemDesc}
                  onChange={(e) => setOrderItemDesc(e.target.value)}
                  className="w-full bg-raised border border-line rounded-md p-2 text-xs text-ink"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-muted uppercase block mb-1">Quantity</label>
                  <input
                    type="number"
                    value={orderItemQty}
                    onChange={(e) => setOrderItemQty(parseFloat(e.target.value) || 1)}
                    className="w-full bg-raised border border-line rounded-md p-2 text-xs font-bold"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-muted uppercase block mb-1">Unit</label>
                  <input
                    type="text"
                    value={orderItemUnit}
                    onChange={(e) => setOrderItemUnit(e.target.value)}
                    className="w-full bg-raised border border-line rounded-md p-2 text-xs"
                  />
                </div>
              </div>

              <Button variant="primary" fullWidth onClick={handleSendMaterialOrder}>
                Save ready to send
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 6. PLAN ZOOM MODAL                                            */}
      {/* ------------------------------------------------------------- */}
      {selectedPlan && (
        <div className="fixed inset-0 bg-ink/70 z-50 flex items-center justify-center p-4">
          <div className="bg-surface rounded-xl max-w-3xl w-full max-h-[90vh] overflow-hidden flex flex-col shadow-overlay">
            <div className="flex items-center justify-between border-b border-line bg-surface p-3 text-xs text-ink">
              <span className="font-bold">{selectedPlan.sheetNumber} · {selectedPlan.title}</span>
              <button onClick={() => setSelectedPlan(null)} aria-label="Close plan" className="inline-flex h-11 w-11 cursor-pointer items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="flex-1 bg-sunken flex items-center justify-center p-2 overflow-auto">
              <img src={selectedPlan.fileUrl} alt={selectedPlan.title} className="max-h-[75vh] object-contain rounded" />
            </div>
          </div>
        </div>
      )}

      {/* ------------------------------------------------------------- */}
      {/* 7. TOAST NOTIFICATION                                         */}
      {/* ------------------------------------------------------------- */}
      {toastMessage && (
        <div className="fixed bottom-6 right-6 bg-surface text-ink px-4 py-2.5 rounded-lg shadow-overlay text-xs font-medium z-50 flex items-center gap-2 animate-in fade-in slide-in-from-bottom-2 duration-150">
          <div className="w-1.5 h-1.5 rounded-full bg-success" />
          <span>{toastMessage}</span>
        </div>
      )}
    </div>
  );
};

// -------------------------------------------------------------------
// HELPER COMPONENT: JOB DEPTH DRAWER (Progressive Disclosure)
// -------------------------------------------------------------------

interface JobDepthDrawerProps {
  title: string;
  summary: string;
  isOpen: boolean;
  onToggle: () => void;
  icon: React.ReactNode;
  children: React.ReactNode;
}

const JobDepthDrawer: React.FC<JobDepthDrawerProps> = ({
  title,
  summary,
  isOpen,
  onToggle,
  icon,
  children
}) => (
  <div className="bg-surface rounded-lg border border-line  overflow-hidden transition-all">
    <button
      onClick={onToggle}
      className="w-full p-4 flex items-center justify-between text-left hover:bg-raised/70 transition-colors cursor-pointer"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-8 h-8 rounded-md bg-sunken flex items-center justify-center shrink-0">
          {icon}
        </div>
        <div className="truncate">
          <span className="text-xs font-bold text-ink block">{title}</span>
          <span className="text-xs text-muted truncate block">{summary}</span>
        </div>
      </div>

      <div className="text-muted pl-2">
        {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
      </div>
    </button>

    {isOpen && (
      <div className="px-4 pb-4 pt-1 border-t border-line">
        {children}
      </div>
    )}
  </div>
);
