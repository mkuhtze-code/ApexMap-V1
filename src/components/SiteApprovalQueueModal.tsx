import React, { useState } from 'react';
import { 
  Project, 
  SiteProgressUpdateSubmission, 
  ProjectProgressNote, 
  SitePhoto 
} from '../types/crm';
import { formatDate } from '../utils/formatters';
import { Button, EmptyState, Field, Input, Modal, ModalFooter, Select, StatusChip, Tabs, Textarea } from '../ui/primitives';
import { 
  CheckCircle2, 
  XCircle, 
  Clock, 
  ShieldCheck, 
  Edit3, 
  Camera, 
  Check, 
  X, 
  AlertTriangle, 
  Calendar, 
  TrendingUp, 
  Layers,
  ArrowRight
} from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  projects: Project[];
  onUpdateProject: (updated: Project) => void;
  activeProjectId?: string;
  reviewerName?: string;
  canApprove?: boolean;
}

export const SiteApprovalQueueModal: React.FC<Props> = ({
  isOpen,
  onClose,
  projects,
  onUpdateProject,
  activeProjectId,
  reviewerName = 'Marcus Kuhtze (Project Manager)',
  canApprove = true
}) => {
  const [filterProject, setFilterProject] = useState<string>(activeProjectId || 'all');
  const [activeTab, setActiveTab] = useState<'pending' | 'approved' | 'rejected'>('pending');

  // "Edit then Publish" modal state
  const [editingSubmission, setEditingSubmission] = useState<{
    submission: SiteProgressUpdateSubmission;
    project: Project;
  } | null>(null);

  const [editNotes, setEditNotes] = useState('');
  const [editPercent, setEditPercent] = useState<number>(0);
  const [editSelectedPhotos, setEditSelectedPhotos] = useState<string[]>([]);
  const [editDeliveryDate, setEditDeliveryDate] = useState('');
  const [editInstallDate, setEditInstallDate] = useState('');
  const [editCompletionDate, setEditCompletionDate] = useState('');

  // Rejection modal state
  const [rejectingSubmission, setRejectingSubmission] = useState<{
    submission: SiteProgressUpdateSubmission;
    project: Project;
  } | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  if (!isOpen) return null;

  // Aggregate all submissions across projects
  const allSubmissions: { submission: SiteProgressUpdateSubmission; project: Project }[] = [];
  projects.forEach(p => {
    (p.siteUpdateSubmissions || []).forEach(sub => {
      if (filterProject === 'all' || filterProject === p.id) {
        allSubmissions.push({ submission: sub, project: p });
      }
    });
  });

  // Sort descending by submission time
  allSubmissions.sort((a, b) => new Date(b.submission.submittedAt).getTime() - new Date(a.submission.submittedAt).getTime());

  const pendingList = allSubmissions.filter(item => item.submission.approvalStatus === 'pending');
  const approvedList = allSubmissions.filter(item => item.submission.approvalStatus === 'approved');
  const rejectedList = allSubmissions.filter(item => item.submission.approvalStatus === 'rejected');

  const displayedList = activeTab === 'pending' ? pendingList : activeTab === 'approved' ? approvedList : rejectedList;

  // Handlers
  const handleApproveDirect = (submission: SiteProgressUpdateSubmission, targetProject: Project) => {
    if (!canApprove) return;
    const nowIso = new Date().toISOString();
    const today = nowIso.split('T')[0];

    // 1. Mark submission approved
    const updatedSubmissions = (targetProject.siteUpdateSubmissions || []).map(s => {
      if (s.id === submission.id) {
        return {
          ...s,
          approvalStatus: 'approved' as const,
          reviewedBy: reviewerName,
          reviewedAt: nowIso,
          publishedToClient: true,
          reviewNotes: 'Approved directly by Project Manager'
        };
      }
      return s;
    });

    // 2. Prepare new public client note if note exists
    const newPublicNotes: ProjectProgressNote[] = [...(targetProject.publicProgressNotes || [])];
    if (submission.notes?.trim()) {
      newPublicNotes.unshift({
        id: `note-${Date.now()}`,
        date: today,
        author: reviewerName,
        title: `Site Progress Update (${submission.proposedProgressPercent || targetProject.progressPercent}%)`,
        note: submission.notes.trim(),
        isPublicToClient: true,
        photoUrl: submission.photoUrls?.[0]
      });
    }

    // 3. Promote approved site photos to client photos
    const newPhotos: SitePhoto[] = [...(targetProject.photos || [])];
    (submission.photoUrls || []).forEach((url, i) => {
      newPhotos.unshift({
        id: `photo-${Date.now()}-${i}`,
        url,
        caption: submission.notes ? `${submission.notes.slice(0, 60)}...` : 'Verified on-site progress inspection',
        phase: targetProject.jobStage || 'active_onsite',
        takenAt: today,
        uploadedBy: submission.submittedBy
      });
    });

    // 4. Update project progress %, status, and dates if proposed
    const updatedProject: Project = {
      ...targetProject,
      siteUpdateSubmissions: updatedSubmissions,
      publicProgressNotes: newPublicNotes,
      photos: newPhotos,
      progressPercent: submission.proposedProgressPercent !== undefined ? submission.proposedProgressPercent : targetProject.progressPercent,
      status: submission.proposedStatus || targetProject.status,
      deliveryDate: submission.proposedDeliveryDate || targetProject.deliveryDate,
      installStartDate: submission.proposedInstallStartDate || targetProject.installStartDate,
      estimatedCompletionDate: submission.proposedEstimatedCompletionDate || targetProject.estimatedCompletionDate,
      targetCompletionDate: submission.proposedEstimatedCompletionDate || targetProject.targetCompletionDate
    };

    onUpdateProject(updatedProject);
  };

  const handleOpenEditPublish = (submission: SiteProgressUpdateSubmission, targetProject: Project) => {
    setEditingSubmission({ submission, project: targetProject });
    setEditNotes(submission.notes || '');
    setEditPercent(submission.proposedProgressPercent !== undefined ? submission.proposedProgressPercent : targetProject.progressPercent);
    setEditSelectedPhotos(submission.photoUrls || []);
    setEditDeliveryDate(submission.proposedDeliveryDate || targetProject.deliveryDate || '');
    setEditInstallDate(submission.proposedInstallStartDate || targetProject.installStartDate || '');
    setEditCompletionDate(submission.proposedEstimatedCompletionDate || targetProject.estimatedCompletionDate || '');
  };

  const handleConfirmEditPublish = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSubmission) return;

    const { submission, project: targetProject } = editingSubmission;
    const nowIso = new Date().toISOString();
    const today = nowIso.split('T')[0];

    const updatedSubmissions = (targetProject.siteUpdateSubmissions || []).map(s => {
      if (s.id === submission.id) {
        return {
          ...s,
          approvalStatus: 'approved' as const,
          reviewedBy: reviewerName,
          reviewedAt: nowIso,
          publishedToClient: true,
          reviewNotes: 'Edited and published by Project Manager',
          editedNotes: editNotes.trim(),
          approvedPhotoUrls: editSelectedPhotos,
          approvedProgressPercent: editPercent,
          approvedDeliveryDate: editDeliveryDate || undefined,
          approvedInstallStartDate: editInstallDate || undefined,
          approvedEstimatedCompletionDate: editCompletionDate || undefined
        };
      }
      return s;
    });

    const newPublicNotes: ProjectProgressNote[] = [...(targetProject.publicProgressNotes || [])];
    if (editNotes.trim()) {
      newPublicNotes.unshift({
        id: `note-${Date.now()}`,
        date: today,
        author: reviewerName,
        title: `Site Progress Update (${editPercent}%)`,
        note: editNotes.trim(),
        isPublicToClient: true,
        photoUrl: editSelectedPhotos[0]
      });
    }

    const newPhotos: SitePhoto[] = [...(targetProject.photos || [])];
    editSelectedPhotos.forEach((url, i) => {
      newPhotos.unshift({
        id: `photo-${Date.now()}-${i}`,
        url,
        caption: editNotes ? `${editNotes.slice(0, 60)}...` : 'Verified on-site progress',
        phase: targetProject.jobStage || 'active_onsite',
        takenAt: today,
        uploadedBy: reviewerName
      });
    });

    const updatedProject: Project = {
      ...targetProject,
      siteUpdateSubmissions: updatedSubmissions,
      publicProgressNotes: newPublicNotes,
      photos: newPhotos,
      progressPercent: editPercent,
      deliveryDate: editDeliveryDate || targetProject.deliveryDate,
      installStartDate: editInstallDate || targetProject.installStartDate,
      estimatedCompletionDate: editCompletionDate || targetProject.estimatedCompletionDate,
      targetCompletionDate: editCompletionDate || targetProject.targetCompletionDate
    };

    onUpdateProject(updatedProject);
    setEditingSubmission(null);
  };

  const handleConfirmReject = (e: React.FormEvent) => {
    e.preventDefault();
    if (!rejectingSubmission) return;

    const { submission, project: targetProject } = rejectingSubmission;
    const nowIso = new Date().toISOString();

    const updatedSubmissions = (targetProject.siteUpdateSubmissions || []).map(s => {
      if (s.id === submission.id) {
        return {
          ...s,
          approvalStatus: 'rejected' as const,
          reviewedBy: reviewerName,
          reviewedAt: nowIso,
          publishedToClient: false,
          reviewNotes: rejectReason.trim() || 'Declined by Project Manager (Internal note only)'
        };
      }
      return s;
    });

    const updatedProject: Project = {
      ...targetProject,
      siteUpdateSubmissions: updatedSubmissions
    };

    onUpdateProject(updatedProject);
    setRejectingSubmission(null);
    setRejectReason('');
  };

  return (
    <>
      <Modal
        open={isOpen}
        onClose={onClose}
        title="Site Progress Update Approval Gate"
        description="Site staff records are internal only. Client portal updates require Project Manager approval."
        icon={<ShieldCheck aria-hidden="true" className="h-4 w-4 text-cobalt" />}
        size="lg"
      >
        <div data-testid="site-approvals" className="space-y-3">
          <div className="space-y-2">
            <Tabs
              label="Site approval status"
              value={activeTab}
              onChange={(id) => setActiveTab(id as typeof activeTab)}
              items={[
                { id: 'pending', label: `Pending Review (${pendingList.length})` },
                { id: 'approved', label: `Approved & Published (${approvedList.length})` },
                { id: 'rejected', label: `Rejected (${rejectedList.length})` }
              ]}
            />
            <Field label="Project" htmlFor="site-approval-project" className="sm:w-64">
              <Select
                id="site-approval-project"
                value={filterProject}
                onChange={(e) => setFilterProject(e.target.value)}
              >
                <option value="all">All Projects</option>
                {projects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.projectNumber} - {project.title}
                  </option>
                ))}
              </Select>
            </Field>
          </div>

          {displayedList.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 aria-hidden="true" className="h-4 w-4" />}
              title={`No ${activeTab} site updates`}
              description={
                activeTab === 'pending'
                  ? 'All site staff submissions have been reviewed and resolved.'
                  : `No site update submissions currently marked as ${activeTab}.`
              }
            />
          ) : (
            <div className="divide-y divide-line rounded-lg border border-line">
              {displayedList.map(({ submission, project: targetProject }) => {
                const isPending = submission.approvalStatus === 'pending';
                const isApproved = submission.approvalStatus === 'approved';

                return (
                  <article key={submission.id} className="space-y-3 p-3 md:p-4">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <span className="font-mono font-semibold tabular-nums text-ink">
                          {targetProject.projectNumber}
                        </span>
                        <span className="font-semibold text-ink">{targetProject.title}</span>
                        <span className="text-muted">By {submission.submittedBy}</span>
                        <span className="text-muted">· {formatDate(submission.submittedAt)}</span>
                      </div>
                      <StatusChip tone={isPending ? 'due' : isApproved ? 'done' : 'blocked'}>
                        {isPending ? 'Pending PM Review' : isApproved ? 'Published to Client' : 'Rejected'}
                      </StatusChip>
                    </div>

                    <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-3">
                      <div className="space-y-2 md:col-span-2">
                        <div className="text-xs font-semibold text-muted">Site Staff Progress Notes</div>
                        <p className="rounded-md border border-line bg-raised p-3 leading-relaxed text-ink-2">
                          {submission.notes || 'No verbal notes provided with this site update.'}
                        </p>
                        {submission.editedNotes && (
                          <div className="rounded-md border border-line bg-success-tint p-3 text-success">
                            <span className="block text-xs font-semibold">PM Edited Version (Published)</span>
                            <p className="mt-1">{submission.editedNotes}</p>
                          </div>
                        )}
                      </div>

                      <dl className="space-y-2 rounded-md border border-line bg-raised p-3">
                        <div>
                          <dt className="text-xs text-muted">Proposed Completion</dt>
                          <dd className="mt-0.5 flex flex-wrap items-baseline gap-1.5">
                            <span className="font-mono text-base font-semibold tabular-nums text-ink">
                              {submission.proposedProgressPercent !== undefined
                                ? `${submission.proposedProgressPercent}%`
                                : `${targetProject.progressPercent}%`}
                            </span>
                            <span className="text-xs text-muted">(Current: {targetProject.progressPercent}%)</span>
                          </dd>
                        </div>
                        {submission.proposedStatus && (
                          <div>
                            <dt className="text-xs text-muted">Proposed Job Stage</dt>
                            <dd className="font-medium capitalize text-ink">{submission.proposedStatus.replace('_', ' ')}</dd>
                          </div>
                        )}
                        {submission.proposedDeliveryDate && (
                          <div>
                            <dt className="text-xs text-muted">Delivery Date</dt>
                            <dd className="font-mono tabular-nums text-ink">{formatDate(submission.proposedDeliveryDate)}</dd>
                          </div>
                        )}
                        {submission.proposedEstimatedCompletionDate && (
                          <div>
                            <dt className="text-xs text-muted">Estimated Completion</dt>
                            <dd className="font-mono font-semibold tabular-nums text-ink">
                              {formatDate(submission.proposedEstimatedCompletionDate)}
                            </dd>
                            <dd className="text-xs text-muted">Sensitive - PM approval required</dd>
                          </div>
                        )}
                      </dl>
                    </div>

                    {submission.photoUrls && submission.photoUrls.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-xs font-semibold text-muted">
                          Attached On-Site Photos ({submission.photoUrls.length})
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {submission.photoUrls.map((url, idx) => (
                            <div key={idx} className="h-20 w-20 overflow-hidden rounded-md border border-line bg-sunken">
                              <img src={url} alt="Site progress" className="h-full w-full object-cover" />
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {isPending ? (
                      <div className="flex flex-col gap-2 border-t border-line pt-3 sm:flex-row sm:items-center sm:justify-between">
                        <div className="flex items-center gap-1.5 text-xs text-muted">
                          <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0" />
                          <span>
                            {canApprove
                              ? 'Client will not see this until you approve or edit.'
                              : 'Waiting for a person with approval rights.'}
                          </span>
                        </div>
                        {canApprove && (
                          <div className="flex flex-wrap gap-2">
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => setRejectingSubmission({ submission, project: targetProject })}
                            >
                              Reject
                            </Button>
                            <Button
                              variant="secondary"
                              size="sm"
                              onClick={() => handleOpenEditPublish(submission, targetProject)}
                            >
                              <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Edit then Publish</span>
                            </Button>
                            <Button
                              size="sm"
                              onClick={() => handleApproveDirect(submission, targetProject)}
                            >
                              <Check className="h-3.5 w-3.5" aria-hidden="true" />
                              <span>Approve &amp; Publish</span>
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-xs text-muted">
                        <span>Reviewed by: {submission.reviewedBy || 'Marcus Kuhtze'}</span>
                        <span>Review: {submission.reviewNotes || 'Actioned'}</span>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>

        <ModalFooter className="mt-4 flex flex-col gap-2 border-t border-line pt-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-xs text-muted">
            High-Trust Quality Assurance: All client-facing updates undergo verified gatekeeping.
          </span>
          <Button variant="secondary" onClick={onClose}>
            Close Approval Queue
          </Button>
        </ModalFooter>
      </Modal>

      <Modal
        open={Boolean(editingSubmission)}
        onClose={() => setEditingSubmission(null)}
        title="Refine & Publish to Client Portal"
        icon={<Edit3 aria-hidden="true" className="h-4 w-4 text-cobalt" />}
      >
        <form onSubmit={handleConfirmEditPublish} className="space-y-3">
          <Field
            label="Client-Facing Progress Note (remove jargon, refine tone)"
            htmlFor="site-approval-edit-notes"
          >
            <Textarea
              id="site-approval-edit-notes"
              rows={4}
              value={editNotes}
              onChange={(e) => setEditNotes(e.target.value)}
              placeholder="Standing seam trays completed on North Gable. Underlay inspected and compliant..."
            />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Approved Progress %" htmlFor="site-approval-edit-percent">
              <Input
                id="site-approval-edit-percent"
                type="number"
                min={0}
                max={100}
                value={editPercent}
                onChange={(e) => setEditPercent(Number(e.target.value))}
                className="font-mono tabular-nums"
              />
            </Field>
            <Field label="Estimated Completion Date" htmlFor="site-approval-edit-completion">
              <Input
                id="site-approval-edit-completion"
                type="date"
                value={editCompletionDate}
                onChange={(e) => setEditCompletionDate(e.target.value)}
                className="font-mono tabular-nums"
              />
            </Field>
          </div>
          <p className="rounded-md border border-line bg-warning-tint p-3 text-xs text-warning">
            Note: Client portal visibility controls also apply. If &quot;Estimated Completion Date&quot; toggle is disabled on the project, the date remains hidden until deliberately switched on.
          </p>
          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => setEditingSubmission(null)}>
              Cancel
            </Button>
            <Button type="submit">
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>Publish to Client Portal</span>
            </Button>
          </ModalFooter>
        </form>
      </Modal>

      <Modal
        open={Boolean(rejectingSubmission)}
        onClose={() => setRejectingSubmission(null)}
        title="Reject Site Update Submission"
        icon={<AlertTriangle aria-hidden="true" className="h-4 w-4 text-danger" />}
      >
        <p className="text-[13px] leading-5 text-ink-2">
          This update will not be published to the client portal and will be logged internally with your reason.
        </p>
        <form onSubmit={handleConfirmReject} className="mt-3 space-y-3">
          <Field label="Reason for Rejection" htmlFor="site-approval-reject-reason" required>
            <Textarea
              id="site-approval-reject-reason"
              rows={3}
              required
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Internal note only; photo does not meet client presentation standards; date requires supplier confirmation."
            />
          </Field>
          <ModalFooter>
            <Button type="button" variant="secondary" onClick={() => setRejectingSubmission(null)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger">
              Confirm Rejection
            </Button>
          </ModalFooter>
        </form>
      </Modal>
    </>
  );
};
