import { useEffect, useState } from 'react';
import { Copy, Download, Eraser, Hammer, Play, Save, Trash2, Upload, X } from 'lucide-react';
import { WORLDS_CATALOG } from '../data/WorldsCatalog';
import type { CustomArenaBlueprint, CustomArenaItemKind, WorldId } from '../types/game';
import {
  ARENA_FORGE_GRID_SIZE,
  ARENA_FORGE_STORAGE_KEY,
  createPresetArenaBlueprint,
  sanitizeArenaBlueprint,
} from '../utils/TacticalExpansionLogic';

interface ArenaForgeModalProps {
  onDeployArena: (blueprint: CustomArenaBlueprint) => void;
  onClose: () => void;
}

type ToolId = CustomArenaItemKind | 'erase';

interface ToolDef {
  id: ToolId;
  label: string;
  short: string;
  swatch: string;
  border: string;
  text: string;
}

const PALETTE_TOOLS: ToolDef[] = [
  {
    id: 'wall',
    label: 'Cover Wall',
    short: 'W',
    swatch: 'bg-zinc-600',
    border: 'border-zinc-400',
    text: 'text-zinc-100',
  },
  {
    id: 'concrete_cover',
    label: 'Concrete Cover',
    short: 'C',
    swatch: 'bg-stone-500',
    border: 'border-stone-300',
    text: 'text-stone-100',
  },
  {
    id: 'crate',
    label: 'Wood Crate',
    short: 'B',
    swatch: 'bg-amber-700',
    border: 'border-amber-400',
    text: 'text-amber-100',
  },
  {
    id: 'glass',
    label: 'Glass Panel',
    short: 'G',
    swatch: 'bg-sky-500/80',
    border: 'border-sky-300',
    text: 'text-sky-100',
  },
  {
    id: 'barrel',
    label: 'Fuel Barrel',
    short: 'X',
    swatch: 'bg-red-600',
    border: 'border-red-400',
    text: 'text-red-100',
  },
  {
    id: 'breach_door',
    label: 'Breach Door',
    short: 'D',
    swatch: 'bg-orange-600',
    border: 'border-orange-300',
    text: 'text-orange-100',
  },
  {
    id: 'shield_generator',
    label: 'Shield Gen',
    short: 'S',
    swatch: 'bg-cyan-600',
    border: 'border-cyan-300',
    text: 'text-cyan-100',
  },
  {
    id: 'jump_pad',
    label: 'Jump Pad',
    short: '^',
    swatch: 'bg-emerald-600',
    border: 'border-emerald-300',
    text: 'text-emerald-100',
  },
  {
    id: 'enemy_spawn',
    label: 'Hostile Spawn',
    short: 'E',
    swatch: 'bg-rose-700',
    border: 'border-rose-400',
    text: 'text-rose-100',
  },
  {
    id: 'player_spawn',
    label: 'Player Spawn',
    short: 'P',
    swatch: 'bg-amber-400',
    border: 'border-amber-200',
    text: 'text-zinc-950',
  },
  {
    id: 'erase',
    label: 'Eraser',
    short: '×',
    swatch: 'bg-zinc-900',
    border: 'border-zinc-600',
    text: 'text-zinc-400',
  },
];

const TOOL_MAP = new Map<ToolId, ToolDef>(PALETTE_TOOLS.map((t) => [t.id, t]));

function loadSavedBlueprints(): CustomArenaBlueprint[] {
  try {
    const raw = localStorage.getItem(ARENA_FORGE_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const result: CustomArenaBlueprint[] = [];
    for (const item of parsed) {
      const clean = sanitizeArenaBlueprint(item);
      if (clean) result.push(clean);
    }
    return result;
  } catch {
    return [];
  }
}

function saveBlueprintsToStorage(list: CustomArenaBlueprint[]): void {
  try {
    localStorage.setItem(ARENA_FORGE_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // Ignore storage quota errors
  }
}

export function ArenaForgeModal({ onDeployArena, onClose }: ArenaForgeModalProps) {
  const [blueprint, setBlueprint] = useState<CustomArenaBlueprint>(() =>
    createPresetArenaBlueprint('killhouse'),
  );
  const [activeTool, setActiveTool] = useState<ToolId>('wall');
  const [isPainting, setIsPainting] = useState(false);
  const [savedList, setSavedList] = useState<CustomArenaBlueprint[]>(() => loadSavedBlueprints());
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [jsonBoxOpen, setJsonBoxOpen] = useState(false);
  const [jsonText, setJsonText] = useState('');

  useEffect(() => {
    const onUp = () => setIsPainting(false);
    window.addEventListener('mouseup', onUp);
    return () => window.removeEventListener('mouseup', onUp);
  }, []);

  const flashStatus = (msg: string) => {
    setStatusMsg(msg);
  };

  const applyToolAt = (gx: number, gz: number) => {
    setBlueprint((prev) => {
      const withoutCell = prev.items.filter((it) => !(it.gx === gx && it.gz === gz));
      if (activeTool === 'erase') {
        return { ...prev, items: withoutCell, updatedAt: Date.now() };
      }
      // Enforce single player spawn
      const cleaned =
        activeTool === 'player_spawn'
          ? withoutCell.filter((it) => it.kind !== 'player_spawn')
          : withoutCell;
      return {
        ...prev,
        items: [
          ...cleaned,
          {
            id: `cell_${gx}_${gz}_${Date.now().toString(36)}`,
            kind: activeTool,
            gx,
            gz,
            rotY: 0,
          },
        ],
        updatedAt: Date.now(),
      };
    });
  };

  const handleLoadPreset = (preset: 'killhouse' | 'courtyard' | 'bunker') => {
    const bp = createPresetArenaBlueprint(preset);
    setBlueprint(bp);
    flashStatus(`Loaded preset: ${bp.name}`);
  };

  const handleClearGrid = () => {
    setBlueprint((prev) => ({
      ...prev,
      items: [
        { id: 'spawn_p', kind: 'player_spawn', gx: 8, gz: 13, rotY: 0 },
        { id: 'spawn_e1', kind: 'enemy_spawn', gx: 5, gz: 3, rotY: 0 },
        { id: 'spawn_e2', kind: 'enemy_spawn', gx: 10, gz: 3, rotY: 0 },
      ],
      updatedAt: Date.now(),
    }));
    flashStatus('Reset to open sandbox with default spawns.');
  };

  const handleSaveBlueprint = () => {
    const clean = sanitizeArenaBlueprint({
      ...blueprint,
      id: blueprint.id.startsWith('preset_') ? `custom_${Date.now()}` : blueprint.id,
      updatedAt: Date.now(),
    });
    if (!clean) return;
    setBlueprint(clean);
    setSavedList((prev) => {
      const next = [clean, ...prev.filter((b) => b.id !== clean.id)].slice(0, 12);
      saveBlueprintsToStorage(next);
      return next;
    });
    flashStatus(`Saved "${clean.name}" to local storage.`);
  };

  const handleDeleteSaved = (id: string) => {
    setSavedList((prev) => {
      const next = prev.filter((b) => b.id !== id);
      saveBlueprintsToStorage(next);
      return next;
    });
    flashStatus('Removed saved blueprint.');
  };

  const handleOpenExport = () => {
    setJsonText(JSON.stringify(blueprint, null, 2));
    setJsonBoxOpen(true);
  };

  const handleImportJson = () => {
    try {
      const parsed = JSON.parse(jsonText);
      const clean = sanitizeArenaBlueprint(parsed);
      if (!clean) {
        flashStatus('Invalid Arena Forge blueprint JSON.');
        return;
      }
      setBlueprint(clean);
      setJsonBoxOpen(false);
      flashStatus(`Imported "${clean.name}" (${clean.items.length} objects).`);
    } catch {
      flashStatus('Malformed JSON — check syntax and try again.');
    }
  };

  const cellMap = new Map<string, CustomArenaItemKind>();
  for (const it of blueprint.items) {
    cellMap.set(`${it.gx},${it.gz}`, it.kind);
  }

  const enemyCount = blueprint.items.filter((i) => i.kind === 'enemy_spawn').length;
  const breachCount = blueprint.items.filter((i) => i.kind === 'breach_door').length;
  const genCount = blueprint.items.filter((i) => i.kind === 'shield_generator').length;
  const gridSize = blueprint.gridSize || ARENA_FORGE_GRID_SIZE;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-zinc-950/92 p-3 sm:p-5 select-none"
      data-testid="arena-forge-modal"
      data-gamepad-scope="true"
    >
      <div className="w-full max-w-6xl max-h-[94vh] flex flex-col bg-zinc-950 border border-zinc-700/90 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-zinc-900 border-b border-zinc-800">
          <div className="flex items-center gap-3">
            <Hammer className="w-5 h-5 text-amber-400" />
            <div>
              <h2 className="font-display text-lg font-bold tracking-wider uppercase text-zinc-100 leading-none">
                Arena Forge // Sandbox Map Editor
              </h2>
              <p className="font-mono text-[10px] text-zinc-400 uppercase tracking-widest mt-0.5">
                Paint 16×16 Tactical Cover, Breach Doors, Shield Generators & Jump Pads — Deploy
                Instantly in 3D
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="text"
              aria-label="Arena Name"
              value={blueprint.name}
              onChange={(e) =>
                setBlueprint((prev) => ({ ...prev, name: e.target.value.slice(0, 40) }))
              }
              className="px-2.5 py-1 bg-zinc-950 border border-zinc-700 font-mono text-xs text-zinc-100 w-48 focus:outline-none focus:border-amber-400"
              placeholder="Custom Arena Name"
            />
            <button
              type="button"
              onClick={onClose}
              data-testid="forge-close-btn"
              aria-label="Close Arena Forge"
              className="p-1.5 bg-zinc-950 hover:bg-zinc-800 border border-zinc-700 text-zinc-300 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[270px_1fr_240px] overflow-y-auto">
          {/* Left Panel: Palette & Biome */}
          <div className="p-3.5 border-b lg:border-b-0 lg:border-r border-zinc-800 space-y-4 overflow-y-auto">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-400 mb-1.5">
                Biome Environment
              </div>
              <select
                aria-label="Arena Biome"
                value={blueprint.biomeWorldId}
                onChange={(e) =>
                  setBlueprint((prev) => ({
                    ...prev,
                    biomeWorldId: e.target.value as WorldId,
                  }))
                }
                className="w-full px-2.5 py-1.5 bg-zinc-900 border border-zinc-700 font-mono text-xs text-zinc-100 focus:outline-none focus:border-amber-400"
              >
                {WORLDS_CATALOG.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.name} ({w.environmentTag})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-400 mb-1.5">
                Quick Templates
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => handleLoadPreset('killhouse')}
                  data-testid="forge-preset-killhouse"
                  className="px-2 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 font-mono text-[10px] text-zinc-200 uppercase cursor-pointer"
                >
                  Killhouse
                </button>
                <button
                  type="button"
                  onClick={() => handleLoadPreset('courtyard')}
                  data-testid="forge-preset-courtyard"
                  className="px-2 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 font-mono text-[10px] text-zinc-200 uppercase cursor-pointer"
                >
                  Courtyard
                </button>
                <button
                  type="button"
                  onClick={() => handleLoadPreset('bunker')}
                  data-testid="forge-preset-bunker"
                  className="px-2 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-zinc-700 font-mono text-[10px] text-zinc-200 uppercase cursor-pointer"
                >
                  Bunker
                </button>
              </div>
            </div>

            <div>
              <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-400 mb-1.5">
                Tactical Brush Palette
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                {PALETTE_TOOLS.map((tool) => {
                  const selected = activeTool === tool.id;
                  return (
                    <button
                      key={tool.id}
                      type="button"
                      onClick={() => setActiveTool(tool.id)}
                      data-testid={`forge-tool-${tool.id}`}
                      className={`flex items-center gap-2 px-2 py-1.5 border font-mono text-[10px] uppercase tracking-wide cursor-pointer transition-colors ${
                        selected
                          ? 'bg-amber-500/20 border-amber-400 text-amber-200 font-bold'
                          : 'bg-zinc-900 hover:bg-zinc-800 border-zinc-800 text-zinc-300'
                      }`}
                    >
                      <span
                        className={`w-4 h-4 flex items-center justify-center text-[9px] font-bold border ${tool.swatch} ${tool.border} ${tool.text}`}
                      >
                        {tool.id === 'erase' ? <Eraser className="w-2.5 h-2.5" /> : tool.short}
                      </span>
                      <span className="truncate">{tool.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-zinc-800 flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={handleSaveBlueprint}
                data-testid="forge-save-btn"
                className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-emerald-500/60 text-emerald-300 font-mono text-[10px] font-bold uppercase cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                Save
              </button>
              <button
                type="button"
                onClick={handleOpenExport}
                data-testid="forge-json-btn"
                className="flex-1 flex items-center justify-center gap-1.5 px-2.5 py-1.5 bg-zinc-900 hover:bg-zinc-800 border border-sky-500/60 text-sky-300 font-mono text-[10px] font-bold uppercase cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                JSON
              </button>
              <button
                type="button"
                onClick={handleClearGrid}
                data-testid="forge-clear-btn"
                className="px-2.5 py-1.5 bg-zinc-900 hover:bg-red-950/70 border border-zinc-700 hover:border-red-500/60 text-zinc-300 hover:text-red-300 font-mono text-[10px] uppercase cursor-pointer"
              >
                Clear
              </button>
            </div>
          </div>

          {/* Center Panel: 16x16 Interactive Blueprint Grid */}
          <div className="p-4 flex flex-col items-center justify-center bg-zinc-950/90">
            <div className="flex items-center justify-between w-full max-w-[464px] mb-2 font-mono text-[10px] text-zinc-400 uppercase">
              <span>NORTH // HOSTILE SECTOR</span>
              <span>CLICK OR DRAG TO PAINT</span>
            </div>
            <div
              className="grid gap-0.5 bg-zinc-800 p-1 border border-zinc-700"
              style={{
                gridTemplateColumns: `repeat(${gridSize}, minmax(0, 1fr))`,
                width: 'min(464px, 85vw)',
                height: 'min(464px, 85vw)',
              }}
              data-testid="forge-grid"
            >
              {Array.from({ length: gridSize * gridSize }, (_, idx) => {
                const gx = idx % gridSize;
                const gz = Math.floor(idx / gridSize);
                const kind = cellMap.get(`${gx},${gz}`);
                const toolDef = kind ? TOOL_MAP.get(kind) : null;
                return (
                  <button
                    key={`${gx}_${gz}`}
                    type="button"
                    aria-label={`Grid cell ${gx},${gz}${kind ? ` ${kind}` : ' empty'}`}
                    data-testid={`forge-cell-${gx}-${gz}`}
                    onMouseDown={() => {
                      setIsPainting(true);
                      applyToolAt(gx, gz);
                    }}
                    onMouseEnter={() => {
                      if (isPainting) applyToolAt(gx, gz);
                    }}
                    className={`w-full h-full flex items-center justify-center font-mono text-[10px] font-bold border transition-colors cursor-crosshair ${
                      toolDef
                        ? `${toolDef.swatch} ${toolDef.border} ${toolDef.text}`
                        : 'bg-zinc-950 border-zinc-900 hover:bg-zinc-900 text-zinc-700'
                    }`}
                  >
                    {toolDef ? toolDef.short : ''}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center justify-between w-full max-w-[464px] mt-2 font-mono text-[10px] text-zinc-400 uppercase">
              <span>SOUTH // DEPLOY ZONE</span>
              <span>{blueprint.items.length} OBJECTS PLACED</span>
            </div>
            {statusMsg && (
              <div className="mt-2 px-3 py-1 bg-zinc-900 border border-amber-500/50 font-mono text-[11px] text-amber-300">
                {statusMsg}
              </div>
            )}
          </div>

          {/* Right Panel: Saved Arenas & JSON Drawer */}
          <div className="p-3.5 border-t lg:border-t-0 lg:border-l border-zinc-800 space-y-3 overflow-y-auto">
            <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-400">
              Saved Blueprints ({savedList.length})
            </div>
            {savedList.length === 0 ? (
              <div className="p-3 bg-zinc-900/70 border border-zinc-800 font-mono text-[10px] text-zinc-500 leading-relaxed">
                No custom arenas saved yet. Click Save to store your map locally or export JSON to
                share.
              </div>
            ) : (
              <div className="space-y-1.5">
                {savedList.map((saved) => (
                  <div
                    key={saved.id}
                    className="p-2 bg-zinc-900 border border-zinc-800 flex items-center justify-between gap-1.5"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setBlueprint(saved);
                        flashStatus(`Loaded "${saved.name}".`);
                      }}
                      className="flex-1 text-left cursor-pointer min-w-0"
                    >
                      <div className="font-mono text-[11px] font-bold text-zinc-100 truncate">
                        {saved.name}
                      </div>
                      <div className="font-mono text-[9px] text-zinc-400 uppercase truncate">
                        {saved.biomeWorldId.replace(/_/g, ' ')} · {saved.items.length} objs
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteSaved(saved.id)}
                      aria-label={`Delete ${saved.name}`}
                      className="p-1 text-zinc-500 hover:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {jsonBoxOpen && (
              <div className="pt-2 border-t border-zinc-800 space-y-1.5">
                <div className="flex items-center justify-between font-mono text-[10px] uppercase text-sky-300">
                  <span>Blueprint JSON</span>
                  <button
                    type="button"
                    onClick={() => {
                      void navigator.clipboard?.writeText(jsonText);
                      flashStatus('Copied blueprint JSON to clipboard.');
                    }}
                    className="flex items-center gap-1 text-zinc-300 hover:text-amber-300 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    Copy
                  </button>
                </div>
                <textarea
                  aria-label="Arena Blueprint JSON"
                  value={jsonText}
                  onChange={(e) => setJsonText(e.target.value)}
                  rows={7}
                  className="w-full p-2 bg-zinc-900 border border-zinc-700 font-mono text-[10px] text-zinc-200 focus:outline-none focus:border-sky-400"
                />
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    onClick={handleImportJson}
                    className="flex-1 flex items-center justify-center gap-1 px-2 py-1 bg-sky-500 hover:bg-sky-400 text-zinc-950 font-mono text-[10px] font-bold uppercase cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    Import
                  </button>
                  <button
                    type="button"
                    onClick={() => setJsonBoxOpen(false)}
                    className="px-2 py-1 bg-zinc-900 border border-zinc-700 text-zinc-300 font-mono text-[10px] uppercase cursor-pointer"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}

            <div className="pt-2 border-t border-zinc-800 font-mono text-[10px] text-zinc-400 space-y-1">
              <div className="flex justify-between">
                <span>Hostile Spawns</span>
                <span className="text-zinc-200 font-bold">{enemyCount}</span>
              </div>
              <div className="flex justify-between">
                <span>Breach Doors (C4)</span>
                <span className="text-orange-300 font-bold">{breachCount}</span>
              </div>
              <div className="flex justify-between">
                <span>Shield Generators</span>
                <span className="text-cyan-300 font-bold">{genCount}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Footer CTA */}
        <div className="px-4 py-3 bg-zinc-900 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-2">
          <div className="font-mono text-[11px] text-zinc-400">
            Includes real PBR biome skybox, destructible concrete/wood/glass, breachable C4 doors &
            gravity jump pads.
          </div>
          <button
            type="button"
            onClick={() => onDeployArena(blueprint)}
            data-testid="forge-deploy-btn"
            className="flex items-center gap-2 px-5 py-2.5 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-display text-sm font-bold uppercase tracking-wider cursor-pointer transition-colors"
          >
            <Play className="w-4 h-4 fill-current" />
            Deploy &amp; Playtest Custom Arena
          </button>
        </div>
      </div>
    </div>
  );
}
