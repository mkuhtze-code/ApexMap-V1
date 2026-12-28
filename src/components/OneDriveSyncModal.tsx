import React, { useState } from 'react';
import { 
  Cloud, 
  FolderSync, 
  CheckCircle2, 
  AlertCircle, 
  Folder, 
  FileSpreadsheet, 
  FileText, 
  Image, 
  FileCode, 
  ExternalLink, 
  RefreshCw, 
  X, 
  Settings, 
  Check, 
  Copy,
  ChevronRight,
  Shield,
  UploadCloud,
  Layers,
  ArrowRight
} from 'lucide-react';
import { Quote, Project, OneDriveConfig, OneDriveFolderMapping, OneDriveFileItem } from '../types/crm';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  activeQuote?: Quote;
  activeProject?: Project;
  onSyncQuote?: (quote: Quote) => void;
}

export const OneDriveSyncModal: React.FC<Props> = ({
  isOpen,
  onClose,
  activeQuote,
  activeProject,
  onSyncQuote
}) => {
  const [activeTab, setActiveTab] = useState<'folders' | 'files' | 'oauth'>('folders');
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncSuccessToast, setSyncSuccessToast] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  // Microsoft OneDrive Connection State
  const [isConnected, setIsConnected] = useState(true);
  const [accountEmail, setAccountEmail] = useState('mkuhtze@archtech.co.nz');
  const [tenantName, setTenantName] = useState('Archtech Architectural Roofing Limited (Microsoft 365 Business)');
  const [rootFolder, setRootFolder] = useState('/OneDrive - Archtech Roofing Ltd');

  // Dedicated Folder Mappings
  const [mappings, setMappings] = useState<OneDriveFolderMapping[]>([
    {
      category: 'Quotes',
      title: 'Architectural Quotes & Excel Takeoffs',
      folderPattern: '/Projects/{JobNumber} - {ClientName}/Quotes & Spreadsheets/',
      autoSync: true,
      syncedFilesCount: 8,
      lastSyncedAt: 'Just now'
    },
    {
      category: 'Drawings',
      title: 'Architectural Plans & CAD/PDF Sheets',
      folderPattern: '/Projects/{JobNumber} - {ClientName}/Architectural Plans/',
      autoSync: true,
      syncedFilesCount: 4,
      lastSyncedAt: '2 hours ago'
    },
    {
      category: 'SitePhotos',
      title: 'Site Inspection Photos & QA Audits',
      folderPattern: '/Projects/{JobNumber} - {ClientName}/Site QA Photos/',
      autoSync: true,
      syncedFilesCount: 16,
      lastSyncedAt: 'Yesterday'
    },
    {
      category: 'Compliance',
      title: 'Producer Statement PS3 & Council CCC',
      folderPattern: '/Projects/{JobNumber} - {ClientName}/Compliance & PS3/',
      autoSync: true,
      syncedFilesCount: 2,
      lastSyncedAt: '3 days ago'
    },
    {
      category: 'SupplierOrders',
      title: 'The Roofing Store Coil & Flashing Purchase Orders',
      folderPattern: '/Suppliers/The Roofing Store/Purchase Orders/',
      autoSync: false,
      syncedFilesCount: 12,
      lastSyncedAt: '5 days ago'
    }
  ]);

  // Synced files for current project / quote
  const jobNum = activeProject?.projectNumber || activeQuote?.quoteNumber || 'ARCH-Q-2026-092';
  const client = activeProject?.clientName || activeQuote?.clientName || 'Julian & Sarah Vance';

  const [files, setFiles] = useState<OneDriveFileItem[]>([
    {
      id: 'f-1',
      fileName: `${jobNum}_Archtech_Takeoff_Matrix.xlsx`,
      folderPath: `${rootFolder}/Projects/${jobNum} - ${client}/Quotes & Spreadsheets/`,
      category: 'Quotes',
      fileSizeBytes: 148200,
      extension: 'xlsx',
      uploadedAt: new Date().toLocaleTimeString('en-NZ', { hour: '2-digit', minute: '2-digit' }),
      webUrl: 'https://onedrive.live.com',
      status: 'synced'
    },
    {
      id: 'f-2',
      fileName: `${jobNum}_Interactive_Proposal_RevA.pdf`,
      folderPath: `${rootFolder}/Projects/${jobNum} - ${client}/Quotes & Spreadsheets/`,
      category: 'Quotes',
      fileSizeBytes: 2450000,
      extension: 'pdf',
      uploadedAt: new Date().toLocaleTimeString('en-NZ', { hour: '2-digit', minute: '2-digit' }),
      webUrl: 'https://onedrive.live.com',
      status: 'synced'
    },
    {
      id: 'f-3',
      fileName: `${jobNum}_FearonHay_RoofPlan_A201_RevD.pdf`,
      folderPath: `${rootFolder}/Projects/${jobNum} - ${client}/Architectural Plans/`,
      category: 'Drawings',
      fileSizeBytes: 5820000,
      extension: 'pdf',
      uploadedAt: 'Today 09:30 AM',
      webUrl: 'https://onedrive.live.com',
      status: 'synced'
    },
    {
      id: 'f-4',
      fileName: `${jobNum}_Substrate_Moisture_14pct.jpg`,
      folderPath: `${rootFolder}/Projects/${jobNum} - ${client}/Site QA Photos/`,
      category: 'SitePhotos',
      fileSizeBytes: 3410000,
      extension: 'jpg',
      uploadedAt: 'Yesterday 14:15',
      webUrl: 'https://onedrive.live.com',
      status: 'synced'
    }
  ]);

  if (!isOpen) return null;

  const handleSyncActiveQuote = () => {
    setIsSyncing(true);
    setTimeout(() => {
      setIsSyncing(false);
      setSyncSuccessToast(true);
      const newXlsx: OneDriveFileItem = {
        id: `f-${Date.now()}`,
        fileName: `${jobNum}_Takeoff_Live_Matrix_${new Date().toISOString().slice(0, 10)}.xlsx`,
        folderPath: `${rootFolder}/Projects/${jobNum} - ${client}/Quotes & Spreadsheets/`,
        category: 'Quotes',
        fileSizeBytes: 162400,
        extension: 'xlsx',
        uploadedAt: 'Just now',
        webUrl: 'https://onedrive.live.com',
        status: 'synced'
      };
      setFiles(prev => [newXlsx, ...prev]);
      if (activeQuote && onSyncQuote) {
        onSyncQuote({
          ...activeQuote,
          oneDriveSyncStatus: 'synced',
          oneDriveFolderUrl: `${rootFolder}/Projects/${jobNum} - ${client}/Quotes & Spreadsheets/`
        });
      }
      setTimeout(() => setSyncSuccessToast(false), 4000);
    }, 1200);
  };

  const handleToggleAutoSync = (category: string) => {
    setMappings(prev => prev.map(m => m.category === category ? { ...m, autoSync: !m.autoSync } : m));
  };

  const callbackUrl = `${window.location.origin}/auth/callback`;

  const copyCallbackToClipboard = () => {
    navigator.clipboard.writeText(callbackUrl);
    setCopiedUrl(true);
    setTimeout(() => setCopiedUrl(false), 2000);
  };

  return (
    <div className="fixed inset-0 z-50 bg-ink/70 backdrop-blur-2xs flex items-center justify-center p-4 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11">
      <div className="bg-white rounded-xl border border-line  max-w-3xl w-full overflow-hidden flex flex-col text-xs max-h-[92vh]">
        {/* Modal Header */}
        <div className="p-4 bg-gradient-to-r from-cobalt/30 via-line to-cobalt/30 text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-cobalt-tint border border-cobalt/30 flex items-center justify-center">
              <Cloud className="w-5 h-5 text-cobalt" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-sm text-white">Microsoft OneDrive Cloud Sync</h3>
                <span className="px-2 py-0.5 rounded text-xs font-mono font-bold bg-success-tint text-success border border-success/30">
                  ● Connected
                </span>
              </div>
              <p className="text-xs text-muted mt-0.5">
                Automated folder routing for Archtech architectural takeoffs, plans, and photos
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 text-muted hover:text-white rounded-md hover:bg-white/10 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-2 px-5 border-b border-line bg-raised text-xs font-semibold">
          <button
            onClick={() => setActiveTab('folders')}
            className={`py-2.5 px-3 border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'folders'
                ? 'border-cobalt/30 text-cobalt font-bold'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            <Folder className="w-3.5 h-3.5 text-cobalt" />
            <span>Dedicated Folder Routing ({mappings.length})</span>
          </button>
          <button
            onClick={() => setActiveTab('files')}
            className={`py-2.5 px-3 border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'files'
                ? 'border-cobalt/30 text-cobalt font-bold'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-success" />
            <span>Synced Cloud Files ({files.length})</span>
          </button>
          <button
            onClick={() => setActiveTab('oauth')}
            className={`py-2.5 px-3 border-b-2 transition-colors cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'oauth'
                ? 'border-cobalt/30 text-cobalt font-bold'
                : 'border-transparent text-muted hover:text-ink'
            }`}
          >
            <Settings className="w-3.5 h-3.5 text-muted" />
            <span>Account & Microsoft OAuth</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 flex-1 overflow-y-auto space-y-4">
          {syncSuccessToast && (
            <div className="p-3 bg-success-tint border border-success/30 rounded-lg flex items-center justify-between text-success font-medium">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-success" />
                <span>Successfully synced current quote takeoff to OneDrive folder!</span>
              </div>
              <span className="text-xs font-mono text-success">File uploaded</span>
            </div>
          )}

          {/* TAB 1: DEDICATED FOLDER ROUTING */}
          {activeTab === 'folders' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between bg-cobalt-tint p-3 rounded-lg border border-cobalt/30">
                <div>
                  <span className="text-xs font-mono text-cobalt uppercase tracking-wider block">Target OneDrive Root</span>
                  <span className="font-mono font-bold text-ink text-xs">{rootFolder}</span>
                  <p className="text-xs text-ink-2 mt-0.5">
                    Job tokens like <code className="bg-white px-1 py-0.5 rounded border border-cobalt/30 text-cobalt font-bold">&#123;JobNumber&#125;</code> and <code className="bg-white px-1 py-0.5 rounded border border-cobalt/30 text-cobalt font-bold">&#123;ClientName&#125;</code> are dynamically resolved.
                  </p>
                </div>
                <button
                  onClick={handleSyncActiveQuote}
                  disabled={isSyncing}
                  className="px-3.5 py-2 bg-cobalt-tint hover:bg-cobalt text-white font-bold rounded-lg transition-colors flex items-center gap-2 cursor-pointer  shrink-0"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                  <span>{isSyncing ? 'Syncing...' : 'Sync Active Quote Now'}</span>
                </button>
              </div>

              {/* Dedicated Mappings List */}
              <div className="space-y-2.5">
                {mappings.map(map => (
                  <div key={map.category} className="p-3.5 bg-white rounded-lg border border-line hover:border-line-strong  space-y-2">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Folder className="w-4 h-4 text-cobalt" />
                        <h4 className="font-bold text-ink">{map.title}</h4>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-mono text-muted">
                          {map.syncedFilesCount} files · {map.lastSyncedAt}
                        </span>
                        <label className="flex items-center gap-1.5 cursor-pointer text-ink-2 font-medium">
                          <input
                            type="checkbox"
                            checked={map.autoSync}
                            onChange={() => handleToggleAutoSync(map.category)}
                            className="rounded border-line-strong text-cobalt"
                          />
                          <span>Auto-Sync</span>
                        </label>
                      </div>
                    </div>

                    <div className="bg-raised p-2 rounded border border-line flex items-center justify-between font-mono text-xs text-ink-2">
                      <span className="truncate">{map.folderPattern.replace('{JobNumber}', jobNum).replace('{ClientName}', client)}</span>
                      <span className="text-xs text-muted shrink-0 ml-2">Dedicated Path</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 2: SYNCED CLOUD FILES */}
          {activeTab === 'files' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-ink-2">
                  Cloud Files for Job: <strong className="text-ink">{jobNum} ({client})</strong>
                </span>
                <button
                  onClick={handleSyncActiveQuote}
                  disabled={isSyncing}
                  className="px-3 py-1 bg-ink hover:bg-ink text-white font-semibold rounded transition-colors flex items-center gap-1.5 cursor-pointer"
                >
                  <UploadCloud className="w-3.5 h-3.5" />
                  <span>Upload Latest Excel</span>
                </button>
              </div>

              <div className="border border-line rounded-lg overflow-hidden divide-y divide-line bg-white">
                {files.map(file => (
                  <div key={file.id} className="p-3 hover:bg-raised flex items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-2.5 min-w-0">
                      {file.extension === 'xlsx' ? (
                        <FileSpreadsheet className="w-5 h-5 text-success shrink-0" />
                      ) : file.extension === 'pdf' ? (
                        <FileText className="w-5 h-5 text-danger shrink-0" />
                      ) : (
                        <Image className="w-5 h-5 text-cobalt shrink-0" />
                      )}
                      <div className="min-w-0">
                        <span className="font-bold text-ink block truncate">{file.fileName}</span>
                        <span className="text-xs text-muted font-mono block truncate">{file.folderPath}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 shrink-0 text-right">
                      <div className="font-mono text-xs text-muted">
                        <span>{(file.fileSizeBytes / 1024).toFixed(0)} KB</span>
                        <span className="block text-success font-semibold">{file.uploadedAt}</span>
                      </div>
                      <a
                        href="https://onedrive.live.com"
                        target="_blank"
                        rel="noreferrer"
                        className="p-1.5 text-muted hover:text-cobalt-hover hover:bg-cobalt-tint rounded transition-colors"
                        title="View in OneDrive Web"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB 3: OAUTH & ACCOUNT SETTINGS */}
          {activeTab === 'oauth' && (
            <div className="space-y-4 text-xs">
              <div className="p-4 bg-raised rounded-lg border border-line space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-cobalt" />
                    <h4 className="font-bold text-ink text-sm">Microsoft 365 / Azure AD Credentials</h4>
                  </div>
                  <span className="text-xs font-mono text-success font-bold bg-success-tint px-2 py-0.5 rounded">
                    Active Session
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-ink-2">
                  <div>
                    <label className="text-xs font-bold text-muted uppercase">Authenticated Account</label>
                    <input
                      type="email"
                      value={accountEmail}
                      onChange={(e) => setAccountEmail(e.target.value)}
                      className="w-full mt-1 px-3 py-1.5 border border-line-strong rounded font-medium bg-white text-ink"
                    />
                  </div>
                  <div>
                    <label className="text-xs font-bold text-muted uppercase">Organization / Tenant</label>
                    <input
                      type="text"
                      value={tenantName}
                      onChange={(e) => setTenantName(e.target.value)}
                      className="w-full mt-1 px-3 py-1.5 border border-line-strong rounded font-medium bg-white text-ink"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-xs font-bold text-muted uppercase">OAuth 2.0 Redirect URI</label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="text"
                      readOnly
                      value={callbackUrl}
                      className="w-full px-3 py-1.5 border border-line rounded font-mono text-xs bg-sunken text-ink-2 select-all"
                    />
                    <button
                      onClick={copyCallbackToClipboard}
                      className="px-3 py-1.5 bg-ink hover:bg-ink text-white font-medium rounded transition-colors flex items-center gap-1.5 shrink-0 cursor-pointer"
                    >
                      {copiedUrl ? <Check className="w-3.5 h-3.5 text-success" /> : <Copy className="w-3.5 h-3.5" />}
                      <span>{copiedUrl ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                  <p className="text-xs text-muted mt-1">
                    Add this exact redirect URI into your Microsoft Azure Portal App Registration under Authentication &gt; Web Redirect URIs.
                  </p>
                </div>
              </div>

              <div className="p-3 bg-warning-tint rounded-lg border border-warning/30 text-warning text-xs space-y-1">
                <strong>Graph API Scopes Granted:</strong>
                <p className="font-mono text-xs text-ink-2">
                  Files.ReadWrite, Files.ReadWrite.All, Sites.ReadWrite.All, User.Read
                </p>
                <p className="text-ink-2 mt-1">
                  Enables Archtech CRM to automatically create project folders, stream Excel takeoffs, and store signed client proposals directly in your company OneDrive.
                </p>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="p-4 bg-raised border-t border-line flex items-center justify-between text-xs">
          <div className="flex items-center gap-2 text-muted">
            <Cloud className="w-4 h-4 text-cobalt" />
            <span>Folder structure synced for <strong>{jobNum}</strong></span>
          </div>
          <button
            onClick={onClose}
            className="px-4 py-1.5 bg-ink hover:bg-ink text-white font-bold rounded cursor-pointer transition-colors"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
