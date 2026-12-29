import React, { useState } from 'react';
import { Quote } from '../types/crm';
import { 
  runCodeComplianceAudit, 
  ComplianceIssue, 
  QuoteAuditResult 
} from '../utils/smartRoofingEngine';
import { 
  ShieldCheck, 
  AlertTriangle, 
  AlertCircle, 
  CheckCircle2, 
  X, 
  Wrench, 
  ExternalLink, 
  Sparkles,
  Info,
  Check
} from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  activeQuote: Quote;
  onApplyFixPatch: (patch: Partial<Quote>, successMessage: string) => void;
  onApplyAllFixes: () => void;
}

export const SmartComplianceAuditorDrawer: React.FC<Props> = ({
  isOpen,
  onClose,
  activeQuote,
  onApplyFixPatch,
  onApplyAllFixes
}) => {
  if (!isOpen) return null;

  const [pendingFix, setPendingFix] = useState<{ patch: Partial<Quote>; message: string } | { all: true } | null>(null);
  const audit: QuoteAuditResult = runCodeComplianceAudit(activeQuote);

  return (
    <div className="fixed inset-0 z-50 bg-paper backdrop-blur-2xs flex items-center justify-end max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_input]:min-h-11 max-lg:[&_textarea]:min-h-11 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11">
      <div className="bg-surface w-full max-w-xl h-full shadow-none border-l border-line flex flex-col text-xs animate-in slide-in-from-right duration-200">
        {/* Drawer Header */}
        <div className="p-5 border-b border-line bg-surface text-ink flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2.5">
            <div className={`p-2 rounded-lg border ${
              audit.status === 'compliant'
                ? 'bg-success/20 text-success border-success/30'
                : audit.status === 'warning'
                ? 'bg-warning/20 text-warning border-warning/30'
                : 'bg-danger/20 text-danger border-danger/30'
            }`}>
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-bold text-sm text-ink">NZBC E2/AS1 Code &amp; Durability Auditor</h3>
                <span className={`px-2 py-0.5 rounded text-xs font-mono font-bold uppercase ${
                  audit.status === 'compliant'
                    ? 'bg-success-tint text-success'
                    : audit.status === 'warning'
                    ? 'bg-warning/20 text-warning'
                    : 'bg-danger-tint text-danger'
                }`}>
                  {audit.status}
                </span>
              </div>
              <p className="text-xs text-muted mt-0.5">
                What it does: checks this quote against NZBC E2/AS1 and durability rules. Next: read each issue, then confirm any auto-fix. Quote {activeQuote.quoteNumber} (v{activeQuote.version || 1}.0)
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="min-h-11 md:min-h-0 p-1.5 text-muted hover:text-ink rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Score Ribbon */}
        <div className="p-4 bg-paper border-b border-line flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3">
            <div className={`w-12 h-12 rounded-xl flex items-center justify-center font-bold font-mono text-base ${
              audit.overallScore >= 90
                ? 'bg-success-tint text-success border border-success/30'
                : audit.overallScore >= 70
                ? 'bg-warning-tint text-warning border border-warning/30'
                : 'bg-danger-tint text-danger border border-danger/30'
            }`}>
              {audit.overallScore}%
            </div>
            <div>
              <span className="font-bold text-ink block">Engineering Compliance Index</span>
              <span className="text-xs text-muted">
                {audit.passedChecksCount} of {audit.totalChecksCount} mandatory architectural benchmarks met
              </span>
            </div>
          </div>

          {audit.issues.length > 0 && (
            <button
              type="button"
              onClick={() => setPendingFix({ all: true })}
              className="min-h-11 px-3 py-1.5 bg-surface hover:bg-raised border border-line text-ink rounded-lg font-bold text-xs cursor-pointer shadow-none flex items-center gap-1.5"
            >
              <Wrench className="w-3.5 h-3.5 text-cobalt" />
              <span>1-Click Auto-Fix All</span>
            </button>
          )}
        </div>

        {/* Issues & Benchmark Checks List */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {audit.issues.length === 0 ? (
            <div className="p-6 text-center space-y-2 bg-success-tint rounded-xl border border-success/30">
              <CheckCircle2 className="w-8 h-8 text-success mx-auto" />
              <h4 className="font-bold text-success text-sm">Flawless Architectural Specification</h4>
              <p className="text-xs text-success max-w-sm mx-auto leading-relaxed">
                This quote satisfies all NZBC E2/AS1 Table 7 minimum slope criteria, NZS 3604 environmental coating durability standards, AS/NZS 1170.2 wind uplift tolerances, and thermal expansion sliding clip rules.
              </p>
            </div>
          ) : (
            audit.issues.map((issue: ComplianceIssue) => {
              const isCrit = issue.severity === 'critical';
              const isWarn = issue.severity === 'warning';

              return (
                <div 
                  key={issue.id} 
                  className={`p-4 rounded-xl border space-y-2.5 transition-all ${
                    isCrit 
                      ? 'bg-danger-tint border-danger/30 text-danger' 
                      : isWarn 
                      ? 'bg-warning-tint border-warning/30 text-warning' 
                      : 'bg-cobalt-tint border-line-strong text-cobalt'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2">
                      {isCrit ? (
                        <AlertCircle className="w-4 h-4 text-danger shrink-0 mt-0.5" />
                      ) : isWarn ? (
                        <AlertTriangle className="w-4 h-4 text-warning shrink-0 mt-0.5" />
                      ) : (
                        <Info className="w-4 h-4 text-cobalt shrink-0 mt-0.5" />
                      )}
                      <div>
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="font-bold text-xs">{issue.title}</span>
                          <span className="text-xs font-mono font-semibold px-2 py-0.5 bg-surface/80 rounded border border-current opacity-80">
                            {issue.codeReference}
                          </span>
                        </div>
                        <p className="text-xs opacity-90 mt-1 leading-relaxed">
                          {issue.description}
                        </p>
                      </div>
                    </div>
                  </div>

                  {/* Recommendation & Auto-Fix */}
                  <div className="pt-2 border-t border-current/15 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex-1 min-w-[200px]">
                      <span className="font-semibold block">Architectural Recommendation:</span>
                      <span className="opacity-90">{issue.recommendation}</span>
                    </div>

                    {issue.autoFixLabel && issue.appliedFixPatch && (
                      <button
                        type="button"
                        onClick={() => setPendingFix({ patch: issue.appliedFixPatch!, message: `Applied auto-fix: ${issue.autoFixLabel}` })}
                        className={`min-h-11 px-3 py-1.5 rounded-lg font-bold text-xs shadow-none cursor-pointer flex items-center gap-1.5 transition-colors shrink-0 ${
                          isCrit
                            ? 'bg-danger hover:opacity-90 text-white'
                            : isWarn
                            ? 'bg-warning-tint hover:bg-warning-tint text-white'
                            : 'bg-cobalt hover:bg-cobalt-hover text-white'
                        }`}
                      >
                        <Wrench className="w-3 h-3" />
                        <span>{issue.autoFixLabel}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}

          {/* Standard Architecture Standards Reference Card */}
          <div className="p-4 bg-paper rounded-xl border border-line space-y-2 text-muted">
            <span className="font-bold text-ink block text-xs">
              Key Standards &amp; New Zealand Accreditations Enforced
            </span>
            <ul className="space-y-1.5 text-xs">
              <li className="flex items-start gap-1.5">
                <Check className="w-3.5 h-3.5 text-success shrink-0 mt-0.5" />
                <span><strong>NZBC E2/AS1 Clause 8:</strong> External moisture minimum falls, upstands &amp; anti-capillary details.</span>
              </li>
              <li className="flex items-start gap-1.5">
                <Check className="w-3.5 h-3.5 text-success shrink-0 mt-0.5" />
                <span><strong>NZMRM Code of Practice:</strong> Thermal expansion calculation (1.2mm/m) and two-piece sliding cleat spacing.</span>
              </li>
              <li className="flex items-start gap-1.5">
                <Check className="w-3.5 h-3.5 text-success shrink-0 mt-0.5" />
                <span><strong>The Roofing Store Technical Bulletin:</strong> MagnaFlow® 25-Year Marine Durability in Exposure Zone D.</span>
              </li>
              <li className="flex items-start gap-1.5">
                <Check className="w-3.5 h-3.5 text-success shrink-0 mt-0.5" />
                <span><strong>LBP Regime (Marcus Kuhtze BP134821):</strong> Producer Statement PS3 Construction compliance for Council CCC.</span>
              </li>
            </ul>
          </div>
        </div>

        {pendingFix && (
          <div role="alertdialog" aria-label="Confirm auto-fix" className="mx-4 mb-2 rounded-xl border border-warning/30 bg-warning-tint p-3 space-y-2 text-xs text-ink">
            <p className="font-semibold">Check before this changes the quote</p>
            <p>
              {'all' in pendingFix
                ? `This applies ${audit.issues.filter((i) => i.appliedFixPatch).length} auto-fixes to the quote. Pricing and quote values may change.`
                : pendingFix.message.replace('Applied auto-fix: ', 'This applies the fix: ') + '. Pricing and quote values may change.'}
            </p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  if ('all' in pendingFix) onApplyAllFixes();
                  else onApplyFixPatch(pendingFix.patch, pendingFix.message);
                  setPendingFix(null);
                }}
                className="min-h-11 md:min-h-0 rounded-lg bg-cobalt px-3 py-1.5 text-xs font-semibold text-white hover:bg-cobalt-hover"
              >
                Confirm and apply fix
              </button>
              <button type="button" onClick={() => setPendingFix(null)} className="min-h-11 md:min-h-0 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink">
                Cancel
              </button>
            </div>
            <p className="text-xs text-muted">After applying, use Undo compliance auto-fix in Quote to restore the previous quote.</p>
          </div>
        )}

        {/* Drawer Footer */}
        <div className="p-4 border-t border-line bg-paper flex items-center justify-between shrink-0">
          <span className="text-xs text-muted font-mono">
            Audit Engine v3.2 · Real-Time
          </span>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 px-4 py-2 bg-surface hover:bg-raised border border-line text-ink font-bold rounded-xl cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
