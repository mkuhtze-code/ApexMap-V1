import React, { useEffect } from 'react';
import { FolderOpen, X } from 'lucide-react';
import { Project } from '../types/crm';
import { ProjectDrivePanel } from './ProjectDrivePanel';

interface Props {
  project: Project;
  onClose: () => void;
  onUpdateProject: (updated: Project) => void;
}

/**
 * Phone-first job files surface. Reuses the existing Google Drive job folder
 * panel so there is one real place for job files.
 */
export const JobFilesSheet: React.FC<Props> = ({ project, onClose, onUpdateProject }) => {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const street = (project.siteAddress || project.title || 'Job').split(',')[0].trim();

  return (
    <div
      className="fixed inset-0 z-[95] flex items-end justify-center bg-slate-950/75 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Files for ${project.projectNumber}`}
      onClick={onClose}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-2xl border border-slate-200 bg-slate-50 text-slate-900 shadow-2xl sm:rounded-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <FolderOpen aria-hidden="true" className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900">Job files</h2>
              <p className="truncate text-xs text-slate-500">
                {project.projectNumber} · {street}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close job files"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
          >
            <X aria-hidden="true" className="h-5 w-5" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3 sm:p-5">
          <ProjectDrivePanel project={project} onUpdateProject={onUpdateProject} filesOnly />
        </div>
      </div>
    </div>
  );
};
