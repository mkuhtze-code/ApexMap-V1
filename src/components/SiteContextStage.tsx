import React, { useMemo, useRef, useState } from 'react';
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
import { Button, Card, CardHeader, EmptyState, Field, Input, Select, StatusChip } from '../ui/primitives';
import { UI_FOCUS_RING } from '../ui/tokens';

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
  const companySettings = useCompanySettings();
  const modelMetrics = useMemo(() => extractModelMetrics(project), [project]);
  const [newPlanName, setNewPlanName] = useState('');
  const [showComplianceDetails, setShowComplianceDetails] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);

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
    setPhotoError(null);
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) {
        setPhotoError('The photo could not be read. Try another image.');
        return;
      }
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
    reader.onerror = () => setPhotoError('The photo could not be read. Try another image.');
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
    <div data-testid="site-context" className="app-page flex flex-1 min-h-0 flex-col overflow-y-auto overscroll-contain bg-paper text-ink max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_summary]:min-h-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11">
      <div className="grid w-full grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Left: Core Site & Spec Form */}
        <div className="space-y-4 lg:col-span-8">
          {/* Quick Intake Launchers */}
          <Card className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex flex-wrap items-center gap-2">
              <MapPin aria-hidden="true" className="h-4 w-4 shrink-0 text-cobalt" />
              <span className="text-sm font-semibold text-ink">Roof intake</span>
              <span className="font-mono text-xs tabular-nums text-muted">
                · {modelMetrics.hasPlanes ? `${modelMetrics.areaM2} m² · ${modelMetrics.planeCount} faces` : 'No model'}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button variant="secondary" size="sm" onClick={() => onLaunchMeasure('aerial')}>
                <Compass aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Aerial</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={() => onLaunchMeasure('plan_triage')}>
                <FileUp aria-hidden="true" className="h-3.5 w-3.5 text-muted" />
                <span>Plan triage</span>
              </Button>
              <Button variant="secondary" size="sm" onClick={() => onLaunchMeasure(null)}>
                <Ruler aria-hidden="true" className="h-3.5 w-3.5 text-muted" />
                <span>Measure studio</span>
              </Button>
            </div>
          </Card>

          {/* Site & Client Details */}
          <Card>
            <CardHeader title="Site & client context" meta={project.projectNumber} />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Site address (primary ID)" htmlFor="site-address" className="sm:col-span-2">
                <Input
                  id="site-address"
                  type="text"
                  value={project.siteAddress}
                  onChange={(e) => patch({ siteAddress: e.target.value })}
                />
              </Field>
              <Field label="Region / council" htmlFor="site-region">
                <Input
                  id="site-region"
                  type="text"
                  value={project.region}
                  onChange={(e) => patch({ region: e.target.value })}
                />
              </Field>
              <Field label="Client name" htmlFor="site-client-name">
                <Input
                  id="site-client-name"
                  type="text"
                  value={project.clientName}
                  onChange={(e) => patch({ clientName: e.target.value })}
                />
              </Field>
              <Field label="Client email" htmlFor="site-client-email">
                <Input
                  id="site-client-email"
                  type="email"
                  value={project.clientEmail}
                  onChange={(e) => patch({ clientEmail: e.target.value })}
                />
              </Field>
              <Field label="Phone / builder" htmlFor="site-client-phone">
                <Input
                  id="site-client-phone"
                  type="text"
                  value={project.clientPhone || project.builder || ''}
                  onChange={(e) => patch({ clientPhone: e.target.value })}
                  placeholder="Phone or builder contact"
                />
              </Field>
            </div>
          </Card>

          {/* Roof Specification & NZ Conditions */}
          <Card>
            <CardHeader
              title="NZ roofing specification"
              meta={
                modelMetrics.hasPlanes
                  ? `${modelMetrics.areaM2} m² (${modelMetrics.planeCount} faces)`
                  : `${project.roofAreaM2 || 0} m² est.`
              }
            />
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Field label="Roofing profile" htmlFor="site-profile">
                <Select
                  id="site-profile"
                  value={project.profile}
                  onChange={(e) => patch({ profile: e.target.value as RoofingProfile })}
                >
                  {MODULAR_TRAY_PROFILES.map((p) => (
                    <option key={p.profile} value={p.profile}>
                      {p.profile}
                    </option>
                  ))}
                  {!MODULAR_TRAY_PROFILES.some((p) => p.profile === project.profile) && (
                    <option value={project.profile}>{project.profile}</option>
                  )}
                </Select>
              </Field>

              <Field label="Coil coating / substrate" htmlFor="site-material">
                <Select
                  id="site-material"
                  value={project.material}
                  onChange={(e) => patch({ material: e.target.value as CoilMaterial })}
                >
                  {MODULAR_COIL_MATERIALS.map((m) => (
                    <option key={m.material} value={m.material}>
                      {m.material}
                    </option>
                  ))}
                  {!MODULAR_COIL_MATERIALS.some((m) => m.material === project.material) && (
                    <option value={project.material}>{project.material}</option>
                  )}
                </Select>
              </Field>

              <Field label="Colorsteel® / finish colour" htmlFor="site-colour">
                <Input
                  id="site-colour"
                  list="nz-colorsteel-swatches"
                  value={project.colorName}
                  onChange={(e) => patch({ colorName: e.target.value })}
                />
                <datalist id="nz-colorsteel-swatches">
                  {(companySettings.catalogueDefaults.colours.length > 0
                    ? companySettings.catalogueDefaults.colours
                    : COMMON_COLOURS
                  ).map((c) => (
                    <option key={c} value={c} />
                  ))}
                </datalist>
              </Field>

              <Field label="NZS 3604 wind zone" htmlFor="site-wind-zone">
                <Select
                  id="site-wind-zone"
                  value={project.windZone}
                  onChange={(e) => patch({ windZone: e.target.value as WindZone })}
                >
                  {WIND_ZONES.map((wz) => (
                    <option key={wz} value={wz}>
                      {wz}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Durability exposure zone" htmlFor="site-exposure-zone">
                <Select
                  id="site-exposure-zone"
                  value={project.exposureZone}
                  onChange={(e) => patch({ exposureZone: e.target.value as ExposureZone })}
                >
                  {EXPOSURE_ZONES.map((ez) => (
                    <option key={ez} value={ez}>
                      {ez}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Primary pitch (°)" htmlFor="site-pitch">
                <Input
                  id="site-pitch"
                  type="number"
                  min={1}
                  max={75}
                  step={0.5}
                  value={project.roofPitchDegrees ?? modelMetrics.pitchDeg}
                  onChange={(e) =>
                    patch({ roofPitchDegrees: Math.max(1, Number(e.target.value) || 0) })
                  }
                  className="font-mono tabular-nums"
                />
              </Field>

              <Field label="Work category" htmlFor="site-category">
                <Select
                  id="site-category"
                  value={project.category || 'Residential Re-Roof'}
                  onChange={(e) =>
                    patch({
                      category: e.target.value as ProjectCategory,
                      isReRoof: e.target.value === 'Residential Re-Roof'
                    })
                  }
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Existing roof" htmlFor="site-existing-roof">
                <Select
                  id="site-existing-roof"
                  value={project.existingRoofType || 'Corrugated Iron'}
                  onChange={(e) =>
                    patch({ existingRoofType: e.target.value as ExistingRoofType })
                  }
                >
                  {EXISTING_ROOF_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </Select>
              </Field>

              <Field label="Estimated roof area (m²)" htmlFor="site-area">
                <Input
                  id="site-area"
                  type="number"
                  min={1}
                  step={1}
                  value={project.roofAreaM2 || 0}
                  onChange={(e) =>
                    patch({ roofAreaM2: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="font-mono tabular-nums"
                />
              </Field>
            </div>
          </Card>
        </div>

        {/* Right: Live NZ Compliance & Site Files */}
        <div className="space-y-4 lg:col-span-4">
          {/* Canonical Profile Spec & Conflict Panel */}
          <Card className={compliance.pitchConflict ? 'border-warning/40' : undefined}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                {compliance.pitchConflict ? (
                  <AlertTriangle aria-hidden="true" className="h-4 w-4 shrink-0 text-warning" />
                ) : (
                  <ShieldCheck aria-hidden="true" className="h-4 w-4 shrink-0 text-success" />
                )}
                <span className="truncate text-sm font-semibold text-ink">
                  {compliance.spec.displayName}
                </span>
              </div>
              <StatusChip tone={compliance.pitchConflict ? 'due' : 'done'}>
                {compliance.pitchConflict ? 'Pitch conflict' : 'Compliant'}
              </StatusChip>
            </div>

            {/* Calm spec rows */}
            <dl className="mt-3 divide-y divide-line rounded-md border border-line bg-raised text-xs tabular-nums">
              <div className="flex items-center justify-between gap-3 px-3 py-2">
                <dt className="text-muted">Cover</dt>
                <dd className="font-mono font-semibold text-ink">{compliance.spec.effectiveCoverDisplay}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-2">
                <dt className="text-muted">Min / roof pitch</dt>
                <dd className={`font-mono font-semibold ${compliance.pitchConflict ? 'text-warning' : 'text-ink'}`}>
                  {compliance.spec.minPitchDeg} ° / {project.roofPitchDegrees ?? modelMetrics.pitchDeg} °
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-2">
                <dt className="text-muted">Gauge</dt>
                <dd className="font-mono font-semibold text-ink">{compliance.selectedGaugeMm}</dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-3 py-2">
                <dt className="text-muted">Wind</dt>
                <dd className="truncate font-semibold text-ink">{project.windZone}</dd>
              </div>
            </dl>

            {compliance.gaugeUpgradeSuggested && (
              <div className="mt-3 flex items-center gap-2 rounded-md border border-warning/30 bg-warning-tint px-3 py-2 text-xs text-warning">
                <Wind aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                <span>Recommend {compliance.recommendedGaugeMm} for {project.windZone} wind</span>
              </div>
            )}

            <ul className="mt-3 space-y-1.5 text-xs text-ink-2">
              {compliance.complianceBullets.slice(0, 2).map((b, i) => (
                <li key={i} className="flex items-start gap-2">
                  <CheckCircle2 aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success" />
                  <span>{b}</span>
                </li>
              ))}
            </ul>

            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-3 w-full justify-between border-t border-line pt-3"
              aria-expanded={showComplianceDetails}
              onClick={() => setShowComplianceDetails((v) => !v)}
            >
              <span>Compliance details</span>
              {showComplianceDetails ? (
                <ChevronUp aria-hidden="true" className="h-3.5 w-3.5" />
              ) : (
                <ChevronDown aria-hidden="true" className="h-3.5 w-3.5" />
              )}
            </Button>

            {showComplianceDetails && (
              <div className="mt-2 space-y-1.5 text-xs text-ink-2">
                <p>{compliance.pitchMessage}</p>
                <p>{compliance.gaugeRationale}</p>
              </div>
            )}
          </Card>

          {/* Site Photos & Plan Register */}
          <Card>
            <div className="mb-3 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-ink">Site photos &amp; plans</h3>
              <div>
                <input
                  ref={photoInputRef}
                  id="site-context-photo"
                  type="file"
                  accept="image/*"
                  onChange={handleUploadSitePhoto}
                  className="hidden"
                />
                <Button variant="secondary" size="sm" onClick={() => photoInputRef.current?.click()}>
                  <Upload aria-hidden="true" className="h-3.5 w-3.5 text-muted" />
                  <span>Add photo</span>
                </Button>
              </div>
            </div>
            {photoError && (
              <p role="alert" className="mb-2 rounded-md border border-danger/30 bg-danger-tint px-3 py-2 text-xs text-danger">
                {photoError}
              </p>
            )}

            {(project.photos || []).length > 0 ? (
              <div className="grid grid-cols-3 gap-2">
                {(project.photos || []).slice(0, 6).map((ph) => (
                  <div
                    key={ph.id}
                    className="relative aspect-video overflow-hidden rounded-md border border-line bg-sunken"
                  >
                    <img
                      src={ph.url}
                      alt={ph.caption}
                      className="h-full w-full object-cover"
                    />
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted">No site photos yet.</p>
            )}

            <form onSubmit={handleAddPlanRecord} className="mt-3 flex gap-2 border-t border-line pt-3">
              <Input
                type="text"
                value={newPlanName}
                onChange={(e) => setNewPlanName(e.target.value)}
                placeholder="Register consent plan (e.g. A102 Roof Plan)"
                aria-label="New plan name"
                className="min-w-0 flex-1"
              />
              <Button type="submit" variant="secondary" size="sm">
                <Plus aria-hidden="true" className="h-3.5 w-3.5" />
                <span>Add</span>
              </Button>
            </form>

            {(project.architecturalPlans || []).length > 0 ? (
              <div className="mt-3 max-h-40 divide-y divide-line overflow-y-auto overscroll-contain rounded-md border border-line">
                {(project.architecturalPlans || []).map((pl) => (
                  <div key={pl.id} className="flex items-center justify-between gap-2 px-3 py-2 text-xs">
                    <span className="truncate font-medium text-ink">
                      {pl.sheetNumber ? `${pl.sheetNumber} · ` : ''}
                      {pl.title}
                    </span>
                    <span className="shrink-0 font-mono text-muted">{pl.scale || 'PDF'}</span>
                  </div>
                ))}
              </div>
            ) : (
              <EmptyState
                title="No plans registered yet."
                description="Add a consent drawing above to keep it with the site record."
                className="mt-3 py-4"
              />
            )}
          </Card>
        </div>
      </div>
    </div>
  );
};
