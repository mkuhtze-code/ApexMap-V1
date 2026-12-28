import React, { useMemo, useState } from 'react';
import { FlashingProfile, Project } from '../../types/crm';
import {
  AssignableRoofLine,
  RoofBomSummary,
  RoofFlashingAssignment
} from '../../types/exactRoofing';
import { ProfileThumbnail } from '../FlashingWorkshop';
import {
  getFlashingKindDisplayLabel,
  groupFlashingScheduleLines
} from '../../utils/exactRoofingFlashingBridge';
import { Check, CheckCircle2, Lock, MapPin, PenTool, Ruler } from 'lucide-react';

interface Props {
  project?: Project;
  assignableLines: AssignableRoofLine[];
  assignments: RoofFlashingAssignment[];
  libraryProfiles: FlashingProfile[];
  bom: RoofBomSummary;
}

export const ContractorFlashingGuide: React.FC<Props> = ({
  project,
  assignableLines,
  assignments,
  libraryProfiles,
  bom
}) => {
  const [installedIds, setInstalledIds] = useState<string[]>([]);

  const toggleInstalled = (id: string) => {
    setInstalledIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const assignmentMap = useMemo(() => {
    const map = new Map<string, RoofFlashingAssignment>();
    assignments.forEach((a) => map.set(a.lineId, a));
    return map;
  }, [assignments]);

  const groupedSchedule = useMemo(
    () => groupFlashingScheduleLines(assignments, libraryProfiles, project?.colorName || 'FlaxPod'),
    [assignments, libraryProfiles, project?.colorName]
  );

  const unassignedKeyLines = useMemo(
    () => assignableLines.filter((l) => !assignmentMap.has(l.lineId) && l.flashingKind !== 'eave'),
    [assignableLines, assignmentMap]
  );

  return (
    <div className="space-y-4 pb-6 font-sans text-ink">
      {/* Contractor Field Brief Banner */}
      <div className="bg-surface border border-line rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wider text-success">
            <Lock className="w-3.5 h-3.5" />
            <span>Contractor Flashing Guide · Read-Only</span>
          </div>
          <h2 className="text-lg sm:text-xl font-bold text-ink">
            Flashings Install Schedule ({bom.totalFlashingSticks} Sticks · {bom.totalFlashingLm.toFixed(1)} m)
          </h2>
          <p className="text-xs text-muted flex flex-wrap items-center gap-2">
            <span>{project?.title || 'Roof Install Project'}</span>
            {project?.siteAddress && (
              <span className="inline-flex items-center gap-1 text-ink-2">
                <MapPin className="w-3.5 h-3.5 text-cobalt" />
                {project.siteAddress}
              </span>
            )}
            <span>· Finish: {project?.colorName || 'FlaxPod'}</span>
          </p>
          <p data-testid="contractor-guide-purpose" className="text-xs leading-snug text-ink-2">
            Contractor flashing guide. Shows the flashing schedule and each line to fit on site. Next: mark each flashing fitted as you install it.
          </p>
        </div>

        <div className="bg-paper border border-line rounded-xl px-3.5 py-2 text-right shrink-0">
          <div className="text-[11px] font-bold uppercase text-muted">Progress</div>
          <div className="text-base font-bold text-success font-mono tabular-nums">
            {installedIds.length} / {assignments.length} Fitted
          </div>
        </div>
      </div>

      {/* Grouped Yard / Stick Order Summary (Read-Only, Zero $) */}
      {groupedSchedule.length > 0 && (
        <div className="bg-surface border border-line rounded-xl p-4 space-y-2.5">
          <div className="text-xs font-extrabold uppercase tracking-wider text-cobalt">
            Grouped Flashing Stick Schedule ({groupedSchedule.length} SKU / Length Groups)
          </div>
          <div className="overflow-x-auto border border-line rounded-xl">
            <table className="w-full text-left text-xs">
              <thead className="bg-raised text-muted uppercase text-[11px] font-bold border-b border-line">
                <tr>
                  <th className="py-2 px-3">Code</th>
                  <th className="py-2 px-3">Profile &amp; Bends</th>
                  <th className="py-2 px-3">Runs Covered</th>
                  <th className="py-2 px-3 text-right">Qty × Length</th>
                  <th className="py-2 px-3 text-right">Total lm</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line font-mono tabular-nums">
                {groupedSchedule.map((item) => (
                  <tr key={item.groupKey} className="hover:bg-raised">
                    <td className="py-2 px-3 font-bold text-cobalt whitespace-nowrap">
                      {item.productCode}
                    </td>
                    <td className="py-2 px-3 font-sans">
                      <div className="font-bold text-ink">{item.profileName}</div>
                      <div className="text-[11px] font-mono text-muted">
                        {item.girthMm} mm girth · {item.bendCount} bends
                        {item.hasHemCrush ? ' · Crush/Hem' : ''}
                      </div>
                    </td>
                    <td className="py-2 px-3 font-sans text-ink-2">
                      {item.lineLabels.join(', ')}
                    </td>
                    <td className="py-2 px-3 text-right font-bold text-ink whitespace-nowrap">
                      {item.quantity} × {item.pieceLengthMm} mm
                    </td>
                    <td className="py-2 px-3 text-right font-bold text-success whitespace-nowrap">
                      {item.totalLinearMetres.toFixed(2)} lm
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Assigned Flashings Cards (Stranger-Friendly Diagrams + Exact Stick Lengths) */}
      {assignments.length === 0 ? (
        <div className="bg-surface border border-line rounded-xl p-6 text-center space-y-2">
          <PenTool className="w-6 h-6 text-muted mx-auto" />
          <div className="text-sm font-bold text-ink">No custom flashing profiles specified yet</div>
          <p className="text-xs text-muted">
            Key roof lines and their site lengths are listed below for reference. To add flashings, assign them in Measure or the Flashing Workshop, then return here.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          {assignments.map((assign) => {
            const matchedProfile = libraryProfiles.find((p) => p.id === assign.profileId);
            const isDone = installedIds.includes(assign.id);
            return (
              <div
                key={assign.id}
                onClick={() => toggleInstalled(assign.id)}
                className={`p-3.5 rounded-xl border transition-all cursor-pointer space-y-3 ${
                  isDone
                    ? 'bg-success-tint border-success/30'
                    : 'bg-surface border-line hover:border-line-strong'
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {matchedProfile && (
                      <div className="w-24 shrink-0 bg-surface rounded-xl overflow-hidden border border-line">
                        <ProfileThumbnail profile={matchedProfile} />
                      </div>
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[11px] font-bold uppercase tracking-wider text-cobalt">
                        {getFlashingKindDisplayLabel(assign.flashingKind)}
                      </div>
                      <div className="text-sm font-bold text-ink truncate">{assign.lineLabel}</div>
                      <div className="text-xs font-semibold text-ink-2 truncate">
                        {assign.profileName}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    className={`min-h-[44px] px-3 rounded-xl text-xs font-extrabold flex items-center gap-1.5 shrink-0 border ${
                      isDone
                        ? 'bg-success text-white border-success'
                        : 'bg-surface text-ink border-line-strong'
                    }`}
                  >
                    {isDone ? <CheckCircle2 className="w-4 h-4" /> : <Check className="w-3.5 h-3.5 text-muted" />}
                    <span>{isDone ? 'Fitted' : 'Mark Fitted'}</span>
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums bg-paper border border-line rounded-xl p-2.5">
                  <div>
                    <div className="text-[11px] font-sans text-muted">Pieces Needed</div>
                    <div className="font-bold text-ink">
                      {assign.quantity} × {assign.pieceLengthLm.toFixed(2)} m
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-sans text-muted">Total Run</div>
                    <div className="font-bold text-success">
                      {assign.totalLinearMetres.toFixed(1)} lm
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-sans text-muted">Blank / Colour</div>
                    <div className="font-bold text-ink-2 truncate">
                      {assign.developedBlankWidthMm || 350} mm · {assign.colorName || 'Match'}
                    </div>
                  </div>
                </div>

                {assign.notes && (
                  <div className="text-[11px] text-ink-2 bg-paper rounded-xl px-3 py-2 border border-line">
                    <strong className="text-ink-2">Install Note:</strong> {assign.notes}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Structural Line Lengths Reference (read-only) */}
      {unassignedKeyLines.length > 0 && (
        <div className="bg-surface border border-line rounded-xl p-4 space-y-2.5">
          <div className="text-xs font-extrabold uppercase tracking-wider text-muted flex items-center gap-1.5">
            <Ruler className="w-3.5 h-3.5" />
            <span>Additional Roof Edge &amp; Line Measurements</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {unassignedKeyLines.map((line) => (
              <div
                key={line.lineId}
                className="p-2.5 rounded-xl bg-paper border border-line flex items-center justify-between gap-2 text-xs"
              >
                <div className="min-w-0">
                  <div className="font-bold text-ink truncate">{line.label}</div>
                  <div className="text-[11px] text-muted">
                    {getFlashingKindDisplayLabel(line.flashingKind)} · {line.recommendedQuantity} × {line.recommendedPieceLengthM.toFixed(2)} m
                  </div>
                </div>
                <span className="font-mono font-bold text-cobalt shrink-0 tabular-nums">
                  {line.trueSlopeLengthM.toFixed(2)} m
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
