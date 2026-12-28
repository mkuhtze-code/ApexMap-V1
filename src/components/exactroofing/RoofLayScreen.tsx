import React, { useEffect, useMemo, useState } from 'react';
import type { LayoutResult, RoofPlane } from '../../types/exactRoofing';
import type { OffcutPlanSection, OffcutSiteOverride } from '../../types/offcutPlan';
import {
  buildOffcutSections,
  offcutSectionPlanPolygon
} from '../../utils/offcutPlan/offcutSections';
import { resolveProfileRule } from '../../utils/offcutPlan/config';
import { getCachedOffcutConfig } from '../../utils/offcutPlan/settings';
import type { WallProfile } from '../../types/wallProfiles';
import { describeProfileLayRule, offcutRuleForProfile } from '../../utils/offcutProfileRuntime';
import { findLongestFacePlane } from '../../utils/exactRoofingEngine';
import { Button, Card, CardHeader, Field, PageHeader, Textarea, cn } from '../../ui/primitives';
import { OffcutSectionList } from './OffcutSectionList';
import { FACE_SWATCH_PX, faceHexFor, formatLengthM } from '../../ui/measureFormat';

interface RoofLayScreenProps {
  layout: LayoutResult | null;
  planes: RoofPlane[];
  siteOverride?: OffcutSiteOverride;
  profileKey: string;
  /** Active supplier library profile for this job. Drives the values shown here. */
  profile?: WallProfile | null;
  layoutComputing?: boolean;
  projectTitle?: string;
  siteAddress?: string;
  /** True when the saved layout plan only exists in projects.metadata. */
  revisionUnknown?: boolean;
  onApply: (next: OffcutSiteOverride) => void;
}

function centroid(points: Array<{ x: number; y: number }>): { x: number; y: number } {
  if (points.length === 0) return { x: 0, y: 0 };
  return {
    x: points.reduce((sum, p) => sum + p.x, 0) / points.length,
    y: points.reduce((sum, p) => sum + p.y, 0) / points.length
  };
}

function plainFaceName(name: string | undefined, code: string): string {
  if (!name) return code;
  const parts = name.split('·');
  return (parts[parts.length - 1] || name).trim() || code;
}

/**
 * Light site screen for the roof lay. The crew can read the install sequence,
 * start face and reason, directions, offcut blocks at their real destination,
 * the offcut chain and sheet counts on a phone. The leading hand can change
 * the start face and reason, reorder faces and change lay direction where the
 * profile allows it. Every edit has a plain button.
 */
export const RoofLayScreen: React.FC<RoofLayScreenProps> = ({
  layout,
  planes,
  siteOverride,
  profileKey,
  profile,
  layoutComputing = false,
  projectTitle,
  siteAddress,
  revisionUnknown = false,
  onApply
}) => {
  const plan = layout?.offcutPlan;
  const enginePlan = plan && plan.mode === 'engine' ? plan : null;
  const sequence = enginePlan?.installSequence || [];
  const chainLinks = enginePlan?.chainLinks || [];
  const displayPlanes = useMemo(
    () => (layout?.effectivePlanes && layout.effectivePlanes.length > 0 ? layout.effectivePlanes : planes),
    [layout?.effectivePlanes, planes]
  );
  const offcutConfig = useMemo(() => getCachedOffcutConfig(), []);
  const profileRule = useMemo(
    () => (profile ? offcutRuleForProfile(profile) : resolveProfileRule(offcutConfig, profileKey)),
    [profile, offcutConfig, profileKey]
  );
  const layDirectionAllowed = profileRule.symmetric === true;
  const keepLengthMm =
    profileRule.minKeepLengthMm ?? offcutConfig.minKeepLengthMm ?? offcutConfig.minKeepMm;
  const keepWidthMm =
    profileRule.minKeepWidthMm ?? offcutConfig.minKeepWidthMm ?? offcutConfig.minKeepMm;
  const coverWidthMm = profile?.coverWidthMm ?? 762;

  const sections = useMemo(
    () => buildOffcutSections(enginePlan, { planes: displayPlanes, coverWidthMm }),
    [enginePlan, displayPlanes, coverWidthMm]
  );
  const reusedSections = useMemo(
    () => sections.filter((s) => s.kind !== 'mother' && s.kind !== 'spare'),
    [sections]
  );
  const spareSections = useMemo(() => sections.filter((s) => s.kind === 'spare'), [sections]);

  const currentStartCode = enginePlan?.startFaceCode || siteOverride?.startFaceCode || '';
  const savedStartCode = siteOverride?.startFaceCode || '';
  const [selectedStartCode, setSelectedStartCode] = useState(currentStartCode);
  const [draftReason, setDraftReason] = useState(
    enginePlan?.startReason || siteOverride?.reason || ''
  );
  const [error, setError] = useState<string | null>(null);

  const startSyncKey = `${currentStartCode}|${enginePlan?.startReason || ''}|${siteOverride?.reason || ''}`;
  useEffect(() => {
    setSelectedStartCode(currentStartCode);
    setDraftReason(enginePlan?.startReason || siteOverride?.reason || '');
    setError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startSyncKey]);

  const faceOptions = useMemo(() => {
    if (sequence.length > 0) {
      return sequence.map((step) => ({
        faceId: step.faceId,
        faceCode: step.faceCode,
        faceName: step.faceName
      }));
    }
    return displayPlanes.map((plane) => ({
      faceId: plane.id,
      faceCode: plane.code || plane.id,
      faceName: plane.name || plane.code || plane.id
    }));
  }, [sequence, displayPlanes]);

  const baseOverride = (): OffcutSiteOverride => ({ ...(siteOverride || {}), reason: siteOverride?.reason || '' });

  const applyStartFace = () => {
    const face = faceOptions.find((f) => f.faceCode === selectedStartCode);
    if (!face) {
      setError('Choose a start face first.');
      return;
    }
    const reason = draftReason.trim();
    if (!reason) {
      setError('Write why this face starts the job. The reason is saved with the job.');
      return;
    }
    setError(null);
    const next = baseOverride();
    next.startFaceId = face.faceId;
    next.startFaceCode = face.faceCode;
    next.startFaceName = plainFaceName(face.faceName, face.faceCode);
    next.reason = reason;
    if (Array.isArray(next.faceOrder) && next.faceOrder.length > 0) {
      const rest = next.faceOrder.filter((key) => key !== face.faceCode);
      next.faceOrder = [face.faceCode, ...rest];
    }
    onApply(next);
  };

  const clearStartFace = () => {
    setError(null);
    const next = baseOverride();
    delete next.startFaceId;
    delete next.startFaceCode;
    delete next.startFaceName;
    if (!next.priority && !next.accessSide && !next.weather && !next.wind) {
      next.reason = '';
    }
    onApply(next);
  };

  const useLongestFace = () => {
    const longest = findLongestFacePlane(displayPlanes);
    if (!longest) return;
    setError(null);
    const face = faceOptions.find((f) => f.faceId === longest.id);
    const code = face?.faceCode || longest.code || longest.id;
    const next = baseOverride();
    delete next.startFaceId;
    delete next.startFaceCode;
    delete next.startFaceName;
    delete next.faceOrder;
    if (!next.priority && !next.accessSide && !next.weather && !next.wind) {
      next.reason = '';
    }
    onApply(next);
    setSelectedStartCode(code);
    setDraftReason('Default start: longest face (study rule).');
  };

  const moveFace = (index: number, delta: -1 | 1) => {
    const order = sequence.map((s) => s.faceCode);
    const target = index + delta;
    if (target < 0 || target >= order.length) return;
    const nextOrder = [...order];
    [nextOrder[index], nextOrder[target]] = [nextOrder[target], nextOrder[index]];
    const firstFace = sequence.find((s) => s.faceCode === nextOrder[0]);
    const next = baseOverride();
    next.faceOrder = nextOrder;
    if (firstFace) {
      next.startFaceId = firstFace.faceId;
      next.startFaceCode = firstFace.faceCode;
      next.startFaceName = plainFaceName(firstFace.faceName, firstFace.faceCode);
      if (!next.reason) next.reason = 'Install order changed by the leading hand.';
    }
    setError(null);
    onApply(next);
  };

  const resetOrder = () => {
    const next = baseOverride();
    delete next.faceOrder;
    onApply(next);
  };

  const setDirection = (faceCode: string, dir: 'LTR' | 'RTL') => {
    if (!layDirectionAllowed) return;
    const next = baseOverride();
    next.layDirectionByFace = { ...(next.layDirectionByFace || {}), [faceCode]: dir };
    onApply(next);
  };

  const resetDirections = () => {
    const next = baseOverride();
    delete next.layDirectionByFace;
    onApply(next);
  };

  // Roof plan bounds for the light site map.
  const bounds = useMemo(() => {
    const points = displayPlanes.flatMap((p) => p.planPolygon || []);
    if (points.length === 0) return { minX: 0, minY: 0, width: 10, height: 8 };
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const minX = Math.min(...xs);
    const minY = Math.min(...ys);
    const width = Math.max(1, Math.max(...xs) - minX);
    const height = Math.max(1, Math.max(...ys) - minY);
    return { minX, minY, width, height };
  }, [displayPlanes]);

  const mapPad = Math.max(bounds.width, bounds.height) * 0.05;
  const viewBox = [
    bounds.minX - mapPad,
    bounds.minY - mapPad,
    bounds.width + mapPad * 2,
    bounds.height + mapPad * 2
  ].join(' ');

  const buildPolygonPoints = (poly: Array<{ x: number; y: number }>) =>
    poly.map((p) => `${p.x.toFixed(3)},${p.y.toFixed(3)}`).join(' ');

  const sectionPolygon = (section: OffcutPlanSection) => {
    if (section.planPolygon && section.planPolygon.length >= 3) return section.planPolygon;
    const plane = displayPlanes.find((p) => p.id === section.destinationFaceId);
    return offcutSectionPlanPolygon(section, plane, coverWidthMm);
  };

  const ruleText =
    enginePlan?.layRuleReason ||
    (profile
      ? describeProfileLayRule(profile)
      : profileRule.layRule === 'hidden_fixing'
      ? `Hidden-fixing profile ${profileKey}: start at the first sheet on one end and lay one direction. Mid-face starts and back-lay are refused.`
      : `Long-run profile ${profileKey}: back-lay from a full sheet is allowed.`);

  if (!layout) {
    return (
      <div className="h-full overflow-y-auto bg-paper px-3 py-4 md:px-6" data-testid="roof-lay-screen">
        <div className="mx-auto max-w-5xl">
          <Card>
            <h2 className="text-base font-semibold text-ink">Roof lay</h2>
            <p className="mt-1 text-sm text-muted">
              {layoutComputing
                ? 'Building the sheet plan…'
                : 'No sheet plan yet. Build the roof faces and run the takeoff first.'}
            </p>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-paper px-3 py-4 md:px-6" data-testid="roof-lay-screen">
      <div className="mx-auto max-w-5xl space-y-3 md:space-y-4">
        <PageHeader
          title="Roof lay"
          description={
            <>
              {projectTitle ? <span className="font-semibold text-ink-2">{projectTitle}</span> : null}
              {projectTitle && siteAddress ? ' · ' : null}
              {siteAddress || 'Install sequence, lay direction, offcut chain and sheet counts.'}
              <span className="mt-1 block text-xs text-muted">
                Roof lay sets the start face and sheet order for the crew. Next: check the sheet counts, then save the start face and reason.
              </span>
            </>
          }
          actions={
            layoutComputing ? (
              <span className="rounded border border-line bg-raised px-2 py-1 text-xs font-semibold text-ink-2">
                Updating lay plan…
              </span>
            ) : null
          }
        />

        {revisionUnknown && (
          <p
            className="rounded-lg border border-warning/40 bg-warning-tint px-3 py-2 text-[12px] font-semibold text-warning"
            data-testid="layout-plan-revision-unknown"
          >
            Revision unknown — this roof lay plan is still read from the old job record. The table
            backfill has not reached this job yet.
          </p>
        )}

        {!enginePlan ? (
          <Card className="border-warning/40">
            <h2 className="text-sm font-semibold text-ink">Today&apos;s sheet layout is active</h2>
            <p className="mt-1 text-xs text-muted">
              {plan?.fallbackReason || 'The shared offcut plan is not available for this roof.'}
            </p>
          </Card>
        ) : (
          <>
            {/* Sheet counts */}
            <Card data-testid="roof-lay-sheets">
              <CardHeader
                title="Sheet counts"
                meta={`${enginePlan.sheetOrderMode === 'practical' ? 'Practical cuts' : 'Optimized cuts'} · ${
                  enginePlan.priority === 'site_first' ? 'Site first' : 'Offcuts first'
                } priority`}
              />
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-md border border-line bg-raised p-2.5">
                  <div className="text-xs font-semibold text-ink-2">Sheets used</div>
                  <div className="font-mono text-2xl font-medium tabular-nums text-ink">
                    {enginePlan.sheetsUsed}
                  </div>
                  <div className="text-xs text-muted">
                    {enginePlan.sheetsSaved > 0
                      ? `${enginePlan.sheetsSaved} fewer than old layout (${enginePlan.sheetsWithoutReuse})`
                      : `Same as old layout (${enginePlan.sheetsWithoutReuse})`}
                  </div>
                </div>
                <div className="rounded-md border border-line bg-raised p-2.5">
                  <div className="text-xs font-semibold text-ink-2">Offcuts reused</div>
                  <div className="font-mono text-2xl font-medium tabular-nums text-ink">
                    {enginePlan.reusedPieceCount}
                  </div>
                  <div className="text-xs text-muted">
                    Next face {enginePlan.keptForNextFaceCount ?? 0} · same day{' '}
                    {enginePlan.keptForSameDayCount ?? 0}
                  </div>
                </div>
                <div className="rounded-md border border-line bg-raised p-2.5">
                  <div className="text-xs font-semibold text-ink-2">Kept spares</div>
                  <div className="font-mono text-2xl font-medium tabular-nums text-ink">
                    {enginePlan.keptSpareCount ?? enginePlan.keptOffcutCount}
                  </div>
                  <div className="text-xs text-muted">
                    Scrap {enginePlan.scrapCount} · min keep {keepLengthMm} × {keepWidthMm} mm
                  </div>
                </div>
                <div className="rounded-md border border-line bg-raised p-2.5">
                  <div className="text-xs font-semibold text-ink-2">True waste</div>
                  <div className="font-mono text-2xl font-medium tabular-nums text-ink">
                    {enginePlan.wastePercent.toFixed(1)}%
                  </div>
                  <div className="text-xs text-muted">
                    Scrap + kerf · {enginePlan.keptSpareCount ?? enginePlan.keptOffcutCount} spares kept
                    {enginePlan.keptSpareLm != null ? ` (${formatLengthM(enginePlan.keptSpareLm)})` : ''}
                  </div>
                </div>
              </div>
              <p className="mt-2 text-xs text-muted">
                Hard guard: this plan uses {enginePlan.sheetsUsed} sheets. The old layout uses{' '}
                {enginePlan.sheetsWithoutReuse}. The plan never uses more.
              </p>
            </Card>

            {/* Start face + reason */}
            <Card data-testid="roof-lay-start-face">
              <CardHeader
                title="Start face"
                meta={
                  savedStartCode
                    ? `Saved for this job: ${savedStartCode}.`
                    : 'No saved start face. The study rule uses the longest face until the leading hand saves a choice.'
                }
              />
              <div className="rounded-md border border-line bg-raised p-2.5">
                <div className="text-xs font-semibold uppercase tracking-wide text-muted">Saved reason</div>
                <p className="mt-1 text-sm leading-5 text-ink">
                  {enginePlan.startReason ||
                    (savedStartCode ? siteOverride?.reason?.trim() || '' : '') ||
                    'None yet. Default: longest face (study rule). Pick a start face and write the reason below.'}
                </p>
              </div>

              <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <div className="mb-1.5 text-xs font-semibold text-ink-2">Choose the start face</div>
                  <div className="grid grid-cols-2 gap-1.5" role="radiogroup" aria-label="Start face">
                    {faceOptions.map((face, faceIndex) => {
                      const active = face.faceCode === selectedStartCode;
                      const step = sequence.find((s) => s.faceCode === face.faceCode);
                      return (
                        <button
                          key={face.faceCode}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          data-testid={`roof-lay-start-option-${face.faceCode}`}
                          onClick={() => setSelectedStartCode(face.faceCode)}
                          className={cn(
                            'flex min-h-[48px] items-center gap-2 rounded-md border px-2.5 py-2 text-left text-sm font-semibold transition-colors',
                            active
                              ? 'border-cobalt bg-cobalt-tint text-ink'
                              : 'border-line-strong bg-surface text-ink-2 hover:bg-raised'
                          )}
                        >
                          <span
                            aria-hidden="true"
                            className="inline-block shrink-0 rounded-sm border border-ink/20"
                            style={{
                              width: FACE_SWATCH_PX,
                              height: FACE_SWATCH_PX,
                              backgroundColor: faceHexFor(step?.color, faceIndex)
                            }}
                          />
                          <span className="font-mono text-base">{face.faceCode}</span>
                          <span className="min-w-0 flex-1 text-xs font-normal leading-tight text-muted">
                            {plainFaceName(face.faceName, face.faceCode)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
                <div>
                  <Field label="Reason for this start face" htmlFor="roof-lay-reason">
                    <Textarea
                      id="roof-lay-reason"
                      data-testid="roof-lay-reason"
                      value={draftReason}
                      onChange={(e) => {
                        setDraftReason(e.target.value);
                        if (error) setError(null);
                      }}
                      rows={3}
                      placeholder="For example: start with a full sheet. It sets the face square and the raking."
                      className="min-h-[92px] bg-surface text-sm text-ink"
                    />
                  </Field>
                  {error ? (
                    <p className="mt-1 text-xs font-semibold text-danger" data-testid="roof-lay-error">
                      {error}
                    </p>
                  ) : null}
                </div>
              </div>

              <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
                <Button
                  variant="primary"
                  data-testid="roof-lay-save-start"
                  onClick={applyStartFace}
                  className="w-full sm:w-auto"
                >
                  Save start face
                </Button>
                <Button
                  variant="secondary"
                  data-testid="roof-lay-longest-start"
                  onClick={useLongestFace}
                  className="w-full sm:w-auto"
                >
                  Use longest face default
                </Button>
                {savedStartCode ? (
                  <Button
                    variant="ghost"
                    data-testid="roof-lay-clear-start"
                    onClick={clearStartFace}
                    className="w-full sm:w-auto"
                  >
                    Clear saved start
                  </Button>
                ) : null}
              </div>
            </Card>

            {/* Install sequence + editing */}
            <Card data-testid="roof-lay-sequence">
              <CardHeader
                title="Install sequence"
                meta="Face to face in lay order. Each face lays one way only."
                action={
                  siteOverride?.faceOrder || siteOverride?.layDirectionByFace ? (
                    <div className="flex flex-wrap gap-1.5">
                      {siteOverride?.faceOrder ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          data-testid="roof-lay-reset-order"
                          onClick={resetOrder}
                        >
                          Reset order
                        </Button>
                      ) : null}
                      {siteOverride?.layDirectionByFace ? (
                        <Button
                          variant="ghost"
                          size="sm"
                          data-testid="roof-lay-reset-directions"
                          onClick={resetDirections}
                        >
                          Reset directions
                        </Button>
                      ) : null}
                    </div>
                  ) : null
                }
              />
              <ol className="space-y-2">
                {sequence.map((step, index) => {
                  const dir = step.layDirection === 'RTL' ? 'RTL' : 'LTR';
                  const dirLabel = dir === 'LTR' ? 'L→R' : 'R→L';
                  return (
                    <li
                      key={step.faceId}
                      data-testid={`roof-lay-step-${step.faceCode}`}
                      className="rounded-md border border-line bg-surface p-2.5"
                    >
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded bg-raised font-mono text-sm font-semibold text-ink">
                          {step.sequence}
                        </span>
                        <span
                          aria-hidden="true"
                          className="inline-block h-3.5 w-3.5 shrink-0 rounded-sm border border-ink/20"
                          style={{ backgroundColor: step.color }}
                        />
                        <span className="font-mono text-base font-semibold text-ink">
                          {step.faceCode}
                        </span>
                        <span className="min-w-0 flex-1 break-words text-sm text-ink-2">
                          {plainFaceName(step.faceName, step.faceCode)}
                        </span>
                        <span
                          className="rounded border border-line-strong bg-raised px-1.5 py-0.5 font-mono text-xs font-semibold text-ink"
                          data-testid={`roof-lay-direction-${step.faceCode}`}
                        >
                          {dirLabel}
                        </span>
                        {step.sequence === 1 ? (
                          <span className="rounded border border-cobalt/30 bg-cobalt-tint px-1.5 py-0.5 text-[11px] font-semibold text-cobalt">
                            START
                          </span>
                        ) : null}
                        <span className="font-mono text-xs text-muted">
                          {step.pieceCount} {step.pieceCount === 1 ? 'piece' : 'pieces'}
                        </span>
                      </div>
                      <p className="mt-1.5 text-xs leading-4 text-muted">{step.note}</p>

                      <div className="mt-2 flex flex-wrap items-center gap-1.5">
                        <Button
                          variant="secondary"
                          size="sm"
                          data-testid={`roof-lay-move-up-${step.faceCode}`}
                          disabled={index === 0}
                          onClick={() => moveFace(index, -1)}
                        >
                          Move up
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          data-testid={`roof-lay-move-down-${step.faceCode}`}
                          disabled={index === sequence.length - 1}
                          onClick={() => moveFace(index, 1)}
                        >
                          Move down
                        </Button>
                        <span className="mx-1 hidden h-5 w-px bg-line sm:inline-block" />
                        <Button
                          variant={dir === 'LTR' ? 'primary' : 'secondary'}
                          size="sm"
                          data-testid={`roof-lay-dir-ltr-${step.faceCode}`}
                          disabled={!layDirectionAllowed}
                          onClick={() => setDirection(step.faceCode, 'LTR')}
                        >
                          Lay L→R
                        </Button>
                        <Button
                          variant={dir === 'RTL' ? 'primary' : 'secondary'}
                          size="sm"
                          data-testid={`roof-lay-dir-rtl-${step.faceCode}`}
                          disabled={!layDirectionAllowed}
                          onClick={() => setDirection(step.faceCode, 'RTL')}
                        >
                          Lay R→L
                        </Button>
                      </div>
                      {!layDirectionAllowed ? (
                        <p className="mt-1.5 text-xs text-muted">
                          Direction is fixed for this profile. Turn on 180° turning in the profile under
                          Suppliers &amp; Profiles if this sheet can lay either way.
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
              <div
                className="mt-3 rounded-md border border-line bg-raised p-2.5 text-xs text-ink-2"
                data-testid="roof-lay-profile-rule"
              >
                {profile ? (
                  <div className="mb-1 text-ink" data-testid="roof-lay-profile-values">
                    <span className="font-semibold">{profile.name}</span>
                    {profile.supplier ? ` · ${profile.supplier}` : ''} · cover {coverWidthMm} mm ·
                    kerf {profileRule.kerfMm ?? offcutConfig.kerfMm} mm · min keep {keepLengthMm} ×{' '}
                    {keepWidthMm} mm
                    {profile.stockLengthsMm.length > 0
                      ? ` · stock ${profile.stockLengthsMm.join(' / ')} mm`
                      : ' · formed to cut length'}
                  </div>
                ) : null}
                <span className="font-semibold text-ink">Profile lay rule ({profileKey}): </span>
                {ruleText}
              </div>
              {(enginePlan.layWarnings || []).map((warning, i) => (
                <p key={i} className="mt-1.5 text-xs font-semibold text-danger">
                  {warning}
                </p>
              ))}
            </Card>

            {/* Offcut map at real destination */}
            <Card data-testid="roof-lay-map">
              <CardHeader
                title="Offcut blocks at the real destination"
                meta="Each block uses its mother face colour. A block sits on the face where the piece is fixed."
              />
              <div className="overflow-hidden rounded-md border border-line bg-raised p-2">
                <svg
                  viewBox={viewBox}
                  className="h-auto w-full"
                  role="img"
                  aria-label="Roof plan with offcut blocks at their destination faces"
                  preserveAspectRatio="xMidYMid meet"
                >
                  {displayPlanes.map((plane) => (
                    <polygon
                      key={`plane-${plane.id}`}
                      points={buildPolygonPoints(plane.planPolygon)}
                      fill={faceHexFor(plane.color)}
                      fillOpacity="0.1"
                      stroke="#3D434A"
                      strokeWidth={Math.max(bounds.width, bounds.height) * 0.004}
                    />
                  ))}
                  {reusedSections.map((section) => {
                    const poly = sectionPolygon(section);
                    if (!poly || poly.length < 3) return null;
                    const c = centroid(poly);
                    return (
                      <g key={`block-${section.id}`}>
                        <polygon
                          points={buildPolygonPoints(poly)}
                          fill={faceHexFor(section.motherColor)}
                          fillOpacity="0.88"
                          stroke="#FFFFFF"
                          strokeWidth={Math.max(bounds.width, bounds.height) * 0.005}
                          strokeDasharray="0.12 0.08"
                        >
                          <title>
                            {section.label} · {section.pieceCount} pieces ·{' '}
                            {section.destinationFaceCode} rows {section.rowStart}–{section.rowEnd}
                          </title>
                        </polygon>
                        <text
                          x={c.x}
                          y={c.y}
                          textAnchor="middle"
                          dominantBaseline="middle"
                          fontSize={Math.max(bounds.width, bounds.height) * 0.032}
                          fontWeight="700"
                          fill="#FFFFFF"
                          stroke="#16181B"
                          strokeWidth={Math.max(bounds.width, bounds.height) * 0.009}
                          paintOrder="stroke"
                        >
                          {section.sourceFaceCode}→{section.destinationFaceCode}
                        </text>
                      </g>
                    );
                  })}
                  {displayPlanes.map((plane) => {
                    const c = centroid(plane.planPolygon || []);
                    return (
                      <text
                        key={`label-${plane.id}`}
                        x={c.x}
                        y={c.y}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fontSize={Math.max(bounds.width, bounds.height) * 0.045}
                        fontWeight="700"
                        fill="#16181B"
                      >
                        {plane.code || ''}
                      </text>
                    );
                  })}
                </svg>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                {sequence.map((step) => (
                  <span
                    key={`legend-${step.faceId}`}
                    className="inline-flex items-center gap-1.5 rounded border border-line bg-surface px-2 py-1 text-ink-2"
                  >
                    <span
                      aria-hidden="true"
                      className="inline-block shrink-0 rounded-sm border border-ink/20"
                      style={{
                        width: FACE_SWATCH_PX,
                        height: FACE_SWATCH_PX,
                        backgroundColor: faceHexFor(step.color)
                      }}
                    />
                    <span className="font-mono font-semibold text-ink">{step.faceCode}</span>
                    <span>{plainFaceName(step.faceName, step.faceCode)}</span>
                  </span>
                ))}
              </div>

              <div className="mt-3">
                <h3 className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted">
                  Reused offcut blocks ({reusedSections.length})
                </h3>
                <OffcutSectionList
                  sections={reusedSections}
                  compact
                  emptyText="No offcut blocks are reused on this roof."
                />
              </div>
            </Card>

            {/* Offcut chain */}
            <Card data-testid="roof-lay-chain">
              <CardHeader
                title="Offcut chain"
                meta="Face to face in install order: the exit hip of a face carries to the entry hip of the next face."
              />
              {chainLinks.length === 0 ? (
                <p className="text-sm text-muted">No hip offcut chain on this roof.</p>
              ) : (
                <ol className="space-y-1.5">
                  {chainLinks.map((link, index) => (
                    <li
                      key={`${link.sourceFaceId}-${link.targetFaceId}-${index}`}
                      data-testid={`roof-lay-chain-link-${index + 1}`}
                      className="flex flex-col gap-1 rounded-md border border-line bg-raised p-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-ink">
                          {index + 1}. {link.sourceFaceCode} exit hip → {link.targetFaceCode} entry
                          hip
                        </div>
                        <div className="text-xs text-muted">
                          {link.label} · {link.reusedCount} of {link.pieceCount}{' '}
                          {link.pieceCount === 1 ? 'piece' : 'pieces'} reused
                        </div>
                      </div>
                      <span className="shrink-0 font-mono text-xs font-semibold text-ink-2">
                        {link.pieceCount} {link.pieceCount === 1 ? 'piece' : 'pieces'}
                      </span>
                    </li>
                  ))}
                </ol>
              )}
              <p className="mt-2 text-xs text-muted">
                Same-day wrap reuse (last face to first face) is shown in the offcut blocks, not in
                the face-to-face chain. Offcuts go to the next face first, then same-day reuse where
                the geometry allows. Spares stay shown below.
              </p>
            </Card>

            {/* Spares */}
            <Card data-testid="roof-lay-spares">
              <CardHeader
                title="Kept spares"
                                  meta={`Offcuts at or above the ${keepLengthMm} mm length and ${keepWidthMm} mm width minimum that are not used on this roof.`}
              />
              {spareSections.length === 0 ? (
                <p className="text-sm text-muted">No kept spares on this roof.</p>
              ) : (
                <OffcutSectionList
                  sections={spareSections}
                  compact
                  emptyText="No kept spares on this roof."
                />
              )}
            </Card>
          </>
        )}
      </div>
    </div>
  );
};
