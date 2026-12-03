import React, { useMemo, useState } from 'react';
import { Box, Compass, Eye } from 'lucide-react';
import { Project, Quote } from '../../types/crm';
import { RoofLevel, RoofOutline, RoofPlane, SkeletonLine, WallPlan } from '../../types/exactRoofing';
import { ExactRoofing3DViewer } from '../exactroofing/ExactRoofing3DViewer';
import { ArchitecturalSvgDiagram } from '../ArchitecturalSvgDiagram';
import { resolveColorsteelSwatch } from '../exactroofing/three/roofMaterials';
import { extractModelMetrics } from '../../utils/jobStages';
import { evaluateRoofCompliance } from '../../data/nzRoofingProfiles';

interface Props {
  project: Project;
  activeQuote?: Quote;
}

export const ClientPortalRoofView: React.FC<Props> = ({ project, activeQuote }) => {
  const model = (project.roofPlanModel || {}) as Record<string, any>;
  const planes: RoofPlane[] = useMemo(
    () => (Array.isArray(model.planes) ? model.planes : []),
    [model.planes]
  );
  const levels: RoofLevel[] | undefined = useMemo(
    () => (Array.isArray(model.levels) && model.levels.length > 0 ? model.levels : undefined),
    [model.levels]
  );
  const outline: RoofOutline | undefined = useMemo(
    () => model.outline || levels?.[0]?.outline,
    [model.outline, levels]
  );
  const skeleton: SkeletonLine[] = useMemo(
    () => (Array.isArray(model.skeleton) ? model.skeleton : []),
    [model.skeleton]
  );
  const wallPlan: WallPlan | null = model.wallPlan || null;

  const has3DModel = Boolean(planes.length > 0 && outline && outline.points?.length >= 3);
  const [viewMode, setViewMode] = useState<'3d' | 'site'>(has3DModel ? '3d' : 'site');

  const metrics = useMemo(() => extractModelMetrics(project), [project]);
  const effectiveProfile = activeQuote?.profile || project.profile;
  const effectiveColor = activeQuote?.colorName || project.colorName;
  const compliance = useMemo(
    () =>
      evaluateRoofCompliance({
        profileName: effectiveProfile,
        materialName: activeQuote?.material || project.material,
        windZone: project.windZone,
        exposureZone: project.exposureZone,
        pitchDeg: metrics.pitchDeg,
        maxRunM: metrics.maxRunM
      }),
    [
      effectiveProfile,
      activeQuote?.material,
      project.material,
      project.windZone,
      project.exposureZone,
      metrics.pitchDeg,
      metrics.maxRunM
    ]
  );

  const swatch = useMemo(() => resolveColorsteelSwatch(effectiveColor), [effectiveColor]);

  return (
    <section className="rounded-xl bg-[#0c1220] border border-slate-800 overflow-hidden">
      {/* Compact Hero Switcher Header */}
      <div className="px-3.5 py-2.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className="w-3.5 h-3.5 rounded-full border border-white/30 shrink-0"
            style={{ backgroundColor: swatch.hex }}
          />
          <div className="min-w-0">
            <div className="text-xs font-bold text-white truncate">
              {compliance.spec.displayName} · {swatch.name}
            </div>
            <div className="text-[11px] text-slate-400 font-mono tabular-nums truncate">
              {metrics.areaM2} m² · {metrics.pitchDeg}° pitch · {project.windZone} wind zone
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-950 border border-slate-800">
          {has3DModel && (
            <button
              type="button"
              onClick={() => setViewMode('3d')}
              className={`h-8 px-2.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
                viewMode === '3d'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              <span>Proposed 3D</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setViewMode('site')}
            className={`h-8 px-2.5 rounded-md text-xs font-semibold flex items-center gap-1.5 cursor-pointer ${
              viewMode === 'site'
                ? 'bg-sky-600 text-white'
                : 'text-slate-400 hover:text-white'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span>{has3DModel ? 'Roof Spec View' : 'Site View'}</span>
          </button>
        </div>
      </div>

      {/* Viewport */}
      {has3DModel && viewMode === '3d' && outline ? (
        <div className="h-[340px] sm:h-[430px] w-full relative">
          <ExactRoofing3DViewer
            outline={outline}
            skeleton={skeleton}
            planes={planes}
            levels={levels}
            wallPlan={wallPlan}
            roofProfileName={effectiveProfile}
            coilColorName={effectiveColor}
            portalMode
            portalTitle="Proposed Roof"
          />
          <div className="sr-only">Orbit or pinch to inspect your proposed roof geometry</div>
        </div>
      ) : (
        <div className="p-4 sm:p-6 bg-slate-950/70 flex flex-col md:flex-row items-center gap-5">
          <div className="w-full md:w-1/2 rounded-xl overflow-hidden border border-slate-800 bg-white p-3">
            <ArchitecturalSvgDiagram profile={effectiveProfile} />
          </div>

          <div className="w-full md:w-1/2 space-y-3 text-xs">
            <div className="inline-flex items-center gap-1.5 text-sky-300 font-semibold">
              <Eye className="w-4 h-4" />
              <span>
                {has3DModel
                  ? 'Architectural profile & site specification'
                  : 'Model in progress — preliminary site specification'}
              </span>
            </div>

            <p className="text-slate-300 leading-relaxed">
              {compliance.spec.plainEnglishWhy}
            </p>

            <div className="grid grid-cols-2 gap-2 pt-1 tabular-nums">
              <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                <span className="text-[11px] text-slate-400 block">Effective Cover</span>
                <span className="font-mono font-bold text-white">
                  {compliance.spec.effectiveCoverDisplay}
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                <span className="text-[11px] text-slate-400 block">Min NZMRM Pitch</span>
                <span className="font-mono font-bold text-white">
                  {compliance.spec.minPitchDeg}° (Roof: {metrics.pitchDeg}°)
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                <span className="text-[11px] text-slate-400 block">Steel Thickness</span>
                <span className="font-mono font-bold text-white">
                  {compliance.selectedGaugeMm} BMT
                </span>
              </div>
              <div className="p-2.5 rounded-lg bg-slate-900 border border-slate-800">
                <span className="text-[11px] text-slate-400 block">Selected Colour</span>
                <span className="font-semibold text-white flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full inline-block border border-white/30"
                    style={{ backgroundColor: swatch.hex }}
                  />
                  <span>{swatch.name}</span>
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
