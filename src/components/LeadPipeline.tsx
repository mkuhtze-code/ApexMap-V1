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
  Button,
  Field,
  IconButton,
  Input,
  Modal,
  ModalFooter,
  PageHeader,
  Select,
  StatusChip,
  cn
} from '../ui/primitives';
import { UI_ELEVATION, UI_FOCUS_RING, UI_SAFE_AREA } from '../ui/tokens';
import {
  inspectorDrawerVariants,
  inspectorMobileSheetVariants,
  jobBackdropVariants
} from '../ui/motion';
import {
  LensEmptyState,
  SignalMetaItem,
  SignalNodeCard,
  SignalNodeRow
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
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-paper text-ink">
      <div className="shrink-0 border-b border-line bg-surface px-3 py-3 sm:px-4">
        <PageHeader
          title="Leads"
          description={
            <span className="font-mono tabular-nums">
              {filteredEntries.length} enquiries · {formatNZD(totalPipelineNZD)} ·{' '}
              {totalAreaM2.toLocaleString()} m²
            </span>
          }
          actions={
            <>
              <div className="inline-flex items-center rounded-md border border-line bg-raised p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('kanban')}
                  aria-pressed={viewMode === 'kanban'}
                  className={cn(
                    'inline-flex h-11 items-center gap-1.5 rounded px-2.5 text-xs font-semibold transition-colors md:h-8',
                    viewMode === 'kanban'
                      ? 'bg-cobalt-tint text-cobalt'
                      : 'text-ink-2 hover:bg-surface hover:text-ink',
                    UI_FOCUS_RING
                  )}
                >
                  <Kanban aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>Board</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  aria-pressed={viewMode === 'list'}
                  className={cn(
                    'inline-flex h-11 items-center gap-1.5 rounded px-2.5 text-xs font-semibold transition-colors md:h-8',
                    viewMode === 'list'
                      ? 'bg-cobalt-tint text-cobalt'
                      : 'text-ink-2 hover:bg-surface hover:text-ink',
                    UI_FOCUS_RING
                  )}
                >
                  <List aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>List</span>
                </button>
              </div>

              {onOpenSettings && (
                <IconButton label="Open lead settings" size="sm" onClick={onOpenSettings}>
                  <Settings aria-hidden="true" className="h-4 w-4" />
                </IconButton>
              )}

              {canCreate && (
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => {
                    setLeadError(null);
                    setIsAddModalOpen(true);
                  }}
                >
                  <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>New Enquiry</span>
                </Button>
              )}
            </>
          }
        />

        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line pt-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <div className="flex max-w-full items-center gap-1.5 overflow-x-auto">
              {filterButtons.map((btn) => {
                const active = filterMode === btn.id;
                return (
                  <button
                    key={btn.id}
                    type="button"
                    onClick={() => setFilterMode(btn.id)}
                    aria-pressed={active}
                    className={cn(
                      'inline-flex h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border px-2.5 text-xs font-semibold transition-colors md:h-9',
                      active
                        ? 'border-cobalt bg-cobalt-tint text-cobalt'
                        : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink',
                      UI_FOCUS_RING
                    )}
                  >
                    <span>{btn.label}</span>
                    <span
                      className={cn(
                        'font-mono tabular-nums',
                        active ? 'text-cobalt' : 'text-muted'
                      )}
                    >
                      {btn.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="relative min-w-[180px] flex-1 sm:max-w-xs">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted"
              />
              <Input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Filter client, architect, address..."
                aria-label="Filter leads"
                className="pl-8 pr-8 text-xs"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  aria-label="Clear search"
                  className={cn(
                    'absolute right-2 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:bg-raised hover:text-ink',
                    UI_FOCUS_RING
                  )}
                >
                  <X aria-hidden="true" className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div className="w-44 shrink-0">
              <Select
                value={regionFilter}
                onChange={(e) => setRegionFilter(e.target.value)}
                aria-label="Filter by region"
                className="text-xs"
              >
                <option value="all">All Regions</option>
                {companySettings.companyProfile.regionsServed.map((reg) => (
                  <option key={reg} value={reg}>
                    {reg}
                  </option>
                ))}
              </Select>
            </div>

            {(searchTerm || regionFilter !== 'all' || filterMode !== 'all') && (
              <button
                type="button"
                onClick={() => {
                  setSearchTerm('');
                  setRegionFilter('all');
                  setFilterMode('all');
                }}
                className={cn(
                  'inline-flex h-11 items-center px-2 text-xs font-semibold text-cobalt hover:underline md:h-9',
                  UI_FOCUS_RING
                )}
              >
                Clear
              </button>
            )}
          </div>

          <span className="font-mono text-xs tabular-nums text-muted">
            {filteredEntries.length}/{leads.length}
          </span>
        </div>
      </div>

      {/* BOARD OR LIST */}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-4">
        <div className="mx-auto max-w-[1600px]">
          {viewMode === 'kanban' ? (
            <div className="flex flex-col gap-3 pb-2 md:flex-row md:overflow-x-auto">
              {STAGES.map((stage) => {
                const stageEntries = filteredEntries.filter(
                  ({ lead }) => lead.stage === stage.key
                );
                const stageTotal = stageEntries.reduce(
                  (acc, { lead }) => acc + lead.estimatedValueNZD,
                  0
                );
                const blockedCount = stageEntries.filter(
                  ({ signal }) => signal.severity === 'blocked'
                ).length;
                const attentionCount = stageEntries.filter(
                  ({ signal }) => signal.severity === 'attention'
                ).length;

                return (
                  <div
                    key={stage.key}
                    className="flex w-full flex-col rounded-lg border border-line bg-surface p-3 md:max-h-[calc(100dvh-260px)] md:w-72 md:flex-shrink-0"
                  >
                    <div className="mb-2 flex items-center justify-between gap-2 border-b border-line pb-2">
                      <div className="min-w-0">
                        <h2 className="truncate text-sm font-semibold leading-5 text-ink">
                          {stage.label}
                        </h2>
                        <span className="font-mono text-xs tabular-nums text-muted">
                          {formatNZD(stageTotal)}
                        </span>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        {blockedCount > 0 && (
                          <StatusChip tone="blocked" showDot={false}>
                            {blockedCount}
                          </StatusChip>
                        )}
                        {attentionCount > 0 && (
                          <StatusChip tone="due" showDot={false}>
                            {attentionCount}
                          </StatusChip>
                        )}
                        <span className="font-mono text-xs font-semibold tabular-nums text-ink-2">
                          {stageEntries.length}
                        </span>
                      </div>
                    </div>

                    <div className="flex-1 space-y-2 overflow-y-auto pr-0.5">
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
                                  className={cn(
                                    'inline-flex min-h-[44px] items-center gap-1 rounded-md px-2 text-xs font-semibold text-ink-2 hover:bg-raised hover:text-ink md:min-h-[32px]',
                                    UI_FOCUS_RING
                                  )}
                                  title="Open linked Job workspace"
                                >
                                  <Building aria-hidden="true" className="h-3 w-3" />
                                  <span>Job</span>
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onCreateQuoteFromLead(lead);
                                }}
                                className={cn(
                                  'inline-flex min-h-[44px] items-center gap-1 rounded-md px-2 text-xs font-semibold text-cobalt hover:bg-cobalt-tint md:min-h-[32px]',
                                  UI_FOCUS_RING
                                )}
                                title="Generate Quote Takeoff from this enquiry"
                              >
                                <Sparkles aria-hidden="true" className="h-3 w-3" />
                                <span>Quote →</span>
                              </button>
                            </div>
                          }
                        />
                      ))}

                      {stageEntries.length === 0 && (
                        <div className="py-3 text-center text-xs text-muted">Empty</div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : filteredEntries.length > 0 ? (
            <div className="divide-y divide-line overflow-hidden rounded-lg border border-line bg-surface">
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
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={(e) => {
                          e.stopPropagation();
                          openLinkedJobOrganism(signal);
                        }}
                        className="min-h-[44px] md:min-h-[32px]"
                      >
                        <Building aria-hidden="true" className="h-3.5 w-3.5" />
                        <span>Open Job</span>
                      </Button>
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

      {/* LEVEL-2 LEAD SHEET DRAWER */}
      <AnimatePresence>
        {selectedLead && (
          <motion.div
            variants={jobBackdropVariants}
            initial={reduced ? false : 'closed'}
            animate="open"
            exit={reduced ? undefined : 'closed'}
            className="fixed inset-0 z-50 flex items-end bg-ink/40 md:items-stretch md:justify-end"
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
              className={cn(
                'flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-xl border-t border-line bg-surface text-ink md:h-full md:max-h-none md:max-w-lg md:rounded-none md:border-l md:border-t-0',
                UI_ELEVATION.overlay
              )}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex shrink-0 justify-center pt-2 md:hidden">
                <div className="h-1 w-10 rounded-full bg-line-strong" />
              </div>

              <div className="flex shrink-0 items-start justify-between gap-3 border-b border-line bg-surface px-4 py-3.5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    {selectedLeadSignal && (
                      <StatusChip
                        tone={
                          selectedLeadSignal.severity === 'blocked'
                            ? 'blocked'
                            : selectedLeadSignal.severity === 'attention'
                            ? 'due'
                            : 'done'
                        }
                      >
                        {selectedLeadSignal.severityLabel}
                      </StatusChip>
                    )}
                    <span className="text-muted" aria-hidden="true">·</span>
                    <span className="truncate text-muted">{selectedLead.region || 'NZ'}</span>
                  </div>
                  <h2 className="mt-1 truncate text-base font-semibold text-ink">
                    {selectedLead.clientName}
                  </h2>
                  <p className="truncate text-xs text-ink-2">{selectedLead.projectAddress}</p>
                </div>
                <IconButton
                  label="Close lead details"
                  size="sm"
                  onClick={() => setSelectedLead(null)}
                >
                  <X aria-hidden="true" className="h-4 w-4" />
                </IconButton>
              </div>

              <div
                className={cn(
                  'flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 pt-4 text-xs',
                  UI_SAFE_AREA.bottomSheet
                )}
              >
                {selectedLeadSignal?.linkedJobId && onFocusProject && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-raised p-3">
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-ink">
                        Linked Job · {selectedLeadSignal.linkedJobNumber}
                      </div>
                      <div className="truncate text-xs text-muted">
                        Next: {selectedLeadSignal.nextAction.label}
                      </div>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openLinkedJobOrganism(selectedLeadSignal)}
                    >
                      <Building aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>Open Job</span>
                      <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}

                <div className="space-y-2.5 rounded-lg border border-line bg-surface p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-ink-2">Pipeline stage</span>
                    <span className="font-mono text-xs font-semibold text-ink">
                      {selectedLeadSignal?.stageLabel || selectedLead.stage.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={() => onCreateQuoteFromLead(selectedLead)}
                      className="flex-1"
                    >
                      <FileText aria-hidden="true" className="h-3.5 w-3.5" />
                      <span>Create Quote from Lead</span>
                    </Button>
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => handleStageAdvance(selectedLead)}
                    >
                      <span>Advance Stage</span>
                      <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Scope &amp; Specification
                  </h3>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-lg border border-line bg-raised p-2.5">
                      <span className="block text-xs text-muted">Architect / Builder</span>
                      <span className="mt-0.5 block truncate text-sm font-semibold text-ink">
                        {selectedLead.companyOrArchitect || 'Direct Client'}
                      </span>
                    </div>
                    <div className="rounded-lg border border-line bg-raised p-2.5">
                      <span className="block text-xs text-muted">Estimated Value</span>
                      <span className="mt-0.5 block font-mono text-sm font-semibold tabular-nums text-ink">
                        {formatNZD(selectedLead.estimatedValueNZD)}
                      </span>
                    </div>
                    <div className="rounded-lg border border-line bg-raised p-2.5">
                      <span className="block text-xs text-muted">Profile Preferred</span>
                      <span className="mt-0.5 block truncate text-sm font-semibold text-ink">
                        {selectedLead.profilePreferred}
                      </span>
                    </div>
                    <div className="rounded-lg border border-line bg-raised p-2.5">
                      <span className="block text-xs text-muted">Material</span>
                      <span className="mt-0.5 block truncate text-sm font-semibold text-ink">
                        {selectedLead.materialPreferred}
                      </span>
                    </div>
                    <div className="rounded-lg border border-line bg-raised p-2.5">
                      <span className="block text-xs text-muted">Roof Area &amp; Pitch</span>
                      <span className="mt-0.5 block font-mono text-sm font-semibold tabular-nums text-ink">
                        {selectedLead.roofAreaM2} m² @ {selectedLead.pitchDegrees}°
                      </span>
                    </div>
                    <div className="rounded-lg border border-line bg-raised p-2.5">
                      <span className="block text-xs text-muted">Wind &amp; Exposure</span>
                      <span className="mt-0.5 block truncate text-sm font-semibold text-ink">
                        {selectedLead.windZone} · {selectedLead.exposureZone}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Contact &amp; Follow-Up
                  </h3>
                  <div className="space-y-1.5">
                    {selectedLead.email && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface p-2.5">
                        <div className="flex min-w-0 items-center gap-2">
                          <Mail aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted" />
                          <span className="truncate text-sm text-ink">{selectedLead.email}</span>
                        </div>
                        <a
                          href={`mailto:${selectedLead.email}`}
                          className={cn(
                            'shrink-0 text-xs font-semibold text-cobalt hover:underline',
                            UI_FOCUS_RING
                          )}
                        >
                          Email
                        </a>
                      </div>
                    )}

                    {selectedLead.phone && (
                      <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface p-2.5">
                        <div className="flex min-w-0 items-center gap-2">
                          <Phone aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-muted" />
                          <span className="font-mono text-sm tabular-nums text-ink">
                            {selectedLead.phone}
                          </span>
                        </div>
                        <a
                          href={`tel:${selectedLead.phone}`}
                          className={cn(
                            'shrink-0 text-xs font-semibold text-cobalt hover:underline',
                            UI_FOCUS_RING
                          )}
                        >
                          Call
                        </a>
                      </div>
                    )}

                    <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface p-2.5">
                      <div className="flex items-center gap-2 text-xs text-ink-2">
                        <Calendar aria-hidden="true" className="h-3.5 w-3.5 text-muted" />
                        <span>Next follow-up due</span>
                      </div>
                      <strong
                        className={cn(
                          'font-mono text-xs font-semibold tabular-nums',
                          selectedLeadSignal?.isOverdue ? 'text-danger' : 'text-ink'
                        )}
                      >
                        {formatDate(selectedLead.nextFollowUpDate)}
                      </strong>
                    </div>
                  </div>
                </div>

                <div className="space-y-2">
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">
                    Notes &amp; Timeline
                  </h3>
                  <div className="max-h-48 space-y-1.5 overflow-y-auto">
                    {selectedLead.notes.map((note, index) => (
                      <div
                        key={index}
                        className="rounded-lg border border-line bg-raised p-2.5 text-xs leading-[18px] text-ink-2"
                      >
                        {note}
                      </div>
                    ))}
                  </div>

                  <div className="flex gap-2 pt-1">
                    <Input
                      type="text"
                      value={newNoteText}
                      onChange={(e) => setNewNoteText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') handleAddNote();
                      }}
                      placeholder="Add internal note or site update..."
                      className="min-w-0 flex-1 text-xs"
                    />
                    <Button
                      variant="primary"
                      size="sm"
                      onClick={handleAddNote}
                      disabled={!newNoteText.trim()}
                    >
                      Add
                    </Button>
                  </div>
                </div>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      <Modal
        open={isAddModalOpen}
        onClose={() => setIsAddModalOpen(false)}
        title="New Enquiry"
        description="Capture who, where, and what. Measure and pricing come next."
        size="md"
      >
        <form onSubmit={handleCreateLeadSubmit} className="space-y-4">
          {!canCreate && (
            <div className="flex items-center gap-2 rounded-lg border border-line bg-surface p-3 text-xs text-ink-2">
              <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0 text-warning" />
              <span>Role ({ROLE_LABELS[activeRole]}) cannot create new enquiries.</span>
            </div>
          )}

          <Field label="Customer / client name" htmlFor="lead-client-name" required>
            <Input
              id="lead-client-name"
              type="text"
              required
              autoFocus
              placeholder="e.g. John Henderson"
              value={leadClientName}
              onChange={(e) => setLeadClientName(e.target.value)}
            />
          </Field>

          <Field
            label="Project name"
            htmlFor="lead-project-name"
            hint="Or enter a site address below."
          >
            <Input
              id="lead-project-name"
              type="text"
              placeholder="e.g. Omaha Beach House"
              value={leadProjectName}
              onChange={(e) => setLeadProjectName(e.target.value)}
            />
          </Field>

          <Field
            label="Site address"
            htmlFor="lead-site-address"
            hint="Required if there is no project name."
          >
            <Input
              id="lead-site-address"
              type="text"
              placeholder="e.g. 42 Omaha Drive, Omaha Beach"
              value={leadSiteAddress}
              onChange={(e) => setLeadSiteAddress(e.target.value)}
            />
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Phone" htmlFor="lead-phone">
              <Input
                id="lead-phone"
                type="tel"
                placeholder="021 000 0000"
                value={leadPhone}
                onChange={(e) => setLeadPhone(e.target.value)}
              />
            </Field>
            <Field label="Email" htmlFor="lead-email">
              <Input
                id="lead-email"
                type="email"
                placeholder="client@domain.co.nz"
                value={leadEmail}
                onChange={(e) => setLeadEmail(e.target.value)}
              />
            </Field>
          </div>

          <Field label="Lead source" htmlFor="lead-source">
            <Select
              id="lead-source"
              value={leadSource}
              onChange={(e) => setLeadSource(e.target.value)}
            >
              <option value="">Optional</option>
              {leadSources.map((source) => (
                <option key={source} value={source}>
                  {source}
                </option>
              ))}
            </Select>
          </Field>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Job type" htmlFor="lead-job-type">
              <Select
                id="lead-job-type"
                value={leadJobType}
                onChange={(e) => setLeadJobType(e.target.value)}
              >
                <option value="">Optional</option>
                {activeJobTypes.map((jt) => (
                  <option key={jt.id} value={jt.id}>
                    {jt.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Profile interest" htmlFor="lead-profile">
              <Select
                id="lead-profile"
                value={leadProfile}
                onChange={(e) => setLeadProfile(e.target.value as RoofingProfile | '')}
              >
                <option value="">Undecided</option>
                <option value="Archtech Super Seam 38mm">Super Seam 38mm</option>
                <option value="Archtech Angle Seam">Angle Seam</option>
                <option value="Archtech Double Angle Seam">Double Angle Seam</option>
                <option value="Archtech Interlocking Panels">Interlocking Panels</option>
                <option value="TRS Corrugate 0.55mm">TRS Corrugate 0.55mm</option>
              </Select>
            </Field>
            <Field label="Material interest" htmlFor="lead-material">
              <Select
                id="lead-material"
                value={leadMaterial}
                onChange={(e) => setLeadMaterial(e.target.value as CoilMaterial | '')}
              >
                <option value="">Undecided</option>
                <option value="Kiwicolour® Vitor+ PVDF (The Roofing Store)">Vitor+ PVDF</option>
                <option value="Kiwicolour® Zenex+ Extreme Coastal">Zenex+ Coastal</option>
                <option value="The Roofing Store MagnaFlow®">MagnaFlow®</option>
                <option value="VMZinc® Anthra-Zinc">VMZinc®</option>
              </Select>
            </Field>
          </div>

          {leadError && (
            <div
              role="alert"
              className="rounded-lg border border-danger/30 bg-danger-tint px-3 py-2 text-xs text-danger"
            >
              {leadError}
            </div>
          )}

          <ModalFooter>
            <Button
              variant="secondary"
              onClick={() => setIsAddModalOpen(false)}
              className="w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              disabled={!canCreate}
              className="w-full sm:w-auto"
            >
              Create enquiry
            </Button>
          </ModalFooter>
        </form>
      </Modal>
    </div>
  );
};
