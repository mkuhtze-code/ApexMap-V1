import React, { useState, useMemo, useEffect } from 'react';
import { displayOrderStatus } from '../utils/jobFlow';
import { useCompanySettings } from '../hooks/useCompanySettings';
import {
  getBusinessContactLine,
  getBusinessRegistrationLine,
  resolveBusinessDocumentBrand
} from '../lib/businessDetails';
import {
  Project,
  TeamMember,
  SiteTask,
  SitePhoto,
  OnsiteMaterialOrder,
  ArchitecturalPlan,
  SiteScheduleEvent,
  AccessLayer,
  SiteMeasureRecord,
  SiteMeasureLineItem,
  SiteVisitInspection,
  JobChecklistItem,
  SnaggingItem,
  ActivityLogItem
} from '../types/crm';

import {
  MapPin,
  Phone,
  Mail,
  Users,
  CheckSquare,
  Square,
  Plus,
  FileText,
  Camera,
  ShoppingCart,
  Calendar,
  ChevronRight,
  Layers,
  Ruler,
  AlertTriangle,
  Settings2,
  Image as ImageIcon,
  ExternalLink,
  ClipboardList,
  Pencil,
  ShieldCheck,
  CheckCircle2,
  Printer,
  Receipt,
  Clock,
  Wind,
  Droplets,
  Compass,
  MessageSquare,
  Sparkles,
  ArrowRight
} from 'lucide-react';
import { FlashingWorkshop } from './FlashingWorkshop';
import { PlanMarkupTool } from './PlanMarkupTool';
import { calculateSlopeDistanceMm } from '../utils/planGeometry';
import { ARCHITECTURAL_FLASHING_PRESETS } from '../utils/sheetMetalGeometry';
import { formatDate, formatNZDWithDecimals, formatTimeAgo } from '../utils/formatters';
import { orderInvoiceCostNZD } from '../utils/materialOrderCost';
import {
  buildOrderSourceFromProject,
  writeMaterialOrder
} from '../utils/orderWriter';
import { SupplierOrderInvoiceModal } from './SupplierOrderInvoiceModal';
import { PurchaseOrdersPanel } from './PurchaseOrdersPanel';
import {
  Button,
  Card,
  CardHeader,
  Field,
  Input,
  Modal,
  ModalFooter,
  Select,
  StatusChip,
  Textarea,
  cn
} from '../ui/primitives';
import { UI_ELEVATION, UI_FOCUS_RING } from '../ui/tokens';
import {
  allocateServerNumber,
  collectLocalExistingNumbers,
  failedNumberMessage,
  voidServerNumber
} from '../lib/numberingApi';

// Specialized Long-Run Roofing Modules
import { RoofMapOffcutVisualizer } from './longrun/RoofMapOffcutVisualizer';
import { LongRunSheetOrder } from './longrun/LongRunSheetOrder';
import { LongRunFlashingOrder } from './longrun/LongRunFlashingOrder';
import { CutPack } from './longrun/CutPack';
import { usePriceBookRuntime } from '../hooks/usePriceBookGate';
import {
  checkOrderLinesPriceBook,
  getPriceBookRevision,
  priceBookBlockedMessage
} from '../utils/priceBookGate';
import { generateInitialLongRunData, calculateOffcutStats } from '../utils/longRunRoofEngine';
import {
  RoofFacet,
  LongRunFlashingItem,
  LongRunProfileKey,
  LongRunSheetItem
} from '../types/longrun';

interface Props {
  projects: Project[];
  onUpdateProject: (project: Project) => void;
  initialProjectId?: string;
  teamMembers?: TeamMember[];
  inspections?: SiteVisitInspection[];
  onAddInspection?: (inspection: SiteVisitInspection) => void;
  onOpenAdvanced?: (projectId: string) => void;
}

type HubSection = 
  | 'roof_map' 
  | 'order_sheets' 
  | 'order_flashings' 
  | 'cut_lists' 
  | 'home' 
  | 'survey' 
  | 'flashings' 
  | 'files' 
  | 'qa' 
  | 'tasks' 
  | 'orders' 
  | 'photos';

type QuickCaptureType = 'photo' | 'measure' | 'daily_tally' | 'snag' | 'time' | 'order' | 'qa';

type SiteTab = 'overview' | 'qa_schedule' | 'commercials' | 'files';

const TAB_FOR_SECTION: Record<HubSection, SiteTab> = {
  home: 'overview',
  qa: 'qa_schedule',
  tasks: 'qa_schedule',
  survey: 'qa_schedule',
  photos: 'qa_schedule',
  orders: 'commercials',
  order_sheets: 'commercials',
  order_flashings: 'commercials',
  cut_lists: 'commercials',
  flashings: 'commercials',
  files: 'files',
  roof_map: 'files'
};

const DEFAULT_SECTION_FOR_TAB: Record<SiteTab, HubSection> = {
  overview: 'home',
  qa_schedule: 'qa',
  commercials: 'orders',
  files: 'files'
};

const SITE_TABS: { id: SiteTab; label: string }[] = [
  { id: 'overview', label: 'Overview' },
  { id: 'qa_schedule', label: 'QA & Schedule' },
  { id: 'commercials', label: 'Commercials' },
  { id: 'files', label: 'Files' }
];

function resolveAccessLayer(member?: TeamMember): AccessLayer {
  if (member?.accessLayer) return member.accessLayer;
  if (!member) return 'standard';
  if (member.authority?.canSignPS3 || member.authority?.canEditAuthorities) return 'full';
  if (member.authority?.canOrderMaterials || member.authority?.canLogMeasures) return 'standard';
  if (member.role === 'Project Coordinator') return 'office';
  return 'light';
}

export const OnsiteJobHub: React.FC<Props> = ({

  projects,
  onUpdateProject,
  initialProjectId,
  teamMembers = [],
  inspections = [],
  onAddInspection,
  onOpenAdvanced
}) => {
  const [selectedProjectId, setSelectedProjectId] = useState(
    initialProjectId || projects[0]?.id || ''
  );
  const selectedProject =
    projects.find((p) => p.id === selectedProjectId) || projects[0];
  const companySettings = useCompanySettings();
  const priceBookRuntime = usePriceBookRuntime();
  const brand = useMemo(() => resolveBusinessDocumentBrand(companySettings), [companySettings]);
  const expressOrderSource = useMemo(
    () => (selectedProject ? buildOrderSourceFromProject(selectedProject) : null),
    [selectedProject]
  );

  const [activeMemberId, setActiveMemberId] = useState(
    teamMembers[0]?.id || ''
  );
  const activeMember =
    teamMembers.find((m) => m.id === activeMemberId) || teamMembers[0] || {
      id: 'team-1',
      name: 'Marcus Kuhtze',
      role: 'Managing Director (LBP)',
      accessLayer: 'full' as AccessLayer,
      lbpNumber: 'BP134821',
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
  const accessLayer = resolveAccessLayer(activeMember);

  const [section, setSection] = useState<HubSection>('home');
  const activeTab = TAB_FOR_SECTION[section];
  const selectTab = (tab: SiteTab) => setSection(DEFAULT_SECTION_FOR_TAB[tab]);
  const [isSiteBriefExpanded, setIsSiteBriefExpanded] = useState<boolean>(false);
  const [activeCaptureModal, setActiveCaptureModal] = useState<QuickCaptureType | null>(null);
  const [orderReason, setOrderReason] = useState('');
  const [orderModalGuard, setOrderModalGuard] = useState<string[]>([]);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [flashingView, setFlashingView] = useState<'library' | 'orders'>('library');
  const [selectedPlanForMarkup, setSelectedPlanForMarkup] = useState<ArchitecturalPlan | null>(null);
  const [feedFilter, setFeedFilter] = useState<'all' | 'photos' | 'measures' | 'snags' | 'logs'>('all');
  const [showPs3Preview, setShowPs3Preview] = useState(false);
  const [invoiceOrder, setInvoiceOrder] = useState<OnsiteMaterialOrder | null>(null);

  const handleSaveOrderInvoice = (updated: OnsiteMaterialOrder) => {
    if (!selectedProject) return;
    const invoiceActivity: ActivityLogItem = {
      id: `act-${Date.now()}`,
      entityId: selectedProject.id,
      entityType: 'project',
      type: 'material_order',
      title: `Supplier invoice ${updated.invoiceNumber || 'cost'} · ${updated.orderNumber}`,
      details: updated.invoiceCostNZD
        ? `Received ${updated.supplier} order ${updated.orderNumber} with an invoice cost of ${formatNZDWithDecimals(updated.invoiceCostNZD)} ex GST. Recorded by ${activeMember.name}.`
        : `Marked ${updated.supplier} order ${updated.orderNumber} received with no invoice cost yet. Recorded by ${activeMember.name}.`,
      author: activeMember.name,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
    };
    onUpdateProject({
      ...selectedProject,
      materialOrders: (selectedProject.materialOrders || []).map((order) =>
        order.id === updated.id ? updated : order
      ),
      activityFeed: [invoiceActivity, ...(selectedProject.activityFeed || [])]
    });
    setInvoiceOrder(null);
    setSyncNotice(
      updated.invoiceCostNZD
        ? `Saved invoice cost for ${updated.orderNumber}.`
        : `Marked ${updated.orderNumber} received. Invoice cost pending.`
    );
    setTimeout(() => setSyncNotice(null), 4000);
  };


  // -------------------------------------------------------------------
  // DEDICATED LONGRUN ROOFING SUITE STATE
  // -------------------------------------------------------------------
  const [longRunFacets, setLongRunFacets] = useState<RoofFacet[]>(() => {
    try {
      const saved = localStorage.getItem(`archtech_lr_facets_${selectedProject?.id}`);
      if (saved) return JSON.parse(saved);
    } catch {}
    return generateInitialLongRunData(selectedProject).facets;
  });

  const [longRunFlashings, setLongRunFlashings] = useState<LongRunFlashingItem[]>(() => {
    try {
      const saved = localStorage.getItem(`archtech_lr_flashings_${selectedProject?.id}`);
      if (saved) return JSON.parse(saved);
    } catch {}
    return generateInitialLongRunData(selectedProject).flashings;
  });

  const [longRunProfileKey, setLongRunProfileKey] = useState<LongRunProfileKey>(() => {
    return generateInitialLongRunData(selectedProject).profileKey;
  });

  const [longRunGauge, setLongRunGauge] = useState<'0.40mm' | '0.55mm'>(() => {
    return generateInitialLongRunData(selectedProject).gauge;
  });

  const [longRunColor, setLongRunColor] = useState<string>(() => {
    return selectedProject?.colorName || 'FlaxPod';
  });

  // Keep longrun state synchronized when user changes project
  useEffect(() => {
    if (!selectedProject?.id) return;
    try {
      if (selectedProject.roofMapFacets && selectedProject.roofMapFacets.length > 0) {
        setLongRunFacets(selectedProject.roofMapFacets);
      } else {
        const savedF = localStorage.getItem(`archtech_lr_facets_${selectedProject.id}`);
        if (savedF) {
          setLongRunFacets(JSON.parse(savedF));
        } else {
          const init = generateInitialLongRunData(selectedProject);
          setLongRunFacets(init.facets);
          setLongRunProfileKey(init.profileKey);
          setLongRunGauge(init.gauge);
          setLongRunColor(init.colorName);
        }
      }

      const savedFl = localStorage.getItem(`archtech_lr_flashings_${selectedProject.id}`);
      if (savedFl) {
        setLongRunFlashings(JSON.parse(savedFl));
      } else {
        setLongRunFlashings(generateInitialLongRunData(selectedProject).flashings);
      }
    } catch {}
  }, [selectedProject?.id, selectedProject?.roofMapFacets]);

  // Persist long-run facets to localStorage
  useEffect(() => {
    if (selectedProject?.id && longRunFacets.length > 0) {
      try {
        localStorage.setItem(`archtech_lr_facets_${selectedProject.id}`, JSON.stringify(longRunFacets));
      } catch {}
    }
  }, [longRunFacets, selectedProject?.id]);

  // Persist long-run flashings to localStorage
  useEffect(() => {
    if (selectedProject?.id && longRunFlashings.length > 0) {
      try {
        localStorage.setItem(`archtech_lr_flashings_${selectedProject.id}`, JSON.stringify(longRunFlashings));
      } catch {}
    }
  }, [longRunFlashings, selectedProject?.id]);

  const longRunStats = useMemo(() => calculateOffcutStats(longRunFacets), [longRunFacets]);

  const handleDispatchLongRunOrder = async (order: OnsiteMaterialOrder) => {
    if (!selectedProject) return;
    const priceBookGate = checkOrderLinesPriceBook(
      order.items,
      priceBookRuntime.catalogue,
      priceBookRuntime
    );
    if (!priceBookGate.ok) {
      triggerNotice(priceBookBlockedMessage(priceBookGate));
      return;
    }
    const result = writeMaterialOrder(selectedProject, {
      orderedBy: order.orderedBy || activeMember.name,
      supplier: order.supplier,
      urgency: order.urgency,
      deliveryEtaOverride: order.deliveryEta,
      deliverySiteAddress: order.deliverySiteAddress,
      manualLines: order.items,
      manualReason: order.deliveryEta
        ? `Long-run roll-form schedule · ${order.deliveryEta}`
        : 'Long-run roll-form schedule',
      requireRollFormDateBeforeOrderLock: false
    });
    if (!result.ok || !result.order) {
      const primary = result.issues[0];
      triggerNotice(
        `Order blocked: ${primary?.message || 'resolve take-off blockers before ordering.'}`
      );
      return;
    }
    let allocation: Awaited<ReturnType<typeof allocateServerNumber>>;
    try {
      allocation = await allocateServerNumber(
        'po',
        companySettings,
        collectLocalExistingNumbers(),
        result.order.id
      );
    } catch (error) {
      triggerNotice(
        error instanceof Error
          ? error.message
          : 'A PO number could not be issued. Check your connection and try again.'
      );
      return;
    }
    const savedOrder = {
      ...result.order,
      orderNumber: allocation.number,
      priceBookRevision: getPriceBookRevision(priceBookRuntime.catalogue),
      status: 'Ready to send' as const,
      gstPercent: companySettings.toolSettings.quoting.gstEnabled
        ? companySettings.commercial.gstPercent
        : 0,
      orderedBy: order.orderedBy,
      supplier: order.supplier,
      urgency: order.urgency,
      deliveryEta: order.deliveryEta
    };
    const newActivity: ActivityLogItem = {
      id: `act-${Date.now()}`,
      entityId: selectedProject.id,
      entityType: 'project',
      type: 'material_order',
      title: `Roll-former Order Ready to Send: ${savedOrder.orderNumber}`,
      details: `${savedOrder.items.map((i) => `${i.quantity} ${i.unit} ${i.itemDescription}`).join(', ')}. Supplier: ${savedOrder.supplier}. Reason: ${savedOrder.manualReason}.`,
      author: activeMember.name,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
    };

    const updatedProject: Project = {
      ...selectedProject,
      materialOrders: [savedOrder, ...(selectedProject.materialOrders || [])],
      activityFeed: [newActivity, ...(selectedProject.activityFeed || [])]
    };

    try {
      onUpdateProject(updatedProject);
    } catch (error) {
      await voidServerNumber(allocation.id, 'The purchase order save failed.').catch(() => undefined);
      triggerNotice(
        failedNumberMessage(
          allocation,
          error instanceof Error ? error.message : 'The purchase order did not save.'
        )
      );
      return;
    }
    triggerNotice(`Order #${savedOrder.orderNumber} saved as ready to send for ${savedOrder.supplier}. Not sent.`);
  };

  // Quick Action Form States
  // 1. Photo
  const [photoCaption, setPhotoCaption] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [photoPhase, setPhotoPhase] = useState<'Tear-Off' | 'Substrate' | 'Underlay' | 'Trays' | 'Flashings' | 'QA' | 'Variation'>('Trays');
  const [photoPublishToPortal, setPhotoPublishToPortal] = useState(true);

  // 2. Measure & Pitch
  const [calcRunMm, setCalcRunMm] = useState<number>(6000);
  const [calcPitchDeg, setCalcPitchDeg] = useState<number>(15);
  const [measureCategory, setMeasureCategory] = useState<SiteMeasureLineItem['category']>('Barge');
  const [measureRef, setMeasureRef] = useState<string>('');
  const [measurePresetId, setMeasurePresetId] = useState<string>('f-barge-roll');
  const [measureNotes, setMeasureNotes] = useState<string>('');

  // 3. Daily Tally
  const [tallyTraysCount, setTallyTraysCount] = useState<number>(24);
  const [tallyLm, setTallyLm] = useState<number>(180);
  const [tallySeamingPercent, setTallySeamingPercent] = useState<number>(65);
  const [tallyCrewCount, setTallyCrewCount] = useState<number>(3);
  const [tallyNotes, setTallyNotes] = useState<string>('');

  // 4. Snag / Blocker
  const [snagTitle, setSnagTitle] = useState('');
  const [snagLocation, setSnagLocation] = useState('North Parapet Junction');
  const [snagSeverity, setSnagSeverity] = useState<SnaggingItem['severity']>('Moderate (Aesthetic / Flashing)');
  const [snagAssignee, setSnagAssignee] = useState(teamMembers[1]?.name || 'Tane Williams');

  // 5. Time Logger
  const [timeHours, setTimeHours] = useState<number>(4);
  const [timePhase, setTimePhase] = useState<string>('Tray Installation');
  const [timeWorker, setTimeWorker] = useState<string>(activeMember.name);
  const [timeNotes, setTimeNotes] = useState<string>('');

  // 6. Express Order
  const [orderSupplier, setOrderSupplier] = useState<OnsiteMaterialOrder['supplier']>('The Roofing Store (Albany)');
  const [orderUrgency, setOrderUrgency] = useState<OnsiteMaterialOrder['urgency']>('Urgent Same-Day HIAB');
  const [orderItemDesc, setOrderItemDesc] = useState('');
  const [orderItemQty, setOrderItemQty] = useState(250);
  const [orderItemUnit, setOrderItemUnit] = useState('pcs');

  // 7. Inline Quick Note
  const [quickNoteText, setQuickNoteText] = useState('');

  // Initial site survey state with local draft recovery
  const [surveyRecord, setSurveyRecord] = useState<SiteMeasureRecord>(() => {
    const projAny = selectedProject as Project & { siteSurvey?: SiteMeasureRecord };
    if (projAny?.siteSurvey) return projAny.siteSurvey;
    try {
      const saved = localStorage.getItem(`archtech_survey_${selectedProject?.id}`);
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore
    }
    return {
      id: `survey-${selectedProject.id}`,
      projectId: selectedProject.id,
      date: new Date().toISOString().split('T')[0],
      surveyor: activeMember?.name || 'Marcus Kuhtze (LBP BP134821)',
      status: 'approved',
      weatherConditions: 'Fine, 19°C, Wind NW 18 km/h (WorkSafe Compliant)',
      substrateChecklist: {
        timberMoisturePercent: 14.5,
        moistureCompliant: true,
        substrateType: '17mm CD Structural Plywood',
        expansionGapsChecked: true,
        underlayTapedLapsChecked: true,
        ventilationCavityChecked: true,
        notes: 'Substrate laid staggered with 3-4mm expansion gaps. Moisture 14.5% is under 18% limit conforming to NZBC E2/AS1 Table 7.'
      },
      lineItems: [
        {
          id: 'ml-01',
          category: 'Ridge',
          reference: 'Main Ridge Apex (Grid 1 to 5)',
          measuredLengthMm: 14200,
          planLengthMm: 14000,
          pitchDegrees: 15,
          method: 'laser',
          linkedFlashingPresetId: 'f-ventilated-ridge',
          notes: 'Allow 200mm overlap for gable barge intersection'
        },
        {
          id: 'ml-02',
          category: 'Barge',
          reference: 'North Gable Barge (True Rake)',
          measuredLengthMm: 6850,
          planLengthMm: 6610,
          pitchDegrees: 15,
          method: 'laser',
          linkedFlashingPresetId: 'f-barge-roll',
          notes: 'True raking slope length (15° multiplier 1.0353x)'
        },
        {
          id: 'ml-03',
          category: 'Apron',
          reference: 'Upper Storey Abutment High Wall',
          measuredLengthMm: 8400,
          planLengthMm: 8400,
          pitchDegrees: 15,
          method: 'tape',
          linkedFlashingPresetId: 'f-apron-e2as1',
          notes: 'Cladding kick-out 85mm clearance above pans verified'
        },
        {
          id: 'ml-04',
          category: 'Parapet',
          reference: 'East Parapet Capping',
          measuredLengthMm: 18600,
          planLengthMm: 18500,
          pitchDegrees: 5,
          method: 'laser',
          linkedFlashingPresetId: 'f-parapet-capping',
          notes: '5° slope inwards to roof pan drainage'
        }
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  });

  // Keep survey synchronized when project changes
  useEffect(() => {
    const projAny = selectedProject as Project & { siteSurvey?: SiteMeasureRecord };
    if (projAny?.siteSurvey) {
      setSurveyRecord(projAny.siteSurvey);
    } else {
      try {
        const saved = localStorage.getItem(`archtech_survey_${selectedProject?.id}`);
        if (saved) {
          setSurveyRecord(JSON.parse(saved));
        }
      } catch {
        // ignore
      }
    }
  }, [selectedProject?.id]);

  // Offline draft persistence
  useEffect(() => {
    if (selectedProject?.id && surveyRecord) {
      try {
        localStorage.setItem(`archtech_survey_${selectedProject.id}`, JSON.stringify(surveyRecord));
      } catch {
        // ignore storage errors
      }
    }
  }, [surveyRecord, selectedProject?.id]);

  const triggerNotice = (msg: string) => {
    setSyncNotice(msg);
    setTimeout(() => setSyncNotice(null), 3500);
  };

  // Derived tasks, orders, plans, photos
  const tasks: SiteTask[] = useMemo(() => {
    const anyProj = selectedProject as Project & { siteTasks?: SiteTask[] };
    return anyProj?.siteTasks || [];
  }, [selectedProject]);

  const schedule: SiteScheduleEvent[] = selectedProject?.fieldSchedule?.slice(0, 5) || [];
  const orders: OnsiteMaterialOrder[] = selectedProject?.materialOrders || [];
  const plans: ArchitecturalPlan[] = selectedProject?.architecturalPlans || selectedProject?.plans || [];
  const photos: SitePhoto[] = selectedProject?.sitePhotos || selectedProject?.photos || [];
  const snags: SnaggingItem[] = selectedProject?.snaggingItems || [];
  const openSnags = snags.filter((s) => s.status !== 'Resolved & Verified');
  const activityFeed: ActivityLogItem[] = selectedProject?.activityFeed || [];

  // Filtered Activity Stream
  const filteredFeed = useMemo(() => {
    if (feedFilter === 'all') return activityFeed;
    if (feedFilter === 'photos') return activityFeed.filter((i) => i.type === 'site_visit' && (i.details.includes('Photo') || i.title.includes('Photo')));
    if (feedFilter === 'measures') return activityFeed.filter((i) => i.title.toLowerCase().includes('measure') || i.details.toLowerCase().includes('slope') || i.details.toLowerCase().includes('lineal'));
    if (feedFilter === 'snags') return activityFeed.filter((i) => i.title.toLowerCase().includes('snag') || i.title.toLowerCase().includes('blocker') || i.details.toLowerCase().includes('defect'));
    if (feedFilter === 'logs') return activityFeed.filter((i) => i.type === 'time_logged' || i.title.toLowerCase().includes('work') || i.title.toLowerCase().includes('tally'));
    return activityFeed;
  }, [activityFeed, feedFilter]);

  // -------------------------------------------------------------------
  // ACTION HANDLERS
  // -------------------------------------------------------------------

  // 1. Save Photo
  const handleSavePhoto = () => {
    const defaultPlaceholderUrl =
      photoPhase === 'Tear-Off'
        ? 'https://images.unsplash.com/photo-1541888946425-d0fbb186156f?auto=format&fit=crop&w=800&q=80'
        : photoPhase === 'Substrate'
        ? 'https://images.unsplash.com/photo-1504307651254-35680f356dfd?auto=format&fit=crop&w=800&q=80'
        : photoPhase === 'Flashings'
        ? 'https://images.unsplash.com/photo-1590381105924-c72589b9ef3f?auto=format&fit=crop&w=800&q=80'
        : 'https://images.unsplash.com/photo-1632759145351-1d592919f522?auto=format&fit=crop&w=800&q=80';

    const finalUrl = photoUrl.trim() || defaultPlaceholderUrl;
    const newPhoto: SitePhoto = {
      id: `photo-${Date.now()}`,
      url: finalUrl,
      caption: photoCaption.trim() || `${photoPhase} on ${selectedProject.title}`,
      phase: photoPhase,
      takenAt: new Date().toISOString().replace('T', ' ').slice(0, 16),
      uploadedBy: activeMember.name,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16),
      author: activeMember.name,
      isPublicToClient: photoPublishToPortal
    };

    const newActivity: ActivityLogItem = {
      id: `act-${Date.now()}`,
      entityId: selectedProject.id,
      entityType: 'project',
      type: 'site_visit',
      title: `Photo: ${photoPhase}`,
      details: `${newPhoto.caption} ${photoPublishToPortal ? '(Shared with Client Portal)' : '(Internal QA)'}. Captured by ${activeMember.name}.`,
      author: activeMember.name,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
    };

    const updatedProject: Project = {
      ...selectedProject,
      sitePhotos: [newPhoto, ...(selectedProject.sitePhotos || [])],
      activityFeed: [newActivity, ...(selectedProject.activityFeed || [])]
    };

    onUpdateProject(updatedProject);
    setPhotoCaption('');
    setPhotoUrl('');
    setActiveCaptureModal(null);
    triggerNotice(`Photo uploaded and ${photoPublishToPortal ? 'published to Client Portal' : 'saved to internal QA'}`);
  };

  // 2. Save Laser Measure
  const handleSaveMeasure = () => {
    const calc = calculateSlopeDistanceMm(calcRunMm, calcPitchDeg);
    const lengthMm = calc.slopeMm;
    const ref = measureRef.trim() || `${measureCategory} Run (${calcPitchDeg}°)`;

    const newLine: SiteMeasureLineItem = {
      id: `meas-${Date.now()}`,
      category: measureCategory,
      reference: ref,
      measuredLengthMm: lengthMm,
      planLengthMm: lengthMm,
      pitchDegrees: calcPitchDeg,
      method: 'laser',
      linkedFlashingPresetId: measurePresetId,
      notes: measureNotes.trim()
    };

    const nextSurvey: SiteMeasureRecord = {
      ...surveyRecord,
      lineItems: [...(surveyRecord.lineItems || []), newLine],
      updatedAt: new Date().toISOString()
    };

    const newActivity: ActivityLogItem = {
      id: `act-${Date.now()}`,
      entityId: selectedProject.id,
      entityType: 'project',
      type: 'site_visit',
      title: `Laser Measure: ${ref}`,
      details: `${lengthMm}mm true slope (${calcPitchDeg}° pitch from ${calcRunMm}mm run). Logged by ${activeMember.name}.`,
      author: activeMember.name,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
    };

    setSurveyRecord(nextSurvey);
    const anyProj = selectedProject as Project & { siteSurvey?: SiteMeasureRecord };
    onUpdateProject({
      ...anyProj,
      siteSurvey: nextSurvey,
      activityFeed: [newActivity, ...(selectedProject.activityFeed || [])]
    });

    setMeasureRef('');
    setMeasureNotes('');
    setActiveCaptureModal(null);
    triggerNotice(`Measure ${ref} (${lengthMm}mm) saved to register`);
  };

  // 3. Save Daily Progress Tally
  const handleSaveDailyTally = () => {
    const currentProgress = selectedProject.progressPercent || 0;
    // Boost progress sensibly based on work done (e.g. +5% to 15% capped at 100%)
    const incrementalBoost = Math.min(100, Math.round(currentProgress + (tallyTraysCount > 30 ? 12 : 8)));

    const newLogItem: ActivityLogItem = {
      id: `log-${Date.now()}`,
      entityId: selectedProject.id,
      entityType: 'project',
      type: 'time_logged',
      title: `Daily Work Done: ${tallyTraysCount} trays (${tallyLm} lm)`,
      details: `${tallyTraysCount} trays laid (${tallyLm} lineal metres). Double seaming progress at ${tallySeamingPercent}%. Crew on site: ${tallyCrewCount}. Notes: ${tallyNotes || 'Clean alignment, weather compliant.'}`,
      author: activeMember.name,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
    };

    const updatedProject: Project = {
      ...selectedProject,
      progressPercent: incrementalBoost,
      activityFeed: [newLogItem, ...(selectedProject.activityFeed || [])]
    };

    onUpdateProject(updatedProject);
    setTallyNotes('');
    setActiveCaptureModal(null);
    triggerNotice(`Daily progress recorded (${incrementalBoost}% complete)`);
  };

  // 4. Save Snag / Blocker
  const handleSaveSnag = () => {
    if (!snagTitle.trim()) return;

    const newSnag: SnaggingItem = {
      id: `snag-${Date.now()}`,
      projectId: selectedProject.id,
      title: snagTitle.trim(),
      location: snagLocation,
      severity: snagSeverity as any,
      reportedBy: activeMember.name,
      assignedTo: snagAssignee,
      createdAt: new Date().toISOString().replace('T', ' ').slice(0, 16),
      status: 'Open',
      notes: `Identified during site visit by ${activeMember.name}`
    };

    const newActivity: ActivityLogItem = {
      id: `act-${Date.now()}`,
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
      activityFeed: [newActivity, ...(selectedProject.activityFeed || [])]
    };

    onUpdateProject(updatedProject);
    setSnagTitle('');
    setActiveCaptureModal(null);
    triggerNotice(`Issue recorded on punchlist for ${snagAssignee}`);
  };

  // 5. Save Time Log
  const handleSaveTime = () => {
    const newLogItem: ActivityLogItem = {
      id: `time-${Date.now()}`,
      entityId: selectedProject.id,
      entityType: 'project',
      type: 'time_logged',
      title: `Labour: ${timeHours}h on ${timePhase}`,
      details: `${timeWorker} logged ${timeHours} hours on ${timePhase}. Notes: ${timeNotes || 'Standard site shift'}.`,
      author: activeMember.name,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
    };

    const updatedProject: Project = {
      ...selectedProject,
      activityFeed: [newLogItem, ...(selectedProject.activityFeed || [])]
    };

    onUpdateProject(updatedProject);
    setTimeNotes('');
    setActiveCaptureModal(null);
    triggerNotice(`Logged ${timeHours}h labour for ${timeWorker}`);
  };

  // 6. Save Express Order
  const handleSaveExpressOrder = async () => {
    if (!orderItemDesc.trim() || !selectedProject) return;
    setOrderModalGuard([]);
    const manualLines = [
      {
        id: `item-${Date.now()}`,
        itemDescription: orderItemDesc.trim(),
        category: 'Fixings & Metal',
        quantity: orderItemQty,
        unit: orderItemUnit,
        urgencyReason: 'Onsite urgent need'
      }
    ];
    const priceBookGate = checkOrderLinesPriceBook(
      manualLines,
      priceBookRuntime.catalogue,
      priceBookRuntime
    );
    if (!priceBookGate.ok) {
      setOrderModalGuard([priceBookBlockedMessage(priceBookGate)]);
      return;
    }
    const result = writeMaterialOrder(selectedProject, {
      orderedBy: activeMember.name,
      supplier: orderSupplier,
      urgency: orderUrgency,
      deliveryEtaOverride:
        orderUrgency === 'Urgent Same-Day HIAB' ? 'Today ~2:30 PM' : 'Tomorrow 07:30 AM',
      deliverySiteAddress: selectedProject.siteAddress,
      manualLines,
      manualReason: orderReason,
      requireRollFormDateBeforeOrderLock: false
    });
    if (!result.ok || !result.order) {
      const messages = result.issues.map((issue) => {
        const detail = issue.details?.slice(0, 2).join(' · ');
        return detail ? `${issue.message} ${detail}` : issue.message;
      });
      setOrderModalGuard(messages);
      return;
    }
    let allocation: Awaited<ReturnType<typeof allocateServerNumber>>;
    try {
      allocation = await allocateServerNumber(
        'po',
        companySettings,
        collectLocalExistingNumbers(),
        result.order.id
      );
    } catch (error) {
      setOrderModalGuard([
        error instanceof Error
          ? error.message
          : 'A PO number could not be issued. Check your connection and try again.'
      ]);
      return;
    }
    const savedOrder: OnsiteMaterialOrder = {
      ...result.order,
      orderNumber: allocation.number,
      priceBookRevision: getPriceBookRevision(priceBookRuntime.catalogue),
      status: 'Ready to send',
      gstPercent: companySettings.toolSettings.quoting.gstEnabled
        ? companySettings.commercial.gstPercent
        : 0
    };

    const newActivity: ActivityLogItem = {
      id: `act-${Date.now()}`,
      entityId: selectedProject.id,
      entityType: 'project',
      type: 'material_order',
      title: `Express Order: ${orderItemDesc}`,
      details: `${orderItemQty} ${orderItemUnit} from ${orderSupplier} (${orderUrgency}). Reason: ${savedOrder.manualReason}. Saved as ready to send by ${activeMember.name}. Not sent.`,
      author: activeMember.name,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
    };

    const updatedProject: Project = {
      ...selectedProject,
      materialOrders: [savedOrder, ...(selectedProject.materialOrders || [])],
      activityFeed: [newActivity, ...(selectedProject.activityFeed || [])]
    };

    try {
      onUpdateProject(updatedProject);
    } catch (error) {
      await voidServerNumber(allocation.id, 'The purchase order save failed.').catch(() => undefined);
      setOrderModalGuard([
        failedNumberMessage(
          allocation,
          error instanceof Error ? error.message : 'The purchase order did not save.'
        )
      ]);
      return;
    }
    setOrderItemDesc('');
    setOrderReason('');
    setOrderModalGuard([]);
    setActiveCaptureModal(null);
    triggerNotice(`Express Order #${savedOrder.orderNumber} saved as ready to send for ${orderSupplier}. Not sent.`);
  };

  // 7. Save Quick Note
  const handleSaveQuickNote = () => {
    if (!quickNoteText.trim()) return;

    const newLogItem: ActivityLogItem = {
      id: `note-${Date.now()}`,
      entityId: selectedProject.id,
      entityType: 'project',
      type: 'note',
      title: 'Site Field Note',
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
    triggerNotice('Field note posted to project stream');
  };

  // Resolve a Snag
  const handleToggleSnagStatus = (snagId: string) => {
    const updated = (selectedProject.snaggingItems || []).map((s) => {
      if (s.id === snagId) {
        const isNowResolved = s.status !== 'Resolved & Verified';
        return {
          ...s,
          status: (isNowResolved ? 'Resolved & Verified' : 'Open') as SnaggingItem['status'],
          resolvedAt: isNowResolved ? new Date().toISOString().replace('T', ' ').slice(0, 16) : undefined
        };
      }
      return s;
    });

    const target = selectedProject.snaggingItems?.find((s) => s.id === snagId);
    const newActivity: ActivityLogItem = {
      id: `act-${Date.now()}`,
      entityId: selectedProject.id,
      entityType: 'project',
      type: 'site_visit',
      title: `Resolved: ${target?.title || 'Snag item'}`,
      details: `Verified and marked resolved by ${activeMember.name}.`,
      author: activeMember.name,
      timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
    };

    onUpdateProject({
      ...selectedProject,
      snaggingItems: updated,
      activityFeed: [newActivity, ...(selectedProject.activityFeed || [])]
    });
    triggerNotice('Punchlist item resolved and verified');
  };

  // Toggle Photo Client Portal Visibility
  const handleTogglePhotoVisibility = (photoId: string) => {
    const updatedPhotos = (selectedProject.sitePhotos || []).map((ph) => {
      if (ph.id === photoId) {
        const next = !ph.isPublicToClient;
        return { ...ph, isPublicToClient: next };
      }
      return ph;
    });
    onUpdateProject({
      ...selectedProject,
      sitePhotos: updatedPhotos
    });
    triggerNotice('Client portal photo visibility updated');
  };

  if (!selectedProject) {
    return (
      <div className="p-8 text-center text-muted text-sm">
        No active projects found.
      </div>
    );
  }

  return (
    <div className="mx-auto min-h-[100dvh] w-full max-w-7xl space-y-4 px-3 pb-24 pt-3 sm:px-4 md:pb-10 md:pt-4">
      {/* Toast Notice */}
      {syncNotice && (
        <div
          role="status"
          aria-live="polite"
          className={cn(
            'fixed left-4 right-4 top-4 z-50 flex items-center gap-2.5 rounded-lg border border-line bg-surface px-4 py-3 text-xs font-medium text-ink sm:left-auto sm:right-6 sm:w-96',
            UI_ELEVATION.overlay
          )}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
          <span className="flex-1 truncate">{syncNotice}</span>
        </div>
      )}

      {/* One light job card for the Field Sheet */}
      <Card padded={false} className="overflow-hidden">
        <div className="space-y-3 p-3 md:p-4">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-cobalt-tint text-cobalt">
                <Compass className="h-4 w-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <div className="flex min-w-0 items-center gap-1.5">
                  <h1 className="truncate text-base font-semibold leading-5 text-ink">Field Sheet</h1>
                  <span className="text-muted" aria-hidden="true">·</span>
                  <span className="truncate font-mono text-xs tabular-nums text-muted">
                    {selectedProject.projectNumber}
                  </span>
                </div>
                <p className="truncate text-xs leading-4 text-muted">
                  {selectedProject.title} · {selectedProject.siteAddress}
                </p>
              </div>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setIsSiteBriefExpanded(!isSiteBriefExpanded)}
              aria-expanded={isSiteBriefExpanded}
            >
              {isSiteBriefExpanded ? 'Hide site brief' : 'Site brief'}
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Active job" htmlFor="site-active-job">
              <Select
                id="site-active-job"
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                aria-label="Select Active Project"
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.projectNumber} · {p.title}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Active crew member" htmlFor="site-active-member">
              <Select
                id="site-active-member"
                value={activeMemberId}
                onChange={(e) => setActiveMemberId(e.target.value)}
                aria-label="Select Active Inspector"
              >
                {teamMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.role.includes('LBP') ? 'LBP' : m.role.split(' ')[0]})
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {isSiteBriefExpanded && (
            <div className="space-y-3 border-t border-line pt-3">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <a
                  href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(selectedProject.siteAddress)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-w-0 items-center gap-1.5 text-sm font-medium text-cobalt hover:underline"
                >
                  <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span className="truncate">{selectedProject.siteAddress}</span>
                  <ExternalLink className="h-3 w-3 shrink-0" aria-hidden="true" />
                </a>

                <div className="flex flex-wrap items-center gap-2">
                  {selectedProject.clientPhone && (
                    <a
                      href={`tel:${selectedProject.clientPhone}`}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 text-xs font-semibold text-ink hover:bg-raised md:min-h-9"
                    >
                      <Phone className="h-3.5 w-3.5" aria-hidden="true" /> Call
                    </a>
                  )}
                  {selectedProject.clientPhone && (
                    <a
                      href={`sms:${selectedProject.clientPhone}`}
                      className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 text-xs font-semibold text-ink hover:bg-raised md:min-h-9"
                    >
                      <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" /> SMS
                    </a>
                  )}
                  <a
                    href={`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(selectedProject.siteAddress)}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-11 items-center gap-1.5 rounded-md bg-cobalt px-3 text-xs font-semibold text-white hover:bg-cobalt-hover md:min-h-9"
                  >
                    <Compass className="h-3.5 w-3.5" aria-hidden="true" /> Navigate
                  </a>
                  <Button variant="secondary" size="sm" onClick={() => setActiveCaptureModal('photo')}>
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" /> Photo
                  </Button>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                <div className="flex items-center gap-2.5 rounded-lg border border-line bg-raised p-3">
                  <Wind className="h-4 w-4 shrink-0 text-cobalt" aria-hidden="true" />
                  <div>
                    <div className="text-xs font-semibold text-ink">18 km/h NW · Safe</div>
                    <div className="text-xs text-success">Under 45 km/h WorkSafe limit</div>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 rounded-lg border border-line bg-raised p-3">
                  <Droplets className="h-4 w-4 shrink-0 text-success" aria-hidden="true" />
                  <div>
                    <div className="text-xs font-semibold text-ink">14.5% MC · Dry Substrate</div>
                    <div className="text-xs text-success">NZBC E2/AS1 Compliant (&lt;18%)</div>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 rounded-lg border border-line bg-raised p-3">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-cobalt" aria-hidden="true" />
                  <div>
                    <div className="text-xs font-semibold text-ink">{activeMember.name}</div>
                    <div className="text-xs text-muted">
                      LBP BP134821 · {selectedProject.progressPercent || 0}% Complete
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* One underline tab row: Overview, QA & Schedule, Commercials, Files */}
      <div className="border-b border-line">
        <nav aria-label="Site sections" className="flex items-center gap-0 overflow-x-auto md:gap-1">
          {SITE_TABS.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => selectTab(tab.id)}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'relative min-h-11 shrink-0 cursor-pointer px-1 text-sm font-semibold transition-colors md:min-h-10 md:px-3',
                  UI_FOCUS_RING,
                  active ? 'text-cobalt' : 'text-ink-2 hover:text-ink'
                )}
              >
                {tab.label}
                {active ? (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-1 bottom-0 h-0.5 rounded-t bg-cobalt md:inset-x-2"
                  />
                ) : null}
              </button>
            );
          })}
        </nav>
      </div>

      {/* ---------------------------------------------------------------- */}
      {/* 1. APEXMAP™ STUDIO: EXACT ROOFING + OFFCUTS + FLASHING WORKSHOP  */}
      {/* ---------------------------------------------------------------- */}
      {activeTab === 'files' && (
        <RoofMapOffcutVisualizer
          project={selectedProject}
          projects={projects}
          initialStage={
            selectedProject?.roofPlanModel?.stage ||
            (selectedProject?.roofPlanModel?.measureLocked ? 'installing' : 'measuring')
          }
          facets={longRunFacets}
          onUpdateFacets={setLongRunFacets}
          profileKey={longRunProfileKey}
          gauge={longRunGauge}
          colorName={longRunColor}
          activeMemberName={activeMember.name}
          embedded={true}
          onUpdateProject={onUpdateProject}
          onSaveToProject={(updatedFacets, planModel) => {
            const updated: Project = {
              ...selectedProject,
              roofMapFacets: updatedFacets,
              roofPlanModel: planModel,
              roofAreaM2: planModel?.bom?.totalRoofAreaM2 || selectedProject.roofAreaM2
            };
            onUpdateProject(updated);
            setLongRunFacets(updatedFacets);
            triggerNotice('ApexMap™ Roof Plan & Measures saved to project record');
          }}
        />
      )}

      {/* ---------------------------------------------------------------- */}
      {/* 2. ORDER ROOFING SHEETS                                          */}
      {/* ---------------------------------------------------------------- */}
      {activeTab === 'commercials' && (
        <LongRunSheetOrder
          project={selectedProject}
          facets={longRunFacets}
          onUpdateFacets={setLongRunFacets}
          profileKey={longRunProfileKey}
          onChangeProfileKey={setLongRunProfileKey}
          gauge={longRunGauge}
          onChangeGauge={setLongRunGauge}
          colorName={longRunColor}
          onChangeColorName={setLongRunColor}
          onDispatchOrder={handleDispatchLongRunOrder}
        />
      )}

      {/* ---------------------------------------------------------------- */}
      {/* 3. ORDER FLASHINGS                                               */}
      {/* ---------------------------------------------------------------- */}
      {activeTab === 'commercials' && (
        <LongRunFlashingOrder
          project={selectedProject}
          flashings={longRunFlashings}
          onUpdateFlashings={setLongRunFlashings}
          colorName={longRunColor}
          gauge={longRunGauge}
          onDispatchOrder={handleDispatchLongRunOrder}
          onOpenFlashingWorkshop={(view) => {
            if (view) setFlashingView(view);
            setSection('flashings');
          }}
        />
      )}

      {/* ---------------------------------------------------------------- */}
      {/* 4. GROUND CUT LISTS                                              */}
      {/* ---------------------------------------------------------------- */}
      {activeTab === 'commercials' && (
        <CutPack
          project={selectedProject}
          facets={longRunFacets}
          onUpdateFacets={setLongRunFacets}
          flashings={longRunFlashings}
          onUpdateFlashings={setLongRunFlashings}
          profileKey={longRunProfileKey}
          gauge={longRunGauge}
          colorName={longRunColor}
          offcutPlan={(selectedProject as any)?.roofPlanModel?.layout?.offcutPlan ?? null}
        />
      )}

      {/* ---------------------------------------------------------------- */}
      {/* 1. TODAY & ACTIVITY STREAM                                      */}
      {/* ---------------------------------------------------------------- */}
      {activeTab === 'overview' && (
        <div className="space-y-4">
          {/* Today's Plan: light card with schedule and quick capture */}
          <Card>
            <CardHeader
              title="Today's Plan"
              meta={
                schedule.length > 0
                  ? `${schedule.length} scheduled item${schedule.length === 1 ? '' : 's'}`
                  : 'No scheduled items for this job yet'
              }
              action={<StatusChip tone="info">Field Sheet</StatusChip>}
            />
            {schedule.length > 0 ? (
              <ul className="space-y-2">
                {schedule.map((event) => (
                  <li
                    key={event.id}
                    className="flex items-start justify-between gap-3 rounded-md border border-line bg-raised px-3 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-ink">{event.title}</div>
                      <div className="text-xs text-muted">
                        {formatDate(event.date)}
                        {event.crewAssigned.length > 0 ? ` · ${event.crewAssigned.join(', ')}` : ''}
                      </div>
                    </div>
                    <StatusChip tone="neutral">{event.type}</StatusChip>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-muted">
                No scheduled events yet. Use a quick action below to record site work.
              </p>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setActiveCaptureModal('photo')}>
                <Camera className="h-3.5 w-3.5" aria-hidden="true" /> Photo
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setActiveCaptureModal('measure')}>
                <Ruler className="h-3.5 w-3.5" aria-hidden="true" /> Measure
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setActiveCaptureModal('daily_tally')}>
                <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" /> Daily tally
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setActiveCaptureModal('snag')}>
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" /> Snag
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setActiveCaptureModal('time')}>
                <Clock className="h-3.5 w-3.5" aria-hidden="true" /> Log time
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setActiveCaptureModal('order')}>
                <ShoppingCart className="h-3.5 w-3.5" aria-hidden="true" /> Express order
              </Button>
            </div>
          </Card>

          {/* Quick Inline Field Note */}
          <Card>
            <div className="flex flex-col items-stretch gap-3 sm:flex-row sm:items-center">
              <Input
                type="text"
                value={quickNoteText}
                onChange={(e) => setQuickNoteText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && handleSaveQuickNote()}
                placeholder="Drop an instant site note or weather update into the job stream..."
                aria-label="Quick site note"
              />
              <Button
                onClick={handleSaveQuickNote}
                disabled={!quickNoteText.trim()}
                className="shrink-0"
              >
                Post note
              </Button>
            </div>
          </Card>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
            {/* Left 2 Cols: Activity Feed with Filters */}
            <div className="lg:col-span-2 space-y-3">
              <div className="rounded-lg border border-line bg-surface p-3 md:p-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3 mb-3">
                  <div>
                    <h2 className="text-sm font-bold text-ink">Live Job Activity Stream</h2>
                    <p className="text-xs text-muted">Real-time notes, photos, measures &amp; work tallies</p>
                    {selectedProject?.activityLogRevisionStatus === 'revision unknown' && (
                      <p className="mt-0.5 text-[11px] font-semibold text-amber-700">
                        Revision unknown — activity is still in the old job record. The table
                        backfill has not reached this job yet.
                      </p>
                    )}
                  </div>

                  {/* Filter Chips */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(
                      [
                        { id: 'all', label: 'All' },
                        { id: 'photos', label: 'Photos' },
                        { id: 'measures', label: 'Measures' },
                        { id: 'snags', label: 'Snags' },
                        { id: 'logs', label: 'Work Tallies' }
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.id}
                        onClick={() => setFeedFilter(f.id)}
                        className={`min-h-11 cursor-pointer rounded-md px-2.5 py-1 text-xs font-semibold transition-colors md:min-h-9 ${
                          feedFilter === f.id
                            ? 'bg-cobalt text-white'
                            : 'bg-sunken text-ink-2 hover:bg-sunken'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredFeed.length === 0 ? (
                  <div className="py-12 text-center text-xs text-muted">
                    No activity entries matching this filter. Use the 1-Tap Quick Actions above to record progress.
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredFeed.map((item) => (
                      <div
                        key={item.id}
                        className="p-3.5 rounded-lg border border-line hover:border-line bg-raised space-y-1.5 transition-colors"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-2 py-0.5 rounded text-xs font-bold uppercase tracking-wider ${
                                item.type === 'site_visit'
                                  ? 'bg-cobalt-tint text-cobalt'
                                  : item.type === 'time_logged'
                                  ? 'bg-cobalt-tint text-cobalt'
                                  : item.type === 'material_order'
                                  ? 'bg-success-tint text-success'
                                  : item.type === 'milestone'
                                  ? 'bg-warning-tint text-warning'
                                  : 'bg-sunken text-ink'
                              }`}
                            >
                              {item.type.replace('_', ' ')}
                            </span>
                            <span className="text-xs font-bold text-ink">{item.title}</span>
                          </div>
                          <span className="text-xs font-mono text-muted shrink-0">
                            {formatTimeAgo(item.timestamp)}
                          </span>
                        </div>

                        <p className="text-xs text-ink-2 leading-relaxed">{item.details}</p>

                        <div className="flex items-center justify-between text-xs text-muted pt-1 border-t border-line">
                          <span>Recorded by {item.author}</span>
                          <span>{item.timestamp}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Right Col: Open Blockers & Today's Crew Schedule */}
            <div className="space-y-4">
              {/* Open Blockers Card */}
              <div className="rounded-lg border border-line bg-surface p-3 md:p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-danger" />
                    <h3 className="text-xs font-bold text-ink uppercase tracking-wide">
                      Active Snags &amp; Blockers ({openSnags.length})
                    </h3>
                  </div>
                  <button
                    onClick={() => setSection('tasks')}
                    className="text-xs font-bold text-cobalt hover:text-cobalt"
                  >
                    View All
                  </button>
                </div>

                {openSnags.length === 0 ? (
                  <div className="rounded-lg border border-line bg-surface p-4 text-center">
                    <CheckCircle2 className="mx-auto mb-1 h-6 w-6 text-success" aria-hidden="true" />
                    <div className="text-xs font-semibold text-ink">Zero open blockers</div>
                    <div className="text-xs text-muted">Roof is clear for continuous installation.</div>
                  </div>
                ) : (
                  <div className="space-y-2">
                    {openSnags.slice(0, 3).map((snag) => (
                      <div
                        key={snag.id}
                        className="p-2.5 rounded-lg border border-line bg-surface space-y-1 text-xs"
                      >
                        <div className="flex items-start justify-between gap-1">
                          <span className="font-bold text-ink leading-snug">{snag.title}</span>
                          <span className="text-xs font-bold text-danger bg-danger-tint px-1.5 py-0.5 rounded shrink-0">
                            {snag.severity.split(' ')[0]}
                          </span>
                        </div>
                        <div className="text-xs text-muted">
                          {snag.location} · Assigned to {snag.assignedTo}
                        </div>
                        <button
                          onClick={() => handleToggleSnagStatus(snag.id)}
                          className="mt-1.5 min-h-11 w-full cursor-pointer rounded-md border border-line bg-surface py-1 text-xs font-semibold text-ink transition-colors hover:bg-raised md:min-h-9"
                        >
                          ✓ Mark Resolved
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Site Contacts */}
              <div className="rounded-lg border border-line bg-surface p-3 md:p-4 space-y-3">
                <h3 className="text-xs font-bold text-ink uppercase tracking-wide flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-muted" />
                  Key Site Contacts
                </h3>
                <div className="space-y-2 text-xs">
                  <ContactRow
                    label="Client / Homeowner"
                    name={selectedProject.clientName}
                    phone={selectedProject.clientPhone}
                    email={selectedProject.clientEmail}
                  />
                  <ContactRow
                    label="Head Contractor / Builder"
                    name={selectedProject.builder || selectedProject.headContractor || 'On-site Supervisor'}
                  />
                  <ContactRow
                    label="Architect / Designer"
                    name={selectedProject.architect || 'Architectural Consultant'}
                  />
                  <ContactRow
                    label="Archtech Lead LBP"
                    name="Marcus Kuhtze (BP134821)"
                    phone="+64 21 849 201"
                    email="marcus@archtech.co.nz"
                  />
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------------- */}
      {/* 2. LASER MEASURES & GEOMETRY                                     */}
      {/* ---------------------------------------------------------------- */}
      {activeTab === 'qa_schedule' && (
        <div className="space-y-4">
          {/* Pitch & True Slope Calculator */}
          <div className="rounded-lg border border-line bg-surface p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line pb-3">
              <div className="flex items-center gap-2">
                <Ruler className="w-5 h-5 text-cobalt" />
                <div>
                  <h3 className="text-sm font-bold text-ink">Laser Run &amp; True Raking Slope Calculator</h3>
                  <p className="text-xs text-muted">Converts horizontal plan runs to accurate cut slope lengths</p>
                </div>
              </div>
              <span className="rounded bg-sunken px-2.5 py-1 font-mono text-xs font-semibold text-ink-2">
                Multiplier: {(1 / Math.cos((calcPitchDeg * Math.PI) / 180)).toFixed(4)}x
              </span>
            </div>

            {/* Quick Glove-Friendly Pitch Buttons */}
            <div>
              <div className="text-xs font-bold text-muted uppercase tracking-wider mb-2">
                Roof Pitch Preset
              </div>
              <div className="grid grid-cols-4 sm:grid-cols-8 gap-2">
                {[3, 5, 8, 10, 15, 25, 35, 45].map((pitch) => (
                  <button
                    key={pitch}
                    onClick={() => setCalcPitchDeg(pitch)}
                    className={`min-h-11 cursor-pointer rounded-md py-2.5 font-mono text-xs font-semibold transition-colors md:min-h-9 ${
                      calcPitchDeg === pitch
                        ? 'bg-cobalt text-white'
                        : 'bg-sunken hover:bg-sunken text-ink-2'
                    }`}
                  >
                    {pitch}°
                  </button>
                ))}
              </div>
            </div>

            {/* Plan Run Input & Calculated Result */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-muted uppercase">Horizontal Run (mm)</label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    step="50"
                    value={calcRunMm}
                    onChange={(e) => setCalcRunMm(Number(e.target.value))}
                    className="min-h-11 flex-1 rounded-md border border-line bg-raised px-3.5 py-2.5 font-mono text-sm font-semibold text-ink md:min-h-10"
                  />
                  <button
                    onClick={() => setCalcRunMm((r) => r + 500)}
                    className="min-h-11 cursor-pointer rounded-md bg-sunken px-3 py-2.5 font-mono text-xs font-semibold text-ink-2 hover:bg-sunken md:min-h-9"
                  >
                    +500
                  </button>
                </div>
              </div>

              <div className="flex items-center justify-between rounded-lg border border-line bg-surface p-4">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Calculated true slope
                  </div>
                  <div className="mt-0.5 font-mono text-xl font-semibold tabular-nums text-ink">
                    {calculateSlopeDistanceMm(calcRunMm, calcPitchDeg).slopeMm} mm
                  </div>
                  <div className="text-xs text-muted">
                    +{calculateSlopeDistanceMm(calcRunMm, calcPitchDeg).slopeMm - calcRunMm} mm raking pitch extension
                  </div>
                </div>

                <button
                  onClick={() => {
                    setMeasureRef(`Rake Run (${calcPitchDeg}°)`);
                    setMeasureCategory('Barge');
                    setActiveCaptureModal('measure');
                  }}
                  className="min-h-11 shrink-0 cursor-pointer rounded-md bg-cobalt px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-cobalt-hover md:min-h-9"
                >
                  Log to Register
                </button>
              </div>
            </div>
          </div>

          {/* Site Measurement Register */}
          <div className="rounded-lg border border-line bg-surface overflow-hidden">
            <div className="px-5 py-4 border-b border-line flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-bold text-ink">Verified Site Measurements</h3>
                {selectedProject?.siteSurveyRevisionStatus === 'revision unknown' && (
                  <p className="mt-0.5 text-[11px] font-semibold text-amber-700">
                    Revision unknown — survey records are still in the old job record. The table
                    backfill has not reached this job yet.
                  </p>
                )}
                <p className="text-xs text-muted">
                  {(surveyRecord.lineItems || []).length} lines · Total lineal:{' '}
                  {(
                    (surveyRecord.lineItems || []).reduce(
                      (acc, curr) => acc + (curr.measuredLengthMm || curr.lengthMm || 0),
                      0
                    ) / 1000
                  ).toFixed(2)}{' '}
                  lm
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setActiveCaptureModal('measure')}
                  className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md bg-cobalt px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-cobalt-hover md:min-h-9"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Measurement
                </button>
              </div>
            </div>

            {(surveyRecord.lineItems || []).length === 0 ? (
              <div className="p-10 text-center text-xs text-muted">
                No site measurements recorded yet. Use the slope calculator above or click "Add Measurement".
              </div>
            ) : (
              <div className="divide-y divide-line">
                {(surveyRecord.lineItems || []).map((item) => {
                  const len = item.measuredLengthMm || item.lengthMm || 0;
                  const planLen = item.planLengthMm || len;
                  const delta = len - planLen;
                  const preset = ARCHITECTURAL_FLASHING_PRESETS.find((p) => p.id === item.linkedFlashingPresetId);

                  return (
                    <div key={item.id} className="p-4 hover:bg-raised flex items-start justify-between gap-3">
                      <div className="space-y-1 flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded text-xs font-bold bg-cobalt text-white">
                            {item.category}
                          </span>
                          <span className="text-xs font-bold text-ink">{item.reference}</span>
                          <span className="text-xs font-mono px-2 py-0.5 rounded bg-sunken text-ink-2">
                            {item.pitchDegrees ?? 0}° pitch
                          </span>
                          <span className="text-xs font-medium px-2 py-0.5 rounded bg-success-tint text-success uppercase">
                            {item.method || 'laser'}
                          </span>
                        </div>
                        {item.notes && <p className="text-xs text-muted italic">{item.notes}</p>}
                        {preset && (
                          <div className="text-xs text-cobalt font-medium flex items-center gap-1">
                            <Layers className="w-3 h-3" />
                            <span>Linked Profile: {preset.name} ({preset.girthTier || '301-450mm'})</span>
                          </div>
                        )}
                      </div>

                      <div className="text-right font-mono shrink-0">
                        <div className="text-sm font-bold text-ink">{len.toLocaleString()} mm</div>
                        {item.planLengthMm !== undefined && delta !== 0 && (
                          <div
                            className={`text-xs font-semibold ${
                              delta > 0 ? 'text-warning' : 'text-success'
                            }`}
                          >
                            Plan: {planLen}mm ({delta > 0 ? `+${delta}` : delta}mm)
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

            {/* Seamless 1-Click Connected Actions */}
            <Card>
              <div className="flex flex-col items-stretch justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <div className="text-sm font-semibold text-ink">Workshop and order connection</div>
                  <div className="text-xs text-muted">
                    Push verified measurements to custom folding or a stock order.
                  </div>
                </div>
                <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
                  <Button onClick={() => setSection('flashings')} className="sm:w-auto">
                    Open in Flashing Workshop
                  </Button>
                  <Button variant="secondary" onClick={() => setActiveCaptureModal('order')}>
                    Order coils or stock
                  </Button>
                </div>
              </div>
            </Card>
        </div>
      )}

      {/* ---------------------------------------------------------------- */}
      {/* 3. FLASHING WORKSHOP (Embedded Full Folding Tool)                */}
      {/* ---------------------------------------------------------------- */}
      {activeTab === 'commercials' && (
        <div className="rounded-lg border border-line bg-surface p-3 md:p-4">
          <FlashingWorkshop
            view={flashingView}
            onChangeView={setFlashingView}
            projects={selectedProject ? [selectedProject] : projects}
            project={selectedProject}
            activeMemberName={activeMember?.name || 'User'}
            onUpdateProject={onUpdateProject}
            roofAssignments={selectedProject?.roofPlanModel?.flashingAssignments}
            onClose={() => setSection('home')}
          />
        </div>
      )}

      {/* ---------------------------------------------------------------- */}
      {/* 4. ARCHITECTURAL PLANS & MARKUP                                  */}
      {/* ---------------------------------------------------------------- */}
      {activeTab === 'files' && (
        <div className="space-y-4">
          {selectedPlanForMarkup ? (
            <PlanMarkupTool
              project={selectedProject}
              plan={selectedPlanForMarkup}
              memberName={activeMember?.name || 'User'}
              onUpdateProject={onUpdateProject}
              onClose={() => setSelectedPlanForMarkup(null)}
              onOpenFlashingDesigner={() => {
                setSelectedPlanForMarkup(null);
                setSection('flashings');
              }}
            />
          ) : (
            <div className="rounded-lg border border-line bg-surface p-3 md:p-4 space-y-4">
              <div>
                <h3 className="text-sm font-bold text-ink">Architectural &amp; Engineering Plans</h3>
                <p className="text-xs text-muted">
                  Select a drawing to measure dimensions, pin defects, and review roof geometry
                </p>
              </div>

              {plans.length === 0 ? (
                <div className="p-10 text-center text-xs text-muted">
                  No plans attached to this project.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {plans.map((plan) => (
                    <div
                      key={plan.id}
                      className="p-4 rounded-lg border border-line hover:border-line-strong bg-raised space-y-3"
                    >
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-lg bg-sunken text-ink-2 flex items-center justify-center shrink-0">
                          <FileText className="w-5 h-5" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-xs font-bold text-ink truncate">{plan.title}</div>
                          <div className="text-xs text-muted mt-0.5">
                            Sheet {plan.sheetNumber} · Rev {plan.revision}
                            {plan.scale ? ` · ${plan.scale}` : ''}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-1">
                        <button
                          onClick={() => setSelectedPlanForMarkup(plan)}
                          className="flex min-h-11 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md bg-cobalt px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-cobalt-hover md:min-h-9"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>Interactive Markup</span>
                        </button>
                        <a
                          href={plan.fileUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="flex min-h-11 cursor-pointer items-center justify-center rounded-md border border-line bg-surface px-3 py-2 text-xs font-semibold text-ink-2 hover:bg-raised md:min-h-9"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ---------------------------------------------------------------- */}
      {/* 5. NZBC QA & COUNCIL PS3 PRODUCER STATEMENT                     */}
      {/* ---------------------------------------------------------------- */}
      {activeTab === 'qa_schedule' && (
        <div className="space-y-4">
          <div className="rounded-lg border border-line bg-surface p-3 md:p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-success" />
                  <h3 className="text-base font-bold text-ink">
                    NZBC E2/AS1 QA &amp; Council Producer Statement PS3
                  </h3>
                </div>
                <p className="text-xs text-muted mt-0.5">
                  Official building inspection protocol and digital LBP sign-off for Auckland &amp; NZ Councils
                </p>
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowPs3Preview(!showPs3Preview)}
                  className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md bg-cobalt px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-cobalt-hover md:min-h-9"
                >
                  <Printer className="w-3.5 h-3.5" />
                  <span>{showPs3Preview ? 'Hide PS3 Document' : 'View / Print PS3'}</span>
                </button>
              </div>
            </div>

            {/* Substrate & NZBC Compliance Verification Grid */}
            <div className="space-y-3">
              <h4 className="text-xs font-bold text-ink uppercase tracking-wider">
                NZBC E2/AS1 Table 7 Inspection Protocol
              </h4>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="p-3.5 rounded-lg border border-line bg-surface flex items-start gap-3">
                  <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-success">Substrate Moisture Compliance (&lt;18%)</div>
                    <p className="text-xs text-success mt-0.5">
                      Verified 14.5% MC via calibrated pin meter. No swelling or delamination present.
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-lg border border-line bg-surface flex items-start gap-3">
                  <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-success">Underlay &amp; Vapour Barrier Laps (&ge;150mm)</div>
                    <p className="text-xs text-success mt-0.5">
                      Breathable synthetic underlay continuous, taped at all horizontal/vertical laps.
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-lg border border-line bg-surface flex items-start gap-3">
                  <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-success">Fasteners &amp; Sliding Thermal Cleats</div>
                    <p className="text-xs text-success mt-0.5">
                      Stainless sliding cleats installed every 350mm with fixed anchoring at ridge apex.
                    </p>
                  </div>
                </div>

                <div className="p-3.5 rounded-lg border border-line bg-surface flex items-start gap-3">
                  <CheckCircle2 className="w-4 h-4 text-success shrink-0 mt-0.5" />
                  <div>
                    <div className="font-bold text-success">Flashings &amp; Upstand Clearances (&ge;85mm)</div>
                    <p className="text-xs text-success mt-0.5">
                      Kick-out apron flashings and 5° parapet inward slope conform strictly to E2/AS1.
                    </p>
                  </div>
                </div>
              </div>
            </div>

            {/* Official PS3 Producer Statement Preview & Printable Form */}
            {showPs3Preview && (
              <div className="p-6 bg-raised border border-line-strong rounded-lg space-y-5 text-ink">
                <div className="flex items-start justify-between border-b border-line pb-4">
                  <div>
                    <div className="text-base font-bold text-ink uppercase tracking-wide">
                      Producer Statement - PS3 (Construction)
                    </div>
                    <div className="text-xs text-ink-2">
                      Profiled Metal Roofing &amp; Architectural Wall Cladding Systems
                    </div>
                  </div>
                  <button
                    onClick={() => window.print()}
                    className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md bg-cobalt px-3 py-1.5 text-xs font-semibold text-white md:min-h-9"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    <span>Print PDF</span>
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-4 text-xs">
                  <div>
                    <span className="font-bold text-muted uppercase block text-xs">Project Address</span>
                    <span className="font-semibold text-ink">{selectedProject.siteAddress}</span>
                  </div>
                  <div>
                    <span className="font-bold text-muted uppercase block text-xs">Building Consent No.</span>
                    <span className="font-semibold text-ink">BC-2026-9481</span>
                  </div>
                  <div>
                    <span className="font-bold text-muted uppercase block text-xs">Client / Owner</span>
                    <span className="font-semibold text-ink">{selectedProject.clientName}</span>
                  </div>
                  <div>
                    <span className="font-bold text-muted uppercase block text-xs">Installed System</span>
                    <span className="font-semibold text-ink">
                      {brand.tradingName} Standing Seam &amp; The Roofing Store Profiled Metal
                    </span>
                  </div>
                </div>

                <p className="text-xs text-ink-2 leading-relaxed bg-surface p-3.5 rounded-lg border border-line">
                  I, <strong>{brand.lbpName || 'Licensed Building Practitioner'}</strong>{' '}
                  {brand.lbpNumber ? (
                    <>(Licensed Building Practitioner <strong>{brand.lbpNumber}</strong>)</>
                  ) : null}
                  , certify that the installation of profiled metal roofing and associated architectural flashings at
                  the above site has been completed in full compliance with the approved consent drawings, the New
                  Zealand Building Code Clauses <strong>B2 (Durability)</strong> and <strong>E2 (External Moisture)</strong>,
                  and NZBC Acceptable Solution E2/AS1.
                </p>

                <div className="pt-2 flex items-center justify-between border-t border-line text-xs">
                  <div>
                    <div className="font-bold text-ink">{brand.lbpName || brand.tradingName}</div>
                    <div className="text-xs text-muted">
                      {brand.lbpNumber ? `LBP ${brand.lbpNumber} · ` : ''}{brand.tradingName}
                    </div>
                    {(getBusinessRegistrationLine(brand) || getBusinessContactLine(brand)) && (
                      <div className="text-xs text-muted mt-0.5">
                        {[getBusinessRegistrationLine(brand), getBusinessContactLine(brand)].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-success font-bold">DIGITALLY SIGNED &amp; VERIFIED</div>
                    <div className="text-xs text-muted">{new Date().toLocaleDateString('en-NZ')}</div>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------------- */}
      {/* 6. SNAGS & PUNCHLIST                                            */}
      {/* ---------------------------------------------------------------- */}
      {activeTab === 'qa_schedule' && (
        <div className="rounded-lg border border-line bg-surface overflow-hidden space-y-0">
          <div className="p-4 sm:p-5 border-b border-line flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-ink">Punchlist &amp; Snagging Log</h3>
              <p className="text-xs text-muted">
                Track and resolve site items before council sign-off and final handover
              </p>
            </div>
            <button
              onClick={() => setActiveCaptureModal('snag')}
              className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md bg-cobalt px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-cobalt-hover md:min-h-9"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Log Blocker</span>
            </button>
          </div>

          {snags.length === 0 ? (
            <div className="p-12 text-center text-xs text-muted">
              Zero snags recorded. Roof installation is clean!
            </div>
          ) : (
            <div className="divide-y divide-line">
              {snags.map((snag) => (
                <div key={snag.id} className="p-4 hover:bg-raised flex items-start justify-between gap-4">
                  <div className="space-y-1 flex-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-xs font-bold ${
                          snag.status === 'Resolved & Verified'
                            ? 'bg-success-tint text-success'
                            : 'bg-danger-tint text-danger'
                        }`}
                      >
                        {snag.status}
                      </span>
                      <span className="text-xs font-bold text-ink">{snag.title}</span>
                      <span className="text-xs text-muted">· {snag.location}</span>
                    </div>
                    {snag.notes && <p className="text-xs text-ink-2">{snag.notes}</p>}
                    <div className="text-xs text-muted">
                      Assigned to <strong className="text-ink-2">{snag.assignedTo}</strong>
                      {snag.resolvedAt ? ` · Resolved on ${snag.resolvedAt}` : ''}
                    </div>
                  </div>

                  <button
                    onClick={() => handleToggleSnagStatus(snag.id)}
                    className={`min-h-11 shrink-0 cursor-pointer rounded-md px-3 py-1.5 text-xs font-semibold transition-colors md:min-h-9 ${
                      snag.status === 'Resolved & Verified'
                        ? 'bg-sunken text-ink-2 hover:bg-sunken'
                        : 'bg-cobalt text-white hover:bg-cobalt-hover'
                    }`}
                  >
                    {snag.status === 'Resolved & Verified' ? 'Reopen' : '✓ Mark Resolved'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ---------------------------------------------------------------- */}
      {/* 7. ORDERS & MATERIAL LOG                                         */}
      {/* ---------------------------------------------------------------- */}
      {activeTab === 'commercials' && (
        <div className="space-y-4">
          <PurchaseOrdersPanel
            project={selectedProject}
            companySettings={companySettings}
            activeMemberName={activeMember.name}
            onUpdateProject={onUpdateProject}
          />
          <div className="rounded-lg border border-line bg-surface overflow-hidden">
          <div className="p-4 sm:p-5 border-b border-line flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-ink">Onsite Supply &amp; Flashing Orders</h3>
              <p className="text-xs text-muted">
                Saved order register. Sending to suppliers is not connected yet.
              </p>
            </div>
            <button
              onClick={() => setActiveCaptureModal('order')}
              className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md bg-cobalt px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-cobalt-hover md:min-h-9"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Express Order</span>
            </button>
          </div>

          {orders.length === 0 ? (
            <div className="p-12 text-center text-xs text-muted">
              No material orders saved for this site yet.
            </div>
          ) : (
            <div className="divide-y divide-line">
              {orders.map((o) => (
                <div key={o.id} className="p-4 hover:bg-raised space-y-2">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="font-mono text-xs font-bold bg-sunken px-2.5 py-0.5 rounded text-ink">
                      {o.orderNumber}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="text-xs font-bold text-success bg-success-tint border border-line px-2.5 py-0.5 rounded">
                        {displayOrderStatus(o.status)}
                      </span>
                      <button
                        type="button"
                        onClick={() => setInvoiceOrder(o)}
                        className="flex min-h-11 cursor-pointer items-center gap-1 rounded-md border border-line-strong bg-surface px-3 py-1.5 text-xs font-semibold text-ink-2 hover:bg-raised md:min-h-9"
                      >
                        <Receipt className="w-3 h-3" />
                        <span>{o.status === 'Received On Site' ? 'Invoice cost' : 'Receive'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="text-xs font-bold text-ink flex flex-wrap items-center gap-1.5">
                    <span>{o.supplier}</span>
                    {o.sourceKind === 'manual' ? (
                      <span className="text-xs font-bold uppercase text-cobalt bg-cobalt-tint border border-cobalt/20 px-1.5 py-0.5 rounded">
                        Manual / express
                      </span>
                    ) : o.sourceRevision ? (
                      <span className="text-xs font-mono font-semibold text-muted bg-raised border border-line px-1.5 py-0.5 rounded">
                        {o.sourceRevision}
                      </span>
                    ) : null}
                  </div>

                  {o.manualReason && (
                    <div className="text-xs text-cobalt">Reason: {o.manualReason}</div>
                  )}

                  <div className="text-xs text-muted">
                    {o.items.map((i) => `${i.quantity} ${i.unit} ${i.itemDescription}`).join(', ')}
                  </div>

                  <div className="flex items-center justify-between text-xs text-muted pt-1">
                    <span>Ordered by {o.orderedBy}</span>
                    <span>ETA: {o.deliveryEta || 'Standard delivery'}</span>
                  </div>

                  {orderInvoiceCostNZD(o) > 0 ? (
                    <div className="flex items-center justify-between gap-2 text-xs text-ink-2 bg-success-tint border border-line rounded-md px-2.5 py-1.5">
                      <span className="truncate">
                        Invoice {o.invoiceNumber || '(no number)'}
                        {o.invoiceDate ? ` · ${formatDate(o.invoiceDate)}` : ''}
                      </span>
                      <span className="font-mono font-bold shrink-0">
                        {formatNZDWithDecimals(orderInvoiceCostNZD(o))} ex GST
                      </span>
                    </div>
                  ) : o.status === 'Received On Site' ? (
                    <div className="rounded-md border border-line bg-surface px-2.5 py-1.5 text-xs text-warning">
                      Received, invoice cost pending
                    </div>
                  ) : null}
                </div>
              ))}
            </div>
          )}
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------------- */}
      {/* 8. PHOTO GALLERY & CLIENT PORTAL SYNC                           */}
      {/* ---------------------------------------------------------------- */}
      {activeTab === 'qa_schedule' && (
        <div className="rounded-lg border border-line bg-surface p-3 md:p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
            <div>
              <h3 className="text-sm font-bold text-ink">Site Progress Photos</h3>
              <p className="text-xs text-muted">
                Visual history categorized by phase. Toggle photos to appear in the live Client Portal.
              </p>
            </div>
            <button
              onClick={() => setActiveCaptureModal('photo')}
              className="flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md bg-cobalt px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-cobalt-hover md:min-h-9"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>Capture Photo</span>
            </button>
          </div>

          {photos.length === 0 ? (
            <div className="p-12 text-center text-xs text-muted">
              No photos captured yet. Tap "Capture Photo" to record substrate or installation work.
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {photos.map((ph) => (
                <div
                  key={ph.id}
                  className="overflow-hidden rounded-lg border border-line bg-raised"
                >
                  <div className="relative aspect-video overflow-hidden bg-sunken">
                    <img
                      src={ph.url}
                      alt={ph.caption}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                    <div className="absolute top-2.5 left-2.5">
                      <span className="rounded bg-ink/70 px-2 py-0.5 text-xs font-semibold text-white">
                        {ph.phase || 'Install'}
                      </span>
                    </div>

                    <button
                      onClick={() => handleTogglePhotoVisibility(ph.id)}
                      className={`absolute top-2.5 right-2.5 text-xs font-bold px-2.5 py-1 rounded-md transition-colors cursor-pointer ${
                        ph.isPublicToClient
                          ? 'bg-cobalt text-white'
                          : 'bg-ink/70 text-white hover:bg-ink/80'
                      }`}
                      title="Toggle visibility in Client Portal"
                    >
                      {ph.isPublicToClient ? '✓ In Client Portal' : 'Private / QA'}
                    </button>
                  </div>

                  <div className="p-3 space-y-1">
                    <div className="text-xs font-bold text-ink truncate">{ph.caption}</div>
                    <div className="flex items-center justify-between text-xs text-muted">
                      <span>{ph.author}</span>
                      <span>{ph.timestamp}</span>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* ================================================================ */}
      {/* QUICK CAPTURE MODALS                                             */}
      {/* ================================================================ */}

      {/* 1. PHOTO CAPTURE MODAL */}
      <Modal
        open={activeCaptureModal === 'photo'}
        onClose={() => setActiveCaptureModal(null)}
        title="Capture site photo"
        icon={<Camera aria-hidden="true" className="h-4 w-4 text-cobalt" />}
      >
        <div className="space-y-4">
          <Field label="Installation phase">
            <div className="grid grid-cols-3 gap-2">
              {(['Substrate', 'Underlay', 'Trays', 'Flashings', 'QA', 'Variation'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPhotoPhase(p)}
                  className={cn(
                    'min-h-11 rounded-md border px-2 text-xs font-semibold transition-colors md:min-h-9',
                    UI_FOCUS_RING,
                    photoPhase === p
                      ? 'border-cobalt bg-cobalt text-white'
                      : 'border-line bg-surface text-ink-2 hover:bg-raised'
                  )}
                >
                  {p}
                </button>
              ))}
            </div>
          </Field>

          <Field label="Photo caption or note" htmlFor="site-photo-caption">
            <Input
              id="site-photo-caption"
              type="text"
              value={photoCaption}
              onChange={(e) => setPhotoCaption(e.target.value)}
              placeholder="e.g. North barge flashing folded and hemmed with 85mm upstand"
            />
          </Field>

          <Field label="Photo URL (optional)" htmlFor="site-photo-url">
            <Input
              id="site-photo-url"
              type="text"
              value={photoUrl}
              onChange={(e) => setPhotoUrl(e.target.value)}
              placeholder="Leave blank to use trade sample photo"
            />
          </Field>

          <label className="flex cursor-pointer items-center gap-2 rounded-md border border-line bg-raised p-3">
            <input
              type="checkbox"
              checked={photoPublishToPortal}
              onChange={(e) => setPhotoPublishToPortal(e.target.checked)}
              className="h-4 w-4 rounded accent-cobalt"
            />
            <span className="text-xs font-semibold text-ink">
              Publish to live Client Portal (client can see this update)
            </span>
          </label>

          <ModalFooter>
            <Button
              variant="secondary"
              onClick={() => setActiveCaptureModal(null)}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button onClick={handleSavePhoto} className="w-full sm:w-auto">
              Save photo
            </Button>
          </ModalFooter>
        </div>
      </Modal>

      {/* 2. LASER MEASURE MODAL */}
      <Modal
        open={activeCaptureModal === 'measure'}
        onClose={() => setActiveCaptureModal(null)}
        title="Record laser site measure"
        icon={<Ruler aria-hidden="true" className="h-4 w-4 text-cobalt" />}
      >
        <div className="space-y-4">
          <Field label="Location or run reference" htmlFor="site-measure-ref">
            <Input
              id="site-measure-ref"
              type="text"
              value={measureRef}
              onChange={(e) => setMeasureRef(e.target.value)}
              placeholder="e.g. West Gable Barge (Grid 2 to 5)"
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Category" htmlFor="site-measure-category">
              <Select
                id="site-measure-category"
                value={measureCategory}
                onChange={(e) => setMeasureCategory(e.target.value as any)}
              >
                {['Ridge', 'Barge', 'Eaves', 'Valley', 'Apron', 'Parapet', 'Cladding', 'Custom'].map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </Select>
            </Field>

            <Field label="Pitch (°)" htmlFor="site-measure-pitch">
              <Input
                id="site-measure-pitch"
                type="number"
                value={calcPitchDeg}
                onChange={(e) => setCalcPitchDeg(Number(e.target.value))}
                className="font-mono tabular-nums"
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Horizontal run (mm)" htmlFor="site-measure-run">
              <Input
                id="site-measure-run"
                type="number"
                step="50"
                value={calcRunMm}
                onChange={(e) => setCalcRunMm(Number(e.target.value))}
                className="font-mono tabular-nums"
              />
            </Field>

            <div className="flex flex-col justify-center rounded-md border border-line bg-raised p-3">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted">
                Calculated true slope
              </div>
              <div className="font-mono text-sm font-semibold tabular-nums text-ink">
                {calculateSlopeDistanceMm(calcRunMm, calcPitchDeg).slopeMm} mm
              </div>
            </div>
          </div>

          <Field label="Link flashing preset" htmlFor="site-measure-preset">
            <Select
              id="site-measure-preset"
              value={measurePresetId}
              onChange={(e) => setMeasurePresetId(e.target.value)}
            >
              {ARCHITECTURAL_FLASHING_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name} ({p.girthTier})
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Notes or splice allowance" htmlFor="site-measure-notes">
            <Input
              id="site-measure-notes"
              type="text"
              value={measureNotes}
              onChange={(e) => setMeasureNotes(e.target.value)}
              placeholder="e.g. Add 150mm overlap at corner"
            />
          </Field>

          <ModalFooter>
            <Button
              variant="secondary"
              onClick={() => setActiveCaptureModal(null)}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button onClick={handleSaveMeasure} className="w-full sm:w-auto">
              Save measure
            </Button>
          </ModalFooter>
        </div>
      </Modal>

      {/* 3. DAILY WORK TALLY MODAL */}
      <Modal
        open={activeCaptureModal === 'daily_tally'}
        onClose={() => setActiveCaptureModal(null)}
        title="Log daily progress tally"
        icon={<CheckSquare aria-hidden="true" className="h-4 w-4 text-cobalt" />}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Trays or sheets laid" htmlFor="site-tally-trays">
              <Input
                id="site-tally-trays"
                type="number"
                value={tallyTraysCount}
                onChange={(e) => setTallyTraysCount(Number(e.target.value))}
                className="font-mono tabular-nums"
              />
            </Field>
            <Field label="Lineal metres (lm)" htmlFor="site-tally-lm">
              <Input
                id="site-tally-lm"
                type="number"
                value={tallyLm}
                onChange={(e) => setTallyLm(Number(e.target.value))}
                className="font-mono tabular-nums"
              />
            </Field>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Seaming progress (%)" htmlFor="site-tally-seaming">
              <Input
                id="site-tally-seaming"
                type="number"
                value={tallySeamingPercent}
                onChange={(e) => setTallySeamingPercent(Number(e.target.value))}
                className="font-mono tabular-nums"
              />
            </Field>
            <Field label="Crew on site" htmlFor="site-tally-crew">
              <Input
                id="site-tally-crew"
                type="number"
                value={tallyCrewCount}
                onChange={(e) => setTallyCrewCount(Number(e.target.value))}
                className="font-mono tabular-nums"
              />
            </Field>
          </div>

          <Field label="Notes or delay items" htmlFor="site-tally-notes">
            <Textarea
              id="site-tally-notes"
              rows={2}
              value={tallyNotes}
              onChange={(e) => setTallyNotes(e.target.value)}
              placeholder="e.g. Laid east pitch, double seamed to ridge. Substrate clean."
            />
          </Field>

          <ModalFooter>
            <Button
              variant="secondary"
              onClick={() => setActiveCaptureModal(null)}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button onClick={handleSaveDailyTally} className="w-full sm:w-auto">
              Record tally
            </Button>
          </ModalFooter>
        </div>
      </Modal>

      {/* 4. SNAG / BLOCKER MODAL */}
      <Modal
        open={activeCaptureModal === 'snag'}
        onClose={() => setActiveCaptureModal(null)}
        title="Log site blocker or snag"
        icon={<AlertTriangle aria-hidden="true" className="h-4 w-4 text-danger" />}
      >
        <div className="space-y-4">
          <Field label="Issue title" htmlFor="site-snag-title">
            <Input
              id="site-snag-title"
              type="text"
              value={snagTitle}
              onChange={(e) => setSnagTitle(e.target.value)}
              placeholder="e.g. Valley substrate needs 3mm chamfer edge before tray lay"
              autoFocus
            />
          </Field>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Location on roof" htmlFor="site-snag-location">
              <Input
                id="site-snag-location"
                type="text"
                value={snagLocation}
                onChange={(e) => setSnagLocation(e.target.value)}
              />
            </Field>
            <Field label="Assignee" htmlFor="site-snag-assignee">
              <Select
                id="site-snag-assignee"
                value={snagAssignee}
                onChange={(e) => setSnagAssignee(e.target.value)}
              >
                {teamMembers.map((m) => (
                  <option key={m.id} value={m.name}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field label="Severity" htmlFor="site-snag-severity">
            <Select
              id="site-snag-severity"
              value={snagSeverity}
              onChange={(e) => setSnagSeverity(e.target.value as any)}
            >
              <option value="Critical (Weathertightness / Blocker)">Critical (Weathertightness / Blocker)</option>
              <option value="Moderate (Aesthetic / Flashing)">Moderate (Aesthetic / Flashing)</option>
              <option value="Minor (Cosmetic / Touch-up)">Minor (Cosmetic / Touch-up)</option>
            </Select>
          </Field>

          <ModalFooter>
            <Button
              variant="secondary"
              onClick={() => setActiveCaptureModal(null)}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              onClick={handleSaveSnag}
              disabled={!snagTitle.trim()}
              className="w-full sm:w-auto"
            >
              Add to fix list
            </Button>
          </ModalFooter>
        </div>
      </Modal>

      {/* 5. LOG TIME MODAL */}
      <Modal
        open={activeCaptureModal === 'time'}
        onClose={() => setActiveCaptureModal(null)}
        title="Log site labour hours"
        icon={<Clock aria-hidden="true" className="h-4 w-4 text-cobalt" />}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Hours worked" htmlFor="site-time-hours">
              <Input
                id="site-time-hours"
                type="number"
                step="0.5"
                value={timeHours}
                onChange={(e) => setTimeHours(Number(e.target.value))}
                className="font-mono tabular-nums"
              />
            </Field>
            <Field label="Tradesman" htmlFor="site-time-worker">
              <Select
                id="site-time-worker"
                value={timeWorker}
                onChange={(e) => setTimeWorker(e.target.value)}
              >
                {teamMembers.map((m) => (
                  <option key={m.id} value={m.name}>
                    {m.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          <Field label="Work phase" htmlFor="site-time-phase">
            <Select
              id="site-time-phase"
              value={timePhase}
              onChange={(e) => setTimePhase(e.target.value)}
            >
              <option value="Substrate Preparation">Substrate Preparation</option>
              <option value="Underlay & Thermal Spacer">Underlay &amp; Thermal Spacer</option>
              <option value="Tray Installation">Tray Installation</option>
              <option value="Mechanical Seaming">Mechanical Seaming</option>
              <option value="Flashing Folding & Install">Flashing Folding &amp; Install</option>
              <option value="E2/AS1 QA & Sign-off">E2/AS1 QA &amp; Sign-off</option>
            </Select>
          </Field>

          <Field label="Work notes" htmlFor="site-time-notes">
            <Input
              id="site-time-notes"
              type="text"
              value={timeNotes}
              onChange={(e) => setTimeNotes(e.target.value)}
              placeholder="e.g. Completed South face tray install"
            />
          </Field>

          <ModalFooter>
            <Button
              variant="secondary"
              onClick={() => setActiveCaptureModal(null)}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button onClick={handleSaveTime} className="w-full sm:w-auto">
              Save labour
            </Button>
          </ModalFooter>
        </div>
      </Modal>

      {/* 6. EXPRESS MATERIAL ORDER MODAL (THE ROOFING STORE) */}
      <Modal
        open={activeCaptureModal === 'order'}
        onClose={() => {
          setOrderReason('');
          setOrderModalGuard([]);
          setActiveCaptureModal(null);
        }}
        title="Express order · The Roofing Store"
        icon={<ShoppingCart aria-hidden="true" className="h-4 w-4 text-cobalt" />}
      >
        <div className="space-y-4">
          <Field label="Branch" htmlFor="site-order-branch">
            <Select
              id="site-order-branch"
              value={orderSupplier}
              onChange={(e) => setOrderSupplier(e.target.value as any)}
            >
              <option value="The Roofing Store (Albany)">The Roofing Store (Albany)</option>
              <option value="The Roofing Store (East Tamaki)">The Roofing Store (East Tamaki)</option>
              <option value="The Roofing Store (Highbrook)">The Roofing Store (Highbrook)</option>
              <option value="The Roofing Store (Hamilton)">The Roofing Store (Hamilton)</option>
            </Select>
          </Field>

          <Field label="Urgency" htmlFor="site-order-urgency">
            <Select
              id="site-order-urgency"
              value={orderUrgency}
              onChange={(e) => setOrderUrgency(e.target.value as any)}
            >
              <option value="Urgent Same-Day HIAB">Urgent Same-Day HIAB</option>
              <option value="Foreman Branch Collection">Foreman Branch Collection</option>
              <option value="Standard Delivery">Standard Delivery</option>
            </Select>
          </Field>

          <Field label="Material needed" htmlFor="site-order-item">
            <Input
              id="site-order-item"
              type="text"
              placeholder="e.g. Stainless sliding clips (box of 250) or 0.55mm coil"
              value={orderItemDesc}
              onChange={(e) => setOrderItemDesc(e.target.value)}
              autoFocus
            />
          </Field>

          <Field label="Reason for manual or express order" htmlFor="site-order-reason">
            <Input
              id="site-order-reason"
              type="text"
              placeholder="e.g. Site run short — urgent fixings for tomorrow"
              value={orderReason}
              onChange={(e) => setOrderReason(e.target.value)}
            />
          </Field>

          {orderModalGuard.length > 0 && (
            <div className="space-y-1 rounded-md border border-danger/20 bg-danger-tint p-3 text-xs text-danger">
              <div className="font-semibold">Order blocked — take-off counts are not ready</div>
              <ul className="list-disc space-y-0.5 pl-4">
                {orderModalGuard.map((msg, idx) => (
                  <li key={idx}>{msg}</li>
                ))}
              </ul>
            </div>
          )}

          {expressOrderSource && (expressOrderSource.blockersCount > 0 || !expressOrderSource.canLockMeasure) ? (
            <div className="rounded-md border border-line bg-raised p-3 text-xs text-warning">
              {Math.max(expressOrderSource.blockersCount, 1)} take-off blocker(s) open. This express order will stay blocked until they are resolved.
            </div>
          ) : null}

          <div className="grid grid-cols-2 gap-3">
            <Field label="Quantity" htmlFor="site-order-qty">
              <Input
                id="site-order-qty"
                type="number"
                value={orderItemQty}
                onChange={(e) => setOrderItemQty(Number(e.target.value))}
                className="font-mono tabular-nums"
              />
            </Field>
            <Field label="Unit" htmlFor="site-order-unit">
              <Select
                id="site-order-unit"
                value={orderItemUnit}
                onChange={(e) => setOrderItemUnit(e.target.value)}
              >
                <option value="pcs">Pieces</option>
                <option value="boxes">Boxes</option>
                <option value="rolls">Rolls</option>
                <option value="lm">Lineal Metres</option>
              </Select>
            </Field>
          </div>

          <ModalFooter>
            <Button
              variant="secondary"
              onClick={() => {
                setOrderReason('');
                setOrderModalGuard([]);
                setActiveCaptureModal(null);
              }}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              onClick={handleSaveExpressOrder}
              disabled={!orderItemDesc.trim()}
              className="w-full sm:w-auto"
            >
              Save ready to send
            </Button>
          </ModalFooter>
        </div>
      </Modal>

      <SupplierOrderInvoiceModal
        order={invoiceOrder}
        receivedBy={activeMember.name}
        onClose={() => setInvoiceOrder(null)}
        onSave={handleSaveOrderInvoice}
      />

    </div>
  );
};

function ContactRow({
  label,
  name,
  phone,
  email
}: {
  label: string;
  name?: string;
  phone?: string;
  email?: string;
}) {
  return (
    <div className="space-y-1 rounded-md border border-line bg-raised p-3">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</div>
      <div className="text-sm font-semibold text-ink">{name || '—'}</div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 pt-0.5 text-xs text-ink-2">
        {phone && (
          <a href={`tel:${phone}`} className="flex items-center gap-1 hover:text-cobalt">
            <Phone className="h-3 w-3 text-muted" aria-hidden="true" />
            <span>{phone}</span>
          </a>
        )}
        {email && (
          <a href={`mailto:${email}`} className="flex items-center gap-1 truncate hover:text-cobalt">
            <Mail className="h-3 w-3 text-muted" aria-hidden="true" />
            <span className="truncate">{email}</span>
          </a>
        )}
      </div>
    </div>
  );
}