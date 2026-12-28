import React, { useState } from 'react';
import {
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  FileCheck2,
  Truck,
  DollarSign,
  Send,
  Loader2,
  X,
  Compass,
  ArrowRight,
  ShieldCheck,
  Package,
  Layers,
  Wand2
} from 'lucide-react';
import {
  RoofOutline,
  SkeletonLine,
  RoofPlane,
  LayoutResult
} from '../../types/exactRoofing';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  outline: RoofOutline;
  skeleton: SkeletonLine[];
  planes: RoofPlane[];
  layout: LayoutResult | null;
  onApplyGeneratedRoof: (points: { x: number; y: number }[], pitchDeg: number) => void;
  onUndoAppliedRoof?: () => void;
  projectTitle?: string;
}

export const RoofingAiCopilotModal: React.FC<Props> = ({
  isOpen,
  onClose,
  outline,
  skeleton,
  planes,
  layout,
  onApplyGeneratedRoof,
  onUndoAppliedRoof,
  projectTitle = 'Profiled Metal Roof'
}) => {
  const [activeTab, setActiveTab] = useState<'cad_builder' | 'compliance_audit' | 'rollformer_staging' | 'bom_takeoff'>('cad_builder');

  // CAD Builder State
  const [promptText, setPromptText] = useState<string>('16 m by 10m L-shape hip roof with 6m wing at 25 degree pitch');
  const [isBuildingCad, setIsBuildingCad] = useState<boolean>(false);
  const [generatedCadResult, setGeneratedCadResult] = useState<{
    points: { x: number; y: number }[];
    recommendedPitchDeg: number;
    explanation: string;
  } | null>(null);

  // Compliance Audit State
  const [isLoadingAudit, setIsLoadingAudit] = useState<boolean>(false);
  const [auditData, setAuditData] = useState<any>(null);

  // Roll-Former Staging State
  const [isLoadingStaging, setIsLoadingStaging] = useState<boolean>(false);
  const [stagingData, setStagingData] = useState<any>(null);

  // BOM State
  const [isLoadingBom, setIsLoadingBom] = useState<boolean>(false);
  const [bomData, setBomData] = useState<any>(null);
  const [cadError, setCadError] = useState<string | null>(null);
  const [auditError, setAuditError] = useState<string | null>(null);
  const [stagingError, setStagingError] = useState<string | null>(null);
  const [bomError, setBomError] = useState<string | null>(null);
  const [pendingCadConfirm, setPendingCadConfirm] = useState(false);
  const [appliedCadNote, setAppliedCadNote] = useState(false);

  if (!isOpen) return null;

  // 1. Run CAD Builder
  const handleGenerateCad = async () => {
    if (!promptText.trim()) return;
    setIsBuildingCad(true);
    try {
      const res = await fetch('/api/ai/roof-cad-builder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: promptText })
      });
      if (!res.ok) throw new Error('The roof CAD service did not answer.');
      const data = await res.json();
      setCadError(null);
      setGeneratedCadResult(data);
      setPendingCadConfirm(false);
      setAppliedCadNote(false);
    } catch (err) {
      setCadError('Could not build the roof from that prompt. Check the wording and try again.');
      console.error('Failed to generate CAD from prompt:', err);
    } finally {
      setIsBuildingCad(false);
    }
  };

  // 2. Run Compliance Audit
  const handleRunAudit = async () => {
    setIsLoadingAudit(true);
    try {
      const res = await fetch('/api/ai/roof-cop-audit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          planes,
          profile: 'TRS Plumbdeck Trapezoidal 0.55mm',
          windZone: 'Very High',
          exposureZone: 'Zone C (Medium)'
        })
      });
      if (!res.ok) throw new Error('The audit service did not answer.');
      const data = await res.json();
      setAuditError(null);
      setAuditData(data);
    } catch (err) {
      setAuditError('Could not run the compliance audit. Check the roof faces, then retry.');
      console.error('Audit failed:', err);
    } finally {
      setIsLoadingAudit(false);
    }
  };

  // 3. Run Roll-Former Staging
  const handleRunStaging = async () => {
    setIsLoadingStaging(true);
    try {
      const res = await fetch('/api/ai/roof-rollformer-staging', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          layout,
          projectTitle,
          profile: 'TRS Plumbdeck 0.55mm'
        })
      });
      if (!res.ok) throw new Error('The staging service did not answer.');
      const data = await res.json();
      setStagingError(null);
      setStagingData(data);
    } catch (err) {
      setStagingError('Could not work out the factory run and crane packs. Retry, or check the roof layout.');
      console.error('Staging failed:', err);
    } finally {
      setIsLoadingStaging(false);
    }
  };

  // 4. Run BOM Takeoff
  const handleRunBom = async () => {
    setIsLoadingBom(true);
    try {
      const res = await fetch('/api/ai/roof-estimator-bom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          layout,
          planes,
          profile: 'TRS Plumbdeck 0.55mm',
          material: 'Kiwicolour® Vitor+ PVDF'
        })
      });
      if (!res.ok) throw new Error('The BOM service did not answer.');
      const data = await res.json();
      setBomError(null);
      setBomData(data);
    } catch (err) {
      setBomError('Could not build the material BOM. Retry, or check the roof model.');
      console.error('BOM failed:', err);
    } finally {
      setIsLoadingBom(false);
    }
  };

  const errorLine = (message: string, retry: () => void) => (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger-tint px-3 py-2 text-xs text-danger">
      <span>{message}</span>
      <button
        type="button"
        onClick={retry}
        className="inline-flex min-h-11 md:min-h-8 items-center rounded-lg border border-danger/30 bg-surface px-3 text-xs font-semibold text-danger"
      >
        Retry
      </button>
    </div>
  );

  return (
    <div role="dialog" aria-modal="true" aria-label="ApexMap AI Engineering Copilot" className="fixed inset-0 z-50 bg-ink/40 flex items-center justify-center p-3 sm:p-5 animate-in fade-in max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_input]:min-h-11 max-lg:[&_textarea]:min-h-11">
      <div className="bg-paper border border-line text-ink w-full max-w-4xl rounded-3xl shadow-none flex flex-col max-h-[92vh] overflow-hidden">
        {/* Header Bar */}
        <div className="p-4 sm:p-5 border-b border-line bg-paper flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-2xl bg-surface">
              <Sparkles className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base sm:text-lg font-black text-ink tracking-tight">
                  ApexMap™ AI Engineering Copilot
                </h3>
                <span className="text-[11px] px-2 py-0.5 rounded-full bg-cobalt-tint text-cobalt font-mono font-bold border border-line">
                  Gemini 3.8 Logic
                </span>
              </div>
              <p className="text-xs text-muted">
                What it does: builds a roof from plain words, checks NZBC E2/AS1 rules, and plans factory staging. Next: check the preview before you apply anything.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close AI Copilot"
            className="min-h-11 min-w-11 rounded-full bg-raised hover:bg-raised flex items-center justify-center text-muted hover:text-ink transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="px-4 sm:px-6 pt-3 border-b border-line bg-paper flex items-center gap-2 overflow-x-auto">
          {[
            { id: 'cad_builder', label: 'Prompt to Roof CAD', icon: Wand2 },
            { id: 'compliance_audit', label: 'NZBC E2 / MRM Audit', icon: ShieldCheck },
            { id: 'rollformer_staging', label: 'Factory & Crane Staging', icon: Truck },
            { id: 'bom_takeoff', label: 'Material BOM & Cost', icon: DollarSign }
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => {
                  setActiveTab(tab.id as any);
                  if (tab.id === 'compliance_audit' && !auditData) handleRunAudit();
                  if (tab.id === 'rollformer_staging' && !stagingData) handleRunStaging();
                  if (tab.id === 'bom_takeoff' && !bomData) handleRunBom();
                }}
                className={`min-h-11 md:min-h-0 flex items-center gap-2 py-2.5 px-3.5 border-b-2 text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'border-cobalt text-cobalt bg-cobalt-tint rounded-t-xl'
                    : 'border-transparent text-muted hover:text-ink-2'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-4 flex-1 text-xs">
          {/* TAB 1: PROMPT TO ROOF CAD */}
          {activeTab === 'cad_builder' && (
            <div className="space-y-4">
              {cadError && errorLine(cadError, handleGenerateCad)}
              {appliedCadNote && (
                <div className="rounded-xl border border-success/30 bg-success-tint px-3 py-2 text-xs text-success flex flex-wrap items-center justify-between gap-2">
                  <span>Roof applied to Plan. Undo restores the roof you had before.</span>
                  {onUndoAppliedRoof && (
                    <button
                      type="button"
                      onClick={() => {
                        onUndoAppliedRoof();
                        setAppliedCadNote(false);
                      }}
                      className="min-h-11 px-3 rounded-lg border border-line bg-surface text-ink font-bold cursor-pointer"
                    >
                      Undo roof change
                    </button>
                  )}
                </div>
              )}
              <div className="bg-surface border border-line p-4 rounded-2xl space-y-3">
                <label className="text-ink-2 font-bold block text-xs">
                  Describe the roof shape, dimensions, and pitch in plain English:
                </label>
                <div className="flex gap-2">
                  <textarea
                    rows={2}
                    value={promptText}
                    onChange={(e) => setPromptText(e.target.value)}
                    placeholder="e.g. 15m by 9m hip roof with a 4m x 5m front porch projection at 25 degrees"
                    className="flex-1 bg-paper border border-line rounded-xl p-3 text-ink text-xs font-medium focus:outline-hidden focus:border-cobalt"
                  />
                  <button
                    onClick={handleGenerateCad}
                    disabled={isBuildingCad}
                    className="min-h-11 md:min-h-0 px-5 py-3 rounded-xl bg-cobalt hover:bg-cobalt-hover disabled:opacity-50 text-white font-extrabold text-xs shadow-none transition-all cursor-pointer flex flex-col items-center justify-center gap-1 shrink-0"
                  >
                    {isBuildingCad ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Wand2 className="w-4 h-4" />
                    )}
                    <span>{isBuildingCad ? 'Computing...' : 'Generate CAD'}</span>
                  </button>
                </div>

                {/* Quick Prompts */}
                <div className="flex flex-wrap items-center gap-1.5 pt-1">
                  <span className="text-[11px] text-muted font-bold uppercase">Quick Samples:</span>
                  {[
                    '16 m x 10m L-shape with 6m wing at 25° pitch',
                    '14 m x 10m pavilion with central 4m ridge',
                    '12 m x 8m classic duo-pitch gable at 15°',
                    '18 m x 12m T-shape villa with 30° pitch'
                  ].map((sample) => (
                    <button
                      key={sample}
                      onClick={() => setPromptText(sample)}
                      className="min-h-11 md:min-h-0 px-2.5 py-1 rounded-lg bg-raised hover:bg-raised text-ink-2 hover:text-ink text-[11px] font-medium border border-line"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>

              {/* Generated Result Preview Card */}
              {generatedCadResult && (
                <div className="bg-success-tint border border-success/30 p-4 rounded-2xl space-y-3 animate-in fade-in">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 text-success" />
                      <span className="font-extrabold text-success text-xs">
                        Roof Geometry Generated ({generatedCadResult.points.length} vertices, {generatedCadResult.recommendedPitchDeg} ° pitch)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => setPendingCadConfirm(true)}
                      disabled={pendingCadConfirm}
                      className="min-h-11 md:min-h-0 px-4 py-2 rounded-xl bg-cobalt hover:bg-cobalt-hover disabled:opacity-50 text-white font-extrabold text-xs shadow-none transition-all cursor-pointer flex items-center gap-1.5"
                    >
                      <span>Load into Plan Canvas</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </button>
                  </div>
                  {pendingCadConfirm && (
                    <div role="alertdialog" aria-label="Confirm roof change" className="rounded-xl border border-warning/30 bg-warning-tint p-3 space-y-2 text-xs text-ink">
                      <p className="font-semibold">Check before this changes your roof</p>
                      <p>
                        This replaces the roof outline and faces in Plan with {generatedCadResult.points.length} points at {generatedCadResult.recommendedPitchDeg} ° pitch. Areas, cuts and takeoff numbers will change after the roof rebuilds.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            onApplyGeneratedRoof(
                              generatedCadResult.points,
                              generatedCadResult.recommendedPitchDeg
                            );
                            setPendingCadConfirm(false);
                            setAppliedCadNote(true);
                          }}
                          className="min-h-11 md:min-h-0 rounded-lg bg-cobalt px-3 py-1.5 text-xs font-semibold text-white hover:bg-cobalt-hover"
                        >
                          Confirm and apply roof
                        </button>
                        <button
                          type="button"
                          onClick={() => setPendingCadConfirm(false)}
                          className="min-h-11 md:min-h-0 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  <p className="text-xs text-ink-2">
                    {generatedCadResult.explanation}
                  </p>

                  <div className="bg-paper p-3 rounded-xl border border-line font-mono text-[11px] text-muted space-y-1">
                    <div className="text-[11px] uppercase font-bold text-muted">Polygon Vertices:</div>
                    <div className="flex flex-wrap gap-2">
                      {generatedCadResult.points.map((p, idx) => (
                        <span key={idx} className="bg-surface px-2 py-0.5 rounded text-ink border border-line">
                          P{idx + 1}: ({p.x} m, {p.y} m)
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: CODE OF PRACTICE COMPLIANCE AUDIT */}
          {activeTab === 'compliance_audit' && (
            <div className="space-y-4">
              {auditError && errorLine(auditError, handleRunAudit)}
              {isLoadingAudit ? (
                <div className="p-8 text-center text-muted flex flex-col items-center justify-center gap-3">
                  <Loader2 className="w-8 h-8 text-cobalt animate-spin" />
                  <span>Auditing roof against NZBC E2/AS1 &amp; NZMRM Code of Practice...</span>
                </div>
              ) : auditData ? (
                <div className="space-y-4">
                  {/* Overall Status Banner */}
                  <div className="bg-surface border border-line p-4 rounded-2xl flex items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="p-3 rounded-2xl bg-success/20 text-success border border-success/30">
                        <ShieldCheck className="w-6 h-6" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-base font-extrabold text-ink">
                            Status: {auditData.overallStatus}
                          </span>
                          <span className="px-2 py-0.5 rounded-full bg-success/20 text-success font-mono font-bold text-[11px]">
                            {auditData.complianceScore}/100 Score
                          </span>
                        </div>
                        <p className="text-muted text-xs">
                          Supervised by {auditData.supervisor} · LBP Signoff: {auditData.lbpSignoffReady ? 'Ready for Council PS3' : 'Review Required'}
                        </p>
                      </div>
                    </div>

                    <button
                      onClick={handleRunAudit}
                      className="min-h-11 md:min-h-0 px-3 py-1.5 rounded-xl bg-raised hover:bg-raised text-ink-2 text-xs font-bold border border-line"
                    >
                      Re-Audit
                    </button>
                  </div>

                  {/* Checklist Items */}
                  <div className="space-y-2">
                    {auditData.audits?.map((item: any, idx: number) => (
                      <div
                        key={idx}
                        className="bg-paper border border-line p-3.5 rounded-xl flex items-start gap-3"
                      >
                        <span
                          className={`px-2 py-0.5 rounded-md font-mono font-bold text-[11px] shrink-0 ${
                            item.status === 'PASS'
                              ? 'bg-success/20 text-success border border-success/30'
                              : 'bg-warning/20 text-warning border border-warning/30'
                          }`}
                        >
                          {item.status}
                        </span>
                        <div>
                          <div className="font-bold text-ink text-xs">{item.check}</div>
                          <p className="text-muted text-[11px] mt-0.5">{item.details}</p>
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* Recommendations */}
                  {auditData.keyRecommendations?.length > 0 && (
                    <div className="bg-surface border border-line p-4 rounded-2xl space-y-2">
                      <div className="text-xs font-bold text-ink-2 uppercase tracking-wider">
                        Foreman Action Plan:
                      </div>
                      <ul className="list-disc list-inside space-y-1 text-muted text-xs">
                        {auditData.keyRecommendations.map((rec: string, i: number) => (
                          <li key={i}>{rec}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              ) : null}
            </div>
          )}

          {/* TAB 3: ROLL-FORMER FACTORY & CRANE STAGING */}
          {activeTab === 'rollformer_staging' && (
            <div className="space-y-4">
              {stagingError && errorLine(stagingError, handleRunStaging)}
              {isLoadingStaging ? (
                <div className="p-8 text-center text-muted flex flex-col items-center justify-center gap-3">
                  <Loader2 className="w-8 h-8 text-cobalt animate-spin" />
                  <span>Computing factory coil run &amp; HIAB crane lift bundles...</span>
                </div>
              ) : stagingData ? (
                <div className="space-y-4">
                  {/* Order Specs */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="bg-surface border border-line p-3 rounded-xl">
                      <div className="text-[11px] text-muted uppercase font-bold">Total Ordered Blanks</div>
                      <div className="text-lg font-black text-ink font-mono mt-0.5">
                        {stagingData.totalOrderedBlanks} pcs
                      </div>
                    </div>
                    <div className="bg-surface border border-line p-3 rounded-xl">
                      <div className="text-[11px] text-muted uppercase font-bold">Total Ordered Run</div>
                      <div className="text-lg font-black text-cobalt font-mono mt-0.5">
                        {stagingData.totalOrderedMetres} m
                      </div>
                    </div>
                    <div className="bg-surface border border-line p-3 rounded-xl">
                      <div className="text-[11px] text-muted uppercase font-bold">Lineal Metres Saved</div>
                      <div className="text-lg font-black text-success font-mono mt-0.5">
                        +{stagingData.savedMetres} m
                      </div>
                    </div>
                    <div className="bg-surface border border-line p-3 rounded-xl">
                      <div className="text-[11px] text-muted uppercase font-bold">Batch Reference</div>
                      <div className="text-xs font-black text-cobalt font-mono mt-1">
                        {stagingData.coilBatchNumber}
                      </div>
                    </div>
                  </div>

                  {/* Crane Packs */}
                  <div className="space-y-2">
                    <div className="text-xs font-bold text-ink uppercase tracking-wider">
                      HIAB Crane Staging Bundles:
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {stagingData.craneLiftPacks?.map((pack: any, i: number) => (
                        <div
                          key={i}
                          className="bg-surface border border-line p-4 rounded-2xl space-y-2"
                        >
                          <div className="flex items-center justify-between">
                            <span className="font-extrabold text-ink text-xs flex items-center gap-2">
                              <span
                                className="w-3 h-3 rounded-full"
                                style={{ backgroundColor: pack.colorTag || '#3b82f6' }}
                              />
                              {pack.packId}
                            </span>
                            <span className="text-[11px] px-2 py-0.5 rounded bg-raised text-ink-2 font-mono">
                              ~{pack.weightKgEstimate} kg ({pack.sheetsCount} sheets)
                            </span>
                          </div>
                          <div className="text-[11px] text-cobalt font-semibold">
                            Zone: {pack.stagingZone}
                          </div>
                          <p className="text-muted text-xs">
                            {pack.handlingInstruction}
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Trade Cutting Instructions */}
                  <div className="bg-surface border border-line p-4 rounded-2xl space-y-2">
                    <div className="text-xs font-bold text-ink-2 uppercase tracking-wider">
                      Onsite Cutting &amp; Offcut Rules:
                    </div>
                    <ul className="list-disc list-inside space-y-1 text-muted text-xs">
                      {stagingData.onsiteLeadingHandTips?.map((tip: string, i: number) => (
                        <li key={i}>{tip}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : null}
            </div>
          )}

          {/* TAB 4: MATERIAL BOM & COST */}
          {activeTab === 'bom_takeoff' && (
            <div className="space-y-4">
              {bomError && errorLine(bomError, handleRunBom)}
              {isLoadingBom ? (
                <div className="p-8 text-center text-muted flex flex-col items-center justify-center gap-3">
                  <Loader2 className="w-8 h-8 text-cobalt animate-spin" />
                  <span>Calculating complete bill of materials &amp; cost savings...</span>
                </div>
              ) : bomData ? (
                <div className="space-y-4">
                  {/* Financial KPI Summary */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div className="bg-surface border border-line p-3 rounded-xl">
                      <div className="text-[11px] text-muted uppercase font-bold">Roof Surface Area</div>
                      <div className="text-lg font-black text-ink font-mono mt-0.5">
                        {bomData.totalAreaM2} m²
                      </div>
                    </div>
                    <div className="bg-surface border border-line p-3 rounded-xl">
                      <div className="text-[11px] text-muted uppercase font-bold">Coil Run Ordered</div>
                      <div className="text-lg font-black text-cobalt font-mono mt-0.5">
                        {bomData.totalOrderedMetres} lm
                      </div>
                    </div>
                    <div className="bg-surface border border-line p-3 rounded-xl">
                      <div className="text-[11px] text-muted uppercase font-bold">Estimated Steel Cost</div>
                      <div className="text-lg font-black text-ink font-mono mt-0.5">
                        ${bomData.estimatedSteelCostNZD?.toLocaleString()}
                      </div>
                    </div>
                    <div className="bg-surface border border-line p-3 rounded-xl">
                      <div className="text-[11px] text-muted uppercase font-bold">Offcut Savings Value</div>
                      <div className="text-lg font-black text-success font-mono mt-0.5">
                        ${bomData.estimatedSavingsNZD?.toLocaleString()}
                      </div>
                    </div>
                  </div>

                  {/* Line Items Table */}
                  <div className="border border-line rounded-2xl overflow-hidden bg-paper">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-raised text-muted uppercase text-[11px] font-bold border-b border-line">
                        <tr>
                          <th className="py-2.5 px-3">Category</th>
                          <th className="py-2.5 px-3">Item Specification</th>
                          <th className="py-2.5 px-3">Quantity</th>
                          <th className="py-2.5 px-3">Unit Cost</th>
                          <th className="py-2.5 px-3">Total (NZD)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line font-sans">
                        {bomData.lineItems?.map((row: any, i: number) => (
                          <tr key={i} className="hover:bg-raised transition-colors">
                            <td className="py-2.5 px-3 font-bold text-ink">{row.category}</td>
                            <td className="py-2.5 px-3 text-ink-2">
                              <div>{row.item}</div>
                              <div className="text-[11px] text-muted">{row.notes}</div>
                            </td>
                            <td className="py-2.5 px-3 font-mono text-ink">{row.quantity}</td>
                            <td className="py-2.5 px-3 font-mono text-muted">{row.unitCost}</td>
                            <td className="py-2.5 px-3 font-mono font-bold text-cobalt">
                              ${row.totalCostNZD?.toLocaleString()}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
