import React, { useMemo, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { getPressableProps } from '../ui/motion';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Compass,
  FileUp,
  MapPin,
  Plus,
  Ruler,
  ShieldCheck,
  Upload,
  Wind
} from 'lucide-react';
import {
  CoilMaterial,
  ExistingRoofType,
  ExposureZone,
  Project,
  ProjectCategory,
  RoofingProfile,
  WindZone
} from '../types/crm';
import { MODULAR_COIL_MATERIALS, MODULAR_TRAY_PROFILES } from '../utils/pricingMatrix';
import { evaluateRoofCompliance } from '../data/nzRoofingProfiles';
import { extractModelMetrics } from '../utils/jobStages';
import { useCompanySettings } from '../hooks/useCompanySettings';

interface Props {
  project: Project;
  onUpdateProject: (updated: Project) => void;
  onLaunchMeasure: (intakeMode?: 'aerial' | 'plan_triage' | null) => void;
}

const WIND_ZONES: WindZone[] = ['Low', 'Medium', 'High', 'Very High', 'Extra High'];
const EXPOSURE_ZONES: ExposureZone[] = [
  'Zone B (Inland)',
  'Zone C (Medium)',
  'Zone D (Severe Marine)',
  'Zone E (Geothermal)'
];
const CATEGORIES: ProjectCategory[] = [
  'Residential Re-Roof',
  'New Residential Build',
  'Architectural Bespoke',
  'Commercial / Industrial',
  'Repairs & Maintenance'
];
const EXISTING_ROOF_TYPES: ExistingRoofType[] = [
  'Corrugated Iron',
  'Decramastic / Metal Tile',
  'Concrete / Clay Tile',
  'Asbestos Super Six / Shingles',
  'Membrane / Butynol',
  'None (New Build)'
];
const COMMON_COLOURS = [
  'FlaxPod',
  'Ebony',
  'Ironsand',
  'Grey Friars',
  'Titania',
  'Sandstone Grey',
  'Karaka',
  'Gull Grey',
  'New Denim Blue',
  'Weathered Zinc'
];

export const SiteContextStage: React.FC<Props> = ({
  project,
  onUpdateProject,
  onLaunchMeasure
}) => {
  const reduced = useReducedMotion();
  const companySettings = useCompanySettings();
  const modelMetrics = useMemo(() => extractModelMetrics(project), [project]);
  const [newPlanName, setNewPlanName] = useState('');
  const [showComplianceDetails, setShowComplianceDetails] = useState(false);

  const compliance = useMemo(
    () =>
      evaluateRoofCompliance({
        profileName: project.profile,
        materialName: project.material,
        windZone: project.windZone,
        exposureZone: project.exposureZone,
        pitchDeg: project.roofPitchDegrees || modelMetrics.pitchDeg,
        maxRunM: modelMetrics.maxRunM
      }),
    [
      project.profile,
      project.material,
      project.windZone,
      project.exposureZone,
      project.roofPitchDegrees,
      modelMetrics.pitchDeg,
      modelMetrics.maxRunM
    ]
  );

  const patch = (updates: Partial<Project>) => {
    onUpdateProject({
      ...project,
      ...updates
    });
  };

  const handleUploadSitePhoto = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      patch({
        photos: [
          {
            id: `ph-${Date.now()}`,
            url: dataUrl,
            caption: file.name.replace(/\.[^.]+$/, ''),
            phase: 'Site & Context',
            takenAt: new Date().toISOString(),
            uploadedBy: 'Field / Office',
            isPublicToClient: false
          },
          ...(project.photos || [])
        ]
      });
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleAddPlanRecord = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlanName.trim()) return;
    const planTitle = newPlanName.trim();
    patch({
      architecturalPlans: [
        {
          id: `pln-${Date.now()}`,
          title: planTitle,
          sheetNumber: `A${(project.architecturalPlans?.length || 0) + 1}`,
          category: 'Roof Plan',
          fileUrl: '',
          revision: 'A',
          date: new Date().toISOString().split('T')[0],
          scale: '1:100 @ A3'
        },
        ...(project.architecturalPlans || [])
      ]
    });
    setNewPlanName('');
  };

  return (
    <div className="h-full overflow-y-auto overscroll-contain bg-[var(--bench-canvas)] text-slate-100 p-2.5 sm:p-4">
      <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-3">
        {/* Left: Core Site & Spec Form */}
        <div className="lg:col-span-8 space-y-3">
          {/* Quick Intake Launchers */}
          <div className="bg-[var(--bench-surface)] border border-[color:var(--bench-border)] rounded-xl p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 text-sm font-bold text-white flex-wrap">
              <MapPin className="w-4 h-4 text-sky-400 shrink-0" />
              <span>Roof Intake</span>
              <span className="text-xs font-mono font-normal text-slate-300 tabular-nums">
                · {modelMetrics.hasPlanes ? `${modelMetrics.areaM2} m² · ${modelMetrics.planeCount} faces` : 'No model'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <motion.button
                type="button"
                {...getPressableProps(reduced)}
                onClick={() => onLaunchMeasure('aerial')}
                className="min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Compass className="w-3.5 h-3.5" />
                <span>Aerial</span>
              </motion.button>
              <motion.button
                type="button"
                {...getPressableProps(reduced)}
                onClick={() => onLaunchMeasure('plan_triage')}
                className="min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg bg-[var(--bench-elevated)] hover:bg-slate-700 border border-[color:var(--bench-border)] text-slate-100 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <FileUp className="w-3.5 h-3.5 text-emerald-400" />
                <span>Plan Triage</span>
              </motion.button>
              <motion.button
                type="button"
                {...getPressableProps(reduced)}
                onClick={() => onLaunchMeasure(null)}
                className="min-h-[44px] sm:min-h-0 sm:h-9 px-3 rounded-lg bg-[var(--bench-input)] hover:bg-[var(--bench-elevated)] border border-[color:var(--bench-border)] text-slate-200 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
              >
                <Ruler className="w-3.5 h-3.5" />
                <span>Measure Studio</span>
              </motion.button>
            </div>
          </div>

          {/* Site & Client Details */}
          <div className="bg-[var(--bench-surface)] border border-[color:var(--bench-border)] rounded-xl p-3 space-y-3">
            <div className="flex items-center justify-between border-b border-[color:var(--bench-border)] pb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Site &amp; Client Context
              </span>
              <span className="text-[11px] font-mono text-slate-400 tabular-nums">
                {project.projectNumber}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
              <label className="block sm:col-span-2">
                <span className="text-[11px] font-medium text-slate-300 block mb-1">
                  Site Address (Primary ID)
                </span>
                <input
                  type="text"
                  value={project.siteAddress}
                  onChange={(e) => patch({ siteAddress: e.target.value })}
                  className="w-full min-h-[44px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)] text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-slate-300 block mb-1">
                  Region / Council
                </span>
                <input
                  type="text"
                  value={project.region}
                  onChange={(e) => patch({ region: e.target.value })}
                  className="w-full min-h-[44px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)] text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-slate-300 block mb-1">
                  Client Name
                </span>
                <input
                  type="text"
                  value={project.clientName}
                  onChange={(e) => patch({ clientName: e.target.value })}
                  className="w-full min-h-[44px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)] text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-slate-300 block mb-1">
                  Client Email
                </span>
                <input
                  type="email"
                  value={project.clientEmail}
                  onChange={(e) => patch({ clientEmail: e.target.value })}
                  className="w-full min-h-[44px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)] text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-slate-300 block mb-1">
                  Phone / Builder
                </span>
                <input
                  type="text"
                  value={project.clientPhone || project.builder || ''}
                  onChange={(e) => patch({ clientPhone: e.target.value })}
                  placeholder="Phone or builder contact"
                  className="w-full min-h-[44px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)] text-slate-100 focus:outline-none focus:border-sky-500"
                />
              </label>
            </div>
          </div>

          {/* Roof Specification & NZ Conditions */}
          <div className="bg-[var(--bench-surface)] border border-[color:var(--bench-border)] rounded-xl p-3 space-y-3">
            <div className="flex items-center justify-between border-b border-[color:var(--bench-border)] pb-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                NZ Roofing Specification
              </span>
              <span className="text-[11px] text-slate-300 font-mono tabular-nums">
                {modelMetrics.hasPlanes
                  ? `${modelMetrics.areaM2} m² (${modelMetrics.planeCount} faces)`
                  : `${project.roofAreaM2 || 0} m² est.`}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
              <label className="block">
                <span className="text-[11px] font-medium text-slate-300 block mb-1">
                  Roofing Profile
                </span>
                <select
                  value={project.profile}
                  onChange={(e) => patch({ profile: e.target.value as RoofingProfile })}
                  className="w-full min-h-[44px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)] text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  {MODULAR_TRAY_PROFILES.map((p) => (
                    <option key={p.profile} value={p.profile}>
                      {p.profile}
                    </option>
                  ))}
                  {!MODULAR_TRAY_PROFILES.some((p) => p.profile === project.profile) && (
                    <option value={project.profile}>{project.profile}</option>
                  )}
                </select>
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-slate-300 block mb-1">
                  Coil Coating / Substrate
                </span>
                <select
                  value={project.material}
                  onChange={(e) => patch({ material: e.target.value as CoilMaterial })}
                  className="w-full min-h-[44px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)] text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  {MODULAR_COIL_MATERIALS.map((m) => (
                    <option key={m.material} value={m.material}>
                      {m.material}
                    </option>
                  ))}
                  {!MODULAR_COIL_MATERIALS.some((m) => m.material === project.material) && (
                    <option value={project.material}>{project.material}</option>
                  )}
                </select>
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-slate-300 block mb-1">
                  Colorsteel® / Finish Colour
                </span>
                <input
                  list="nz-colorsteel-swatches"
                  value={project.colorName}
                  onChange={(e) => patch({ colorName: e.target.value })}
                  className="w-full min-h-[44px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)] text-slate-100 focus:outline-none focus:border-sky-500"
                />
                <datalist id="nz-colorsteel-swatches">
                  {(companySettings.catalogueDefaults.colours.length > 0
                    ? companySettings.catalogueDefaults.colours
                    : COMMON_COLOURS
                  ).map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-slate-300 block mb-1">
                  NZS 3604 Wind Zone
                </span>
                <select
                  value={project.windZone}
                  onChange={(e) => patch({ windZone: e.target.value as WindZone })}
                  className="w-full min-h-[44px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)] text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  {WIND_ZONES.map((wz) => (
                    <option key={wz} value={wz}>
                      {wz}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-slate-300 block mb-1">
                  Durability Exposure Zone
                </span>
                <select
                  value={project.exposureZone}
                  onChange={(e) => patch({ exposureZone: e.target.value as ExposureZone })}
                  className="w-full min-h-[44px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)] text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  {EXPOSURE_ZONES.map((ez) => (
                    <option key={ez} value={ez}>
                      {ez}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-slate-300 block mb-1">
                  Primary Pitch (°)
                </span>
                <input
                  type="number"
                  min={1}
                  max={75}
                  step={0.5}
                  value={project.roofPitchDegrees ?? modelMetrics.pitchDeg}
                  onChange={(e) =>
                    patch({ roofPitchDegrees: Math.max(1, Number(e.target.value) || 0) })
                  }
                  className="w-full min-h-[44px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)] text-slate-100 font-mono tabular-nums focus:outline-none focus:border-sky-500"
                />
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-slate-300 block mb-1">
                  Work Category
                </span>
                <select
                  value={project.category || 'Residential Re-Roof'}
                  onChange={(e) =>
                    patch({
                      category: e.target.value as ProjectCategory,
                      isReRoof: e.target.value === 'Residential Re-Roof'
                    })
                  }
                  className="w-full min-h-[44px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)] text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-slate-300 block mb-1">
                  Existing Roof
                </span>
                <select
                  value={project.existingRoofType || 'Corrugated Iron'}
                  onChange={(e) =>
                    patch({ existingRoofType: e.target.value as ExistingRoofType })
                  }
                  className="w-full min-h-[44px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)] text-slate-100 focus:outline-none focus:border-sky-500"
                >
                  {EXISTING_ROOF_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>

              <label className="block">
                <span className="text-[11px] font-medium text-slate-300 block mb-1">
                  Estimated Roof Area (m²)
                </span>
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={project.roofAreaM2 || 0}
                  onChange={(e) =>
                    patch({ roofAreaM2: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-full min-h-[44px] sm:min-h-0 sm:h-9 px-2.5 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)] text-slate-100 font-mono tabular-nums focus:outline-none focus:border-sky-500"
                />
              </label>
            </div>
          </div>
        </div>

        {/* Right: Live NZ Compliance & Site Files */}
        <div className="lg:col-span-4 space-y-3">
          {/* Canonical Profile Spec & Conflict Panel */}
          <div
            className={`rounded-xl border p-3 space-y-2.5 ${
              compliance.pitchConflict
                ? 'bg-amber-950/25 border-amber-500/45'
                : 'bg-[var(--bench-surface)] border-[color:var(--bench-border)]'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-white truncate">
                {compliance.pitchConflict ? (
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
                ) : (
                  <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                )}
                <span className="truncate">{compliance.spec.displayName}</span>
              </div>
              <span
                className={`text-[11px] font-semibold shrink-0 ${
                  compliance.pitchConflict ? 'text-amber-300' : 'text-emerald-400'
                }`}
              >
                {compliance.pitchConflict ? 'Pitch Conflict' : 'Compliant'}
              </span>
            </div>

            {/* Scannable 2x2 Spec Grid */}
            <div className="grid grid-cols-2 gap-1.5 text-xs tabular-nums">
              <div className="px-2.5 py-2 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)]">
                <span className="text-[11px] text-slate-400 block">Cover</span>
                <span className="font-mono font-semibold text-white">
                  {compliance.spec.effectiveCoverDisplay}
                </span>
              </div>
              <div className="px-2.5 py-2 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)]">
                <span className="text-[11px] text-slate-400 block">Min / Roof Pitch</span>
                <span
                  className={`font-mono font-semibold ${
                    compliance.pitchConflict ? 'text-amber-300' : 'text-white'
                  }`}
                >
                  {compliance.spec.minPitchDeg}° / {project.roofPitchDegrees ?? modelMetrics.pitchDeg}°
                </span>
              </div>
              <div className="px-2.5 py-2 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)]">
                <span className="text-[11px] text-slate-400 block">Gauge</span>
                <span className="font-mono font-semibold text-white">
                  {compliance.selectedGaugeMm}
                </span>
              </div>
              <div className="px-2.5 py-2 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)]">
                <span className="text-[11px] text-slate-400 block">Wind</span>
                <span className="font-semibold text-white truncate block">{project.windZone}</span>
              </div>
            </div>

            {compliance.gaugeUpgradeSuggested && (
              <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-[11px] text-amber-200">
                <Wind className="w-3.5 h-3.5 shrink-0 text-amber-300" />
                <span>Recommend {compliance.recommendedGaugeMm} for {project.windZone} wind</span>
              </div>
            )}

            <ul className="space-y-1 text-[11px] text-slate-200">
              {compliance.complianceBullets.slice(0, 2).map((b, i) => (
                <li key={i} className="flex items-start gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                  <span>{b}</span>
                </li>
              ))}
            </ul>

            <button
              type="button"
              onClick={() => setShowComplianceDetails((v) => !v)}
              className="w-full min-h-[44px] sm:min-h-0 py-1.5 border-t border-[color:var(--bench-border)] flex items-center justify-between text-[11px] font-medium text-slate-300 hover:text-white cursor-pointer"
            >
              <span>Compliance details</span>
              {showComplianceDetails ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>

            {showComplianceDetails && (
              <div className="space-y-1.5 text-[11px] text-slate-300 pt-1">
                <p>{compliance.pitchMessage}</p>
                <p>{compliance.gaugeRationale}</p>
              </div>
            )}
          </div>

          {/* Site Photos & Plan Register */}
          <div className="bg-[var(--bench-surface)] border border-[color:var(--bench-border)] rounded-xl p-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-300">
                Site Photos &amp; Plans
              </span>
              <label className="min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-[var(--bench-elevated)] hover:bg-slate-700 border border-[color:var(--bench-border)] text-slate-100 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                <span>Add Photo</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleUploadSitePhoto}
                  className="hidden"
                />
              </label>
            </div>

            {(project.photos || []).length > 0 ? (
              <div className="grid grid-cols-3 gap-1.5">
                {(project.photos || []).slice(0, 6).map((ph) => (
                  <div
                    key={ph.id}
                    className="aspect-video rounded-lg overflow-hidden bg-[var(--bench-input)] border border-[color:var(--bench-border)] relative group"
                  >
                    <img
                      src={ph.url}
                      alt={ph.caption}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-slate-400">No site photos yet.</p>
            )}

            <form onSubmit={handleAddPlanRecord} className="flex gap-1.5 pt-1 border-t border-[color:var(--bench-border)]">
              <input
                type="text"
                value={newPlanName}
                onChange={(e) => setNewPlanName(e.target.value)}
                placeholder="Register consent plan (e.g. A102 Roof Plan)"
                className="flex-1 min-h-[44px] sm:min-h-0 sm:h-8 px-2.5 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)] text-xs text-slate-200 placeholder-slate-400 focus:outline-none focus:border-sky-500"
              />
              <button
                type="submit"
                className="min-h-[44px] sm:min-h-0 sm:h-8 px-3 rounded-lg bg-[var(--bench-elevated)] hover:bg-slate-700 border border-[color:var(--bench-border)] text-slate-100 text-xs font-semibold flex items-center gap-1 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add</span>
              </button>
            </form>

            {(project.architecturalPlans || []).length > 0 && (
              <div className="space-y-1 max-h-28 overflow-y-auto overscroll-contain">
                {(project.architecturalPlans || []).map((pl) => (
                  <div
                    key={pl.id}
                    className="px-2 py-1.5 rounded-lg bg-[var(--bench-input)] border border-[color:var(--bench-border)] flex items-center justify-between text-[11px]"
                  >
                    <span className="truncate text-slate-200 font-medium">
                      {pl.sheetNumber ? `${pl.sheetNumber} · ` : ''}
                      {pl.title}
                    </span>
                    <span className="text-slate-400 font-mono shrink-0">{pl.scale || 'PDF'}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
