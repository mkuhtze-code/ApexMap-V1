import React, { useState } from 'react';
import { 
  Project, 
  SiteProgressUpdateSubmission, 
  ProjectProgressNote, 
  SitePhoto 
} from '../types/crm';
import { formatDate } from '../utils/formatters';
import { 
  CheckCircle2, 
  Edit3, 
  Check, 
  X, 
  TrendingUp
} from 'lucide-react';

interface Props {
  projects: Project[];
  onUpdateProject: (updated: Project) => void;
  onOpenProjectDetails?: (projectId: string) => void;
  reviewerName?: string;
  canApprove?: boolean;
}

export const ApprovalQueueView: React.FC<Props> = ({
  projects,
  onUpdateProject,
  onOpenProjectDetails,
  reviewerName = 'Marcus Kuhtze (Project Manager)',
  canApprove = true
}) => {
  const [filterProject, setFilterProject] = useState<string>('all');
  const [activeTab, setActiveTab] = useState<'pending' | 'approved' | 'rejected'>('pending');

  // "Edit then Publish" modal state
  const [editingSubmission, setEditingSubmission] = useState<{
    submission: SiteProgressUpdateSubmission;
    project: Project;
  } | null>(null);

  const [editNotes, setEditNotes] = useState('');
  const [editPercent, setEditPercent] = useState<number>(0);
  const [editCompletionDate, setEditCompletionDate] = useState('');

  // Rejection modal state
  const [rejectingSubmission, setRejectingSubmission] = useState<{
    submission: SiteProgressUpdateSubmission;
    project: Project;
  } | null>(null);
  const [rejectReason, setRejectReason] = useState('');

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

  const pendingList = allSubmissions.filter(item => item.submission.approvalStatus === 'pending' || (item.submission as any).status === 'pending');
  const approvedList = allSubmissions.filter(item => item.submission.approvalStatus === 'approved' || (item.submission as any).status === 'approved');
  const rejectedList = allSubmissions.filter(item => item.submission.approvalStatus === 'rejected' || (item.submission as any).status === 'rejected');

  const displayedList = activeTab === 'pending' ? pendingList : activeTab === 'approved' ? approvedList : rejectedList;

  // Direct Approval
  const handleApproveDirect = (submission: SiteProgressUpdateSubmission, targetProject: Project) => {
    if (!canApprove) return;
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
          reviewNotes: 'Approved directly by Project Manager'
        };
      }
      return s;
    });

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

  const handleOpenEdit = (submission: SiteProgressUpdateSubmission, targetProject: Project) => {
    setEditingSubmission({ submission, project: targetProject });
    setEditNotes(submission.notes || '');
    setEditPercent(submission.proposedProgressPercent !== undefined ? submission.proposedProgressPercent : targetProject.progressPercent);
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
          editedNotes: editNotes.trim(),
          reviewNotes: 'Edited and published by Project Manager'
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
        photoUrl: submission.photoUrls?.[0]
      });
    }

    const updatedProject: Project = {
      ...targetProject,
      siteUpdateSubmissions: updatedSubmissions,
      publicProgressNotes: newPublicNotes,
      progressPercent: editPercent,
      estimatedCompletionDate: editCompletionDate || targetProject.estimatedCompletionDate
    };

    onUpdateProject(updatedProject);
    setEditingSubmission(null);
  };

  const handleReject = (e: React.FormEvent) => {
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
          reviewNotes: rejectReason.trim() || 'Declined by Project Manager'
        };
      }
      return s;
    });

    onUpdateProject({
      ...targetProject,
      siteUpdateSubmissions: updatedSubmissions
    });

    setRejectingSubmission(null);
    setRejectReason('');
  };

  return (
    <div className="space-y-3">
      {/* Compact Approvals Toolbar */}
      <div className="bg-white rounded-xl border border-slate-200 px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-baseline gap-2 text-xs">
          <span className="text-sm font-bold tracking-tight text-slate-900">Approvals</span>
          <span className="text-slate-300">·</span>
          <span className="font-mono font-semibold text-amber-700 tabular-nums">
            {pendingList.length} pending
          </span>
          <span className="text-slate-300">·</span>
          <span className="font-mono text-slate-500 tabular-nums">
            {approvedList.length} published
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="flex items-center bg-slate-100 p-0.5 rounded-lg border border-slate-200 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setActiveTab('pending')}
              className={`px-2.5 min-h-[32px] rounded-md transition-colors cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'pending'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Pending</span>
              <span className="font-mono text-[11px] tabular-nums text-amber-700">{pendingList.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('approved')}
              className={`px-2.5 min-h-[32px] rounded-md transition-colors cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'approved'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Published</span>
              <span className="font-mono text-[11px] tabular-nums text-slate-500">{approvedList.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('rejected')}
              className={`px-2.5 min-h-[32px] rounded-md transition-colors cursor-pointer flex items-center gap-1.5 ${
                activeTab === 'rejected'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <span>Rejected</span>
              <span className="font-mono text-[11px] tabular-nums text-slate-500">{rejectedList.length}</span>
            </button>
          </div>

          <select
            value={filterProject}
            onChange={(e) => setFilterProject(e.target.value)}
            className="text-xs bg-slate-50 border border-slate-200 rounded-lg px-2.5 min-h-[34px] text-slate-800 focus:outline-none cursor-pointer"
          >
            <option value="all">All Jobs</option>
            {projects.map(p => (
              <option key={p.id} value={p.id}>{p.projectNumber} — {p.title}</option>
            ))}
          </select>
        </div>
      </div>

      {/* Submissions List */}
      <div className="space-y-2.5">
        {displayedList.map(({ submission, project: targetProject }) => {
          const isPending = submission.approvalStatus === 'pending' || (submission as any).status === 'pending';

          return (
            <div
              key={submission.id}
              className={`bg-white rounded-xl border p-3.5 space-y-3 transition-colors ${
                isPending ? 'border-amber-300 ring-1 ring-amber-400/20' : 'border-slate-200'
              }`}
            >
              {/* Header Info */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  {onOpenProjectDetails ? (
                    <button
                      type="button"
                      onClick={() => onOpenProjectDetails(targetProject.id)}
                      className="inline-flex items-center gap-1.5 text-left hover:underline cursor-pointer"
                    >
                      <span className="font-mono font-bold text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded">
                        {targetProject.projectNumber}
                      </span>
                      <span className="font-bold text-slate-900">{targetProject.title}</span>
                    </button>
                  ) : (
                    <>
                      <span className="font-mono font-bold text-slate-800 bg-slate-100 px-1.5 py-0.5 rounded">
                        {targetProject.projectNumber}
                      </span>
                      <span className="font-bold text-slate-900">{targetProject.title}</span>
                    </>
                  )}
                  <span className="text-slate-300">·</span>
                  <span className="text-slate-600">{submission.submittedBy}</span>
                  <span className="text-slate-300">·</span>
                  <span className="text-slate-500 font-mono tabular-nums">{formatDate(submission.submittedAt)}</span>
                </div>

                <span className={`text-[11px] font-semibold font-mono ${
                  isPending
                    ? 'text-amber-700'
                    : submission.approvalStatus === 'approved'
                    ? 'text-emerald-700'
                    : 'text-rose-700'
                }`}>
                  {isPending ? 'Needs approval' : submission.approvalStatus === 'approved' ? 'Published' : 'Rejected'}
                </span>
              </div>

              {/* Grid: Staff Notes, Photos, Proposed Stage */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5 text-xs">
                {/* Notes Column */}
                <div className="md:col-span-2 space-y-2">
                  <span className="font-semibold text-slate-500 uppercase tracking-wider text-[10px]">
                    Field Crew Note
                  </span>
                  <div className="bg-slate-50 p-3 rounded-lg border border-slate-200 text-slate-800 leading-relaxed">
                    {submission.notes || 'No written notes provided with this submission.'}
                  </div>

                  {/* Attached Photos */}
                  {submission.photoUrls && submission.photoUrls.length > 0 && (
                    <div className="flex gap-2 overflow-x-auto pt-1">
                      {submission.photoUrls.map((url, i) => (
                        <div key={i} className="w-20 h-20 rounded-lg border border-slate-200 overflow-hidden bg-slate-100 shrink-0">
                          <img src={url} alt="Site" className="w-full h-full object-cover" />
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Proposed Metrics & Actions */}
                <div className="space-y-2.5 p-3 bg-slate-50 rounded-lg border border-slate-200 flex flex-col justify-between">
                  <div className="space-y-2">
                    <div>
                      <span className="font-semibold text-slate-400 uppercase text-[10px] block">
                        Proposed Progress
                      </span>
                      <div className="flex items-center gap-2 mt-0.5">
                        <TrendingUp className="w-4 h-4 text-amber-600" />
                        <span className="text-lg font-bold font-mono text-slate-900 tabular-nums">
                          {submission.proposedProgressPercent ?? targetProject.progressPercent}%
                        </span>
                        <span className="text-slate-400 font-mono text-[11px] tabular-nums">
                          (was {targetProject.progressPercent}%)
                        </span>
                      </div>
                    </div>

                    {submission.proposedEstimatedCompletionDate && (
                      <div>
                        <span className="font-semibold text-slate-400 uppercase text-[10px] block">
                          Target Completion
                        </span>
                        <span className="font-mono font-bold text-slate-800 tabular-nums">
                          {formatDate(submission.proposedEstimatedCompletionDate)}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* Actions Zone */}
                  {isPending && !canApprove && (
                    <div className="pt-2.5 border-t border-slate-200 text-xs text-slate-500">
                      Waiting for a person with approval rights.
                    </div>
                  )}
                  {isPending && canApprove && (
                    <div className="pt-2.5 border-t border-slate-200 space-y-1.5">
                      <button
                        type="button"
                        onClick={() => handleApproveDirect(submission, targetProject)}
                        className="w-full min-h-[38px] py-1.5 px-3 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        <Check className="w-3.5 h-3.5" />
                        <span>Approve &amp; Publish</span>
                      </button>

                      <div className="flex gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenEdit(submission, targetProject)}
                          className="flex-1 min-h-[34px] py-1 px-2 text-xs font-medium text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-lg transition-colors cursor-pointer flex items-center justify-center gap-1"
                        >
                          <Edit3 className="w-3 h-3 text-slate-500" />
                          <span>Edit</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setRejectingSubmission({ submission, project: targetProject })}
                          className="flex-1 min-h-[34px] py-1 px-2 text-xs font-medium text-rose-700 bg-white hover:bg-rose-50 border border-slate-200 rounded-lg transition-colors cursor-pointer"
                        >
                          Reject
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {displayedList.length === 0 && (
          <div className="bg-white rounded-xl border border-slate-200 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 text-slate-700">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span className="font-semibold">
                {activeTab === 'pending' ? 'No pending site updates awaiting approval' : `No ${activeTab} site updates`}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {filterProject !== 'all' && (
                <button
                  type="button"
                  onClick={() => setFilterProject('all')}
                  className="px-2.5 py-1 rounded-md border border-slate-200 text-slate-700 font-semibold hover:bg-slate-50 cursor-pointer"
                >
                  All Jobs
                </button>
              )}
              {activeTab === 'pending' && approvedList.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveTab('approved')}
                  className="px-2.5 py-1 rounded-md bg-slate-900 text-white font-semibold hover:bg-slate-800 cursor-pointer"
                >
                  View Published ({approvedList.length})
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Edit Before Publish Modal */}
      {editingSubmission && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-lg w-full p-5 shadow-xl space-y-4 text-xs animate-in fade-in duration-150">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                Edit Site Note before Client Publication
              </h3>
              <button
                onClick={() => setEditingSubmission(null)}
                className="p-1 rounded-md text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmEditPublish} className="space-y-3">
              <div>
                <label className="block text-slate-700 font-semibold mb-1">
                  Client-Facing Note *
                </label>
                <textarea
                  rows={4}
                  required
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-slate-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-semibold mb-1">Progress %</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    value={editPercent}
                    onChange={(e) => setEditPercent(Number(e.target.value))}
                    className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none font-mono"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-semibold mb-1">Target Completion Date</label>
                  <input
                    type="date"
                    value={editCompletionDate}
                    onChange={(e) => setEditCompletionDate(e.target.value)}
                    className="w-full px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none font-mono"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingSubmission(null)}
                  className="px-3.5 py-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg cursor-pointer"
                >
                  Save & Publish to Client
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reject Submission Modal */}
      {rejectingSubmission && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-5 shadow-xl space-y-4 text-xs animate-in fade-in duration-150">
            <h3 className="text-base font-bold text-slate-900">
              Reject Site Submission
            </h3>
            <p className="text-slate-600">
              Please enter the reason for rejecting this update. Site staff will be notified to resubmit.
            </p>

            <form onSubmit={handleReject} className="space-y-3">
              <div>
                <label className="block text-slate-700 font-semibold mb-1">Rejection Reason</label>
                <textarea
                  rows={3}
                  required
                  placeholder="e.g. Please retake photo with clearer lighting on the flashing overlap."
                  value={rejectReason}
                  onChange={(e) => setRejectReason(e.target.value)}
                  className="w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:bg-white focus:outline-none focus:border-slate-800"
                />
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectingSubmission(null)}
                  className="px-3 py-1.5 text-slate-600 hover:text-slate-900 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-1.5 font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer"
                >
                  Confirm Rejection
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
