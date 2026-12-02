import { useEffect, useState } from 'react';
import {
  Gamepad2,
  Keyboard,
  Maximize2,
  Minimize2,
  RotateCcw,
  SlidersHorizontal,
  Smartphone,
  X,
} from 'lucide-react';
import { WEATHER_CATALOG } from '../data/WorldsCatalog';
import {
  CONTROLLER_LAYOUT_OPTIONS,
  CONTROLLER_REMAP_ACTIONS,
  type ControllerAxisLayoutId,
  type ControllerCustomMapping,
  type ControllerRemapAction,
  DEFAULT_CONTROLLER_MAPPING,
  detectBindingInput,
  formatBindingSource,
} from '../input/ControllerMappingStore';
import {
  type GamepadDeviceSummary,
  type NormalizedGamepadInput,
  getActiveControllerMapping,
  getPreferredGamepadIndex,
  normalizeGamepad,
  recalibrateGamepadBaselines,
  scanGamepads,
  setActiveControllerMapping,
  setGamepadCaptureActive,
  setPreferredGamepadIndex,
} from '../input/GamepadManager';
import { GyroAimController } from '../input/GyroAimController';
import type {
  ControllerPresetId,
  GameSettings,
  GyroMode,
  KeybindAction,
  KeybindMap,
  TouchControlsMode,
} from '../types/game';
import { CONTROLLER_PRESETS, KEYBIND_LABELS, formatKeyCode } from '../utils/KeybindStore';
import { PWAInstallButton } from './PWAInstallButton';

interface SettingsModalProps {
  settings: GameSettings;
  keybinds: KeybindMap;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onOpenLayoutEditor: () => void;
  onChange: (next: GameSettings) => void;
  onChangeKeybinds: (next: KeybindMap) => void;
  onResetKeybinds: () => void;
  onClose: () => void;
}

export function SettingsModal({
  settings,
  keybinds,
  isFullscreen,
  onToggleFullscreen,
  onOpenLayoutEditor,
  onChange,
  onChangeKeybinds,
  onResetKeybinds,
  onClose,
}: SettingsModalProps) {
  const [gyroStatus, setGyroStatus] = useState<string | null>(null);
  const [rebindingAction, setRebindingAction] = useState<KeybindAction | null>(null);
  const [showKeybinds, setShowKeybinds] = useState(false);
  const [showControllerRemap, setShowControllerRemap] = useState(false);
  const [controllerMapping, setControllerMapping] = useState<ControllerCustomMapping>(() =>
    getActiveControllerMapping(),
  );
  const [capturingTarget, setCapturingTarget] = useState<
    | { kind: 'stickX' }
    | { kind: 'stickY' }
    | { kind: 'action'; action: ControllerRemapAction }
    | null
  >(null);
  const [padDiag, setPadDiag] = useState<{
    permissionBlocked: boolean;
    apiSupported: boolean;
    devices: GamepadDeviceSummary[];
    live: NormalizedGamepadInput | null;
    preferredIndex: number | null;
  }>({
    permissionBlocked: false,
    apiSupported: true,
    devices: [],
    live: null,
    preferredIndex: getPreferredGamepadIndex(),
  });

  const updateControllerMapping = (next: ControllerCustomMapping) => {
    const saved = setActiveControllerMapping(next, true);
    setControllerMapping({ ...saved, actions: { ...saved.actions } });
  };

  // Pause menu gamepad navigation while capturing a custom controller binding
  useEffect(() => {
    setGamepadCaptureActive(capturingTarget !== null);
    return () => setGamepadCaptureActive(false);
  }, [capturingTarget]);

  // Capture live button press or stick/trigger axis movement when binding
  useEffect(() => {
    if (!capturingTarget) return;
    const initialPad = scanGamepads().activePad;
    const restAxes = initialPad
      ? Array.from(initialPad.axes, (a) => (Number.isFinite(a) ? a : 0))
      : [];
    const restButtons = initialPad
      ? Array.from(initialPad.buttons, (b) => Boolean(b && (b.pressed || b.value > 0.45)))
      : [];

    const onEsc = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        setCapturingTarget(null);
      }
    };
    window.addEventListener('keydown', onEsc, true);

    let rafId = 0;
    const startAt = performance.now();
    const pollCapture = (now: number) => {
      rafId = window.requestAnimationFrame(pollCapture);
      // 140ms settle delay so the click/A press that started capture isn't immediately re-captured
      if (now - startAt < 140) return;
      const pad = scanGamepads().activePad;
      if (!pad) return;
      const mode =
        capturingTarget.kind === 'stickX' || capturingTarget.kind === 'stickY'
          ? 'axis'
          : 'button_or_axis';
      const detected = detectBindingInput(pad, restAxes, restButtons, mode);
      if (!detected) return;

      const cur = getActiveControllerMapping();
      if (capturingTarget.kind === 'stickX' && detected.kind === 'axis') {
        updateControllerMapping({ ...cur, rightStickXAxis: detected.index });
        setCapturingTarget(null);
      } else if (capturingTarget.kind === 'stickY' && detected.kind === 'axis') {
        updateControllerMapping({ ...cur, rightStickYAxis: detected.index });
        setCapturingTarget(null);
      } else if (capturingTarget.kind === 'action') {
        updateControllerMapping({
          ...cur,
          actions: {
            ...cur.actions,
            [capturingTarget.action]: detected,
          },
        });
        setCapturingTarget(null);
      }
    };
    rafId = window.requestAnimationFrame(pollCapture);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('keydown', onEsc, true);
    };
  }, [capturingTarget]);

  useEffect(() => {
    let timerId = 0;
    let lastSig = '';
    let cancelled = false;
    const pollDiag = () => {
      if (cancelled) return;
      const scan = scanGamepads();
      const live = scan.activePad ? normalizeGamepad(scan.activePad) : null;
      const pref = getPreferredGamepadIndex();
      const sig = live
        ? `1|${pref}|${scan.devices.length}|${live.leftX.toFixed(2)},${live.leftY.toFixed(2)},${live.rightX.toFixed(2)},${live.rightY.toFixed(2)}|${live.leftTrigger.toFixed(2)},${live.rightTrigger.toFixed(2)}|${live.buttons.map((b) => (b ? '1' : '0')).join('')}`
        : `0|${pref}|${scan.permissionBlocked}|${scan.apiSupported}|${scan.devices.length}`;
      if (sig !== lastSig) {
        lastSig = sig;
        setPadDiag({
          permissionBlocked: scan.permissionBlocked,
          apiSupported: scan.apiSupported,
          devices: scan.devices,
          live,
          preferredIndex: pref,
        });
      }
      timerId = window.setTimeout(pollDiag, scan.activePad ? 90 : 600);
    };
    pollDiag();
    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, []);

  useEffect(() => {
    if (!rebindingAction) return;
    const onKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.code === 'Escape') {
        setRebindingAction(null);
        return;
      }
      onChangeKeybinds({ ...keybinds, [rebindingAction]: e.code });
      setRebindingAction(null);
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [rebindingAction, keybinds, onChangeKeybinds]);

  const handleRequestGyroPermission = async () => {
    const res = await GyroAimController.requestPermission();
    if (res === 'granted') {
      setGyroStatus('Motion sensor enabled');
      if (settings.gyroMode === 'off') {
        onChange({ ...settings, gyroMode: 'ads' });
      }
    } else if (res === 'denied') {
      setGyroStatus('Motion permission denied by browser');
    } else {
      setGyroStatus('Motion sensor not supported on this device');
    }
  };
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/75 modal-backdrop"
      data-testid="settings-modal"
      data-gamepad-scope="true"
    >
      <div className="w-full max-w-lg max-h-[90dvh] flex flex-col bg-zinc-950 border border-zinc-700/90 shadow-2xl modal-panel">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-zinc-800 bg-zinc-900 shrink-0 modal-compact-header">
          <h2 className="font-display text-lg lg:text-xl font-bold uppercase tracking-wider text-zinc-100">
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Settings"
            className="p-2 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 p-4 sm:p-5 font-mono text-xs text-zinc-200 overflow-y-auto modal-scroll-area modal-compact-body">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-4">
            <div className="space-y-4">
              {/* Camera Perspective (FPS / TPS) */}
              <div className="flex items-center justify-between gap-2">
                <span className="uppercase tracking-wider text-zinc-400">Camera Mode [V]</span>
                <div className="grid grid-cols-2 border border-zinc-700">
                  {(['fps', 'tps'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => onChange({ ...settings, cameraMode: mode })}
                      className={`px-3 py-1.5 uppercase font-bold cursor-pointer ${
                        settings.cameraMode === mode
                          ? 'bg-amber-500 text-zinc-950'
                          : 'bg-zinc-900 text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      {mode === 'fps' ? 'First-Person' : 'Third-Person'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Mobile & Touch Controls */}
              <div className="p-3 bg-zinc-900/80 border border-zinc-800 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="uppercase tracking-wider text-sky-300 font-bold">
                    Touch Controls (Mobile)
                  </span>
                  <div className="grid grid-cols-3 border border-zinc-700">
                    {(['auto', 'on', 'off'] as TouchControlsMode[]).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        data-testid={`touch-mode-${mode}`}
                        onClick={() => onChange({ ...settings, touchControlsMode: mode })}
                        className={`px-2.5 py-1 uppercase text-[10px] font-bold cursor-pointer ${
                          settings.touchControlsMode === mode
                            ? 'bg-amber-500 text-zinc-950'
                            : 'bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                        }`}
                      >
                        {mode}
                      </button>
                    ))}
                  </div>
                </div>

                <label className="block space-y-1">
                  <div className="flex justify-between">
                    <span className="uppercase tracking-wider text-zinc-400">
                      Touch Aim Sensitivity
                    </span>
                    <span className="text-amber-400 font-bold">
                      {settings.touchSensitivity.toFixed(2)}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0.3}
                    max={3.0}
                    step={0.05}
                    value={settings.touchSensitivity}
                    onChange={(e) =>
                      onChange({ ...settings, touchSensitivity: parseFloat(e.target.value) })
                    }
                    className="w-full accent-amber-500"
                  />
                </label>

                {/* Gyroscope Motion Aim */}
                <div className="pt-2 border-t border-zinc-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="uppercase tracking-wider text-zinc-300 font-bold flex items-center gap-1.5">
                      <Smartphone className="w-3.5 h-3.5 text-amber-400" />
                      Gyroscope Aim
                    </span>
                    <div className="grid grid-cols-3 border border-zinc-700">
                      {(
                        [
                          { id: 'off', label: 'Off' },
                          { id: 'ads', label: 'ADS' },
                          { id: 'always', label: 'Always' },
                        ] as { id: GyroMode; label: string }[]
                      ).map((g) => (
                        <button
                          key={g.id}
                          type="button"
                          data-testid={`gyro-mode-${g.id}`}
                          onClick={() => onChange({ ...settings, gyroMode: g.id })}
                          className={`px-2 py-1 uppercase text-[10px] font-bold cursor-pointer ${
                            settings.gyroMode === g.id
                              ? 'bg-amber-500 text-zinc-950'
                              : 'bg-zinc-950 text-zinc-400 hover:text-zinc-200'
                          }`}
                        >
                          {g.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="block space-y-1">
                    <div className="flex justify-between">
                      <span className="uppercase tracking-wider text-zinc-400">
                        Gyro Sensitivity
                      </span>
                      <span className="text-amber-400 font-bold">
                        {settings.gyroSensitivity.toFixed(2)}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.2}
                      max={3.0}
                      step={0.05}
                      value={settings.gyroSensitivity}
                      data-testid="gyro-sensitivity-slider"
                      onChange={(e) =>
                        onChange({ ...settings, gyroSensitivity: parseFloat(e.target.value) })
                      }
                      className="w-full accent-amber-500"
                    />
                  </label>

                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => void handleRequestGyroPermission()}
                      data-testid="gyro-permission-btn"
                      className="px-2.5 py-1.5 bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 uppercase text-[10px] font-bold cursor-pointer"
                    >
                      Enable Motion Sensor (iOS/Mobile)
                    </button>
                    {gyroStatus && (
                      <span className="text-[10px] text-amber-300 truncate">{gyroStatus}</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-0.5">
                  <button
                    type="button"
                    onClick={onOpenLayoutEditor}
                    data-testid="open-layout-editor-btn"
                    className="w-full flex items-center justify-center gap-1.5 py-2 px-3 bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/70 text-amber-300 uppercase text-[11px] font-bold cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    Customize Controls Layout
                  </button>
                  <button
                    type="button"
                    onClick={onToggleFullscreen}
                    data-testid="settings-fullscreen-btn"
                    className="flex-1 flex items-center justify-center gap-1.5 py-2 px-3 bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-zinc-200 uppercase text-[11px] font-bold cursor-pointer"
                  >
                    {isFullscreen ? (
                      <>
                        <Minimize2 className="w-3.5 h-3.5 text-amber-400" />
                        Exit Fullscreen
                      </>
                    ) : (
                      <>
                        <Maximize2 className="w-3.5 h-3.5 text-amber-400" />
                        Fullscreen Landscape
                      </>
                    )}
                  </button>
                  <PWAInstallButton className="flex-1" />
                </div>
              </div>

              {/* Dynamic Weather (All 8) */}
              <div className="space-y-1.5">
                <span className="uppercase tracking-wider text-zinc-400 block">
                  Atmospheric Weather (8)
                </span>
                <div className="grid grid-cols-4 gap-1">
                  {WEATHER_CATALOG.map((w) => (
                    <button
                      key={w.id}
                      type="button"
                      onClick={() => onChange({ ...settings, weather: w.id })}
                      className={`py-1.5 px-1 uppercase text-[10px] font-bold border cursor-pointer truncate ${
                        settings.weather === w.id
                          ? 'bg-amber-500 text-zinc-950 border-amber-400'
                          : 'bg-zinc-900 text-zinc-400 border-zinc-700 hover:text-zinc-200'
                      }`}
                    >
                      {w.name.split(' ')[0]}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-4">
              {/* Mouse Sensitivity */}
              <label className="block space-y-1.5">
                <div className="flex justify-between">
                  <span className="uppercase tracking-wider text-zinc-400">Mouse Sensitivity</span>
                  <span className="text-amber-400 font-bold">
                    {settings.mouseSensitivity.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.2}
                  max={2.5}
                  step={0.05}
                  value={settings.mouseSensitivity}
                  onChange={(e) =>
                    onChange({ ...settings, mouseSensitivity: parseFloat(e.target.value) })
                  }
                  className="w-full accent-amber-500"
                />
              </label>

              {/* Controller Diagnostics, Device Selector & Live Input Tester */}
              <div
                className="p-3 bg-zinc-900/90 border border-zinc-800 space-y-2.5"
                data-testid="controller-diagnostics"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 uppercase tracking-wider text-zinc-300 font-bold">
                    <Gamepad2 className="w-3.5 h-3.5 text-amber-400" />
                    Controller Status
                  </span>
                  {padDiag.permissionBlocked ? (
                    <span className="px-1.5 py-0.5 bg-red-950/80 border border-red-500/60 text-red-300 text-[10px] font-bold uppercase">
                      Blocked by Frame
                    </span>
                  ) : padDiag.live ? (
                    <span className="px-1.5 py-0.5 bg-emerald-950/80 border border-emerald-500/60 text-emerald-300 text-[10px] font-bold uppercase">
                      Connected ({padDiag.live.mapping})
                    </span>
                  ) : (
                    <span className="px-1.5 py-0.5 bg-zinc-950 border border-zinc-700 text-zinc-400 text-[10px] uppercase">
                      Waiting for Input
                    </span>
                  )}
                </div>

                {padDiag.permissionBlocked ? (
                  <p className="text-[11px] text-amber-300 leading-snug">
                    This embedded preview iframe blocks browser Gamepad access. Open the app in a
                    standalone browser tab to use your controller.
                  </p>
                ) : !padDiag.apiSupported ? (
                  <p className="text-[11px] text-zinc-400 leading-snug">
                    Your browser does not expose the Web Gamepad API.
                  </p>
                ) : !padDiag.live ? (
                  <p className="text-[11px] text-zinc-400 leading-snug">
                    Click inside the game window, then press any button or move a thumbstick on your
                    controller to wake it.
                  </p>
                ) : (
                  <div className="space-y-2">
                    <div className="text-[10px] text-zinc-300 truncate" title={padDiag.live.id}>
                      #{padDiag.live.index + 1} · {padDiag.live.id}
                    </div>

                    {/* Live Stick & Trigger Readout */}
                    <div className="grid grid-cols-2 gap-2 text-[10px] text-zinc-400">
                      <div className="px-2 py-1 bg-zinc-950 border border-zinc-800 flex justify-between">
                        <span>L-STICK (MOVE)</span>
                        <span className="text-zinc-200">
                          {padDiag.live.leftX.toFixed(2)}, {padDiag.live.leftY.toFixed(2)}
                        </span>
                      </div>
                      <div className="px-2 py-1 bg-zinc-950 border border-zinc-800 flex justify-between">
                        <span>R-STICK (LOOK)</span>
                        <span className="text-zinc-200">
                          {padDiag.live.rightX.toFixed(2)}, {padDiag.live.rightY.toFixed(2)}
                        </span>
                      </div>
                      <div className="px-2 py-1 bg-zinc-950 border border-zinc-800 flex justify-between">
                        <span>LT / RT (AIM/FIRE)</span>
                        <span className="text-amber-300">
                          {Math.round(padDiag.live.leftTrigger * 100)}% /{' '}
                          {Math.round(padDiag.live.rightTrigger * 100)}%
                        </span>
                      </div>
                      <div className="px-2 py-1 bg-zinc-950 border border-zinc-800 flex justify-between">
                        <span>BTNS</span>
                        <span className="text-emerald-300 truncate max-w-[90px]">
                          {padDiag.live.pressedIndices.length > 0
                            ? padDiag.live.pressedIndices.join(',')
                            : 'IDLE'}
                        </span>
                      </div>
                    </div>

                    {/* Live Raw Axes Strip so users can verify right-stick / trigger axis indices */}
                    {padDiag.live.rawAxes.length > 0 && (
                      <div
                        className="px-2 py-1.5 bg-zinc-950 border border-zinc-800 space-y-1"
                        data-testid="controller-raw-axes"
                      >
                        <div className="flex items-center justify-between text-[9px] uppercase text-zinc-500">
                          <span>Raw Axes (Layout: {padDiag.live.resolvedLayout})</span>
                          <span>Move R-Stick or Pull RT to Inspect</span>
                        </div>
                        <div className="flex flex-wrap gap-1 text-[10px]">
                          {padDiag.live.rawAxes.slice(0, 8).map((val, idx) => {
                            const active = Math.abs(val) > 0.25 && Math.abs(val) < 1.5;
                            return (
                              <span
                                key={idx}
                                className={`px-1.5 py-0.5 border ${
                                  active
                                    ? 'bg-amber-950/80 border-amber-500/70 text-amber-300 font-bold'
                                    : 'bg-zinc-900 border-zinc-800 text-zinc-500'
                                }`}
                              >
                                A{idx}:{val.toFixed(2)}
                              </span>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Multi-Device Picker & Stick Recenter */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {padDiag.devices.length > 1 && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              setPreferredGamepadIndex(null);
                              setPadDiag((prev) => ({ ...prev, preferredIndex: null }));
                            }}
                            className={`px-2 py-1 text-[10px] uppercase font-bold border cursor-pointer ${
                              padDiag.preferredIndex === null
                                ? 'bg-amber-500 text-zinc-950 border-amber-400'
                                : 'bg-zinc-950 text-zinc-400 border-zinc-700 hover:text-zinc-200'
                            }`}
                          >
                            Auto
                          </button>
                          {padDiag.devices.map((dev) => (
                            <button
                              key={dev.index}
                              type="button"
                              title={`${dev.id} (${dev.buttonsCount} btns, ${dev.axesCount} axes)`}
                              onClick={() => {
                                setPreferredGamepadIndex(dev.index);
                                setPadDiag((prev) => ({ ...prev, preferredIndex: dev.index }));
                              }}
                              className={`px-2 py-1 text-[10px] uppercase font-bold border cursor-pointer ${
                                dev.isSelected
                                  ? 'bg-emerald-500 text-zinc-950 border-emerald-400'
                                  : 'bg-zinc-950 text-zinc-400 border-zinc-700 hover:text-zinc-200'
                              }`}
                            >
                              #{dev.index + 1}
                              {dev.isLikelyGhost ? ' (HID)' : ''}
                            </button>
                          ))}
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => recalibrateGamepadBaselines()}
                        className="ml-auto flex items-center gap-1 px-2 py-1 bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-[10px] uppercase cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Recenter
                      </button>
                    </div>
                  </div>
                )}

                {/* Hardware Axis Layout Selector (fixes swapped Right Stick & non-standard triggers) */}
                <div className="pt-2 border-t border-zinc-800/80 space-y-1.5">
                  <span className="text-[10px] uppercase tracking-wider text-zinc-400 block">
                    Stick & Trigger Axis Layout
                  </span>
                  <div className="grid grid-cols-5 gap-1">
                    {CONTROLLER_LAYOUT_OPTIONS.map((opt) => (
                      <button
                        key={opt.id}
                        type="button"
                        title={opt.shortDesc}
                        data-testid={`controller-layout-${opt.id}`}
                        onClick={() =>
                          updateControllerMapping({
                            ...controllerMapping,
                            layout: opt.id as ControllerAxisLayoutId,
                            rightStickXAxis: null,
                            rightStickYAxis: null,
                          })
                        }
                        className={`py-1 px-1 text-[9px] uppercase font-bold border cursor-pointer truncate ${
                          controllerMapping.layout === opt.id
                            ? 'bg-amber-500 text-zinc-950 border-amber-400'
                            : 'bg-zinc-950 text-zinc-400 border-zinc-700 hover:text-zinc-200'
                        }`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                  <div className="text-[10px] text-zinc-400 leading-snug">
                    Controls: <span className="text-zinc-200">L-Stick</span> Move ·{' '}
                    <span className="text-zinc-200">R-Stick</span> Look Around ·{' '}
                    <span className="text-zinc-200">RT</span> Fire ·{' '}
                    <span className="text-zinc-200">LT</span> Aim ·{' '}
                    <span className="text-zinc-200">A</span> Jump ·{' '}
                    <span className="text-zinc-200">X</span> Reload ·{' '}
                    <span className="text-zinc-200">Y</span> Swap
                  </div>
                </div>

                {/* Interactive 1-Click Controller Button & Stick Remapper */}
                <div className="pt-2 border-t border-zinc-800/80 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setCapturingTarget(null);
                        setShowControllerRemap((s) => !s);
                      }}
                      data-testid="toggle-controller-remap-btn"
                      className="text-amber-400 hover:text-amber-300 font-bold uppercase text-[10px] cursor-pointer"
                    >
                      {showControllerRemap
                        ? 'Hide Controller Remapping'
                        : 'Remap Right Stick, Fire & Buttons'}
                    </button>
                    {showControllerRemap && (
                      <button
                        type="button"
                        data-testid="reset-controller-mapping-btn"
                        onClick={() => {
                          setCapturingTarget(null);
                          updateControllerMapping({ ...DEFAULT_CONTROLLER_MAPPING, actions: {} });
                        }}
                        className="flex items-center gap-1 px-2 py-0.5 bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-[10px] uppercase cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        Reset
                      </button>
                    )}
                  </div>

                  {showControllerRemap && (
                    <div className="space-y-1.5" data-testid="controller-remap-panel">
                      {capturingTarget && (
                        <div className="px-2.5 py-1.5 bg-amber-950/80 border border-amber-500 text-amber-200 text-[10px] font-bold uppercase">
                          {capturingTarget.kind === 'stickX'
                            ? 'Move Right Stick Left or Right now... (Esc to cancel)'
                            : capturingTarget.kind === 'stickY'
                              ? 'Move Right Stick Up or Down now... (Esc to cancel)'
                              : `Press any controller button or pull a trigger for ${capturingTarget.action}... (Esc to cancel)`}
                        </div>
                      )}

                      {/* Look Stick Axis Remap Rows */}
                      <div className="grid grid-cols-1 gap-1">
                        <div className="flex items-center justify-between gap-2 px-2 py-1 bg-zinc-950 border border-zinc-800">
                          <span className="text-[10px] text-zinc-300">
                            Look Left / Right (R-Stick X)
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                updateControllerMapping({
                                  ...controllerMapping,
                                  invertRightX: !controllerMapping.invertRightX,
                                })
                              }
                              className={`px-1.5 py-0.5 border text-[9px] uppercase cursor-pointer ${
                                controllerMapping.invertRightX
                                  ? 'bg-amber-500 text-zinc-950 border-amber-400 font-bold'
                                  : 'bg-zinc-900 text-zinc-400 border-zinc-700'
                              }`}
                            >
                              Flip
                            </button>
                            <button
                              type="button"
                              data-testid="bind-controller-stickX"
                              onClick={() =>
                                setCapturingTarget(
                                  capturingTarget?.kind === 'stickX' ? null : { kind: 'stickX' },
                                )
                              }
                              className={`px-2 py-0.5 border text-[10px] font-bold uppercase cursor-pointer min-w-[78px] ${
                                capturingTarget?.kind === 'stickX'
                                  ? 'bg-amber-500 text-zinc-950 border-amber-300'
                                  : 'bg-zinc-900 text-amber-300 border-zinc-700 hover:border-amber-500'
                              }`}
                            >
                              {capturingTarget?.kind === 'stickX'
                                ? 'Move Stick...'
                                : controllerMapping.rightStickXAxis !== null
                                  ? `Axis ${controllerMapping.rightStickXAxis}`
                                  : 'Layout Auto'}
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center justify-between gap-2 px-2 py-1 bg-zinc-950 border border-zinc-800">
                          <span className="text-[10px] text-zinc-300">
                            Look Up / Down (R-Stick Y)
                          </span>
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() =>
                                updateControllerMapping({
                                  ...controllerMapping,
                                  invertRightY: !controllerMapping.invertRightY,
                                })
                              }
                              className={`px-1.5 py-0.5 border text-[9px] uppercase cursor-pointer ${
                                controllerMapping.invertRightY
                                  ? 'bg-amber-500 text-zinc-950 border-amber-400 font-bold'
                                  : 'bg-zinc-900 text-zinc-400 border-zinc-700'
                              }`}
                            >
                              Flip
                            </button>
                            <button
                              type="button"
                              data-testid="bind-controller-stickY"
                              onClick={() =>
                                setCapturingTarget(
                                  capturingTarget?.kind === 'stickY' ? null : { kind: 'stickY' },
                                )
                              }
                              className={`px-2 py-0.5 border text-[10px] font-bold uppercase cursor-pointer min-w-[78px] ${
                                capturingTarget?.kind === 'stickY'
                                  ? 'bg-amber-500 text-zinc-950 border-amber-300'
                                  : 'bg-zinc-900 text-amber-300 border-zinc-700 hover:border-amber-500'
                              }`}
                            >
                              {capturingTarget?.kind === 'stickY'
                                ? 'Move Stick...'
                                : controllerMapping.rightStickYAxis !== null
                                  ? `Axis ${controllerMapping.rightStickYAxis}`
                                  : 'Layout Auto'}
                            </button>
                          </div>
                        </div>

                        {/* Action Button / Trigger Remap Rows */}
                        {CONTROLLER_REMAP_ACTIONS.map(({ action, label, defaultLabel }) => {
                          const waiting =
                            capturingTarget?.kind === 'action' && capturingTarget.action === action;
                          return (
                            <div
                              key={action}
                              className="flex items-center justify-between gap-2 px-2 py-1 bg-zinc-950 border border-zinc-800"
                            >
                              <span className="text-[10px] text-zinc-300">{label}</span>
                              <button
                                type="button"
                                data-testid={`bind-controller-${action}`}
                                onClick={() =>
                                  setCapturingTarget(waiting ? null : { kind: 'action', action })
                                }
                                className={`px-2 py-0.5 border text-[10px] font-bold uppercase cursor-pointer min-w-[84px] text-center ${
                                  waiting
                                    ? 'bg-amber-500 text-zinc-950 border-amber-300'
                                    : 'bg-zinc-900 text-amber-300 border-zinc-700 hover:border-amber-500'
                                }`}
                              >
                                {waiting
                                  ? 'Press / Pull...'
                                  : formatBindingSource(
                                      controllerMapping.actions[action],
                                      defaultLabel,
                                    )}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* Controller Aim Sensitivity */}
              <label className="block space-y-1.5">
                <div className="flex justify-between">
                  <span className="uppercase tracking-wider text-zinc-400">
                    Controller Sensitivity
                  </span>
                  <span className="text-amber-400 font-bold">
                    {settings.gamepadSensitivity.toFixed(2)}
                  </span>
                </div>
                <input
                  type="range"
                  min={0.3}
                  max={3.0}
                  step={0.05}
                  value={settings.gamepadSensitivity}
                  onChange={(e) =>
                    onChange({ ...settings, gamepadSensitivity: parseFloat(e.target.value) })
                  }
                  className="w-full accent-amber-500"
                />
              </label>

              {/* Controller Stick Deadzone */}
              <label className="block space-y-1.5">
                <div className="flex justify-between">
                  <span className="uppercase tracking-wider text-zinc-400">
                    Controller Deadzone
                  </span>
                  <span className="text-amber-400 font-bold">
                    {Math.round(settings.gamepadDeadzone * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0.05}
                  max={0.35}
                  step={0.01}
                  value={settings.gamepadDeadzone}
                  onChange={(e) =>
                    onChange({ ...settings, gamepadDeadzone: parseFloat(e.target.value) })
                  }
                  className="w-full accent-amber-500"
                />
              </label>

              {/* Controller Button Preset */}
              <div className="space-y-1.5">
                <span className="uppercase tracking-wider text-zinc-400 block">
                  Controller Preset
                </span>
                <div className="grid grid-cols-3 gap-1">
                  {CONTROLLER_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      data-testid={`controller-preset-${preset.id}`}
                      title={preset.summary}
                      onClick={() =>
                        onChange({ ...settings, controllerPreset: preset.id as ControllerPresetId })
                      }
                      className={`py-1.5 px-1.5 uppercase text-[10px] font-bold border cursor-pointer truncate ${
                        settings.controllerPreset === preset.id
                          ? 'bg-amber-500 text-zinc-950 border-amber-400'
                          : 'bg-zinc-900 text-zinc-400 border-zinc-700 hover:text-zinc-200'
                      }`}
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>

              {/* Field of View */}
              <label className="block space-y-1.5">
                <div className="flex justify-between">
                  <span className="uppercase tracking-wider text-zinc-400">Field of View</span>
                  <span className="text-amber-400 font-bold">{settings.fov}°</span>
                </div>
                <input
                  type="range"
                  min={65}
                  max={105}
                  step={1}
                  value={settings.fov}
                  onChange={(e) => onChange({ ...settings, fov: parseInt(e.target.value, 10) })}
                  className="w-full accent-amber-500"
                />
              </label>

              {/* Master Volume */}
              <label className="block space-y-1.5">
                <div className="flex justify-between">
                  <span className="uppercase tracking-wider text-zinc-400">Master Volume</span>
                  <span className="text-amber-400 font-bold">
                    {Math.round(settings.masterVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.masterVolume}
                  onChange={(e) =>
                    onChange({ ...settings, masterVolume: parseFloat(e.target.value) })
                  }
                  className="w-full accent-amber-500"
                />
              </label>

              {/* Menu Music Volume */}
              <label className="block space-y-1.5">
                <div className="flex justify-between">
                  <span className="uppercase tracking-wider text-zinc-400">Menu Music Volume</span>
                  <span className="text-amber-400 font-bold">
                    {Math.round(settings.musicVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.musicVolume}
                  onChange={(e) =>
                    onChange({ ...settings, musicVolume: parseFloat(e.target.value) })
                  }
                  className="w-full accent-amber-500"
                />
              </label>

              {/* Toggles */}
              <div className="pt-2 space-y-2.5 border-t border-zinc-800">
                {(
                  [
                    {
                      key: 'aimAssistEnabled',
                      label: 'Tactical Aim Assist (Soft Reticle Magnetism)',
                    },
                    {
                      key: 'autoFireEnabled',
                      label: 'Auto-Fire on Target Lock (Touch & Gamepad)',
                    },
                    {
                      key: 'combatMusicEnabled',
                      label: 'Dynamic Adaptive Combat & Boss Music',
                    },
                    {
                      key: 'menuMusicEnabled',
                      label: 'Main Menu Soundtrack Music',
                    },
                    {
                      key: 'autoBuyAmmo',
                      label: 'Auto-Purchase Ammo When Empty (Opt-In)',
                    },
                    { key: 'invertY', label: 'Invert Mouse / Stick Y-Axis' },
                    { key: 'bloomEnabled', label: 'HDR Selective Bloom' },
                    { key: 'showDebugFps', label: 'Performance Telemetry (F3)' },
                    { key: 'muted', label: 'Mute All Audio (M)' },
                  ] as const
                ).map(({ key, label }) => (
                  <label key={key} className="flex items-center justify-between cursor-pointer">
                    <span className="text-zinc-300">{label}</span>
                    <input
                      type="checkbox"
                      checked={settings[key]}
                      data-testid={`setting-toggle-${key}`}
                      onChange={(e) => onChange({ ...settings, [key]: e.target.checked })}
                      className="w-4 h-4 accent-amber-500 cursor-pointer"
                    />
                  </label>
                ))}
              </div>

              {/* Custom PC Keybinds Remapper */}
              <div className="pt-2 border-t border-zinc-800 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setShowKeybinds((s) => !s)}
                    data-testid="toggle-keybinds-btn"
                    className="flex items-center gap-1.5 text-amber-400 hover:text-amber-300 font-bold uppercase cursor-pointer"
                  >
                    <Keyboard className="w-3.5 h-3.5" />
                    {showKeybinds ? 'Hide PC Keybinds' : 'Customize PC Keybinds'}
                  </button>
                  {showKeybinds && (
                    <button
                      type="button"
                      onClick={() => {
                        setRebindingAction(null);
                        onResetKeybinds();
                      }}
                      data-testid="reset-keybinds-btn"
                      className="flex items-center gap-1 px-2 py-1 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 text-[10px] uppercase cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Reset Defaults
                    </button>
                  )}
                </div>

                {showKeybinds && (
                  <div
                    className="grid grid-cols-1 gap-1.5 max-h-56 overflow-y-auto pr-1"
                    data-testid="keybinds-list"
                  >
                    {KEYBIND_LABELS.map(({ action, label }) => {
                      const waiting = rebindingAction === action;
                      return (
                        <div
                          key={action}
                          className="flex items-center justify-between gap-2 px-2.5 py-1.5 bg-zinc-900 border border-zinc-800"
                        >
                          <span className="text-[11px] text-zinc-300">{label}</span>
                          <button
                            type="button"
                            data-testid={`keybind-btn-${action}`}
                            onClick={() => setRebindingAction(waiting ? null : action)}
                            className={`px-2.5 py-0.5 border font-mono text-[10px] font-bold uppercase cursor-pointer min-w-[72px] text-center ${
                              waiting
                                ? 'bg-amber-500 text-zinc-950 border-amber-300'
                                : 'bg-zinc-950 text-amber-300 border-zinc-700 hover:border-amber-500'
                            }`}
                          >
                            {waiting ? 'Press Key...' : formatKeyCode(keybinds[action])}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        <div className="px-5 py-3 border-t border-zinc-800 bg-zinc-900 shrink-0 modal-compact-footer">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-2.5 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-mono text-xs font-bold uppercase tracking-wider cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
