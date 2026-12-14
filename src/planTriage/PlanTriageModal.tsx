import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import {
  AlertTriangle,
  Ban,
  Check,
  ChevronLeft,
  ChevronRight,
  FileText,
  Layers,
  Play,
  Printer,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Upload,
  X
} from 'lucide-react';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import r01FixturePdfUrl from './fixtures/ApexMap_TestPlan_R01.pdf?url';
import r02FixturePdfUrl from './fixtures/ApexMap_TestPlan_R02.pdf?url';
import r03FixturePdfUrl from './fixtures/ApexMap_TestPlan_R03.pdf?url';
import r04FixturePdfUrl from './fixtures/ApexMap_TestPlan_R04.pdf?url';
import r05FixturePdfUrl from './fixtures/ApexMap_TestPlan_R05.pdf?url';
import r06FixturePdfUrl from './fixtures/ApexMap_TestPlan_R06.pdf?url';
import r07FixturePdfUrl from './fixtures/ApexMap_TestPlan_R07.pdf?url';
import r08FixturePdfUrl from './fixtures/ApexMap_TestPlan_R08.pdf?url';
import r09FixturePdfUrl from './fixtures/ApexMap_TestPlan_R09.pdf?url';
import r10FixturePdfUrl from './fixtures/ApexMap_TestPlan_R10.pdf?url';
import { readVectorPdf } from './readVectorPdf';
import { importEnvelopeIntent, type ImportedEnvelopeModel } from './importToApexMap';
import {
  applyDiagnosisMerge,
  diagnoseWithGemini,
  type TriageDiagnosis,
  type TriageDiagnosisAction
} from './diagnoseWithGemini';
import { PlanTriageOverlayEditor } from './PlanTriageOverlayEditor';
import type {
  EnvelopeIntent,
  TriageBoxRegionMm,
  TriageConfidenceTier,
  TriageEdgeType,
  TriageWindZone
} from './types';
import type { Project } from '../types/crm';
import { getGoogleDriveAccessToken } from '../lib/googleAuth';
import { uploadJobFile } from '../lib/googleDrive';

interface PlanTriageModalProps {
  isOpen: boolean;
  onClose: () => void;
  project?: Project;
  onConfirmImport: (
    imported: ImportedEnvelopeModel,
    intent: EnvelopeIntent,
    options?: {
      runTakeoff?: boolean;
      sourceName?: string;
      driveFileId?: string;
      driveWebViewLink?: string;
      driveUploadWarning?: string;
    }
  ) => void;
}

const EDGE_LABELS = ['South', 'East', 'North', 'West'];
const PRESET_SCALES = [50, 100, 200] as const;
const WIND_ZONES: TriageWindZone[] = ['L', 'M', 'H', 'VH', 'EH'];
const EDGE_TYPES: TriageEdgeType[] = ['eave', 'gable', 'wall', 'apron', 'unclassified'];

interface FixtureOption {
  id: 'R01' | 'R02' | 'R03' | 'R04' | 'R05' | 'R06' | 'R07' | 'R08' | 'R09' | 'R10';
  name: string;
  description: string;
  fileName: string;
  url: string;
}

const FIXTURE_OPTIONS: FixtureOption[] = [
  {
    id: 'R01',
    name: 'Simple Gable',
    description: '12×7 m gable, 1 ridge, 22.5°, Wind M, FD-01',
    fileName: 'ApexMap_TestPlan_R01.pdf',
    url: r01FixturePdfUrl
  },
  {
    id: 'R02',
    name: 'Classic L-Shape',
    description: '6-vertex 14×10 m L-shape, main-wing ridge, 1:100',
    fileName: 'ApexMap_TestPlan_R02.pdf',
    url: r02FixturePdfUrl
  },
  {
    id: 'R03',
    name: 'Full Hip Roof',
    description: '12×8 m hip, 1 ridge + 4 corner hips, 25°, Wind H',
    fileName: 'ApexMap_TestPlan_R03.pdf',
    url: r03FixturePdfUrl
  },
  {
    id: 'R04',
    name: 'Mono-Pitch / Skillion',
    description: '11×7 m 8° skillion, 2.4/3.2 m eaves, Trapezoidal',
    fileName: 'ApexMap_TestPlan_R04.pdf',
    url: r04FixturePdfUrl
  },
  {
    id: 'R05',
    name: 'Hip + Valley T-Shape',
    description: '8-vertex 16×12 m T-shape, 2 ridges, 6 hips, 2 valleys',
    fileName: 'ApexMap_TestPlan_R05.pdf',
    url: r05FixturePdfUrl
  },
  {
    id: 'R06',
    name: 'Real Multi-Page Set',
    description: '5 sheets (Site/Floor/Roof/Elev/Details), Wind VH, FD-01',
    fileName: 'ApexMap_TestPlan_R06.pdf',
    url: r06FixturePdfUrl
  },
  {
    id: 'R07',
    name: 'Missing / Ambiguous Scale',
    description: 'No printed scale — tests manual scale prompt',
    fileName: 'ApexMap_TestPlan_R07.pdf',
    url: r07FixturePdfUrl
  },
  {
    id: 'R08',
    name: 'Floor-Plan Proxy Only',
    description: '12.5×6.5 m floor plan with partitions, empty skeleton gate',
    fileName: 'ApexMap_TestPlan_R08.pdf',
    url: r08FixturePdfUrl
  },
  {
    id: 'R09',
    name: 'Penetrations & Courtyard',
    description: '14×10 m with 4×4 m courtyard void, skylight & penetration',
    fileName: 'ApexMap_TestPlan_R09.pdf',
    url: r09FixturePdfUrl
  },
  {
    id: 'R10',
    name: 'Coastal Standing Seam',
    description: '18×9 m @ 1:200 A3, Wind EH, RV10P, FD-02 225 mm',
    fileName: 'ApexMap_TestPlan_R10.pdf',
    url: r10FixturePdfUrl
  }
];

function getGuidanceCopy(role?: string | null): string {
  if (role === 'site') {
    return 'Site plans have no roof outline. Choose the floor or roof plan page, or set the scale if it is only drawn in the title block.';
  }
  if (role === 'details') {
    return 'Details sheets have no roof outline. Choose the floor or roof plan page, or set the scale if it is only drawn in the title block.';
  }
  if (role === 'notes') {
    return 'Notes and specification sheets have no roof outline. Choose the floor or roof plan page.';
  }
  return 'This sheet has no matching roof outline. Choose the floor or roof plan page, or check the scale.';
}

function formatRoleLabel(role: string): string {
  switch (role) {
    case 'site':
      return 'Site';
    case 'floor':
      return 'Floor';
    case 'roof':
      return 'Roof';
    case 'elevation':
      return 'Elev';
    case 'details':
      return 'Details';
    case 'notes':
      return 'Notes';
    default:
      return 'Other';
  }
}

function getRoleBadgeStyle(role: string): string {
  switch (role) {
    case 'roof':
      return 'bg-success-tint/80 border-emerald-600/50 text-success';
    case 'floor':
      return 'bg-cobalt-tint/80 border-sky-600/50 text-cobalt';
    case 'elevation':
      return 'bg-cobalt-tint/70 border-cobalt/40 text-cobalt';
    case 'site':
      return 'bg-warning-tint/70 border-warning/40 text-warning';
    case 'notes':
      return 'bg-danger-tint/70 border-rose-600/40 text-danger';
    case 'details':
      return 'bg-sunken border-line-strong text-ink-2';
    default:
      return 'bg-sunken border-line-strong text-muted';
  }
}

function getConfidenceTierMeta(tier: TriageConfidenceTier | undefined) {
  switch (tier) {
    case 'high':
      return {
        label: 'High Confidence',
        boxClass: 'bg-success-tint border-success/50 text-success',
        badgeClass: 'bg-success-tint text-success border-success/40'
      };
    case 'medium':
      return {
        label: 'Review Warnings',
        boxClass: 'bg-warning-tint border-warning/50 text-warning',
        badgeClass: 'bg-warning-tint text-warning border-warning/40'
      };
    case 'low':
      return {
        label: 'Pick Roof Outline',
        boxClass: 'bg-warning-tint border-warning/70 text-warning',
        badgeClass: 'bg-warning-tint text-warning border-warning/60'
      };
    case 'blocked':
    default:
      return {
        label: 'Blocked — Action Needed',
        boxClass: 'bg-danger-tint border-danger/75 text-danger',
        badgeClass: 'bg-danger-tint text-danger border-danger/60'
      };
  }
}

async function renderPdfPageSnapshotDataUrl(
  bytes: Uint8Array,
  pageNumber: number
): Promise<string | null> {
  if (typeof document === 'undefined') return null;
  try {
    const doc = await pdfjsLib.getDocument({
      data: new Uint8Array(bytes),
      verbosity: 0,
      useWorkerFetch: false
    }).promise;
    const safePage = Math.max(1, Math.min(doc.numPages, pageNumber));
    const page = await doc.getPage(safePage);
    const baseVp = page.getViewport({ scale: 1 });
    const scale = Math.min(2, 1180 / Math.max(1, baseVp.width));
    const viewport = page.getViewport({ scale });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    return canvas.toDataURL('image/jpeg', 0.82);
  } catch {
    return null;
  }
}

export const PlanTriageModal: React.FC<PlanTriageModalProps> = ({
  isOpen,
  onClose,
  project,
  onConfirmImport
}) => {
  const [sourceName, setSourceName] = useState<string | null>(null);
  const [selectedFixtureId, setSelectedFixtureId] = useState<string>('');
  const [pdfBytes, setPdfBytes] = useState<Uint8Array | null>(null);
  const [selectedPage, setSelectedPage] = useState<number | undefined>(undefined);
  const [manualScaleDenom, setManualScaleDenom] = useState<number | undefined>(undefined);
  const [customScaleInput, setCustomScaleInput] = useState<string>('');
  const [intent, setIntent] = useState<EnvelopeIntent | null>(null);
  const [activeBodyIndex, setActiveBodyIndex] = useState<number>(0);
  const [selectedEdgeIdx, setSelectedEdgeIdx] = useState<number | null>(null);
  const [isReading, setIsReading] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [readError, setReadError] = useState<string | null>(null);
  const [diagnosis, setDiagnosis] = useState<TriageDiagnosis | null>(null);
  const [isDiagnosing, setIsDiagnosing] = useState(false);
  const [hasAttemptedDiagnosis, setHasAttemptedDiagnosis] = useState(false);
  const [appliedActions, setAppliedActions] = useState<string[]>([]);
  const [ignoredRegionsMm, setIgnoredRegionsMm] = useState<TriageBoxRegionMm[]>([]);
  const [includedSecondaryIds, setIncludedSecondaryIds] = useState<string[]>([]);
  const [excludedSecondaryIds, setExcludedSecondaryIds] = useState<string[]>([]);
  const [selectedCandidateId, setSelectedCandidateId] = useState<string | undefined>(undefined);
  const [allowAreaMismatchOverride, setAllowAreaMismatchOverride] = useState(false);
  const [envelopeAcceptedOverride, setEnvelopeAcceptedOverride] = useState(false);

  const readSeqRef = useRef(0);
  const diagAbortRef = useRef<AbortController | null>(null);
  const diagTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const cancelPendingDiagnosis = () => {
    if (diagTimerRef.current !== null) {
      clearTimeout(diagTimerRef.current);
      diagTimerRef.current = null;
    }
    if (diagAbortRef.current) {
      diagAbortRef.current.abort();
      diagAbortRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      readSeqRef.current += 1;
      cancelPendingDiagnosis();
      setIsDiagnosing(false);
    }
    return () => {
      cancelPendingDiagnosis();
    };
  }, [isOpen]);

  const activeBody = intent?.bodies[activeBodyIndex] ?? intent?.bodies[0] ?? null;
  const bodyBounds = React.useMemo(() => {
    if (!activeBody || activeBody.outline.length === 0) return null;
    const xs = activeBody.outline.map((p) => p.x);
    const ys = activeBody.outline.map((p) => p.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    return {
      minX,
      maxX,
      minY,
      maxY,
      widthM: +(maxX - minX).toFixed(3),
      heightM: +(maxY - minY).toFixed(3)
    };
  }, [activeBody]);

  if (!isOpen) return null;

  const runDiagnosis = (
    extracted: EnvelopeIntent,
    seq: number,
    bytes: Uint8Array | null,
    forceVisualCheck = false
  ) => {
    cancelPendingDiagnosis();
    setDiagnosis(null);
    setHasAttemptedDiagnosis(false);
    setAppliedActions([]);
    setIsDiagnosing(true);

    const controller = new AbortController();
    diagAbortRef.current = controller;

    const needsVisualEscalation =
      forceVisualCheck ||
      Boolean(extracted.conflictingScales) ||
      (extracted.blockers.length > 0 && extracted.bodies.length === 0) ||
      (extracted.confidence !== undefined && extracted.confidence < 0.72);

    diagTimerRef.current = setTimeout(async () => {
      diagTimerRef.current = null;
      try {
        let pageImageDataUrl: string | null = null;
        if (needsVisualEscalation && bytes) {
          pageImageDataUrl = await renderPdfPageSnapshotDataUrl(
            bytes,
            extracted.selectedPage ?? 1
          );
          if (controller.signal.aborted || seq !== readSeqRef.current) return;
        }
        const diag = await diagnoseWithGemini(extracted, {
          signal: controller.signal,
          pageImageDataUrl
        });
        if (controller.signal.aborted || seq !== readSeqRef.current) return;
        setDiagnosis(diag);
        if (diag) {
          setIntent((prev) => {
            if (!prev || seq !== readSeqRef.current) return prev;
            return applyDiagnosisMerge(prev, diag);
          });
        }
      } finally {
        if (!controller.signal.aborted && seq === readSeqRef.current) {
          setIsDiagnosing(false);
          setHasAttemptedDiagnosis(true);
        }
      }
    }, forceVisualCheck ? 10 : 200);
  };

  const parseBuffer = async (
    bytes: Uint8Array,
    label: string,
    opts?: {
      pageNumber?: number;
      manualScaleDenom?: number;
      selectedCandidateId?: string;
      ignoredRegionsMm?: TriageBoxRegionMm[];
      includedSecondaryIds?: string[];
      excludedSecondaryIds?: string[];
      allowAreaMismatchOverride?: boolean;
    }
  ) => {
    const seq = ++readSeqRef.current;
    cancelPendingDiagnosis();
    setDiagnosis(null);
    setIsDiagnosing(false);
    setHasAttemptedDiagnosis(false);
    setAppliedActions([]);
    setActiveBodyIndex(0);
    setSelectedEdgeIdx(null);
    setIsReading(true);
    setReadError(null);
    setSourceName(label);
    setPdfBytes(bytes);

    const effIgnored = opts?.ignoredRegionsMm ?? ignoredRegionsMm;
    const effIncludedSec = opts?.includedSecondaryIds ?? includedSecondaryIds;
    const effExcludedSec = opts?.excludedSecondaryIds ?? excludedSecondaryIds;
    const effSelectedCand =
      'selectedCandidateId' in (opts ?? {}) ? opts?.selectedCandidateId : selectedCandidateId;
    const effAreaOverride =
      opts?.allowAreaMismatchOverride !== undefined
        ? opts.allowAreaMismatchOverride
        : allowAreaMismatchOverride;

    try {
      const extracted = await readVectorPdf(bytes, {
        workerSrc: pdfWorkerUrl,
        ...(opts?.pageNumber !== undefined ? { pageNumber: opts.pageNumber } : {}),
        ...(opts?.manualScaleDenom !== undefined
          ? { manualScaleDenom: opts.manualScaleDenom }
          : {}),
        ...(effSelectedCand !== undefined ? { selectedCandidateId: effSelectedCand } : {}),
        ...(effIgnored.length > 0 ? { ignoredRegionsMm: effIgnored } : {}),
        ...(effIncludedSec.length > 0 ? { includedSecondaryIds: effIncludedSec } : {}),
        ...(effExcludedSec.length > 0 ? { excludedSecondaryIds: effExcludedSec } : {}),
        ...(effAreaOverride ? { allowAreaMismatchOverride: true } : {})
      });
      if (seq !== readSeqRef.current) return;
      setIntent(extracted);
      setSelectedPage(extracted.selectedPage);
      runDiagnosis(extracted, seq, bytes, false);
    } catch (err) {
      if (seq !== readSeqRef.current) return;
      setIntent(null);
      setReadError(err instanceof Error ? err.message : 'Unable to read vector PDF.');
    } finally {
      if (seq === readSeqRef.current) {
        setIsReading(false);
      }
    }
  };

  const resetRecoveryState = () => {
    setIgnoredRegionsMm([]);
    setIncludedSecondaryIds([]);
    setExcludedSecondaryIds([]);
    setSelectedCandidateId(undefined);
    setAllowAreaMismatchOverride(false);
    setEnvelopeAcceptedOverride(false);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const buffer = await file.arrayBuffer();
    setSelectedFixtureId('');
    setSelectedPage(undefined);
    setManualScaleDenom(undefined);
    setCustomScaleInput('');
    resetRecoveryState();
    await parseBuffer(new Uint8Array(buffer), file.name, {
      ignoredRegionsMm: [],
      includedSecondaryIds: [],
      excludedSecondaryIds: [],
      selectedCandidateId: undefined,
      allowAreaMismatchOverride: false
    });
    e.target.value = '';
  };

  const handleLoadFixture = async (fixtureId: string) => {
    const fixture = FIXTURE_OPTIONS.find((item) => item.id === fixtureId);
    if (!fixture) return;
    setSelectedFixtureId(fixture.id);
    setIsReading(true);
    setReadError(null);
    setSelectedPage(undefined);
    setManualScaleDenom(undefined);
    setCustomScaleInput('');
    resetRecoveryState();
    try {
      const response = await fetch(fixture.url);
      if (!response.ok) {
        throw new Error(`Failed to fetch ${fixture.id} fixture PDF (${response.status}).`);
      }
      const buffer = await response.arrayBuffer();
      await parseBuffer(new Uint8Array(buffer), fixture.fileName, {
        ignoredRegionsMm: [],
        includedSecondaryIds: [],
        excludedSecondaryIds: [],
        selectedCandidateId: undefined,
        allowAreaMismatchOverride: false
      });
    } catch (err) {
      setIsReading(false);
      setIntent(null);
      setReadError(
        err instanceof Error ? err.message : `Unable to load ${fixture.id} fixture PDF.`
      );
    }
  };

  const handleSelectPage = async (pageNum: number) => {
    if (!pdfBytes || !sourceName) return;
    setSelectedPage(pageNum);
    setManualScaleDenom(undefined);
    setCustomScaleInput('');
    resetRecoveryState();
    await parseBuffer(pdfBytes, sourceName, {
      pageNumber: pageNum,
      ignoredRegionsMm: [],
      includedSecondaryIds: [],
      excludedSecondaryIds: [],
      selectedCandidateId: undefined,
      allowAreaMismatchOverride: false
    });
  };

  const handleApplyManualScale = async (denom: number) => {
    if (!pdfBytes || !sourceName || !Number.isFinite(denom) || denom <= 0) return;
    setManualScaleDenom(denom);
    setCustomScaleInput(String(denom));
    setEnvelopeAcceptedOverride(false);
    await parseBuffer(pdfBytes, sourceName, {
      pageNumber: selectedPage ?? intent?.selectedPage,
      manualScaleDenom: denom
    });
  };

  const handleClearManualScale = async () => {
    if (!pdfBytes || !sourceName) return;
    setManualScaleDenom(undefined);
    setCustomScaleInput('');
    setEnvelopeAcceptedOverride(false);
    await parseBuffer(pdfBytes, sourceName, {
      pageNumber: selectedPage ?? intent?.selectedPage
    });
  };

  const handleSwitchCandidate = async (candidateId: string) => {
    if (!pdfBytes || !sourceName) return;
    setSelectedCandidateId(candidateId);
    setEnvelopeAcceptedOverride(true);
    await parseBuffer(pdfBytes, sourceName, {
      pageNumber: selectedPage ?? intent?.selectedPage,
      ...(manualScaleDenom ? { manualScaleDenom } : {}),
      selectedCandidateId: candidateId
    });
  };

  const handleCycleCandidate = async (dir: -1 | 1) => {
    const list = intent?.candidateOutlines ?? [];
    if (list.length <= 1) return;
    const curIdx = Math.max(
      0,
      list.findIndex((c) => c.isPrimary)
    );
    const nextIdx = (curIdx + dir + list.length) % list.length;
    await handleSwitchCandidate(list[nextIdx].id);
  };

  const handleToggleSecondaryCandidate = async (candidateId: string, include: boolean) => {
    if (!pdfBytes || !sourceName) return;
    const nextInc = include
      ? Array.from(new Set([...includedSecondaryIds, candidateId]))
      : includedSecondaryIds.filter((id) => id !== candidateId);
    const nextExc = include
      ? excludedSecondaryIds.filter((id) => id !== candidateId)
      : Array.from(new Set([...excludedSecondaryIds, candidateId]));
    setIncludedSecondaryIds(nextInc);
    setExcludedSecondaryIds(nextExc);
    await parseBuffer(pdfBytes, sourceName, {
      pageNumber: selectedPage ?? intent?.selectedPage,
      ...(manualScaleDenom ? { manualScaleDenom } : {}),
      includedSecondaryIds: nextInc,
      excludedSecondaryIds: nextExc
    });
  };

  const handleIgnoreRegion = async (regionMm: TriageBoxRegionMm) => {
    if (!pdfBytes || !sourceName) return;
    const nextIgnored = [...ignoredRegionsMm, regionMm];
    setIgnoredRegionsMm(nextIgnored);
    setSelectedCandidateId(undefined);
    setEnvelopeAcceptedOverride(false);
    await parseBuffer(pdfBytes, sourceName, {
      pageNumber: selectedPage ?? intent?.selectedPage,
      ...(manualScaleDenom ? { manualScaleDenom } : {}),
      ignoredRegionsMm: nextIgnored,
      selectedCandidateId: undefined
    });
  };

  const handleClearIgnoredRegions = async () => {
    if (!pdfBytes || !sourceName || ignoredRegionsMm.length === 0) return;
    setIgnoredRegionsMm([]);
    await parseBuffer(pdfBytes, sourceName, {
      pageNumber: selectedPage ?? intent?.selectedPage,
      ...(manualScaleDenom ? { manualScaleDenom } : {}),
      ignoredRegionsMm: []
    });
  };

  const handleOverrideAreaMismatch = async () => {
    if (!pdfBytes || !sourceName) return;
    setAllowAreaMismatchOverride(true);
    setEnvelopeAcceptedOverride(true);
    await parseBuffer(pdfBytes, sourceName, {
      pageNumber: selectedPage ?? intent?.selectedPage,
      ...(manualScaleDenom ? { manualScaleDenom } : {}),
      allowAreaMismatchOverride: true
    });
  };

  const handleConfirm = async (runTakeoff: boolean, allowBestEffortPartial = false) => {
    if (!intent || isImporting) return;
    const activeBodiesCount = intent.bodies.filter(
      (b) => b.included !== false && b.outline.length >= 3
    ).length;
    if (activeBodiesCount === 0) return;
    if (!allowBestEffortPartial && (intent.blockers.length > 0 || intent.confidenceTier === 'blocked' || intent.confidenceTier === 'low')) {
      return;
    }

    setIsImporting(true);
    try {
      let driveFileId: string | undefined;
      let driveWebViewLink: string | undefined;
      let driveUploadWarning: string | undefined;

      if (pdfBytes && project?.driveFolderId && getGoogleDriveAccessToken()) {
        try {
          const uploadName = (sourceName || 'plan-triage.pdf').trim() || 'plan-triage.pdf';
          const pdfFile = new File([new Uint8Array(pdfBytes)], uploadName, {
            type: 'application/pdf'
          });
          const uploaded = await uploadJobFile(project.driveFolderId, pdfFile);
          driveFileId = uploaded.id;
          driveWebViewLink = uploaded.webViewLink;
        } catch (err) {
          driveUploadWarning =
            err instanceof Error ? err.message : 'Unable to upload plan PDF to Google Drive.';
        }
      }

      const imported = importEnvelopeIntent(
        intent,
        allowBestEffortPartial ? { allowBestEffortPartial: true } : undefined
      );
      onConfirmImport(imported, intent, {
        runTakeoff: allowBestEffortPartial ? false : runTakeoff,
        sourceName: sourceName ?? undefined,
        driveFileId,
        driveWebViewLink,
        driveUploadWarning
      });
      onClose();
    } finally {
      setIsImporting(false);
    }
  };

  const handleClearSkeleton = () => {
    setIntent((prev) =>
      prev
        ? {
            ...prev,
            bodies: prev.bodies.map((b) => ({ ...b, skeleton: [] }))
          }
        : prev
    );
    setAppliedActions((prev) => (prev.includes('clearSkeleton') ? prev : [...prev, 'clearSkeleton']));
  };

  const getDiagnosisActionKey = (action: TriageDiagnosisAction): string => {
    switch (action.type) {
      case 'selectPage':
        return `selectPage:${action.page}`;
      case 'setScale':
        return `setScale:${action.denom}`;
      case 'clearSkeleton':
        return 'clearSkeleton';
      case 'setPitch':
        return `setPitch:${action.deg}`;
    }
  };

  const getDiagnosisActionLabel = (action: TriageDiagnosisAction): string => {
    switch (action.type) {
      case 'selectPage':
        return `Switch to Page ${action.page}`;
      case 'setScale':
        return `Set 1:${action.denom}`;
      case 'clearSkeleton':
        return 'Clear false ridges';
      case 'setPitch':
        return `Apply ${action.deg}° pitch`;
    }
  };

  const handleApplyDiagnosisAction = async (action: TriageDiagnosisAction) => {
    const key = getDiagnosisActionKey(action);
    switch (action.type) {
      case 'selectPage':
        await handleSelectPage(action.page);
        return;
      case 'setScale':
        await handleApplyManualScale(action.denom);
        return;
      case 'clearSkeleton':
        handleClearSkeleton();
        return;
      case 'setPitch':
        setIntent((prev) =>
          prev
            ? {
                ...prev,
                pitchDeg: action.deg,
                bodies: prev.bodies.map((b) => ({ ...b, pitchDeg: action.deg }))
              }
            : prev
        );
        setAppliedActions((prev) => (prev.includes(key) ? prev : [...prev, key]));
        return;
    }
  };

  const effectiveRecommendedPage = diagnosis?.recommendedPage ?? intent?.recommendedPage;

  const activePageInfo =
    intent?.pages?.find((p) => p.page === intent.selectedPage) ?? null;
  const recommendedPageInfo =
    intent?.pages?.find(
      (p) =>
        p.page === effectiveRecommendedPage &&
        (p.role === 'roof' || p.role === 'floor') &&
        p.page !== intent.selectedPage
    ) ??
    intent?.pages?.find(
      (p) => (p.role === 'roof' || p.role === 'floor') && p.page !== intent?.selectedPage
    ) ??
    null;
  const guidanceCopy = getGuidanceCopy(activePageInfo?.role);
  const showManualClearFalseRidges = Boolean(
    (activeBody?.skeleton.length ?? 0) > 0 &&
      (activePageInfo?.role === 'floor' || diagnosis?.skeletonPolicy === 'empty_on_floor_proxy') &&
      !diagnosis?.actions.some((a) => a.type === 'clearSkeleton')
  );
  const netRoofAreaMetric =
    intent?.areas?.find((a) => /\bnet\s+roof\s+area\b/i.test(a.label)) ??
    intent?.areas?.find((a) => !/\bsite\b/i.test(a.label)) ??
    null;
  const nonScaleBlockers =
    intent?.blockers.filter((b) => b !== 'missing scale') ?? [];
  const isMissingScale = Boolean(intent && intent.blockers.includes('missing scale'));
  const hasRedBlockers = nonScaleBlockers.length > 0;
  const warnings = intent?.warnings ?? [];
  const customDenomParsed = Number(customScaleInput.trim());
  const isCustomValid = Number.isFinite(customDenomParsed) && customDenomParsed > 0;

  const isEnvelopeAccepted = Boolean(
    activeBody &&
      activeBody.outline.length >= 3 &&
      (envelopeAcceptedOverride ||
        (intent?.confidenceTier !== 'blocked' && intent?.confidenceTier !== 'low'))
  );

  const canConfirm = Boolean(
    !isReading &&
      !readError &&
      intent &&
      intent.scale &&
      intent.blockers.length === 0 &&
      intent.bodies.some((b) => b.included !== false && b.outline.length >= 3) &&
      intent.confidenceTier !== 'blocked' &&
      intent.confidenceTier !== 'low'
  );

  const canSoftFailPartial = Boolean(
    !canConfirm &&
      !isReading &&
      !readError &&
      intent &&
      intent.scale &&
      !isMissingScale &&
      intent.bodies.some((b) => b.included !== false && b.outline.length >= 3)
  );

  const updateEdgeAt = (
    edgeIdx: number,
    patch: { type?: TriageEdgeType; eaveHeightM?: number }
  ) => {
    setIntent((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        bodies: prev.bodies.map((b, bIdx) => {
          if (bIdx !== activeBodyIndex) return b;
          return {
            ...b,
            edges: b.edges.map((ed, idx) => {
              if (idx !== edgeIdx) return ed;
              const nextType = patch.type ?? ed.type;
              const nextHeight =
                patch.eaveHeightM !== undefined ? patch.eaveHeightM : ed.eaveHeightM;
              return {
                type: nextType,
                ...(nextType === 'eave' && nextHeight !== undefined
                  ? { eaveHeightM: nextHeight }
                  : {})
              };
            })
          };
        })
      };
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-ink/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-raised border border-line text-ink w-full sm:max-w-6xl rounded-t-lg sm:rounded-lg flex flex-col shadow-2xl overflow-hidden max-h-[92vh]"
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-line flex items-center justify-between bg-sunken/75">
          <div className="flex items-center gap-3 min-w-0">
            <div className="p-2 rounded-md bg-sunken border border-line-strong text-cobalt shrink-0">
              <FileText className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm font-bold text-white truncate">Trace roof from plan</h3>
              <p className="text-xs text-muted truncate">
                Scale the plan, trace the roof outline, then create the roof model
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Plan Triage"
            className="w-8 h-8 rounded-lg bg-sunken hover:bg-slate-700 flex items-center justify-center text-ink-2 cursor-pointer transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Source Controls */}
        <div className="px-5 py-3 border-b border-line bg-raised/90 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 min-w-0">
            <label className="px-3.5 py-2 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white text-xs font-semibold flex items-center gap-2 cursor-pointer transition-colors whitespace-nowrap shrink-0">
              <Upload className="w-3.5 h-3.5" />
              <span>Upload PDF</span>
              <input
                type="file"
                accept="application/pdf,.pdf"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>
            <select
              aria-label="Load fixture"
              disabled={isReading}
              value={selectedFixtureId}
              onChange={(e) => {
                if (e.target.value) {
                  void handleLoadFixture(e.target.value);
                }
              }}
              className="px-3 py-2 rounded-lg bg-sunken hover:bg-slate-700 border border-line-strong text-ink text-xs font-semibold cursor-pointer transition-colors disabled:opacity-50 max-w-[280px] sm:max-w-[340px] truncate"
            >
              <option value="">Load fixture (R01–R10)...</option>
              {FIXTURE_OPTIONS.map((fx) => (
                <option key={fx.id} value={fx.id} title={`${fx.id}: ${fx.name} — ${fx.description}`}>
                  {fx.id} — {fx.name} ({fx.description})
                </option>
              ))}
            </select>
            {intent && pdfBytes && (
              <button
                type="button"
                disabled={isDiagnosing}
                onClick={() => runDiagnosis(intent, readSeqRef.current, pdfBytes, true)}
                className="px-3 py-2 rounded-lg bg-sunken hover:bg-slate-700 border border-line-strong text-cobalt text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>Visual Gemini Check</span>
              </button>
            )}
          </div>
          {sourceName && (
            <div className="flex items-center gap-2 min-w-0">
              <span className="text-xs text-muted font-mono truncate max-w-[280px]">
                {sourceName}
              </span>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="p-5 overflow-y-auto flex-1 text-xs space-y-4">
          {isReading && (
            <div className="py-12 text-center text-muted">
              Reading vector text and lines...
            </div>
          )}

          {!isReading && readError && (
            <div className="p-3.5 rounded-md bg-danger-tint/60 border border-danger/70 text-danger flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-danger shrink-0 mt-0.5" />
              <div className="space-y-0.5">
                <div className="font-semibold text-danger">PDF Read Failed</div>
                <div className="text-danger/90">{readError}</div>
              </div>
            </div>
          )}

          {!isReading && !readError && !intent && (
            <div className="py-8 px-4 border border-dashed border-line rounded-md space-y-4">
              <div className="text-center space-y-1.5">
                <div className="text-sm font-semibold text-ink">No plan loaded</div>
                <p className="text-xs text-muted max-w-lg mx-auto">
                  Upload a vector architectural plan set (PDF) or pick any R01–R10 test fixture below to inspect sheet selection, scale, perimeter outline, courtyard holes, skeleton lines, and openings before importing.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2 max-w-5xl mx-auto">
                {FIXTURE_OPTIONS.map((fx) => (
                  <button
                    key={fx.id}
                    type="button"
                    disabled={isReading}
                    title={`${fx.id}: ${fx.name} — ${fx.description}`}
                    onClick={() => void handleLoadFixture(fx.id)}
                    className="p-2.5 rounded-lg bg-sunken hover:bg-sunken/80 border border-line hover:border-line-strong text-left transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <div className="flex items-center justify-between gap-1.5">
                      <span className="font-mono font-bold text-cobalt text-xs">{fx.id}</span>
                      <span className="text-[11px] font-semibold text-ink truncate">
                        {fx.name}
                      </span>
                    </div>
                    <div className="mt-1 text-[10px] text-muted line-clamp-2 leading-snug">
                      {fx.description}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {!isReading && intent && (
            <div className="space-y-4">
              {/* Confidence Tier & Diagnostic Banner */}
              {intent.diagnostics && (
                <div
                  className={`p-3.5 rounded-md border flex flex-wrap items-center justify-between gap-3 ${
                    getConfidenceTierMeta(intent.confidenceTier).boxClass
                  }`}
                >
                  <div className="flex items-start gap-2.5 min-w-0 flex-1">
                    {intent.confidenceTier === 'high' ? (
                      <ShieldCheck className="w-4 h-4 text-success shrink-0 mt-0.5" />
                    ) : intent.confidenceTier === 'blocked' ? (
                      <ShieldAlert className="w-4 h-4 text-danger shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
                    )}
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`px-2 py-0.5 rounded border text-[10px] font-mono font-bold uppercase ${
                            getConfidenceTierMeta(intent.confidenceTier).badgeClass
                          }`}
                        >
                          {getConfidenceTierMeta(intent.confidenceTier).label}
                        </span>
                        {intent.diagnostics.stitchedGapsCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-raised/80 border border-line-strong text-[10px] font-mono text-cobalt">
                            {intent.diagnostics.stitchedGapsCount} CAD gaps stitched
                          </span>
                        )}
                        {intent.diagnostics.multiBodyDetected && (
                          <span className="px-1.5 py-0.5 rounded bg-raised/80 border border-line-strong text-[10px] font-mono text-teal-300">
                            Multi-body roof
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-medium leading-snug">
                        {intent.diagnostics.headline}
                      </p>
                      {intent.diagnostics.areaConflict && (
                        <div className="text-[11px] font-mono text-danger/95 flex flex-wrap items-center gap-2 pt-0.5">
                          <span>
                            Extracted {intent.diagnostics.areaConflict.extractedM2.toFixed(1)} m² vs{' '}
                            {intent.diagnostics.areaConflict.printedLabel}{' '}
                            {intent.diagnostics.areaConflict.printedM2.toFixed(1)} m² (
                            {intent.diagnostics.areaConflict.diffPct}% diff)
                          </span>
                          {intent.diagnostics.areaConflict.blocked && !allowAreaMismatchOverride && (
                            <button
                              type="button"
                              onClick={() => void handleOverrideAreaMismatch()}
                              className="px-2 py-0.5 rounded bg-raised/90 hover:bg-sunken border border-danger/50 text-[10px] font-sans font-semibold text-danger cursor-pointer"
                            >
                              Override Area Check
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {ignoredRegionsMm.length > 0 && (
                      <button
                        type="button"
                        onClick={() => void handleClearIgnoredRegions()}
                        className="px-2.5 py-1.5 rounded-lg bg-raised/90 hover:bg-sunken border border-line-strong text-ink text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Clear {ignoredRegionsMm.length} ignored</span>
                      </button>
                    )}
                    {intent.confidenceTier === 'low' && activeBody && !envelopeAcceptedOverride && (
                      <button
                        type="button"
                        onClick={() => setEnvelopeAcceptedOverride(true)}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        Accept Highlighted Outline
                      </button>
                    )}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
                {/* LEFT PANE: Interactive PDF Sheet + Geometry Overlay Studio */}
                <div className="lg:col-span-7 space-y-3">
                  {!isMissingScale ? (
                    <PlanTriageOverlayEditor
                      pdfBytes={pdfBytes}
                      pageNumber={intent.selectedPage ?? 1}
                      intent={intent}
                      activeBodyIndex={activeBodyIndex}
                      onSelectBodyIndex={(idx) => {
                        setActiveBodyIndex(idx);
                        setSelectedEdgeIdx(null);
                      }}
                      onUpdateIntent={(updater) => setIntent((prev) => (prev ? updater(prev) : prev))}
                      onSwitchCandidate={handleSwitchCandidate}
                      onIgnoreRegion={(reg) => void handleIgnoreRegion(reg)}
                      envelopeAccepted={isEnvelopeAccepted}
                      onAcceptEnvelope={() => setEnvelopeAcceptedOverride(true)}
                      selectedEdgeIdx={selectedEdgeIdx}
                      onSelectEdgeIdx={setSelectedEdgeIdx}
                    />
                  ) : (
                    <div className="p-6 rounded-md border border-dashed border-warning/60 bg-sunken text-center text-sm text-warning">
                      Set the plan scale first. Then the roof outline and planes can be traced.
                    </div>
                  )}

                {/* Missing Scale Prompt */}
                {isMissingScale && (
                  <div className="p-4 rounded-md bg-sunken border border-warning/60 text-ink space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-warning">Scale not found</span>
                      <span className="text-[11px] font-mono text-warning uppercase">
                        Required
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      {PRESET_SCALES.map((denom) => (
                        <button
                          key={denom}
                          type="button"
                          onClick={() => handleApplyManualScale(denom)}
                          className={`px-3 py-1.5 rounded-lg border font-mono tabular-nums text-xs font-semibold cursor-pointer transition-colors ${
                            manualScaleDenom === denom
                              ? 'bg-cobalt border-cobalt text-white'
                              : 'bg-sunken hover:bg-slate-700 border-line-strong text-ink'
                          }`}
                        >
                          1:{denom}
                        </button>
                      ))}
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono text-muted">1:</span>
                        <input
                          type="number"
                          min={1}
                          step={1}
                          placeholder="Custom"
                          value={customScaleInput}
                          onChange={(e) => setCustomScaleInput(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && isCustomValid) {
                              handleApplyManualScale(customDenomParsed);
                            }
                          }}
                          aria-label="Custom scale denominator"
                          className="w-20 px-2.5 py-1.5 rounded-lg bg-raised border border-line-strong text-white font-mono tabular-nums text-xs focus:outline-none focus:border-cobalt"
                        />
                        <button
                          type="button"
                          disabled={!isCustomValid}
                          onClick={() => handleApplyManualScale(customDenomParsed)}
                          className="px-3 py-1.5 rounded-lg bg-cobalt hover:bg-cobalt-hover disabled:bg-sunken disabled:text-muted text-white text-xs font-semibold cursor-pointer disabled:cursor-not-allowed transition-colors"
                        >
                          Set
                        </button>
                      </div>
                    </div>
                    <p className="text-[11px] text-ink-2 leading-relaxed">
                      Read Page {intent.selectedPage ?? 1} of {intent.pageCount ?? 1}
                      {activePageInfo ? ` (${activePageInfo.title})` : ''}. {guidanceCopy}
                    </p>
                  </div>
                )}

                {/* Red Blockers */}
                {hasRedBlockers && (
                  <div className="p-3.5 rounded-md bg-danger-tint/70 border border-danger text-danger space-y-2">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <div className="flex items-center gap-2 font-semibold text-danger">
                        <AlertTriangle className="w-4 h-4 text-danger shrink-0" />
                        <span>Import blocked ({nonScaleBlockers.length})</span>
                      </div>
                      {recommendedPageInfo && (
                        <button
                          type="button"
                          onClick={() => handleSelectPage(recommendedPageInfo.page)}
                          className="px-3 py-1.5 rounded-lg bg-cobalt hover:bg-cobalt-hover text-white text-xs font-semibold cursor-pointer transition-colors whitespace-nowrap shrink-0"
                        >
                          Use {recommendedPageInfo.role === 'roof' ? 'Roof' : 'Floor'} plan (page{' '}
                          {recommendedPageInfo.page})
                        </button>
                      )}
                    </div>
                    <ul className="list-disc list-inside space-y-0.5 text-danger">
                      {nonScaleBlockers.map((blocker) => (
                        <li key={blocker}>{blocker}</li>
                      ))}
                    </ul>
                    <p className="text-[11px] text-danger/90 leading-relaxed pt-1 border-t border-danger/30">
                      Read Page {intent.selectedPage ?? 1} of {intent.pageCount ?? 1}
                      {activePageInfo ? ` (${activePageInfo.title})` : ''}. {guidanceCopy}
                    </p>
                  </div>
                )}

                {/* Warnings */}
                {warnings.length > 0 && (
                  <div className="p-3 rounded-md bg-warning-tint/45 border border-warning/60 text-warning space-y-1">
                    <div className="flex items-center gap-2 font-semibold text-warning">
                      <AlertTriangle className="w-3.5 h-3.5 text-warning shrink-0" />
                      <span>Check notes ({warnings.length})</span>
                    </div>
                    <ul className="list-disc list-inside space-y-0.5 text-[11px] text-warning">
                      {warnings.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Gemini Diagnosis */}
                {(isDiagnosing || diagnosis || hasAttemptedDiagnosis) && (
                  <div className="rounded-md border border-line bg-sunken p-3.5 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-2">
                        Gemini Diagnosis
                      </span>
                      {diagnosis && (
                        <div className="flex items-center gap-2 font-mono tabular-nums text-[11px] text-muted">
                          {diagnosis.visualChecked && (
                            <span className="text-cobalt">Visual verified ·</span>
                          )}
                          <span>{diagnosis.skeletonPolicy}</span>
                          <span>·</span>
                          <span>{Math.round(diagnosis.confidence * 100)}%</span>
                        </div>
                      )}
                    </div>

                    {isDiagnosing && (
                      <p className="text-xs text-muted">Analyzing plan set with Gemini...</p>
                    )}

                    {!isDiagnosing && !diagnosis && hasAttemptedDiagnosis && (
                      <p className="text-xs text-muted">Diagnosis unavailable</p>
                    )}

                    {!isDiagnosing && diagnosis && (
                      <div className="space-y-2">
                        <p className="text-xs text-ink leading-relaxed">{diagnosis.summary}</p>
                        {diagnosis.pitchSource && (
                          <div className="text-[11px] font-mono text-muted">
                            Pitch source: {diagnosis.pitchSource}
                          </div>
                        )}
                        {diagnosis.warnings.length > 0 && (
                          <ul className="list-disc list-inside space-y-0.5 text-[11px] text-warning">
                            {diagnosis.warnings.map((w) => (
                              <li key={w}>{w}</li>
                            ))}
                          </ul>
                        )}
                        {(diagnosis.actions.length > 0 || showManualClearFalseRidges) && (
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            {diagnosis.actions.map((action) => {
                              const key = getDiagnosisActionKey(action);
                              const isApplied = appliedActions.includes(key);
                              return (
                                <button
                                  key={key}
                                  type="button"
                                  disabled={isApplied}
                                  onClick={() => handleApplyDiagnosisAction(action)}
                                  className={`px-3 py-1.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer disabled:cursor-default ${
                                    isApplied
                                      ? 'bg-success-tint/60 border-emerald-700/60 text-success'
                                      : 'bg-sunken hover:bg-slate-700 border-line-strong text-ink'
                                  }`}
                                >
                                  {isApplied
                                    ? `Applied: ${getDiagnosisActionLabel(action)}`
                                    : getDiagnosisActionLabel(action)}
                                </button>
                              );
                            })}
                            {showManualClearFalseRidges && (
                              <button
                                type="button"
                                onClick={handleClearSkeleton}
                                className="px-3 py-1.5 rounded-lg border border-warning/60 bg-warning-tint/40 hover:bg-amber-900/50 text-warning text-xs font-semibold cursor-pointer transition-colors"
                              >
                                Clear false ridges
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* RIGHT PANE: Sheet Picker, Envelope Overrides, Edge/Flashing Inspector */}
              <div className="lg:col-span-5 space-y-4">
                {/* Page Picker */}
                {intent.pages && intent.pages.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-muted">
                      <span>Pages ({intent.pageCount ?? intent.pages.length})</span>
                      <span className="font-mono tabular-nums text-ink-2">
                        Active Page {intent.selectedPage ?? 1}
                      </span>
                    </div>
                    <div className="max-h-36 overflow-y-auto divide-y divide-line border border-line rounded-md bg-sunken">
                      {intent.pages.map((p) => {
                        const isActive = p.page === (intent.selectedPage ?? 1);
                        const isRecommended = p.page === effectiveRecommendedPage;
                        return (
                          <button
                            key={p.page}
                            type="button"
                            onClick={() => handleSelectPage(p.page)}
                            className={`w-full px-3 py-2 text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                              isActive
                                ? 'bg-cobalt-tint/70 text-white'
                                : isRecommended
                                  ? 'bg-success-tint/25 hover:bg-success-tint/40 text-ink'
                                  : 'hover:bg-sunken/60 text-ink-2'
                            }`}
                          >
                            <div className="min-w-0 flex items-center gap-2">
                              <span className="font-mono tabular-nums text-[11px] font-semibold text-cobalt shrink-0">
                                p.{p.page}
                              </span>
                              <span
                                className={`px-1.5 py-0.5 rounded border text-[10px] font-mono shrink-0 ${getRoleBadgeStyle(
                                  p.role
                                )}`}
                              >
                                {formatRoleLabel(p.role)}
                              </span>
                              <span className="truncate font-medium">{p.title}</span>
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] font-mono shrink-0">
                              {isRecommended && (
                                <span className="text-success">Rec</span>
                              )}
                              {isActive && <span className="text-cobalt">Active</span>}
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Ranked Envelope Candidates & Multi-Body Toggles */}
                {intent.candidateOutlines && intent.candidateOutlines.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px] text-muted">
                      <span className="flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-cobalt" />
                        <span>Envelope Candidates ({intent.candidateOutlines.length})</span>
                      </span>
                      {intent.candidateOutlines.length > 1 && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => void handleCycleCandidate(-1)}
                            className="px-1.5 py-0.5 rounded bg-sunken hover:bg-slate-700 border border-line-strong text-ink flex items-center gap-0.5 text-[10px] cursor-pointer"
                          >
                            <ChevronLeft className="w-3 h-3" />
                            <span>Prev</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleCycleCandidate(1)}
                            className="px-1.5 py-0.5 rounded bg-sunken hover:bg-slate-700 border border-line-strong text-ink flex items-center gap-0.5 text-[10px] cursor-pointer"
                          >
                            <span>Next</span>
                            <ChevronRight className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="max-h-52 overflow-y-auto divide-y divide-line border border-line rounded-md bg-sunken">
                      {intent.candidateOutlines.map((cand, idx) => {
                        const isNotes = Boolean(cand.rubric?.isNotesLike);
                        const reasons = cand.rubric?.reasons.slice(0, 2) ?? [];
                        const penalties = cand.rubric?.penalties.slice(0, 2) ?? [];
                        return (
                          <div
                            key={cand.id}
                            className={`p-2.5 space-y-1.5 ${
                              cand.isPrimary
                                ? 'bg-cobalt-tint/45'
                                : cand.isSelectedSecondary
                                  ? 'bg-teal-950/25'
                                  : isNotes
                                    ? 'bg-sunken/70 opacity-80'
                                    : 'hover:bg-raised/60'
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <div className="min-w-0 flex items-center gap-1.5">
                                <span className="font-mono text-[10px] font-bold text-muted">
                                  #{idx + 1}
                                </span>
                                <span className="font-semibold text-ink truncate">
                                  {cand.label}
                                </span>
                                {cand.isPrimary && (
                                  <span className="px-1.5 py-0.5 rounded bg-cobalt/20 border border-cobalt/40 text-cobalt font-mono text-[9px] uppercase">
                                    Primary
                                  </span>
                                )}
                                {cand.isSelectedSecondary && (
                                  <span className="px-1.5 py-0.5 rounded bg-teal-500/20 border border-teal-500/40 text-teal-300 font-mono text-[9px] uppercase">
                                    +Body
                                  </span>
                                )}
                                {isNotes && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-danger/40 text-danger font-mono text-[9px] uppercase">
                                    Notes
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-2 font-mono tabular-nums text-[10px] shrink-0">
                                <span className="text-ink font-semibold">
                                  {cand.areaM2.toFixed(1)} m²
                                </span>
                                <span
                                  className={`px-1.5 py-0.5 rounded border ${
                                    cand.score >= 0.7
                                      ? 'border-emerald-600/50 text-success'
                                      : cand.score >= 0.45
                                        ? 'border-warning/50 text-warning'
                                        : 'border-rose-600/50 text-danger'
                                  }`}
                                >
                                  {Math.round(cand.score * 100)}pt
                                </span>
                              </div>
                            </div>

                            {(reasons.length > 0 || penalties.length > 0) && (
                              <div className="flex flex-wrap gap-1 text-[10px]">
                                {reasons.map((r) => (
                                  <span
                                    key={r}
                                    className="px-1.5 py-0.5 rounded bg-success-tint/60 border border-emerald-800/50 text-success"
                                  >
                                    + {r}
                                  </span>
                                ))}
                                {penalties.map((p) => (
                                  <span
                                    key={p}
                                    className="px-1.5 py-0.5 rounded bg-danger-tint/60 border border-rose-800/50 text-danger"
                                  >
                                    - {p}
                                  </span>
                                ))}
                              </div>
                            )}

                            {!cand.isPrimary && (
                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                <button
                                  type="button"
                                  onClick={() => void handleSwitchCandidate(cand.id)}
                                  className="px-2 py-0.5 rounded bg-cobalt hover:bg-cobalt-hover text-white text-[10px] font-semibold cursor-pointer"
                                >
                                  This is the roof
                                </button>
                                {cand.isSecondaryEligible && !isNotes && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void handleToggleSecondaryCandidate(
                                        cand.id,
                                        !cand.isSelectedSecondary
                                      )
                                    }
                                    className={`px-2 py-0.5 rounded border text-[10px] font-semibold cursor-pointer ${
                                      cand.isSelectedSecondary
                                        ? 'bg-teal-950 border-teal-500/60 text-teal-200 hover:bg-teal-900/60'
                                        : 'bg-sunken hover:bg-slate-700 border-line-strong text-ink'
                                    }`}
                                  >
                                    {cand.isSelectedSecondary ? 'Remove Body' : '+ Add Body'}
                                  </button>
                                )}
                                {cand.boundsMm && (
                                  <button
                                    type="button"
                                    onClick={() => void handleIgnoreRegion(cand.boundsMm!)}
                                    className="px-2 py-0.5 rounded bg-raised hover:bg-danger-tint/60 border border-line-strong hover:border-danger/60 text-ink-2 hover:text-danger text-[10px] font-semibold flex items-center gap-1 cursor-pointer"
                                  >
                                    <Ban className="w-2.5 h-2.5" />
                                    <span>Ignore</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Editable Metadata Grid */}
                <div className="border border-line rounded-md bg-sunken p-3.5 space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="text-[11px] text-muted mb-1">Scale</div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-mono tabular-nums font-semibold text-white">
                          {intent.scale ?? 'Not found'}
                        </span>
                        {intent.scaleSource && (
                          <span className="text-[10px] font-mono text-muted">
                            ({intent.scaleSource})
                          </span>
                        )}
                        {intent.scaleSource === 'user' && (
                          <button
                            type="button"
                            onClick={handleClearManualScale}
                            className="text-[10px] text-cobalt hover:underline cursor-pointer ml-auto"
                          >
                            Auto
                          </button>
                        )}
                      </div>
                      {!isMissingScale && (
                        <div className="flex items-center gap-1 mt-1.5">
                          {PRESET_SCALES.map((denom) => (
                            <button
                              key={denom}
                              type="button"
                              onClick={() => handleApplyManualScale(denom)}
                              className={`px-1.5 py-0.5 rounded border font-mono tabular-nums text-[10px] cursor-pointer ${
                                intent.scale === `1:${denom}`
                                  ? 'bg-cobalt-tint border-cobalt text-cobalt'
                                  : 'bg-raised border-line text-muted hover:text-white'
                              }`}
                            >
                              1:{denom}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div>
                      <label className="text-[11px] text-muted block mb-1">
                        Pitch (°)
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min={1}
                        max={75}
                        placeholder="e.g. 22.5"
                        value={
                          activeBody?.pitchDeg ?? intent.pitchDeg ?? ''
                        }
                        onChange={(e) => {
                          const v = e.target.value === '' ? null : Number(e.target.value);
                          setIntent((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  pitchDeg: v,
                                  bodies: prev.bodies.map((b, idx) =>
                                    idx === activeBodyIndex ? { ...b, pitchDeg: v } : b
                                  )
                                }
                              : prev
                          );
                        }}
                        className="w-full px-2.5 py-1 rounded-lg bg-raised border border-line-strong text-white font-mono tabular-nums text-xs focus:outline-none focus:border-cobalt"
                      />
                    </div>

                    <div>
                      <label className="text-[11px] text-muted block mb-1">
                        Wind Zone
                      </label>
                      <select
                        value={intent.windZone ?? ''}
                        onChange={(e) => {
                          const val = (e.target.value || null) as TriageWindZone | null;
                          setIntent((prev) => (prev ? { ...prev, windZone: val } : prev));
                        }}
                        className="w-full px-2.5 py-1 rounded-lg bg-raised border border-line-strong text-white font-mono text-xs focus:outline-none focus:border-cobalt cursor-pointer"
                      >
                        <option value="">Unspecified (Default M)</option>
                        {WIND_ZONES.map((wz) => (
                          <option key={wz} value={wz}>
                            {wz}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="text-[11px] text-muted block mb-1">
                        Eave Height (m)
                      </label>
                      <input
                        type="number"
                        step="0.05"
                        min={0.5}
                        max={25}
                        placeholder="2.70"
                        value={intent.eaveHeightM ?? ''}
                        onChange={(e) => {
                          const v = e.target.value === '' ? null : Number(e.target.value);
                          setIntent((prev) => (prev ? { ...prev, eaveHeightM: v } : prev));
                        }}
                        className="w-full px-2.5 py-1 rounded-lg bg-raised border border-line-strong text-white font-mono tabular-nums text-xs focus:outline-none focus:border-cobalt"
                      />
                    </div>
                  </div>

                  {/* Summary Metrics Row */}
                  <div className="pt-2.5 border-t border-line grid grid-cols-3 gap-2 text-[11px]">
                    <div>
                      <div className="text-muted">Size</div>
                      <div className="font-mono tabular-nums text-white font-semibold">
                        {bodyBounds
                          ? `${bodyBounds.widthM.toFixed(2)}×${bodyBounds.heightM.toFixed(2)} m`
                          : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted">Area</div>
                      <div className="font-mono tabular-nums text-white font-semibold">
                        {netRoofAreaMetric
                          ? `${netRoofAreaMetric.valueM2.toFixed(1)} m²`
                          : activeBody?.areaM2
                            ? `${activeBody.areaM2.toFixed(1)} m²`
                            : '—'}
                      </div>
                    </div>
                    <div>
                      <div className="text-muted">Profile</div>
                      <div className="text-white font-semibold capitalize truncate">
                        {intent.profileFamily ? intent.profileFamily.replace('_', ' ') : 'Corrugate'}
                      </div>
                    </div>
                  </div>

                  {/* Confidence Breakdown */}
                  {intent.confidenceBreakdown && (
                    <div className="pt-2.5 border-t border-line space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-muted">Confidence Breakdown</span>
                        <span className="font-mono tabular-nums font-semibold text-white">
                          {Math.round(intent.confidenceBreakdown.overall * 100)}%
                        </span>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5 text-[10px] font-mono tabular-nums">
                        {(
                          [
                            ['Scale', intent.confidenceBreakdown.scale],
                            ['Loop', intent.confidenceBreakdown.outline],
                            ['Pitch', intent.confidenceBreakdown.pitch],
                            ['Wind', intent.confidenceBreakdown.windZone],
                            ['Skel', intent.confidenceBreakdown.skeleton]
                          ] as const
                        ).map(([lbl, val]) => (
                          <div
                            key={lbl}
                            className="px-1.5 py-1 rounded bg-raised border border-line text-center"
                          >
                            <div className="text-muted">{lbl}</div>
                            <div
                              className={
                                val >= 0.85
                                  ? 'text-success'
                                  : val >= 0.6
                                    ? 'text-warning'
                                    : 'text-danger'
                              }
                            >
                              {Math.round(val * 100)}%
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>

                {/* Perimeter Edges Inspector (Click to Reclassify + Edit Height) */}
                {activeBody && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between text-[11px] text-muted">
                      <span>Perimeter Edges (click to edit)</span>
                      <span className="font-mono tabular-nums">
                        {activeBody.edges.length} edges
                      </span>
                    </div>
                    <div className="max-h-44 overflow-y-auto divide-y divide-line/80 border border-line rounded-md bg-sunken">
                      {activeBody.edges.map((edge, idx) => {
                        const isSelected = selectedEdgeIdx === idx;
                        return (
                          <div
                            key={idx}
                            onClick={() => setSelectedEdgeIdx(idx)}
                            className={`px-3 py-1.5 flex items-center justify-between gap-2 text-xs cursor-pointer ${
                              isSelected ? 'bg-cobalt-tint/60' : 'hover:bg-raised/80'
                            }`}
                          >
                            <span className="text-ink-2 font-medium truncate">
                              {activeBody.edges.length === 4 ? EDGE_LABELS[idx] : `Edge ${idx + 1}`}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              <select
                                aria-label={`Edge ${idx + 1} type`}
                                value={edge.type}
                                onChange={(e) =>
                                  updateEdgeAt(idx, {
                                    type: e.target.value as TriageEdgeType
                                  })
                                }
                                onClick={(e) => e.stopPropagation()}
                                className="px-2 py-0.5 rounded bg-raised border border-line-strong text-white font-mono text-[11px] capitalize cursor-pointer"
                              >
                                {EDGE_TYPES.map((t) => (
                                  <option key={t} value={t}>
                                    {t}
                                  </option>
                                ))}
                              </select>
                              {edge.type === 'eave' && (
                                <input
                                  type="number"
                                  step="0.05"
                                  min={0.5}
                                  max={25}
                                  aria-label={`Edge ${idx + 1} eave height`}
                                  placeholder="m"
                                  value={edge.eaveHeightM ?? ''}
                                  onClick={(e) => e.stopPropagation()}
                                  onChange={(e) => {
                                    const num = Number(e.target.value);
                                    if (Number.isFinite(num) && num > 0) {
                                      updateEdgeAt(idx, { eaveHeightM: num });
                                    }
                                  }}
                                  className="w-16 px-1.5 py-0.5 rounded bg-raised border border-line-strong text-white font-mono tabular-nums text-[11px]"
                                />
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Flashing Hints & Openings Summary */}
                <div className="border border-line rounded-md bg-sunken p-3 space-y-2.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-muted">Openings &amp; Flashings</span>
                    <span className="font-mono tabular-nums text-ink-2">
                      {intent.openings.length} openings · {intent.flashingHints.length} hints
                    </span>
                  </div>
                  {intent.flashingHints.length > 0 && (
                    <div className="divide-y divide-line border border-line rounded-lg">
                      {intent.flashingHints.map((hint, idx) => (
                        <div
                          key={idx}
                          className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px]"
                        >
                          <span className="font-mono font-semibold text-white">
                            {hint.detail} · {hint.kind}
                          </span>
                          <span className="font-mono tabular-nums text-ink-2">
                            {hint.coverMm !== null ? `${hint.coverMm} mm` : 'n/a'} ·{' '}
                            {hint.ventedRidge === 'RV10P' ? 'RV10P' : 'Std'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {intent.openings.length > 0 && (
                    <div className="divide-y divide-line border border-line rounded-lg">
                      {intent.openings.map((op, idx) => (
                        <div
                          key={idx}
                          className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums"
                        >
                          <span className="uppercase text-cobalt">
                            {op.type}
                            {op.widthM && op.depthM ? ` (${op.widthM}×${op.depthM}m)` : ''}
                          </span>
                          <span className="text-ink-2">
                            ({op.center.x.toFixed(1)}, {op.center.y.toFixed(1)})
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
            </div>
          )}
        </div>

        {/* Printable check sheet (shown when printing) */}
        <div className="hidden print:block bg-surface text-ink p-6 space-y-4 border-t border-line">
          <h2 className="text-lg font-bold">Roof takeoff check sheet</h2>
          <div className="text-xs text-muted">
            Source: {sourceName ?? '—'} · Page {intent?.selectedPage ?? 1} of {intent?.pageCount ?? 1}
          </div>
          <div className="grid grid-cols-2 gap-4 text-xs">
            <div>
              <div className="font-semibold">Scale</div>
              <div className="font-mono">{intent?.scale ?? 'Not found'} ({intent?.scaleSource ?? '—'})</div>
            </div>
            <div>
              <div className="font-semibold">Pitch</div>
              <div className="font-mono">{activeBody?.pitchDeg ?? intent?.pitchDeg ?? '—'}°</div>
            </div>
            <div>
              <div className="font-semibold">Wind zone</div>
              <div className="font-mono">{intent?.windZone ?? 'M (default)'}</div>
            </div>
            <div>
              <div className="font-semibold">Net roof area</div>
              <div className="font-mono">
                {netRoofAreaMetric ? `${netRoofAreaMetric.valueM2.toFixed(1)} m²` : activeBody?.areaM2 ? `${activeBody.areaM2.toFixed(1)} m²` : '—'}
              </div>
            </div>
          </div>
          {intent?.bodies && intent.bodies.length > 0 && (
            <div>
              <div className="font-semibold text-xs mb-1">Roof parts (confidence mark)</div>
              <table className="w-full text-xs border border-line">
                <thead className="bg-sunken">
                  <tr>
                    <th className="text-left p-1.5">Part</th>
                    <th className="text-right p-1.5">Area (m²)</th>
                    <th className="text-right p-1.5">Confidence</th>
                  </tr>
                </thead>
                <tbody>
                  {intent.bodies.map((b, i) => (
                    <tr key={i} className="border-t border-line">
                      <td className="p-1.5">Body {i + 1}</td>
                      <td className="p-1.5 text-right font-mono">{b.areaM2 ? b.areaM2.toFixed(1) : '—'}</td>
                      <td className="p-1.5 text-right font-mono">
                        {intent.confidenceBreakdown ? `${Math.round(intent.confidenceBreakdown.overall * 100)}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {intent?.confidenceBreakdown && (
            <div className="text-xs">
              <div className="font-semibold mb-1">Confidence marks</div>
              <div className="font-mono">
                Scale {Math.round(intent.confidenceBreakdown.scale * 100)}% ·
                Outline {Math.round(intent.confidenceBreakdown.outline * 100)}% ·
                Pitch {Math.round(intent.confidenceBreakdown.pitch * 100)}% ·
                Wind {Math.round(intent.confidenceBreakdown.windZone * 100)}% ·
                Skeleton {Math.round(intent.confidenceBreakdown.skeleton * 100)}%
              </div>
            </div>
          )}
          {intent?.blockers && intent.blockers.length > 0 && (
            <div className="text-xs text-danger">
              <div className="font-semibold">Blockers</div>
              <ul className="list-disc list-inside">{intent.blockers.map((b) => <li key={b}>{b}</li>)}</ul>
            </div>
          )}
          {intent?.warnings && intent.warnings.length > 0 && (
            <div className="text-xs text-warning">
              <div className="font-semibold">Warnings</div>
              <ul className="list-disc list-inside">{intent.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-line bg-sunken/75 flex flex-wrap items-center justify-between gap-2.5">
          <div className="text-[11px] text-muted font-mono tabular-nums flex flex-wrap items-center gap-2">
            <span>
              {intent?.bodies.length
                ? `${intent.bodies.length} roof ${intent.bodies.length === 1 ? 'body' : 'bodies'} extracted`
                : 'Waiting for valid roof outline'}
            </span>
            {project?.driveFolderId && getGoogleDriveAccessToken() && intent?.bodies.length ? (
              <span className="text-cobalt">· PDF saves to project Drive</span>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => window.print()}
              className="px-4 py-2 rounded-lg bg-sunken hover:bg-slate-700 text-ink text-xs font-semibold cursor-pointer transition-colors flex items-center gap-1.5"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Print check sheet</span>
            </button>
            <button
              type="button"
              disabled={isImporting}
              onClick={onClose}
              className="px-4 py-2 rounded-lg bg-sunken hover:bg-slate-700 disabled:opacity-50 text-ink text-xs font-semibold cursor-pointer transition-colors"
            >
              Cancel
            </button>
            {canSoftFailPartial && (
              <button
                type="button"
                disabled={isImporting}
                onClick={() => void handleConfirm(false, true)}
                title="Import current perimeter into ExactRoofing manual editor with triage warnings attached"
                className="px-3.5 py-2 rounded-lg bg-warning-tint/60 hover:bg-amber-900/70 border border-warning/60 text-warning text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>{isImporting ? 'Importing...' : 'Import Best-Effort'}</span>
              </button>
            )}
            <button
              type="button"
              disabled={!canConfirm || isImporting}
              onClick={() => void handleConfirm(false)}
              className="px-4 py-2 rounded-lg bg-sunken hover:bg-slate-700 border border-emerald-600/60 disabled:border-line disabled:text-muted disabled:cursor-not-allowed text-success text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{isImporting ? 'Saving...' : 'Create roof model'}</span>
            </button>
            <button
              type="button"
              disabled={!canConfirm || isImporting}
              onClick={() => void handleConfirm(true)}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-sunken disabled:text-muted disabled:cursor-not-allowed text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer transition-colors whitespace-nowrap"
            >
              <Play className="w-3.5 h-3.5" />
              <span>{isImporting ? 'Importing...' : 'Create model & run takeoff'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
