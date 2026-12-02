import { CloudRain, Crosshair, Flame, Layers, Lock, Map as MapIcon, Play, ShieldAlert, Star, X } from 'lucide-react';
import { useState } from 'react';
import { GAME_MODES } from '../data/GameModes';
import { MUTATORS_CATALOG, computeMutatorMultiplier } from '../data/PerksAndMutators';
import { LEVEL_TIERS, WEATHER_CATALOG, WORLDS_CATALOG } from '../data/WorldsCatalog';
import type { GameModeId, MutatorId, WeatherType, WorldId } from '../types/game';
import { isLevelUnlocked } from '../utils/GameRules';

interface MissionSetupModalProps {
  worldId: WorldId;
  modeId: GameModeId;
  levelNumber: number;
  weather: WeatherType;
  highestLevel: number;
  levelStars: Record<number, number>;
  mutators: MutatorId[];
  gamepadConnected: boolean;
  onSelectWorld: (id: WorldId) => void;
  onSelectMode: (id: GameModeId) => void;
  onSelectLevel: (level: number) => void;
  onSelectWeather: (weather: WeatherType) => void;
  onToggleMutator: (mutatorId: MutatorId) => void;
  onClearMutators: () => void;
  onDeploy: () => void;
  onClose: () => void;
}

type SetupTab = 'arena' | 'mode' | 'weather' | 'level' | 'mutators';

function hexNumToCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

export function MissionSetupModal({
  worldId,
  modeId,
  levelNumber,
  weather,
  highestLevel,
  levelStars,
  mutators,
  gamepadConnected,
  onSelectWorld,
  onSelectMode,
  onSelectLevel,
  onSelectWeather,
  onToggleMutator,
  onClearMutators,
  onDeploy,
  onClose,
}: MissionSetupModalProps) {
  const [tab, setTab] = useState<SetupTab>('arena');

  const activeWorld = WORLDS_CATALOG.find((w) => w.id === worldId) ?? WORLDS_CATALOG[0];
  const activeMode = GAME_MODES.find((m) => m.id === modeId) ?? GAME_MODES[0];
  const activeWeather = WEATHER_CATALOG.find((w) => w.id === weather) ?? WEATHER_CATALOG[0];
  const activeTier = LEVEL_TIERS.find((t) => t.level === levelNumber) ?? LEVEL_TIERS[0];
  const mutatorMult = computeMutatorMultiplier(mutators);
  const totalStarsEarned = LEVEL_TIERS.reduce((acc, t) => acc + (levelStars[t.level] ?? 0), 0);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/78 modal-backdrop"
      data-testid="mission-setup-modal"
      data-gamepad-scope="true"
    >
      <div className="w-full max-w-5xl max-h-[88vh] flex flex-col bg-zinc-950 border border-zinc-700/90 shadow-2xl modal-panel">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-6 py-4 border-b border-zinc-800 bg-zinc-900 shrink-0 modal-compact-header">
          <div className="min-w-0">
            <h2 className="font-display text-lg lg:text-2xl font-bold uppercase tracking-wider text-zinc-100 leading-none truncate">
              Mission Configuration
            </h2>
            <p className="font-mono text-[11px] text-zinc-400 mt-1 modal-hide-short">
              Select procedural arena, combat ruleset, atmospheric weather, and threat tier.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Mission Setup"
            data-testid="close-mission-setup-btn"
            className="flex items-center gap-1.5 px-3 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-mono text-xs uppercase tracking-wider cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
            Close
          </button>
        </div>

        {/* 5 Category Tabs */}
        <div className="flex flex-wrap items-center gap-1 px-6 pt-3 border-b border-zinc-800 bg-zinc-950 shrink-0 modal-tabs-bar">
          {(
            [
              { id: 'arena', label: `Arena (${WORLDS_CATALOG.length})`, icon: MapIcon },
              { id: 'mode', label: `Game Mode (${GAME_MODES.length})`, icon: Crosshair },
              { id: 'weather', label: `Weather (${WEATHER_CATALOG.length})`, icon: CloudRain },
              { id: 'level', label: `Level (1–${LEVEL_TIERS.length})`, icon: Layers },
              {
                id: 'mutators',
                label: `Mutators (${mutators.length}/${MUTATORS_CATALOG.length})`,
                icon: Flame,
              },
            ] as const
          ).map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                data-gamepad-tab="true"
                data-active={active ? 'true' : 'false'}
                data-testid={`setup-tab-${id}`}
                onClick={() => setTab(id)}
                className={`flex items-center gap-1.5 lg:gap-2 px-3 py-2 lg:px-4 lg:py-2.5 text-[11px] lg:text-xs font-mono uppercase tracking-wider border-b-2 transition-colors cursor-pointer shrink-0 whitespace-nowrap ${
                  active
                    ? 'border-amber-500 text-amber-400 bg-zinc-900/75 font-bold'
                    : 'border-transparent text-zinc-400 hover:text-zinc-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                {label}
              </button>
            );
          })}
        </div>

        {/* Scrollable Selector Content */}
        <div className="flex-1 min-h-0 overflow-y-auto p-6 modal-scroll-area modal-compact-body">
          {tab === 'arena' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="arena-grid">
              {WORLDS_CATALOG.map((w) => {
                const selected = w.id === worldId;
                const grad = `linear-gradient(125deg, ${hexNumToCss(w.palette.skyZenith)} 0%, ${hexNumToCss(w.palette.skyMid)} 52%, ${hexNumToCss(w.palette.skyHorizon)} 100%)`;
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => onSelectWorld(w.id)}
                    data-testid={`world-btn-${w.id}`}
                    className={`text-left border transition-colors cursor-pointer flex flex-col overflow-hidden ${
                      selected
                        ? 'bg-zinc-900 border-amber-500 ring-1 ring-amber-500/60'
                        : 'bg-zinc-900/65 border-zinc-800 hover:border-zinc-600'
                    }`}
                  >
                    <div
                      className="h-14 w-full px-4 flex items-center justify-between border-b border-black/30"
                      style={{ background: grad }}
                    >
                      <span className="px-2 py-0.5 bg-zinc-950/85 font-mono text-[10px] uppercase tracking-wider text-zinc-200">
                        {w.environmentTag}
                      </span>
                      {selected && (
                        <span className="px-2 py-0.5 bg-amber-500 text-zinc-950 font-mono text-[10px] font-bold uppercase">
                          Selected
                        </span>
                      )}
                    </div>
                    <div className="p-4">
                      <div className="font-display text-lg font-bold text-zinc-100 leading-tight">
                        {w.name}
                      </div>
                      <p className="text-xs text-zinc-400 mt-1 leading-relaxed">{w.description}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {tab === 'mode' && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="mode-grid">
              {GAME_MODES.map((m) => {
                const selected = m.id === modeId;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectMode(m.id)}
                    data-testid={`mode-btn-${m.id}`}
                    className={`p-4 text-left border transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                      selected
                        ? 'bg-zinc-900 border-amber-500 ring-1 ring-amber-500/60'
                        : 'bg-zinc-900/65 border-zinc-800 hover:border-zinc-600'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-display text-lg font-bold text-zinc-100">
                          {m.name}
                        </span>
                        {selected ? (
                          <span className="px-2 py-0.5 bg-amber-500 text-zinc-950 font-mono text-[10px] font-bold uppercase">
                            Active
                          </span>
                        ) : (
                          <span className="font-mono text-[10px] uppercase text-zinc-500">
                            {m.objectiveLabel}
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                        {m.shortDesc}
                      </p>
                    </div>
                    <div className="font-mono text-[10px] uppercase tracking-wider text-amber-400/90 pt-1 border-t border-zinc-800/80">
                      Objective: {m.objectiveLabel}
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {tab === 'weather' && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" data-testid="weather-grid">
              {WEATHER_CATALOG.map((w) => {
                const selected = w.id === weather;
                const grad = `linear-gradient(155deg, ${w.swatchTop} 0%, ${w.swatchBottom} 100%)`;
                return (
                  <button
                    key={w.id}
                    type="button"
                    onClick={() => onSelectWeather(w.id)}
                    data-testid={`weather-btn-${w.id}`}
                    className={`text-left border transition-colors cursor-pointer flex flex-col overflow-hidden ${
                      selected
                        ? 'bg-zinc-900 border-amber-500 ring-1 ring-amber-500/60'
                        : 'bg-zinc-900/65 border-zinc-800 hover:border-zinc-600'
                    }`}
                  >
                    <div
                      className="h-12 w-full px-3 flex items-center justify-between border-b border-black/30"
                      style={{ background: grad }}
                    >
                      <span className="px-1.5 py-0.5 bg-zinc-950/80 font-mono text-[9px] uppercase tracking-wider text-zinc-200">
                        {w.tag}
                      </span>
                      {selected && (
                        <span className="px-1.5 py-0.5 bg-amber-500 text-zinc-950 font-mono text-[9px] font-bold uppercase">
                          Active
                        </span>
                      )}
                    </div>
                    <div className="p-3.5 flex-1">
                      <div className="font-display text-base font-bold text-zinc-100">{w.name}</div>
                      <p className="text-[11px] text-zinc-400 mt-1 leading-snug">{w.description}</p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}

          {tab === 'level' && (
            <div className="space-y-3">
              <div className="px-3 py-2 bg-zinc-900 border border-zinc-800 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                <span className="text-zinc-300">
                  Campaign Progress:{' '}
                  <strong className="text-amber-400">
                    {highestLevel} / {LEVEL_TIERS.length} Unlocked
                  </strong>
                  <span className="ml-3 text-amber-300">
                    ★ {totalStarsEarned} / {LEVEL_TIERS.length * 3} Stars
                  </span>
                </span>
                <span className="text-zinc-400">
                  {highestLevel < LEVEL_TIERS.length
                    ? `Clear Level ${highestLevel} to unlock Level ${highestLevel + 1}`
                    : 'All Threat Tiers Unlocked'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="level-grid">
                {LEVEL_TIERS.map((tier) => {
                  const unlocked = isLevelUnlocked(tier.level, highestLevel);
                  const locked = !unlocked;
                  const selected = unlocked && tier.level === levelNumber;
                  const hasBoss = tier.level === 5 || tier.level === 10;
                  const cleared = tier.level < highestLevel;
                  const stars = Math.max(0, Math.min(3, levelStars[tier.level] ?? 0));
                  const tierWorld =
                    WORLDS_CATALOG.find((w) => w.id === tier.worldId) ?? WORLDS_CATALOG[0];
                  return (
                    <button
                      key={tier.level}
                      type="button"
                      disabled={locked}
                      aria-disabled={locked}
                      data-locked={locked ? 'true' : 'false'}
                      onClick={() => {
                        if (!locked) onSelectLevel(tier.level);
                      }}
                      data-testid={`level-btn-${tier.level}`}
                      className={`p-4 text-left border transition-colors space-y-2 ${
                        locked
                          ? 'bg-zinc-950/85 border-zinc-800/70 opacity-60 cursor-not-allowed'
                          : selected
                            ? 'bg-zinc-900 border-amber-500 ring-1 ring-amber-500/60 cursor-pointer'
                            : 'bg-zinc-900/65 border-zinc-800 hover:border-zinc-600 cursor-pointer'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`px-2 py-0.5 font-mono text-xs font-bold shrink-0 flex items-center gap-1 ${
                              locked
                                ? 'bg-zinc-900 text-zinc-500 border border-zinc-800'
                                : selected
                                  ? 'bg-amber-500 text-zinc-950'
                                  : 'bg-zinc-800 text-zinc-200'
                            }`}
                          >
                            {locked && <Lock className="w-3 h-3" />}
                            LV {tier.level}
                          </span>
                          <span
                            className={`font-display text-base font-bold truncate ${
                              locked ? 'text-zinc-500' : 'text-zinc-100'
                            }`}
                          >
                            {tier.label.replace(/^Level \d+\s*·\s*/, '')}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 shrink-0">
                          {!locked && (
                            <span
                              className="flex items-center gap-0.5 px-1.5 py-0.5 bg-zinc-950 border border-zinc-800"
                              title={`Mastery Rating: ${stars}/3 Stars`}
                              data-testid={`level-stars-${tier.level}`}
                            >
                              {[1, 2, 3].map((idx) => (
                                <Star
                                  key={idx}
                                  className={`w-3 h-3 ${
                                    idx <= stars
                                      ? 'text-amber-400 fill-amber-400'
                                      : 'text-zinc-700'
                                  }`}
                                />
                              ))}
                            </span>
                          )}
                          {hasBoss && (
                            <span className="flex items-center gap-1 px-1.5 py-0.5 bg-red-950 border border-red-500/60 font-mono text-[9px] font-bold uppercase text-red-300">
                              <ShieldAlert className="w-3 h-3" />
                              BOSS
                            </span>
                          )}
                          {locked ? (
                            <span className="flex items-center gap-1 px-1.5 py-0.5 bg-zinc-900 border border-zinc-700 font-mono text-[9px] uppercase text-zinc-400">
                              <Lock className="w-2.5 h-2.5" />
                              Clear Lv {tier.level - 1}
                            </span>
                          ) : cleared ? (
                            <span className="px-1.5 py-0.5 bg-emerald-950 border border-emerald-500/50 font-mono text-[9px] uppercase text-emerald-300">
                              Cleared
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 bg-amber-500/15 border border-amber-500/50 font-mono text-[9px] uppercase text-amber-300">
                              Unlocked
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                        <span className="px-1.5 py-0.5 bg-zinc-950 border border-zinc-700/90 text-sky-300 font-semibold">
                          {tierWorld.name}
                        </span>
                        <span className="px-1.5 py-0.5 bg-zinc-950 border border-zinc-800 text-amber-300/95">
                          {tier.arenaAccentLabel}
                        </span>
                        {tier.gravityMult && tier.gravityMult < 1 && (
                          <span className="px-1.5 py-0.5 bg-cyan-950/80 border border-cyan-500/50 text-cyan-300 font-bold">
                            {Math.round(tier.gravityMult * 100)}% GRAVITY
                          </span>
                        )}
                      </div>

                      <p className="text-[11px] text-zinc-400 leading-snug line-clamp-2">
                        {tier.briefing}
                      </p>

                      <div className="grid grid-cols-4 gap-1.5 font-mono text-[10px] text-zinc-300">
                        <div className="bg-zinc-950 px-2 py-1 border border-zinc-800">
                          <span className="text-zinc-500 block text-[9px]">TARGET</span>
                          {tier.targetKills} Kills
                        </div>
                        <div className="bg-zinc-950 px-2 py-1 border border-zinc-800">
                          <span className="text-zinc-500 block text-[9px]">SQUAD</span>
                          {tier.activeSquadSize} Hostiles
                        </div>
                        <div className="bg-zinc-950 px-2 py-1 border border-zinc-800">
                          <span className="text-zinc-500 block text-[9px]">THREAT</span>
                          {Math.round(tier.enemyHpMult * 100)}% HP
                        </div>
                        <div className="bg-zinc-950 px-2 py-1 border border-zinc-800">
                          <span className="text-zinc-500 block text-[9px]">BOUNTY</span>
                          <span className="text-amber-400 font-bold">+${tier.creditBonus}</span>
                        </div>
                      </div>

                      <div className="font-mono text-[10px] text-zinc-400 truncate">
                        Hostiles: {tier.archetypePool.map((a) => a.replace('_', ' ')).join(', ')}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {tab === 'mutators' && (
            <div className="space-y-3" data-testid="mutators-panel">
              <div className="px-3.5 py-2.5 bg-zinc-900 border border-amber-500/40 flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
                <div className="flex items-center gap-2.5">
                  <span className="text-zinc-300">Active Reward Multiplier:</span>
                  <span
                    className="px-2 py-0.5 bg-amber-500 text-zinc-950 font-bold"
                    data-testid="mutator-multiplier-badge"
                  >
                    {mutatorMult.toFixed(2)}x CR & XP
                  </span>
                </div>
                {mutators.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearMutators}
                    data-testid="clear-mutators-btn"
                    className="px-2.5 py-1 bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200 text-[10px] uppercase cursor-pointer"
                  >
                    Clear All
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" data-testid="mutators-grid">
                {MUTATORS_CATALOG.map((mut) => {
                  const active = mutators.includes(mut.id);
                  return (
                    <button
                      key={mut.id}
                      type="button"
                      onClick={() => onToggleMutator(mut.id)}
                      data-testid={`mutator-btn-${mut.id}`}
                      className={`p-4 text-left border transition-colors cursor-pointer flex flex-col justify-between gap-2 ${
                        active
                          ? 'bg-amber-950/35 border-amber-500 ring-1 ring-amber-500/60'
                          : 'bg-zinc-900/65 border-zinc-800 hover:border-zinc-600'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-display text-base font-bold text-zinc-100">
                            {mut.name}
                          </span>
                          <span
                            className={`px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                              active
                                ? 'bg-amber-500 text-zinc-950'
                                : 'bg-zinc-800 text-amber-400'
                            }`}
                          >
                            +{mut.bonusPct}% CR/XP
                          </span>
                        </div>
                        <p className="text-xs text-zinc-400 mt-1.5 leading-relaxed">
                          {mut.description}
                        </p>
                      </div>
                      <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-400 pt-1 border-t border-zinc-800/80">
                        {active ? 'Enabled for next match' : 'Click to enable modifier'}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer Live Summary & Deploy Action */}
        <div className="px-6 py-4 border-t border-zinc-800 bg-zinc-900 flex flex-wrap items-center justify-between gap-2.5 lg:gap-4 shrink-0 modal-compact-footer">
          <div className="font-mono text-[11px] lg:text-xs text-zinc-300 space-y-0.5 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 lg:gap-2">
              <span className="text-amber-400 font-bold">{activeWorld.name}</span>
              <span className="text-zinc-600">/</span>
              <span>{activeMode.name}</span>
              <span className="text-zinc-600">/</span>
              <span>{activeWeather.name}</span>
              <span className="text-zinc-600">/</span>
              <span className="text-zinc-100 font-bold">Lv {activeTier.level}</span>
              {mutators.length > 0 && (
                <>
                  <span className="text-zinc-600">/</span>
                  <span className="text-amber-300 font-bold">
                    {mutators.length} Mutators ({mutatorMult.toFixed(2)}x)
                  </span>
                </>
              )}
            </div>
            <div className="text-[10px] text-zinc-500 uppercase tracking-wider modal-hide-short">
              {gamepadConnected
                ? '[LB/RB] Switch Tabs · [D-Pad/Stick] Navigate · [A] Select · [B] Back'
                : 'Live 3D arena preview updates automatically behind this panel'}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 lg:px-4 lg:py-2.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-200 font-mono text-xs uppercase tracking-wider cursor-pointer"
            >
              Back
            </button>
            <button
              type="button"
              onClick={onDeploy}
              data-testid="deploy-from-setup-btn"
              className="flex items-center gap-1.5 lg:gap-2 px-4 py-2 lg:px-6 lg:py-2.5 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-display text-xs lg:text-sm font-bold uppercase tracking-wider cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 lg:w-4 lg:h-4 fill-current" />
              Deploy Match
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
