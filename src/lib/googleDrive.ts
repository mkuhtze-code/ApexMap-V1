import { clearGoogleDriveAccessToken, getGoogleDriveAccessToken } from './googleAuth';

const DRIVE_API_BASE = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_BASE = 'https://www.googleapis.com/upload/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';

export interface DriveFileRecord {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  modifiedTime?: string;
  webViewLink?: string;
  iconLink?: string;
}

export interface DriveFolderResult {
  folderId: string;
  folderName: string;
  folderPath: string;
  webViewLink?: string;
}

function getEnvSetting(key: string, fallback: string): string {
  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> }).env;
    const raw = (metaEnv?.[key] || '').trim();
    return raw || fallback;
  } catch {
    return fallback;
  }
}

export class DriveAuthRequiredError extends Error {
  constructor(message = 'Google Drive sign-in is required to continue.') {
    super(message);
    this.name = 'DriveAuthRequiredError';
  }
}

function requireAccessToken(): string {
  const token = getGoogleDriveAccessToken();
  if (!token) {
    throw new DriveAuthRequiredError();
  }
  return token;
}

async function driveFetch(url: string, init: RequestInit = {}): Promise<Response> {
  const token = requireAccessToken();
  const headers = new Headers(init.headers);
  headers.set('Authorization', `Bearer ${token}`);

  const res = await fetch(url, { ...init, headers });
  if (res.status === 401) {
    clearGoogleDriveAccessToken();
    throw new DriveAuthRequiredError('Your Google Drive session expired. Please sign in again.');
  }
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`Google Drive request failed (${res.status}): ${errText}`);
  }
  return res;
}

function escapeDriveQuery(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export function sanitizeDriveSegment(value: string): string {
  return value
    .replace(/[\\/:*?"<>|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatProjectFolderName(
  projectNumber: string,
  clientName: string,
  siteAddress: string
): string {
  const num = sanitizeDriveSegment(projectNumber || 'JOB');
  const client = sanitizeDriveSegment(clientName || 'Client');
  const addr = sanitizeDriveSegment(siteAddress || 'Site');
  return `${num} – ${client} – ${addr}`;
}

export function formatDriveFolderUrl(folderId: string): string {
  return `https://drive.google.com/drive/folders/${encodeURIComponent(folderId)}`;
}

async function findFolderByName(name: string, parentId?: string): Promise<DriveFileRecord | null> {
  const clauses = [
    `name = '${escapeDriveQuery(name)}'`,
    `mimeType = '${FOLDER_MIME}'`,
    'trashed = false'
  ];
  if (parentId) {
    clauses.push(`'${escapeDriveQuery(parentId)}' in parents`);
  } else {
    clauses.push(`'root' in parents`);
  }

  const params = new URLSearchParams({
    q: clauses.join(' and '),
    fields: 'files(id, name, mimeType, webViewLink)',
    pageSize: '1',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true'
  });

  const res = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`);
  const data = (await res.json()) as { files?: DriveFileRecord[] };
  return data.files?.[0] ?? null;
}

async function createFolder(name: string, parentId?: string): Promise<DriveFileRecord> {
  const body: Record<string, unknown> = {
    name,
    mimeType: FOLDER_MIME
  };
  if (parentId) {
    body.parents = [parentId];
  }

  const params = new URLSearchParams({
    fields: 'id, name, mimeType, webViewLink',
    supportsAllDrives: 'true'
  });

  const res = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });

  return (await res.json()) as DriveFileRecord;
}

async function ensureFolder(name: string, parentId?: string): Promise<DriveFileRecord> {
  const existing = await findFolderByName(name, parentId);
  if (existing) return existing;
  return createFolder(name, parentId);
}

/**
 * Ensures `<RootFolder> / <JobsFolder> / <ProjectNumber – Client – Address>` exists
 * and returns the project folder metadata.
 */
export async function ensureHierarchyAndCreateProjectFolder(opts: {
  projectNumber: string;
  clientName: string;
  siteAddress: string;
}): Promise<DriveFolderResult> {
  const rootName = getEnvSetting('VITE_GOOGLE_DRIVE_ROOT_FOLDER_NAME', 'Archtech');
  const jobsName = getEnvSetting('VITE_GOOGLE_DRIVE_JOBS_FOLDER_NAME', 'Jobs');
  const projectFolderName = formatProjectFolderName(
    opts.projectNumber,
    opts.clientName,
    opts.siteAddress
  );

  const rootFolder = await ensureFolder(rootName);
  const jobsFolder = await ensureFolder(jobsName, rootFolder.id);
  const projectFolder = await ensureFolder(projectFolderName, jobsFolder.id);

  return {
    folderId: projectFolder.id,
    folderName: projectFolder.name,
    folderPath: `${rootName} / ${jobsName} / ${projectFolder.name}`,
    webViewLink: projectFolder.webViewLink || formatDriveFolderUrl(projectFolder.id)
  };
}

export async function listJobFiles(folderId: string): Promise<DriveFileRecord[]> {
  if (!folderId) return [];
  const params = new URLSearchParams({
    q: `'${escapeDriveQuery(folderId)}' in parents and trashed = false`,
    fields: 'files(id, name, mimeType, size, modifiedTime, webViewLink, iconLink)',
    orderBy: 'folder,modifiedTime desc',
    pageSize: '100',
    supportsAllDrives: 'true',
    includeItemsFromAllDrives: 'true'
  });

  const res = await driveFetch(`${DRIVE_API_BASE}/files?${params.toString()}`);
  const data = (await res.json()) as { files?: DriveFileRecord[] };
  return data.files ?? [];
}

export async function uploadJobFile(folderId: string, file: File): Promise<DriveFileRecord> {
  const metadata = {
    name: file.name,
    parents: [folderId]
  };

  const form = new FormData();
  form.append(
    'metadata',
    new Blob([JSON.stringify(metadata)], { type: 'application/json' })
  );
  form.append('file', file);

  const params = new URLSearchParams({
    uploadType: 'multipart',
    fields: 'id, name, mimeType, size, modifiedTime, webViewLink, iconLink',
    supportsAllDrives: 'true'
  });

  const res = await driveFetch(`${DRIVE_UPLOAD_BASE}/files?${params.toString()}`, {
    method: 'POST',
    body: form
  });

  return (await res.json()) as DriveFileRecord;
}

export async function downloadJobFile(fileId: string, fileName: string): Promise<void> {
  const res = await driveFetch(
    `${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?alt=media&supportsAllDrives=true`
  );
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  try {
    const a = document.createElement('a');
    a.href = objectUrl;
    a.download = fileName || 'download';
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
  }
}

/**
 * Permanently deletes or trashes a file in Google Drive.
 * Callers MUST confirm explicitly with the user in UI before calling this helper.
 */
export async function deleteJobFile(fileId: string): Promise<void> {
  await driveFetch(`${DRIVE_API_BASE}/files/${encodeURIComponent(fileId)}?supportsAllDrives=true`, {
    method: 'DELETE'
  });
}
