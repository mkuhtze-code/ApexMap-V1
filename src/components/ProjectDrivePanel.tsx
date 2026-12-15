import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  FolderPlus,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  Users,
  XCircle
} from 'lucide-react';
import { Project } from '../types/crm';
import {
  AppRoleName,
  ApprovalRow,
  ProjectEventRow,
  ProjectMemberRow,
  QuoteMetaRow
} from '../types/database';
import { useAuth } from '../contexts/AuthContext';
import { resolveAuthority } from '../lib/teamAuthority';
import {
  canApproveItem,
  canManageMembers,
  canRequestApproval,
  canUploadDriveFiles,
  isClientRole,
  ROLE_LABELS,
  sanitizeExternalUrl
} from '../lib/authority';
import {
  deleteJobFile,
  downloadJobFile,
  DriveAuthRequiredError,
  DriveFileRecord,
  ensureHierarchyAndCreateProjectFolder,
  formatDriveFolderUrl,
  formatProjectFolderName,
  listJobFiles,
  uploadJobFile
} from '../lib/googleDrive';
import {
  addProjectMemberByEmail,
  decideProjectApproval,
  fetchProjectApprovals,
  fetchProjectEvents,
  fetchProjectMembers,
  fetchProjectQuotesMeta,
  logProjectEvent,
  requestProjectApproval
} from '../lib/projectsRepository';
import { formatNZD } from '../utils/formatters';
import { GoogleSignInButton } from './GoogleSignInButton';

interface ProjectDrivePanelProps {
  project: Project;
  onUpdateProject: (updated: Project) => void;
  filesOnly?: boolean;
}

const APPROVAL_PRESETS = [
  'Quote ready for client',
  'Ready for manufacture',
  'Substrate & pre-start sign-off',
  'Practical completion & PS3'
];

function formatBytes(raw?: string): string {
  const bytes = Number(raw);
  if (!Number.isFinite(bytes) || bytes <= 0) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const ProjectDrivePanel: React.FC<ProjectDrivePanelProps> = ({
  project,
  onUpdateProject,
  filesOnly = false
}) => {
  const {
    driveConnected,
    needsDriveAuth,
    isSigningInGoogle,
    driveAuthError,
    connectGoogleDrive,
    markDriveAuthNeeded,
    supabaseConfigured,
    supabaseUser,
    profile,
    activeRole,
    authorityOverrides
  } = useAuth();

  const fileInputRef = useRef<HTMLInputElement>(null);

  const [driveFiles, setDriveFiles] = useState<DriveFileRecord[]>([]);
  const [isLoadingFiles, setIsLoadingFiles] = useState(false);
  const [isCreatingFolder, setIsCreatingFolder] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [driveStatusMsg, setDriveStatusMsg] = useState<string | null>(null);
  const [driveError, setDriveError] = useState<string | null>(null);
  const [pendingDeleteFile, setPendingDeleteFile] = useState<DriveFileRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const [members, setMembers] = useState<ProjectMemberRow[]>([]);
  const [events, setEvents] = useState<ProjectEventRow[]>([]);
  const [approvals, setApprovals] = useState<ApprovalRow[]>([]);
  const [quotesMeta, setQuotesMeta] = useState<QuoteMetaRow[]>([]);

  const [memberEmail, setMemberEmail] = useState('');
  const [memberRole, setMemberRole] = useState<AppRoleName>('estimator');
  const [memberError, setMemberError] = useState<string | null>(null);
  const [isAddingMember, setIsAddingMember] = useState(false);

  const [approvalType, setApprovalType] = useState(APPROVAL_PRESETS[0]);
  const [approvalNotes, setApprovalNotes] = useState('');
  const [approvalError, setApprovalError] = useState<string | null>(null);
  const [isSubmittingApproval, setIsSubmittingApproval] = useState(false);
  const [decidingApprovalId, setDecidingApprovalId] = useState<string | null>(null);

  const authority = resolveAuthority(activeRole, authorityOverrides);
  const canUpload = authority.uploadFiles;
  const canAddMember = authority.manageTeam;
  const canReqApproval = canRequestApproval(activeRole);
  const canDecideApproval = authority.approveItems;

  const refreshDriveFiles = useCallback(async () => {
    if (!project.driveFolderId || !driveConnected) {
      setDriveFiles([]);
      return;
    }
    setIsLoadingFiles(true);
    setDriveError(null);
    try {
      const files = await listJobFiles(project.driveFolderId);
      setDriveFiles(files);
    } catch (err) {
      if (err instanceof DriveAuthRequiredError) {
        markDriveAuthNeeded();
      }
      setDriveError(err instanceof Error ? err.message : 'Unable to load Drive files.');
    } finally {
      setIsLoadingFiles(false);
    }
  }, [project.driveFolderId, driveConnected, markDriveAuthNeeded]);

  const refreshFoundationData = useCallback(async () => {
    const [mRows, eRows, aRows, qRows] = await Promise.all([
      fetchProjectMembers(project.id),
      fetchProjectEvents(project.id, { isClient: isClientRole(activeRole) }),
      fetchProjectApprovals(project.id),
      fetchProjectQuotesMeta(project.id)
    ]);
    setMembers(mRows);
    setEvents(eRows);
    setApprovals(aRows);
    setQuotesMeta(qRows);
  }, [project.id, activeRole]);

  useEffect(() => {
    refreshDriveFiles();
  }, [refreshDriveFiles]);

  useEffect(() => {
    refreshFoundationData();
  }, [refreshFoundationData, project.jobStage, project.roofAreaM2]);

  const handleLinkOrCreateFolder = async () => {
    setDriveError(null);
    setDriveStatusMsg(null);
    if (!driveConnected) {
      const ok = await connectGoogleDrive();
      if (!ok) return;
    }

    setIsCreatingFolder(true);
    try {
      const folder = await ensureHierarchyAndCreateProjectFolder({
        projectNumber: project.projectNumber,
        clientName: project.clientName,
        siteAddress: project.siteAddress
      });

      const updated: Project = {
        ...project,
        driveFolderId: folder.folderId,
        driveFolderUrl: folder.webViewLink,
        activityFeed: [
          {
            id: `act-${Date.now()}`,
            entityId: project.id,
            entityType: 'project',
            type: 'note',
            title: 'Linked Google Drive Job Folder',
            details: folder.folderPath,
            author: profile?.full_name || 'Operations',
            timestamp: new Date().toISOString().replace('T', ' ').slice(0, 16)
          },
          ...(project.activityFeed || [])
        ]
      };
      onUpdateProject(updated);

      await logProjectEvent({
        projectId: project.id,
        actorId: supabaseUser?.id || profile?.id,
        actorName: profile?.full_name,
        type: 'drive_folder_linked',
        title: `Linked Google Drive folder: ${folder.folderName}`,
        details: { folder_path: folder.folderPath },
        relatedFileId: folder.folderId,
        isClientVisible: false
      });
      await refreshFoundationData();

      setDriveStatusMsg(`Linked folder: ${folder.folderPath}`);
    } catch (err) {
      if (err instanceof DriveAuthRequiredError) {
        markDriveAuthNeeded();
      }
      setDriveError(err instanceof Error ? err.message : 'Unable to create Drive folder.');
    } finally {
      setIsCreatingFolder(false);
    }
  };

  const handleUploadChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !project.driveFolderId || !canUpload) return;

    setIsUploading(true);
    setDriveError(null);
    setDriveStatusMsg(null);
    try {
      const uploaded = await uploadJobFile(project.driveFolderId, file);
      setDriveStatusMsg(`Uploaded "${uploaded.name}" to Google Drive.`);

      await logProjectEvent({
        projectId: project.id,
        actorId: supabaseUser?.id || profile?.id,
        actorName: profile?.full_name,
        type: 'file_uploaded',
        title: `Uploaded file: ${uploaded.name}`,
        details: { mime_type: uploaded.mimeType, size: uploaded.size || file.size },
        relatedFileId: uploaded.id,
        isClientVisible: false
      });
      await refreshFoundationData();
      await refreshDriveFiles();
    } catch (err) {
      if (err instanceof DriveAuthRequiredError) {
        markDriveAuthNeeded();
      }
      setDriveError(err instanceof Error ? err.message : 'Failed to upload file.');
    } finally {
      setIsUploading(false);
    }
  };

  const handleDownload = async (file: DriveFileRecord) => {
    setDriveError(null);
    try {
      await downloadJobFile(file.id, file.name);
    } catch (err) {
      if (err instanceof DriveAuthRequiredError) {
        markDriveAuthNeeded();
      }
      setDriveError(err instanceof Error ? err.message : 'Download failed.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDeleteFile || !canUpload) return;
    setIsDeleting(true);
    setDriveError(null);
    try {
      await deleteJobFile(pendingDeleteFile.id);
      await logProjectEvent({
        projectId: project.id,
        actorId: supabaseUser?.id || profile?.id,
        actorName: profile?.full_name,
        type: 'file_deleted',
        title: `Removed Drive file: ${pendingDeleteFile.name}`,
        relatedFileId: pendingDeleteFile.id,
        isClientVisible: false
      });
      await refreshFoundationData();
      setDriveStatusMsg(`Removed "${pendingDeleteFile.name}" from Google Drive.`);
      setPendingDeleteFile(null);
      await refreshDriveFiles();
    } catch (err) {
      if (err instanceof DriveAuthRequiredError) {
        markDriveAuthNeeded();
      }
      setDriveError(err instanceof Error ? err.message : 'Unable to delete file.');
    } finally {
      setIsDeleting(false);
    }
  };

  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!memberEmail.trim() || !canAddMember) return;
    setIsAddingMember(true);
    setMemberError(null);
    const res = await addProjectMemberByEmail({
      projectId: project.id,
      email: memberEmail,
      roleName: memberRole,
      actorId: supabaseUser?.id || profile?.id,
      actorName: profile?.full_name
    });
    setIsAddingMember(false);
    if (!res.ok) {
      setMemberError(res.error || 'Could not add team member.');
      return;
    }
    setMemberEmail('');
    await refreshFoundationData();
  };

  const handleRequestApproval = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canReqApproval) return;
    setIsSubmittingApproval(true);
    setApprovalError(null);
    const res = await requestProjectApproval({
      projectId: project.id,
      type: approvalType,
      notes: approvalNotes,
      actorId: supabaseUser?.id || profile?.id,
      actorName: profile?.full_name,
      actorRole: activeRole
    });
    setIsSubmittingApproval(false);
    if (!res.ok) {
      setApprovalError(res.error || 'Could not request approval.');
      return;
    }
    setApprovalNotes('');
    await refreshFoundationData();
  };

  const handleDecideApproval = async (
    approval: ApprovalRow,
    decision: 'approved' | 'declined'
  ) => {
    if (!canDecideApproval) {
      setApprovalError('Only Admin, Project Manager, or LBP can approve or decline items.');
      return;
    }
    setDecidingApprovalId(approval.id);
    setApprovalError(null);
    const res = await decideProjectApproval({
      approvalId: approval.id,
      projectId: project.id,
      approvalType: approval.type,
      decision,
      actorId: supabaseUser?.id || profile?.id,
      actorName: profile?.full_name,
      actorRole: activeRole
    });
    setDecidingApprovalId(null);
    if (!res.ok) {
      setApprovalError(res.error || 'Could not record decision.');
      return;
    }
    await refreshFoundationData();
  };

  const safeFolderUrl = sanitizeExternalUrl(
    project.driveFolderUrl || (project.driveFolderId ? formatDriveFolderUrl(project.driveFolderId) : null)
  );
  const expectedFolderName = formatProjectFolderName(
    project.projectNumber,
    project.clientName,
    project.siteAddress
  );

  return (
    <div className="space-y-6">
      {/* Google Drive Job Folder & Files */}
      <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <FolderOpen className="w-4 h-4 text-sky-600" />
              <h3 className="font-bold text-slate-900 text-sm">
                Google Drive Job Files (Source of Truth)
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Expected folder: <span className="font-mono text-slate-700">Archtech / Jobs / {expectedFolderName}</span>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {needsDriveAuth ? (
              <GoogleSignInButton
                compact
                onClick={connectGoogleDrive}
                disabled={isSigningInGoogle}
                label={isSigningInGoogle ? 'Connecting...' : 'Sign in with Google'}
              />
            ) : (
              <>
                {!project.driveFolderId ? (
                  <button
                    type="button"
                    onClick={handleLinkOrCreateFolder}
                    disabled={isCreatingFolder || !canUpload}
                    title={
                      canUpload
                        ? 'Create or link Google Drive folder'
                        : `Role "${ROLE_LABELS[activeRole]}" cannot create Drive folders`
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                  >
                    {isCreatingFolder ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <FolderPlus className="w-3.5 h-3.5" />
                    )}
                    <span>Create / Link Drive Folder</span>
                  </button>
                ) : (
                  <>
                    {safeFolderUrl && (
                      <a
                        href={safeFolderUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        <span>Open Folder</span>
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={refreshDriveFiles}
                      disabled={isLoadingFiles}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isLoadingFiles ? 'animate-spin' : ''}`} />
                      <span>Refresh</span>
                    </button>
                    {canUpload ? (
                      <>
                        <input
                          ref={fileInputRef}
                          type="file"
                          className="hidden"
                          onChange={handleUploadChange}
                        />
                        <button
                          type="button"
                          onClick={() => fileInputRef.current?.click()}
                          disabled={isUploading}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg transition-colors cursor-pointer disabled:opacity-60"
                        >
                          {isUploading ? (
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                          ) : (
                            <Upload className="w-3.5 h-3.5" />
                          )}
                          <span>{isUploading ? 'Uploading...' : 'Upload File'}</span>
                        </button>
                      </>
                    ) : (
                      <span
                        className="px-2.5 py-1 text-[11px] font-medium text-slate-400 bg-slate-100 rounded-lg"
                        title={`Role "${ROLE_LABELS[activeRole]}" has read-only file access`}
                      >
                        Upload locked ({ROLE_LABELS[activeRole]})
                      </span>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </div>

        {(driveError || driveAuthError) && (
          <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800">
            {driveError || driveAuthError}
          </div>
        )}

        {driveStatusMsg && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
            {driveStatusMsg}
          </div>
        )}

        {project.driveFolderId && (
          <div className="text-[11px] text-slate-500 font-mono">
            Drive Folder ID: {project.driveFolderId}
          </div>
        )}

        {driveConnected && project.driveFolderId && (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            {isLoadingFiles ? (
              <div className="p-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Loading Google Drive folder contents...</span>
              </div>
            ) : driveFiles.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">
                No files in this Google Drive job folder yet. Upload architectural plans, site photos, or order packs.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {driveFiles.map((file) => {
                  const safeLink = sanitizeExternalUrl(file.webViewLink);
                  return (
                    <div
                      key={file.id}
                      className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs hover:bg-slate-50"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <FileText className="w-4 h-4 text-slate-400 shrink-0" />
                        <div className="min-w-0">
                          <span className="font-semibold text-slate-900 block truncate">
                            {file.name}
                          </span>
                          <span className="text-[11px] text-slate-400 font-mono">
                            {formatBytes(file.size)}
                            {file.modifiedTime
                              ? ` · Updated ${file.modifiedTime.slice(0, 10)}`
                              : ''}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {safeLink && (
                          <a
                            href={safeLink}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md"
                          >
                            <ExternalLink className="w-3 h-3" />
                            <span>Open</span>
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => handleDownload(file)}
                          className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-md cursor-pointer"
                        >
                          <Download className="w-3 h-3" />
                          <span>Download</span>
                        </button>
                        {canUpload && (
                          <button
                            type="button"
                            onClick={() => setPendingDeleteFile(file)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-md cursor-pointer"
                            title="Delete file from Google Drive"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {!filesOnly && (
        <>
      {/* Team Members & Operational Approvals */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="w-4 h-4 text-slate-600" />
              <h3 className="font-bold text-slate-900 text-sm">Who Is On This Job</h3>
            </div>
            <span className="text-[11px] text-slate-500 font-medium">
              Your role: {ROLE_LABELS[activeRole]}
            </span>
          </div>

          {(!supabaseConfigured || !supabaseUser) && (
            <p className="text-[11px] text-slate-400">
              Local preview mode: additions stay in session memory until Supabase auth is active.
            </p>
          )}

          <div className="divide-y divide-slate-100 text-xs">
            {members.map((m) => (
              <div key={m.id} className="py-2 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <span className="font-semibold text-slate-900 block truncate">
                    {m.profile?.full_name || m.profile?.email || m.user_id}
                  </span>
                  <span className="text-[11px] text-slate-400 block truncate">
                    {m.profile?.email}
                  </span>
                </div>
                <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 font-mono text-[10px] font-semibold uppercase">
                  {m.role?.name || 'member'}
                </span>
              </div>
            ))}
            {members.length === 0 && (
              <p className="text-slate-400 py-2">No additional members assigned to this job yet.</p>
            )}
          </div>

          {canAddMember ? (
            <form onSubmit={handleAddMember} className="pt-2 border-t border-slate-100 flex flex-wrap gap-2 text-xs">
              <input
                type="email"
                required
                placeholder="Staff or client email..."
                value={memberEmail}
                onChange={(e) => setMemberEmail(e.target.value)}
                className="flex-1 min-w-[160px] px-2.5 py-1.5 border border-slate-200 rounded-lg bg-slate-50 text-slate-900"
              />
              <select
                value={memberRole}
                onChange={(e) => setMemberRole(e.target.value as AppRoleName)}
                className="px-2.5 py-1.5 border border-slate-200 rounded-lg bg-slate-50 text-slate-900"
              >
                <option value="pm">PM</option>
                <option value="estimator">Estimator</option>
                <option value="site_lead">Site Lead</option>
                <option value="lbp">LBP</option>
                <option value="client">Client</option>
              </select>
              <button
                type="submit"
                disabled={isAddingMember}
                className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-60"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </form>
          ) : (
            <p className="text-[11px] text-slate-400 pt-2 border-t border-slate-100">
              Only Admin or Project Manager can manage project team members.
            </p>
          )}
          {memberError && <p className="text-xs text-rose-600">{memberError}</p>}
        </div>

        {/* Operational Approvals */}
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <h3 className="font-bold text-slate-900 text-sm">Workflow Approvals</h3>
            </div>
            <span className="text-[11px] text-slate-500">
              {canDecideApproval ? 'Can approve' : 'Approval gated'}
            </span>
          </div>

          {canReqApproval && (
            <form onSubmit={handleRequestApproval} className="space-y-2 pb-3 border-b border-slate-100 text-xs">
              <div className="flex flex-wrap gap-2">
                <select
                  value={approvalType}
                  onChange={(e) => setApprovalType(e.target.value)}
                  className="flex-1 min-w-[180px] px-2.5 py-1.5 border border-slate-200 rounded-lg bg-slate-50 text-slate-900 font-medium"
                >
                  {APPROVAL_PRESETS.map((preset) => (
                    <option key={preset} value={preset}>
                      {preset}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={isSubmittingApproval}
                  className="px-3 py-1.5 font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-lg cursor-pointer disabled:opacity-60"
                >
                  {isSubmittingApproval ? 'Requesting...' : 'Request Approval'}
                </button>
              </div>
              <input
                type="text"
                placeholder="Optional note (e.g. sheet count, flashing spec checked)..."
                value={approvalNotes}
                onChange={(e) => setApprovalNotes(e.target.value)}
                className="w-full px-2.5 py-1.5 border border-slate-200 rounded-lg bg-slate-50 text-slate-900"
              />
            </form>
          )}

          {approvalError && (
            <p className="text-xs text-rose-600">{approvalError}</p>
          )}

          <div className="divide-y divide-slate-100 max-h-56 overflow-y-auto text-xs">
            {approvals.map((ap) => (
              <div key={ap.id} className="py-2.5 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold text-slate-900">{ap.type}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold uppercase ${
                        ap.status === 'approved'
                          ? 'bg-emerald-50 text-emerald-700'
                          : ap.status === 'declined'
                          ? 'bg-rose-50 text-rose-700'
                          : 'bg-amber-50 text-amber-800'
                      }`}
                    >
                      {ap.status}
                    </span>
                  </div>
                  {ap.notes && <p className="text-[11px] text-slate-500 mt-0.5">{ap.notes}</p>}
                  <span className="text-[10px] text-slate-400 font-mono block mt-0.5">
                    {ap.created_at.slice(0, 16).replace('T', ' ')}
                  </span>
                </div>

                {ap.status === 'pending' && (
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={!canDecideApproval || decidingApprovalId === ap.id}
                      onClick={() => handleDecideApproval(ap, 'approved')}
                      title={
                        canDecideApproval
                          ? 'Approve'
                          : `Role "${ROLE_LABELS[activeRole]}" cannot approve items`
                      }
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold ${
                        canDecideApproval
                          ? 'bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer'
                          : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      disabled={!canDecideApproval || decidingApprovalId === ap.id}
                      onClick={() => handleDecideApproval(ap, 'declined')}
                      title={
                        canDecideApproval
                          ? 'Decline'
                          : `Role "${ROLE_LABELS[activeRole]}" cannot decline items`
                      }
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold ${
                        canDecideApproval
                          ? 'bg-slate-100 hover:bg-rose-100 text-slate-700 hover:text-rose-800 cursor-pointer'
                          : 'bg-slate-100 text-slate-400 cursor-not-allowed'
                      }`}
                    >
                      <XCircle className="w-3 h-3" />
                      <span>Decline</span>
                    </button>
                  </div>
                )}
              </div>
            ))}
            {approvals.length === 0 && (
              <p className="text-slate-400 py-2">No approval gates requested for this project yet.</p>
            )}
          </div>
        </div>
      </div>

      {/* Quotes Metadata & Operational Events */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <FileSpreadsheet className="w-4 h-4 text-slate-600" />
            <h3 className="font-bold text-slate-900 text-sm">Linked Quote Metadata</h3>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {quotesMeta.map((qm) => {
              const safePdfUrl = sanitizeExternalUrl(
                qm.drive_pdf_id ? `https://drive.google.com/file/d/${encodeURIComponent(qm.drive_pdf_id)}/view` : null
              );
              return (
                <div key={qm.id} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-slate-900">{qm.quote_number}</span>
                      <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-100 text-slate-600">
                        v{qm.version}
                      </span>
                      <span className="text-[10px] font-semibold uppercase px-1.5 py-0.5 rounded bg-sky-50 text-sky-800">
                        {qm.status}
                      </span>
                    </div>
                    <span className="text-[10px] text-slate-400 font-mono">
                      Updated {qm.updated_at.slice(0, 16).replace('T', ' ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="font-mono font-bold text-slate-900 tabular-nums">
                      {formatNZD(qm.total)}
                    </span>
                    {safePdfUrl && (
                      <a
                        href={safePdfUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sky-700 hover:text-sky-900"
                        title="Open Drive file"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              );
            })}
            {quotesMeta.length === 0 && (
              <p className="text-slate-400 py-2">
                No quotes synced to this project yet. Push BOM or save a quote to record metadata.
              </p>
            )}
          </div>
        </div>

        <div className="bg-white rounded-xl border border-slate-200 p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-slate-600" />
            <h3 className="font-bold text-slate-900 text-sm">Durable Operational Events</h3>
          </div>

          <div className="divide-y divide-slate-100 max-h-52 overflow-y-auto text-xs">
            {events.map((ev) => (
              <div key={ev.id} className="py-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-800">{ev.title}</span>
                  <span className="text-[10px] font-mono text-slate-400">
                    {ev.created_at.slice(0, 16).replace('T', ' ')}
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 flex items-center gap-2 mt-0.5">
                  <span className="font-mono uppercase text-[10px] text-sky-700">{ev.type}</span>
                  {ev.actor?.full_name && <span>· by {ev.actor.full_name}</span>}
                </div>
              </div>
            ))}
            {events.length === 0 && (
              <p className="text-slate-400 py-2">No operational events recorded for this project yet.</p>
            )}
          </div>
        </div>
      </div>
        </>
      )}

      {/* Explicit Confirmation Modal before Deleting a Google Drive File */}
      {pendingDeleteFile && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-2xs flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 shadow-2xl max-w-md w-full p-5 space-y-4 text-xs">
            <h4 className="text-sm font-bold text-slate-900">
              Delete file from Google Drive?
            </h4>
            <p className="text-slate-600 leading-relaxed">
              Are you sure you want to permanently remove{' '}
              <span className="font-semibold text-slate-900">"{pendingDeleteFile.name}"</span>{' '}
              from this project's Google Drive folder? This action cannot be undone.
            </p>
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingDeleteFile(null)}
                disabled={isDeleting}
                className="px-3 py-1.5 text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="px-3.5 py-1.5 font-semibold text-white bg-rose-600 hover:bg-rose-700 rounded-lg cursor-pointer disabled:opacity-60"
              >
                {isDeleting ? 'Deleting...' : 'Delete File'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
