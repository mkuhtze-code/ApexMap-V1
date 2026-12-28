import React, { useEffect, useState } from 'react';
import { X, Loader2, FolderPlus, AlertTriangle } from 'lucide-react';
import {
  Project,
  ProjectCategory,
  RoofingProfile,
  CoilMaterial
} from '../types/crm';
import { useAuth } from '../contexts/AuthContext';
import { ROLE_LABELS } from '../lib/authority';
import { resolveAuthority } from '../lib/teamAuthority';
import { generateProjectUuid } from '../lib/projectsRepository';
import { useCompanySettings } from '../hooks/useCompanySettings';
import { getActiveJobTypes, getDefaultDeliveryMethod } from '../lib/companySettings';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onAddProject: (
    newProject: Project,
    options?: { createDriveFolder?: boolean }
  ) => Promise<void> | void;
}

const PROFILE_OPTIONS: RoofingProfile[] = [
  'Archtech Super Seam 38mm',
  'Archtech Angle Seam',
  'Archtech Double Angle Seam',
  'Archtech Snaplock 38mm',
  'Archtech Interlocking Panels',
  'Archtech Weatherboard Step Panels',
  'TRS Corrugate 0.55mm',
  'TRS Plumbdeck Trapezoidal 0.55mm'
];

const MATERIAL_OPTIONS: { value: CoilMaterial; label: string }[] = [
  { value: 'Kiwicolour® Vitor+ PVDF (The Roofing Store)', label: 'Kiwicolour® Vitor+ PVDF' },
  { value: 'Kiwicolour® Zenex+ Extreme Coastal', label: 'Kiwicolour® Zenex+ Coastal' },
  { value: 'The Roofing Store MagnaFlow®', label: 'MagnaFlow®' },
  { value: 'VMZinc® Anthra-Zinc', label: 'VMZinc® Anthra-Zinc' },
  { value: 'Weathering Steel (CORTEN)', label: 'Weathering Steel (CORTEN)' }
];

export const NewJobModal: React.FC<Props> = ({ isOpen, onClose, onAddProject }) => {
  const { driveConnected, connectGoogleDrive, profile, activeRole, authorityOverrides } = useAuth();
  const companySettings = useCompanySettings();
  const activeJobTypes = getActiveJobTypes(companySettings);
  const canCreate = resolveAuthority(activeRole, authorityOverrides).createJobs;

  const [clientName, setClientName] = useState('');
  const [title, setTitle] = useState('');
  const [siteAddress, setSiteAddress] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [jobType, setJobType] = useState<string>('');
  const [profileInterest, setProfileInterest] = useState<RoofingProfile | ''>('');
  const [materialInterest, setMaterialInterest] = useState<CoilMaterial | ''>('');
  const [createDriveFolder, setCreateDriveFolder] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const resetForm = () => {
    setClientName('');
    setTitle('');
    setSiteAddress('');
    setClientPhone('');
    setClientEmail('');
    setJobType('');
    setProfileInterest('');
    setMaterialInterest('');
    setCreateDriveFolder(true);
    setSubmitError(null);
  };

  const handleClose = () => {
    if (isSubmitting) return;
    setSubmitError(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    if (!canCreate) {
      setSubmitError(`Role "${ROLE_LABELS[activeRole]}" cannot create new enquiries or jobs.`);
      return;
    }

    const trimmedClient = clientName.trim();
    const trimmedTitle = title.trim();
    const trimmedSite = siteAddress.trim();

    if (!trimmedClient) {
      setSubmitError('Please enter a customer or client name.');
      return;
    }

    if (!trimmedTitle && !trimmedSite) {
      setSubmitError('Please enter a project name or a site address.');
      return;
    }

    setIsSubmitting(true);
    setSubmitError(null);
    const projectId = generateProjectUuid();

    const resolvedTitle = trimmedTitle || trimmedSite.split(',')[0].trim() || trimmedSite;
    const selectedType = activeJobTypes.find((opt) => opt.id === jobType);
    const today = new Date().toISOString().split('T')[0];
    const defaultStage = companySettings.jobsPipeline.defaultStageOnCreate || 'enquiry_measure';
    const derivedStatus: Project['status'] =
      defaultStage === 'completed'
        ? 'completed'
        : defaultStage === 'qa_snagging'
        ? 'snagging'
        : defaultStage === 'active_onsite'
        ? 'in_progress'
        : 'pre_construction';

    const defaultDelivery = getDefaultDeliveryMethod(companySettings);

    const newProject: Project = {
      id: projectId,
      projectNumber: '',
      title: resolvedTitle,
      clientName: trimmedClient,
      clientEmail: clientEmail.trim(),
      clientPhone: clientPhone.trim() || undefined,
      architect: '',
      headContractor: '',
      siteAddress: trimmedSite,
      region: companySettings.companyProfile.defaultRegion || '',
      roofAreaM2: 0,
      category: selectedType?.category,
      isReRoof: selectedType?.isReRoof ? true : undefined,
      profile: profileInterest || companySettings.catalogueDefaults.defaultProfile,
      material: materialInterest || companySettings.catalogueDefaults.defaultMaterial,
      colorName: '',
      windZone: companySettings.companyProfile.defaultWindZone || 'High',
      exposureZone: companySettings.companyProfile.defaultExposureZone || 'Zone C (Medium)',
      contractValueNZD: 0,
      startDate: today,
      targetCompletionDate: '',
      deliveryMethodId: defaultDelivery.id,
      ...(defaultDelivery.requiresAccessNote && companySettings.delivery.defaultSiteAccessNote.trim()
        ? { siteAccessNote: companySettings.delivery.defaultSiteAccessNote.trim() }
        : {}),
      progressPercent: defaultStage === 'completed' ? 100 : 0,
      status: derivedStatus,
      jobStage: defaultStage,
      ps3Status: 'pending',
      milestones: [],
      variations: [],
      photos: [],
      timeEntries: [],
      activityFeed: [
        {
          id: `act-${Date.now()}`,
          entityId: projectId,
          entityType: 'project',
          type: 'note',
          title: 'Enquiry created',
          details: trimmedSite ? `Site: ${trimmedSite}` : 'New enquiry logged.',
          author: profile?.full_name || 'Operations',
          timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
        }
      ]
    };

    try {
      await onAddProject(newProject, { createDriveFolder });
      resetForm();
      onClose();
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Unable to create enquiry.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div className="ui-overlay-root flex items-center justify-center bg-ink/40 p-4 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_select]:min-w-11 max-lg:[&_textarea]:min-h-11">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="New Enquiry"
        className="flex max-h-full w-full max-w-lg flex-col overflow-hidden rounded-xl border border-line bg-white text-xs "
      >
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-line px-6 py-4">
          <div>
            <h2 className="text-base font-bold text-ink">New Enquiry</h2>
            <p className="text-xs text-muted mt-0.5">
              Start with who, where, and what. Measure and quote details come next.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-muted hover:text-ink-2 hover:bg-sunken cursor-pointer transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="min-h-0 flex-1 space-y-4 overflow-y-auto p-6">
          {!canCreate && (
            <div className="p-3 rounded-lg bg-warning-tint border border-warning/30 text-warning flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-warning shrink-0" />
              <span>
                Your current role ({ROLE_LABELS[activeRole]}) does not have permission to create
                new jobs or enquiries.
              </span>
            </div>
          )}

          <div>
            <label className="block font-medium text-ink-2 mb-1">
              Customer / Client Name *
            </label>
            <input
              type="text"
              required
              placeholder="e.g. Julian & Sarah Vance"
              value={clientName}
              onChange={(e) => setClientName(e.target.value)}
              className="w-full px-3 py-2 bg-raised border border-line rounded-lg text-ink focus:bg-white focus:outline-none focus:border-line"
            />
          </div>

          <div className="space-y-3">
            <div>
              <label className="block font-medium text-ink-2 mb-1">
                Project Name <span className="text-muted font-normal">(or enter site address below)</span>
              </label>
              <input
                type="text"
                placeholder="e.g. Takapuna Coastal Pavilion"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full px-3 py-2 bg-raised border border-line rounded-lg text-ink focus:bg-white focus:outline-none focus:border-line"
              />
            </div>

            <div>
              <label className="block font-medium text-ink-2 mb-1">
                Site Address <span className="text-muted font-normal">(required if no project name)</span>
              </label>
              <input
                type="text"
                placeholder="e.g. 88 Matakana Valley Road, Matakana"
                value={siteAddress}
                onChange={(e) => setSiteAddress(e.target.value)}
                className="w-full px-3 py-2 bg-raised border border-line rounded-lg text-ink focus:bg-white focus:outline-none focus:border-line"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-ink-2 mb-1">Phone</label>
              <input
                type="tel"
                placeholder="021 000 0000"
                value={clientPhone}
                onChange={(e) => setClientPhone(e.target.value)}
                className="w-full px-3 py-2 bg-raised border border-line rounded-lg text-ink focus:bg-white focus:outline-none focus:border-line"
              />
            </div>
            <div>
              <label className="block font-medium text-ink-2 mb-1">Email</label>
              <input
                type="email"
                placeholder="client@domain.co.nz"
                value={clientEmail}
                onChange={(e) => setClientEmail(e.target.value)}
                className="w-full px-3 py-2 bg-raised border border-line rounded-lg text-ink focus:bg-white focus:outline-none focus:border-line"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div>
              <label className="block font-medium text-ink-2 mb-1">Job Type</label>
              <select
                value={jobType}
                onChange={(e) => setJobType(e.target.value)}
                className="w-full px-2.5 py-2 bg-raised border border-line rounded-lg text-ink focus:bg-white focus:outline-none focus:border-line cursor-pointer"
              >
                <option value="">Select job type (optional)</option>
                {activeJobTypes.map((opt) => (
                  <option key={opt.id} value={opt.id}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-ink-2 mb-1">Profile Interest</label>
              <select
                value={profileInterest}
                onChange={(e) => setProfileInterest(e.target.value as RoofingProfile | '')}
                className="w-full px-2.5 py-2 bg-raised border border-line rounded-lg text-ink focus:bg-white focus:outline-none focus:border-line cursor-pointer"
              >
                <option value="">
                  Default ({companySettings.catalogueDefaults.defaultProfile.replace(/^Archtech\s+/i, '')})
                </option>
                {PROFILE_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block font-medium text-ink-2 mb-1">Material Interest</label>
              <select
                value={materialInterest}
                onChange={(e) => setMaterialInterest(e.target.value as CoilMaterial | '')}
                className="w-full px-2.5 py-2 bg-raised border border-line rounded-lg text-ink focus:bg-white focus:outline-none focus:border-line cursor-pointer"
              >
                <option value="">
                  Default ({companySettings.catalogueDefaults.defaultMaterial.replace(/\s*\(.*?\)/g, '')})
                </option>
                {MATERIAL_OPTIONS.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="p-3 rounded-lg bg-raised border border-line flex items-center justify-between gap-3">
            <label className="flex items-center gap-2 cursor-pointer text-ink-2">
              <input
                type="checkbox"
                checked={createDriveFolder}
                onChange={(e) => setCreateDriveFolder(e.target.checked)}
                className="rounded border-line-strong"
              />
              <FolderPlus className="w-3.5 h-3.5 text-cobalt shrink-0" />
              <span>Create Google Drive folder</span>
            </label>
            {!driveConnected && createDriveFolder && (
              <button
                type="button"
                onClick={() => connectGoogleDrive()}
                className="px-2.5 py-1 text-xs font-semibold text-cobalt bg-cobalt-tint hover:bg-cobalt-tint border border-cobalt/30 rounded cursor-pointer shrink-0 whitespace-nowrap"
              >
                Connect Google
              </button>
            )}
          </div>

          {submitError && (
            <div className="p-2.5 rounded-lg bg-danger-tint border border-danger/30 text-danger">
              {submitError}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-3 border-t border-line">
            <button
              type="button"
              onClick={handleClose}
              disabled={isSubmitting}
              className="px-4 py-2 text-xs font-medium text-ink-2 hover:text-ink rounded-lg hover:bg-sunken cursor-pointer whitespace-nowrap"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isSubmitting || !canCreate}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-ink hover:bg-ink rounded-lg transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
            >
              {isSubmitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
              <span>{isSubmitting ? 'Creating enquiry...' : 'Create enquiry'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

