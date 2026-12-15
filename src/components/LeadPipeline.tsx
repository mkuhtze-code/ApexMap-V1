import React, { useMemo, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Lead,
  LeadStage,
  Project,
  Quote,
  WindZone,
  ExposureZone,
  RoofingProfile,
  CoilMaterial
} from '../types/crm';
import { formatNZD, formatDate } from '../utils/formatters';
import { ActiveToolId } from '../utils/jobStages';
import {
  AlertTriangle,
  ArrowRight,
  Building,
  Calendar,
  FileText,
  Kanban,
  List,
  Mail,
  Phone,
  Plus,
  Search,
  Settings,
  Sparkles,
  Users,
  X
} from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { ROLE_LABELS } from '../lib/authority';
import { resolveAuthority } from '../lib/teamAuthority';
import { getCrmFollowUpDays, getToolSettings } from '../lib/toolSettings';
import { useCompanySettings, useUserPreferences } from '../hooks/useCompanySettings';
import { getActiveJobTypes, resolveCompanyDefaultPitchDeg } from '../lib/companySettings';
import {
  buildJobSignal,
  buildLeadSignal,
  JobSignal,
  JobSignalSeverity,
  LeadSignal
} from '../ops/signals';
import {
  BENCH_BORDERS,
  BENCH_FOCUS_RING,
  BENCH_SAFE_AREA,
  BENCH_SURFACES,
  BENCH_TEXT
} from '../ui/tokens';
import {
  inspectorDrawerVariants,
  inspectorMobileSheetVariants,
  jobBackdropVariants
} from '../ui/motion';
import {
  LensEmptyState,
  SignalMetaItem,
  SignalNodeCard,
  SignalNodeRow,
  SignalSeverityMark
} from './ops/SignalNodeRow';

interface Props {
  leads: Lead[];
  projects?: Project[];
  quotes?: Quote[];
  onUpdateLead: (updated: Lead) => void;
  onAddLead: (newLead: Lead) => void;
  onCreateQuoteFromLead: (lead: Lead) => void;
  onFocusProject?: (
    projectId: string,
    tool?: ActiveToolId,
    intakeMode?: 'aerial' | 'plan_triage'
  ) => void;
  onOpenSettings?: () => void;
}

const STAGES: { key: LeadStage; label: string }[] = [
  { key: 'new_inquiry', label: '1. New Enquiries' },
  { key: 'site_measure', label: '2. Site Measure' },
  { key: 'quoting', label: '3. Quoting' },
  { key: 'quote_sent', label: '4. Quote Sent' },
  { key: 'contract_signed', label: '5. Contract Signed' },
  { key: 'in_production', label: '6. In Production' }
];

type LeadFilterMode = 'all' | JobSignalSeverity | 'linked';

export const LeadPipeline: React.FC<Props> = ({
  leads,
  projects = [],
  quotes = [],
  onUpdateLead,
  onAddLead,
  onCreateQuoteFromLead,
  onFocusProject,
  onOpenSettings
}) => {
  const { activeRole, authorityOverrides } = useAuth();
  const reduced = useReducedMotion();
  const companySettings = useCompanySettings();
  const userPrefs = useUserPreferences();
  const activeJobTypes = getActiveJobTypes(companySettings);
  const canCreate = resolveAuthority(activeRole, authorityOverrides).createJobs;
  const leadSources = getToolSettings(companySettings).crm.sources;

  const [searchTerm, setSearchTerm] = useState('');
  const [regionFilter, setRegionFilter] = useState<string>('all');
  const [filterMode, setFilterMode] = useState<LeadFilterMode>('all');
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban');
  const [selectedLead, setSelectedLead] = useState<Lead | null>(null);
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [newNoteText, setNewNoteText] = useState('');

  // Lean enquiry form state (WHO / WHERE / WHAT)
  const [leadClientName, setLeadClientName] = useState('');
  const [leadProjectName, setLeadProjectName] = useState('');
  const [leadSiteAddress, setLeadSiteAddress] = useState('');
  const [leadPhone, setLeadPhone] = useState('');
  const [leadEmail, setLeadEmail] = useState('');
  const [leadSource, setLeadSource] = useState('');
  const [leadJobType, setLeadJobType] = useState<string>('');
  const [leadProfile, setLeadProfile] = useState<RoofingProfile | ''>('');
  const [leadMaterial, setLeadMaterial] = useState<CoilMaterial | ''>('');
  const [leadError, setLeadError] = useState<string | null>(null);

  const linkedSignalsByJobId = useMemo(() => {
    const map = new Map<string, JobSignal>();
    projects.forEach((p) => {
      map.set(p.id, buildJobSignal(p, { quotes, companySettings }));
    });
    return map;
  }, [projects, quotes, companySettings]);

  const leadEntries = useMemo(
    () =>
      leads.map((lead) => ({
        lead,
        signal: buildLeadSignal(lead, projects, {
          quotes,
          linkedSignalsByJobId,
          companySettings
        })
      })),
    [leads, projects, quotes, linkedSignalsByJobId, companySettings]
  );

  const totals = useMemo(() => {
    return {
      all: leadEntries.length,
      blocked: leadEntries.filter((e) => e.signal.severity === 'blocked').length,
      attention: leadEntries.filter((e) => e.signal.severity === 'attention').length,
      healthy: leadEntries.filter((e) => e.signal.severity === 'healthy').length,
      linked: leadEntries.filter((e) => Boolean(e.signal.linkedJobId)).length
    };
  }, [leadEntries]);

  const filteredEntries = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return leadEntries.filter(({ lead, signal }) => {
      const matchesSearch =
        !q ||
        lead.clientName.toLowerCase().includes(q) ||
        (lead.companyOrArchitect &&
          lead.companyOrArchitect.toLowerCase().includes(q)) ||
        lead.projectAddress.toLowerCase().includes(q) ||
        lead.region.toLowerCase().includes(q);

      const matchesRegion =
        regionFilter === 'all' ||
        regionFilter
          .split('/')
          .some((part) =>
            lead.region.toLowerCase().includes(part.trim().toLowerCase())
          );

      const matchesMode =
        filterMode === 'all' ||
        (filterMode === 'linked'
          ? Boolean(signal.linkedJobId)
          : signal.severity === filterMode);

      return matchesSearch && matchesRegion && matchesMode;
    });
  }, [leadEntries, searchTerm, regionFilter, filterMode]);

  const totalPipelineNZD = filteredEntries.reduce(
    (acc, { lead }) => acc + lead.estimatedValueNZD,
    0
  );
  const totalAreaM2 = filteredEntries.reduce(
    (acc, { lead }) => acc + lead.roofAreaM2,
    0
  );

  const selectedLeadSignal: LeadSignal | undefined = useMemo(() => {
    if (!selectedLead) return undefined;
    return (
      leadEntries.find((e) => e.lead.id === selectedLead.id)?.signal ||
      buildLeadSignal(selectedLead, projects, {
        quotes,
        linkedSignalsByJobId,
        companySettings
      })
    );
  }, [selectedLead, leadEntries, projects, quotes, linkedSignalsByJobId, companySettings]);

  const handleStageAdvance = (lead: Lead) => {
    const stageOrder: LeadStage[] = [
      'new_inquiry',
      'site_measure',
      'quoting',
      'quote_sent',
      'contract_signed',
      'in_production',
      'won'
    ];
    const currentIndex = stageOrder.indexOf(lead.stage);
    if (currentIndex >= 0 && currentIndex < stageOrder.length - 1) {
      const nextStage = stageOrder[currentIndex + 1];
      const updated = { ...lead, stage: nextStage };
      onUpdateLead(updated);
      if (selectedLead?.id === lead.id) setSelectedLead(updated);
    }
  };

  const handleAddNote = () => {
    if (!selectedLead || !newNoteText.trim()) return;
    const dateStamp = new Date().toISOString().split('T')[0];
    const updatedNotes = [
      `${dateStamp}: ${newNoteText.trim()}`,
      ...selectedLead.notes
    ];
    const updated = { ...selectedLead, notes: updatedNotes };
    onUpdateLead(updated);
    setSelectedLead(updated);
    setNewNoteText('');
  };

  const resetLeadForm = () => {
    setLeadClientName('');
    setLeadProjectName('');
    setLeadSiteAddress('');
    setLeadPhone('');
    setLeadEmail('');
    setLeadSource('');
    setLeadJobType('');
    setLeadProfile('');
    setLeadMaterial('');
    setLeadError(null);
  };

  const handleCreateLeadSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canCreate) {
      setLeadError(`Role "${ROLE_LABELS[activeRole]}" cannot create new enquiries.`);
      return;
    }

    const trimmedClient = leadClientName.trim();
    const trimmedProject = leadProjectName.trim();
    const trimmedAddress = leadSiteAddress.trim();

    if (!trimmedClient) {
      setLeadError('Please enter a customer or client name.');
      return;
    }

    if (!trimmedProject && !trimmedAddress) {
      setLeadError('Please enter a project name or site address.');
      return;
    }

    const selectedType = activeJobTypes.find((jt) => jt.id === leadJobType);

    const created: Lead = {
      id: `lead-${Date.now()}`,
      clientName: trimmedClient,
      companyOrArchitect: trimmedProject || undefined,
      email: leadEmail.trim(),
      phone: leadPhone.trim(),
      source: leadSource || undefined,
      projectAddress: trimmedAddress || trimmedProject,
      region: companySettings.companyProfile.defaultRegion || '',
      roofAreaM2: 0,
      pitchDegrees: resolveCompanyDefaultPitchDeg(userPrefs, companySettings, 22.5),
      windZone: (companySettings.companyProfile.defaultWindZone || 'High') as WindZone,
      exposureZone: (companySettings.companyProfile.defaultExposureZone ||
        'Zone C (Medium)') as ExposureZone,
      profilePreferred: leadProfile || companySettings.catalogueDefaults.defaultProfile,
      materialPreferred: leadMaterial || companySettings.catalogueDefaults.defaultMaterial,
      estimatedValueNZD: 0,
      stage: 'new_inquiry',
      category: selectedType?.category,
      isReRoof: selectedType?.isReRoof ? true : undefined,
      createdAt: new Date().toISOString().split('T')[0],
      nextFollowUpDate: new Date(
        Date.now() + getCrmFollowUpDays(companySettings) * 86400000
      )
        .toISOString()
        .split('T')[0],
      notes: [
        trimmedProject && trimmedAddress
          ? `Enquiry logged for ${trimmedProject} (${trimmedAddress}).`
          : 'Enquiry logged.'
      ]
    };

    onAddLead(created);
    resetLeadForm();
    setIsAddModalOpen(false);
    setSelectedLead(created);
  };

  const openLinkedJobOrganism = (signal: LeadSignal) => {
    if (!signal.linkedJobId || !onFocusProject) return;
    setSelectedLead(null);
    onFocusProject(
      signal.linkedJobId,
      signal.nextAction.targetTool,
      signal.nextAction.intakeMode
    );
  };

  const filterButtons: { id: LeadFilterMode; label: string; count: number }[] = [
    { id: 'all', label: 'All', count: totals.all },
    { id: 'blocked', label: 'Blocked', count: totals.blocked },
    { id: 'attention', label: 'Attention', count: totals.attention },
    { id: 'linked', label: 'Linked Job', count: totals.linked }
  ];

  const buildLeadMetaItems = (lead: Lead, signal: LeadSignal): SignalMetaItem[] => {
    const items: SignalMetaItem[] = [];
    if (lead.companyOrArchitect) {
      items.push({ key: 'arch', text: lead.companyOrArchitect });
    }
    items.push({
      key: 'spec',
      text: `${lead.roofAreaM2}m² · ${lead.profilePreferred}`,
      mono: true
    });
    items.push({
      key: 'due',
      text: signal.isOverdue
        ? `Overdue ${signal.daysOverdue}d (${signal.followUpLabel})`
        : `Due ${signal.followUpLabel}`,
      tone: signal.isOverdue ? 'danger' : 'muted',
      mono: true
    });
    if (signal.linkedJobNumber) {
      items.push({
        key: 'job',
        text: `Job ${signal.linkedJobNumber}`,
        tone: 'accent',
        mono: true
      });
    }
    return items;
  };

  return (
    <div className={`flex-1 min-h-0 flex flex-col ${BENCH_SURFACES.canvas} ${BENCH_TEXT.primary} overflow-hidden`}>
      {/* Thin Operational Toolbar */}
      <div className={`${BENCH_SURFACES.chrome} border-b ${BENCH_BORDERS.hairline} px-3 sm:px-4 py-2 shrink-0 space-y-2`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className={`w-7 h-7 rounded-lg ${BENCH_SURFACES.surface} border ${BENCH_BORDERS.hairline} flex items-center justify-center shrink-0`}>
              <Users className="w-3.5 h-3.5 text-emerald-400" />
            </div>
            <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
              <h1 className="text-sm font-semibold text-white tracking-tight">Leads</h1>
              <div className={`text-xs ${BENCH_TEXT.numeric} ${BENCH_TEXT.secondary} flex flex-wrap items-center gap-x-1.5`}>
                <span>{filteredEntries.length} enquiries</span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className="text-slate-200">{formatNZD(totalPipelineNZD)}</span>
                <span aria-hidden="true" className="hidden sm:inline text-slate-600">·</span>
                <span className={`hidden sm:inline ${BENCH_TEXT.muted}`}>
                  {totalAreaM2.toLocaleString()} m²
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <div className={`inline-flex items-center ${BENCH_SURFACES.surface} p-0.5 rounded-lg border ${BENCH_BORDERS.hairline}`}>
              <button
                type="button"
                onClick={() => setViewMode('kanban')}
                className={`min-h-[38px] sm:min-h-[30px] flex items-center gap-1 px-2.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  viewMode === 'kanban'
                    ? 'bg-sky-600/25 text-white border border-sky-500/45'
                    : `${BENCH_TEXT.secondary} hover:text-white border border-transparent`
                }`}
              >
                <Kanban className="w-3.5 h-3.5" />
                <span>Board</span>
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`min-h-[38px] sm:min-h-[30px] flex items-center gap-1 px-2.5 rounded-md text-xs font-semibold transition-colors cursor-pointer ${
                  viewMode === 'list'
                    ? 'bg-sky-600/25 text-white border border-sky-500/45'
                    : `${BENCH_TEXT.secondary} hover:text-white border border-transparent`
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>List</span>
              </button>
            </div>

            {onOpenSettings && (
              <button
                type="button"
                onClick={onOpenSettings}
                title="Open lead settings"
                aria-label="Open lead settings"
                className={`min-h-[38px] sm:min-h-[30px] inline-flex items-center justify-center px-2 rounded-lg border border-slate-700 bg-slate-900 text-slate-300 hover:text-white cursor-pointer ${BENCH_FOCUS_RING}`}
              >
                <Settings className="w-3.5 h-3.5" />
              </button>
            )}

            {canCreate && (
              <button
                type="button"
                onClick={() => {
                  setLeadError(null);
                  setIsAddModalOpen(true);
                }}
                className={`min-h-[44px] sm:min-h-[32px] inline-flex items-center gap-1.5 px-3 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-lg transition-colors cursor-pointer whitespace-nowrap ${BENCH_FOCUS_RING}`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Enquiry</span>
              </button>
            )}
          </div>
        </div>

        <div className={`pt-2 border-t ${BENCH_BORDERS.subtle} flex flex-wrap items-center justify-between gap-2`}>
          <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">
            <div className="flex items-center gap-1 overflow-x-auto max-w-full">
              {filterButtons.map((btn) => {
                const active = filterMode === btn.id;
                return (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => setFilterMode(btn.id)}
                    className={`min-h-[40px] sm:min-h-0 sm:h-8 px-2.5 rounded-lg text-xs font-medium flex items-center gap-1.5 whitespace-nowrap cursor-pointer border transition-colors ${BENCH_FOCUS_RING} ${
                      active
                        ? `bg-sky-600/20 ${BENCH_BORDERS.active} text-white`
                        : `${BENCH_SURFACES.surface} ${BENCH_BORDERS.hairline} ${BENCH_TEXT.secondary} hover:text-white`
                    }`}
                  >
                    <span>{btn.label}</span>
                    <span className={`${BENCH_TEXT.numeric} text-[11px] ${active ? 'text-sky-300' : BENCH_TEXT.muted}`}>
                      {btn.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative flex-1 min-w-[160px] max-w-xs">
              <Search className={`w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 ${BENCH_TEXT.muted} pointer-events-none`} />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter client, architect, address..."
                aria-label="Filter leads"
                className={`w-full min-h-[40px] sm:min-h-0 sm:h-8 pl-8 pr-7 text-xs ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg text-white placeholder-slate-400 focus:outline-none focus:border-sky-500`}
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            <select
              value={regionFilter}
              onChange={(e) => setRegionFilter(e.target.value)}
              aria-label="Filter by region"
              className={`min-h-[40px] sm:min-h-0 sm:h-8 text-xs ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg px-2 text-slate-200 focus:outline-none focus:border-sky-500 cursor-pointer`}
            >
              <option value="all">All Regions</option>
              {companySettings.companyProfile.regionsServed.map((reg) => (
                <option key={reg} value={reg}>
                  {reg}
                </option>
              ))}
            </select>

            {(searchTerm || regionFilter !== 'all' || filterMode !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setRegionFilter('all');
                  setFilterMode('all');
                }}
                className="min-h-[36px] sm:min-h-0 text-xs text-sky-300 hover:text-white px-2 cursor-pointer"
              >
                Clear
              </button>
            )}
          </div>

          <span className={`text-[11px] ${BENCH_TEXT.muted} ${BENCH_TEXT.numeric}`}>
            {filteredEntries.length}/{leads.length}
          </span>
        </div>
      </div>

      {/* BOARD OR LIST */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-2.5 sm:p-4">
        <div className="max-w-[1600px] mx-auto">
          {viewMode === 'kanban' ? (
            <div className="flex flex-col md:flex-row gap-2.5 md:overflow-x-auto pb-2">
              {STAGES.map((stage) => {
                const stageEntries = filteredEntries.filter(
                  ({ lead }) => lead.stage === stage.key
                );
                const stageTotal = stageEntries.reduce(
                  (acc, { lead }) => acc + lead.estimatedValueNZD,
                  0
                );

                return (
                  <div
                    key={stage.key}
                    className={`w-full md:w-72 md:flex-shrink-0 ${BENCH_SURFACES.surface} rounded-xl p-2 flex flex-col md:max-h-[calc(100dvh-215px)] border ${BENCH_BORDERS.hairline}`}
                  >
                    <div className={`px-1.5 pb-2 mb-2 border-b ${BENCH_BORDERS.subtle} flex items-center justify-between gap-2`}>
                      <div className="min-w-0">
                        <h2 className="text-xs font-semibold text-white truncate">
                          {stage.label}
                        </h2>
                        <span className={`text-[11px] ${BENCH_TEXT.numeric} ${BENCH_TEXT.muted}`}>
                          {formatNZD(stageTotal)}
                        </span>
                      </div>
                      <span className={`text-xs ${BENCH_TEXT.numeric} font-semibold ${BENCH_TEXT.secondary}`}>
                        {stageEntries.length}
                      </span>
                    </div>

                    <div className="flex-1 overflow-y-auto space-y-2 pr-0.5">
                      {stageEntries.map(({ lead, signal }) => (
                        <SignalNodeCard
                          key={lead.id}
                          title={lead.clientName}
                          code={signal.linkedJobNumber}
                          subtitle={`${lead.projectAddress}${
                            lead.companyOrArchitect ? ` · ${lead.companyOrArchitect}` : ''
                          }`}
                          metricRight={`${lead.roofAreaM2}m²`}
                          severity={signal.severity}
                          severityLabel={signal.severityLabel}
                          metaText={
                            signal.isOverdue
                              ? `Overdue ${signal.daysOverdue}d · ${lead.profilePreferred}`
                              : `Due ${signal.followUpLabel} · ${lead.profilePreferred}`
                          }
                          valueText={
                            lead.estimatedValueNZD > 0
                              ? formatNZD(lead.estimatedValueNZD)
                              : undefined
                          }
                          isSelected={selectedLead?.id === lead.id}
                          onSelect={() => setSelectedLead(lead)}
                          footerControls={
                            <div className="flex items-center gap-1">
                              {signal.linkedJobId && onFocusProject && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    openLinkedJobOrganism(signal);
                                  }}
                                  className={`min-h-[40px] sm:min-h-[26px] px-2 rounded-md text-[11px] font-semibold text-emerald-300 hover:text-white hover:bg-emerald-950/70 inline-flex items-center gap-1 cursor-pointer ${BENCH_FOCUS_RING}`}
                                  title="Open linked Job workspace"
                                >
                                  <Building className="w-3 h-3" />
                                  <span>Job</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onCreateQuoteFromLead(lead);
                                }}
                                className={`min-h-[40px] sm:min-h-[26px] px-2 rounded-md text-[11px] font-semibold text-sky-300 hover:text-white hover:bg-sky-600/20 inline-flex items-center gap-1 cursor-pointer ${BENCH_FOCUS_RING}`}
                                title="Generate Quote Takeoff from this enquiry"
                              >
                                <Sparkles className="w-3 h-3" />
                                <span>Quote →</span>
                              </button>
                            </div>
                          }
                        />
                      ))}

                      {stageEntries.length === 0 && (
                        <div className={`py-3 text-center text-[11px] ${BENCH_TEXT.muted}`}>
                          Empty
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : filteredEntries.length > 0 ? (
            <div className={`${BENCH_SURFACES.surface} border ${BENCH_BORDERS.hairline} rounded-xl overflow-hidden divide-y divide-[color:var(--bench-border-subtle)]`}>
              {filteredEntries.map(({ lead, signal }) => (
                <SignalNodeRow
                  key={lead.id}
                  title={lead.clientName}
                  code={signal.linkedJobNumber}
                  subtitle={lead.projectAddress}
                  severity={signal.severity}
                  severityLabel={signal.severityLabel}
                  stageLabel={signal.stageLabel}
                  metaItems={buildLeadMetaItems(lead, signal)}
                  valueText={
                    lead.estimatedValueNZD > 0
                      ? formatNZD(lead.estimatedValueNZD)
                      : undefined
                  }
                  isFocused={selectedLead?.id === lead.id}
                  onSelect={() => setSelectedLead(lead)}
                  trailingControls={
                    signal.linkedJobId && onFocusProject ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openLinkedJobOrganism(signal);
                        }}
                        className={`min-h-[44px] md:min-h-[30px] px-2.5 rounded-lg bg-emerald-950/60 hover:bg-emerald-900/70 border border-emerald-500/40 text-xs font-semibold text-emerald-200 inline-flex items-center gap-1.5 cursor-pointer ${BENCH_FOCUS_RING}`}
                      >
                        <Building className="w-3.5 h-3.5" />
                        <span>Open Job</span>
                      </button>
                    ) : undefined
                  }
                  actionLabel="Quote"
                  onAction={() => onCreateQuoteFromLead(lead)}
                />
              ))}
            </div>
          ) : (
            <LensEmptyState
              message="No enquiries match the current filter."
              actionLabel="Clear filters"
              onAction={() => {
                setSearchTerm('');
                setRegionFilter('all');
                setFilterMode('all');
              }}
            />
          )}
        </div>
      </div>

      {/* LEVEL-2 LEAD SHEET DRAWER (Dark Telemetry Sheet) */}
      <AnimatePresence>
        {selectedLead && (
          <motion.div
            variants={jobBackdropVariants}
            initial={reduced ? false : 'closed'}
            animate="open"
            exit={reduced ? undefined : 'closed'}
            className="fixed inset-0 z-50 bg-slate-950/75 flex items-end md:items-stretch md:justify-end"
            onClick={() => setSelectedLead(null)}
          >
            <motion.div
              variants={
                typeof window !== 'undefined' && window.innerWidth < 768
                  ? inspectorMobileSheetVariants
                  : inspectorDrawerVariants
              }
              initial={reduced ? false : 'closed'}
              animate="open"
              exit={reduced ? undefined : 'closed'}
              className={`w-full md:max-w-lg max-h-[88dvh] md:max-h-none md:h-full ${BENCH_SURFACES.elevated} border-t md:border-t-0 md:border-l ${BENCH_BORDERS.hairline} rounded-t-2xl md:rounded-none flex flex-col overflow-hidden text-slate-100`}
              onClick={(e) => e.stopPropagation()}
            >
              {/* Drag Handle (Mobile) */}
              <div className="md:hidden pt-2 flex justify-center shrink-0">
                <div className="w-10 h-1 bg-slate-600 rounded-full" />
              </div>

              {/* Drawer Header */}
              <div className={`px-4 py-3.5 border-b ${BENCH_BORDERS.subtle} ${BENCH_SURFACES.chrome} flex items-start justify-between gap-3 shrink-0`}>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {selectedLeadSignal && (
                      <SignalSeverityMark
                        severity={selectedLeadSignal.severity}
                        label={selectedLeadSignal.severityLabel}
                      />
                    )}
                    <span className="text-slate-600" aria-hidden="true">·</span>
                    <span className={`${BENCH_TEXT.muted} truncate`}>
                      {selectedLead.region || 'NZ'}
                    </span>
                  </div>
                  <h2 className="text-base font-semibold text-white mt-0.5 truncate">
                    {selectedLead.clientName}
                  </h2>
                  <p className={`text-xs ${BENCH_TEXT.secondary} truncate`}>
                    {selectedLead.projectAddress}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedLead(null)}
                  aria-label="Close lead details"
                  className={`min-h-[44px] min-w-[44px] md:min-h-[34px] md:min-w-[34px] rounded-lg ${BENCH_SURFACES.surface} border ${BENCH_BORDERS.hairline} flex items-center justify-center ${BENCH_TEXT.secondary} hover:text-white cursor-pointer shrink-0`}
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Drawer Content */}
              <div className={`p-4 space-y-4 flex-1 overflow-y-auto overscroll-contain text-xs ${BENCH_SAFE_AREA.bottomSheet}`}>
                {/* Linked Job Organism Jump */}
                {selectedLeadSignal?.linkedJobId && onFocusProject && (
                  <div className="p-3 rounded-xl bg-emerald-950/40 border border-emerald-500/40 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-emerald-200">
                        Linked Job · {selectedLeadSignal.linkedJobNumber}
                      </div>
                      <div className="text-[11px] text-emerald-300/80 truncate">
                        Next: {selectedLeadSignal.nextAction.label}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => openLinkedJobOrganism(selectedLeadSignal)}
                      className={`min-h-[44px] sm:min-h-[32px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold inline-flex items-center gap-1.5 cursor-pointer ${BENCH_FOCUS_RING}`}
                    >
                      <Building className="w-3.5 h-3.5" />
                      <span>Open Job</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {/* Pipeline Action Zone */}
                <div className={`${BENCH_SURFACES.surface} p-3 rounded-xl border ${BENCH_BORDERS.hairline} space-y-2.5`}>
                  <div className="flex items-center justify-between">
                    <span className={BENCH_TEXT.secondary}>Pipeline Stage</span>
                    <span className="font-mono font-semibold text-white">
                      {selectedLeadSignal?.stageLabel || selectedLead.stage.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onCreateQuoteFromLead(selectedLead)}
                      className={`min-h-[44px] sm:min-h-[34px] flex-1 px-3 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-lg flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${BENCH_FOCUS_RING}`}
                    >
                      <FileText className="w-3.5 h-3.5" />
                      <span>Create Quote from Lead</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStageAdvance(selectedLead)}
                      className={`min-h-[44px] sm:min-h-[34px] px-3 text-xs font-semibold text-slate-100 ${BENCH_SURFACES.elevated} hover:bg-slate-800 border ${BENCH_BORDERS.hairline} rounded-lg flex items-center justify-center gap-1 cursor-pointer transition-colors ${BENCH_FOCUS_RING}`}
                    >
                      <span>Advance Stage</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* Scope & Specifications */}
                <div className="space-y-2">
                  <h3 className={`font-semibold ${BENCH_TEXT.secondary} uppercase tracking-wider text-[11px]`}>
                    Scope &amp; Specification
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    <div className={`p-2.5 ${BENCH_SURFACES.surface} rounded-lg border ${BENCH_BORDERS.hairline}`}>
                      <span className={`${BENCH_TEXT.muted} block text-[11px]`}>Architect / Builder</span>
                      <span className="font-semibold text-white mt-0.5 block truncate">
                        {selectedLead.companyOrArchitect || 'Direct Client'}
                      </span>
                    </div>

                    <div className={`p-2.5 ${BENCH_SURFACES.surface} rounded-lg border ${BENCH_BORDERS.hairline}`}>
                      <span className={`${BENCH_TEXT.muted} block text-[11px]`}>Estimated Value</span>
                      <span className={`font-semibold text-white mt-0.5 block ${BENCH_TEXT.numeric}`}>
                        {formatNZD(selectedLead.estimatedValueNZD)}
                      </span>
                    </div>

                    <div className={`p-2.5 ${BENCH_SURFACES.surface} rounded-lg border ${BENCH_BORDERS.hairline}`}>
                      <span className={`${BENCH_TEXT.muted} block text-[11px]`}>Profile Preferred</span>
                      <span className="font-semibold text-white mt-0.5 block truncate">
                        {selectedLead.profilePreferred}
                      </span>
                    </div>

                    <div className={`p-2.5 ${BENCH_SURFACES.surface} rounded-lg border ${BENCH_BORDERS.hairline}`}>
                      <span className={`${BENCH_TEXT.muted} block text-[11px]`}>Material</span>
                      <span className="font-semibold text-white mt-0.5 block truncate">
                        {selectedLead.materialPreferred}
                      </span>
                    </div>

                    <div className={`p-2.5 ${BENCH_SURFACES.surface} rounded-lg border ${BENCH_BORDERS.hairline}`}>
                      <span className={`${BENCH_TEXT.muted} block text-[11px]`}>Roof Area &amp; Pitch</span>
                      <span className={`font-semibold text-white mt-0.5 block ${BENCH_TEXT.numeric}`}>
                        {selectedLead.roofAreaM2} m² @ {selectedLead.pitchDegrees}°
                      </span>
                    </div>

                    <div className={`p-2.5 ${BENCH_SURFACES.surface} rounded-lg border ${BENCH_BORDERS.hairline}`}>
                      <span className={`${BENCH_TEXT.muted} block text-[11px]`}>Wind &amp; Exposure</span>
                      <span className="font-semibold text-white mt-0.5 block truncate">
                        {selectedLead.windZone} · {selectedLead.exposureZone}
                      </span>
                    </div>
                  </div>
                </div>

                {/* Contact Links */}
                <div className="space-y-2">
                  <h3 className={`font-semibold ${BENCH_TEXT.secondary} uppercase tracking-wider text-[11px]`}>
                    Contact &amp; Follow-Up
                  </h3>
                  <div className="space-y-1.5">
                    {selectedLead.email && (
                      <div className={`flex items-center justify-between gap-2 p-2.5 ${BENCH_SURFACES.surface} rounded-lg border ${BENCH_BORDERS.hairline}`}>
                        <div className="flex items-center gap-2 min-w-0">
                          <Mail className={`w-3.5 h-3.5 ${BENCH_TEXT.muted} shrink-0`} />
                          <span className="text-slate-200 truncate">{selectedLead.email}</span>
                        </div>
                        <a
                          href={`mailto:${selectedLead.email}`}
                          className="text-xs font-semibold text-sky-300 hover:text-white shrink-0"
                        >
                          Email
                        </a>
                      </div>
                    )}

                    {selectedLead.phone && (
                      <div className={`flex items-center justify-between gap-2 p-2.5 ${BENCH_SURFACES.surface} rounded-lg border ${BENCH_BORDERS.hairline}`}>
                        <div className="flex items-center gap-2 min-w-0">
                          <Phone className={`w-3.5 h-3.5 ${BENCH_TEXT.muted} shrink-0`} />
                          <span className={`text-slate-200 ${BENCH_TEXT.numeric}`}>
                            {selectedLead.phone}
                          </span>
                        </div>
                        <a
                          href={`tel:${selectedLead.phone}`}
                          className="text-xs font-semibold text-sky-300 hover:text-white shrink-0"
                        >
                          Call
                        </a>
                      </div>
                    )}

                    <div className={`p-2.5 ${BENCH_SURFACES.surface} rounded-lg border ${BENCH_BORDERS.hairline} flex items-center justify-between ${BENCH_TEXT.secondary}`}>
                      <div className="flex items-center gap-2">
                        <Calendar className={`w-3.5 h-3.5 ${BENCH_TEXT.muted}`} />
                        <span>Next Follow-up Due</span>
                      </div>
                      <strong
                        className={`font-semibold ${BENCH_TEXT.numeric} ${
                          selectedLeadSignal?.isOverdue ? 'text-rose-300' : 'text-white'
                        }`}
                      >
                        {formatDate(selectedLead.nextFollowUpDate)}
                      </strong>
                    </div>
                  </div>
                </div>

                {/* Notes Timeline */}
                <div className="space-y-2">
                  <h3 className={`font-semibold ${BENCH_TEXT.secondary} uppercase tracking-wider text-[11px]`}>
                    Notes &amp; Timeline
                  </h3>
                  <div className="space-y-1.5 max-h-48 overflow-y-auto">
                    {selectedLead.notes.map((note, index) => (
                      <div
                        key={index}
                        className={`p-2.5 ${BENCH_SURFACES.surface} rounded-lg border ${BENCH_BORDERS.hairline} text-slate-200 text-xs`}
                      >
                        {note}
                      </div>
                    ))}
                  </div>

                  <div className="flex gap-2 pt-1">
                    <input
                      type="text"
                      value={newNoteText}
                      onChange={(e) => setNewNoteText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleAddNote();
                      }}
                      placeholder="Add internal note or site update..."
                      className={`flex-1 min-h-[44px] sm:min-h-[34px] px-3 text-xs ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg text-white placeholder-slate-400 focus:outline-none focus:border-sky-500`}
                    />
                    <button
                      type="button"
                      onClick={handleAddNote}
                      disabled={!newNoteText.trim()}
                      className={`min-h-[44px] sm:min-h-[34px] px-3 text-xs font-semibold bg-sky-600 hover:bg-sky-500 disabled:opacity-40 text-white rounded-lg transition-colors cursor-pointer ${BENCH_FOCUS_RING}`}
                    >
                      Add
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* LEAN NEW ENQUIRY MODAL (Dark Bench Dialog) */}
      {isAddModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
          onClick={() => setIsAddModalOpen(false)}
        >
          <div
            className={`${BENCH_SURFACES.elevated} rounded-2xl border ${BENCH_BORDERS.hairline} max-w-lg w-full shadow-2xl overflow-hidden text-xs text-slate-100`}
            onClick={(e) => e.stopPropagation()}
          >
            <div className={`px-5 py-3.5 border-b ${BENCH_BORDERS.subtle} ${BENCH_SURFACES.chrome} flex items-center justify-between gap-4`}>
              <div>
                <h2 className="text-sm font-semibold text-white">New Enquiry</h2>
                <p className={`text-xs ${BENCH_TEXT.muted} mt-0.5`}>
                  Capture who, where, and what. Measure and pricing come next.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAddModalOpen(false)}
                aria-label="Close modal"
                className={`min-h-[44px] min-w-[44px] sm:min-h-[32px] sm:min-w-[32px] rounded-lg ${BENCH_SURFACES.surface} border ${BENCH_BORDERS.hairline} flex items-center justify-center ${BENCH_TEXT.secondary} hover:text-white cursor-pointer`}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateLeadSubmit} className="p-5 space-y-3.5">
              {!canCreate && (
                <div className="p-3 rounded-lg bg-amber-950/60 border border-amber-500/45 text-amber-200 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                  <span>
                    Role ({ROLE_LABELS[activeRole]}) cannot create new enquiries.
                  </span>
                </div>
              )}

              <div>
                <label className={`block ${BENCH_TEXT.secondary} font-medium mb-1`}>
                  Customer / Client Name *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="e.g. John Henderson"
                  value={leadClientName}
                  onChange={(e) => setLeadClientName(e.target.value)}
                  className={`w-full min-h-[44px] sm:min-h-[36px] px-3 ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500`}
                />
              </div>

              <div className="space-y-3">
                <div>
                  <label className={`block ${BENCH_TEXT.secondary} font-medium mb-1`}>
                    Project Name <span className={`${BENCH_TEXT.muted} font-normal`}>(or enter site address below)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. Omaha Beach House"
                    value={leadProjectName}
                    onChange={(e) => setLeadProjectName(e.target.value)}
                    className={`w-full min-h-[44px] sm:min-h-[36px] px-3 ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500`}
                  />
                </div>
                <div>
                  <label className={`block ${BENCH_TEXT.secondary} font-medium mb-1`}>
                    Site Address <span className={`${BENCH_TEXT.muted} font-normal`}>(required if no project name)</span>
                  </label>
                  <input
                    type="text"
                    placeholder="e.g. 42 Omaha Drive, Omaha Beach"
                    value={leadSiteAddress}
                    onChange={(e) => setLeadSiteAddress(e.target.value)}
                    className={`w-full min-h-[44px] sm:min-h-[36px] px-3 ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className={`block ${BENCH_TEXT.secondary} font-medium mb-1`}>Phone</label>
                  <input
                    type="tel"
                    placeholder="021 000 0000"
                    value={leadPhone}
                    onChange={(e) => setLeadPhone(e.target.value)}
                    className={`w-full min-h-[44px] sm:min-h-[36px] px-3 ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500`}
                  />
                </div>
                <div>
                  <label className={`block ${BENCH_TEXT.secondary} font-medium mb-1`}>Email</label>
                  <input
                    type="email"
                    placeholder="client@domain.co.nz"
                    value={leadEmail}
                    onChange={(e) => setLeadEmail(e.target.value)}
                    className={`w-full min-h-[44px] sm:min-h-[36px] px-3 ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-sky-500`}
                  />
                </div>
              </div>

              <div>
                <label className={`block ${BENCH_TEXT.secondary} font-medium mb-1`}>
                  Lead source
                </label>
                <select
                  value={leadSource}
                  onChange={(e) => setLeadSource(e.target.value)}
                  className={`w-full min-h-[44px] sm:min-h-[36px] px-2.5 ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg text-white focus:outline-none focus:border-sky-500 cursor-pointer`}
                >
                  <option value="">Optional</option>
                  {leadSources.map((source) => (
                    <option key={source} value={source}>
                      {source}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
                <div>
                  <label className={`block ${BENCH_TEXT.secondary} font-medium mb-1`}>Job Type</label>
                  <select
                    value={leadJobType}
                    onChange={(e) => setLeadJobType(e.target.value)}
                    className={`w-full min-h-[44px] sm:min-h-[36px] px-2.5 ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg text-white focus:outline-none focus:border-sky-500 cursor-pointer`}
                  >
                    <option value="">Optional</option>
                    {activeJobTypes.map((jt) => (
                      <option key={jt.id} value={jt.id}>
                        {jt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className={`block ${BENCH_TEXT.secondary} font-medium mb-1`}>Profile Interest</label>
                  <select
                    value={leadProfile}
                    onChange={(e) => setLeadProfile(e.target.value as RoofingProfile | '')}
                    className={`w-full min-h-[44px] sm:min-h-[36px] px-2.5 ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg text-white focus:outline-none focus:border-sky-500 cursor-pointer`}
                  >
                    <option value="">Undecided</option>
                    <option value="Archtech Super Seam 38mm">Super Seam 38mm</option>
                    <option value="Archtech Angle Seam">Angle Seam</option>
                    <option value="Archtech Double Angle Seam">Double Angle Seam</option>
                    <option value="Archtech Interlocking Panels">Interlocking Panels</option>
                    <option value="TRS Corrugate 0.55mm">TRS Corrugate 0.55mm</option>
                  </select>
                </div>
                <div>
                  <label className={`block ${BENCH_TEXT.secondary} font-medium mb-1`}>Material Interest</label>
                  <select
                    value={leadMaterial}
                    onChange={(e) => setLeadMaterial(e.target.value as CoilMaterial | '')}
                    className={`w-full min-h-[44px] sm:min-h-[36px] px-2.5 ${BENCH_SURFACES.input} border ${BENCH_BORDERS.hairline} rounded-lg text-white focus:outline-none focus:border-sky-500 cursor-pointer`}
                  >
                    <option value="">Undecided</option>
                    <option value="Kiwicolour® Vitor+ PVDF (The Roofing Store)">Vitor+ PVDF</option>
                    <option value="Kiwicolour® Zenex+ Extreme Coastal">Zenex+ Coastal</option>
                    <option value="The Roofing Store MagnaFlow®">MagnaFlow®</option>
                    <option value="VMZinc® Anthra-Zinc">VMZinc®</option>
                  </select>
                </div>
              </div>

              {leadError && (
                <div className="p-2.5 rounded-lg bg-rose-950/60 border border-rose-500/45 text-rose-200">
                  {leadError}
                </div>
              )}

              <div className={`pt-3 border-t ${BENCH_BORDERS.subtle} flex items-center justify-end gap-2`}>
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className={`min-h-[44px] sm:min-h-[34px] px-4 text-xs font-medium ${BENCH_TEXT.secondary} hover:text-white rounded-lg hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap`}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!canCreate}
                  className={`min-h-[44px] sm:min-h-[34px] px-4 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-500 rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap ${BENCH_FOCUS_RING}`}
                >
                  Create enquiry
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
