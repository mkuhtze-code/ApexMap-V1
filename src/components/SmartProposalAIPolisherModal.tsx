import React, { useState } from 'react';
import { Quote } from '../types/crm';
import { generateAIAssistedProposal } from '../utils/smartRoofingEngine';
import { 
  Sparkles, 
  X, 
  Building, 
  HardHat, 
  Home, 
  Check, 
  Copy, 
  RotateCcw,
  Sliders,
  Send
} from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  activeQuote: Quote;
  currentLetterText: string;
  onApplyLetter: (newLetter: string) => void;
}

export const SmartProposalAIPolisherModal: React.FC<Props> = ({
  isOpen,
  onClose,
  activeQuote,
  currentLetterText,
  onApplyLetter
}) => {
  if (!isOpen) return null;

  const [clientType, setClientType] = useState<'architect' | 'commercial_contractor' | 'homeowner'>('architect');
  const [tone, setTone] = useState<'rigorous' | 'premium' | 'collaborative'>('premium');
  const [generatedText, setGeneratedText] = useState<string>(currentLetterText);
  const [isGenerating, setIsGenerating] = useState<boolean>(false);
  const [copiedToast, setCopiedToast] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingApply, setPendingApply] = useState<boolean>(false);

  const handleGenerate = async () => {
    setIsGenerating(true);
    setError(null);
    setPendingApply(false);
    try {
      const result = await generateAIAssistedProposal({
        quote: activeQuote,
        clientType,
        tone
      });
      setGeneratedText(result);
    } catch (err) {
      setError('Could not write the proposal text. Check the quote, then retry.');
      console.error(err);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(generatedText);
    setCopiedToast(true);
    setTimeout(() => setCopiedToast(false), 3000);
  };

  const handleApply = () => {
    onApplyLetter(generatedText);
    setPendingApply(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-paper backdrop-blur-2xs flex items-center justify-center p-4 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_input]:min-h-11 max-lg:[&_textarea]:min-h-11 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11">
      <div className="bg-surface rounded-lg border border-line shadow-none max-w-2xl w-full max-h-[90vh] flex flex-col overflow-hidden text-xs">
        {/* Header */}
        <div className="p-4 bg-surface">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-cobalt text-white rounded-lg border border-line-strong">
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <h3 className="font-bold text-sm text-ink">AI Proposal Narrative &amp; Cover Letter Polisher</h3>
              <p className="text-xs text-ink-2">
                What it does: rewrites the client cover letter for the chosen reader. Next: generate, check the preview, then confirm Apply.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 min-w-11 flex items-center justify-center text-muted hover:text-ink rounded-lg transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Content */}
        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          {/* Persona Selection */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <label className="font-bold text-ink block">Target Client Persona &amp; Project Type</label>
              <span className="text-xs text-muted font-medium">All Profiled Metal Roofing (Re-Roofs to Bespoke)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div
                onClick={() => setClientType('homeowner')}
                className={`p-3 rounded-xl border cursor-pointer transition-all ${
                  clientType === 'homeowner'
                    ? 'border-line bg-raised ring-1 ring-cobalt text-cobalt'
                    : 'border-line hover:bg-paper text-ink'
                }`}
              >
                <div className="flex items-center gap-2 font-bold mb-1">
                  <Home className="w-4 h-4 text-cobalt" />
                  <span>Residential Re-Roof</span>
                </div>
                <p className="text-xs text-muted">
                  Turnkey peace of mind: weather-tight daily staging, skip bins, WorkSafe edge protection, magnetic nail sweep, and 10-yr guarantee.
                </p>
              </div>

              <div
                onClick={() => setClientType('architect')}
                className={`p-3 rounded-xl border cursor-pointer transition-all ${
                  clientType === 'architect'
                    ? 'border-line-strong bg-cobalt-tint ring-1 ring-cobalt text-cobalt'
                    : 'border-line hover:bg-paper text-ink'
                }`}
              >
                <div className="flex items-center gap-2 font-bold mb-1">
                  <Building className="w-4 h-4 text-cobalt" />
                  <span>Architectural Bespoke</span>
                </div>
                <p className="text-xs text-muted">
                  Focus on crisp shadow lines, concealed 316 cleats, NZBC E2/AS1 conformance, custom flashings, and Marcus Kuhtze LBP sign-off.
                </p>
              </div>

              <div
                onClick={() => setClientType('commercial_contractor')}
                className={`p-3 rounded-xl border cursor-pointer transition-all ${
                  clientType === 'commercial_contractor'
                    ? 'border-line-strong bg-cobalt-tint ring-1 ring-cobalt text-cobalt'
                    : 'border-line hover:bg-paper text-ink'
                }`}
              >
                <div className="flex items-center gap-2 font-bold mb-1">
                  <HardHat className="w-4 h-4 text-ink" />
                  <span>Commercial / Main GC</span>
                </div>
                <p className="text-xs text-muted">
                  Focus on NZ Construction Contracts Act (CCA 2002) claims, SSSP safety registers, PS3 producer statements, and crane logistics.
                </p>
              </div>
            </div>
          </div>

          {/* Tone Selector */}
          <div className="flex items-center justify-between border-t border-line pt-3">
            <div className="flex items-center gap-2">
              <span className="font-bold text-ink text-xs">Tone:</span>
              <div className="flex items-center bg-paper p-0.5 rounded-lg border border-line">
                <button
                  type="button"
                  onClick={() => setTone('premium')}
                  className={`min-h-11 md:min-h-0 px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                    tone === 'premium' ? 'bg-surface text-ink shadow-none' : 'text-muted'
                  }`}
                >
                  Refined Architectural
                </button>
                <button
                  type="button"
                  onClick={() => setTone('rigorous')}
                  className={`min-h-11 md:min-h-0 px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                    tone === 'rigorous' ? 'bg-surface text-ink shadow-none' : 'text-muted'
                  }`}
                >
                  Technical &amp; Rigorous
                </button>
                <button
                  type="button"
                  onClick={() => setTone('collaborative')}
                  className={`min-h-11 md:min-h-0 px-2.5 py-1 rounded text-xs font-semibold cursor-pointer ${
                    tone === 'collaborative' ? 'bg-surface text-ink shadow-none' : 'text-muted'
                  }`}
                >
                  Approachable
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={handleGenerate}
              disabled={isGenerating}
              className="min-h-11 px-3.5 py-1.5 bg-cobalt hover:bg-cobalt-hover text-white font-bold rounded-lg shadow-none cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>{isGenerating ? 'Writing Proposal Narrative...' : 'Generate with Gemini AI'}</span>
            </button>
          </div>

          {error && (
            <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-danger/30 bg-danger-tint px-3 py-2 text-xs text-danger">
              <span>{error}</span>
              <button
                type="button"
                onClick={handleGenerate}
                className="inline-flex min-h-11 md:min-h-8 items-center rounded-lg border border-danger/30 bg-surface px-3 text-xs font-semibold text-danger"
              >
                Retry
              </button>
            </div>
          )}

          {isGenerating && (
            <div className="flex items-center gap-2 rounded-xl border border-line bg-paper px-3 py-2 text-xs text-ink-2">
              <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-cobalt border-t-transparent" />
              Writing the cover letter. This takes a moment.
            </div>
          )}

          {/* Textarea for preview and edits */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="font-bold text-ink">Executive Proposal Cover Letter</label>
              <button
                type="button"
                onClick={handleCopy}
                className="min-h-11 md:min-h-0 text-xs font-semibold text-muted hover:text-ink flex items-center gap-1 cursor-pointer"
              >
                <Copy className="w-3 h-3" />
                <span>{copiedToast ? 'Copied!' : 'Copy'}</span>
              </button>
            </div>
            <textarea
              rows={8}
              value={generatedText}
              onChange={(e) => setGeneratedText(e.target.value)}
              className="w-full p-3 border border-line rounded-xl font-sans text-xs text-ink focus:outline-none focus:ring-2 focus:ring-cobalt leading-relaxed"
            />
          </div>
        </div>

        {pendingApply && (
          <div role="alertdialog" aria-label="Confirm proposal text change" className="mx-4 mb-2 rounded-xl border border-warning/30 bg-warning-tint p-3 space-y-2 text-xs text-ink">
            <p className="font-semibold">Check before this changes the proposal</p>
            <p>This replaces the client cover letter text with the version above. Pricing and line items do not change.</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleApply}
                className="min-h-11 md:min-h-0 rounded-lg bg-cobalt px-3 py-1.5 text-xs font-semibold text-white hover:bg-cobalt-hover"
              >
                Confirm and apply text
              </button>
              <button
                type="button"
                onClick={() => setPendingApply(false)}
                className="min-h-11 md:min-h-0 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink"
              >
                Keep old text
              </button>
            </div>
            <p className="text-xs text-muted">After applying, use Undo AI cover letter change in Quote to restore the previous letter.</p>
          </div>
        )}

        {/* Footer */}
        <div className="p-4 border-t border-line bg-paper flex items-center justify-between shrink-0">
          <span className="text-xs text-muted">
            Updates the client portal executive cover letter block.
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => { setPendingApply(false); onClose(); }}
              className="min-h-11 px-3.5 py-1.5 border border-line hover:bg-paper text-ink font-semibold rounded-lg cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => setPendingApply(true)}
              disabled={pendingApply || generatedText === currentLetterText}
              className="min-h-11 px-4 py-2 bg-cobalt hover:bg-cobalt-hover text-white font-bold rounded-lg shadow-none cursor-pointer flex items-center gap-1.5 disabled:opacity-50"
            >
              <Check className="w-3.5 h-3.5" />
              <span>Apply to Proposal</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
