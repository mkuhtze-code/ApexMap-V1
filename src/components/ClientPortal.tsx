import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Camera,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  DollarSign,
  Download,
  FileCheck,
  FileText,
  History,
  Lock,
  MessageSquare,
  RotateCcw,
  Send,
  ShieldCheck,
  X
} from 'lucide-react';
import {
  ClientQuoteReplyKind,
  MasterPricingCatalogue,
  Project,
  ProjectClientDocument,
  ProjectProgressNote,
  Quote,
  QuoteStatus,
  SitePhoto
} from '../types/crm';
import { formatDate, formatNZD } from '../utils/formatters';
import {
  getDaysUntilExpiry,
  getEffectiveQuoteStatus,
  isQuoteExpired
} from '../utils/quoteVersioning';
import { acceptClientQuote, submitClientQuoteReply } from '../lib/clientQuoteApi';
import { ArchtechLogo } from './ArchtechLogo';
import {
  Button,
  Card,
  Chip,
  Field,
  IconButton,
  Input,
  Modal,
  ModalFooter,
  Select,
  StatusChip,
  Textarea
} from '../ui/primitives';
import { useCompanySettings } from '../hooks/useCompanySettings';
import {
  getBusinessAddressLine,
  getBusinessContactLine,
  getBusinessRegistrationLine,
  resolveBusinessDocumentBrand
} from '../lib/businessDetails';
import { ClientPortalRoofView } from './portal/ClientPortalRoofView';
import { WeatherTightSequence } from './portal/WeatherTightSequence';
import { ScopeComplianceSection } from './portal/ScopeComplianceSection';
import { evaluateRoofCompliance } from '../data/nzRoofingProfiles';
import { extractModelMetrics, getJobAddressHeadline } from '../utils/jobStages';

interface Props {
  projects: Project[];
  activeProjectId?: string;
  quotes?: Quote[];
  activeQuoteId?: string;
  clientToken?: string;
  hideStaffLink?: boolean;
  catalogue?: MasterPricingCatalogue;
  onUpdateProject: (updated: Project) => void;
  onUpdateQuote?: (updated: Quote) => void;
  onAddQuote?: (newQuote: Quote) => void;
  onReturnToStaff: () => void;
}

export type PortalSection = 'quotes' | 'financials' | 'progress' | 'dates' | 'documents' | 'audit';
type PortalStage = 'quote' | 'ordered' | 'onsite' | 'complete';

export const ClientPortal: React.FC<Props> = ({
  projects,
  activeProjectId,
  quotes = [],
  activeQuoteId,
  clientToken,
  hideStaffLink = false,
  onUpdateProject,
  onUpdateQuote,
  onReturnToStaff
}) => {
  const companySettings = useCompanySettings();
  const brand = useMemo(() => resolveBusinessDocumentBrand(companySettings), [companySettings]);
  const [selectedProjectId] = useState<string>(() => {
    if (activeProjectId) return activeProjectId;
    if (activeQuoteId) {
      const q = quotes.find((item) => item.id === activeQuoteId);
      if (q?.projectId) return q.projectId;
    }
    return projects[0]?.id || '';
  });

  const project = useMemo(
    () => projects.find((p) => p.id === selectedProjectId) || projects[0],
    [projects, selectedProjectId]
  );

  const projectQuotes = useMemo(() => {
    if (!project) return [];
    return quotes
      .filter(
        (q) =>
          q.projectId === project.id ||
          (q.leadId && q.leadId === project.leadId) ||
          (q.clientEmail && q.clientEmail.toLowerCase() === project.clientEmail?.toLowerCase())
      )
      .sort((a, b) => (b.version || 1) - (a.version || 1));
  }, [quotes, project]);

  const [selectedQuoteId, setSelectedQuoteId] = useState<string>(() => {
    if (activeQuoteId) return activeQuoteId;
    if (project?.currentAcceptedQuoteId) return project.currentAcceptedQuoteId;
    return projectQuotes[0]?.id || '';
  });

  const activeQuote = useMemo(
    () => projectQuotes.find((q) => q.id === selectedQuoteId) || projectQuotes[0],
    [projectQuotes, selectedQuoteId]
  );

  // Determine homeowner portal stage personality
  const portalStage: PortalStage = useMemo(() => {
    if (!project) return 'quote';
    if (project.status === 'completed' || project.jobStage === 'completed') return 'complete';
    if (
      project.status === 'in_progress' ||
      project.status === 'snagging' ||
      project.jobStage === 'active_onsite' ||
      project.jobStage === 'qa_snagging' ||
      project.progressPercent > 0
    ) {
      return 'onsite';
    }
    if (project.clientAccountActivated || activeQuote?.status === 'accepted') return 'ordered';
    return 'quote';
  }, [project, activeQuote?.status]);

  // Collapsible sections (defaults tuned to stage)
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() => ({
    scope: portalStage === 'ordered',
    sequence: portalStage === 'onsite' || portalStage === 'ordered',
    money: portalStage === 'onsite',
    messages: portalStage === 'quote',
    documents: portalStage === 'complete',
    quoteDetail: portalStage !== 'quote'
  }));

  const toggleSection = (key: string) =>
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));

  // Modals & forms
  const [isAcceptModalOpen, setIsAcceptModalOpen] = useState(false);
  const [isDeclineModalOpen, setIsDeclineModalOpen] = useState(false);
  const [isRequestPricingModalOpen, setIsRequestPricingModalOpen] = useState(false);
  const [isRequestAmendmentModalOpen, setIsRequestAmendmentModalOpen] = useState(false);
  const [isColourModalOpen, setIsColourModalOpen] = useState(false);

  const [signerName, setSignerName] = useState(project?.clientName || '');
  const [signerEmail, setSignerEmail] = useState(project?.clientEmail || '');
  const [termsAgreed, setTermsAgreed] = useState(false);
  const [declineReason, setDeclineReason] = useState('');
  const [requestNote, setRequestNote] = useState('');
  const [colourNote, setColourNote] = useState(
    project ? `Confirming ${project.profile} in Colorsteel ${project.colorName}.` : ''
  );

  // Messages + phone photo state
  const [msgText, setMsgText] = useState('');
  const [msgCategory, setMsgCategory] = useState<'question' | 'variation'>('question');
  const [msgPhotoUrl, setMsgPhotoUrl] = useState<string | undefined>(undefined);
  const [msgPhotoName, setMsgPhotoName] = useState<string | undefined>(undefined);

  const [feedbackMessage, setFeedbackMessage] = useState<{
    text: string;
    type: 'success' | 'info' | 'error';
  } | null>(null);
  const [copiedLink, setCopiedLink] = useState(false);
  const [replySending, setReplySending] = useState(false);

  const sequenceRef = useRef<HTMLDivElement>(null);
  const messagesRef = useRef<HTMLDivElement>(null);

  const showToast = (text: string, type: 'success' | 'info' | 'error' = 'success') => {
    setFeedbackMessage({ text, type });
    setTimeout(() => setFeedbackMessage(null), 4500);
  };

  if (!project) {
    return (
      <div data-testid="client-portal" className="min-h-screen bg-paper px-4 py-12 text-ink font-sans max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11">
        <Card className="mx-auto max-w-md text-center">
          <h1 className="text-base font-semibold text-ink">This portal link is not ready</h1>
          <p className="mt-2 text-sm text-muted">
            We could not find the project for this link. Ask your project lead to send the link again.
          </p>
        </Card>
      </div>
    );
  }

  // Quote Status and Expiry Calculations (Preserve 30-day rule)
  const effectiveQuoteStatus: QuoteStatus = activeQuote
    ? getEffectiveQuoteStatus(activeQuote)
    : 'draft';
  const isExpired = activeQuote
    ? effectiveQuoteStatus === 'expired' || isQuoteExpired(activeQuote)
    : false;
  const daysRemaining = activeQuote ? getDaysUntilExpiry(activeQuote) : 30;
  const isAccepted = effectiveQuoteStatus === 'accepted';
  const isDeclined = effectiveQuoteStatus === 'declined';
  const canAcceptOrDecline = Boolean(
    activeQuote &&
      ['sent', 'viewed', 'viewed_by_client'].includes(effectiveQuoteStatus) &&
      !isExpired &&
      !activeQuote.isLocked
  );

  const vis = project.visibilitySettings || {
    photos: true,
    deliveryDate: true,
    installStartDate: true,
    estimatedCompletionDate: false,
    documents: true
  };

  const approvedProgressNotes: ProjectProgressNote[] = (
    project.publicProgressNotes || []
  ).filter((n) => n.isPublicToClient);
  const approvedPhotos: SitePhoto[] = project.photos || [];
  const clientVisibleDocs: ProjectClientDocument[] = (project.clientDocuments || []).filter(
    (d) => d.sharedWithClient
  );

  const agreedContractTotal =
    project.contractValueNZD || (isAccepted ? activeQuote?.totalNZD : 0) || activeQuote?.totalNZD || 0;
  const projectInvoices = project.invoices || [];
  const totalInvoiced = projectInvoices.reduce((sum, inv) => sum + (inv.totalNZD || 0), 0);
  const totalPaid = projectInvoices
    .filter((inv) => inv.status === 'paid')
    .reduce((sum, inv) => sum + (inv.totalNZD || 0), 0);
  const balanceRemaining = Math.max(0, agreedContractTotal - totalPaid);

  const modelMetrics = extractModelMetrics(project);
  const compliance = evaluateRoofCompliance({
    profileName: activeQuote?.profile || project.profile,
    materialName: activeQuote?.material || project.material,
    windZone: project.windZone,
    exposureZone: project.exposureZone,
    pitchDeg: modelMetrics.pitchDeg,
    maxRunM: modelMetrics.maxRunM
  });

  const handleCopySecureLink = async () => {
    if (!activeQuote) return;
    const token = clientToken || activeQuote.clientToken;
    if (!token) {
      showToast(`This quote has no secure link. Ask ${brand.tradingName} to issue the quote again.`, 'error');
      return;
    }
    const url = `${window.location.origin}/?quoteId=${activeQuote.id}&token=${token}`;
    navigator.clipboard
      ?.writeText(url)
      .then(() => {
        setCopiedLink(true);
        setTimeout(() => setCopiedLink(false), 3000);
        showToast('Secure quote link copied.', 'success');
      })
      .catch(() => showToast('Link: ' + url, 'info'));
  };

  // Acceptance Handler (preserves quote locking & price lock)
  const handleConfirmAcceptQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuote || !termsAgreed || !signerName.trim() || !signerEmail.trim()) {
      showToast('Please enter your name, email, and confirm terms.', 'error');
      return;
    }

    const token = clientToken || activeQuote.clientToken;
    if (!token) {
      showToast(`This quote has no secure link. Ask ${brand.tradingName} to issue the quote again.`, 'error');
      return;
    }

    try {
      const shared = await acceptClientQuote({
        quoteId: activeQuote.id,
        token,
        clientName: signerName.trim(),
        clientEmail: signerEmail.trim(),
        notes: `Digitally Accepted by ${signerName.trim()}`
      });

      if (onUpdateQuote) onUpdateQuote(shared.quote);
      onUpdateProject({
        ...shared.project,
        clientAccountActivated: true,
        contractValueNZD: shared.quote.totalNZD,
        currentAcceptedQuoteId: shared.quote.id
      });

      setIsAcceptModalOpen(false);
      showToast(
        `Quote ${activeQuote.quoteNumber} accepted & locked. Thank you!`,
        'success'
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to accept quote.', 'error');
    }
  };

  const saveClientReply = async (input: {
    kind: ClientQuoteReplyKind;
    message?: string;
    replyId?: string;
    authorName?: string;
    authorEmail?: string;
    photoName?: string;
    photoDataUrl?: string;
  }) => {
    if (!activeQuote) return null;
    const token = clientToken || activeQuote.clientToken;
    if (!token) {
      showToast(`This quote has no secure link. Ask ${brand.tradingName} to issue the quote again.`, 'error');
      return null;
    }
    if (replySending) return null;
    setReplySending(true);
    try {
      const shared = await submitClientQuoteReply({
        quoteId: activeQuote.id,
        token,
        authorName: input.authorName || signerName.trim() || project.clientName,
        authorEmail: input.authorEmail || signerEmail.trim() || activeQuote.clientEmail,
        ...input
      });
      if (onUpdateQuote) onUpdateQuote(shared.quote);
      onUpdateProject(shared.project);
      return shared;
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Your reply could not be saved.', 'error');
      return null;
    } finally {
      setReplySending(false);
    }
  };

  const handleConfirmDeclineQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuote) return;
    const shared = await saveClientReply({
      kind: 'decline',
      message: declineReason.trim() || 'Client declined the quote.',
      replyId: `reply-decline-${Date.now()}`,
      authorName: signerName.trim() || project.clientName
    });
    if (!shared) return;
    setIsDeclineModalOpen(false);
    showToast('Proposal feedback saved on the server. Our team will follow up.', 'info');
  };

  const handleRequestPricing = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuote) return;
    const shared = await saveClientReply({
      kind: 'pricing_request',
      message: `[Pricing Refresh Requested ${new Date().toISOString().slice(0, 10)}]: ${
        requestNote.trim() || 'Please refresh pricing to current coil schedule.'
      }`,
      replyId: `reply-pricing-${Date.now()}`
    });
    if (!shared) return;
    setIsRequestPricingModalOpen(false);
    setRequestNote('');
    showToast(`Current pricing request saved to ${brand.tradingName} estimating.`, 'success');
  };

  const handleRequestAmendment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQuote || !requestNote.trim()) return;
    const shared = await saveClientReply({
      kind: 'change_request',
      message: requestNote.trim(),
      replyId: `reply-change-${Date.now()}`
    });
    if (!shared) return;
    setIsRequestAmendmentModalOpen(false);
    setRequestNote('');
    showToast('Change request saved. We will reply with an updated version.', 'success');
  };

  const handleConfirmColourAndDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    const message = colourNote.trim() || `Confirmed ${project.profile} in ${project.colorName}.`;
    const shared = await saveClientReply({
      kind: 'colour_confirmation',
      message,
      replyId: `reply-colour-${Date.now()}`
    });
    if (!shared) return;
    setIsColourModalOpen(false);
    showToast('Colour & roof details confirmed for fabrication.', 'success');
  };

  const handleAttachPhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setMsgPhotoUrl(reader.result);
        setMsgPhotoName(file.name);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSendClientMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!msgText.trim() && !msgPhotoUrl) || replySending) return;
    const kind: ClientQuoteReplyKind =
      msgCategory === 'variation' ? 'change_request' : msgPhotoUrl ? 'photo' : 'question';
    const shared = await saveClientReply({
      kind,
      message: msgText.trim() || (msgPhotoName ? `Shared photo: ${msgPhotoName}` : ''),
      replyId: `reply-msg-${Date.now()}`,
      photoName: msgPhotoName,
      photoDataUrl: msgPhotoUrl
    });
    if (!shared) return;
    setMsgText('');
    setMsgPhotoUrl(undefined);
    setMsgPhotoName(undefined);
    showToast(`Message saved to your ${brand.tradingName} project lead.`, 'success');
  };

  const handleDownloadHandoverPack = () => {
    const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${brand.tradingName} Handover Pack — ${project.siteAddress}</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; max-width: 780px; margin: 40px auto; padding: 0 20px; line-height: 1.5; }
  h1 { font-size: 22px; margin-bottom: 4px; }
  h2 { font-size: 15px; border-bottom: 1px solid #cbd5e1; padding-bottom: 4px; margin-top: 24px; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; font-size: 13px; }
  td, th { border: 1px solid #e2e8f0; padding: 8px; text-align: left; }
  .muted { color: #475569; font-size: 13px; }
</style>
</head>
<body>
  <h1>${brand.tradingName} — Owner Handover Pack</h1>
  <div class="muted">${project.siteAddress} · Prepared for ${project.clientName}</div>

  <h2>1. Roof Specification</h2>
  <table>
    <tr><th>Profile</th><td>${compliance.spec.displayName} (${compliance.spec.effectiveCoverDisplay} cover)</td></tr>
    <tr><th>Material &amp; Colour</th><td>${project.material} — ${project.colorName} (${compliance.selectedGaugeMm} BMT)</td></tr>
    <tr><th>Wind &amp; Exposure Zone</th><td>${project.windZone} Wind Zone · ${project.exposureZone}</td></tr>
    <tr><th>Roof Area &amp; Pitch</th><td>${modelMetrics.areaM2} m² · ${modelMetrics.pitchDeg} °</td></tr>
  </table>

  <h2>2. Licensed Building Practitioner &amp; Code Compliance</h2>
  <p><strong>LBP Sign-off:</strong> ${brand.lbpName || 'Licensed Building Practitioner'}${brand.lbpNumber ? ` · ${brand.lbpNumber}` : ''}<br/>
     <strong>Producer Statement (PS3):</strong> ${project.ps3Status.replace(/_/g, ' ')}<br/>
     <strong>Standards:</strong> Installed in accordance with NZBC E2/AS1 and the NZMRM Metal Roofing Code of Practice.</p>

  <h2>3. Warranties &amp; Care Guide</h2>
  <ul>
    <li><strong>Workmanship:</strong> ${brand.tradingName} ${brand.warrantyYears}-Year Weather-Tight Workmanship Guarantee.</li>
    <li><strong>Substrate &amp; Coating:</strong> ${compliance.coatingBrand} manufacturer warranty (${compliance.coatingGradeSummary}).</li>
    <li><strong>Maintenance:</strong> Wash unwashed coastal areas and eaves every 6–12 months with clean fresh water and soft bristle brush; clear gutters and valleys annually.</li>
  </ul>

  <h2>4. Business Details</h2>
  <p class="muted">
    ${brand.legalName}${getBusinessRegistrationLine(brand) ? `<br/>${getBusinessRegistrationLine(brand)}` : ''}
    ${getBusinessAddressLine(brand) ? `<br/>${getBusinessAddressLine(brand)}` : ''}
    ${getBusinessContactLine(brand) ? `<br/>${getBusinessContactLine(brand)}` : ''}
  </p>
</body>
</html>`;
    const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${getJobAddressHeadline(project).replace(/[^a-z0-9]+/gi, '-')}-Handover-Pack.html`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    showToast('Handover Pack downloaded.', 'success');
  };

  // Stage-aware Primary CTA definition
  const primaryAction = (() => {
    if (portalStage === 'complete') {
      return {
        label: 'Download Handover Pack',
        onClick: handleDownloadHandoverPack,
        tone: 'emerald'
      };
    }
    if (portalStage === 'onsite') {
      return {
        label: "View Today's Plan",
        onClick: () => {
          setOpenSections((prev) => ({ ...prev, sequence: true }));
          setTimeout(
            () => sequenceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
            40
          );
        },
        tone: 'sky'
      };
    }
    if (portalStage === 'ordered') {
      return {
        label: project.colourConfirmedAt ? 'Colour Confirmed ✓' : 'Confirm Colour & Details',
        onClick: () => setIsColourModalOpen(true),
        tone: project.colourConfirmedAt ? 'slate' : 'emerald'
      };
    }
    if (isExpired) {
      return {
        label: 'Request Current Pricing',
        onClick: () => setIsRequestPricingModalOpen(true),
        tone: 'amber'
      };
    }
    if (canAcceptOrDecline) {
      return {
        label: 'Accept Quote',
        onClick: () => setIsAcceptModalOpen(true),
        tone: 'emerald'
      };
    }
    return {
      label: 'Request Change / Question',
      onClick: () => setIsRequestAmendmentModalOpen(true),
      tone: 'sky'
    };
  })();

  const stageLabelMap: Record<PortalStage, string> = {
    quote: isExpired ? 'Quote Expired · Refresh Available' : 'Quote Ready for Review',
    ordered: 'Accepted & Ordered',
    onsite: `On Site · ${project.progressPercent}% Complete`,
    complete: 'Completed · Handover Ready'
  };

  const addressHeadline = getJobAddressHeadline(project);

  const includedSections = (() => {
    if (!activeQuote) return [] as { id: string; title: string; total: number; rows: { id: string; description: string; meta: string; total: number }[] }[];
    const sections =
      (activeQuote.spreadsheetSections && activeQuote.spreadsheetSections.length > 0
        ? activeQuote.spreadsheetSections
        : activeQuote.quoteSections) || [];
    const allRows =
      (activeQuote.spreadsheetRows && activeQuote.spreadsheetRows.length > 0
        ? activeQuote.spreadsheetRows
        : activeQuote.quoteRows) || [];
    if (sections.length > 0) {
      return sections.map((sec) => {
        const secRows = allRows.filter((r) => r.sectionId === sec.id);
        return {
          id: sec.id,
          title: sec.title,
          total: secRows.reduce((sum, r) => sum + Number(r.totalNZD || 0), 0),
          rows: secRows.map((row) => ({
            id: row.id,
            description: row.description,
            meta: [row.quantity ? `${row.quantity} ${row.unit || ''}`.trim() : '', row.autoFilled ? 'Auto-priced' : ''].filter(Boolean).join(' · '),
            total: Number(row.totalNZD || 0)
          }))
        };
      });
    }
    const groups: { id: string; title: string; total: number; rows: { id: string; description: string; meta: string; total: number }[] }[] = [];
    const pushGroup = (id: string, title: string, rows: { id: string; description: string; meta: string; total: number }[]) => {
      if (rows.length === 0) return;
      groups.push({ id, title, total: rows.reduce((sum, row) => sum + row.total, 0), rows });
    };
    const fallbackRows = (activeQuote.items || []).map((row) => ({
      id: row.id,
      description: row.description,
      meta: [row.quantity ? `${row.quantity} ${row.unit || ''}`.trim() : '', 'Included'].filter(Boolean).join(' · '),
      total: Number(row.totalNZD || 0)
    }));
    pushGroup('quote-items', 'Quoted work', fallbackRows);
    pushGroup(
      'quote-scope-zones',
      'Roof and wall scope',
      (activeQuote.scopeZones || []).map((zone) => ({
        id: zone.id,
        description: zone.title || `${zone.application || 'Roof'} scope`,
        meta: [zone.areaM2 ? `${zone.areaM2} m²` : '', zone.profile || '', zone.colorName || ''].filter(Boolean).join(' · '),
        total: Number(zone.totalNZD || 0)
      }))
    );
    pushGroup(
      'quote-flashings',
      'Flashings',
      (activeQuote.flashings || []).map((flashing) => ({
        id: flashing.id,
        description: flashing.name,
        meta: [flashing.lengthLm ? `${flashing.lengthLm} lm` : '', flashing.girthTier || flashing.type || ''].filter(Boolean).join(' · '),
        total: Number(flashing.totalNZD || 0)
      }))
    );
    pushGroup(
      'quote-hardware',
      'Fixings and hardware',
      (activeQuote.hardwareItems || []).map((item) => ({
        id: item.id,
        description: item.name,
        meta: [item.quantity ? `${item.quantity} ${item.unit || ''}`.trim() : '', item.category || ''].filter(Boolean).join(' · '),
        total: Number(item.totalNZD || 0)
      }))
    );
    pushGroup(
      'quote-labour',
      'Installation and labour',
      (activeQuote.labourItems || []).map((item) => ({
        id: item.id,
        description: item.title,
        meta: [item.quantity ? `${item.quantity} ${item.basis || 'units'}`.trim() : '', item.application || ''].filter(Boolean).join(' · '),
        total: Number(item.totalNZD || 0)
      }))
    );
    pushGroup(
      'quote-freight',
      'Delivery and freight',
      (activeQuote.freightItems || []).map((item) => ({
        id: item.id,
        description: item.description,
        meta: [item.quantity ? `${item.quantity} ${item.unit || ''}`.trim() : '', item.carrier || ''].filter(Boolean).join(' · '),
        total: Number(item.totalNZD || 0)
      }))
    );
    return groups;
  })();

  const focusQuestions = () => {
    setOpenSections((prev) => ({ ...prev, messages: true }));
    setTimeout(() => messagesRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 40);
  };

  return (
    <div data-testid="client-portal" className={`min-h-screen bg-paper text-ink font-sans ${portalStage === 'quote' ? 'pb-10' : 'pb-24 sm:pb-10'} max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11`}>
      {/* Compact Header & Trust Strip */}
      <header className="sticky top-0 z-30 bg-surface/95 border-b border-line">
        <div className="max-w-5xl mx-auto px-3 sm:px-5 py-2 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            {brand.logoUrl ? (
              <img src={brand.logoUrl} alt={brand.tradingName} className="h-6 w-auto max-w-[140px] object-contain shrink-0" />
            ) : (
              <ArchtechLogo variant="dark" className="h-6 w-auto object-left shrink-0" />
            )}
            <div className="min-w-0">
              <h1 className="text-sm sm:text-base font-bold text-ink tracking-tight truncate">
                {project.siteAddress}
              </h1>
              <div className="text-[11px] text-muted truncate">
                {project.clientName}{brand.lbpNumber ? ` · LBP ${brand.lbpNumber}` : ''} · NZBC E2/AS1 · {brand.warrantyYears}-Yr Workmanship
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {activeQuote && (
              <Button
                variant="secondary"
                size="sm"
                onClick={handleCopySecureLink}
                title="Copy secure link"
                aria-label="Copy secure link"
                className="min-w-11"
              >
                {copiedLink ? (
                  <Check className="w-4 h-4 text-success" />
                ) : (
                  <Copy className="w-4 h-4" />
                )}
                <span className="hidden md:inline">Copy link</span>
              </Button>
            )}

            {!hideStaffLink && (
              <Button variant="secondary" size="sm" onClick={onReturnToStaff}>
                <ArrowLeft className="w-4 h-4" />
                <span>Staff</span>
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-5xl mx-auto px-3 sm:px-5 pt-4 space-y-3">
        {feedbackMessage && (
          <div
            role="status"
            className={`rounded-lg border px-3 py-2 text-sm font-medium flex items-center justify-between gap-2 ${
              feedbackMessage.type === 'error'
                ? 'bg-danger-tint border-danger/30 text-danger'
                : feedbackMessage.type === 'info'
                ? 'bg-cobalt-tint border-cobalt/40 text-cobalt'
                : 'bg-success-tint border-success/30 text-success'
            }`}
          >
            <span>{feedbackMessage.text}</span>
            <IconButton label="Dismiss message" size="sm" onClick={() => setFeedbackMessage(null)}>
              <X className="w-4 h-4" />
            </IconButton>
          </div>
        )}

        {portalStage === 'quote' && activeQuote && (
          <>
            <Card data-testid="portal-quote-hero" className="space-y-4">
              <div className="flex flex-wrap items-start justify-between gap-3 max-md:flex-col">
                <div className="min-w-0">
                  <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-muted">
                    {brand.tradingName} · Quote {activeQuote.quoteNumber} · Version {activeQuote.version || 1}.0
                  </div>
                  <h2 className="mt-1 text-base font-semibold text-ink">
                    {activeQuote.clientName}
                  </h2>
                  <p className="text-sm text-muted">{activeQuote.siteAddress}</p>
                </div>
                <StatusChip tone={isAccepted ? 'done' : isExpired ? 'due' : isDeclined ? 'blocked' : 'info'}>
                  {stageLabelMap[portalStage]}
                </StatusChip>
              </div>

              <div className="flex flex-col gap-4 border-t border-line pt-4 lg:flex-row lg:items-end lg:justify-between">
                <div>
                  <div className="text-xs font-semibold text-muted">Total incl. GST</div>
                  <div className="mt-1 font-mono text-[36px] leading-[40px] font-semibold tracking-tight text-ink tabular-nums">
                    {formatNZD(activeQuote.totalNZD)}
                  </div>
                  <div className="mt-1 text-xs text-muted tabular-nums">
                    Includes GST · Version {activeQuote.version || 1}.0
                    {activeQuote.validUntil
                      ? ` · Valid until ${formatDate(activeQuote.validUntil)}`
                      : ''}
                    {!isExpired && canAcceptOrDecline
                      ? ` · ${daysRemaining} day${daysRemaining === 1 ? '' : 's'} left`
                      : ''}
                  </div>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row lg:justify-end">
                  {canAcceptOrDecline && (
                    <Button
                      data-testid="portal-accept-quote"
                      size="lg"
                      fullWidth
                      className="sm:w-auto"
                      onClick={() => setIsAcceptModalOpen(true)}
                    >
                      <Check className="w-4 h-4" />
                      <span>Accept quote</span>
                    </Button>
                  )}
                  {isExpired && (
                    <Button size="lg" fullWidth className="sm:w-auto" onClick={() => setIsRequestPricingModalOpen(true)}>
                      <RotateCcw className="w-4 h-4" />
                      <span>Request current pricing</span>
                    </Button>
                  )}
                  <Button variant="secondary" size="lg" fullWidth className="sm:w-auto" onClick={focusQuestions}>
                    <MessageSquare className="w-4 h-4" />
                    <span>Ask a question</span>
                  </Button>
                </div>
              </div>

              {isAccepted && (
                <div className="rounded-lg border border-success/30 bg-success-tint p-3 text-sm text-success flex items-start gap-2">
                  <Lock className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Accepted by <strong>{activeQuote.acceptedBy?.name || project.clientName}</strong>
                    {activeQuote.acceptedBy?.timestamp || activeQuote.signedAt
                      ? ` on ${formatDate(activeQuote.acceptedBy?.timestamp || activeQuote.signedAt || '')}`
                      : ''}. The contract price is locked.
                  </span>
                </div>
              )}
              {isDeclined && (
                <div className="rounded-lg border border-line bg-raised p-3 text-sm text-ink-2">
                  This quote was declined. Use <strong>Ask a question</strong> if you would like us to revise it.
                </div>
              )}
              {canAcceptOrDecline && (
                <p className="text-sm text-muted">
                  Accepting locks this price for {brand.tradingName} to schedule materials and install. If you have a question first, ask below.
                </p>
              )}
            </Card>

            <Card data-testid="portal-quote-included" className="space-y-3">
              <div>
                <h2 className="text-base font-semibold text-ink">What&apos;s included</h2>
                <p className="mt-0.5 text-sm text-muted">
                  {includedSections.reduce((sum, section) => sum + section.rows.length, 0)} line item
                  {includedSections.reduce((sum, section) => sum + section.rows.length, 0) === 1 ? '' : 's'} in {includedSections.length} package
                  {includedSections.length === 1 ? '' : 's'} · {activeQuote.profile || project.profile || 'Metal roofing'} · {activeQuote.material || project.material || 'Metal roofing'}
                </p>
              </div>
              {includedSections.length === 0 ? (
                <div className="rounded-lg border border-line bg-raised p-4 text-sm text-ink-2">
                  <p className="font-semibold text-ink">No line items have been added to this quote yet.</p>
                  <p className="mt-1 text-muted">Ask a question below and we will confirm what is included and send you an updated quote.</p>
                  <Button variant="secondary" className="mt-3" onClick={focusQuestions}>Ask a question</Button>
                </div>
              ) : (
                <div className="space-y-3">
                  {includedSections.map((section) => (
                    <div key={section.id} className="rounded-lg border border-line overflow-hidden">
                      <div className="flex items-start justify-between gap-3 bg-raised px-3 py-2.5">
                        <span className="text-sm font-semibold text-ink">{section.title}</span>
                        <span className="shrink-0 font-mono text-sm font-semibold text-ink tabular-nums">
                          {formatNZD(section.total)}
                        </span>
                      </div>
                      {section.rows.length === 0 ? (
                        <p className="px-3 py-3 text-sm text-muted">No line items in this package yet.</p>
                      ) : (
                        <div className="divide-y divide-line">
                          {section.rows.map((row) => (
                            <div key={row.id} className="flex items-start justify-between gap-3 px-3 py-2.5 text-sm">
                              <div className="min-w-0">
                                <div className="text-ink">{row.description}</div>
                                {row.meta ? <div className="mt-0.5 text-xs text-muted">{row.meta}</div> : null}
                              </div>
                              <span className="shrink-0 font-mono text-ink tabular-nums">{formatNZD(row.total)}</span>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
              <p className="text-sm text-muted">
                Question about a line? <button type="button" onClick={focusQuestions} className="inline-flex min-h-11 items-center font-semibold text-cobalt underline underline-offset-2 md:min-h-0">Ask your project lead</button>.
              </p>
            </Card>
          </>
        )}

        {!activeQuote && portalStage === 'quote' && (
          <Card className="space-y-2">
            <h2 className="text-base font-semibold text-ink">Your quote is not ready yet</h2>
            <p className="text-sm text-muted">
              There is no quote to review on this link yet. Ask your project lead to send the quote, or use the contact details in your email.
            </p>
          </Card>
        )}

        {/* Quote Expiry / Lock Notices */}
        {portalStage !== 'quote' && isExpired && activeQuote && (
          <div className="p-3.5 rounded-xl bg-warning-tint border border-warning/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
              <div>
                <div className="font-bold text-warning">
                  Quote {activeQuote.quoteNumber} validity window (30 days) has expired
                </div>
                <p className="text-warning mt-0.5">
                  Material and coil pricing is locked for 30 days from issue. Request updated pricing with one tap — your roof quantities remain unchanged.
                </p>
              </div>
            </div>
            <Button onClick={() => setIsRequestPricingModalOpen(true)} className="shrink-0">
              <RotateCcw className="w-4 h-4" />
              <span>Request current pricing</span>
            </Button>
          </div>
        )}

        {/* Live 3D roof view for accepted and active jobs. The quote stage keeps money and scope first. */}
        {portalStage !== 'quote' && (
          <ClientPortalRoofView project={project} activeQuote={activeQuote} />
        )}

        {isAccepted && portalStage !== 'quote' && (
          <Card className="flex flex-col gap-2 border-success/30 bg-success-tint sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-2 text-sm text-success">
              <Lock className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                Quote {activeQuote?.quoteNumber} accepted by <strong>{activeQuote?.acceptedBy?.name || project.clientName}</strong>
                {activeQuote?.acceptedBy?.timestamp || activeQuote?.signedAt
                  ? ` on ${formatDate(activeQuote.acceptedBy?.timestamp || activeQuote.signedAt || '')}`
                  : ''} · {formatNZD(agreedContractTotal)} incl. GST
              </span>
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setOpenSections((prev) => ({ ...prev, quoteDetail: true }))}
            >
              View accepted quote
            </Button>
          </Card>
        )}

        {/* Focal Status & Single Primary Action Bar (Above Fold) */}
        {portalStage !== 'quote' && (
        <div className="px-3.5 py-2.5 rounded-xl bg-surface border border-line flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <span
              className={`font-bold ${
                portalStage === 'complete' || isAccepted
                  ? 'text-success'
                  : isExpired
                  ? 'text-warning'
                  : 'text-cobalt'
              }`}
            >
              {stageLabelMap[portalStage]}
            </span>
            <span
              data-testid="client-quote-version"
              className="inline-flex items-center rounded border border-line bg-raised px-1.5 py-0.5 text-[11px] font-semibold text-ink-2"
            >
              Version {activeQuote?.version || 1}.0
            </span>
            <span className="text-muted" aria-hidden="true">·</span>
            <span className="font-mono font-bold text-ink tabular-nums">
              {formatNZD(agreedContractTotal)} incl. GST
            </span>
            {!isExpired && (
              <>
                <span className="text-muted" aria-hidden="true">·</span>
                <span className="text-muted tabular-nums">
                  {daysRemaining} day{daysRemaining === 1 ? '' : 's'} left
                </span>
              </>
            )}
          </div>

          <Button
            onClick={primaryAction.onClick}
            variant={primaryAction.tone === 'slate' ? 'secondary' : 'primary'}
            className="hidden shrink-0 sm:inline-flex"
          >
            <span>{primaryAction.label}</span>
          </Button>
        </div>
        )}

        {/* Tight 3-Number Financial & Scope Strip */}
        {portalStage !== 'quote' && (
        <div className="grid grid-cols-3 gap-2 text-xs tabular-nums">
          <div className="p-2.5 rounded-xl bg-surface border border-line">
            <span className="text-[11px] text-muted block">Total</span>
            <span className="text-sm sm:text-base font-bold font-mono text-ink mt-0.5 block">
              {formatNZD(agreedContractTotal)}
            </span>
          </div>

          <div className="p-2.5 rounded-xl bg-surface border border-line">
            <span className="text-[11px] text-muted block">Paid</span>
            <span className="text-sm sm:text-base font-bold font-mono text-success mt-0.5 block">
              {formatNZD(totalPaid)}
            </span>
          </div>

          <div className="p-2.5 rounded-xl bg-surface border border-line">
            <span className="text-[11px] text-muted block">Remaining</span>
            <span className="text-sm sm:text-base font-bold font-mono text-ink mt-0.5 block">
              {formatNZD(balanceRemaining)}
            </span>
          </div>
        </div>
        )}

        {/* SECTION 1: Scope & Compliance */}
        <div className="rounded-xl bg-surface border border-line overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection('scope')}
            className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-sunken cursor-pointer"
          >
            <div>
              <div className="text-sm font-bold text-ink flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-success" />
                <span>Scope, Materials &amp; NZ Compliance</span>
              </div>
              <div className="text-[11px] text-muted mt-0.5">
                {compliance.spec.displayName} ({compliance.spec.effectiveCoverDisplay}) ·{' '}
                {compliance.selectedGaugeMm}{brand.lbpNumber ? ` · LBP ${brand.lbpNumber}` : ''}
              </div>
            </div>
            {openSections.scope ? (
              <ChevronUp className="w-4 h-4 text-muted" />
            ) : (
              <ChevronDown className="w-4 h-4 text-muted" />
            )}
          </button>

          {openSections.scope && (
            <div className="p-4 pt-1 border-t border-line">
              <ScopeComplianceSection project={project} activeQuote={activeQuote} />
            </div>
          )}
        </div>

        {/* SECTION 2: Weather-Tight Sequence & Today's Plan */}
        <div
          ref={sequenceRef}
          className="rounded-xl bg-surface border border-line overflow-hidden"
        >
          <button
            type="button"
            onClick={() => toggleSection('sequence')}
            className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-sunken cursor-pointer"
          >
            <div>
              <div className="text-sm font-bold text-ink flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-cobalt" />
                <span>Weather-Tight Install Sequence &amp; Today&apos;s Plan</span>
              </div>
              <div className="text-[11px] text-muted mt-0.5">
                {approvedProgressNotes[0]
                  ? approvedProgressNotes[0].note.slice(0, 90)
                  : 'Day 1 strip & underlay · Day 2 sheets weather-tight overnight · Day 3+ finish & sweep'}
              </div>
            </div>
            {openSections.sequence ? (
              <ChevronUp className="w-4 h-4 text-muted" />
            ) : (
              <ChevronDown className="w-4 h-4 text-muted" />
            )}
          </button>

          {openSections.sequence && (
            <div className="p-4 pt-2 border-t border-line">
              <WeatherTightSequence
                project={project}
                approvedNotes={approvedProgressNotes}
                approvedPhotos={approvedPhotos}
                showPhotos={vis.photos}
                showDeliveryDate={vis.deliveryDate}
                showInstallDate={vis.installStartDate}
              />
            </div>
          )}
        </div>

        {/* SECTION 3: Quote Schedule & Digital Acceptance */}
        {activeQuote && portalStage !== 'quote' && (
          <div className="rounded-xl bg-surface border border-line overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('quoteDetail')}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-sunken cursor-pointer"
            >
              <div>
                <div className="text-sm font-bold text-ink flex items-center gap-2">
                  <FileText className="w-4 h-4 text-warning" />
                  <span>
                    Quote {activeQuote.quoteNumber} (v{activeQuote.version || 1}) ·{' '}
                    {formatNZD(activeQuote.totalNZD)}
                  </span>
                </div>
                <div className="text-[11px] text-muted mt-0.5">
                  Breakdown · Payment milestones · Digital sign-off
                </div>
              </div>
              {openSections.quoteDetail ? (
                <ChevronUp className="w-4 h-4 text-muted" />
              ) : (
                <ChevronDown className="w-4 h-4 text-muted" />
              )}
            </button>

            {openSections.quoteDetail && (
              <div className="p-4 border-t border-line space-y-4 text-xs">
                {/* Version switcher if multiple quotes */}
                {projectQuotes.length > 1 && (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-[11px] text-muted flex items-center gap-1 mr-1">
                      <History className="w-3.5 h-3.5" />
                      <span>Versions:</span>
                    </span>
                    {projectQuotes.map((q) => (
                      <Chip
                        key={q.id}
                        selected={q.id === activeQuote.id}
                        tone={q.id === activeQuote.id ? 'info' : 'neutral'}
                        onClick={() => setSelectedQuoteId(q.id)}
                      >
                        {q.quoteNumber} (v{q.version || 1}) · {formatNZD(q.totalNZD)}
                      </Chip>
                    ))}
                  </div>
                )}

                {/* Quote Line Sections */}
                <div className="space-y-2.5">
                  {((activeQuote.spreadsheetSections && activeQuote.spreadsheetSections.length > 0
                    ? activeQuote.spreadsheetSections
                    : activeQuote.quoteSections) || []
                  ).map((sec) => {
                    const allRows =
                      (activeQuote.spreadsheetRows && activeQuote.spreadsheetRows.length > 0
                        ? activeQuote.spreadsheetRows
                        : activeQuote.quoteRows) || [];
                    const secRows = allRows.filter((r) => r.sectionId === sec.id);
                    const secTotal = secRows.reduce((s, r) => s + Number(r.totalNZD || 0), 0);
                    return (
                      <div
                        key={sec.id}
                        className="rounded-lg bg-sunken border border-line overflow-hidden"
                      >
                        <div className="px-3 py-2 bg-raised border-b border-line flex justify-between font-semibold text-ink tabular-nums">
                          <span>{sec.title}</span>
                          <span className="font-mono">{formatNZD(secTotal)}</span>
                        </div>
                        <div className="divide-y divide-line">
                          {secRows.slice(0, 8).map((row) => (
                            <div
                              key={row.id}
                              className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] text-ink-2 tabular-nums"
                            >
                              <span className="truncate">{row.description}</span>
                              <span className="font-mono text-muted shrink-0">
                                {row.quantity} {row.unit} · {formatNZD(row.totalNZD)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                  {(!activeQuote.spreadsheetSections ||
                    activeQuote.spreadsheetSections.length === 0) &&
                    (!activeQuote.quoteSections || activeQuote.quoteSections.length === 0) &&
                    (activeQuote.items || []).length > 0 && (
                      <div className="rounded-lg bg-sunken border border-line divide-y divide-line">
                        {(activeQuote.items || []).map((row) => (
                          <div
                            key={row.id}
                            className="px-3 py-2 flex items-center justify-between gap-2 text-[11px] text-ink-2 tabular-nums"
                          >
                            <span className="truncate">{row.description}</span>
                            <span className="font-mono text-muted shrink-0">
                              {row.quantity} {row.unit} · {formatNZD(row.totalNZD)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                </div>

                {/* Payment Milestones (Plain English) */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 tabular-nums">
                  {(activeQuote.proposalPaymentMilestones &&
                  activeQuote.proposalPaymentMilestones.length > 0
                    ? activeQuote.proposalPaymentMilestones
                    : [
                        { stage: '1. Deposit', percentage: 20, description: 'Secures coil & manufacture' },
                        { stage: '2. Dry-in', percentage: 30, description: 'Delivered & underlay on' },
                        { stage: '3. Roof Laid', percentage: 35, description: 'Sheets & flashings fitted' },
                        { stage: '4. Handover', percentage: 15, description: 'PS3 & final clean' }
                      ]
                  ).map((m, idx) => (
                    <div
                      key={idx}
                      className="p-2.5 rounded-lg bg-raised border border-line"
                    >
                      <div className="flex justify-between text-[11px] font-semibold text-ink-2">
                        <span>{m.stage}</span>
                        <span className="font-mono text-cobalt">{m.percentage}%</span>
                      </div>
                      <div className="font-mono font-bold text-ink mt-0.5">
                        {formatNZD((activeQuote.totalNZD * m.percentage) / 100)}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Actions Footer */}
                {canAcceptOrDecline && (
                  <div className="pt-2 flex flex-wrap items-center justify-end gap-2 border-t border-line">
                    <Button variant="secondary" onClick={() => setIsRequestAmendmentModalOpen(true)}>
                      Request change
                    </Button>
                    <Button variant="danger" onClick={() => setIsDeclineModalOpen(true)}>
                      Decline
                    </Button>
                    <Button onClick={() => setIsAcceptModalOpen(true)}>
                      <Check className="w-4 h-4" />
                      <span>Accept quote</span>
                    </Button>
                  </div>
                )}

                {isAccepted && (
                  <div className="p-2.5 rounded-lg bg-success-tint border border-success/30 text-success flex items-center gap-2">
                    <Lock className="w-4 h-4 text-success shrink-0" />
                    <span>
                      Locked contract · Digitally accepted by{' '}
                      <strong>{activeQuote.acceptedBy?.name || project.clientName}</strong>
                      {activeQuote.acceptedBy?.timestamp
                        ? ` on ${formatDate(activeQuote.acceptedBy.timestamp)}`
                        : ''}
                    </span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* SECTION 4: Money (Invoices & Variations) */}
        <div className="rounded-xl bg-surface border border-line overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection('money')}
            className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-sunken cursor-pointer"
          >
            <div>
              <div className="text-sm font-bold text-ink flex items-center gap-2">
                <DollarSign className="w-4 h-4 text-success" />
                <span>Money, Invoices &amp; Variations</span>
              </div>
              <div className="text-[11px] text-muted mt-0.5 tabular-nums">
                Invoiced {formatNZD(totalInvoiced)} · Paid {formatNZD(totalPaid)} · Balance{' '}
                {formatNZD(balanceRemaining)}
              </div>
              {project.invoicesRevisionStatus === 'revision unknown' && projectInvoices.length > 0 && (
                <div className="text-[11px] font-semibold text-warning mt-0.5">
                  Revision unknown — invoices are still in the old job record. The table backfill
                  has not reached this job yet.
                </div>
              )}
            </div>
            {openSections.money ? (
              <ChevronUp className="w-4 h-4 text-muted" />
            ) : (
              <ChevronDown className="w-4 h-4 text-muted" />
            )}
          </button>

          {openSections.money && (
            <div className="p-4 border-t border-line space-y-3 text-xs tabular-nums">
              {projectInvoices.length > 0 ? (
                <div className="space-y-1.5">
                  {projectInvoices.map((inv) => (
                    <div
                      key={inv.id}
                      className="px-3 py-2 rounded-lg bg-raised border border-line flex items-center justify-between gap-2"
                    >
                      <div>
                        <span className="font-mono font-bold text-ink">{inv.invoiceNumber}</span>
                        <span className="text-muted ml-2">{inv.claimStage}</span>
                      </div>
                      <div className="flex items-center gap-3 shrink-0">
                        <span className="font-mono font-bold text-ink">
                          {formatNZD(inv.totalNZD)}
                        </span>
                        <span
                          className={`text-[11px] font-semibold ${
                            inv.status === 'paid' ? 'text-success' : 'text-warning'
                          }`}
                        >
                          {inv.status === 'paid' ? 'Paid' : 'Due'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-muted">
                  No progress invoices raised yet — payments follow the Construction Contracts Act milestones on your quote.
                </p>
              )}

              {(project.variations || []).length > 0 && (
                <div className="pt-2 border-t border-line space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-muted">
                    Variations
                  </div>
                  {(project.variations || []).map((v) => (
                    <div
                      key={v.id}
                      className="px-3 py-2 rounded-lg bg-raised border border-line flex items-center justify-between gap-2"
                    >
                      <div>
                        <div className="font-semibold text-ink">{v.title}</div>
                        <div className="text-[11px] text-muted">{v.description}</div>
                      </div>
                      <span className="font-mono font-bold text-ink shrink-0">
                        {formatNZD(v.amountNZD)} ({v.status.replace(/_/g, ' ')})
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* SECTION 5: Questions, Variations & Site Photo Upload */}
        <div ref={messagesRef} className="rounded-xl bg-surface border border-line overflow-hidden">
          <button
            type="button"
            onClick={() => toggleSection('messages')}
            className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-sunken cursor-pointer"
          >
            <div>
              <div className="text-sm font-bold text-ink flex items-center gap-2">
                <MessageSquare className="w-4 h-4 text-cobalt" />
                <span>Questions &amp; Photo Messages</span>
              </div>
              <div className="text-[11px] text-muted mt-0.5">
                Ask your project lead a question or send a photo from your phone
              </div>
            </div>
            {openSections.messages ? (
              <ChevronUp className="w-4 h-4 text-muted" />
            ) : (
              <ChevronDown className="w-4 h-4 text-muted" />
            )}
          </button>

          {openSections.messages && (
            <div className="p-4 border-t border-line space-y-3 text-xs">
              <form onSubmit={handleSendClientMessage} className="space-y-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Select
                    aria-label="Question type"
                    value={msgCategory}
                    onChange={(e) =>
                      setMsgCategory(e.target.value as 'question' | 'variation')
                    }
                    className="w-full sm:w-56"
                  >
                    <option value="question">General question</option>
                    <option value="variation">Request change / variation</option>
                  </Select>

                  <label className="inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-line-strong bg-surface px-3 text-xs font-semibold text-ink hover:bg-raised md:min-h-9">
                    <Camera className="w-4 h-4 text-cobalt" />
                    <span>{msgPhotoName ? msgPhotoName.slice(0, 18) : 'Attach photo'}</span>
                    <input
                      type="file"
                      accept="image/*"
                      onChange={handleAttachPhoto}
                      className="hidden"
                    />
                  </label>
                </div>

                <div className="flex flex-col gap-2 sm:flex-row">
                  <Input
                    type="text"
                    aria-label="Your question"
                    value={msgText}
                    onChange={(e) => setMsgText(e.target.value)}
                    placeholder="Ask about flashings, skylight, guttering, or timing..."
                    className="flex-1"
                  />
                  <Button type="submit" loading={replySending}>
                    <Send className="w-4 h-4" />
                    <span>Send question</span>
                  </Button>
                </div>
              </form>

              {(project.portalMessages || []).length > 0 && (
                <div className="space-y-2 pt-2 border-t border-line">
                  {(project.portalMessages || []).map((m) => (
                    <div
                      key={m.id}
                      className="p-2.5 rounded-lg bg-raised border border-line space-y-1.5"
                    >
                      <div className="flex justify-between text-[11px] text-muted">
                        <span className="font-semibold text-ink">{m.senderName}</span>
                        <span className="font-mono">{formatDate(m.createdAt)}</span>
                      </div>
                      <p className="text-ink">{m.message}</p>
                      {m.photoDataUrl && (
                        <img
                          src={m.photoDataUrl}
                          alt={m.photoCaption || 'Attached site photo'}
                          className="max-h-40 rounded-lg border border-line-strong object-cover"
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* SECTION 6: Documents & Handover Pack */}
        {vis.documents && (
          <div className="rounded-xl bg-surface border border-line overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('documents')}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-sunken cursor-pointer"
            >
              <div>
                <div className="text-sm font-bold text-ink flex items-center gap-2">
                  <FileCheck className="w-4 h-4 text-success" />
                  <span>Documents &amp; Handover Pack</span>
                </div>
                <div className="text-[11px] text-muted mt-0.5">
                  PS3 Code Compliance ({project.ps3Status.replace(/_/g, ' ')}) · Warranties ·{' '}
                  {clientVisibleDocs.length} shared file{clientVisibleDocs.length === 1 ? '' : 's'}
                </div>
              </div>
              {openSections.documents ? (
                <ChevronUp className="w-4 h-4 text-muted" />
              ) : (
                <ChevronDown className="w-4 h-4 text-muted" />
              )}
            </button>

            {openSections.documents && (
              <div className="p-4 border-t border-line space-y-3 text-xs">
                <div className="p-3 rounded-lg bg-raised border border-line flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <div className="font-bold text-ink">
                      Owner Handover Pack ({addressHeadline})
                    </div>
                    <div className="text-[11px] text-muted mt-0.5">
                      {brand.warrantyYears}-Yr Workmanship · Colorsteel® Care{brand.lbpNumber ? ` · LBP ${brand.lbpNumber}` : ''}
                    </div>
                  </div>
                  <Button onClick={handleDownloadHandoverPack} className="shrink-0">
                    <Download className="w-4 h-4" />
                    <span>Download handover pack</span>
                  </Button>
                </div>

                {clientVisibleDocs.length > 0 && (
                  <div className="space-y-1.5">
                    {clientVisibleDocs.map((doc) => (
                      <div
                        key={doc.id}
                        className="px-3 py-2 rounded-lg bg-raised border border-line flex items-center justify-between gap-2"
                      >
                        <span className="text-ink font-medium truncate">{doc.name}</span>
                        <span className="text-[11px] font-mono text-muted shrink-0">
                          {doc.category} · {formatDate(doc.uploadedAt)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </main>

      {/* Mobile Sticky Primary Action Bar (strictly <= 15% height) */}
      {portalStage !== 'quote' && (
      <div className="sm:hidden fixed bottom-0 left-0 right-0 z-40 min-h-16 px-3 bg-surface/95 border-t border-line flex items-center justify-between gap-2 pb-[env(safe-area-inset-bottom)]">
        <div className="min-w-0 text-xs tabular-nums">
          <div className="font-bold text-ink truncate">{addressHeadline}</div>
          <div className="text-[11px] font-mono text-muted">
            {formatNZD(agreedContractTotal)} · v{activeQuote?.version || 1}.0
          </div>
        </div>
        <Button
          onClick={primaryAction.onClick}
          variant={primaryAction.tone === 'slate' ? 'secondary' : 'primary'}
          className="shrink-0"
        >
          {primaryAction.label}
        </Button>
      </div>
      )}

      {/* MODAL: CONFIRM COLOUR & DETAILS */}
      <Modal
        open={isColourModalOpen}
        onClose={() => setIsColourModalOpen(false)}
        title="Confirm colour and roof details"
        description={`Lock in ${project.profile} in ${project.colorName} before coil slitting begins.`}
      >
        <form onSubmit={handleConfirmColourAndDetails} className="space-y-3">
          <Field label="Confirmation note" htmlFor="portal-colour-note">
            <Textarea
              id="portal-colour-note"
              rows={3}
              value={colourNote}
              onChange={(e) => setColourNote(e.target.value)}
            />
          </Field>
          <ModalFooter>
            <Button variant="secondary" onClick={() => setIsColourModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Confirm details</Button>
          </ModalFooter>
        </form>
      </Modal>

      {/* MODAL: DIGITAL QUOTE ACCEPTANCE (Preserved lock & verification) */}
      <Modal
        open={isAcceptModalOpen && Boolean(activeQuote)}
        onClose={() => setIsAcceptModalOpen(false)}
        title={activeQuote ? `Accept quote ${activeQuote.quoteNumber}` : 'Accept quote'}
        description={
          activeQuote
            ? `${formatNZD(activeQuote.totalNZD)} incl. GST. Locks contract pricing and schedules coil allocation with The Roofing Store.`
            : undefined
        }
      >
        {activeQuote && (
          <form onSubmit={handleConfirmAcceptQuote} className="space-y-3">
            <Field label="Full name" htmlFor="portal-signer-name" required>
              <Input
                id="portal-signer-name"
                type="text"
                required
                value={signerName}
                onChange={(e) => setSignerName(e.target.value)}
              />
            </Field>
            <Field label="Email address" htmlFor="portal-signer-email" required>
              <Input
                id="portal-signer-email"
                type="email"
                required
                value={signerEmail}
                onChange={(e) => setSignerEmail(e.target.value)}
              />
            </Field>
            <button
              type="button"
              role="checkbox"
              aria-checked={termsAgreed}
              onClick={() => setTermsAgreed((value) => !value)}
              className="flex min-h-11 w-full cursor-pointer items-start gap-2.5 rounded-md border border-line bg-raised px-3 py-2 text-left text-sm text-ink-2 hover:bg-sunken"
            >
              <span
                aria-hidden="true"
                className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${
                  termsAgreed ? 'border-cobalt bg-cobalt text-white' : 'border-line-strong bg-surface'
                }`}
              >
                {termsAgreed ? <Check className="h-3.5 w-3.5" /> : null}
              </span>
              <span>
                I authorize Quote {activeQuote.quoteNumber} under {brand.tradingName} Terms of Trade and NZMRM standards.
              </span>
            </button>
            <ModalFooter>
              <Button variant="secondary" onClick={() => setIsAcceptModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">
                <Check className="w-4 h-4" />
                <span>Confirm and lock contract</span>
              </Button>
            </ModalFooter>
          </form>
        )}
      </Modal>

      {/* MODAL: DECLINE */}
      <Modal
        open={isDeclineModalOpen && Boolean(activeQuote)}
        onClose={() => setIsDeclineModalOpen(false)}
        title="Decline quote"
        description="Tell us why, or leave this blank. We will follow up to see if a change would help."
      >
        <form onSubmit={handleConfirmDeclineQuote} className="space-y-3">
          <Field label="Reason or feedback" htmlFor="portal-decline-reason" optional>
            <Textarea
              id="portal-decline-reason"
              rows={3}
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
              placeholder="Reason or feedback"
            />
          </Field>
          <ModalFooter>
            <Button variant="secondary" onClick={() => setIsDeclineModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="danger">Confirm decline</Button>
          </ModalFooter>
        </form>
      </Modal>

      {/* MODAL: REQUEST CURRENT PRICING */}
      <Modal
        open={isRequestPricingModalOpen && Boolean(activeQuote)}
        onClose={() => setIsRequestPricingModalOpen(false)}
        title="Request current pricing"
        description={
          activeQuote
            ? `Quote ${activeQuote.quoteNumber} passed its 30-day window. Our estimator will refresh coil rates and send a new dated version.`
            : undefined
        }
      >
        {activeQuote && (
          <form onSubmit={handleRequestPricing} className="space-y-3">
            <Field label="Note for the estimator" htmlFor="portal-pricing-note" optional>
              <Textarea
                id="portal-pricing-note"
                rows={3}
                value={requestNote}
                onChange={(e) => setRequestNote(e.target.value)}
                placeholder="Optional note"
              />
            </Field>
            <ModalFooter>
              <Button variant="secondary" onClick={() => setIsRequestPricingModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Submit request</Button>
            </ModalFooter>
          </form>
        )}
      </Modal>

      {/* MODAL: REQUEST CHANGE */}
      <Modal
        open={isRequestAmendmentModalOpen && Boolean(activeQuote)}
        onClose={() => setIsRequestAmendmentModalOpen(false)}
        title="Request a quote change"
        description="Tell us what you would like to change. We will reply with an updated quote version."
      >
        {activeQuote && (
          <form onSubmit={handleRequestAmendment} className="space-y-3">
            <Field label="What would you like to change?" htmlFor="portal-change-note" required>
              <Textarea
                id="portal-change-note"
                rows={4}
                required
                value={requestNote}
                onChange={(e) => setRequestNote(e.target.value)}
                placeholder="For example: change colour to Ebony, or add a skylight flashing"
              />
            </Field>
            <ModalFooter>
              <Button variant="secondary" onClick={() => setIsRequestAmendmentModalOpen(false)}>
                Cancel
              </Button>
              <Button type="submit">Send request</Button>
            </ModalFooter>
          </form>
        )}
      </Modal>
    </div>
  );
};
