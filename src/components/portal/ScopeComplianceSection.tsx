import React, { useMemo } from 'react';
import { AlertTriangle, Award, Check, ShieldCheck } from 'lucide-react';
import { Project, Quote } from '../../types/crm';
import { evaluateRoofCompliance } from '../../data/nzRoofingProfiles';
import { extractModelMetrics } from '../../utils/jobStages';

interface Props {
  project: Project;
  activeQuote?: Quote;
}

export const ScopeComplianceSection: React.FC<Props> = ({ project, activeQuote }) => {
  const metrics = useMemo(() => extractModelMetrics(project), [project]);
  const profileName = activeQuote?.profile || project.profile;
  const materialName = activeQuote?.material || project.material;

  const compliance = useMemo(
    () =>
      evaluateRoofCompliance({
        profileName,
        materialName,
        windZone: project.windZone,
        exposureZone: project.exposureZone,
        pitchDeg: metrics.pitchDeg,
        maxRunM: metrics.maxRunM
      }),
    [profileName, materialName, project.windZone, project.exposureZone, metrics.pitchDeg, metrics.maxRunM]
  );

  return (
    <div className="space-y-4 text-xs">
      {/* Plain-English System Summary */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Selected System &amp; Why It Fits Your Home
          </div>
          <div className="text-sm font-bold text-white">
            {compliance.spec.displayName} · {compliance.selectedGaugeMm} BMT
          </div>
          <p className="text-slate-300 leading-relaxed">
            {compliance.spec.plainEnglishWhy}
          </p>
          <p className="text-slate-400 leading-relaxed">
            Chosen for <strong className="text-slate-200">{project.windZone}</strong> wind zone and{' '}
            <strong className="text-slate-200">{metrics.pitchDeg}°</strong> roof pitch ({project.exposureZone}).{' '}
            {compliance.gaugeRationale}
          </p>
          <div className="pt-1 grid grid-cols-2 gap-2 text-[11px] tabular-nums">
            <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
              <span className="text-slate-500 block">Effective Cover</span>
              <span className="font-mono font-semibold text-slate-100">
                {compliance.spec.effectiveCoverDisplay}
              </span>
            </div>
            <div className="p-2 rounded-lg bg-slate-900 border border-slate-800">
              <span className="text-slate-500 block">Supplier &amp; Coating</span>
              <span className="font-semibold text-slate-100 truncate block">
                {compliance.spec.supplier}
              </span>
            </div>
          </div>
        </div>

        {/* Compliance & Flashing Standards */}
        <div className="p-3.5 rounded-xl bg-slate-950/80 border border-slate-800 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              NZBC E2/AS1 &amp; NZMRM Compliance
            </span>
            {compliance.pitchConflict ? (
              <span className="text-[11px] font-semibold text-amber-300 flex items-center gap-1">
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Pitch review</span>
              </span>
            ) : (
              <span className="text-[11px] font-semibold text-emerald-400 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Verified</span>
              </span>
            )}
          </div>

          {compliance.pitchConflict && (
            <div className="p-2.5 rounded-lg bg-amber-950/40 border border-amber-500/40 text-amber-200">
              {compliance.pitchMessage}
            </div>
          )}

          <ul className="space-y-1.5 text-slate-300">
            {compliance.complianceBullets.map((item, idx) => (
              <li key={idx} className="flex items-start gap-2">
                <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0 mt-0.5" />
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* Warranty Stack + LBP Sign-off */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
        <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
          <div className="text-[11px] font-semibold text-slate-400">
            Material Warranty
          </div>
          <div className="font-bold text-white mt-0.5">{compliance.coatingBrand}</div>
          <p className="text-[11px] text-slate-400 mt-1">
            {compliance.coatingGradeSummary}
          </p>
        </div>

        <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
          <div className="text-[11px] font-semibold text-slate-400">
            Workmanship Guarantee
          </div>
          <div className="font-bold text-white mt-0.5">Archtech 10-Year Weather-Tight</div>
          <p className="text-[11px] text-slate-400 mt-1">
            Full weatherproofing workmanship warranty covering flashings, fixings, and seams.
          </p>
        </div>

        <div className="p-3 rounded-xl bg-slate-900/80 border border-slate-800">
          <div className="text-[11px] font-semibold text-slate-400 flex items-center gap-1">
            <Award className="w-3.5 h-3.5 text-sky-400" />
            <span>Licensed Building Practitioner</span>
          </div>
          <div className="font-bold text-white mt-0.5">Marcus Kuhtze · BP134821</div>
          <p className="text-[11px] text-slate-400 mt-1">
            Record of Work &amp; Producer Statement (PS3) issued on completion for Council CCC.
          </p>
        </div>
      </div>
    </div>
  );
};
