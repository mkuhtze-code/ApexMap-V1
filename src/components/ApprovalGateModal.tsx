import React, { useState } from 'react';
import { Project, SiteProgressUpdateSubmission, SitePhoto, ActivityLogItem } from '../types/crm';
import { 
  ShieldCheck, 
  CheckCircle2, 
  XCircle, 
  Clock, 
  Camera, 
  FileText, 
  Edit3, 
  X, 
  AlertTriangle, 
  ChevronRight, 
  Check, 
  Lock, 
  Eye, 
  EyeOff,
  UserCheck
} from 'lucide-react';
import { formatDate } from '../utils/formatters';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  projects: Project[];
  onUpdateProject: (updatedProject: Project) => void;
  activeProjectId?: string;
  reviewerName?: string;
}

export const ApprovalGateModal: React.FC<Props> = ({
  isOpen,
  onClose,
  projects,
  onUpdateProject,
  activeProjectId,
  reviewerName = 'Marcus Kuhtze (Project Manager)'
}) => {
  const [selectedFilterProjectId, setSelectedFilterProjectId] = useState<string>(activeProjectId || 'all');
  const [editingSubmissionId, setEditingSubmissionId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<'pending' | 'history'>('pending');

  if (!isOpen) return null;

  // Flatten submissions across projects
  const allSubmissions = projects.flatMap(p => 
    (p.siteUpdateSubmissions || []).map((s: any) => ({ ...s, project: p }))
  );

  const filteredSubmissions = allSubmissions.filter(s => {
    if (selectedFilterProjectId !== 'all' && s.projectId !== selectedFilterProjectId) {
      return false;
    }
    return activeTab === 'pending' 
      ? s.status === 'pending_pm_review' 
      : (s.status === 'approved_published' || s.status === 'approved_edited' || s.status === 'rejected');
  });

  const pendingCount = allSubmissions.filter(s => s.status === 'pending_pm_review').length;

  const showToast = (msg: string) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  const handleApproveAndPublish = (
    submission: any,
    customTitle?: string,
    customNotes?: string
  ) => {
    const proj = submission.project;
    const nowIso = new Date().toISOString();
    const finalTitle = customTitle || submission.title;
    const finalNotes = customNotes || submission.internalNotes;

    // 1. Update the submission item
    const updatedSubmissions = ((proj.siteUpdateSubmissions || []) as any[]).map(s => {
      if (s.id === submission.id) {
        return {
          ...s,
          approvalStatus: (customTitle || customNotes) ? ('approved' as const) : ('approved' as const),
          reviewedBy: reviewerName,
          reviewedAt: nowIso,
          clientFacingTitle: finalTitle,
          clientFacingNotes: finalNotes,
          publishedToClientPortal: true
        };
      }
      return s;
    });

    // 2. If it has a photo, add to project.photos
    let updatedPhotos = [...(proj.photos || [])];
    if (submission.photoUrl) {
      const newPhoto: SitePhoto = {
        id: `p-${Date.now()}`,
        url: submission.photoUrl,
        caption: finalTitle,
        phase: submission.photoPhase || 'Site Progress',
        takenAt: submission.submittedAt ? submission.submittedAt.slice(0, 10) : new Date().toISOString().slice(0, 10),
        uploadedBy: submission.author || reviewerName
      };
      updatedPhotos = [newPhoto, ...updatedPhotos];
    }

    // 3. Update milestones if suggested
    let updatedMilestones = [...(proj.milestones || [])];
    if (submission.suggestedMilestoneId) {
      updatedMilestones = updatedMilestones.map(m => {
        if (m.id === submission.suggestedMilestoneId) {
          return {
            ...m,
            completed: true,
            completedAt: nowIso.slice(0, 10),
            inspectorName: reviewerName
          };
        }
        return m;
      });
    }

    // 4. Update percent complete if suggested and higher
    let updatedPercent = proj.progressPercent;
    if (submission.suggestedPercentComplete && submission.suggestedPercentComplete > proj.progressPercent) {
      updatedPercent = submission.suggestedPercentComplete;
    }

    // 5. Activity feed entry
    const activityItem: ActivityLogItem = {
      id: `act-${Date.now()}`,
      entityId: proj.id,
      entityType: 'project',
      type: 'milestone',
      title: `PM Approved & Published: ${finalTitle}`,
      details: `${reviewerName} approved site submission from ${submission.author} (${submission.authorRole}). Published to client portal.`,
      author: reviewerName,
      timestamp: nowIso.replace('T', ' ').slice(0, 16)
    };

    const updatedProj: Project = {
      ...proj,
      siteUpdateSubmissions: updatedSubmissions,
      photos: updatedPhotos,
      milestones: updatedMilestones,
      progressPercent: updatedPercent,
      activityFeed: [activityItem, ...(proj.activityFeed || [])]
    };

    onUpdateProject(updatedProj);
    setEditingSubmissionId(null);
    showToast(`Approved & published to client portal: "${finalTitle}"`);
  };

  const handleRejectSubmission = (
    submission: any
  ) => {
    const proj = submission.project;
    const nowIso = new Date().toISOString();

    const updatedSubmissions = ((proj.siteUpdateSubmissions || []) as any[]).map(s => {
      if (s.id === submission.id) {
        return {
          ...s,
          approvalStatus: 'rejected' as const,
          reviewedBy: reviewerName,
          reviewedAt: nowIso,
          publishedToClientPortal: false,
          reviewNotes: 'Internal record only — not appropriate for client portal publication.'
        };
      }
      return s;
    });

    const activityItem: ActivityLogItem = {
      id: `act-${Date.now()}`,
      entityId: proj.id,
      entityType: 'project',
      type: 'note',
      title: `Submission Marked Internal Only: ${submission.title}`,
      details: `${reviewerName} retained submission from ${submission.author} as internal staff record. Hidden from client.`,
      author: reviewerName,
      timestamp: nowIso.replace('T', ' ').slice(0, 16)
    };

    const updatedProj: Project = {
      ...proj,
      siteUpdateSubmissions: updatedSubmissions,
      activityFeed: [activityItem, ...(proj.activityFeed || [])]
    };

    onUpdateProject(updatedProj);
    showToast(`Marked internal-only (rejected from client portal)`);
  };

  return (
    <div className="fixed inset-0 z-50 bg-ink/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5 overflow-y-auto font-sans max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11">
      <div className="bg-white rounded-lg max-w-3xl w-full  border border-line overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="p-5 sm:p-6 bg-ink text-white flex items-start justify-between gap-4 border-b border-line">
          <div>
            <div className="flex items-center gap-2">
              <span className="p-1 rounded bg-warning-tint text-warning">
                <ShieldCheck className="w-5 h-5" />
              </span>
              <h2 className="text-lg font-bold">Site Progress Approval Gate</h2>
              {pendingCount > 0 && (
                <span className="px-2 py-0.5 rounded-full text-xs font-mono font-bold bg-warning-tint text-muted">
                  {pendingCount} Pending
                </span>
              )}
            </div>
            <p className="text-xs text-muted mt-1">
              Site staff records remain strictly internal until Project Manager approval. Protect client clarity and trust.
            </p>
          </div>

          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-muted hover:text-white hover:bg-ink transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Filter & Sub-Nav */}
        <div className="p-3 sm:px-6 bg-raised border-b border-line flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="inline-flex rounded-lg bg-sunken p-0.5 border border-line-strong">
            <button
              onClick={() => setActiveTab('pending')}
              className={`px-3 py-1.5 rounded-md font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'pending'
                  ? 'bg-white text-ink '
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              <Clock className="w-3.5 h-3.5 text-warning" />
              <span>Pending Review ({pendingCount})</span>
            </button>

            <button
              onClick={() => setActiveTab('history')}
              className={`px-3 py-1.5 rounded-md font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'history'
                  ? 'bg-white text-ink '
                  : 'text-ink-2 hover:text-ink'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5 text-success" />
              <span>Approval History</span>
            </button>
          </div>

          <div className="flex items-center gap-2">
            <span className="text-muted font-medium">Filter Project:</span>
            <select
              value={selectedFilterProjectId}
              onChange={(e) => setSelectedFilterProjectId(e.target.value)}
              className="px-2.5 py-1 bg-white border border-line-strong rounded-lg text-ink focus:outline-none focus:ring-1 focus:ring-line"
            >
              <option value="all">All Projects ({projects.length})</option>
              {projects.map(p => (
                <option key={p.id} value={p.id}>
                  {p.projectNumber} · {p.title.slice(0, 24)}...
                </option>
              ))}
            </select>
          </div>
        </div>

        {toastMessage && (
          <div className="mx-6 mt-3 p-3 bg-success-tint border border-success/30 text-success text-xs rounded-xl flex items-center gap-2 font-medium">
            <Check className="w-4 h-4 text-success shrink-0" />
            <span>{toastMessage}</span>
          </div>
        )}

        {/* Content list */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
          {filteredSubmissions.length === 0 ? (
            <div className="p-12 text-center text-muted border border-dashed border-line rounded-lg">
              <ShieldCheck className="w-10 h-10 mx-auto text-muted mb-2" />
              <p className="text-sm font-semibold text-ink-2">
                {activeTab === 'pending' ? 'No pending site submissions awaiting review.' : 'No previous approval records match this filter.'}
              </p>
              <p className="text-xs text-muted mt-1">
                When site foremen or installers record updates on site, they queue here for review before publishing.
              </p>
            </div>
          ) : (
            filteredSubmissions.map(sub => {
              const isEditing = editingSubmissionId === sub.id;
              const isApproved = sub.status === 'approved_published' || sub.status === 'approved_edited';
              const isRejected = sub.status === 'rejected';

              return (
                <div
                  key={sub.id}
                  className={`p-5 rounded-lg border transition-all space-y-3 ${
                    isApproved 
                      ? 'bg-success-tint border-success/30' 
                      : isRejected
                      ? 'bg-danger-tint border-danger/30'
                      : 'bg-white border-line-strong  hover:border-line'
                  }`}
                >
                  {/* Card top */}
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-mono font-bold text-ink bg-sunken px-2 py-0.5 rounded border border-line">
                        {sub.project.projectNumber}
                      </span>
                      <span className="font-semibold text-ink-2">{sub.project.title}</span>
                      <span>·</span>
                      <span className="text-muted">{sub.submittedAt}</span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className={`px-2 py-0.5 rounded-full text-xs font-mono font-bold uppercase ${
                        isApproved
                          ? 'bg-success-tint text-success'
                          : isRejected
                          ? 'bg-danger-tint text-danger'
                          : 'bg-warning-tint text-warning'
                      }`}>
                        {isApproved ? 'Published to Client' : isRejected ? 'Internal Staff Only' : 'Awaiting PM Approval'}
                      </span>
                    </div>
                  </div>

                  {/* Submission Body */}
                  <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
                    {/* Optional photo preview */}
                    {sub.photoUrl && (
                      <div className="md:col-span-1 rounded-xl overflow-hidden border border-line bg-sunken aspect-video md:aspect-square relative">
                        <img
                          src={sub.photoUrl}
                          alt={sub.photoCaption || sub.title}
                          className="w-full h-full object-cover"
                        />
                        <div className="absolute top-1 right-1 bg-ink/80 text-white text-xs font-mono px-1.5 py-0.5 rounded flex items-center gap-1">
                          <Camera className="w-3 h-3" />
                          <span>Photo</span>
                        </div>
                      </div>
                    )}

                    <div className={sub.photoUrl ? 'md:col-span-3 space-y-2' : 'md:col-span-4 space-y-2'}>
                      <div>
                        <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                          <span>{sub.author}</span>
                          <span className="text-xs text-muted font-mono capitalize">({sub.authorRole.replace('_', ' ')})</span>
                        </div>
                        <h4 className="text-sm font-bold text-ink mt-0.5">{sub.title}</h4>
                      </div>

                      <div className="p-3 bg-raised rounded-xl border border-line text-xs text-ink-2 font-sans">
                        <span className="text-xs uppercase font-bold text-muted block mb-0.5">
                          Site Internal Notes:
                        </span>
                        <p>{sub.internalNotes}</p>
                      </div>

                      {/* Suggested impacts */}
                      <div className="flex flex-wrap items-center gap-3 text-xs text-ink-2">
                        {sub.suggestedPercentComplete && (
                          <div className="flex items-center gap-1">
                            <span className="text-muted">Suggested Progress:</span>
                            <span className="font-mono font-bold text-ink">{sub.suggestedPercentComplete}%</span>
                          </div>
                        )}
                        {sub.suggestedMilestoneId && (
                          <div className="flex items-center gap-1">
                            <span className="text-muted">Milestone:</span>
                            <span className="font-semibold text-ink">{sub.suggestedMilestoneId}</span>
                          </div>
                        )}
                      </div>

                      {/* Display Published Text if already approved */}
                      {isApproved && sub.clientFacingTitle && (
                        <div className="p-3 bg-success-tint border border-success/30 rounded-xl text-xs text-success">
                          <div className="flex items-center gap-1.5 font-bold text-success mb-0.5">
                            <Eye className="w-3.5 h-3.5 text-success" />
                            <span>Live in Client Portal:</span>
                          </div>
                          <p className="font-semibold">{sub.clientFacingTitle}</p>
                          {sub.clientFacingNotes && <p className="text-xs text-success mt-0.5">{sub.clientFacingNotes}</p>}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Inline Edit Formulation */}
                  {isEditing && (
                    <div className="p-4 bg-cobalt-tint rounded-xl border border-cobalt/30 space-y-3 text-xs">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-cobalt flex items-center gap-1.5">
                          <Edit3 className="w-3.5 h-3.5 text-cobalt" />
                          <span>Edit Client-Facing Wording (Calm Tradie Tone)</span>
                        </span>
                        <button
                          onClick={() => setEditingSubmissionId(null)}
                          className="text-muted hover:text-ink-2"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>

                      <div>
                        <label className="font-semibold text-ink-2 block mb-1">Client-Facing Title:</label>
                        <input
                          type="text"
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="w-full px-3 py-1.5 bg-white border border-line-strong rounded-lg text-ink focus:outline-none focus:ring-1 focus:ring-line"
                        />
                      </div>

                      <div>
                        <label className="font-semibold text-ink-2 block mb-1">Client-Facing Note:</label>
                        <textarea
                          rows={2}
                          value={editNotes}
                          onChange={(e) => setEditNotes(e.target.value)}
                          className="w-full px-3 py-1.5 bg-white border border-line-strong rounded-lg text-ink focus:outline-none focus:ring-1 focus:ring-line"
                        />
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-1">
                        <button
                          onClick={() => setEditingSubmissionId(null)}
                          className="px-3 py-1.5 bg-white text-ink-2 border border-line-strong rounded-lg font-semibold"
                        >
                          Cancel
                        </button>
                        <button
                          onClick={() => handleApproveAndPublish(sub, editTitle, editNotes)}
                          className="px-4 py-1.5 bg-success-tint hover:bg-success-tint text-white font-bold rounded-lg  cursor-pointer flex items-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Approve &amp; Publish Edited Update</span>
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Actions Bar for Pending Submissions */}
                  {sub.status === 'pending_pm_review' && !isEditing && (
                    <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-line">
                      <div className="text-xs text-muted flex items-center gap-1.5">
                        <Lock className="w-3.5 h-3.5 text-muted" />
                        <span>Client portal remains hidden until you approve this item.</span>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleRejectSubmission(sub)}
                          className="px-3 py-1.5 bg-white hover:bg-danger-tint text-danger border border-line-strong hover:border-danger/30 rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Keep Internal Only</span>
                        </button>

                        <button
                          onClick={() => {
                            setEditingSubmissionId(sub.id);
                            setEditTitle(sub.title);
                            setEditNotes(sub.internalNotes);
                          }}
                          className="px-3 py-1.5 bg-white hover:bg-sunken text-ink-2 border border-line-strong rounded-lg text-xs font-bold transition-colors cursor-pointer flex items-center gap-1"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          <span>Edit &amp; Publish</span>
                        </button>

                        <button
                          onClick={() => handleApproveAndPublish(sub)}
                          className="px-4 py-1.5 bg-success-tint hover:bg-success-tint text-white rounded-lg text-xs font-bold  transition-colors cursor-pointer flex items-center gap-1.5"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>Approve &amp; Publish</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        <div className="p-4 bg-raised border-t border-line flex items-center justify-between text-xs text-muted">
          <div className="flex items-center gap-2">
            <UserCheck className="w-4 h-4 text-muted" />
            <span>Reviewing as: <strong className="text-ink">{reviewerName}</strong></span>
          </div>

          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-ink text-white rounded-lg font-bold hover:bg-ink transition-colors cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
