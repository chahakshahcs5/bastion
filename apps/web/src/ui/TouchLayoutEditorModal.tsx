import { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Crosshair,
  Eye,
  EyeOff,
  Flame,
  Grid3x3,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Swords,
  X,
  ZoomIn,
} from 'lucide-react';
import {
  TOUCH_CONTROL_META,
  TOUCH_LAYOUT_PRESETS,
  applyTouchLayoutPreset,
  clampTouchPlacement,
  cloneTouchLayout,
  createDefaultTouchLayout,
  snapPercent,
  type TouchControlId,
  type TouchLayoutConfig,
  type TouchLayoutPresetId,
} from '../utils/TouchLayoutStore';

interface TouchLayoutEditorModalProps {
  initialLayout: TouchLayoutConfig;
  onSave: (layout: TouchLayoutConfig) => void;
  onCancel: () => void;
}

export function TouchLayoutEditorModal({
  initialLayout,
  onSave,
  onCancel,
}: TouchLayoutEditorModalProps) {
  const [draft, setDraft] = useState<TouchLayoutConfig>(() => cloneTouchLayout(initialLayout));
  const [selectedId, setSelectedId] = useState<TouchControlId>('fireRight');
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [activePreset, setActivePreset] = useState<TouchLayoutPresetId | null>(null);

  const dragRef = useRef<{
    id: TouchControlId;
    pointerId: number;
    offsetX: number;
    offsetY: number;
  } | null>(null);

  const selectedMeta =
    TOUCH_CONTROL_META.find((m) => m.id === selectedId) ?? TOUCH_CONTROL_META[0];
  const selectedItem = draft[selectedId];

  const updateSelected = (patch: Partial<TouchLayoutConfig[TouchControlId]>) => {
    setActivePreset(null);
    setDraft((prev) => ({
      ...prev,
      [selectedId]: clampTouchPlacement(
        { ...prev[selectedId], ...patch },
        prev[selectedId],
        Boolean(selectedMeta.canHide),
      ),
    }));
  };

  const handlePreset = (presetId: TouchLayoutPresetId) => {
    setDraft(applyTouchLayoutPreset(presetId));
    setActivePreset(presetId);
  };

  const handleReset = () => {
    setDraft(createDefaultTouchLayout());
    setActivePreset('two_thumb');
  };

  const handleControlPointerDown = (
    id: TouchControlId,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    e.stopPropagation();
    setSelectedId(id);
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    const curX = (draft[id].x / 100) * w;
    const curY = (draft[id].y / 100) * h;
    dragRef.current = {
      id,
      pointerId: e.pointerId,
      offsetX: e.clientX - curX,
      offsetY: e.clientY - curY,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handleControlPointerMove = (
    id: TouchControlId,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== id || drag.pointerId !== e.pointerId) return;
    e.stopPropagation();
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    let nextX = ((e.clientX - drag.offsetX) / w) * 100;
    let nextY = ((e.clientY - drag.offsetY) / h) * 100;
    if (snapEnabled) {
      nextX = snapPercent(nextX, 2);
      nextY = snapPercent(nextY, 2);
    }
    const meta = TOUCH_CONTROL_META.find((m) => m.id === id);
    setActivePreset(null);
    setDraft((prev) => ({
      ...prev,
      [id]: clampTouchPlacement(
        { ...prev[id], x: nextX, y: nextY },
        prev[id],
        Boolean(meta?.canHide),
      ),
    }));
  };

  const handleControlPointerUp = (
    id: TouchControlId,
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    if (dragRef.current?.id === id && dragRef.current.pointerId === e.pointerId) {
      dragRef.current = null;
    }
  };

  const renderControlVisual = (id: TouchControlId) => {
    switch (id) {
      case 'joystick':
        return (
          <div className="w-[124px] h-[124px] sm:w-[136px] sm:h-[136px] rounded-full border-2 border-zinc-400/80 bg-zinc-950/65 flex items-center justify-center relative">
            <span className="absolute top-1.5 font-mono text-[8px] text-zinc-400">W</span>
            <span className="absolute bottom-1.5 font-mono text-[8px] text-zinc-500">S</span>
            <span className="absolute left-2 font-mono text-[8px] text-zinc-500">A</span>
            <span className="absolute right-2 font-mono text-[8px] text-zinc-500">D</span>
            <div className="w-12 h-12 rounded-full border-2 border-amber-400 bg-zinc-800/90" />
          </div>
        );
      case 'fireRight':
        return (
          <div className="w-[74px] h-[74px] sm:w-[82px] sm:h-[82px] rounded-full border-2 border-amber-400 bg-red-600/85 text-zinc-50 flex flex-col items-center justify-center font-display text-xs font-bold uppercase">
            <Flame className="w-6 h-6" />
            <span>FIRE</span>
          </div>
        );
      case 'fireLeft':
        return (
          <div className="w-12 h-12 rounded-full border-2 border-amber-500/75 bg-zinc-950/80 text-amber-400 flex flex-col items-center justify-center font-mono text-[8px] font-bold">
            <Flame className="w-4 h-4" />
            <span>F2</span>
          </div>
        );
      case 'ads':
        return (
          <div className="w-12 h-12 rounded-full border-2 border-zinc-400 bg-zinc-950/80 text-zinc-100 flex flex-col items-center justify-center font-mono text-[8px] font-bold">
            <Crosshair className="w-4 h-4" />
            <span>ADS</span>
          </div>
        );
      case 'jump':
        return (
          <div className="w-12 h-12 rounded-full border border-zinc-400 bg-zinc-950/80 text-zinc-100 flex flex-col items-center justify-center font-mono text-[8px] font-bold">
            <ArrowUp className="w-4 h-4" />
            <span>JUMP</span>
          </div>
        );
      case 'reload':
        return (
          <div className="w-12 h-12 rounded-full border border-zinc-400 bg-zinc-950/80 text-zinc-100 flex flex-col items-center justify-center font-mono text-[8px] font-bold">
            <RotateCw className="w-4 h-4" />
            <span>RLD</span>
          </div>
        );
      case 'crouch':
        return (
          <div className="w-11 h-11 rounded-full border border-zinc-500 bg-zinc-950/80 text-zinc-200 flex flex-col items-center justify-center font-mono text-[8px] font-bold">
            <ArrowDown className="w-3.5 h-3.5" />
            <span>CRCH</span>
          </div>
        );
      case 'melee':
        return (
          <div className="w-11 h-11 rounded-full border border-zinc-500 bg-zinc-950/80 text-zinc-200 flex items-center justify-center">
            <Swords className="w-4 h-4" />
          </div>
        );
      case 'throwBtn':
        return (
          <div className="px-2.5 h-10 rounded-full border border-amber-500/75 bg-zinc-950/85 text-amber-300 flex items-center font-mono text-[10px] font-bold uppercase whitespace-nowrap">
            M67 ×2
          </div>
        );
      case 'cycleThrow':
        return (
          <div className="w-9 h-9 rounded-full border border-zinc-500 bg-zinc-950/80 text-zinc-300 flex items-center justify-center">
            <RefreshCw className="w-3.5 h-3.5" />
          </div>
        );
      case 'zoom':
        return (
          <div className="h-10 px-2.5 rounded-full border border-amber-400/75 bg-zinc-950/85 text-amber-300 flex items-center gap-1 font-mono text-[10px] font-bold whitespace-nowrap">
            <ZoomIn className="w-3.5 h-3.5" />
            3.0x
          </div>
        );
      case 'leanLeft':
        return (
          <div className="w-10 h-10 rounded-full border-2 border-zinc-400 bg-zinc-950/80 text-zinc-100 flex items-center justify-center font-mono text-[11px] font-bold">
            ↖L
          </div>
        );
      case 'leanRight':
        return (
          <div className="w-10 h-10 rounded-full border-2 border-zinc-400 bg-zinc-950/80 text-zinc-100 flex items-center justify-center font-mono text-[11px] font-bold">
            R↗
          </div>
        );
      case 'hudDock':
        return (
          <div className="px-3 py-2 bg-zinc-950/92 border border-zinc-600 font-mono text-[9px] text-zinc-200 flex flex-col items-center gap-1 min-w-[235px]">
            <div className="flex gap-1 text-sky-300">
              <span className="px-1 border border-sky-500/50">Auto ×1</span>
              <span className="px-1 border border-sky-500/50">UAV ×1</span>
              <span className="px-1 border border-sky-500/50">Clay ×1</span>
            </div>
            <div className="flex gap-1">
              <span className="px-1.5 bg-amber-500 text-zinc-950 font-bold">1:M41</span>
              <span className="px-1.5 border border-zinc-700 text-zinc-400">2:P220</span>
              <span className="px-1.5 border border-zinc-700 text-zinc-400">3:MP9</span>
            </div>
            <div className="w-full flex items-center justify-between gap-2 pt-0.5 border-t border-zinc-800">
              <span className="text-emerald-400 font-bold">HP 100 · AR 50</span>
              <span className="text-zinc-100 font-bold">30 / 150</span>
            </div>
          </div>
        );
    }
  };

  return (
    <div
      className="fixed inset-0 z-[75] select-none overflow-hidden bg-zinc-950/88"
      style={{
        backgroundImage:
          'linear-gradient(to right, rgba(245,158,11,0.08) 1px, transparent 1px), linear-gradient(to bottom, rgba(245,158,11,0.08) 1px, transparent 1px)',
        backgroundSize: '28px 28px',
      }}
      data-testid="touch-layout-editor"
    >
      {/* Compact Floating Top Bar (Fits 844x390 Android landscape cleanly without blocking playfield) */}
      <div className="fixed top-2 left-2 right-2 z-30 flex flex-wrap items-center justify-between gap-1.5 bg-zinc-950/96 border border-zinc-700/90 px-2.5 py-1.5 font-mono text-[10px] sm:text-[11px] text-zinc-200 shadow-2xl">
        {/* Selected Control Inspector */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <div className="flex items-center gap-1.5">
            <span className="px-1.5 py-0.5 bg-amber-500 text-zinc-950 font-bold uppercase text-[10px]">
              {selectedMeta.shortLabel}
            </span>
            <span className="hidden md:inline text-zinc-400 text-[10px]">
              {Math.round(selectedItem.x)}%, {Math.round(selectedItem.y)}%
            </span>
          </div>

          <label className="flex items-center gap-1.5">
            <span className="text-zinc-400 uppercase text-[9px]">Size</span>
            <input
              type="range"
              min={0.65}
              max={1.6}
              step={0.05}
              value={selectedItem.scale}
              data-testid="layout-scale-slider"
              onChange={(e) => updateSelected({ scale: parseFloat(e.target.value) })}
              className="w-16 sm:w-20 accent-amber-500"
            />
            <span className="text-amber-400 font-bold w-8">
              {Math.round(selectedItem.scale * 100)}%
            </span>
          </label>

          <label className="flex items-center gap-1.5">
            <span className="text-zinc-400 uppercase text-[9px]">Alpha</span>
            <input
              type="range"
              min={0.25}
              max={1.0}
              step={0.05}
              value={selectedItem.opacity}
              data-testid="layout-opacity-slider"
              onChange={(e) => updateSelected({ opacity: parseFloat(e.target.value) })}
              className="w-14 sm:w-20 accent-amber-500"
            />
            <span className="text-amber-400 font-bold w-8">
              {Math.round(selectedItem.opacity * 100)}%
            </span>
          </label>

          {selectedMeta.canHide && (
            <button
              type="button"
              onClick={() => updateSelected({ hidden: !selectedItem.hidden })}
              data-testid="layout-toggle-hide-btn"
              className={`flex items-center gap-1 px-2 py-1 border uppercase text-[10px] font-bold cursor-pointer ${
                selectedItem.hidden
                  ? 'bg-red-950/90 border-red-500/70 text-red-300'
                  : 'bg-zinc-900 border-zinc-700 text-zinc-200 hover:bg-zinc-800'
              }`}
            >
              {selectedItem.hidden ? (
                <>
                  <EyeOff className="w-3 h-3" />
                  Hidden
                </>
              ) : (
                <>
                  <Eye className="w-3 h-3" />
                  Shown
                </>
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => setSnapEnabled((s) => !s)}
            data-testid="layout-snap-btn"
            title="Snap controls to 2% alignment grid"
            className={`flex items-center gap-1 px-2 py-1 border uppercase text-[10px] font-bold cursor-pointer ${
              snapEnabled
                ? 'bg-zinc-800 border-amber-500/60 text-amber-300'
                : 'bg-zinc-950 border-zinc-700 text-zinc-500'
            }`}
          >
            <Grid3x3 className="w-3 h-3" />
            <span className="hidden sm:inline">Snap</span>
          </button>
        </div>

        {/* Presets & Save / Reset / Cancel */}
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              { id: 'two_thumb', label: '2-Thumb' },
              { id: 'four_finger_claw', label: '4-Claw' },
              { id: 'left_handed', label: 'Left' },
            ] as const
          ).map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => handlePreset(preset.id)}
              data-testid={`layout-preset-${preset.id}`}
              title={TOUCH_LAYOUT_PRESETS[preset.id].description}
              className={`px-2 py-1 border uppercase text-[10px] font-bold cursor-pointer ${
                activePreset === preset.id
                  ? 'bg-amber-500 text-zinc-950 border-amber-300'
                  : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-700 text-zinc-300'
              }`}
            >
              {preset.label}
            </button>
          ))}

          <button
            type="button"
            onClick={handleReset}
            data-testid="layout-reset-btn"
            title="Reset to default layout"
            className="flex items-center gap-1 px-2 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 uppercase text-[10px] font-bold cursor-pointer"
          >
            <RotateCcw className="w-3 h-3" />
            <span className="hidden sm:inline">Reset</span>
          </button>

          <button
            type="button"
            onClick={onCancel}
            data-testid="layout-cancel-btn"
            className="flex items-center gap-1 px-2 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 uppercase text-[10px] font-bold cursor-pointer"
          >
            <X className="w-3 h-3" />
            <span className="hidden sm:inline">Cancel</span>
          </button>

          <button
            type="button"
            onClick={() => onSave(draft)}
            data-testid="layout-save-btn"
            className="flex items-center gap-1 px-2.5 py-1 bg-amber-500 hover:bg-amber-400 text-zinc-950 border border-amber-300 uppercase text-[10px] font-bold cursor-pointer"
          >
            <Check className="w-3.5 h-3.5" />
            Save
          </button>
        </div>
      </div>

      {/* Center Subtle Guide Text */}
      <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none text-center opacity-55">
        <div className="font-display text-sm sm:text-base font-bold uppercase tracking-widest text-amber-400">
          Drag Any Control to Reposition
        </div>
        <div className="font-mono text-[10px] text-zinc-400 mt-0.5">
          Tap a control to adjust Size, Opacity, or Visibility · Open space = Camera Aim Drag
        </div>
      </div>

      {/* Draggable Live Preview of All 12 Customizable Controls */}
      {TOUCH_CONTROL_META.map((meta) => {
        const item = draft[meta.id];
        const isSelected = meta.id === selectedId;
        const effectiveOpacity = item.hidden ? 0.28 : item.opacity;

        return (
          <div
            key={meta.id}
            onPointerDown={(e) => handleControlPointerDown(meta.id, e)}
            onPointerMove={(e) => handleControlPointerMove(meta.id, e)}
            onPointerUp={(e) => handleControlPointerUp(meta.id, e)}
            onPointerCancel={(e) => handleControlPointerUp(meta.id, e)}
            data-testid={`layout-item-${meta.id}`}
            style={{
              left: `${item.x}%`,
              top: `${item.y}%`,
              transform: `translate(-50%, -50%) scale(${item.scale})`,
              opacity: effectiveOpacity,
            }}
            className={`fixed z-20 cursor-grab active:cursor-grabbing touch-none ${
              isSelected
                ? 'ring-2 ring-amber-400 ring-offset-2 ring-offset-zinc-950 z-[25]'
                : 'hover:ring-1 hover:ring-zinc-400'
            } ${item.hidden ? 'border border-dashed border-red-400/80' : ''}`}
          >
            {renderControlVisual(meta.id)}
            {item.hidden && (
              <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-1 bg-red-600 text-zinc-50 font-mono text-[8px] font-bold uppercase">
                OFF
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
