import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Check,
  ChevronDown,
  ChevronUp,
  ShieldCheck
} from 'lucide-react';
import { Project, Quote } from '../../types/crm';
import { evaluateRoofCompliance } from '../../data/nzRoofingProfiles';
import { extractModelMetrics } from '../../utils/jobStages';

interface Props {
  project: Project;
  activeQuote?: Quote;
}

export const ScopeComplianceSection: React.FC<Props> = ({ project, activeQuote }) => {
  const [showDesignWhy, setShowDesignWhy] = useState(false);
  const metrics = useMemo(() => extractModelMetrics(project), [project]);
  const profileName = activeQuote?.profile || project.profile;
  const materialName = activeQuote?.material || project.material;
  const colorName = activeQuote?.colorName || project.colorName;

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
    <div className="space-y-3 text-xs">
      {/* Compact Scope Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 tabular-nums">
        <div className="p-2.5 rounded-lg bg-raised border border-line">
          <span className="text-[11px] text-muted block">Profile</span>
          <span className="font-semibold text-ink truncate block">{compliance.spec.displayName}</span>
        </div>
        <div className="p-2.5 rounded-lg bg-raised border border-line">
          <span className="text-[11px] text-muted block">Cover</span>
          <span className="font-mono font-semibold text-ink">{compliance.spec.effectiveCoverDisplay}</span>
        </div>
        <div className="p-2.5 rounded-lg bg-raised border border-line">
          <span className="text-[11px] text-muted block">Steel BMT</span>
          <span className="font-mono font-semibold text-ink">{compliance.selectedGaugeMm}</span>
        </div>
        <div className="p-2.5 rounded-lg bg-raised border border-line">
          <span className="text-[11px] text-muted block">Colour</span>
          <span className="font-semibold text-ink truncate block">{colorName}</span>
        </div>
        <div className="p-2.5 rounded-lg bg-raised border border-line">
          <span className="text-[11px] text-muted block">Pitch</span>
          <span className="font-mono font-semibold text-ink">
            {metrics.pitchDeg} ° <span className="text-muted font-normal">({compliance.spec.minPitchDeg} ° min)</span>
          </span>
        </div>
        <div className="p-2.5 rounded-lg bg-raised border border-line">
          <span className="text-[11px] text-muted block">Wind Zone</span>
          <span className="font-semibold text-ink truncate block">{project.windZone}</span>
        </div>
      </div>

      {/* Concise Compliance & Optional Rationale */}
      <div className="p-3 rounded-xl bg-raised border border-line space-y-2">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-muted">
            NZBC E2/AS1 &amp; NZMRM
          </span>
          {compliance.pitchConflict ? (
            <span className="text-[11px] font-semibold text-warning flex items-center gap-1">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Pitch review</span>
            </span>
          ) : (
            <span className="text-[11px] font-semibold text-success flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>Verified</span>
            </span>
          )}
        </div>

        <ul className="space-y-1 text-ink-2">
          {compliance.complianceBullets.slice(0, 3).map((item, idx) => (
            <li key={idx} className="flex items-start gap-2">
              <Check className="w-3.5 h-3.5 text-success shrink-0 mt-0.5" />
              <span>{item}</span>
            </li>
          ))}
        </ul>

        <button
          type="button"
          onClick={() => setShowDesignWhy((v) => !v)}
          className="min-h-11 pt-1.5 border-t border-line w-full flex items-center justify-between text-left text-xs font-medium text-muted hover:text-ink cursor-pointer md:min-h-0"
        >
          <span>Why this design</span>
          {showDesignWhy ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>

        {showDesignWhy && (
          <div className="text-[11px] text-muted space-y-1 pt-0.5 leading-relaxed">
            <p>{compliance.spec.plainEnglishWhy}</p>
            <p>{compliance.gaugeRationale}</p>
          </div>
        )}
      </div>

      {/* Compact Warranty & LBP Trust Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div className="px-3 py-2.5 rounded-xl bg-raised border border-line">
          <div className="text-[11px] text-muted">Material Warranty</div>
          <div className="font-bold text-ink mt-0.5">{compliance.coatingBrand}</div>
          <div className="text-[11px] text-muted truncate">{compliance.coatingGradeSummary}</div>
        </div>

        <div className="px-3 py-2.5 rounded-xl bg-raised border border-line">
          <div className="text-[11px] text-muted">Workmanship</div>
          <div className="font-bold text-ink mt-0.5">10-Year Weather-Tight</div>
          <div className="text-[11px] text-muted truncate">Flashings, fixings &amp; seams</div>
        </div>

        <div className="px-3 py-2.5 rounded-xl bg-raised border border-line">
          <div className="text-[11px] text-muted flex items-center gap-1">
            <Award className="w-3 h-3 text-cobalt" />
            <span>LBP Sign-off</span>
          </div>
          <div className="font-bold text-ink mt-0.5">Marcus Kuhtze · BP134821</div>
          <div className="text-[11px] text-muted truncate">Record of Work &amp; PS3</div>
        </div>
      </div>
    </div>
  );
};
