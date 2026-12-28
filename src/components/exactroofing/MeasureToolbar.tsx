import React, { useEffect, useRef, useState } from 'react';
import {
  Box,
  Building2,
  ChevronDown,
  ClipboardCheck,
  Compass,
  FileImage,
  FileText,
  Maximize2,
  Minimize2,
  Package,
  Play,
  Plus,
  Ruler,
  Save,
  Scissors,
  Sliders,
  Sparkles,
  Trash2,
  Undo2,
  Upload,
  Wrench
} from 'lucide-react';
import type { RoofOutlinePresetKey } from '../../types/exactRoofing';
import { UI_FOCUS_RING } from '../../ui/tokens';

export type MeasureViewTab =
  | 'canvas_plan'
  | 'measure_check'
  | 'view_3d'
  | 'layout_results'
  | 'roof_lay'
  | 'wall_plan'
  | 'flashing_workshop';

interface Props {
  activeTab: MeasureViewTab;
  blockersCount: number;
  canUndo: boolean;
  isFullscreen: boolean;
  onSelectView: (view: MeasureViewTab) => void;
  onUndo: () => void;
  onSave: () => void;
  onClearRoofModel: () => void;
  clearBlockedReason?: string | null;
  clearScopeNote?: string;
  onToggleFullscreen: () => void;
  onOpenOrderPack: () => void;
  onOpenAssistant: () => void;
  onOpenCopilot?: () => void;
  onBuildWalls: () => void;
  onBuildFaces: () => void;
  onRunTakeoff: () => void;
  onAssignFlashings: () => void;
  onPlanScale: () => void;
  onPlanTriage: () => void;
  onAerial: () => void;
  onImport: () => void;
  onStartBlank: () => void;
  onOpenRules: () => void;
  onSelectPreset: (preset: RoofOutlinePresetKey) => void;
}

interface MenuAction {
  label: string;
  icon: React.FC<{ className?: string }>;
  onClick: () => void;
  badge?: number;
}

const VIEW_TABS: { id: MeasureViewTab; label: string; icon: React.FC<{ className?: string }> }[] = [
  { id: 'canvas_plan', label: 'Plan', icon: Compass },
  { id: 'measure_check', label: 'Check', icon: ClipboardCheck },
  { id: 'view_3d', label: '3D', icon: Box }
];

const MORE_VIEWS: { id: MeasureViewTab; label: string }[] = [
  { id: 'roof_lay', label: 'Roof lay' },
  { id: 'layout_results', label: 'Sheet cuts' },
  { id: 'wall_plan', label: 'Wall openings' },
  { id: 'flashing_workshop', label: 'Flashings workshop' }
];

const PRESETS: { key: RoofOutlinePresetKey; label: string }[] = [
  { key: 'rectangle_14x10', label: '14 × 10 m hip and ridge' },
  { key: 'l_shape_standard', label: 'L-shape with valley' },
  { key: 'straight_gable', label: 'Classic duo-pitch gable' }
];

export const MeasureToolbar: React.FC<Props> = ({
  activeTab,
  blockersCount,
  canUndo,
  isFullscreen,
  onSelectView,
  onUndo,
  onSave,
  onClearRoofModel,
  clearBlockedReason,
  clearScopeNote,
  onToggleFullscreen,
  onOpenOrderPack,
  onOpenAssistant,
  onOpenCopilot,
  onBuildWalls,
  onBuildFaces,
  onRunTakeoff,
  onAssignFlashings,
  onPlanScale,
  onPlanTriage,
  onAerial,
  onImport,
  onStartBlank,
  onOpenRules,
  onSelectPreset
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [isClearConfirmOpen, setIsClearConfirmOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    const onOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      window.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!isClearConfirmOpen) return;
    const onEsc = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setIsClearConfirmOpen(false);
    };
    window.addEventListener('keydown', onEsc);
    return () => window.removeEventListener('keydown', onEsc);
  }, [isClearConfirmOpen]);

  const closeThen = (action: () => void) => () => {
    setMenuOpen(false);
    action();
  };

  const actionGroups: { title: string; items: MenuAction[] }[] = [
    {
      title: 'Model',
      items: [
        { label: 'Build walls from roof', icon: Building2, onClick: closeThen(onBuildWalls) },
        { label: 'Build faces from edges', icon: Compass, onClick: closeThen(onBuildFaces) },
        { label: 'Run takeoff', icon: Play, onClick: closeThen(onRunTakeoff) },
        { label: 'Assign flashings', icon: Ruler, onClick: closeThen(onAssignFlashings) }
      ]
    },
    {
      title: 'Input',
      items: [
        { label: '2-point plan scale', icon: FileImage, onClick: closeThen(onPlanScale) },
        { label: 'Aerial measure', icon: Compass, onClick: closeThen(onAerial) },
        { label: 'Import SVG or DXF', icon: Upload, onClick: closeThen(onImport) },
        { label: 'Draw blank roof', icon: Plus, onClick: closeThen(onStartBlank) }
      ]
    },
    {
      title: 'Output',
      items: [
        { label: 'Order pack', icon: Package, onClick: closeThen(onOpenOrderPack) },
        { label: 'Stage assistant', icon: Sparkles, onClick: closeThen(onOpenAssistant) },
        ...(onOpenCopilot ? [{ label: 'AI Copilot & NZBC Audit', icon: Sparkles, onClick: closeThen(onOpenCopilot) }] : []),
        { label: 'Flashing rules', icon: Sliders, onClick: closeThen(onOpenRules) }
      ]
    }
  ];

  const moreActive = MORE_VIEWS.some((view) => view.id === activeTab);

  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-surface px-2 sm:px-3">
      <div className="flex shrink-0 items-center rounded border border-line bg-raised p-0.5">
        {VIEW_TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onSelectView(tab.id)}
              aria-pressed={active}
              className={`inline-flex h-10 items-center gap-1.5 rounded px-2 md:h-8 text-xs font-semibold transition-colors ${UI_FOCUS_RING} ${
                active ? 'bg-cobalt text-white' : 'text-ink-2 hover:bg-surface hover:text-ink'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span className="hidden sm:inline">{tab.label}</span>
              {tab.id === 'measure_check' && blockersCount > 0 ? (
                <span
                  className={`ml-0.5 rounded px-1 font-mono text-[11px] tabular-nums ${
                    active ? 'bg-raised text-ink' : 'bg-danger-tint text-danger'
                  }`}
                >
                  {blockersCount}
                </span>
              ) : null}
            </button>
          );
        })}

        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setMenuOpen((open) => !open)}
            aria-expanded={menuOpen}
            className={`inline-flex h-10 items-center gap-1 rounded px-2 md:h-8 text-xs font-semibold transition-colors ${UI_FOCUS_RING} ${
              moreActive || menuOpen ? 'bg-cobalt text-white' : 'text-ink-2 hover:bg-surface hover:text-ink'
            }`}
          >
            <Wrench className="h-3.5 w-3.5 shrink-0" />
            <span className="hidden md:inline">Tools</span>
            <ChevronDown className="h-3 w-3 shrink-0" />
          </button>

          {menuOpen ? (
            <div className="absolute left-0 top-full z-50 mt-1 max-h-[70vh] w-72 overflow-y-auto rounded-md border border-line bg-surface p-1 shadow-none">
              <div className="px-2 py-1.5 font-mono text-[11px] uppercase tracking-wide text-muted">
                Go to
              </div>
              {MORE_VIEWS.map((view) => (
                <button
                  key={view.id}
                  type="button"
                  onClick={closeThen(() => onSelectView(view.id))}
                  className={`flex h-9 w-full items-center gap-2 rounded px-2 text-left text-xs font-medium transition-colors hover:bg-raised hover:text-ink ${UI_FOCUS_RING} ${
                    activeTab === view.id ? 'bg-cobalt-tint text-cobalt' : 'text-ink-2'
                  }`}
                >
                  <Scissors className="h-3.5 w-3.5 shrink-0 text-muted" />
                  <span>{view.label}</span>
                </button>
              ))}

              {actionGroups.map((group) => (
                <div key={group.title} className="mt-1 border-t border-line pt-1">
                  <div className="px-2 py-1.5 font-mono text-[11px] uppercase tracking-wide text-muted">
                    {group.title}
                  </div>
                  {group.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={item.onClick}
                        className={`flex h-9 w-full items-center gap-2 rounded px-2 text-left text-xs font-medium text-ink-2 transition-colors hover:bg-raised hover:text-ink ${UI_FOCUS_RING}`}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0 text-muted" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>
              ))}

              <div className="mt-1 border-t border-line pt-1">
                <div className="px-2 py-1.5 font-mono text-[11px] uppercase tracking-wide text-muted">
                  Roof presets
                </div>
                {PRESETS.map((preset) => (
                  <button
                    key={preset.key}
                    type="button"
                    onClick={closeThen(() => onSelectPreset(preset.key))}
                    className={`flex h-9 w-full items-center gap-2 rounded px-2 text-left text-xs font-medium text-ink-2 transition-colors hover:bg-raised hover:text-ink ${UI_FOCUS_RING}`}
                  >
                    <Compass className="h-3.5 w-3.5 shrink-0 text-muted" />
                    <span>{preset.label}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          onClick={onPlanTriage}
          title="Trace roof from a PDF plan (scale, outline, planes)"
          className={`inline-flex h-10 items-center gap-1.5 rounded-md border border-line-strong bg-surface px-2.5 text-xs font-semibold text-ink transition-colors hover:bg-raised md:h-8 ${UI_FOCUS_RING}`}
        >
          <FileText className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">Trace roof</span>
        </button>

        <button
          type="button"
          onClick={onUndo}
          disabled={!canUndo}
          title="Undo (Ctrl/Cmd+Z)"
          aria-label="Undo"
          className={`flex h-10 w-10 items-center justify-center rounded-md text-ink-2 md:h-8 md:w-8 transition-colors hover:bg-raised hover:text-ink disabled:cursor-not-allowed disabled:opacity-40 ${UI_FOCUS_RING}`}
        >
          <Undo2 className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onToggleFullscreen}
          title={isFullscreen ? 'Exit full screen' : 'Full screen'}
          aria-label={isFullscreen ? 'Exit full screen' : 'Full screen'}
          className={`flex h-10 w-10 items-center justify-center rounded-md text-ink-2 md:h-8 md:w-8 transition-colors hover:bg-raised hover:text-ink ${UI_FOCUS_RING}`}
        >
          {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
        </button>

        <button
          type="button"
          onClick={onSave}
          className={`inline-flex h-10 items-center gap-1.5 rounded-md bg-cobalt px-2.5 md:h-8 text-xs font-semibold text-white transition-colors hover:bg-cobalt-hover ${UI_FOCUS_RING}`}
        >
          <Save className="h-3.5 w-3.5" />
          <span>Save</span>
        </button>

        <div className="relative">
          <button
            type="button"
            onClick={() => setIsClearConfirmOpen((open) => !open)}
            title={clearBlockedReason || 'Clear roof model for this job'}
            aria-label="Clear roof model"
            aria-haspopup="dialog"
            aria-expanded={isClearConfirmOpen}
            aria-disabled={Boolean(clearBlockedReason)}
            className={`flex h-10 w-10 items-center justify-center rounded-md text-ink-2 md:h-8 md:w-8 transition-colors ${clearBlockedReason ? 'cursor-not-allowed opacity-40' : 'hover:bg-danger-tint hover:text-danger'} ${UI_FOCUS_RING}`}
          >
            <Trash2 className="h-4 w-4" />
          </button>

          {isClearConfirmOpen ? (
            <div
              role="dialog"
              aria-label="Clear roof model"
              className="absolute right-0 top-full z-50 mt-1 w-72 rounded-md border border-line bg-surface p-3 shadow-none"
            >
              <div className="text-xs font-semibold text-ink">
                {clearBlockedReason ? 'Clear is not available' : 'Clear roof model for this job?'}
              </div>
              {clearBlockedReason ? (
                <p className="mt-1 text-xs leading-relaxed text-ink-2">{clearBlockedReason}</p>
              ) : (
                <>
                  <p className="mt-1 text-xs leading-relaxed text-ink-2">
                    This removes the saved roof model and the measured area. You cannot undo this.
                  </p>
                  {clearScopeNote ? (
                    <p className="mt-1 text-xs leading-relaxed text-ink-2">{clearScopeNote}</p>
                  ) : null}
                </>
              )}
              <div className="mt-2.5 flex justify-end gap-1.5">
                <button
                  type="button"
                  onClick={() => setIsClearConfirmOpen(false)}
                  className={`h-8 rounded border border-line bg-raised px-2.5 text-xs font-semibold text-ink-2 transition-colors hover:text-ink ${UI_FOCUS_RING}`}
                >
                  {clearBlockedReason ? 'Close' : 'Cancel'}
                </button>
                {clearBlockedReason ? null : (
                  <button
                    type="button"
                    onClick={() => {
                      setIsClearConfirmOpen(false);
                      onClearRoofModel();
                    }}
                    className={`h-8 rounded bg-danger px-2.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 ${UI_FOCUS_RING}`}
                  >
                    Clear model
                  </button>
                )}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
};
