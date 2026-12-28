import React, { useEffect, useMemo, useState } from 'react';
import {
  Building2,
  Calendar,
  Calculator,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  ExternalLink,
  Factory,
  FileCheck,
  FolderKanban,
  Hash,
  Plus,
  RotateCcw,
  Ruler,
  Save,
  ShieldAlert,
  Sliders,
  ShoppingCart,
  Store,
  Trash2,
  Truck,
  User as UserIcon,
  Users
} from 'lucide-react';
import {
  CoilMaterial,
  ExposureZone,
  JobWorkflowStage,
  OnsiteMaterialOrder,
  ProjectCategory,
  RoofingProfile,
  WindZone
} from '../types/crm';
import { useAuth } from '../contexts/AuthContext';
import {
  canAccessSettings,
  canManageCompanySettings,
  ROLE_LABELS,
  STAGE_META,
  STAGE_ORDER
} from '../lib/authority';
import { resolveAuthority } from '../lib/teamAuthority';
import {
  CompanySettings,
  DefaultProfileFamily,
  getDefaults,
  loadCompanySettings,
  ORDER_URGENCY_OPTIONS,
  readCachedCompanySettings,
  saveCompanySettings,
  ScheduleCalendarViewMode,
  getSupplierBranchNames,
  validateCompanySettings,
  WORKING_DAY_LABELS
} from '../lib/companySettings';
import {
  loadUserPreferences,
  saveUserPreferences,
  UserPreferences
} from '../lib/userPreferences';
import { ROUNDING_MODE_LABELS, RoundingMode } from '../lib/commercial';
import { SettingsHome } from './settings/SettingsHome';
import { BusinessDetailsSection } from './settings/BusinessDetailsSection';
import { FlashingDrawingsPage } from './FlashingDrawingsPage';
import {
  ToolSettingsPages,
  type ToolSettingsSectionId
} from './settings/ToolSettingsPages';
import {
  linesToItems,
  milestonePercentTotal,
  MILESTONE_PRESETS,
  PROPOSAL_DETAIL_LABELS,
  PROPOSAL_DETAIL_OPTIONS,
  PROPOSAL_TEMPLATE_LABELS,
  PROPOSAL_TEMPLATE_OPTIONS
} from '../lib/proposalPreferences';

export type SettingsSectionId =
  | 'quoting'
  | 'takeoff'
  | 'ordering'
  | 'crm'
  | 'numbering'
  | 'business'
  | 'personal'
  | 'company'
  | 'jobs'
  | 'schedule'
  | 'roll_forming'
  | 'delivery'
  | 'catalogue'
  | 'geometry'
  | 'flashing_drawings';

interface SettingsPageProps {
  initialSection?: SettingsSectionId;
  onOpenCatalogue?: () => void;
  onOpenAccount?: () => void;
  onOpenUsersAdmin?: () => void;
  onReturnToJobs?: () => void;
}

const WIND_ZONES: WindZone[] = ['Low', 'Medium', 'High', 'Very High', 'Extra High'];
const EXPOSURE_ZONES: ExposureZone[] = [
  'Zone B (Inland)',
  'Zone C (Medium)',
  'Zone D (Severe Marine)',
  'Zone E (Geothermal)'
];
const PROJECT_CATEGORIES: ProjectCategory[] = [
  'New Residential Build',
  'Residential Re-Roof',
  'Architectural Bespoke',
  'Commercial / Industrial',
  'Repairs & Maintenance'
];

const PROFILE_OPTIONS: RoofingProfile[] = [
  'Archtech Super Seam 38mm',
  'Archtech Super Seam 45mm',
  'Archtech Snaplock 25mm',
  'Archtech Snaplock 38mm',
  'Archtech Angle Seam',
  'Archtech Double Angle Seam',
  'Archtech Roll Seam / Roll Cap',
  'Archtech Interlocking Panels',
  'Archtech Weatherboard Step Panels',
  'Archtech Flat Lock Panels',
  'TRS Corrugate 0.40mm',
  'TRS Corrugate 0.55mm',
  'TRS Plumbdeck Trapezoidal 0.40mm',
  'TRS Plumbdeck Trapezoidal 0.55mm',
  'TRS Trimform / Commercial Rib'
];

const MATERIAL_OPTIONS: CoilMaterial[] = [
  'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
  'Kiwicolour® Vitor+ 0.40mm (Residential Long-Run)',
  'Kiwicolour® Zenex+ Extreme Coastal',
  'The Roofing Store MagnaFlow®',
  'Duralume® Architectural Alloy',
  'UniCote® Lux Architectural Pattern',
  'Euramax® Premium Architectural Metal',
  'Architectural Copper (0.6mm)',
  'Terne-Coated Stainless Steel',
  'VMZinc® Anthra-Zinc',
  'Weathering Steel (CORTEN)'
];

const SECTION_DEFS: {
  id: SettingsSectionId;
  label: string;
  adminOnly?: boolean;
  icon: React.FC<{ className?: string }>;
}[] = [
  { id: 'quoting', label: 'Quoting & pricing', adminOnly: true, icon: Calculator },
  { id: 'takeoff', label: 'Take-off', adminOnly: true, icon: Ruler },
  { id: 'ordering', label: 'Ordering', adminOnly: true, icon: ShoppingCart },
  { id: 'crm', label: 'CRM', adminOnly: true, icon: Users },
  { id: 'numbering', label: 'Numbering', adminOnly: true, icon: Hash },
  { id: 'business', label: 'Business details', adminOnly: true, icon: Store },
  { id: 'personal', label: 'Personal', icon: UserIcon },
  { id: 'company', label: 'Company profile', adminOnly: true, icon: Building2 },
  { id: 'jobs', label: 'Jobs & pipeline', adminOnly: true, icon: FolderKanban },
  { id: 'schedule', label: 'Schedule', adminOnly: true, icon: Calendar },
  { id: 'roll_forming', label: 'Roll forming', adminOnly: true, icon: Factory },
  { id: 'delivery', label: 'Delivery', adminOnly: true, icon: Truck },
  { id: 'catalogue', label: 'Catalogue & commercial', adminOnly: true, icon: Sliders },
  { id: 'geometry', label: 'Geometry & site', adminOnly: true, icon: Compass },
  { id: 'flashing_drawings', label: 'Flashing drawings', adminOnly: true, icon: FileCheck }
];

const SECTION_FACTS: Record<
  SettingsSectionId,
  { changes: string; fallback: string; editor: string }
> = {
  quoting: {
    changes: 'Default margin, minimum GP, rounding, labour rate and GST on quotes.',
    fallback: 'Margin 17% · minimum GP 15% · exact cents · labour $85/hr · GST on',
    editor: 'Owner / Admin'
  },
  takeoff: {
    changes: 'Waste factor, default profile, material, pitch and supplier branch for take-offs.',
    fallback: 'Waste 5% · Super Seam 38mm · pitch 22.5 ° · TRS Albany',
    editor: 'Owner / Admin'
  },
  ordering: {
    changes: 'Default supplier branch, roll-forming lead time, delivery method and PO notes.',
    fallback: 'TRS Albany · 3-day lead · Standard Truck Delivery',
    editor: 'Owner / Admin'
  },
  crm: {
    changes: 'Job board stages, default stage, follow-up days and lead sources.',
    fallback: 'All 7 stages · follow-up 3 days · 6 lead sources',
    editor: 'Owner / Admin'
  },
  numbering: {
    changes: 'Prefixes and next numbers for quotes, jobs, purchase orders, sales orders and invoices.',
    fallback: 'QT-1000 · ARCH-1000 · PO-1000 · SO-1000 · INV-1000',
    editor: 'Owner / Admin'
  },
  business: {
    changes: 'Company identity, logo, bank details and quote/payment defaults on every document.',
    fallback: 'Blank fields hide; legal name falls back to trading name; existing Archtech logo.',
    editor: 'Admin'
  },
  personal: {
    changes: 'Your name, phone, display density and starting pitch.',
    fallback: 'Comfortable density · 22.5 ° pitch',
    editor: 'Any staff user (own settings)'
  },
  company: {
    changes: 'LBP supervision, workmanship warranty and default region/wind/exposure.',
    fallback: 'Existing company profile defaults',
    editor: 'Admin'
  },
  jobs: {
    changes: 'Job types, board columns and default stage for new jobs.',
    fallback: 'Existing job types and visible columns',
    editor: 'Admin'
  },
  schedule: {
    changes: 'Working days, hours, crew labels and schedule defaults.',
    fallback: 'Existing schedule settings',
    editor: 'Admin'
  },
  roll_forming: {
    changes: 'Roll forming lead days, max run length and booking offset.',
    fallback: 'Existing roll forming defaults',
    editor: 'Admin'
  },
  delivery: {
    changes: 'Delivery methods, default method and site access note.',
    fallback: 'Existing delivery methods',
    editor: 'Admin'
  },
  catalogue: {
    changes: 'Catalogue defaults, suppliers, freight, margins and quote numbering.',
    fallback: 'Existing catalogue and commercial defaults',
    editor: 'Admin'
  },
  geometry: {
    changes: 'Default pitch, profile family, E2 warning and site defaults.',
    fallback: 'Existing geometry and site defaults',
    editor: 'Admin'
  },
  flashing_drawings: {
    changes: 'Sign-off on each flashing detail drawing. Approved drawings print in the schedule; rejected drawings stay out.',
    fallback: 'All preset drawings wait for owner sign-off',
    editor: 'Owner / Admin'
  }
};

export const SettingsPage: React.FC<SettingsPageProps> = ({
  initialSection,
  onOpenCatalogue,
  onOpenAccount,
  onOpenUsersAdmin,
  onReturnToJobs
}) => {
  const { activeRole, profile, supabaseUser, isLocalFallbackMode, authorityOverrides, updateOwnProfile } =
    useAuth();
  const canView = canAccessSettings(activeRole);
  const isAdmin =
    canManageCompanySettings(activeRole) &&
    resolveAuthority(activeRole, authorityOverrides).manageSettings;
  const hasSupabaseSession = Boolean(supabaseUser && !isLocalFallbackMode);
  const userId = supabaseUser?.id || profile?.id || 'local-operator';

  const visibleSections = useMemo(
    () => SECTION_DEFS.filter((s) => !s.adminOnly || isAdmin),
    [isAdmin]
  );

  const [activeSection, setActiveSection] = useState<SettingsSectionId>(() => {
    if (!initialSection) return isAdmin ? 'business' : 'personal';
    if (initialSection === 'personal') return 'personal';
    return isAdmin ? initialSection : 'personal';
  });
  const [mobileView, setMobileView] = useState<'menu' | 'detail'>(() =>
    initialSection ? 'detail' : 'menu'
  );

  // Personal state
  const [fullName, setFullName] = useState(profile?.full_name || 'Marcus Kuhtze');
  const [savedPersonal, setSavedPersonal] = useState<UserPreferences>(() =>
    loadUserPreferences(userId)
  );
  const [draftPersonal, setDraftPersonal] = useState<UserPreferences>(() =>
    loadUserPreferences(userId)
  );
  const [savedFullName, setSavedFullName] = useState(profile?.full_name || 'Marcus Kuhtze');

  // Company state
  const [savedCompany, setSavedCompany] = useState<CompanySettings>(() =>
    readCachedCompanySettings()
  );
  const [draftCompany, setDraftCompany] = useState<CompanySettings>(() =>
    readCachedCompanySettings()
  );
  const [companySource, setCompanySource] = useState<'supabase' | 'local'>('local');
  const [saving, setSaving] = useState(false);
  const [saveNotice, setSaveNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [newRegionText, setNewRegionText] = useState('');
  const [newCrewText, setNewCrewText] = useState('');
  const [newJobTypeLabel, setNewJobTypeLabel] = useState('');

  useEffect(() => {
    if (profile?.full_name) {
      setFullName(profile.full_name);
      setSavedFullName(profile.full_name);
    }
  }, [profile?.full_name]);

  useEffect(() => {
    const next = loadUserPreferences(userId);
    setSavedPersonal(next);
    setDraftPersonal(next);
  }, [userId]);

  useEffect(() => {
    if (!isAdmin && activeSection !== 'personal') {
      setActiveSection('personal');
    }
  }, [isAdmin, activeSection]);

  useEffect(() => {
    let cancelled = false;
    loadCompanySettings({ hasSupabaseSession }).then((res) => {
      if (cancelled) return;
      setSavedCompany(res.settings);
      setDraftCompany(res.settings);
      setCompanySource(res.source);
    });
    return () => {
      cancelled = true;
    };
  }, [hasSupabaseSession]);

  const personalDirty = useMemo(
    () =>
      fullName.trim() !== savedFullName.trim() ||
      JSON.stringify(draftPersonal) !== JSON.stringify(savedPersonal),
    [fullName, savedFullName, draftPersonal, savedPersonal]
  );

  const companyDirty = useMemo(
    () => isAdmin && JSON.stringify(draftCompany) !== JSON.stringify(savedCompany),
    [isAdmin, draftCompany, savedCompany]
  );

  const isDirty = personalDirty || companyDirty;

  const companyValidation = useMemo(
    () => validateCompanySettings(draftCompany),
    [draftCompany]
  );

  const sectionSummary = (id: SettingsSectionId): string => {
    switch (id) {
      case 'quoting':
        return `Margin ${draftCompany.commercial.defaultMarginPercent}% · min GP ${draftCompany.toolSettings.quoting.minimumGpPercent}% · GST ${draftCompany.toolSettings.quoting.gstEnabled ? 'on' : 'off'}`;
      case 'takeoff':
        return `Waste ${draftCompany.toolSettings.takeoff.wasteFactorPercent}% · ${draftCompany.catalogueDefaults.defaultProfile}`;
      case 'ordering':
        return `${draftCompany.catalogueDefaults.defaultSupplier} · ${draftCompany.rollForming.defaultLeadDays}d lead`;
      case 'crm':
        return `${draftCompany.jobsPipeline.visibleBoardColumns.length} stages · follow-up ${draftCompany.toolSettings.crm.followUpDays}d`;
      case 'numbering':
        return `${draftCompany.commercial.quoteNumberPrefix}${draftCompany.commercial.quoteNumberNext} · ${draftCompany.toolSettings.numbering.jobPrefix}${draftCompany.toolSettings.numbering.jobNext}`;
      case 'business': {
        const bd = draftCompany.businessDetails;
        const name = bd.legalName.trim() || draftCompany.companyProfile.tradeName || 'Archtech Roofing';
        return `${name} · ${bd.email.trim() || 'No email'}`;
      }
      case 'personal':
        return `${draftPersonal.uiDensity === 'compact' ? 'Compact' : 'Comfortable'} · ${draftPersonal.defaultPitchDeg} °`;
      case 'company':
        return `${draftCompany.companyProfile.tradeName} · ${draftCompany.companyProfile.defaultRegion}`;
      case 'jobs': {
        const activeCount = draftCompany.jobsPipeline.jobTypes.filter((j) => j.active).length;
        return `${activeCount} job types · ${draftCompany.jobsPipeline.visibleBoardColumns.length} cols`;
      }
      case 'schedule': {
        const daysCount = Object.values(draftCompany.schedule.workingDays).filter(Boolean).length;
        return `${daysCount}d/wk · ${draftCompany.schedule.dayStart}–${draftCompany.schedule.dayEnd}`;
      }
      case 'roll_forming':
        return `${draftCompany.rollForming.defaultLeadDays}d lead · max ${draftCompany.rollForming.maxRunLengthM} m`;
      case 'delivery': {
        const def =
          draftCompany.delivery.methods.find((m) => m.id === draftCompany.delivery.defaultMethodId) ||
          draftCompany.delivery.methods[0];
        return def ? def.label : 'Configure methods';
      }
      case 'catalogue':
        return `${draftCompany.catalogueDefaults.defaultSupplier} · GST ${draftCompany.commercial.gstPercent}%`;
      case 'geometry':
        return `${draftCompany.geometryDefaults.defaultPitchDeg} ° · ${draftCompany.geometryDefaults.defaultProfileFamily}`;
      case 'flashing_drawings':
        return 'Approve or reject each detail drawing';
    }
  };

  if (!canView) {
    return (
      <div className="max-w-2xl mx-auto py-12">
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
          <div className="flex items-center gap-2 text-amber-700 font-semibold text-sm">
            <ShieldAlert className="w-4 h-4" />
            <span>Settings are available to staff operators only.</span>
          </div>
          {onReturnToJobs && (
            <button
              type="button"
              onClick={onReturnToJobs}
              className="px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold cursor-pointer"
            >
              Back to Workspace
            </button>
          )}
        </div>
      </div>
    );
  }

  const handleSave = async () => {
    setSaving(true);
    setSaveNotice(null);
    let savedTo: 'supabase' | 'local' = companySource;
    let saveWarning: string | null = null;

    try {
      if (personalDirty) {
        if (fullName.trim() !== savedFullName.trim()) {
          const profRes = await updateOwnProfile({ fullName: fullName.trim() });
          if (!profRes.ok) {
            setSaveNotice({ type: 'err', text: profRes.error || 'Could not update profile name.' });
            setSaving(false);
            return;
          }
          setSavedFullName(fullName.trim());
        }
        const savedPrefs = saveUserPreferences(userId, {
          ...draftPersonal,
          phone: draftPersonal.phone.trim()
        });
        setSavedPersonal(savedPrefs);
        setDraftPersonal(savedPrefs);
      }

      if (companyDirty) {
        if (!companyValidation.ok) {
          setSaveNotice({ type: 'err', text: companyValidation.errors[0] });
          setSaving(false);
          return;
        }
        const res = await saveCompanySettings(draftCompany, {
          hasSupabaseSession,
          actorRole: activeRole,
          updatedBy: supabaseUser?.id || profile?.id || null
        });
        if (!res.ok) {
          setSaveNotice({
            type: 'err',
            text: res.error || res.errors?.[0] || 'Unable to save company settings.'
          });
          setSaving(false);
          return;
        }
        setSavedCompany(res.settings);
        setDraftCompany(res.settings);
        setCompanySource(res.source);
        savedTo = res.source;
        saveWarning = res.error || null;
      }

      if (saveWarning) {
        setSaveNotice({ type: 'err', text: saveWarning });
      } else if (savedTo === 'supabase') {
        setSaveNotice({ type: 'ok', text: 'Settings saved & synced for all staff.' });
      } else {
        setSaveNotice({ type: 'ok', text: 'Settings saved on this device only (no company session).' });
      }
    } finally {
      setSaving(false);
    }
  };

  const handleResetActiveSection = () => {
    const defaults = getDefaults();
    setSaveNotice(null);
    if (activeSection === 'personal') {
      setDraftPersonal(loadUserPreferences(userId));
      setFullName(savedFullName);
      return;
    }
    setDraftCompany((prev) => {
      switch (activeSection) {
        case 'quoting':
          return {
            ...prev,
            commercial: {
              ...prev.commercial,
              defaultMarginPercent: defaults.commercial.defaultMarginPercent,
              roundingMode: defaults.commercial.roundingMode
            },
            toolSettings: {
              ...prev.toolSettings,
              quoting: defaults.toolSettings.quoting
            }
          };
        case 'takeoff':
          return {
            ...prev,
            catalogueDefaults: {
              ...prev.catalogueDefaults,
              defaultProfile: defaults.catalogueDefaults.defaultProfile,
              defaultMaterial: defaults.catalogueDefaults.defaultMaterial,
              defaultSupplier: defaults.catalogueDefaults.defaultSupplier
            },
            geometryDefaults: defaults.geometryDefaults,
            toolSettings: {
              ...prev.toolSettings,
              takeoff: defaults.toolSettings.takeoff
            }
          };
        case 'ordering':
          return {
            ...prev,
            catalogueDefaults: {
              ...prev.catalogueDefaults,
              defaultSupplier: defaults.catalogueDefaults.defaultSupplier
            },
            rollForming: {
              ...prev.rollForming,
              defaultLeadDays: defaults.rollForming.defaultLeadDays
            },
            delivery: {
              ...prev.delivery,
              defaultMethodId: defaults.delivery.defaultMethodId
            },
            toolSettings: {
              ...prev.toolSettings,
              ordering: defaults.toolSettings.ordering
            }
          };
        case 'crm':
          return {
            ...prev,
            jobsPipeline: {
              ...prev.jobsPipeline,
              visibleBoardColumns: defaults.jobsPipeline.visibleBoardColumns,
              defaultStageOnCreate: defaults.jobsPipeline.defaultStageOnCreate
            },
            toolSettings: {
              ...prev.toolSettings,
              crm: defaults.toolSettings.crm
            }
          };
        case 'numbering':
          return {
            ...prev,
            commercial: {
              ...prev.commercial,
              quoteNumberPrefix: defaults.commercial.quoteNumberPrefix,
              quoteNumberNext: defaults.commercial.quoteNumberNext
            },
            toolSettings: {
              ...prev.toolSettings,
              numbering: defaults.toolSettings.numbering
            }
          };
        case 'business':
          return { ...prev, businessDetails: defaults.businessDetails };
        case 'company':
          return { ...prev, companyProfile: defaults.companyProfile };
        case 'jobs':
          return { ...prev, jobsPipeline: defaults.jobsPipeline };
        case 'schedule':
          return { ...prev, schedule: defaults.schedule };
        case 'roll_forming':
          return { ...prev, rollForming: defaults.rollForming };
        case 'delivery':
          return { ...prev, delivery: defaults.delivery };
        case 'catalogue':
          return {
            ...prev,
            catalogueDefaults: defaults.catalogueDefaults,
            supplierRegister: defaults.supplierRegister,
            proposal: defaults.proposal
          };
        case 'geometry':
          return {
            ...prev,
            geometryDefaults: defaults.geometryDefaults,
            siteDefaults: defaults.siteDefaults
          };
        default:
          return prev;
      }
    });
  };

  const handleSelectSection = (id: SettingsSectionId) => {
    setActiveSection(id);
    setMobileView('detail');
    setSaveNotice(null);
  };

  const updateCommercial = (patch: Partial<CompanySettings['commercial']>) =>
    setDraftCompany((c) => ({ ...c, commercial: { ...c.commercial, ...patch } }));

  const updateProposal = (patch: Partial<CompanySettings['proposal']>) =>
    setDraftCompany((c) => ({ ...c, proposal: { ...c.proposal, ...patch } }));

  const updateMilestone = (
    index: number,
    patch: Partial<CompanySettings['proposal']['paymentMilestones'][number]>
  ) =>
    updateProposal({
      paymentMilestones: draftCompany.proposal.paymentMilestones.map((milestone, idx) =>
        idx === index ? { ...milestone, ...patch } : milestone
      )
    });

  const addMilestone = () =>
    updateProposal({
      paymentMilestones: [
        ...draftCompany.proposal.paymentMilestones,
        { stage: 'New milestone', percentage: 0, description: '' }
      ]
    });

  const removeMilestone = (index: number) =>
    updateProposal({
      paymentMilestones: draftCompany.proposal.paymentMilestones.filter((_, idx) => idx !== index)
    });

  const updateSupplierRegister = (next: CompanySettings['supplierRegister']) =>
    setDraftCompany((c) => ({ ...c, supplierRegister: next }));

  const addSupplier = () =>
    updateSupplierRegister([
      ...draftCompany.supplierRegister,
      {
        id: `sup-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: 'New supplier',
        active: true,
        branches: []
      }
    ]);

  const addBranch = (supplierId: string) =>
    updateSupplierRegister(
      draftCompany.supplierRegister.map((supplier) =>
        supplier.id === supplierId
          ? {
              ...supplier,
              branches: [
                ...supplier.branches,
                {
                  id: `br-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  name: '',
                  region: '',
                  leadTimeDays: 2,
                  freightNZD: 0,
                  freeFreightOverNZD: 0,
                  pickup: false
                }
              ]
            }
          : supplier
      )
    );

  const updateBranch = (
    supplierId: string,
    branchId: string,
    patch: Partial<CompanySettings['supplierRegister'][number]['branches'][number]>
  ) =>
    updateSupplierRegister(
      draftCompany.supplierRegister.map((supplier) =>
        supplier.id === supplierId
          ? {
              ...supplier,
              branches: supplier.branches.map((branch) =>
                branch.id === branchId ? { ...branch, ...patch } : branch
              )
            }
          : supplier
      )
    );

  const removeBranch = (supplierId: string, branchId: string) =>
    updateSupplierRegister(
      draftCompany.supplierRegister.map((supplier) =>
        supplier.id === supplierId
          ? { ...supplier, branches: supplier.branches.filter((branch) => branch.id !== branchId) }
          : supplier
      )
    );

  const removeSupplier = (supplierId: string) =>
    updateSupplierRegister(
      draftCompany.supplierRegister.filter((supplier) => supplier.id !== supplierId)
    );

  const supplierBranchOptions = getSupplierBranchNames(draftCompany);

  const currentSectionMeta =
    SECTION_DEFS.find((s) => s.id === activeSection) || SECTION_DEFS[0];

  const enabledDeliveryMethods = draftCompany.delivery.methods.filter((m) => m.enabled);

  return (
    <div className="max-w-6xl mx-auto pb-16 sm:pb-8 space-y-4">
      {/* Slim Header Bar */}
      <div className="bg-white border border-slate-200 rounded-xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {mobileView === 'detail' && (
            <button
              type="button"
              onClick={() => setMobileView('menu')}
              className="min-h-[44px] px-2.5 -ml-1 rounded-lg border border-slate-200 bg-slate-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>All settings</span>
            </button>
          )}
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-bold tracking-tight text-slate-900 truncate">
              {mobileView === 'menu' ? 'Settings' : currentSectionMeta.label}
            </h1>
            <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-2 gap-y-0.5 tabular-nums">
              <span>{ROLE_LABELS[activeRole]}</span>
              <span className="text-slate-300">·</span>
              <span>{companySource === 'supabase' ? 'Synced workspace config' : 'Local workspace config'}</span>
              {isDirty && (
                <>
                  <span className="text-slate-300">·</span>
                  <span className="text-amber-700 font-semibold">Unsaved changes</span>
                </>
              )}
            </div>
          </div>
        </div>

        <div className="hidden md:flex items-center gap-2 shrink-0">
          {saveNotice && (
            <span
              className={`text-xs font-medium ${
                saveNotice.type === 'ok' ? 'text-emerald-700' : 'text-rose-600'
              }`}
            >
              {saveNotice.text}
            </span>
          )}
          <button
            type="button"
            onClick={handleResetActiveSection}
            className="h-9 px-3 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-xs font-medium text-slate-700 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5 text-slate-500" />
            <span>Reset section</span>
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={!isDirty || saving || (companyDirty && !companyValidation.ok)}
            className="h-9 px-4 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save changes'}</span>
          </button>
        </div>
      </div>

      {mobileView === 'menu' ? (
        <SettingsHome
          sections={visibleSections.map((sec) => ({
            ...sec,
            summary: sectionSummary(sec.id)
          }))}
          isAdmin={isAdmin}
          onSelect={handleSelectSection}
          onOpenUsersAdmin={onOpenUsersAdmin}
        />
      ) : (
      <div className="grid grid-cols-1 md:grid-cols-[248px_1fr] gap-4 items-start">
        {/* Left Navigation (Always visible md+; Mobile visible when mobileView === 'menu') */}
        <nav
          aria-label="Settings sections"
          className="hidden md:block bg-white border border-slate-200 rounded-xl p-1.5 space-y-0.5"
        >
          {visibleSections.map((sec) => {
            const Icon = sec.icon;
            const active = activeSection === sec.id;
            return (
              <button
                key={sec.id}
                type="button"
                onClick={() => handleSelectSection(sec.id)}
                className={`w-full min-h-[48px] md:min-h-[40px] px-3 py-2 rounded-lg flex items-center justify-between gap-2 text-left cursor-pointer transition-colors ${
                  active
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${active ? 'text-sky-400' : 'text-slate-400'}`}
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-semibold truncate">{sec.label}</div>
                    <div
                      className={`text-[11px] truncate tabular-nums ${
                        active ? 'text-slate-300' : 'text-slate-400'
                      }`}
                    >
                      {sectionSummary(sec.id)}
                    </div>
                  </div>
                </div>
                <ChevronRight
                  className={`w-4 h-4 md:hidden shrink-0 ${
                    active ? 'text-slate-300' : 'text-slate-400'
                  }`}
                />
              </button>
            );
          })}

          {!isAdmin && (
            <div className="px-3 py-2.5 mt-1 border-t border-slate-100 text-[11px] text-slate-500">
              Company defaults are managed by Admin users.
            </div>
          )}

          {isAdmin && onOpenUsersAdmin && (
            <div className="pt-1.5 mt-1.5 border-t border-slate-100 space-y-0.5">
              <button
                type="button"
                onClick={onOpenUsersAdmin}
                className="w-full min-h-[44px] md:min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-between cursor-pointer"
              >
                <span>Team</span>
                <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
              </button>
            </div>
          )}
        </nav>

        {/* Right Detail Panel */}
        <section
          className={`${
            mobileView === 'detail' ? 'block' : 'hidden md:block'
          } bg-white border border-slate-200 rounded-xl p-4 sm:p-5 space-y-5 text-xs`}
        >
          <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <h2 className="text-sm font-bold text-slate-900">{currentSectionMeta.label}</h2>
            <button
              type="button"
              onClick={handleResetActiveSection}
              className="md:hidden min-h-[36px] px-2.5 rounded-lg border border-slate-200 text-slate-600 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 rounded-lg bg-slate-50 border border-slate-200 p-2.5">
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">What it changes</div>
              <div className="text-[11px] text-slate-700 leading-snug mt-0.5">
                {SECTION_FACTS[activeSection].changes}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Default</div>
              <div className="text-[11px] text-slate-700 leading-snug mt-0.5">
                {SECTION_FACTS[activeSection].fallback}
              </div>
            </div>
            <div>
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">Who can edit</div>
              <div className="text-[11px] text-slate-700 leading-snug mt-0.5">
                {SECTION_FACTS[activeSection].editor}
              </div>
            </div>
          </div>

          {companyDirty && !companyValidation.ok && (
            <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 space-y-1">
              {companyValidation.errors.map((err) => (
                <div key={err}>{err}</div>
              ))}
            </div>
          )}

          {/* TOOL SETTINGS: ONE SHORT PAGE PER TOOL */}
          {isAdmin &&
            (['quoting', 'takeoff', 'ordering', 'crm', 'numbering'] as ToolSettingsSectionId[]).includes(
              activeSection as ToolSettingsSectionId
            ) && (
              <ToolSettingsPages
                section={activeSection as ToolSettingsSectionId}
                draft={draftCompany}
                onChange={setDraftCompany}
              />
            )}

          {/* 0. BUSINESS DETAILS */}
          {activeSection === 'business' && isAdmin && (
            <BusinessDetailsSection draft={draftCompany} onChange={setDraftCompany} />
          )}

          {/* 1. PERSONAL */}
          {activeSection === 'personal' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Full Name</label>
                  <input
                    type="text"
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Phone</label>
                  <input
                    type="tel"
                    value={draftPersonal.phone}
                    onChange={(e) =>
                      setDraftPersonal((p) => ({ ...p, phone: e.target.value }))
                    }
                    placeholder="+64 21 000 0000"
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 font-mono tabular-nums focus:outline-none focus:border-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">UI Density</label>
                  <select
                    value={draftPersonal.uiDensity}
                    onChange={(e) =>
                      setDraftPersonal((p) => ({
                        ...p,
                        uiDensity: e.target.value === 'compact' ? 'compact' : 'comfortable'
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 cursor-pointer"
                  >
                    <option value="comfortable">Comfortable</option>
                    <option value="compact">Compact</option>
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Personal Default Pitch (°)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={65}
                    step={0.5}
                    value={draftPersonal.defaultPitchDeg}
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (Number.isFinite(val)) {
                        setDraftPersonal((p) => ({
                          ...p,
                          defaultPitchDeg: Math.min(65, Math.max(1, val))
                        }));
                      }
                    }}
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Pitch Units</label>
                  <select
                    value={draftPersonal.pitchUnit}
                    onChange={(e) =>
                      setDraftPersonal((p) => ({
                        ...p,
                        pitchUnit: e.target.value === 'slope_ratio' ? 'slope_ratio' : 'deg'
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 cursor-pointer"
                  >
                    <option value="deg">Degrees (°)</option>
                    <option value="slope_ratio">Slope Ratio (1:N)</option>
                  </select>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Notifications
                </div>
                <label className="min-h-[44px] sm:min-h-0 flex items-center justify-between gap-3 py-1 cursor-pointer">
                  <span className="text-slate-700">Approval queue &amp; QA sign-off alerts</span>
                  <input
                    type="checkbox"
                    checked={draftPersonal.emailApprovalAlerts}
                    onChange={(e) =>
                      setDraftPersonal((p) => ({ ...p, emailApprovalAlerts: e.target.checked }))
                    }
                    className="w-4 h-4 accent-sky-700 cursor-pointer"
                  />
                </label>
                <label className="min-h-[44px] sm:min-h-0 flex items-center justify-between gap-3 py-1 cursor-pointer">
                  <span className="text-slate-700">Field site-visit photo &amp; log updates</span>
                  <input
                    type="checkbox"
                    checked={draftPersonal.siteUpdateAlerts}
                    onChange={(e) =>
                      setDraftPersonal((p) => ({ ...p, siteUpdateAlerts: e.target.checked }))
                    }
                    className="w-4 h-4 accent-sky-700 cursor-pointer"
                  />
                </label>
                <label className="min-h-[44px] sm:min-h-0 flex items-center justify-between gap-3 py-1 cursor-pointer">
                  <span className="text-slate-700">Flashing workshop cut-list alerts</span>
                  <input
                    type="checkbox"
                    checked={draftPersonal.flashingWorkshopAlerts}
                    onChange={(e) =>
                      setDraftPersonal((p) => ({ ...p, flashingWorkshopAlerts: e.target.checked }))
                    }
                    className="w-4 h-4 accent-sky-700 cursor-pointer"
                  />
                </label>
              </div>

              {onOpenAccount && (
                <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3">
                  <span className="text-slate-500">
                    Google Drive folders, workspace session &amp; role info
                  </span>
                  <button
                    type="button"
                    onClick={onOpenAccount}
                    className="min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-800 font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <span>Account &amp; Drive</span>
                    <ExternalLink className="w-3.5 h-3.5 text-slate-500" />
                  </button>
                </div>
              )}
            </div>
          )}

          {/* 2. COMPANY PROFILE */}
          {activeSection === 'company' && isAdmin && (
            <div className="space-y-5">
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                Trading name is edited once in Business details and used on every document.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Workmanship Warranty (years)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={draftCompany.companyProfile.warrantyYears}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        companyProfile: {
                          ...c.companyProfile,
                          warrantyYears: Number(e.target.value) || 1
                        }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    LBP Supervisor Name
                  </label>
                  <input
                    type="text"
                    value={draftCompany.companyProfile.lbpSupervisorName}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        companyProfile: {
                          ...c.companyProfile,
                          lbpSupervisorName: e.target.value
                        }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">LBP Licence No.</label>
                  <input
                    type="text"
                    value={draftCompany.companyProfile.lbpNumber}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        companyProfile: { ...c.companyProfile, lbpNumber: e.target.value }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Default Region</label>
                  <select
                    value={draftCompany.companyProfile.defaultRegion}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        companyProfile: { ...c.companyProfile, defaultRegion: e.target.value }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 cursor-pointer"
                  >
                    {draftCompany.companyProfile.regionsServed.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Default Wind Zone
                  </label>
                  <select
                    value={draftCompany.companyProfile.defaultWindZone}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        companyProfile: {
                          ...c.companyProfile,
                          defaultWindZone: e.target.value as WindZone
                        }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 cursor-pointer"
                  >
                    {WIND_ZONES.map((z) => (
                      <option key={z} value={z}>
                        {z}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Default Exposure Zone
                  </label>
                  <select
                    value={draftCompany.companyProfile.defaultExposureZone}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        companyProfile: {
                          ...c.companyProfile,
                          defaultExposureZone: e.target.value as ExposureZone
                        }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 cursor-pointer"
                  >
                    {EXPOSURE_ZONES.map((z) => (
                      <option key={z} value={z}>
                        {z}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Regions Served
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {draftCompany.companyProfile.regionsServed.map((region) => (
                    <span
                      key={region}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-slate-800 font-medium"
                    >
                      <span>{region}</span>
                      {draftCompany.companyProfile.regionsServed.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraftCompany((c) => {
                              const nextRegions = c.companyProfile.regionsServed.filter(
                                (r) => r !== region
                              );
                              return {
                                ...c,
                                companyProfile: {
                                  ...c.companyProfile,
                                  regionsServed: nextRegions,
                                  defaultRegion:
                                    c.companyProfile.defaultRegion === region
                                      ? nextRegions[0]
                                      : c.companyProfile.defaultRegion
                                }
                              };
                            })
                          }
                          className="text-slate-400 hover:text-rose-600 cursor-pointer"
                          aria-label={`Remove ${region}`}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      )}
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newRegionText}
                    onChange={(e) => setNewRegionText(e.target.value)}
                    placeholder="Add NZ region (e.g. Hawkes Bay)"
                    className="flex-1 min-h-[44px] sm:min-h-0 px-3 py-1.5 border border-slate-200 rounded-lg text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = newRegionText.trim();
                      if (!clean) return;
                      if (draftCompany.companyProfile.regionsServed.includes(clean)) return;
                      setDraftCompany((c) => ({
                        ...c,
                        companyProfile: {
                          ...c.companyProfile,
                          regionsServed: [...c.companyProfile.regionsServed, clean]
                        }
                      }));
                      setNewRegionText('');
                    }}
                    className="min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 3. JOBS & PIPELINE */}
          {activeSection === 'jobs' && isAdmin && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Default Stage on New Job
                  </label>
                  <select
                    value={draftCompany.jobsPipeline.defaultStageOnCreate}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        jobsPipeline: {
                          ...c.jobsPipeline,
                          defaultStageOnCreate: e.target.value as JobWorkflowStage
                        }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 bg-white border border-slate-200 rounded-lg text-slate-900 cursor-pointer"
                  >
                    {STAGE_ORDER.map((stage) => (
                      <option key={stage} value={stage}>
                        {STAGE_META[stage].label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Visible Board Columns
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {STAGE_ORDER.map((stage) => {
                    const checked =
                      draftCompany.jobsPipeline.visibleBoardColumns.includes(stage);
                    return (
                      <button
                        key={stage}
                        type="button"
                        onClick={() =>
                          setDraftCompany((c) => {
                            const exists = c.jobsPipeline.visibleBoardColumns.includes(stage);
                            const nextCols = exists
                              ? c.jobsPipeline.visibleBoardColumns.filter((s) => s !== stage)
                              : STAGE_ORDER.filter(
                                  (s) =>
                                    s === stage ||
                                    c.jobsPipeline.visibleBoardColumns.includes(s)
                                );
                            return {
                              ...c,
                              jobsPipeline: {
                                ...c.jobsPipeline,
                                visibleBoardColumns: nextCols
                              }
                            };
                          })
                        }
                        className={`min-h-[44px] sm:min-h-[36px] px-2.5 py-1.5 rounded-lg border text-left flex items-center justify-between gap-2 cursor-pointer ${
                          checked
                            ? 'bg-slate-900 text-white border-slate-900 font-semibold'
                            : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                        }`}
                      >
                        <span className="truncate">{STAGE_META[stage].shortLabel}</span>
                        {checked && <Check className="w-3.5 h-3.5 text-sky-400 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Job Types &amp; Categories
                </div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {draftCompany.jobsPipeline.jobTypes.map((jt) => (
                    <div
                      key={jt.id}
                      className="p-2.5 flex flex-col sm:flex-row sm:items-center gap-2 justify-between"
                    >
                      <div className="flex items-center gap-2 flex-1 min-w-0">
                        <input
                          type="checkbox"
                          checked={jt.active}
                          onChange={(e) =>
                            setDraftCompany((c) => ({
                              ...c,
                              jobsPipeline: {
                                ...c.jobsPipeline,
                                jobTypes: c.jobsPipeline.jobTypes.map((item) =>
                                  item.id === jt.id ? { ...item, active: e.target.checked } : item
                                )
                              }
                            }))
                          }
                          aria-label={`Enable ${jt.label}`}
                          className="w-4 h-4 accent-sky-700 cursor-pointer shrink-0"
                        />
                        <input
                          type="text"
                          value={jt.label}
                          onChange={(e) =>
                            setDraftCompany((c) => ({
                              ...c,
                              jobsPipeline: {
                                ...c.jobsPipeline,
                                jobTypes: c.jobsPipeline.jobTypes.map((item) =>
                                  item.id === jt.id ? { ...item, label: e.target.value } : item
                                )
                              }
                            }))
                          }
                          className="min-w-0 flex-1 px-2.5 py-1.5 border border-slate-200 rounded-md text-slate-900"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <select
                          value={jt.category}
                          onChange={(e) =>
                            setDraftCompany((c) => ({
                              ...c,
                              jobsPipeline: {
                                ...c.jobsPipeline,
                                jobTypes: c.jobsPipeline.jobTypes.map((item) =>
                                  item.id === jt.id
                                    ? { ...item, category: e.target.value as ProjectCategory }
                                    : item
                                )
                              }
                            }))
                          }
                          className="px-2.5 py-1.5 border border-slate-200 rounded-md bg-white text-slate-800 cursor-pointer"
                        >
                          {PROJECT_CATEGORIES.map((cat) => (
                            <option key={cat} value={cat}>
                              {cat}
                            </option>
                          ))}
                        </select>
                        <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 cursor-pointer whitespace-nowrap">
                          <input
                            type="checkbox"
                            checked={Boolean(jt.isReRoof)}
                            onChange={(e) =>
                              setDraftCompany((c) => ({
                                ...c,
                                jobsPipeline: {
                                  ...c.jobsPipeline,
                                  jobTypes: c.jobsPipeline.jobTypes.map((item) =>
                                    item.id === jt.id
                                      ? { ...item, isReRoof: e.target.checked }
                                      : item
                                  )
                                }
                              }))
                            }
                            className="accent-sky-700"
                          />
                          <span>Re-roof</span>
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newJobTypeLabel}
                    onChange={(e) => setNewJobTypeLabel(e.target.value)}
                    placeholder="Add custom job type (e.g. Heritage Zinc)"
                    className="flex-1 min-h-[44px] sm:min-h-0 px-3 py-1.5 border border-slate-200 rounded-lg text-slate-900"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = newJobTypeLabel.trim();
                      if (!clean) return;
                      const id = clean.toLowerCase().replace(/[^a-z0-9]+/g, '_');
                      setDraftCompany((c) => ({
                        ...c,
                        jobsPipeline: {
                          ...c.jobsPipeline,
                          jobTypes: [
                            ...c.jobsPipeline.jobTypes,
                            {
                              id: `${id}_${Date.now().toString().slice(-3)}`,
                              label: clean,
                              category: 'Architectural Bespoke',
                              isReRoof: false,
                              active: true
                            }
                          ]
                        }
                      }));
                      setNewJobTypeLabel('');
                    }}
                    className="min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* 4. SCHEDULE */}
          {activeSection === 'schedule' && isAdmin && (
            <div className="space-y-5">
              <div>
                <div className="font-semibold text-slate-700 mb-2">Working Week</div>
                <div className="grid grid-cols-4 sm:grid-cols-7 gap-1.5">
                  {WORKING_DAY_LABELS.map((d) => {
                    const enabled = draftCompany.schedule.workingDays[d.key];
                    return (
                      <button
                        key={d.key}
                        type="button"
                        onClick={() =>
                          setDraftCompany((c) => ({
                            ...c,
                            schedule: {
                              ...c.schedule,
                              workingDays: {
                                ...c.schedule.workingDays,
                                [d.key]: !enabled
                              }
                            }
                          }))
                        }
                        className={`min-h-[44px] sm:min-h-[36px] rounded-lg border font-semibold cursor-pointer ${
                          enabled
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {d.shortLabel}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Day Start</label>
                  <input
                    type="time"
                    value={draftCompany.schedule.dayStart}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        schedule: { ...c.schedule, dayStart: e.target.value }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Day End</label>
                  <input
                    type="time"
                    value={draftCompany.schedule.dayEnd}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        schedule: { ...c.schedule, dayEnd: e.target.value }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Default Block (hrs)
                  </label>
                  <input
                    type="number"
                    min={0.5}
                    max={24}
                    step={0.5}
                    value={draftCompany.schedule.defaultDurationHours}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        schedule: {
                          ...c.schedule,
                          defaultDurationHours: Number(e.target.value) || 1
                        }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Default View
                  </label>
                  <select
                    value={draftCompany.schedule.defaultView}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        schedule: {
                          ...c.schedule,
                          defaultView: e.target.value as ScheduleCalendarViewMode
                        }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg bg-white cursor-pointer"
                  >
                    <option value="week_grid">Week Grid</option>
                    <option value="crew_lanes">Crew Lanes</option>
                    <option value="list">Agenda List</option>
                  </select>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Crew Labels
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {draftCompany.schedule.crewLabels.map((crew) => (
                    <span
                      key={crew}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 border border-slate-200 text-slate-800 font-medium"
                    >
                      <span>{crew}</span>
                      <button
                        type="button"
                        onClick={() =>
                          setDraftCompany((c) => ({
                            ...c,
                            schedule: {
                              ...c.schedule,
                              crewLabels: c.schedule.crewLabels.filter((x) => x !== crew)
                            }
                          }))
                        }
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                        aria-label={`Remove ${crew}`}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newCrewText}
                    onChange={(e) => setNewCrewText(e.target.value)}
                    placeholder="Add crew label (e.g. Crew Charlie)"
                    className="flex-1 min-h-[44px] sm:min-h-0 px-3 py-1.5 border border-slate-200 rounded-lg"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const clean = newCrewText.trim();
                      if (!clean || draftCompany.schedule.crewLabels.includes(clean)) return;
                      setDraftCompany((c) => ({
                        ...c,
                        schedule: {
                          ...c.schedule,
                          crewLabels: [...c.schedule.crewLabels, clean]
                        }
                      }));
                      setNewCrewText('');
                    }}
                    className="min-h-[44px] sm:min-h-0 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add</span>
                  </button>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Schedule Event Types
                </div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {draftCompany.schedule.eventTypes.map((et) => (
                    <div key={et.id} className="p-2.5 flex items-center gap-3">
                      <input
                        type="checkbox"
                        checked={et.active}
                        onChange={(e) =>
                          setDraftCompany((c) => ({
                            ...c,
                            schedule: {
                              ...c.schedule,
                              eventTypes: c.schedule.eventTypes.map((item) =>
                                item.id === et.id ? { ...item, active: e.target.checked } : item
                              )
                            }
                          }))
                        }
                        className="w-4 h-4 accent-sky-700 cursor-pointer shrink-0"
                      />
                      <input
                        type="text"
                        value={et.label}
                        onChange={(e) =>
                          setDraftCompany((c) => ({
                            ...c,
                            schedule: {
                              ...c.schedule,
                              eventTypes: c.schedule.eventTypes.map((item) =>
                                item.id === et.id ? { ...item, label: e.target.value } : item
                              )
                            }
                          }))
                        }
                        className="flex-1 px-2.5 py-1 border border-slate-200 rounded-md"
                      />
                      <span className="font-mono text-[11px] text-slate-400 hidden sm:inline">
                        {et.id}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 5. ROLL FORMING */}
          {activeSection === 'roll_forming' && isAdmin && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Default Lead Time (days)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={60}
                    value={draftCompany.rollForming.defaultLeadDays}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        rollForming: {
                          ...c.rollForming,
                          defaultLeadDays: Math.max(0, Number(e.target.value) || 0)
                        }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Max Practical Run (m)
                  </label>
                  <input
                    type="number"
                    min={2}
                    max={40}
                    step={0.5}
                    value={draftCompany.rollForming.maxRunLengthM}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        rollForming: {
                          ...c.rollForming,
                          maxRunLengthM: Number(e.target.value) || 2
                        }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg font-mono tabular-nums"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Booking Offset (days)
                  </label>
                  <input
                    type="number"
                    min={0}
                    max={30}
                    value={draftCompany.rollForming.bookingOffsetDays}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        rollForming: {
                          ...c.rollForming,
                          bookingOffsetDays: Math.max(0, Number(e.target.value) || 0)
                        }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg font-mono tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Workshop Location / Bay
                </label>
                <input
                  type="text"
                  value={draftCompany.rollForming.workshopLocation}
                  onChange={(e) =>
                    setDraftCompany((c) => ({
                      ...c,
                      rollForming: { ...c.rollForming, workshopLocation: e.target.value }
                    }))
                  }
                  className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Coil Handling &amp; Tray Unload Notes Default
                </label>
                <textarea
                  rows={3}
                  value={draftCompany.rollForming.coilHandlingNotesDefault}
                  onChange={(e) =>
                    setDraftCompany((c) => ({
                      ...c,
                      rollForming: { ...c.rollForming, coilHandlingNotesDefault: e.target.value }
                    }))
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>

              <label className="min-h-[44px] sm:min-h-0 flex items-center justify-between gap-3 pt-2 border-t border-slate-100 cursor-pointer">
                <span className="text-slate-700 font-medium">
                  Require scheduled roll-forming date before dispatching order packs
                </span>
                <input
                  type="checkbox"
                  checked={draftCompany.rollForming.requireRollFormDateBeforeOrderLock}
                  onChange={(e) =>
                    setDraftCompany((c) => ({
                      ...c,
                      rollForming: {
                        ...c.rollForming,
                        requireRollFormDateBeforeOrderLock: e.target.checked
                      }
                    }))
                  }
                  className="w-4 h-4 accent-sky-700 cursor-pointer"
                />
              </label>
            </div>
          )}

          {/* 6. DELIVERY */}
          {activeSection === 'delivery' && isAdmin && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Default Delivery Method
                  </label>
                  <select
                    value={draftCompany.delivery.defaultMethodId}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        delivery: { ...c.delivery, defaultMethodId: e.target.value }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg bg-white cursor-pointer"
                  >
                    {enabledDeliveryMethods.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Default Site Access Note
                  </label>
                  <input
                    type="text"
                    value={draftCompany.delivery.defaultSiteAccessNote}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        delivery: { ...c.delivery, defaultSiteAccessNote: e.target.value }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                  Delivery Methods &amp; Lead Times
                </div>
                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {draftCompany.delivery.methods.map((method) => (
                    <div key={method.id} className="p-3 space-y-2.5">
                      <div className="flex flex-col sm:flex-row sm:items-center gap-2 justify-between">
                        <div className="flex items-center gap-2 flex-1 min-w-0">
                          <input
                            type="checkbox"
                            checked={method.enabled}
                            onChange={(e) =>
                              setDraftCompany((c) => {
                                const updated = c.delivery.methods.map((m) =>
                                  m.id === method.id ? { ...m, enabled: e.target.checked } : m
                                );
                                const nextDefault = updated.some(
                                  (m) => m.enabled && m.id === c.delivery.defaultMethodId
                                )
                                  ? c.delivery.defaultMethodId
                                  : updated.find((m) => m.enabled)?.id || c.delivery.defaultMethodId;
                                return {
                                  ...c,
                                  delivery: {
                                    ...c.delivery,
                                    methods: updated,
                                    defaultMethodId: nextDefault
                                  }
                                };
                              })
                            }
                            aria-label={`Enable ${method.label}`}
                            className="w-4 h-4 accent-sky-700 cursor-pointer shrink-0"
                          />
                          <input
                            type="text"
                            value={method.label}
                            onChange={(e) =>
                              setDraftCompany((c) => ({
                                ...c,
                                delivery: {
                                  ...c.delivery,
                                  methods: c.delivery.methods.map((m) =>
                                    m.id === method.id ? { ...m, label: e.target.value } : m
                                  )
                                }
                              }))
                            }
                            className="flex-1 min-w-0 px-2.5 py-1.5 border border-slate-200 rounded-md font-semibold text-slate-900"
                          />
                        </div>

                        <div className="flex items-center gap-2">
                          <select
                            value={method.orderUrgency}
                            onChange={(e) =>
                              setDraftCompany((c) => ({
                                ...c,
                                delivery: {
                                  ...c.delivery,
                                  methods: c.delivery.methods.map((m) =>
                                    m.id === method.id
                                      ? {
                                          ...m,
                                          orderUrgency: e.target
                                            .value as OnsiteMaterialOrder['urgency']
                                        }
                                      : m
                                  )
                                }
                              }))
                            }
                            className="px-2 py-1.5 border border-slate-200 rounded-md bg-white cursor-pointer"
                          >
                            {ORDER_URGENCY_OPTIONS.map((urg) => (
                              <option key={urg} value={urg}>
                                {urg}
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={0}
                              max={30}
                              value={method.defaultLeadDays}
                              onChange={(e) =>
                                setDraftCompany((c) => ({
                                  ...c,
                                  delivery: {
                                    ...c.delivery,
                                    methods: c.delivery.methods.map((m) =>
                                      m.id === method.id
                                        ? {
                                            ...m,
                                            defaultLeadDays: Math.max(
                                              0,
                                              Number(e.target.value) || 0
                                            )
                                          }
                                        : m
                                    )
                                  }
                                }))
                              }
                              className="w-16 px-2 py-1.5 border border-slate-200 rounded-md font-mono tabular-nums text-right"
                            />
                            <span className="text-slate-500">d</span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-4 pl-6 text-[11px] text-slate-600">
                        <input
                          type="text"
                          value={method.carrierHint}
                          onChange={(e) =>
                            setDraftCompany((c) => ({
                              ...c,
                              delivery: {
                                ...c.delivery,
                                methods: c.delivery.methods.map((m) =>
                                  m.id === method.id ? { ...m, carrierHint: e.target.value } : m
                                )
                              }
                            }))
                          }
                          placeholder="Carrier / dispatch hint"
                          className="flex-1 min-w-[160px] px-2 py-1 border border-slate-200 rounded-md text-slate-700"
                        />
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={method.requiresCraneBooking}
                            onChange={(e) =>
                              setDraftCompany((c) => ({
                                ...c,
                                delivery: {
                                  ...c.delivery,
                                  methods: c.delivery.methods.map((m) =>
                                    m.id === method.id
                                      ? { ...m, requiresCraneBooking: e.target.checked }
                                      : m
                                  )
                                }
                              }))
                            }
                            className="accent-sky-700"
                          />
                          <span>Requires crane booking</span>
                        </label>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={method.requiresAccessNote}
                            onChange={(e) =>
                              setDraftCompany((c) => ({
                                ...c,
                                delivery: {
                                  ...c.delivery,
                                  methods: c.delivery.methods.map((m) =>
                                    m.id === method.id
                                      ? { ...m, requiresAccessNote: e.target.checked }
                                      : m
                                  )
                                }
                              }))
                            }
                            className="accent-sky-700"
                          />
                          <span>Requires access note</span>
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* 7. CATALOGUE & COMMERCIAL */}
          {activeSection === 'catalogue' && isAdmin && (
            <div className="space-y-4">
              <div className="p-3.5 rounded-lg bg-slate-50 border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-900">
                    Rates, Profiles &amp; Flashing Price Book
                  </div>
                  <div className="text-slate-500">
                    Manage wholesale coil rates, flashing girth tiers, and labour multipliers in Price Book.
                  </div>
                </div>
                {onOpenCatalogue && (
                  <button
                    type="button"
                    onClick={onOpenCatalogue}
                    className="min-h-[44px] sm:min-h-0 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <span>Open Price Book</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Default Roofing Profile
                  </label>
                  <select
                    value={draftCompany.catalogueDefaults.defaultProfile}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        catalogueDefaults: {
                          ...c.catalogueDefaults,
                          defaultProfile: e.target.value as RoofingProfile
                        }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg bg-white cursor-pointer"
                  >
                    {PROFILE_OPTIONS.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Default Coil Material
                  </label>
                  <select
                    value={draftCompany.catalogueDefaults.defaultMaterial}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        catalogueDefaults: {
                          ...c.catalogueDefaults,
                          defaultMaterial: e.target.value as CoilMaterial
                        }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg bg-white cursor-pointer"
                  >
                    {MATERIAL_OPTIONS.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Default Supplier Branch
                  </label>
                  <select
                    value={draftCompany.catalogueDefaults.defaultSupplier}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        catalogueDefaults: {
                          ...c.catalogueDefaults,
                          defaultSupplier: e.target.value as OnsiteMaterialOrder['supplier']
                        }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg bg-white cursor-pointer"
                  >
                    {supplierBranchOptions.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Commercial defaults: GST, validity, numbering, margins */}
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div>
                  <div className="font-semibold text-slate-900">Commercial defaults</div>
                  <div className="text-slate-500">
                    Quote numbering, margin, deposit and rounding used by every quote and proposal. GST rate, quote validity and default quote terms live in Business details.
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Deposit (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step={1}
                      value={draftCompany.commercial.depositPercent}
                      onChange={(e) => updateCommercial({ depositPercent: Number(e.target.value) })}
                      className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Quote Number Prefix</label>
                    <input
                      type="text"
                      value={draftCompany.commercial.quoteNumberPrefix}
                      onChange={(e) => updateCommercial({ quoteNumberPrefix: e.target.value })}
                      className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Next Quote Number</label>
                    <input
                      type="number"
                      min={1}
                      max={999999}
                      step={1}
                      value={draftCompany.commercial.quoteNumberNext}
                      onChange={(e) => updateCommercial({ quoteNumberNext: Number(e.target.value) })}
                      className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Price Rounding</label>
                    <select
                      value={draftCompany.commercial.roundingMode}
                      onChange={(e) => updateCommercial({ roundingMode: e.target.value as RoundingMode })}
                      className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg bg-white cursor-pointer"
                    >
                      {(Object.keys(ROUNDING_MODE_LABELS) as RoundingMode[]).map((mode) => (
                        <option key={mode} value={mode}>
                          {ROUNDING_MODE_LABELS[mode]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Default Markup (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={300}
                      step={0.5}
                      value={draftCompany.commercial.defaultMarkupPercent}
                      onChange={(e) => updateCommercial({ defaultMarkupPercent: Number(e.target.value) })}
                      className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Default Margin (%)</label>
                    <input
                      type="number"
                      min={0}
                      max={95}
                      step={0.5}
                      value={draftCompany.commercial.defaultMarginPercent}
                      onChange={(e) => updateCommercial({ defaultMarginPercent: Number(e.target.value) })}
                      className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg bg-white"
                    />
                  </div>

                  <label className="flex items-end gap-2 pb-2 cursor-pointer min-h-[44px]">
                    <input
                      type="checkbox"
                      checked={draftCompany.commercial.showCents}
                      onChange={(e) => updateCommercial({ showCents: e.target.checked })}
                      className="w-4 h-4 accent-slate-900 cursor-pointer"
                    />
                    <span className="text-slate-700 font-semibold">Show cents on quote totals</span>
                  </label>
                </div>
              </div>

              {/* Proposal defaults: inclusions, exclusions, milestones and terms */}
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div>
                  <div className="font-semibold text-slate-900">Proposal defaults</div>
                  <div className="text-slate-500">
                    These values fill every new proposal. Each quote keeps its own copy, so you can
                    adjust one quote after it is saved.
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Default template</label>
                    <select
                      value={draftCompany.proposal.template}
                      onChange={(e) =>
                        updateProposal({ template: e.target.value as CompanySettings['proposal']['template'] })
                      }
                      className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg bg-white cursor-pointer"
                    >
                      {PROPOSAL_TEMPLATE_OPTIONS.map((option) => (
                        <option key={option} value={option}>
                          {PROPOSAL_TEMPLATE_LABELS[option]}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Default detail level</label>
                    <select
                      value={draftCompany.proposal.detailLevel}
                      onChange={(e) =>
                        updateProposal({
                          detailLevel: e.target.value as CompanySettings['proposal']['detailLevel']
                        })
                      }
                      className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg bg-white cursor-pointer"
                    >
                      {PROPOSAL_DETAIL_OPTIONS.map((option) => (
                        <option key={option} value={option}>
                          {PROPOSAL_DETAIL_LABELS[option]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Inclusions (one per line)
                    </label>
                    <textarea
                      rows={6}
                      value={draftCompany.proposal.inclusions.join('\n')}
                      onChange={(e) => updateProposal({ inclusions: linesToItems(e.target.value) })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-xs"
                    />
                  </div>

                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Exclusions (one per line)
                    </label>
                    <textarea
                      rows={6}
                      value={draftCompany.proposal.exclusions.join('\n')}
                      onChange={(e) => updateProposal({ exclusions: linesToItems(e.target.value) })}
                      className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <label className="block font-semibold text-slate-700">Payment milestones</label>
                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        value={
                          MILESTONE_PRESETS.find(
                            (preset) =>
                              preset.milestones
                                .map((m) => `${m.stage}:${m.percentage}`)
                                .join('|') ===
                              draftCompany.proposal.paymentMilestones
                                .map((m) => `${m.stage}:${m.percentage}`)
                                .join('|')
                          )?.id ?? 'custom'
                        }
                        onChange={(e) => {
                          const preset = MILESTONE_PRESETS.find((p) => p.id === e.target.value);
                          if (preset) {
                            updateProposal({
                              paymentMilestones: preset.milestones.map((m) => ({ ...m }))
                            });
                          }
                        }}
                        className="min-h-[40px] px-3 border border-slate-200 rounded-lg bg-white text-xs cursor-pointer"
                      >
                        <option value="custom">Custom</option>
                        {MILESTONE_PRESETS.map((preset) => (
                          <option key={preset.id} value={preset.id}>
                            {preset.label}
                          </option>
                        ))}
                      </select>
                      <span
                        className={`text-xs font-mono font-semibold ${
                          Math.abs(milestonePercentTotal(draftCompany.proposal.paymentMilestones) - 100) < 0.01
                            ? 'text-emerald-700'
                            : 'text-red-600'
                        }`}
                      >
                        Total {milestonePercentTotal(draftCompany.proposal.paymentMilestones)}%
                      </span>
                    </div>
                  </div>

                  {draftCompany.proposal.paymentMilestones.map((milestone, index) => (
                    <div
                      key={index}
                      className="grid grid-cols-1 sm:grid-cols-[1.4fr_5rem_2fr_auto] gap-2 items-center"
                    >
                      <input
                        type="text"
                        aria-label="Milestone name"
                        value={milestone.stage}
                        onChange={(e) => updateMilestone(index, { stage: e.target.value })}
                        className="min-h-[40px] px-3 border border-slate-200 rounded-lg bg-white text-xs font-semibold"
                      />
                      <input
                        type="number"
                        aria-label="Milestone percentage"
                        min={0}
                        max={100}
                        step={1}
                        value={milestone.percentage}
                        onChange={(e) => updateMilestone(index, { percentage: Number(e.target.value) })}
                        className="min-h-[40px] px-2 border border-slate-200 rounded-lg bg-white text-xs"
                      />
                      <input
                        type="text"
                        aria-label="Milestone description"
                        value={milestone.description}
                        onChange={(e) => updateMilestone(index, { description: e.target.value })}
                        className="min-h-[40px] px-3 border border-slate-200 rounded-lg bg-white text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => removeMilestone(index)}
                        aria-label="Remove milestone"
                        className="inline-flex items-center justify-center w-9 h-9 rounded-lg border border-slate-200 text-slate-500 hover:text-red-600 hover:border-red-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={addMilestone}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-3 rounded-lg border border-slate-300 text-slate-700 text-xs font-semibold hover:bg-slate-50 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add milestone
                  </button>
                </div>

                <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-600">
                  Default quote terms are edited once in Business details and printed on every proposal.
                </div>
              </div>

              {/* Supplier register: branches, lead days and freight */}
              <div className="pt-3 border-t border-slate-200 space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                  <div>
                    <div className="font-semibold text-slate-900">Suppliers, branches &amp; freight</div>
                    <div className="text-slate-500">
                      Branch names become the supplier options on material orders. Lead days and freight
                      travel with each branch.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={addSupplier}
                    className="inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add supplier
                  </button>
                </div>

                {draftCompany.supplierRegister.length === 0 && (
                  <div className="text-xs text-slate-500 border border-dashed border-slate-300 rounded-lg p-4 text-center">
                    No suppliers yet. Add one to set branch lead days and freight.
                  </div>
                )}

                {draftCompany.supplierRegister.map((supplier) => (
                  <div key={supplier.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={supplier.name}
                        aria-label="Supplier name"
                        onChange={(e) =>
                          updateSupplierRegister(
                            draftCompany.supplierRegister.map((s) =>
                              s.id === supplier.id ? { ...s, name: e.target.value } : s
                            )
                          )
                        }
                        className="flex-1 min-w-[160px] min-h-[40px] px-3 rounded-lg border border-slate-200 bg-white text-xs font-semibold"
                      />
                      <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={supplier.active}
                          onChange={(e) =>
                            updateSupplierRegister(
                              draftCompany.supplierRegister.map((s) =>
                                s.id === supplier.id ? { ...s, active: e.target.checked } : s
                              )
                            )
                          }
                          className="w-4 h-4 accent-slate-900 cursor-pointer"
                        />
                        Active
                      </label>
                      <button
                        type="button"
                        onClick={() => addBranch(supplier.id)}
                        className="min-h-[36px] px-2.5 rounded-lg border border-slate-300 bg-white text-[11px] font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer"
                      >
                        Add branch
                      </button>
                      <button
                        type="button"
                        onClick={() => removeSupplier(supplier.id)}
                        aria-label={`Remove ${supplier.name || 'supplier'}`}
                        className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white text-slate-500 hover:text-rose-700 hover:border-rose-300 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    {supplier.branches.length === 0 && (
                      <div className="text-[11px] text-slate-500">No branches yet.</div>
                    )}

                    {supplier.branches.map((branch) => (
                      <div
                        key={branch.id}
                        className="rounded-md border border-slate-200 bg-white p-2 space-y-2"
                      >
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                          <label className="col-span-2 sm:col-span-1 text-[10px] font-semibold text-slate-500">
                            Branch name
                            <input
                              type="text"
                              value={branch.name}
                              onChange={(e) => updateBranch(supplier.id, branch.id, { name: e.target.value })}
                              className="mt-0.5 w-full min-h-[36px] px-2 rounded border border-slate-200 text-xs text-slate-800"
                            />
                          </label>
                          <label className="text-[10px] font-semibold text-slate-500">
                            Region
                            <input
                              type="text"
                              value={branch.region}
                              onChange={(e) => updateBranch(supplier.id, branch.id, { region: e.target.value })}
                              className="mt-0.5 w-full min-h-[36px] px-2 rounded border border-slate-200 text-xs text-slate-800"
                            />
                          </label>
                          <label className="text-[10px] font-semibold text-slate-500">
                            Lead days
                            <input
                              type="number"
                              min={0}
                              max={365}
                              value={branch.leadTimeDays}
                              onChange={(e) =>
                                updateBranch(supplier.id, branch.id, { leadTimeDays: Number(e.target.value) })
                              }
                              className="mt-0.5 w-full min-h-[36px] px-2 rounded border border-slate-200 text-xs font-mono tabular-nums"
                            />
                          </label>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 items-end">
                          <label className="text-[10px] font-semibold text-slate-500">
                            Freight ($)
                            <input
                              type="number"
                              min={0}
                              step={5}
                              value={branch.freightNZD}
                              onChange={(e) =>
                                updateBranch(supplier.id, branch.id, { freightNZD: Number(e.target.value) })
                              }
                              className="mt-0.5 w-full min-h-[36px] px-2 rounded border border-slate-200 text-xs font-mono tabular-nums"
                            />
                          </label>
                          <label className="text-[10px] font-semibold text-slate-500">
                            Free freight over ($)
                            <input
                              type="number"
                              min={0}
                              step={50}
                              value={branch.freeFreightOverNZD}
                              onChange={(e) =>
                                updateBranch(supplier.id, branch.id, {
                                  freeFreightOverNZD: Number(e.target.value)
                                })
                              }
                              className="mt-0.5 w-full min-h-[36px] px-2 rounded border border-slate-200 text-xs font-mono tabular-nums"
                            />
                          </label>
                          <div className="flex items-center gap-2 min-h-[36px]">
                            <label className="inline-flex items-center gap-1.5 text-[10px] font-semibold text-slate-500 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={branch.pickup}
                                onChange={(e) => updateBranch(supplier.id, branch.id, { pickup: e.target.checked })}
                                className="w-4 h-4 accent-slate-900 cursor-pointer"
                              />
                              Pickup
                            </label>
                            <button
                              type="button"
                              onClick={() => removeBranch(supplier.id, branch.id)}
                              aria-label={`Remove branch ${branch.name || ''}`}
                              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded border border-slate-200 text-slate-400 hover:text-rose-700 hover:border-rose-300 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ))}
              </div>

              {/* Colour list */}
              <div className="pt-3 border-t border-slate-200 space-y-2">
                <div className="font-semibold text-slate-900">Colour list</div>
                <div className="text-slate-500">
                  One colour per line. These colours appear in the job colour picker and on quotes.
                </div>
                <textarea
                  rows={6}
                  value={draftCompany.catalogueDefaults.colours.join('\n')}
                  onChange={(e) =>
                    setDraftCompany((c) => ({
                      ...c,
                      catalogueDefaults: {
                        ...c.catalogueDefaults,
                        colours: Array.from(
                          new Set(
                            e.target.value
                              .split('\n')
                              .map((colour) => colour.trim())
                              .filter(Boolean)
                          )
                        )
                      }
                    }))
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white font-mono text-xs"
                />
              </div>
            </div>
          )}

          {/* 8. GEOMETRY & SITE */}
          {activeSection === 'geometry' && isAdmin && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Company Default Pitch (°)
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={65}
                    step={0.5}
                    value={draftCompany.geometryDefaults.defaultPitchDeg}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        geometryDefaults: {
                          ...c.geometryDefaults,
                          defaultPitchDeg: Number(e.target.value) || 1
                        }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg font-mono tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Geometry Pitch Units
                  </label>
                  <select
                    value={draftCompany.geometryDefaults.pitchUnit}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        geometryDefaults: {
                          ...c.geometryDefaults,
                          pitchUnit:
                            e.target.value === 'slope_ratio' ? 'slope_ratio' : 'deg'
                        }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg bg-white cursor-pointer"
                  >
                    <option value="deg">Degrees (°)</option>
                    <option value="slope_ratio">Slope Ratio (1:N)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Default Profile Family
                  </label>
                  <select
                    value={draftCompany.geometryDefaults.defaultProfileFamily}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        geometryDefaults: {
                          ...c.geometryDefaults,
                          defaultProfileFamily: e.target.value as DefaultProfileFamily
                        }
                      }))
                    }
                    className="w-full min-h-[44px] sm:min-h-0 px-3 py-2 border border-slate-200 rounded-lg bg-white cursor-pointer"
                  >
                    <option value="Standing Seam">Standing Seam</option>
                    <option value="Corrugate">Corrugate</option>
                    <option value="Trapezoidal">Trapezoidal</option>
                  </select>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-2">
                <label className="min-h-[44px] sm:min-h-0 flex items-center justify-between gap-3 py-1 cursor-pointer">
                  <span className="text-slate-700 font-medium">
                    Warn on strict NZ E2/AS1 minimum pitch compliance checks
                  </span>
                  <input
                    type="checkbox"
                    checked={draftCompany.geometryDefaults.warnStrictE2Pitch}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        geometryDefaults: {
                          ...c.geometryDefaults,
                          warnStrictE2Pitch: e.target.checked
                        }
                      }))
                    }
                    className="w-4 h-4 accent-sky-700 cursor-pointer"
                  />
                </label>

                <label className="min-h-[44px] sm:min-h-0 flex items-center justify-between gap-3 py-1 cursor-pointer">
                  <span className="text-slate-700 font-medium">
                    Include scaffolding &amp; edge protection allowance by default on new quotes
                  </span>
                  <input
                    type="checkbox"
                    checked={draftCompany.siteDefaults.includeEdgeProtectionDefault}
                    onChange={(e) =>
                      setDraftCompany((c) => ({
                        ...c,
                        siteDefaults: {
                          ...c.siteDefaults,
                          includeEdgeProtectionDefault: e.target.checked
                        }
                      }))
                    }
                    className="w-4 h-4 accent-sky-700 cursor-pointer"
                  />
                </label>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Weather-Tight Sequence Default Note
                </label>
                <textarea
                  rows={2}
                  value={draftCompany.siteDefaults.weatherTightSequenceNote}
                  onChange={(e) =>
                    setDraftCompany((c) => ({
                      ...c,
                      siteDefaults: {
                        ...c.siteDefaults,
                        weatherTightSequenceNote: e.target.value
                      }
                    }))
                  }
                  className="w-full px-3 py-2 border border-slate-200 rounded-lg"
                />
              </div>
            </div>
          )}

          {activeSection === 'flashing_drawings' && isAdmin && (
            <FlashingDrawingsPage
              activeMemberName={profile?.full_name || fullName || 'Owner'}
              embedded
            />
          )}
        </section>
      </div>
      )}

      {/* Mobile Sticky Save Bar (<= 15% height, only when dirty) */}
      {(isDirty || saveNotice) && (
        <div className="md:hidden fixed bottom-[calc(58px+env(safe-area-inset-bottom))] inset-x-0 z-30 bg-white border-t border-slate-200 px-3 py-2 flex items-center justify-between gap-2 shadow-lg">
          <div className="text-xs truncate">
            {saveNotice ? (
              <span
                className={
                  saveNotice.type === 'ok'
                    ? 'text-emerald-700 font-semibold'
                    : 'text-rose-600 font-semibold'
                }
              >
                {saveNotice.text}
              </span>
            ) : (
              <span className="text-amber-700 font-semibold">Unsaved changes</span>
            )}
          </div>
          <button
            type="button"
            onClick={handleSave}
            disabled={!isDirty || saving || (companyDirty && !companyValidation.ok)}
            className="min-h-[44px] px-4 rounded-lg bg-slate-900 disabled:opacity-45 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <Save className="w-3.5 h-3.5" />
            <span>{saving ? 'Saving...' : 'Save'}</span>
          </button>
        </div>
      )}
    </div>
  );
};
