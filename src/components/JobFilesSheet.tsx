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
      className="fixed inset-0 z-[95] flex items-end justify-center bg-ink/75 sm:items-center sm:p-4 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11"
      role="dialog"
      aria-modal="true"
      aria-label={`Files for ${project.projectNumber}`}
      onClick={onClose}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-3xl flex-col overflow-hidden rounded-t-lg border border-line bg-raised text-ink  sm:rounded-lg"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line bg-white px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-cobalt-tint text-cobalt">
              <FolderOpen aria-hidden="true" className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-ink">Job files</h2>
              <p className="truncate text-xs text-muted">
                {project.projectNumber} · {street}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close job files"
            className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-line bg-white text-ink-2 hover:bg-sunken hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt/30"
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
