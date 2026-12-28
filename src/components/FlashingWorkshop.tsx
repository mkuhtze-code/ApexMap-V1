import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  ClipboardList,
  Plus,
  Ruler,
  ShoppingCart,
  Pencil,
  X,
  Printer,
  Download,
  FolderUp,
  Layers,
  RotateCcw,
  MapPin,
  Search,
  FileText,
  FileCheck
} from 'lucide-react';
import { FlashingDesigner } from './FlashingDesigner';
import { FlashingDrawingSvg } from './FlashingDrawingSvg';
import {
  flashingDrawingCode,
  flashingDrawingPlaceholder,
  loadFlashingDrawingSignOffs,
  OPEN_FLASHING_DRAWINGS_EVENT,
  reviewFlashingDrawing,
  type FlashingDrawingSignOffMap
} from '../utils/flashingDrawings';
import { FlashingProfile, Project, FlashingGirthTier } from '../types/crm';
import { RoofFlashingAssignment } from '../types/exactRoofing';
import {
  DEFAULT_ARCHITECTURAL_PROFILES,
  calculateFlashingEngineering,
  FlashingCalculationSummary,
  classifyGirthTier,
  computeUnfoldedBlankLayout,
  resolveMaterialKeyFromName,
  validateFlashingManufacturability
} from '../utils/sheetMetalGeometry';
import {
  canonicalizeProfileForSave,
  getSegmentEndWidthMm,
  getSegmentStartWidthMm,
  isSegmentTapered,
  normalizePaintSide
} from '../utils/flashingKinematics';
import {
  exportFlashingCutListCsv,
  exportFlashingCutListJson,
  summarizeWorkshopOrderRollup
} from '../utils/exactRoofingFlashingBridge';
import { generateFlashingShopPackPdf } from '../utils/flashingShopPackPdf';
import { getGoogleDriveAccessToken } from '../lib/googleAuth';
import { uploadJobFile } from '../lib/googleDrive';
import { logProjectEvent } from '../lib/projectsRepository';
import { writeMaterialOrder } from '../utils/orderWriter';
import { usePriceBookRuntime } from '../hooks/usePriceBookGate';
import {
  checkOrderLinesPriceBook,
  getPriceBookRevision,
  priceBookBlockedMessage
} from '../utils/priceBookGate';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { loadSharedFlashingDrawingSignOffs } from '../lib/flashingDrawingSignOffs';
import { useCompanySettings } from '../hooks/useCompanySettings';
import { Button } from '../ui/primitives';
import { resolveBusinessDocumentBrand } from '../lib/businessDetails';

type WorkshopView = 'library' | 'orders';

export interface FlashingOrderLine {
  id: string;
  projectId?: string;
  projectName?: string;
  profileId: string;
  profileName: string;
  quantity: number;
  pieceLengthLm: number;
  totalLinearMetres: number;
  girthTier?: FlashingGirthTier;
  developedBlankWidthMm?: number;
  notes?: string;
  createdAt: string;
  status: 'Draft' | 'Ready for production';
}

interface Props {
  view: WorkshopView;
  onChangeView: (view: WorkshopView) => void;
  projects: Project[];
  activeMemberName: string;
  project?: Project;
  theme?: 'light' | 'dark';
  roofAssignments?: RoofFlashingAssignment[];
  initialProfileId?: string | null;
  onClose?: () => void;
  onPushToQuote?: (order: FlashingOrderLine) => void;
  onUpdateProject?: (project: Project) => void;
}

const LIBRARY_STORAGE_KEY = 'archtech_flashing_library';
const ORDER_STORAGE_KEY = 'archtech_flashing_orders';

function readStoredArray<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function makeId(prefix: string) {
  return prefix + '-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8);
}

function developedLength(profile: FlashingProfile) {
  return profile.developedLengthMm || profile.segments.reduce((sum, segment) => sum + segment.lengthMm, 0);
}

function profilePreviewPoints(profile: FlashingProfile) {
  let points: { x: number; y: number }[];
  if (profile.geometryPointsMm?.length === profile.segments.length + 1) {
    points = profile.geometryPointsMm.slice(0, 15).map((point) => ({ x: point.x, y: -point.y }));
  } else {
    points = [{ x: 8, y: 44 }];
    let heading = 0;
    let x = 8;
    let y = 44;
    const segments = profile.segments.slice(0, 14);
    segments.forEach((segment, index) => {
      const length = Math.max(8, segment.lengthMm || 8);
      const scale = 145 / Math.max(1, segments.reduce((sum, item) => sum + Math.max(8, item.lengthMm || 8), 0));
      x += Math.cos(heading * Math.PI / 180) * length * scale;
      y -= Math.sin(heading * Math.PI / 180) * length * scale;
      points.push({ x, y });
      if (index < segments.length - 1) {
        const bend = Math.max(0, Math.min(180, 180 - (segment.angleDeg || 90)));
        heading += bend * (segment.turnDirection || 1);
      }
    });
  }
  const minX = Math.min(...points.map((point) => point.x));
  const maxX = Math.max(...points.map((point) => point.x));
  const minY = Math.min(...points.map((point) => point.y));
  const maxY = Math.max(...points.map((point) => point.y));
  const width = Math.max(1, maxX - minX);
  const height = Math.max(1, maxY - minY);
  const scale = Math.min(210 / width, 66 / height);
  const offsetX = (240 - width * scale) / 2;
  const offsetY = (90 - height * scale) / 2;
  return points.map((point) => `${(offsetX + (point.x - minX) * scale).toFixed(1)},${(offsetY + (point.y - minY) * scale).toFixed(1)}`).join(' ');
}

export function ProfileThumbnail({
  profile,
  large = false,
  dark = false
}: {
  profile: FlashingProfile;
  large?: boolean;
  dark?: boolean;
}) {
  return (
    <div
      className={`flex items-center justify-center rounded-lg border ${
        dark
          ? 'border-line bg-paper'
          : 'border-line bg-raised'
      } ${large ? 'h-28' : 'h-20'}`}
    >
      <svg viewBox="0 0 240 90" role="img" aria-label={`Cross-section drawing of ${profile.name}`} className="h-full w-full max-w-[280px] overflow-visible">
        <polyline
          points={profilePreviewPoints(profile)}
          fill="none"
          stroke={dark ? '#38bdf8' : '#0284c7'}
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
        />
        <circle cx="120" cy="45" r="2.5" fill={dark ? '#94a3b8' : '#0f172a'} opacity="0.45" />
      </svg>
    </div>
  );
}

export const FlashingWorkshop: React.FC<Props> = ({ 
  view, 
  onChangeView, 
  projects, 
  activeMemberName, 
  project, 
  theme = 'light',
  roofAssignments = [],
  initialProfileId: propInitialProfileId = null,
  onClose,
  onPushToQuote,
  onUpdateProject
}) => {
  const { supabaseUser, profile: authProfile } = useAuth();
  const companySettings = useCompanySettings();
  const priceBookRuntime = usePriceBookRuntime();
  const brand = useMemo(() => resolveBusinessDocumentBrand(companySettings), [companySettings]);
  const [library, setLibrary] = useState<FlashingProfile[]>(() => {
    const stored = readStoredArray<FlashingProfile>(LIBRARY_STORAGE_KEY);
    if (stored.length === 0) return DEFAULT_ARCHITECTURAL_PROFILES;
    const byId = new Map<string, FlashingProfile>();
    stored.forEach((p) => byId.set(p.id, p));
    DEFAULT_ARCHITECTURAL_PROFILES.forEach((def) => {
      if (!byId.has(def.id)) byId.set(def.id, def);
    });
    return Array.from(byId.values());
  });

  const [orders, setOrders] = useState<FlashingOrderLine[]>(() => readStoredArray<FlashingOrderLine>(ORDER_STORAGE_KEY));
  const [designerOpen, setDesignerOpen] = useState(false);
  const [drawingSignOffs, setDrawingSignOffs] = useState<FlashingDrawingSignOffMap>(() =>
    loadFlashingDrawingSignOffs()
  );
  const [drawingTableAvailable, setDrawingTableAvailable] = useState<boolean>(true);
  const [workingProfiles, setWorkingProfiles] = useState<FlashingProfile[]>([]);
  const [initialProfileId, setInitialProfileId] = useState<string | null>(null);
  const [designerInstance, setDesignerInstance] = useState(0);

  // Library filtering state
  const [libraryScope, setLibraryScope] = useState<'all' | 'job' | 'company'>('all');
  const [librarySearch, setLibrarySearch] = useState('');
  const [libraryCategory, setLibraryCategory] = useState<string>('all');

  // Order creation & export state
  const [orderProfileId, setOrderProfileId] = useState('');
  const [quantity, setQuantity] = useState('4');
  const [pieceLengthLm, setPieceLengthLm] = useState('3.0');
  const [orderNotes, setOrderNotes] = useState('');
  const [orderMessage, setOrderMessage] = useState('');
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isSavingPdfToDrive, setIsSavingPdfToDrive] = useState(false);

  // Workshop Cut Sheet Modal State
  const [cutSheetModalProfile, setCutSheetModalProfile] = useState<{
    profile: FlashingProfile;
    pieceCount: number;
    pieceLengthLm: number;
    orderNotes?: string;
  } | null>(null);

  useEffect(() => {
    localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(library));
  }, [library]);

  useEffect(() => {
    localStorage.setItem(ORDER_STORAGE_KEY, JSON.stringify(orders));
  }, [orders]);

  useEffect(() => {
    let cancelled = false;
    const refreshSignOffs = () => {
      void loadSharedFlashingDrawingSignOffs(supabase).then((result) => {
        if (cancelled) return;
        setDrawingSignOffs(result.signOffs);
        setDrawingTableAvailable(result.tableAvailable);
      });
    };
    refreshSignOffs();
    window.addEventListener('focus', refreshSignOffs);
    window.addEventListener('storage', refreshSignOffs);
    return () => {
      cancelled = true;
      window.removeEventListener('focus', refreshSignOffs);
      window.removeEventListener('storage', refreshSignOffs);
    };
  }, []);

  const baseProject = project || projects[0];
  const visibleOrders = project ? orders.filter((line) => line.projectId === project.id) : orders;

  const jobProfileIds = useMemo(() => {
    const ids = new Set<string>();
    (project?.flashingProfiles || []).forEach((p) => ids.add(p.id));
    roofAssignments.forEach((a) => ids.add(a.profileId));
    visibleOrders.forEach((o) => ids.add(o.profileId));
    return ids;
  }, [project?.flashingProfiles, roofAssignments, visibleOrders]);

  const mergedLibrary = useMemo(() => {
    const map = new Map<string, FlashingProfile>();
    (project?.flashingProfiles || []).forEach((p) =>
      map.set(p.id, { ...p, libraryScope: p.libraryScope || 'job' })
    );
    library.forEach((p) => {
      if (!map.has(p.id)) {
        map.set(p.id, { ...p, libraryScope: p.libraryScope || 'company' });
      }
    });
    return Array.from(map.values());
  }, [project?.flashingProfiles, library]);

  const libraryCategories = useMemo(() => {
    const cats = new Set<string>();
    mergedLibrary.forEach((p) => {
      if (p.category) cats.add(p.category);
    });
    return Array.from(cats).sort();
  }, [mergedLibrary]);

  const filteredLibrary = useMemo(() => {
    return mergedLibrary.filter((p) => {
      const isJobScoped = p.libraryScope === 'job' || jobProfileIds.has(p.id);
      if (libraryScope === 'job' && !isJobScoped) return false;
      if (libraryScope === 'company' && p.libraryScope === 'job' && !(p.id || '').startsWith('preset-')) return false;
      if (libraryCategory !== 'all' && (p.category || '') !== libraryCategory) return false;
      if (librarySearch.trim()) {
        const q = librarySearch.trim().toLowerCase();
        const match =
          p.name.toLowerCase().includes(q) ||
          (p.category || '').toLowerCase().includes(q) ||
          (p.girthTier || '').toLowerCase().includes(q) ||
          (p.tags || []).some((t) => t.toLowerCase().includes(q));
        if (!match) return false;
      }
      return true;
    });
  }, [mergedLibrary, jobProfileIds, libraryScope, libraryCategory, librarySearch]);

  const orderRollup = useMemo(
    () => summarizeWorkshopOrderRollup(visibleOrders, mergedLibrary),
    [visibleOrders, mergedLibrary]
  );

  useEffect(() => {
    if (
      propInitialProfileId &&
      mergedLibrary.some((profile) => profile.id === propInitialProfileId)
    ) {
      setOrderProfileId(propInitialProfileId);
      setInitialProfileId(propInitialProfileId);
    }
  }, [propInitialProfileId, mergedLibrary]);

  useEffect(() => {
    if (!orderProfileId && mergedLibrary.length > 0) setOrderProfileId(mergedLibrary[0].id);
    if (orderProfileId && !mergedLibrary.some((profile) => profile.id === orderProfileId)) {
      setOrderProfileId(mergedLibrary[0]?.id || '');
    }
  }, [mergedLibrary, orderProfileId]);

  const designerProject = useMemo(() => ({
    ...(baseProject || {}),
    projectNumber: baseProject?.projectNumber || 'ARCH-2026-041',
    material: baseProject?.material || 'Kiwicolour® Vitor+ PVDF (The Roofing Store)',
    colorName: baseProject?.colorName || 'FlaxPod',
    flashingProfiles: workingProfiles
  } as Project), [baseProject, workingProfiles]);

  const openBlankDesigner = () => {
    setWorkingProfiles([]);
    setInitialProfileId(null);
    setDesignerInstance((value) => value + 1);
    setDesignerOpen(true);
  };

  const openLibraryProfile = (profile: FlashingProfile) => {
    setWorkingProfiles([{ ...profile, segments: profile.segments.map((segment) => ({ ...segment })) }]);
    setInitialProfileId(profile.id);
    setDesignerInstance((value) => value + 1);
    setDesignerOpen(true);
  };

  const saveToLibrary = (profile: FlashingProfile) => {
    const name = profile.name.trim();
    if (!name || library.some((item) => item.name.trim().toLowerCase() === name.toLowerCase())) return 'duplicate';
    const nextLibrary = [profile, ...library];
    try {
      localStorage.setItem(LIBRARY_STORAGE_KEY, JSON.stringify(nextLibrary));
    } catch (error) {
      console.error('Unable to persist flashing library to browser storage.', error);
      return 'storage-error';
    }
    setLibrary(nextLibrary);
    return 'saved';
  };

  const handleResetToStandards = () => {
    setLibrary(DEFAULT_ARCHITECTURAL_PROFILES);
    setOrderMessage(`Reset company standards library to ${DEFAULT_ARCHITECTURAL_PROFILES.length} pre-engineered NZBC E2/AS1 profiles.`);
  };

  const addOrderLine = (event: React.FormEvent) => {
    event.preventDefault();
    const profile = library.find((item) => item.id === orderProfileId);
    const count = Number(quantity);
    const length = Number(pieceLengthLm);

    if (!profile || !Number.isFinite(count) || count < 1 || !Number.isInteger(count) || !Number.isFinite(length) || length <= 0) {
      setOrderMessage('Choose a profile, whole-piece quantity, and length greater than zero.');
      return;
    }

    const legs = profile.segments.map((s) => ({
      id: s.id,
      lengthMm: getSegmentStartWidthMm(s),
      endLengthMm: s.endLengthMm,
      taper: s.taper ?? null,
      interiorAngleDeg: s.angleDeg,
      turnDirection: s.turnDirection,
      kind: (s.kind === 'hem' ? 'open_hem' : s.kind) as any,
      hemGapMm: s.hemGapMm
    }));
    const matKey = profile.materialKey || resolveMaterialKeyFromName(profile.material, profile.thicknessMm);
    const eng = calculateFlashingEngineering(legs, matKey, length, count, {
      paintSide: normalizePaintSide(profile.paintSide),
      endTreatments: profile.endTreatments
    });

    const line: FlashingOrderLine = {
      id: makeId('fl-order'),
      projectId: project?.id || baseProject?.id,
      projectName: project?.title || baseProject?.title,
      profileId: profile.id,
      profileName: profile.name,
      quantity: count,
      pieceLengthLm: length,
      totalLinearMetres: Math.round(count * length * 100) / 100,
      girthTier: eng.girthTier,
      developedBlankWidthMm: eng.developedBlankWidthMm,
      notes: orderNotes.trim() || undefined,
      createdAt: new Date().toISOString(),
      status: 'Ready for production'
    };

    setOrders((previous) => [line, ...previous]);
    setQuantity('4');
    setPieceLengthLm('3.0');
    setOrderNotes('');
    setOrderMessage(`Added ${line.totalLinearMetres} m of ${profile.name} (${eng.girthTier}) to production order.`);
  };

  const removeOrderLine = (id: string) => setOrders((previous) => previous.filter((line) => line.id !== id));

  const handleImportPlanPins = () => {
    const pins = project?.flashingPins || [];
    if (!pins.length) return;
    const newLines: FlashingOrderLine[] = pins.map((pin) => {
      const matchingProfile = library.find(p => p.id === pin.profileId) || library[0];
      const count = pin.quantity || Math.max(1, Math.ceil(pin.lengthLm / 3.0));
      const pieceLen = Math.round((pin.lengthLm / count) * 10) / 10 || 3.0;
      const legs = matchingProfile.segments.map((s) => ({
        id: s.id,
        lengthMm: getSegmentStartWidthMm(s),
        endLengthMm: s.endLengthMm,
        taper: s.taper ?? null,
        interiorAngleDeg: s.angleDeg,
        turnDirection: s.turnDirection,
        kind: (s.kind === 'hem' ? 'open_hem' : s.kind) as any,
        hemGapMm: s.hemGapMm
      }));
      const eng = calculateFlashingEngineering(legs, 'vitor_055', pieceLen, count);
      return {
        id: makeId('fl-order-pin'),
        projectId: project?.id || baseProject?.id,
        projectName: project?.title || baseProject?.title,
        profileId: matchingProfile.id,
        profileName: matchingProfile.name,
        quantity: count,
        pieceLengthLm: pieceLen,
        totalLinearMetres: Math.round(pin.lengthLm * 100) / 100,
        girthTier: pin.girthTier || eng.girthTier,
        developedBlankWidthMm: eng.developedBlankWidthMm,
        notes: `Imported from Drawing Pin: ${pin.label} (${pin.lengthLm} lm)`,
        createdAt: new Date().toISOString(),
        status: 'Ready for production'
      };
    });
    setOrders((prev) => [...newLines, ...prev]);
    setOrderMessage(`Imported ${newLines.length} flashing pins from architectural drawing!`);
  };

  const handlePushOrdersToJob = () => {
    if (!visibleOrders.length) return;
    const targetProj = project || baseProject;
    if (!targetProj) return;

    const items = visibleOrders.map((ord, idx) => ({
      id: `fl-item-${idx + 1}-${Date.now()}`,
      itemDescription: `${ord.profileName} (${ord.girthTier}) · ${ord.pieceLengthLm} m sticks · ${ord.notes || 'Cut to measure'}`,
      category: 'Flashings',
      quantity: ord.quantity,
      unit: '3.0 m sticks',
      urgencyReason: 'Workshop batch order'
    }));

    const priceBookGate = checkOrderLinesPriceBook(
      items,
      priceBookRuntime.catalogue,
      priceBookRuntime
    );
    if (!priceBookGate.ok) {
      setOrderMessage(priceBookBlockedMessage(priceBookGate));
      return;
    }
    const result = writeMaterialOrder(targetProj, {
      orderedBy: activeMemberName || 'Workshop Lead',
      supplier: 'The Roofing Store (Highbrook)',
      urgency: 'Standard Delivery',
      deliveryEtaOverride: '2 business days',
      deliverySiteAddress: targetProj.siteAddress,
      manualLines: items,
      manualReason: `Workshop batch order (${visibleOrders.length} flashing line${
        visibleOrders.length === 1 ? '' : 's'
      })`
    });
    if (!result.ok || !result.order) {
      const primary = result.issues[0];
      setOrderMessage(
        `Order blocked: ${primary?.message || 'resolve take-off blockers or stale counts first.'}`
      );
      return;
    }
    const newOrder = {
      ...result.order,
      orderNumber: `FL-WS-${Math.floor(1000 + Math.random() * 9000)}`,
      priceBookRevision: getPriceBookRevision(priceBookRuntime.catalogue)
    };

    if (onUpdateProject) {
      onUpdateProject({
        ...targetProj,
        materialOrders: [newOrder, ...(targetProj.materialOrders || [])]
      });
      setOrderMessage(`Pushed ${visibleOrders.length} flashing lines to Job Orders (#${newOrder.orderNumber})!`);
    } else {
      setOrderMessage(`Packaged ${visibleOrders.length} flashing lines as Job Material Order #${newOrder.orderNumber}!`);
    }
  };

  const buildWorkshopPackPayload = (signOffsOverride?: FlashingDrawingSignOffMap) => {
    const targetProj = project || baseProject;
    return {
      targetProj,
      params: {
        projectNumber: targetProj?.projectNumber,
        projectTitle: targetProj?.title,
        clientName: targetProj?.clientName,
        siteAddress: targetProj?.siteAddress,
        generatedBy: authProfile?.full_name || activeMemberName,
        brand,
        drawingSignOffs: signOffsOverride || drawingSignOffs,
        profiles: mergedLibrary,
        lines: visibleOrders.map((o) => {
          const prof = mergedLibrary.find((p) => p.id === o.profileId);
          return {
            profileId: o.profileId,
            profileName: o.profileName,
            colorName: prof?.colorName || targetProj?.colorName || 'FlaxPod',
            material: prof?.material || targetProj?.material || '0.55mm ColorCote Vitor+',
            quantity: o.quantity,
            pieceLengthLm: o.pieceLengthLm,
            totalLinearMetres: o.totalLinearMetres,
            girthTier: o.girthTier,
            developedBlankWidthMm: o.developedBlankWidthMm,
            notes: o.notes,
            leftEndTreatment: prof?.endTreatments?.left?.type,
            rightEndTreatment: prof?.endTreatments?.right?.type
          };
        })
      }
    };
  };

  const triggerDownloadText = (content: string, filename: string, mime: string) => {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const recordShopExportEvent = async (
    projectId: string | undefined,
    format: 'pdf' | 'csv' | 'json' | 'pdf+json',
    filename: string,
    savedToDrive: boolean,
    fileId?: string
  ) => {
    if (!projectId) return;
    await logProjectEvent({
      projectId,
      actorId: supabaseUser?.id || authProfile?.id,
      actorName: authProfile?.full_name || activeMemberName,
      type: 'order_pack_exported',
      title: `Exported Flashing Shop Pack (${format.toUpperCase()})`,
      relatedFileId: fileId ?? null,
      details: {
        filename,
        format,
        line_count: visibleOrders.length,
        total_lm: +visibleOrders.reduce((s, o) => s + o.totalLinearMetres, 0).toFixed(2),
        saved_to_drive: savedToDrive
      }
    });
  };

  const handleDownloadShopPackPdf = async () => {
    if (visibleOrders.length === 0 || isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      const shared = await loadSharedFlashingDrawingSignOffs(supabase);
      setDrawingSignOffs(shared.signOffs);
      setDrawingTableAvailable(shared.tableAvailable);
      const { targetProj, params } = buildWorkshopPackPayload(shared.signOffs);
      const pdfBytes = await generateFlashingShopPackPdf(params);
      const filename = `${(targetProj?.projectNumber || 'APEX').replace(/\s+/g, '_')}_Flashing_Shop_Pack.pdf`;
      const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      await recordShopExportEvent(targetProj?.id, 'pdf', filename, false);
      setOrderMessage('Downloaded multi-page Flashing Shop Fabrication Pack PDF.');
    } catch (err) {
      setOrderMessage(err instanceof Error ? err.message : 'Unable to generate Shop Pack PDF.');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleDownloadCutListCsv = async () => {
    if (visibleOrders.length === 0) return;
    const { targetProj, params } = buildWorkshopPackPayload();
    const csv = exportFlashingCutListCsv(params);
    const filename = `${(targetProj?.projectNumber || 'APEX').replace(/\s+/g, '_')}_Flashing_CutList_${new Date().toISOString().slice(0, 10)}.csv`;
    triggerDownloadText(csv, filename, 'text/csv;charset=utf-8;');
    await recordShopExportEvent(targetProj?.id, 'csv', filename, false);
    setOrderMessage(`Exported Fabricator Cut-List CSV (${filename}).`);
  };

  const handleDownloadCutListJson = async () => {
    if (visibleOrders.length === 0) return;
    const { targetProj, params } = buildWorkshopPackPayload();
    const json = exportFlashingCutListJson(params);
    const filename = `${(targetProj?.projectNumber || 'APEX').replace(/\s+/g, '_')}_Flashing_CNC_CutList_${new Date().toISOString().slice(0, 10)}.json`;
    triggerDownloadText(json, filename, 'application/json;charset=utf-8;');
    await recordShopExportEvent(targetProj?.id, 'json', filename, false);
    setOrderMessage(`Exported structured CNC Cut-List JSON (${filename}).`);
  };

  const handleSaveShopPackToDrive = async () => {
    const targetProj = project || baseProject;
    if (!targetProj?.driveFolderId || visibleOrders.length === 0 || isSavingPdfToDrive) return;
    const token = getGoogleDriveAccessToken();
    if (!token) {
      setOrderMessage('Sign in to Google Drive on the project Files panel to save PDF directly to the job folder.');
      return;
    }
    setIsSavingPdfToDrive(true);
    try {
      const shared = await loadSharedFlashingDrawingSignOffs(supabase);
      setDrawingSignOffs(shared.signOffs);
      setDrawingTableAvailable(shared.tableAvailable);
      const { params } = buildWorkshopPackPayload(shared.signOffs);
      const dateStamp = new Date().toISOString().slice(0, 10);
      const prefix = (targetProj.projectNumber || 'APEX').replace(/\s+/g, '_');

      const pdfBytes = await generateFlashingShopPackPdf(params);
      const pdfName = `${prefix}_Flashing_Shop_Pack_${dateStamp}.pdf`;
      const pdfFile = new File([new Uint8Array(pdfBytes)], pdfName, { type: 'application/pdf' });
      const uploadedPdf = await uploadJobFile(targetProj.driveFolderId, pdfFile);

      const jsonStr = exportFlashingCutListJson(params);
      const jsonName = `${prefix}_Flashing_CNC_CutList_${dateStamp}.json`;
      const jsonFile = new File([jsonStr], jsonName, { type: 'application/json' });
      await uploadJobFile(targetProj.driveFolderId, jsonFile);

      await recordShopExportEvent(targetProj.id, 'pdf+json', pdfName, true, uploadedPdf.id);
      setOrderMessage(`Saved ${pdfName} and ${jsonName} to job Google Drive folder.`);
    } catch (err) {
      setOrderMessage(err instanceof Error ? err.message : 'Unable to upload Shop Pack to Google Drive.');
    } finally {
      setIsSavingPdfToDrive(false);
    }
  };

  const handleDownloadSingleCutSheetPdf = async () => {
    if (!cutSheetModalProfile || isExportingPdf) return;
    setIsExportingPdf(true);
    try {
      const targetProj = project || baseProject;
      const { profile, pieceCount, pieceLengthLm, orderNotes: sheetNotes } = cutSheetModalProfile;
      const shared = await loadSharedFlashingDrawingSignOffs(supabase);
      setDrawingSignOffs(shared.signOffs);
      setDrawingTableAvailable(shared.tableAvailable);
      const pdfBytes = await generateFlashingShopPackPdf({
        projectNumber: targetProj?.projectNumber,
        projectTitle: targetProj?.title,
        clientName: targetProj?.clientName,
        siteAddress: targetProj?.siteAddress,
        generatedBy: activeMemberName,
        drawingSignOffs: shared.signOffs,
        profiles: [profile],
        lines: [
          {
            profileId: profile.id,
            profileName: profile.name,
            colorName: profile.colorName || targetProj?.colorName || 'FlaxPod',
            material: profile.material || targetProj?.material || '0.55mm ColorCote Vitor+',
            quantity: pieceCount,
            pieceLengthLm,
            totalLinearMetres: +(pieceCount * pieceLengthLm).toFixed(2),
            girthTier: cutSheetEngineering?.girthTier,
            developedBlankWidthMm: cutSheetEngineering?.developedBlankWidthMm,
            notes: sheetNotes,
            leftEndTreatment: profile.endTreatments?.left?.type,
            rightEndTreatment: profile.endTreatments?.right?.type
          }
        ]
      });
      const blob = new Blob([new Uint8Array(pdfBytes)], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${profile.name.replace(/\s+/g, '_')}_Cut_Sheet.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setIsExportingPdf(false);
    }
  };

  const cutSheetUnfolded = useMemo(() => {
    if (!cutSheetModalProfile) return null;
    const { profile, pieceLengthLm } = cutSheetModalProfile;
    const matKey = profile.materialKey || resolveMaterialKeyFromName(profile.material, profile.thicknessMm);
    const legs = profile.segments.map((s) => ({
      id: s.id,
      lengthMm: getSegmentStartWidthMm(s),
      endLengthMm: s.endLengthMm,
      taper: s.taper ?? null,
      interiorAngleDeg: s.angleDeg,
      turnDirection: s.turnDirection,
      kind: (s.kind === 'hem' ? 'open_hem' : s.kind) as any,
      hemGapMm: s.hemGapMm
    }));
    return computeUnfoldedBlankLayout(
      legs,
      matKey,
      normalizePaintSide(profile.paintSide),
      Math.round(pieceLengthLm * 1000),
      profile.endTreatments
    );
  }, [cutSheetModalProfile]);

  const cutSheetValidation = useMemo(() => {
    if (!cutSheetModalProfile) return null;
    const { profile, pieceLengthLm } = cutSheetModalProfile;
    const matKey = profile.materialKey || resolveMaterialKeyFromName(profile.material, profile.thicknessMm);
    const legs = profile.segments.map((s) => ({
      id: s.id,
      lengthMm: getSegmentStartWidthMm(s),
      endLengthMm: s.endLengthMm,
      taper: s.taper ?? null,
      interiorAngleDeg: s.angleDeg,
      turnDirection: s.turnDirection,
      kind: (s.kind === 'hem' ? 'open_hem' : s.kind) as any,
      hemGapMm: s.hemGapMm
    }));
    return validateFlashingManufacturability(legs, matKey, pieceLengthLm);
  }, [cutSheetModalProfile]);

  // Compute engineering for cut sheet modal
  const cutSheetEngineering: FlashingCalculationSummary | null = useMemo(() => {
    if (!cutSheetModalProfile) return null;
    const { profile, pieceCount, pieceLengthLm } = cutSheetModalProfile;
    const matKey = profile.materialKey || resolveMaterialKeyFromName(profile.material, profile.thicknessMm);
    const legs = profile.segments.map((s) => ({
      id: s.id,
      lengthMm: getSegmentStartWidthMm(s),
      endLengthMm: s.endLengthMm,
      taper: s.taper ?? null,
      interiorAngleDeg: s.angleDeg,
      turnDirection: s.turnDirection,
      kind: (s.kind === 'hem' ? 'open_hem' : s.kind) as any,
      hemGapMm: s.hemGapMm
    }));
    return calculateFlashingEngineering(legs, matKey, pieceLengthLm, pieceCount, {
      paintSide: normalizePaintSide(profile.paintSide),
      endTreatments: profile.endTreatments
    });
  }, [cutSheetModalProfile]);

  const isDark = theme === 'dark' ? false : false;

  const handleQuickOrderProfile = (profile: FlashingProfile) => {
    setOrderProfileId(profile.id);
    setQuantity('4');
    setPieceLengthLm('3.0');
    setOrderNotes(`Standard run · ${profile.name}`);
    onChangeView('orders');
    setOrderMessage(`Ready to order "${profile.name}" — adjust qty/length below and tap Add to Order.`);
  };

  const handleImportRoofAssignments = () => {
    if (!roofAssignments.length) return;
    const newLines: FlashingOrderLine[] = roofAssignments.map((a) => ({
      id: makeId('fl-roof'),
      projectId: project?.id || baseProject?.id,
      projectName: project?.title || baseProject?.title,
      profileId: a.profileId,
      profileName: a.profileName,
      quantity: a.quantity,
      pieceLengthLm: a.pieceLengthLm,
      totalLinearMetres: Math.round(a.totalLinearMetres * 100) / 100,
      girthTier: (a.girthTier as FlashingGirthTier | undefined) ?? (a.developedBlankWidthMm ? classifyGirthTier(a.developedBlankWidthMm) : undefined),
      developedBlankWidthMm: a.developedBlankWidthMm,
      notes: `${a.lineLabel} (${a.trueSlopeLengthM.toFixed(2)} m sloped)${a.notes ? ` · ${a.notes}` : ''}`,
      createdAt: new Date().toISOString(),
      status: 'Ready for production'
    }));
    setOrders((prev) => [...newLines, ...prev]);
    onChangeView('orders');
    setOrderMessage(`Imported ${newLines.length} assigned roof lines into production orders.`);
  };

  const handleAddOrderFromDesigner = (
    rawProfile: FlashingProfile,
    qty: number,
    pieceLenLm: number,
    notes?: string
  ) => {
    const profile = canonicalizeProfileForSave(rawProfile);
    setLibrary((previous) => {
      const idx = previous.findIndex(
        (item) =>
          item.id === profile.id ||
          item.name.trim().toLowerCase() === profile.name.trim().toLowerCase()
      );
      if (idx >= 0) {
        const next = [...previous];
        next[idx] = profile;
        return next;
      }
      return [profile, ...previous];
    });

    const legs = profile.segments.map((s) => ({
      id: s.id,
      lengthMm: getSegmentStartWidthMm(s),
      endLengthMm: s.endLengthMm,
      taper: s.taper ?? null,
      interiorAngleDeg: s.angleDeg,
      turnDirection: s.turnDirection,
      kind: (s.kind === 'hem' ? 'open_hem' : s.kind) as any,
      hemGapMm: s.hemGapMm
    }));
    const matKey = profile.materialKey || resolveMaterialKeyFromName(profile.material, profile.thicknessMm);
    const eng = calculateFlashingEngineering(legs, matKey, pieceLenLm, qty, {
      paintSide: normalizePaintSide(profile.paintSide),
      endTreatments: profile.endTreatments
    });

    const newLine: FlashingOrderLine = {
      id: makeId('fl-order'),
      projectId: project?.id || baseProject?.id,
      projectName: project?.title || baseProject?.title,
      profileId: profile.id,
      profileName: profile.name,
      quantity: qty,
      pieceLengthLm: pieceLenLm,
      totalLinearMetres: Math.round(qty * pieceLenLm * 100) / 100,
      girthTier: eng.girthTier,
      developedBlankWidthMm: eng.developedBlankWidthMm,
      notes: notes?.trim() || undefined,
      createdAt: new Date().toISOString(),
      status: 'Ready for production'
    };

    setOrders((previous) => [newLine, ...previous]);
    setOrderProfileId(profile.id);
    setDesignerOpen(false);
    onChangeView('orders');
    setOrderMessage(`Added ${newLine.totalLinearMetres} m of ${profile.name} (${eng.girthTier}) to production order.`);
  };

  if (designerOpen) {
    return (
      <FlashingDesigner
        key={designerInstance}
        project={designerProject}
        activeMemberName={activeMemberName}
        onUpdateProject={(updated) => setWorkingProfiles(updated.flashingProfiles || [])}
        onClose={() => setDesignerOpen(false)}
        initialProfileId={initialProfileId}
        onSaveToLibrary={saveToLibrary}
        onAddOrderLine={handleAddOrderFromDesigner}
      />
    );
  }

  return (
    <div
      className="space-y-4 pb-6 font-sans"
      data-testid={view === 'orders' ? 'flashing-orders' : 'flashing-library'}
    >
      {/* Section heading and actions */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <div className={`flex flex-wrap items-center justify-between gap-2 text-xs font-bold tracking-wide ${isDark ? 'text-cobalt' : 'text-cobalt'}`}>
            <div className="flex items-center gap-2 min-w-0">
              <Ruler className="h-4 w-4 shrink-0" />
              <span>Flashing Workshop</span>
              {project && (
                <>
                  <span className={isDark ? 'text-muted' : 'text-ink-2'} aria-hidden="true">·</span>
                  <span className={`truncate font-semibold ${isDark ? 'text-ink-2' : 'text-muted'}`}>
                    {project.projectNumber} · {project.title}
                  </span>
                </>
              )}
            </div>
          </div>
          <h2 className={`mt-1 text-lg sm:text-xl font-bold tracking-tight ${isDark ? 'text-ink' : 'text-ink'}`}>
            {view === 'library' ? 'Profile Library & Custom CAD' : 'Fabrication & Production Orders'}
          </h2>
          <p data-testid="flashing-workshop-purpose" className="mt-0.5 max-w-2xl text-xs leading-snug text-muted">
            {view === 'library'
              ? 'Flashing library. Shows every profile with its blank width, bends and girth. Next: open a profile to draw it, print its cut sheet, or place an order.'
              : 'Production orders. Shows queued flashing runs, cut lists and shop packs. Next: check the lines, then export the cut list or shop pack.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onClose && (
            <Button variant="secondary" size="sm" onClick={onClose} className="min-h-[44px] md:min-h-10">
              <X className="h-3.5 w-3.5" /> Back
            </Button>
          )}
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              window.dispatchEvent(new CustomEvent(OPEN_FLASHING_DRAWINGS_EVENT))
            }
            className="min-h-[44px] md:min-h-10"
            title="Review and sign off flashing detail drawings"
          >
            <FileCheck className="h-3.5 w-3.5" />
            <span>Flashing drawings</span>
          </Button>
          {view === 'library' && (
            <Button
              variant="ghost"
              size="sm"
              onClick={handleResetToStandards}
              className="min-h-[44px] md:min-h-10"
              title="Restore standard architectural profiles"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Presets</span>
            </Button>
          )}
          <Button
            variant="primary"
            size="sm"
            onClick={openBlankDesigner}
            className="min-h-[44px] md:min-h-10"
          >
            <Plus className="h-4 w-4" />
            <span>New Custom Flashing</span>
          </Button>
        </div>
      </div>

      {/* Assigned Roof Lines Quick Sync Banner (when ApexMap Roof Plan has assigned flashings) */}
      {roofAssignments.length > 0 && (
        <div
          className={`p-3.5 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
            isDark
              ? 'bg-success-tint border-success/30 text-success'
              : 'bg-success-tint border-success text-success'
          }`}
        >
          <div className="min-w-0">
            <div className="font-bold flex items-center gap-1.5">
              <Layers className={`w-4 h-4 shrink-0 ${isDark ? 'text-success' : 'text-success'}`} />
              <span>
                {roofAssignments.length} Roof Plan Edge{roofAssignments.length === 1 ? '' : 's'} Assigned
              </span>
              <span aria-hidden="true" className="opacity-50">·</span>
              <span className="font-mono tabular-nums">
                {roofAssignments.reduce((acc, a) => acc + a.totalLinearMetres, 0).toFixed(1)} lm ready
              </span>
            </div>
            <p className={`text-xs mt-0.5 ${isDark ? 'text-success' : 'text-success'}`}>
              Pull all ridges, valleys, and barges directly from your ApexMap roof plan into workshop fabrication orders.
            </p>
          </div>
          <button
            type="button"
            onClick={handleImportRoofAssignments}
            className="min-h-[44px] md:min-h-10 px-4 py-2 bg-cobalt hover:bg-cobalt-hover text-white font-bold rounded-lg shrink-0 cursor-pointer flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Import to Orders</span>
          </button>
        </div>
      )}

      {/* Segmented Tabs */}
      <div
        className={`flex items-center gap-1 p-1 rounded-lg border w-full sm:w-fit ${
          isDark
            ? 'bg-surface border-line'
            : 'bg-raised border-line'
        }`}
      >
        <button
          onClick={() => onChangeView('library')}
          className={`flex-1 sm:flex-initial min-h-[44px] md:min-h-10 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
            view === 'library'
              ? isDark
                ? 'bg-cobalt text-white shadow-none'
                : 'bg-surface text-ink shadow-none'
              : isDark
              ? 'text-muted hover:text-ink'
              : 'text-muted hover:text-ink'
          }`}
        >
          <BookOpen className="h-4 w-4" />
          <span>Profile Library</span>
          <span className="font-mono tabular-nums opacity-75">({library.length})</span>
        </button>
        <button
          onClick={() => onChangeView('orders')}
          className={`flex-1 sm:flex-initial min-h-[44px] md:min-h-10 inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg text-xs font-bold cursor-pointer transition-colors whitespace-nowrap ${
            view === 'orders'
              ? isDark
                ? 'bg-cobalt text-white shadow-none'
                : 'bg-surface text-ink shadow-none'
              : isDark
              ? 'text-muted hover:text-ink'
              : 'text-muted hover:text-ink'
          }`}
        >
          <ClipboardList className="h-4 w-4" />
          <span>Production Orders</span>
          <span className="font-mono tabular-nums opacity-75">({visibleOrders.length})</span>
        </button>
      </div>

      {/* Tab 1: Library View */}
      {view === 'library' ? (
        <section className="space-y-4">
          {/* Scope Separation & Search Bar */}
          <div
            className={`p-3 rounded-lg border flex flex-col lg:flex-row lg:items-center justify-between gap-2.5 ${
              isDark ? 'bg-surface border-line' : 'bg-surface border-line shadow-none'
            }`}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: `All (${mergedLibrary.length})` },
                  { id: 'job', label: `This Job (${jobProfileIds.size})` },
                  { id: 'company', label: 'Company Standards' }
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setLibraryScope(tab.id)}
                  className={`min-h-[44px] md:min-h-8 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-colors ${
                    libraryScope === tab.id
                      ? 'bg-cobalt text-white'
                      : isDark
                      ? 'bg-surface text-muted hover:text-ink'
                      : 'bg-raised text-muted hover:text-ink'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="relative flex-1 sm:w-56">
                <Search className="w-3.5 h-3.5 text-muted absolute left-2.5 top-2.5" />
                <input
                  type="text"
                  value={librarySearch}
                  onChange={(e) => setLibrarySearch(e.target.value)}
                  placeholder="Filter name, girth, tag..."
                  aria-label="Filter flashing profiles"
                  className={`w-full min-h-[44px] md:min-h-8 pl-8 pr-3 py-1.5 rounded-lg border text-xs outline-none ${
                    isDark
                      ? 'bg-paper border-line text-ink placeholder:text-muted focus:border-cobalt'
                      : 'bg-raised border-line text-ink focus:border-cobalt'
                  }`}
                />
              </div>

              <select
                value={libraryCategory}
                onChange={(e) => setLibraryCategory(e.target.value)}
                className={`min-h-[44px] md:min-h-8 px-2.5 py-1.5 rounded-lg border text-xs font-semibold outline-none cursor-pointer ${
                  isDark
                    ? 'bg-paper border-line text-ink'
                    : 'bg-raised border-line text-ink'
                }`}
              >
                <option value="all">All Categories</option>
                {libraryCategories.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {filteredLibrary.length === 0 && (
              <div
                role="status"
                className="col-span-full rounded-lg border border-line bg-surface p-6 text-center"
              >
                <p className="text-sm font-semibold text-ink">No flashing profiles match</p>
                <p className="mt-1 text-xs text-muted">
                  Clear the search or pick All Categories to see every profile again.
                </p>
                <Button
                  variant="secondary"
                  size="sm"
                  className="mt-3"
                  onClick={() => {
                    setLibrarySearch('');
                    setLibraryCategory('all');
                  }}
                >
                  Clear filter
                </Button>
              </div>
            )}
            {filteredLibrary.map((profile) => {
              const legs = profile.segments.map((s) => ({
                id: s.id,
                lengthMm: getSegmentStartWidthMm(s),
                interiorAngleDeg: s.angleDeg,
                endLengthMm: s.endLengthMm,
                taper: s.taper ?? null,
                turnDirection: s.turnDirection,
                kind: (s.kind === 'hem' ? 'open_hem' : s.kind) as any,
                hemGapMm: s.hemGapMm
              }));
              const matKey = profile.materialKey || resolveMaterialKeyFromName(profile.material, profile.thicknessMm);
              const eng = calculateFlashingEngineering(legs, matKey, 3.0, 1, {
                paintSide: normalizePaintSide(profile.paintSide),
                endTreatments: profile.endTreatments
              });
              const isUsedOnJob = jobProfileIds.has(profile.id);

              return (
                <article
                  key={profile.id}
                  className={`rounded-lg border p-4 transition-all flex flex-col justify-between ${
                    isDark
                      ? 'border-line bg-surface hover:border-line'
                      : 'border-line bg-surface shadow-none hover:border-line-strong'
                  }`}
                >
                  <div>
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className={`text-xs font-medium flex items-center gap-1.5 ${isDark ? 'text-muted' : 'text-muted'}`}>
                          <span className="truncate">{profile.category || 'Architectural Flashing'}</span>
                          <span aria-hidden="true">·</span>
                          <span className={`font-mono font-bold tabular-nums shrink-0 ${isDark ? 'text-cobalt' : 'text-cobalt'}`}>
                            {eng.girthTier}
                          </span>
                          {eng.isTapered && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono text-xs text-warning font-bold">Tapered</span>
                            </>
                          )}
                        </div>
                        <h3 className={`font-bold text-sm mt-0.5 truncate ${isDark ? 'text-ink' : 'text-ink'}`}>
                          {profile.name}
                        </h3>
                      </div>
                      {isUsedOnJob && (
                        <span className={`text-xs font-bold shrink-0 px-2 py-0.5 rounded-md ${
                          isDark ? 'bg-success-tint text-success border border-success/30' : 'bg-success-tint text-success border border-success'
                        }`}>
                          Used on job
                        </span>
                      )}
                    </div>

                    <div className="mt-3">
                      <ProfileThumbnail profile={profile} dark={isDark} />
                    </div>

                    {/* Engineering Dimensions Strip */}
                    <div className="mt-3 grid grid-cols-2 gap-2 text-xs font-mono tabular-nums">
                      <div className={`p-2 rounded-lg border ${isDark ? 'bg-surface border-line' : 'bg-raised border-line'}`}>
                        <span className={`block text-xs font-sans ${isDark ? 'text-muted' : 'text-muted'}`}>
                          Nominal Leg Sum
                        </span>
                        <span className={`font-bold ${isDark ? 'text-ink' : 'text-ink'}`}>
                          {eng.nominalSumMm} mm
                        </span>
                      </div>
                      <div className={`p-2 rounded-lg border ${isDark ? 'bg-success-tint border-success/30' : 'bg-success-tint border-success'}`}>
                        <span className={`block text-xs font-sans font-semibold ${isDark ? 'text-success' : 'text-success'}`}>
                          True Blank Width
                        </span>
                        <span className={`font-bold ${isDark ? 'text-success' : 'text-success'}`}>
                          {eng.isTapered
                            ? `${eng.startBlankWidthMm}->${eng.endBlankWidthMm} mm`
                            : `${eng.developedBlankWidthMm} mm`}
                        </span>
                      </div>
                    </div>

                    {/* Segments inline summary */}
                    <p className={`mt-2.5 text-xs font-mono tabular-nums leading-relaxed ${isDark ? 'text-muted' : 'text-muted'}`}>
                      {profile.segments
                        .map((segment, index) => {
                          const startW = getSegmentStartWidthMm(segment);
                          const endW = getSegmentEndWidthMm(segment);
                          const lenText = isSegmentTapered(segment)
                            ? `${startW}->${endW} mm`
                            : `${startW} mm`;
                          return `L${index + 1} ${lenText}${index < profile.segments.length - 1 ? ` @ ${segment.angleDeg} °` : ''}`;
                        })
                        .join(' · ')}
                    </p>
                  </div>

                  {/* Actions */}
                  <div
                    className={`mt-4 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-xs ${
                      isDark ? 'border-line' : 'border-line'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => setCutSheetModalProfile({
                        profile,
                        pieceCount: 4,
                        pieceLengthLm: 3.0,
                        orderNotes: `Standard 12lm run for ${profile.name}`
                      })}
                      className={`min-h-11 md:min-h-9 px-2 py-1.5 font-semibold text-xs flex items-center gap-1.5 cursor-pointer rounded-lg transition-colors ${
                        isDark
                          ? 'text-cobalt hover:bg-raised'
                          : 'text-cobalt hover:text-cobalt-hover hover:bg-raised'
                      }`}
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Cut Sheet</span>
                    </button>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleQuickOrderProfile(profile)}
                        className={`min-h-11 md:min-h-9 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                          isDark
                            ? 'border-success/30 bg-success-tint text-success hover:bg-success-tint'
                            : 'border-success bg-success-tint text-success hover:bg-success-tint'
                        }`}
                      >
                        <ShoppingCart className="h-3.5 w-3.5" />
                        <span>Order</span>
                      </button>

                      <button
                        onClick={() => openLibraryProfile(profile)}
                        className={`min-h-11 md:min-h-9 inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer shadow-none transition-colors ${
                          isDark
                            ? 'bg-raised text-ink hover:bg-surface'
                            : 'bg-surface text-ink hover:bg-raised'
                        }`}
                      >
                        <Pencil className="h-3 w-3" />
                        <span>Edit Flashing</span>
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : (
        /* Tab 2: Orders View */
        <section className="space-y-4">
          {/* Plan Flashing Pins Import Banner */}
          {Boolean(project?.flashingPins?.length) && (
            <div
              className={`p-3.5 rounded-lg border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                isDark
                  ? 'bg-warning-tint border-warning/30 text-warning'
                  : 'bg-warning-tint border-warning text-warning'
              }`}
            >
              <div className="flex items-start gap-2.5">
                <div className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${isDark ? 'bg-warning-tint text-warning' : 'bg-warning-tint text-warning'}`}>
                  <MapPin className="w-4 h-4" />
                </div>
                <div>
                  <span className="font-bold block">Architectural Plan Flashing Pins Available</span>
                  <span className={`text-xs ${isDark ? 'text-warning' : 'text-warning'}`}>
                    {project?.flashingPins?.length} callout pins are pinned to the drawing takeoff (
                    {project?.flashingPins?.reduce((acc, p) => acc + (p.lengthLm || 0), 0).toFixed(1)} lm total).
                  </span>
                </div>
              </div>
              <button
                type="button"
                onClick={handleImportPlanPins}
                className="min-h-[44px] md:min-h-10 px-3.5 py-2 bg-cobalt hover:bg-cobalt-hover text-white font-bold rounded-lg shrink-0 cursor-pointer shadow-none flex items-center justify-center gap-1.5 transition-colors self-stretch sm:self-auto"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Import all {project?.flashingPins?.length} Pins</span>
              </button>
            </div>
          )}

          {/* Order Form */}
          <form
            onSubmit={addOrderLine}
            className={`rounded-lg border p-4 space-y-3 ${
              isDark
                ? 'border-line bg-surface text-ink'
                : 'border-line bg-surface text-ink shadow-none'
            }`}
          >
            <div className={`flex flex-wrap items-center justify-between gap-2 border-b pb-2.5 ${isDark ? 'border-line' : 'border-line'}`}>
              <div className="flex items-center gap-2">
                <ShoppingCart className={`h-4 w-4 ${isDark ? 'text-cobalt' : 'text-cobalt'}`} />
                <h3 className="font-bold text-sm">Add Production Order Line</h3>
              </div>
              <span className={`text-xs ${isDark ? 'text-muted' : 'text-muted'}`}>
                Calculates blank width &amp; brake folding sequence
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className={`block font-semibold mb-1 ${isDark ? 'text-ink-2' : 'text-ink'}`}>
                  Select Profile *
                </label>
                <select
                  value={orderProfileId}
                  onChange={(e) => setOrderProfileId(e.target.value)}
                  className={`w-full min-h-[44px] md:min-h-10 px-3 py-2 border rounded-lg font-bold ${
                    isDark
                      ? 'bg-paper border-line text-ink'
                      : 'bg-surface border-line-strong text-ink'
                  }`}
                >
                  {mergedLibrary.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.segments.length} legs · blank {developedLength(p)} mm)
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className={`block font-semibold mb-1 ${isDark ? 'text-ink-2' : 'text-ink'}`}>
                  Quantity (pcs) *
                </label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                  className={`w-full min-h-[44px] md:min-h-10 px-3 py-2 border rounded-lg font-mono font-bold tabular-nums ${
                    isDark
                      ? 'bg-paper border-line text-ink'
                      : 'bg-surface border-line-strong text-ink'
                  }`}
                />
              </div>

              <div>
                <label className={`block font-semibold mb-1 ${isDark ? 'text-ink-2' : 'text-ink'}`}>
                  Piece Length (m) *
                </label>
                <input
                  type="number"
                  min="0.5"
                  max="12.0"
                  step="0.1"
                  required
                  value={pieceLengthLm}
                  onChange={(e) => setPieceLengthLm(e.target.value)}
                  className={`w-full min-h-[44px] md:min-h-10 px-3 py-2 border rounded-lg font-mono font-bold tabular-nums ${
                    isDark
                      ? 'bg-paper border-line text-ink'
                      : 'bg-surface border-line-strong text-ink'
                  }`}
                />
              </div>
            </div>

            <div>
              <label className={`block font-semibold mb-1 ${isDark ? 'text-ink-2' : 'text-ink'}`}>
                Location / Mitre Notes
              </label>
              <input
                type="text"
                placeholder="e.g. North Gable Rake · FlaxPod · 150mm upstand"
                value={orderNotes}
                onChange={(e) => setOrderNotes(e.target.value)}
                className={`w-full min-h-[44px] md:min-h-10 px-3 py-2 border rounded-lg text-xs ${
                  isDark
                    ? 'bg-paper border-line text-ink placeholder:text-muted'
                    : 'bg-surface border-line-strong text-ink'
                }`}
              />
            </div>

            <div className={`flex flex-wrap items-center justify-between gap-3 pt-2 border-t text-xs ${isDark ? 'border-line' : 'border-line'}`}>
              <span className={`font-mono tabular-nums ${isDark ? 'text-ink-2' : 'text-ink'}`}>
                Total Required:{' '}
                <strong className={`font-bold ${isDark ? 'text-ink' : 'text-ink'}`}>
                  {((Number(quantity) || 0) * (Number(pieceLengthLm) || 0)).toFixed(1)} linear metres
                </strong>
              </span>
              <button
                type="submit"
                className={`min-h-[44px] md:min-h-10 px-4 py-2 font-bold rounded-lg transition-colors cursor-pointer shadow-none flex items-center gap-1.5 ${
                  isDark
                    ? 'bg-cobalt hover:bg-cobalt-hover text-white'
                    : 'bg-surface hover:bg-raised text-ink'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add to Order</span>
              </button>
            </div>

            {orderMessage && (
              <p className={`text-xs font-semibold mt-1 ${isDark ? 'text-success' : 'text-success'}`}>
                {orderMessage}
              </p>
            )}
          </form>

          {/* Grouped Shop Roll-Up & Coil Pack Export */}
          {orderRollup.length > 0 && (
            <div
              className={`rounded-lg border overflow-hidden ${
                isDark
                  ? 'border-line bg-surface text-ink'
                  : 'border-line bg-surface text-ink shadow-none'
              }`}
            >
              <div
                className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 text-xs font-bold ${
                  isDark
                    ? 'border-line bg-surface text-ink'
                    : 'border-line bg-raised text-ink'
                }`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span>Shop Coil &amp; Profile Roll-Up ({orderRollup.length} spec{orderRollup.length === 1 ? '' : 's'})</span>
                  <span aria-hidden="true" className="opacity-40">·</span>
                  <span className={`font-mono tabular-nums ${isDark ? 'text-success' : 'text-success'}`}>
                    {orderRollup.reduce((s, r) => s + r.estimatedWeightKg, 0).toFixed(1)} kg est. mass
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleDownloadCutListCsv()}
                    className={`min-h-11 md:min-h-9 px-3 py-1.5 rounded-lg border font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                      isDark
                        ? 'border-line bg-surface text-ink hover:bg-raised'
                        : 'border-line-strong bg-surface text-ink hover:bg-raised'
                    }`}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Cut List CSV</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDownloadCutListJson()}
                    className={`min-h-11 md:min-h-9 px-3 py-1.5 rounded-lg border font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                      isDark
                        ? 'border-line bg-surface text-cobalt hover:bg-raised'
                        : 'border-line-strong bg-surface text-cobalt hover:bg-raised'
                    }`}
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>CNC JSON</span>
                  </button>
                  <button
                    type="button"
                    disabled={isExportingPdf}
                    onClick={() => void handleDownloadShopPackPdf()}
                    className="min-h-11 md:min-h-9 px-3 py-1.5 bg-cobalt hover:bg-cobalt-hover disabled:opacity-50 text-white font-bold rounded-lg cursor-pointer flex items-center gap-1.5 text-xs transition-colors"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>{isExportingPdf ? 'Building PDF...' : 'Download Shop Pack PDF'}</span>
                  </button>
                  {(project || baseProject)?.driveFolderId && (
                    <button
                      type="button"
                      disabled={isSavingPdfToDrive}
                      onClick={() => void handleSaveShopPackToDrive()}
                      className={`min-h-11 md:min-h-9 px-3 py-1.5 rounded-lg border font-bold text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                        isDark
                          ? 'border-line bg-surface text-cobalt hover:bg-raised'
                          : 'border-line-strong bg-surface text-cobalt hover:bg-raised'
                      }`}
                    >
                      <FolderUp className="w-3.5 h-3.5" />
                      <span>{isSavingPdfToDrive ? 'Uploading...' : 'Save Pack to Drive'}</span>
                    </button>
                  )}
                </div>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className={`text-xs uppercase font-bold border-b ${
                    isDark ? 'bg-paper text-muted border-line' : 'bg-raised text-muted border-line'
                  }`}>
                    <tr>
                      <th className="py-2 px-4">Profile</th>
                      <th className="py-2 px-3">Colour &amp; Material</th>
                      <th className="py-2 px-3 text-right">Blank / Slit</th>
                      <th className="py-2 px-3">Cut Breakdown</th>
                      <th className="py-2 px-3 text-right">Total lm</th>
                      <th className="py-2 px-4 text-right">Est. Mass</th>
                    </tr>
                  </thead>
                  <tbody className={`divide-y font-mono tabular-nums ${isDark ? 'divide-line' : 'divide-line'}`}>
                    {orderRollup.map((item) => (
                      <tr key={item.rollupKey}>
                        <td className={`py-2 px-4 font-sans font-bold ${isDark ? 'text-ink' : 'text-ink'}`}>
                          {item.profileName}
                        </td>
                        <td className={`py-2 px-3 font-sans ${isDark ? 'text-ink-2' : 'text-ink'}`}>
                          {item.colorName} · {item.material}
                        </td>
                        <td className="py-2 px-3 text-right">
                          {item.isTapered && item.startBlankWidthMm && item.endBlankWidthMm
                            ? `${item.startBlankWidthMm}->${item.endBlankWidthMm} mm / ${item.recommendedSlitWidthMm} mm`
                            : `${item.blankWidthMm} mm / ${item.recommendedSlitWidthMm} mm`}
                        </td>
                        <td className={`py-2 px-3 ${isDark ? 'text-cobalt' : 'text-cobalt'}`}>
                          {item.stickBreakdown.join(', ')}
                        </td>
                        <td className={`py-2 px-3 text-right font-bold ${isDark ? 'text-success' : 'text-success'}`}>
                          {item.totalLinearMetres.toFixed(2)} lm
                        </td>
                        <td className="py-2 px-4 text-right">
                          {item.estimatedWeightKg.toFixed(1)} kg
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Order Lines Register */}
          <div
            className={`rounded-lg border overflow-hidden ${
              isDark
                ? 'border-line bg-surface text-ink'
                : 'border-line bg-surface text-ink shadow-none'
            }`}
          >
            <div
              className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3 text-xs font-bold ${
                isDark
                  ? 'border-line bg-surface text-ink'
                  : 'border-line bg-raised text-ink'
              }`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span>Production Order Lines ({visibleOrders.length})</span>
                <span aria-hidden="true" className="opacity-40">·</span>
                <span className={`font-mono tabular-nums ${isDark ? 'text-muted' : 'text-muted'}`}>
                  {visibleOrders.reduce((acc, l) => acc + l.totalLinearMetres, 0).toFixed(1)} Total Linear Metres
                </span>
                {!drawingTableAvailable && (
                  <span
                    className={`rounded-full border px-2 py-0.5 text-xs font-semibold ${
                      isDark
                        ? 'border-warning/40 bg-surface text-warning'
                        : 'border-warning/30 bg-warning-tint text-warning'
                    }`}
                    data-testid="flashing-schedule-local-signoff"
                  >
                    Sign-off is only on this device
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={handlePushOrdersToJob}
                disabled={visibleOrders.length === 0}
                className="min-h-11 md:min-h-9 px-3.5 py-1.5 bg-cobalt hover:bg-cobalt-hover disabled:opacity-45 text-white font-bold rounded-lg cursor-pointer flex items-center gap-1.5 shadow-none transition-colors"
              >
                <ShoppingCart className="w-3.5 h-3.5" />
                <span>Push to Job Orders</span>
              </button>
            </div>

            {visibleOrders.length === 0 ? (
              <div className={`p-8 text-center text-xs space-y-2 ${isDark ? 'text-muted' : 'text-muted'}`}>
                <p>No flashing order lines placed yet. Pick a profile above or draw a custom flashing from the Library tab.</p>
              </div>
            ) : (
              <div className={`divide-y ${isDark ? 'divide-line' : 'divide-line'}`}>
                {visibleOrders.map((line) => {
                  const orderedProfile = mergedLibrary.find((p) => p.id === line.profileId);
                  const drawingReview = orderedProfile
                    ? reviewFlashingDrawing(orderedProfile, drawingSignOffs)
                    : null;
                  const drawingApproved = drawingReview?.status === 'approved';
                  const drawingPlaceholder = orderedProfile
                    ? flashingDrawingPlaceholder(orderedProfile)
                    : null;
                  return (
                    <div key={line.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                      <div className="flex items-start gap-3 min-w-0">
                        <div className={drawingApproved ? 'w-40 sm:w-56 shrink-0' : 'w-32 sm:w-44 shrink-0'}>
                          {orderedProfile && drawingApproved ? (
                            <FlashingDrawingSvg profile={orderedProfile} compact />
                          ) : orderedProfile && drawingPlaceholder ? (
                            <div
                              className={`rounded-lg border border-dashed border-line-strong px-3 py-4 text-center ${isDark ? 'bg-surface' : 'bg-raised'}`}
                              data-testid={`flashing-schedule-placeholder-${orderedProfile.id}`}
                            >
                              <div className="font-mono text-xs font-bold text-cobalt">
                                {drawingPlaceholder.code}
                              </div>
                              <div className="mt-1 text-xs font-semibold leading-snug text-muted">
                                {drawingPlaceholder.text}
                              </div>
                            </div>
                          ) : (
                            <div className={`h-16 rounded-lg flex items-center justify-center text-xs ${isDark ? 'bg-surface text-muted' : 'bg-raised text-muted'}`}>
                              Profile
                            </div>
                          )}
                        </div>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <h4 className={`font-bold text-sm truncate ${isDark ? 'text-ink' : 'text-ink'}`}>
                              {line.profileName}
                            </h4>
                            <span className={`font-mono text-xs tabular-nums ${isDark ? 'text-cobalt' : 'text-cobalt'}`}>
                              · {line.girthTier || '301-450mm'}
                            </span>
                          </div>
                          <p className={`mt-0.5 font-mono tabular-nums ${isDark ? 'text-ink-2' : 'text-muted'}`}>
                            {line.quantity} pcs × {line.pieceLengthLm} m ={' '}
                            <strong className={`font-bold ${isDark ? 'text-ink' : 'text-ink'}`}>
                              {line.totalLinearMetres} lm
                            </strong>
                          </p>
                          {orderedProfile && !drawingApproved && drawingPlaceholder && (
                            <p className={`text-xs font-semibold mt-0.5 ${isDark ? 'text-warning' : 'text-warning'}`}>
                              {drawingPlaceholder.code} · {drawingPlaceholder.text}
                            </p>
                          )}
                          {line.notes && (
                            <p className={`text-xs mt-0.5 break-words ${isDark ? 'text-muted' : 'text-muted'}`}>
                              {line.notes}
                            </p>
                          )}
                          <p className={`text-xs font-mono mt-1 ${isDark ? 'text-muted' : 'text-muted'}`}>
                            <span className={isDark ? 'text-success font-semibold' : 'text-success font-semibold'}>
                              {line.status}
                            </span>
                            {' · '}
                            {new Date(line.createdAt).toLocaleDateString('en-NZ')}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-2 shrink-0">
                        {orderedProfile && (
                          <button
                            type="button"
                            onClick={() => setCutSheetModalProfile({
                              profile: orderedProfile,
                              pieceCount: line.quantity,
                              pieceLengthLm: line.pieceLengthLm,
                              orderNotes: line.notes
                            })}
                            className={`min-h-11 md:min-h-9 px-3 py-1.5 rounded-lg border font-semibold text-xs flex items-center gap-1.5 cursor-pointer transition-colors ${
                              isDark
                                ? 'border-line bg-surface text-cobalt hover:bg-raised'
                                : 'border-line bg-surface text-cobalt hover:bg-raised'
                            }`}
                          >
                            <Printer className="w-3.5 h-3.5" /> Cut Sheet
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => removeOrderLine(line.id)}
                          className={`min-h-11 md:min-h-9 min-w-11 md:min-w-9 flex items-center justify-center rounded-lg cursor-pointer transition-colors ${
                            isDark
                              ? 'text-muted hover:text-danger hover:bg-raised'
                              : 'text-muted hover:text-danger hover:bg-raised'
                          }`}
                          title="Remove line"
                          aria-label="Remove order line"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Workshop Fabrication Cut Sheet Modal */}
      {cutSheetModalProfile && cutSheetEngineering && (
        <div className="fixed inset-0 z-50 bg-ink/40 flex items-center justify-center p-3 sm:p-4">
          <div className="bg-surface rounded-lg border border-line shadow-none max-w-2xl w-full p-4 sm:p-6 space-y-4 text-xs text-ink max-h-[90vh] overflow-y-auto">
            {/* Header */}
            <div className="flex items-start justify-between border-b border-line pb-3 gap-2">
              <div className="min-w-0">
                <span className="font-mono text-xs font-bold text-cobalt uppercase">
                  Workshop Sheet · Brake Press Specification
                </span>
                <h3 className="text-lg font-bold text-ink mt-0.5 truncate">
                  {cutSheetModalProfile.profile.name}
                </h3>
                <p className="text-muted text-xs truncate">
                  Project: {project?.projectNumber || 'ARCH-2026-041'} ({project?.title || 'Matakana Coastal Ridge'})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCutSheetModalProfile(null)}
                className="min-h-11 md:min-h-9 min-w-11 md:min-w-9 flex items-center justify-center text-muted hover:text-ink cursor-pointer rounded-lg"
                aria-label="Close cut sheet"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Profile Large Cross-Section Drawing & Unfolded Blank Strip */}
            <div className="p-3 bg-raised rounded-lg border border-line space-y-3">
              <div className="flex flex-col items-center w-full">
                {reviewFlashingDrawing(cutSheetModalProfile.profile, drawingSignOffs).status ===
                'approved' ? (
                  <FlashingDrawingSvg
                    profile={cutSheetModalProfile.profile}
                    className="w-full max-w-xl"
                  />
                ) : (
                  <div
                    className="w-full max-w-xl rounded-lg border border-dashed border-line-strong bg-surface px-4 py-8 text-center"
                    data-testid="flashing-cut-sheet-placeholder"
                  >
                    <div className="font-mono text-xs font-bold text-cobalt">
                      {flashingDrawingCode(cutSheetModalProfile.profile)}
                    </div>
                    <div className="mt-1 text-sm font-bold text-ink">Drawing awaiting sign-off</div>
                    <div className="mt-1 text-xs text-muted">
                      Approve this drawing in Flashing drawings to print the detail here.
                    </div>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 mt-2 font-mono text-xs tabular-nums">
                  <span className="text-muted">
                    Nominal Sum: <strong>{cutSheetEngineering.nominalSumMm} mm</strong>
                  </span>
                  <span className="text-muted" aria-hidden="true">·</span>
                  <span className="text-success font-bold">
                    {cutSheetEngineering.isTapered
                      ? `Tapered Blank: ${cutSheetEngineering.startBlankWidthMm}->${cutSheetEngineering.endBlankWidthMm} mm`
                      : `True Blank: ${cutSheetEngineering.developedBlankWidthMm} mm`}{' '}
                    (BD: -{cutSheetEngineering.totalBendDeductionMm} mm)
                  </span>
                  <span className="text-muted" aria-hidden="true">·</span>
                  <span className="text-cobalt font-bold">
                    {cutSheetEngineering.girthTier}
                  </span>
                </div>
              </div>

              {cutSheetUnfolded && cutSheetUnfolded.legSpans.length > 0 && (
                <div className="border-t border-line pt-2.5 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold uppercase text-muted">
                    <span>
                      Unfolded Flat Blank (
                      {cutSheetUnfolded.isTapered
                        ? `${cutSheetUnfolded.startBlankWidthMm}->${cutSheetUnfolded.endBlankWidthMm} mm`
                        : `${cutSheetUnfolded.totalBlankWidthMm} mm`}{' '}
                      × {cutSheetUnfolded.pieceLengthMm} mm) · Paint:{' '}
                      {cutSheetUnfolded.paintSide === 'inside' ? 'Inside' : 'Outside'}
                    </span>
                    <span className="font-mono text-muted">
                      Ends: L={cutSheetUnfolded.leftEnd?.type || 'square'} · R={cutSheetUnfolded.rightEnd?.type || 'square'}
                    </span>
                  </div>
                  <div className="flex w-full h-7 rounded-md overflow-hidden border border-line-strong bg-surface font-mono text-xs">
                    {cutSheetUnfolded.legSpans.map((span, idx) => {
                      const pct = Math.max(4, (span.flatWidthMm / Math.max(1, cutSheetUnfolded.totalBlankWidthMm)) * 100);
                      return (
                        <div
                          key={span.segIndex}
                          style={{ width: `${pct}%` }}
                          className={`flex items-center justify-center px-1 truncate ${
                            idx > 0 ? 'border-l border-dashed border-cobalt' : ''
                          } ${idx % 2 === 0 ? 'bg-raised text-ink' : 'bg-cobalt-tint text-cobalt'}`}
                          title={`Leg ${idx + 1}: ${span.flatWidthMm} mm flat (${span.nominalLengthMm} mm nominal)`}
                        >
                          {span.flatWidthMm !== span.endFlatWidthMm
                            ? `${span.flatWidthMm}->${span.endFlatWidthMm}`
                            : span.flatWidthMm}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {cutSheetValidation && !cutSheetValidation.isValid && (
                <div className="p-2 rounded-lg bg-danger-tint border border-danger text-danger text-xs flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{cutSheetValidation.errors[0]?.message}</span>
                </div>
              )}
              {cutSheetValidation && cutSheetValidation.isValid && cutSheetValidation.hasWarnings && (
                <div className="p-2 rounded-lg bg-warning-tint border border-warning text-warning text-xs flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>{cutSheetValidation.warnings[0]?.message}</span>
                </div>
              )}
            </div>

            {/* Material & Coil Specification */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs font-mono tabular-nums">
              <div className="p-2.5 rounded-lg bg-raised border border-line">
                <span className="text-muted block text-xs font-sans">Material Spec</span>
                <span className="font-bold text-ink">{cutSheetEngineering.materialSpec.name}</span>
              </div>
              <div className="p-2.5 rounded-lg bg-raised border border-line">
                <span className="text-muted block text-xs font-sans">Thickness / Gauge</span>
                <span className="font-bold text-ink">{cutSheetEngineering.materialSpec.thicknessMm} mm</span>
              </div>
              <div className="p-2.5 rounded-lg bg-raised border border-line">
                <span className="text-muted block text-xs font-sans">Coil Slit Width</span>
                <span className="font-bold text-ink">{cutSheetEngineering.recommendedSlitWidthMm} mm</span>
              </div>
              <div className="p-2.5 rounded-lg bg-raised border border-line">
                <span className="text-muted block text-xs font-sans">Total Weight</span>
                <span className="font-bold text-ink">{cutSheetEngineering.totalWeightKg} kg</span>
              </div>
            </div>

            {/* Step-by-Step Folding Sequence Table */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                <h4 className="font-bold text-ink uppercase tracking-wide text-xs">
                  Folding Sequence Table (Recommended Brake Order)
                </h4>
                {cutSheetEngineering.optimalFoldSequence.length > 0 && (
                  <span className="font-mono text-xs text-cobalt font-bold">
                    Order: {cutSheetEngineering.optimalFoldSequence.map((s) => `#${s}`).join(' -> ')}
                  </span>
                )}
              </div>
              <div className="border border-line rounded-lg overflow-x-auto">
                <table className="w-full min-w-[520px] text-left font-mono text-xs tabular-nums">
                  <thead className="bg-raised text-ink text-xs">
                    <tr>
                      <th className="py-2 px-3">Seq</th>
                      <th className="py-2 px-3">Fold Type</th>
                      <th className="py-2 px-3 text-center">Direction</th>
                      <th className="py-2 px-3 text-right">Angle</th>
                      <th className="py-2 px-3 text-right">Backgauge</th>
                      <th className="py-2 px-3 font-sans">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {[...cutSheetEngineering.bendSteps]
                      .sort((a, b) => a.recommendedFoldOrder - b.recommendedFoldOrder)
                      .map((step) => (
                        <tr key={step.stepNumber} className="hover:bg-raised">
                          <td className="py-2 px-3 font-bold text-ink">
                            F{step.recommendedFoldOrder} <span className="text-muted font-normal">(#{step.stepNumber})</span>
                          </td>
                          <td className="py-2 px-3 font-semibold text-ink">{step.foldType}</td>
                          <td className="py-2 px-3 text-center">
                            <span className={`px-2 py-0.5 rounded font-bold text-xs ${step.bendDirection === 'UP' ? 'bg-cobalt-tint text-cobalt' : 'bg-warning-tint text-warning'}`}>
                              {step.bendDirection}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-right font-bold text-ink">{step.bendAngleDeg} °</td>
                          <td className="py-2 px-3 text-right font-bold text-ink">
                            {step.endStopPositionMm !== undefined && step.endStopPositionMm !== step.stopPositionMm
                              ? `${step.stopPositionMm}/${step.endStopPositionMm} mm`
                              : `${step.stopPositionMm} mm`}
                          </td>
                          <td className="py-2 px-3 font-sans text-muted text-xs">
                            {step.foldOrderReason ? `${step.foldOrderReason} · ` : ''}
                            {step.notes}
                          </td>
                        </tr>
                      ))}
                    {cutSheetEngineering.bendSteps.length === 0 && (
                      <tr>
                        <td colSpan={6} className="py-4 text-center text-muted">
                          Single flat leg profile — no bends required.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Cut Sheet Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-line">
              <span className="text-xs text-muted font-mono tabular-nums">
                Order: {cutSheetModalProfile.pieceCount} pcs × {cutSheetModalProfile.pieceLengthLm} m = {cutSheetEngineering.totalLinearMetres} lm
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={isExportingPdf}
                  onClick={() => void handleDownloadSingleCutSheetPdf()}
                  className="min-h-11 md:min-h-9 px-3 py-1.5 rounded-lg bg-cobalt hover:bg-cobalt-hover disabled:opacity-50 text-white font-bold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5" /> Download PDF
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(cutSheetEngineering, null, 2));
                    const downloadAnchor = document.createElement('a');
                    downloadAnchor.setAttribute("href", dataStr);
                    downloadAnchor.setAttribute("download", `${cutSheetModalProfile.profile.name.replace(/\s+/g, '_')}_CAD_SPEC.json`);
                    document.body.appendChild(downloadAnchor);
                    downloadAnchor.click();
                    downloadAnchor.remove();
                  }}
                  className="min-h-11 md:min-h-9 px-3 py-1.5 rounded-lg border border-line-strong text-ink hover:bg-raised font-semibold text-xs flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" /> Export JSON
                </button>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="min-h-11 md:min-h-9 px-4 py-1.5 rounded-lg bg-surface hover:bg-raised text-ink font-bold text-xs flex items-center gap-1.5 cursor-pointer shadow-none"
                >
                  <Printer className="w-3.5 h-3.5" /> Print Cut Sheet
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};