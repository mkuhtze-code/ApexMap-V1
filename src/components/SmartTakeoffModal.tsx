import React, { useState } from 'react';
import { 
  Quote, 
  RoofingProfile, 
  CoilMaterial, 
  WindZone, 
  ExposureZone, 
  ProjectCategory,
  ExistingRoofType,
  SpreadsheetSection, 
  SpreadsheetRow 
} from '../types/crm';
import { 
  MODULAR_COIL_MATERIALS, 
  MODULAR_TRAY_PROFILES 
} from '../utils/pricingMatrix';
import { 
  generateSmartScopeOfWorks, 
  parseArchitectBriefAI, 
  SmartTakeoffInput 
} from '../utils/smartRoofingEngine';
import { formatNZD } from '../utils/formatters';
import { 
  Sparkles, 
  X, 
  Ruler, 
  Wind, 
  Compass, 
  CheckCircle2, 
  AlertTriangle, 
  Building2, 
  ShieldCheck, 
  Layers, 
  Wand2, 
  ArrowRight,
  Droplets,
  HardHat,
  Hammer,
  Home,
  Check
} from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  activeQuote: Quote;
  onApplyScope: (sections: SpreadsheetSection[], rows: SpreadsheetRow[], summary: string) => void;
  defaultEdgeProtection?: boolean;
}

export const SmartTakeoffModal: React.FC<Props> = ({
  isOpen,
  onClose,
  activeQuote,
  onApplyScope,
  defaultEdgeProtection = true
}) => {
  if (!isOpen) return null;

  const [activeTab, setActiveTab] = useState<'calculator' | 'ai_brief'>('calculator');

  // Category & Re-Roof State
  const [category, setCategory] = useState<ProjectCategory>(
    activeQuote.category || (activeQuote.profile?.includes('Corrugate') ? 'Residential Re-Roof' : 'Architectural Bespoke')
  );
  const [existingRoofType, setExistingRoofType] = useState<ExistingRoofType>(
    activeQuote.existingRoofType || 'Corrugated Iron'
  );
  const [includeScaffoldingEdgeProtection, setIncludeScaffoldingEdgeProtection] = useState<boolean>(
    defaultEdgeProtection
  );
  const [includePurlinScrewDown, setIncludePurlinScrewDown] = useState<boolean>(true);

  // Takeoff Input State initialized from active quote
  const [roofAreaM2, setRoofAreaM2] = useState<number>(activeQuote.roofAreaM2 || 220);
  const [pitchDegrees, setPitchDegrees] = useState<number>((activeQuote as any).pitchDegrees || (category === 'Residential Re-Roof' ? 12 : 4));
  const [windZone, setWindZone] = useState<WindZone>(activeQuote.windZone || 'Very High');
  const [exposureZone, setExposureZone] = useState<ExposureZone>(activeQuote.exposureZone || 'Zone D (Severe Marine)');
  const [preferredProfile, setPreferredProfile] = useState<RoofingProfile>(
    activeQuote.profile || (category === 'Residential Re-Roof' ? 'TRS Corrugate 0.55mm' : 'Archtech Super Seam 38mm')
  );
  const [preferredMaterial, setPreferredMaterial] = useState<CoilMaterial>(activeQuote.material || 'The Roofing Store MagnaFlow®');
  const [preferredPanMm, setPreferredPanMm] = useState<number>(preferredProfile.includes('Corrugate') ? 762 : 450);
  const [wallCladdingAreaM2, setWallCladdingAreaM2] = useState<number>(category === 'Architectural Bespoke' ? 50 : 0);
  const [wallProfile, setWallProfile] = useState<RoofingProfile>('Archtech Interlocking Panels');
  const [storeys, setStoreys] = useState<number>(category === 'Residential Re-Roof' ? 1 : 2);
  const [includeRainwater, setIncludeRainwater] = useState<boolean>(true);
  const [targetMarginPercent, setTargetMarginPercent] = useState<number>(category === 'Residential Re-Roof' ? 22 : 20);

  // AI Brief Text State
  const [briefText, setBriefText] = useState<string>(
    `Re-roof enquiry for 142 Richmond Road, Grey Lynn:
Existing weathered corrugated iron roof (approx 190 m² at 15° pitch).
Looking to strip and replace with new 0.55mm TRS Corrugate in Slate Grey / Ebony with new synthetic underlay.
Require perimeter edge protection to comply with WorkSafe NZ, check all timber purlins and re-screw.
Also replace old rusty spouting with new continuous quarter-round gutters and two downpipes.`
  );
  const [isAiParsing, setIsAiParsing] = useState<boolean>(false);
  const [aiParseMessage, setAiParseMessage] = useState<string | null>(null);
  const [pendingApply, setPendingApply] = useState<boolean>(false);

  // Handle Category Switch
  const handleCategoryChange = (newCat: ProjectCategory) => {
    setCategory(newCat);
    if (newCat === 'Residential Re-Roof') {
      setPreferredProfile('TRS Corrugate 0.55mm');
      setPreferredPanMm(762);
      setPitchDegrees(12);
      setStoreys(1);
      setWallCladdingAreaM2(0);
      setTargetMarginPercent(22);
    } else if (newCat === 'Architectural Bespoke') {
      setPreferredProfile('Archtech Super Seam 38mm');
      setPreferredPanMm(450);
      setPitchDegrees(4);
      setStoreys(2);
      setWallCladdingAreaM2(60);
      setTargetMarginPercent(20);
    } else if (newCat === 'Commercial / Industrial') {
      setPreferredProfile('TRS Plumbdeck Trapezoidal 0.55mm');
      setPreferredPanMm(760);
      setPitchDegrees(3.5);
      setStoreys(2);
      setTargetMarginPercent(18);
    }
  };

  // Handle AI brief extraction
  const handleAIBriefExtract = async () => {
    if (!briefText.trim()) return;
    setIsAiParsing(true);
    setAiParseMessage(null);
    try {
      const extracted = await parseArchitectBriefAI(briefText);
      if (extracted.category) handleCategoryChange(extracted.category);
      if (extracted.existingRoofType) setExistingRoofType(extracted.existingRoofType);
      if (extracted.roofAreaM2) setRoofAreaM2(extracted.roofAreaM2);
      if (extracted.pitchDegrees !== undefined) setPitchDegrees(extracted.pitchDegrees);
      if (extracted.windZone) setWindZone(extracted.windZone);
      if (extracted.exposureZone) setExposureZone(extracted.exposureZone);
      if (extracted.preferredProfile) setPreferredProfile(extracted.preferredProfile);
      if (extracted.preferredMaterial) setPreferredMaterial(extracted.preferredMaterial);
      if (extracted.wallCladdingAreaM2 !== undefined) setWallCladdingAreaM2(extracted.wallCladdingAreaM2);

      setAiParseMessage('Successfully extracted project category, roof dimensions, and specifications!');
      setActiveTab('calculator');
    } catch (err: any) {
      setAiParseMessage('Could not extract parameters. Please verify input.');
    } finally {
      setIsAiParsing(false);
    }
  };

  // Real-time calculation using smart roofing engine
  const takeoffInput: SmartTakeoffInput = {
    category,
    existingRoofType: category === 'Residential Re-Roof' ? existingRoofType : 'None (New Build)',
    includeScaffoldingEdgeProtection,
    includePurlinScrewDown,
    roofAreaM2,
    pitchDegrees,
    windZone,
    exposureZone,
    preferredProfile,
    preferredMaterial,
    preferredPanMm,
    wallCladdingAreaM2,
    wallProfile,
    storeys,
    includeRainwater,
    targetMarginPercent
  };

  const preview = generateSmartScopeOfWorks(takeoffInput);
  const previewGrandTotal = preview.rows.reduce((sum, r) => sum + r.totalNZD, 0);
  const previewCostTotal = preview.rows.reduce((sum, r) => sum + (r.unitCostNZD * r.quantity * (1 + (r.wastagePercent || 0) / 100)), 0);

  const handleApplyToQuote = () => {
    onApplyScope(preview.sections, preview.rows, preview.executiveSummary);
    setPendingApply(false);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-paper backdrop-blur-2xs flex items-center justify-center p-3 sm:p-5 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_input]:min-h-11 max-lg:[&_textarea]:min-h-11 max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11">
      <div className="bg-surface rounded-lg border border-line shadow-none max-w-4xl w-full max-h-[92vh] flex flex-col overflow-hidden text-xs">
        {/* Modal Header */}
        <div className="px-5 py-4 bg-surface">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-cobalt text-white rounded-lg border border-line-strong">
              <Sparkles className="w-5 h-5 animate-pulse" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-base font-bold text-ink">Smart Scope &amp; Takeoff Engine</h3>
                <span className="text-xs bg-cobalt text-white px-2 py-0.5 rounded font-mono font-semibold border border-line-strong">
                  NZBC E2/AS1 Automated
                </span>
              </div>
              <p className="text-xs text-ink-2 mt-0.5">
                What it does: builds scope sections, quantities and rates for this quote. Next: check the preview, then confirm Apply.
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

        {/* Tab Selection */}
        <div className="px-5 pt-3 pb-2 border-b border-line bg-paper flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('calculator')}
            className={`min-h-11 md:min-h-0 px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'calculator'
                ? 'bg-surface text-ink border border-line shadow-none'
                : 'text-muted hover:text-ink'
            }`}
          >
            <Ruler className="w-3.5 h-3.5 text-cobalt" />
            <span>Parametric Takeoff Calculator</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ai_brief')}
            className={`min-h-11 md:min-h-0 px-3 py-1.5 rounded-lg font-semibold transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === 'ai_brief'
                ? 'bg-surface text-ink border border-line shadow-none'
                : 'text-muted hover:text-ink'
            }`}
          >
            <Wand2 className="w-3.5 h-3.5 text-cobalt" />
            <span>AI Brief &amp; Email Parser</span>
          </button>
        </div>

        {/* Content Body */}
        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {aiParseMessage && (
            <div className="p-3 bg-success-tint border border-success/30 rounded-lg text-success flex items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-success shrink-0" />
                <span>{aiParseMessage}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {/Could not/i.test(aiParseMessage) && (
                  <button type="button" onClick={handleAIBriefExtract} className="min-h-11 md:min-h-0 rounded-lg border border-success/30 bg-surface px-3 py-1 text-xs font-semibold text-success">
                    Retry
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setAiParseMessage(null)}
                  aria-label="Dismiss message"
                  className="min-h-11 min-w-11 md:min-h-0 md:min-w-0 text-success font-bold flex items-center justify-center"
                >
                  ✕
                </button>
              </div>
            </div>
          )}

          {activeTab === 'ai_brief' ? (
            /* AI Brief Extractor Tab */
            <div className="space-y-4">
              <div className="p-3.5 bg-raised rounded-xl border border-line space-y-1">
                <span className="font-bold text-cobalt block">Natural Language Project Brief &amp; Re-Roof Extractor</span>
                <p className="text-xs text-cobalt">
                  Paste email correspondence, re-roof site notes, architect tender briefs, or council plans. The AI engine automatically detects project type (Re-roof vs Bespoke build), dimensions, existing substrate, and profiles.
                </p>
              </div>

              {/* Sample Quick-Presets */}
              <div className="flex flex-wrap items-center gap-1.5 text-xs">
                <span className="text-muted font-medium">Quick Sample Briefs:</span>
                <button
                  type="button"
                  onClick={() => setBriefText(`Residential re-roof enquiry for 142 Richmond Road, Grey Lynn:
Existing weathered corrugated iron roof (approx 190 m² at 15° pitch).
Looking to strip and replace with new 0.55mm TRS Corrugate in Slate Grey / Ebony with new synthetic underlay.
Require perimeter edge protection to comply with WorkSafe NZ, check all timber purlins and re-screw.
Also replace old rusty spouting with new continuous quarter-round gutters and two downpipes.`)}
                  className="min-h-11 md:min-h-0 px-2 py-0.5 bg-paper hover:bg-raised text-ink rounded border border-line font-medium cursor-pointer"
                >
                  🔨 Villa Re-Roof (Iron)
                </button>
                <button
                  type="button"
                  onClick={() => setBriefText(`Re-roof tender for 34 Ocean View Road, Takapuna:
Current roof is 240 m² decramastic pressed metal tiles in poor condition, 18° pitch, coastal Zone D.
Owner wants to strip decramastic tiles and battens, de-nail, and install TRS Plumbdeck Trapezoidal 0.55mm in MagnaFlow®.
Include WorkSafe perimeter scaffolding and continuous 150mm Colorsteel spouting.`)}
                  className="min-h-11 md:min-h-0 px-2 py-0.5 bg-paper hover:bg-raised text-ink rounded border border-line font-medium cursor-pointer"
                >
                  🔨 Takapuna Tile Conversion
                </button>
                <button
                  type="button"
                  onClick={() => setBriefText(`Architectural tender from Fearon Hay Architects:
New high-end coastal residence at 88 Matakana Valley Road.
Main roof is approximately 280 m² at 4° pitch requiring continuous Archtech Super Seam 38mm standing seam with 316 stainless sliding clips.
Also requires 80 m² of vertical interlocking wall cladding with 25mm shadow reveal.
Wind zone is Extra High (Zone D Severe Marine). MagnaFlow® substrate required.`)}
                  className="min-h-11 md:min-h-0 px-2 py-0.5 bg-paper hover:bg-raised text-ink rounded border border-line font-medium cursor-pointer"
                >
                  🏛️ Matakana Bespoke Build
                </button>
              </div>

              <div>
                <label className="font-bold text-ink block mb-1.5">
                  Paste Brief, Re-Roof Notes, or Architect Specifications
                </label>
                <textarea
                  rows={6}
                  value={briefText}
                  onChange={(e) => setBriefText(e.target.value)}
                  placeholder="Paste enquiry details here..."
                  className="w-full p-3 border border-line rounded-xl font-mono text-xs text-ink focus:outline-none focus:ring-2 focus:ring-cobalt focus:border-line"
                />
              </div>

              <div className="flex items-center justify-between pt-1">
                <span className="text-xs text-muted">
                  Powered by Google Gemini 3.8 Flash + NZ Building Code Engine
                </span>
                <button
                  type="button"
                  onClick={handleAIBriefExtract}
                  disabled={isAiParsing}
                  className="min-h-11 md:min-h-0 px-4 py-2 bg-raised hover:bg-raised text-ink font-bold rounded-xl shadow-none transition-colors cursor-pointer flex items-center gap-2 disabled:opacity-50"
                >
                  <Sparkles className="w-4 h-4" />
                  <span>{isAiParsing ? 'Analyzing Scope...' : 'Extract & Auto-Fill Form'}</span>
                </button>
              </div>
            </div>
          ) : (
            /* Parametric Inputs & Live Preview */
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
              {/* Left Column: Form Controls (7 cols) */}
              <div className="lg:col-span-7 space-y-4">
                
                {/* Project Category Bar */}
                <div className="p-3 bg-paper/80 rounded-xl border border-line space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-ink text-xs">Project Classification &amp; Scope</span>
                    <span className="text-xs text-muted">All Profiled Metal Roofing Specialists</span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {[
                      { id: 'Residential Re-Roof', label: 'Residential Re-Roof', icon: '🔨' },
                      { id: 'New Residential Build', label: 'New Long-Run Build', icon: '🏡' },
                      { id: 'Architectural Bespoke', label: 'Bespoke Architectural', icon: '🏛️' },
                      { id: 'Commercial / Industrial', label: 'Commercial / Rib', icon: '🏢' }
                    ].map((cat) => (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => handleCategoryChange(cat.id as ProjectCategory)}
                        className={`min-h-11 md:min-h-0 px-2.5 py-1.5 rounded-lg font-semibold text-center transition-all cursor-pointer flex items-center justify-center gap-1.5 border ${
                          category === cat.id
                            ? 'bg-cobalt text-white border-line-strong shadow-none'
                            : 'bg-surface text-ink border-line hover:bg-paper'
                        }`}
                      >
                        <span>{cat.icon}</span>
                        <span className="text-xs truncate">{cat.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                {/* Re-Roof Specific Scope Settings */}
                {category === 'Residential Re-Roof' && (
                  <div className="p-3.5 bg-warning-tint rounded-xl border border-warning/30 space-y-3">
                    <div className="flex items-center justify-between border-b border-warning/30/80 pb-1.5">
                      <span className="font-bold text-warning text-xs flex items-center gap-1.5">
                        <Hammer className="w-3.5 h-3.5 text-warning" />
                        <span>Re-Roof Strip &amp; WorkSafe Height Safety Configuration</span>
                      </span>
                      <span className="text-xs bg-warning-tint text-warning font-bold px-1.5 py-0.5 rounded">
                        Turnkey Package
                      </span>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="font-medium text-warning block mb-1">
                          Existing Roof Covering to Strip
                        </label>
                        <select
                          value={existingRoofType}
                          onChange={(e) => setExistingRoofType(e.target.value as ExistingRoofType)}
                          className="w-full px-2.5 py-1.5 bg-surface border border-warning/30 rounded-lg font-medium text-ink focus:ring-1 focus:ring-cobalt"
                        >
                          <option value="Corrugated Iron">Corrugated Iron (Strip &amp; Scrap)</option>
                          <option value="Decramastic / Metal Tile">Decramastic / Pressed Metal Tiles</option>
                          <option value="Concrete / Clay Tile">Concrete / Clay Tile (Heavy Strip)</option>
                          <option value="Asbestos Super Six / Shingles">Asbestos Super Six (Class B Certified)</option>
                          <option value="Membrane / Butynol">Degraded Membrane / Butynol</option>
                        </select>
                      </div>

                      <div className="space-y-2 pt-1">
                        <label className="flex items-center gap-2 cursor-pointer text-ink">
                          <input
                            type="checkbox"
                            checked={includeScaffoldingEdgeProtection}
                            onChange={(e) => setIncludeScaffoldingEdgeProtection(e.target.checked)}
                            className="rounded border-warning/30 text-warning focus:ring-cobalt"
                          />
                          <span className="text-xs font-medium">WorkSafe NZ Perimeter Edge Protection</span>
                        </label>
                        <label className="flex items-center gap-2 cursor-pointer text-ink">
                          <input
                            type="checkbox"
                            checked={includePurlinScrewDown}
                            onChange={(e) => setIncludePurlinScrewDown(e.target.checked)}
                            className="rounded border-warning/30 text-warning focus:ring-cobalt"
                          />
                          <span className="text-xs font-medium">Purlin Structural Inspection &amp; Bugle Screws</span>
                        </label>
                      </div>
                    </div>
                  </div>
                )}

                {/* Envelope Areas & Slope */}
                <div className="p-3.5 bg-paper rounded-xl border border-line space-y-3">
                  <span className="font-bold text-ink block border-b pb-1 text-xs">
                    Dimensions &amp; Surface Area
                  </span>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="font-medium text-ink block mb-1">
                        Roof Area (Plan m²)
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={10000}
                        value={roofAreaM2}
                        onChange={(e) => setRoofAreaM2(Number(e.target.value) || 0)}
                        className="w-full px-2.5 py-1.5 border border-line rounded-lg font-mono font-bold text-ink focus:ring-1 focus:ring-cobalt"
                      />
                    </div>

                    <div>
                      <label className="font-medium text-ink block mb-1">
                        Roof Pitch (Degrees °)
                      </label>
                      <input
                        type="number"
                        min={3}
                        max={60}
                        value={pitchDegrees}
                        onChange={(e) => setPitchDegrees(Number(e.target.value) || 0)}
                        className="w-full px-2.5 py-1.5 border border-line rounded-lg font-mono font-bold text-ink focus:ring-1 focus:ring-cobalt"
                      />
                    </div>

                    <div>
                      <label className="font-medium text-ink block mb-1">
                        Building Height
                      </label>
                      <select
                        value={storeys}
                        onChange={(e) => setStoreys(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 border border-line rounded-lg font-medium text-ink focus:ring-1 focus:ring-cobalt"
                      >
                        <option value={1}>Single Storey</option>
                        <option value={2}>2-Storey Standard</option>
                        <option value={3}>3-Storey / Steep Access</option>
                      </select>
                    </div>

                    <div>
                      <label className="font-medium text-ink block mb-1">
                        Wall Cladding (m²)
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={5000}
                        value={wallCladdingAreaM2}
                        onChange={(e) => setWallCladdingAreaM2(Number(e.target.value) || 0)}
                        className="w-full px-2.5 py-1.5 border border-line rounded-lg font-mono font-bold text-ink focus:ring-1 focus:ring-cobalt"
                      />
                    </div>

                    <div>
                      <label className="font-medium text-ink block mb-1">
                        Cover / Pan Width (mm)
                      </label>
                      <input
                        type="number"
                        value={preferredPanMm}
                        onChange={(e) => setPreferredPanMm(Number(e.target.value) || 450)}
                        className="w-full px-2.5 py-1.5 border border-line rounded-lg font-mono font-bold text-ink focus:ring-1 focus:ring-cobalt"
                      />
                    </div>

                    <div>
                      <label className="font-medium text-ink block mb-1">
                        Target Margin %
                      </label>
                      <input
                        type="number"
                        min={10}
                        max={50}
                        value={targetMarginPercent}
                        onChange={(e) => setTargetMarginPercent(Number(e.target.value) || 20)}
                        className="w-full px-2.5 py-1.5 border border-line rounded-lg font-mono font-bold text-ink focus:ring-1 focus:ring-cobalt"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* Right Column: Live Bill of Materials & Calculations (5 cols) */}
              <div className="lg:col-span-5 space-y-3">
                <div className="p-4 bg-surface text-ink rounded-xl space-y-3 shadow-none">
                  <div className="flex items-center justify-between border-b border-line pb-2">
                    <span className="font-bold text-xs uppercase tracking-wide text-cobalt">
                      Calculated Bill of Quantities
                    </span>
                    <span className="font-mono text-xs bg-raised px-2 py-0.5 rounded text-ink-2">
                      {preview.sections.length} Packages · {preview.rows.length} Items
                    </span>
                  </div>

                  <div className="space-y-2 text-xs font-mono divide-y divide-line">
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-muted">Project Category:</span>
                      <span className="font-bold text-cobalt">{category}</span>
                    </div>
                    {category === 'Residential Re-Roof' && (
                      <>
                        <div className="flex items-center justify-between pt-1">
                          <span className="text-warning">Demolition &amp; Strip:</span>
                          <span className="font-bold text-ink">{preview.totalTrayM2} m² ({existingRoofType})</span>
                        </div>
                        {includeScaffoldingEdgeProtection && (
                          <div className="flex items-center justify-between pt-1">
                            <span className="text-warning">WorkSafe Edge Protection:</span>
                            <span className="font-bold text-ink">{Math.round(Math.sqrt(roofAreaM2) * 4.2)} lm perimeter</span>
                          </div>
                        )}
                      </>
                    )}
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-muted">New Roof Envelope:</span>
                      <span className="font-bold text-ink">{preview.totalTrayM2} m² (slope area)</span>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-muted">Profile / Sheets:</span>
                      <span className="font-bold text-ink">{preview.totalTrayLm} lm ({preferredProfile})</span>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-muted">Fasteners / Cleats:</span>
                      <span className="font-bold text-ink">
                        {preferredProfile.includes('Corrugate') || preferredProfile.includes('Plumbdeck')
                          ? `${preview.totalFixingClipsCount} Class 4/5 Hex Screws`
                          : `${preview.totalFixingClipsCount} 316 Stainless Cleats`}
                      </span>
                    </div>
                    <div className="flex items-center justify-between pt-1">
                      <span className="text-muted">Perimeter Flashings:</span>
                      <span className="font-bold text-ink">{preview.totalFlashingLm} lm (Ridge, Barge, Apron)</span>
                    </div>
                    {includeRainwater && (
                      <div className="flex items-center justify-between pt-1">
                        <span className="text-muted">Continuous Rainwater:</span>
                        <span className="font-bold text-ink">{Math.round(Math.sqrt(roofAreaM2) * 1.8)} lm + downpipes</span>
                      </div>
                    )}
                  </div>

                  {/* Financial Ribbon */}
                  <div className="pt-2 border-t border-line space-y-1 text-xs">
                    <div className="flex items-center justify-between text-ink-2">
                      <span>Wholesale TRS Supply + Labour:</span>
                      <span className="font-mono">{formatNZD(previewCostTotal)}</span>
                    </div>
                    <div className="flex items-center justify-between text-ink-2">
                      <span>Subtotal (excl. GST):</span>
                      <span className="font-mono">{formatNZD(previewGrandTotal)}</span>
                    </div>
                    <div className="flex items-center justify-between text-success font-bold text-sm pt-1 border-t border-line">
                      <span>Total Contract Sum (incl. 15% GST):</span>
                      <span className="font-mono">{formatNZD(previewGrandTotal * 1.15)}</span>
                    </div>
                  </div>
                </div>

                {/* Code Compliance Indicator Card */}
                <div className={`p-3.5 rounded-xl border ${
                  preview.complianceAudit.status === 'compliant'
                    ? 'bg-success-tint border-success/30 text-success'
                    : preview.complianceAudit.status === 'warning'
                    ? 'bg-warning-tint border-warning/30 text-warning'
                    : 'bg-danger-tint border-danger/30 text-danger'
                }`}>
                  <div className="flex items-center justify-between mb-1">
                    <div className="flex items-center gap-1.5 font-bold text-xs">
                      {preview.complianceAudit.status === 'compliant' ? (
                        <CheckCircle2 className="w-4 h-4 text-success" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-warning" />
                      )}
                      <span>NZBC E2/AS1 Compliance Score: {preview.complianceAudit.overallScore}%</span>
                    </div>
                    <span className="text-xs font-mono font-bold uppercase">
                      {preview.complianceAudit.status}
                    </span>
                  </div>
                  <p className="text-xs opacity-90 leading-relaxed">
                    {preview.complianceAudit.summary}
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {pendingApply && (
          <div role="alertdialog" aria-label="Confirm scope change" className="mx-5 mb-2 rounded-xl border border-warning/30 bg-warning-tint p-3 space-y-2 text-xs text-ink">
            <p className="font-semibold">Check before this changes the quote</p>
            <p>
              This replaces the quote sections and rows with {preview.sections.length} sections and {preview.rows.length} line items. Rates and the quote total will change. After applying, use Undo Smart Scope change to restore the previous quote.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={handleApplyToQuote} className="min-h-11 md:min-h-0 rounded-lg bg-cobalt px-3 py-1.5 text-xs font-semibold text-white hover:bg-cobalt-hover">
                Confirm and apply scope
              </button>
              <button type="button" onClick={() => setPendingApply(false)} className="min-h-11 md:min-h-0 rounded-lg border border-line bg-surface px-3 py-1.5 text-xs font-semibold text-ink">
                Cancel
              </button>
            </div>
          </div>
        )}
        {/* Modal Footer */}
        <div className="px-5 py-3.5 bg-paper border-t border-line flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-muted">
            Clicking apply populates all sections, m², items, dynamic matrix rates, and formulas into your active quote.
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-11 px-4 py-2 border border-line hover:bg-paper text-ink font-semibold rounded-xl transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => setPendingApply(true)}
              disabled={pendingApply}
              className="min-h-11 px-5 py-2 bg-cobalt hover:bg-cobalt-hover disabled:opacity-50 text-white font-bold rounded-xl shadow-none transition-colors cursor-pointer flex items-center gap-2"
            >
              <span>Apply Generated Scope ({formatNZD(previewGrandTotal * 1.15)})</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
