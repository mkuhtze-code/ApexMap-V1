import React, { useState } from 'react';
import { RoofSectionDef, LayDirection } from '../../types/sections';
import { X, ArrowRight, ArrowLeft, Compass, Check, Sparkles } from 'lucide-react';

interface Props {
  section: RoofSectionDef | null;
  isOpen: boolean;
  onClose: () => void;
  onSave: (sectionId: string, updates: { pitchDeg: number; layDirection: LayDirection; name?: string }) => void;
}

const COMMON_PITCHES = [5, 8, 12, 15, 18, 22.5, 25, 30];

export const SectionEditModal: React.FC<Props> = ({
  section,
  isOpen,
  onClose,
  onSave
}) => {
  if (!isOpen || !section) return null;

  const [pitch, setPitch] = useState<number>(section.pitchDeg);
  const [direction, setDirection] = useState<LayDirection>(section.layDirection);
  const [customName, setCustomName] = useState<string>(section.subtitle);

  const handleSave = () => {
    onSave(section.id, {
      pitchDeg: pitch,
      layDirection: direction,
      name: customName.trim() || section.subtitle
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 animate-in fade-in max-lg:[&_button]:min-h-11 max-lg:[&_button]:min-w-11 max-lg:[&_a]:min-h-11 max-lg:[&_a]:min-w-11 max-lg:[&_input]:min-h-11 max-lg:[&_input]:min-w-11 max-lg:[&_select]:min-h-11 max-lg:[&_textarea]:min-h-11">
      <div className="bg-ink border border-line text-white w-full sm:max-w-md rounded-t-lg sm:rounded-lg flex flex-col  overflow-hidden animate-in slide-in-from-bottom-4">
        {/* Header with Section Color Swatch */}
        <div className="p-4 sm:p-5 border-b border-line flex items-center justify-between bg-ink/70">
          <div className="flex items-center gap-3">
            <div
              className="w-8 h-8 rounded-xl flex items-center justify-center font-extrabold text-sm text-white  font-mono"
              style={{ backgroundColor: section.color }}
            >
              {section.code}
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-white flex items-center gap-1.5">
                <span>{section.label}</span>
                <span className="text-xs text-muted font-normal">({section.role})</span>
              </h3>
              <p className="text-xs text-muted">{section.subtitle}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-ink hover:bg-ink flex items-center justify-center text-muted font-bold transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Content */}
        <div className="p-4 sm:p-5 space-y-5 text-xs">
          {/* Section Pairing Status */}
          <div className="p-3 rounded-lg bg-ink border border-line space-y-1">
            <div className="text-xs font-bold uppercase tracking-wider text-muted">
              Offcut Relationship
            </div>
            <div className="text-xs font-semibold text-white flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-warning shrink-0" />
              <span>{section.pairingSummary}</span>
            </div>
            <div className="text-xs text-muted mt-1">
              Nominal Run: <strong className="text-white">{section.nominalLengthM} m</strong> · Width: <strong className="text-white">{section.widthM} m</strong> · {section.sheetCount} sheets
            </div>
          </div>

          {/* 1. PITCH SELECTOR */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold uppercase tracking-wider text-muted">
                Roof Pitch: <span className="text-white font-mono text-sm">{pitch} °</span>
              </label>
              <span className="text-xs text-muted">Fall: 1:{Math.round(1 / Math.tan((pitch * Math.PI) / 180))}</span>
            </div>

            {/* Tactile Pitch Preset Buttons */}
            <div className="grid grid-cols-4 gap-2">
              {COMMON_PITCHES.map((deg) => (
                <button
                  key={deg}
                  onClick={() => setPitch(deg)}
                  className={`py-2 rounded-xl font-bold font-mono text-xs transition-all cursor-pointer ${
                    pitch === deg
                      ? 'bg-cobalt text-white '
                      : 'bg-ink text-muted hover:bg-ink border border-line'
                  }`}
                >
                  {deg} °
                </button>
              ))}
            </div>

            {/* Slider fine tune */}
            <input
              type="range"
              min="3"
              max="45"
              step="0.5"
              value={pitch}
              onChange={(e) => setPitch(Number(e.target.value))}
              className="w-full accent-cobalt/30 cursor-pointer"
            />
          </div>

          {/* 2. LAY DIRECTION (LTR vs RTL) */}
          <div className="space-y-2">
            <label className="text-xs font-bold uppercase tracking-wider text-muted block">
              Sheet Laying Direction
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                onClick={() => setDirection('LTR')}
                className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                  direction === 'LTR'
                    ? 'bg-cobalt border-cobalt/30 text-white '
                    : 'bg-ink border-line text-muted hover:bg-ink'
                }`}
              >
                <div className="flex items-center justify-between font-bold text-xs mb-1">
                  <span className="flex items-center gap-1.5">
                    <ArrowRight className="w-4 h-4 text-cobalt" />
                    <span>LTR (Left to Right)</span>
                  </span>
                  {direction === 'LTR' && <Check className="w-4 h-4 text-cobalt" />}
                </div>
                <div className="text-xs text-muted">
                  Standard westerly wind lap
                </div>
              </button>

              <button
                onClick={() => setDirection('RTL')}
                className={`p-3 rounded-lg border text-left transition-all cursor-pointer ${
                  direction === 'RTL'
                    ? 'bg-cobalt border-cobalt/30 text-white '
                    : 'bg-ink border-line text-muted hover:bg-ink'
                }`}
              >
                <div className="flex items-center justify-between font-bold text-xs mb-1">
                  <span className="flex items-center gap-1.5">
                    <ArrowLeft className="w-4 h-4 text-cobalt" />
                    <span>RTL (Right to Left)</span>
                  </span>
                  {direction === 'RTL' && <Check className="w-4 h-4 text-cobalt" />}
                </div>
                <div className="text-xs text-muted">
                  Easterly wind / hip flip
                </div>
              </button>
            </div>
          </div>

          {/* 3. SECTION NAME */}
          <div className="space-y-1">
            <label className="text-xs text-muted font-bold block uppercase tracking-wider">
              Section Label / Note
            </label>
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              className="w-full bg-ink border border-line rounded-xl px-3 py-2 text-white font-semibold focus:outline-hidden focus:border-cobalt/30 text-xs"
              placeholder="e.g. Main Run 6.0 m, East Hip"
            />
          </div>
        </div>

        {/* Action Buttons */}
        <div className="p-4 bg-ink/80 border-t border-line flex items-center justify-end gap-2.5">
          <button
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl bg-ink hover:bg-ink text-muted font-bold text-xs transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            onClick={handleSave}
            className="px-6 py-2.5 rounded-xl bg-cobalt hover:bg-cobalt-hover font-extrabold text-white text-xs  transition-all cursor-pointer"
          >
            Save &amp; Recalculate
          </button>
        </div>
      </div>
    </div>
  );
};
