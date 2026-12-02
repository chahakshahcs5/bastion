import { Award, Star } from 'lucide-react';
import { getGameModeById } from '../data/GameModes';
import { getWorldById } from '../data/WorldsCatalog';
import type { RunStats } from '../types/game';

interface EndScreenModalProps {
  stats: RunStats;
  mpIsHost?: boolean;
  onPlayAgain: () => void;
  onNextLevel: () => void;
  onOpenStore: () => void;
  onMainMenu: () => void;
}

export function EndScreenModal({
  stats,
  mpIsHost = true,
  onPlayAgain,
  onNextLevel,
  onOpenStore,
  onMainMenu,
}: EndScreenModalProps) {
  const isVictory = stats.outcome === 'victory';
  const world = getWorldById(stats.worldId);
  const mode = getGameModeById(stats.modeId);
  const isMp = Boolean(stats.mpMode);
  const hasNextLevel = !isMp && isVictory && stats.levelNumber < 10;
  const heading =
    stats.mpMode === 'pvp'
      ? isVictory
        ? 'Arena Champion'
        : 'Match Complete'
      : isVictory
        ? 'Sector Secured'
        : 'Operator Down';

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/78 modal-backdrop"
      data-testid="end-screen"
      data-gamepad-scope="true"
    >
      <div className="w-full max-w-3xl max-h-[90dvh] flex flex-col bg-zinc-950 border border-zinc-700/90 shadow-2xl modal-panel">
        <div className="px-6 py-4 border-b border-zinc-800 bg-zinc-900 flex items-end justify-between gap-3 shrink-0 modal-compact-header">
          <div className="min-w-0">
            <div className="font-mono text-[10px] lg:text-[11px] uppercase tracking-widest text-zinc-400 truncate">
              {stats.mpMode
                ? `${world.name} · LIVE ${stats.mpMode.toUpperCase()} MATCH`
                : `${world.name} · ${mode.name} · Level ${stats.levelNumber}`}
            </div>
            <div className="flex flex-wrap items-center gap-3 mt-0.5">
              <h2
                className={`font-display text-2xl lg:text-4xl font-bold uppercase tracking-tight leading-none ${
                  isVictory ? 'text-amber-400' : 'text-red-400'
                }`}
              >
                {heading}
              </h2>
              {isVictory && !stats.mpMode && (
                <div
                  className="flex items-center gap-1 px-2 py-1 bg-zinc-950 border border-amber-500/50"
                  data-testid="end-screen-stars"
                >
                  {[1, 2, 3].map((idx) => (
                    <Star
                      key={idx}
                      className={`w-4 h-4 ${
                        idx <= stats.starsEarned ? 'text-amber-400 fill-amber-400' : 'text-zinc-700'
                      }`}
                    />
                  ))}
                  {stats.newStarBonusCredits > 0 && (
                    <span className="ml-1 font-mono text-[10px] font-bold text-emerald-400">
                      +${stats.newStarBonusCredits} STAR BONUS
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>
          <div className="text-right font-mono shrink-0">
            <div className="text-[9px] lg:text-[10px] uppercase text-zinc-400">Rewards Earned</div>
            <div className="text-base lg:text-lg font-bold text-emerald-400 leading-tight">
              +${stats.creditsEarned.toLocaleString()} CR
            </div>
            <div className="text-[11px] lg:text-xs font-bold text-sky-400">
              +{stats.xpEarned} XP
            </div>
            {(stats.mutatorMultiplier > 1.01 || stats.prestigeBonusPct > 0) && (
              <div className="text-[9px] text-amber-300 mt-0.5">
                {stats.mutatorMultiplier > 1.01
                  ? `${stats.mutatorMultiplier.toFixed(2)}x Mutator`
                  : ''}
                {stats.mutatorMultiplier > 1.01 && stats.prestigeBonusPct > 0 ? ' · ' : ''}
                {stats.prestigeBonusPct > 0 ? `+${stats.prestigeBonusPct}% Prestige` : ''}
              </div>
            )}
          </div>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 modal-scroll-area modal-compact-body space-y-4">
          {/* Core Summary Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 font-mono text-xs">
            <div className="p-3 bg-zinc-900 border border-zinc-800">
              <div className="text-[10px] text-zinc-400 uppercase">Score</div>
              <div className="text-lg font-bold text-zinc-100 mt-0.5">
                {stats.score.toLocaleString()}
              </div>
            </div>
            <div className="p-3 bg-zinc-900 border border-zinc-800">
              <div className="text-[10px] text-zinc-400 uppercase">Best Score</div>
              <div className="text-lg font-bold text-amber-400 mt-0.5">
                {stats.bestScore.toLocaleString()}
              </div>
            </div>
            <div className="p-3 bg-zinc-900 border border-zinc-800">
              <div className="text-[10px] text-zinc-400 uppercase">Eliminations</div>
              <div className="text-lg font-bold text-zinc-100 mt-0.5">
                {stats.kills}
                {stats.bossesSlain > 0 && (
                  <span className="ml-1.5 text-xs text-red-400">({stats.bossesSlain} Boss)</span>
                )}
              </div>
            </div>
            <div className="p-3 bg-zinc-900 border border-zinc-800">
              <div className="text-[10px] text-zinc-400 uppercase">Headshots</div>
              <div className="text-lg font-bold text-zinc-100 mt-0.5">{stats.headshots}</div>
            </div>
            <div className="p-3 bg-zinc-900 border border-zinc-800">
              <div className="text-[10px] text-zinc-400 uppercase">Accuracy</div>
              <div className="text-lg font-bold text-zinc-100 mt-0.5">{stats.accuracyPercent}%</div>
            </div>
            <div className="p-3 bg-zinc-900 border border-zinc-800">
              <div className="text-[10px] text-zinc-400 uppercase">Time</div>
              <div className="text-lg font-bold text-zinc-100 mt-0.5">{stats.elapsedSeconds}s</div>
            </div>
          </div>

          {/* Combat Medals Earned */}
          {stats.medals.length > 0 && (
            <div
              className="p-3.5 bg-zinc-900 border border-amber-500/35 space-y-2"
              data-testid="end-screen-medals"
            >
              <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider text-amber-400 font-bold">
                <Award className="w-3.5 h-3.5" />
                Combat Medals Earned ({stats.medals.length})
              </div>
              <div className="flex flex-wrap gap-2">
                {stats.medals.map((medal) => (
                  <div
                    key={medal.id}
                    className="px-2.5 py-1.5 bg-zinc-950 border border-amber-500/50 font-mono"
                  >
                    <div className="text-[11px] font-bold text-amber-300 uppercase">
                      {medal.title}
                    </div>
                    <div className="text-[9px] text-zinc-400">{medal.description}</div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Per-Weapon Performance Breakdown */}
          {stats.weaponStats.length > 0 && (
            <div
              className="border border-zinc-800 overflow-x-auto"
              data-testid="end-screen-weapon-stats"
            >
              <table className="w-full min-w-[380px] text-left font-mono text-[11px]">
                <thead className="bg-zinc-900 text-zinc-400 uppercase text-[10px] border-b border-zinc-800">
                  <tr>
                    <th className="px-3 py-2">Weapon</th>
                    <th className="px-3 py-2 text-right">Kills</th>
                    <th className="px-3 py-2 text-right">HS</th>
                    <th className="px-3 py-2 text-right">Accuracy</th>
                    <th className="px-3 py-2 text-right">Damage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80 bg-zinc-950 text-zinc-200">
                  {stats.weaponStats.map((ws) => (
                    <tr key={ws.weaponId}>
                      <td className="px-3 py-2 font-bold text-zinc-100">{ws.weaponName}</td>
                      <td className="px-3 py-2 text-right text-amber-400 font-bold">{ws.kills}</td>
                      <td className="px-3 py-2 text-right">{ws.headshots}</td>
                      <td className="px-3 py-2 text-right">{ws.accuracyPercent}%</td>
                      <td className="px-3 py-2 text-right text-zinc-300">
                        {ws.damageDealt.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {stats.mpStandings && stats.mpStandings.length > 0 && (
            <div className="border border-sky-800/70 overflow-hidden">
              <div className="px-3 py-1.5 bg-sky-950/60 font-mono text-[10px] uppercase tracking-wider text-sky-300 font-bold">
                {stats.mpMode === 'pvp' ? 'PvP Final Standings' : 'Co-op Squad Roster'}
              </div>
              <table className="w-full text-left font-mono text-xs">
                <thead className="bg-zinc-900/90 text-zinc-400 text-[10px] uppercase">
                  <tr>
                    <th className="px-3 py-1.5">#</th>
                    <th className="px-3 py-1.5">Operative</th>
                    {stats.mpMode === 'pvp' && (
                      <>
                        <th className="px-3 py-1.5 text-right">Kills</th>
                        <th className="px-3 py-1.5 text-right">Deaths</th>
                      </>
                    )}
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-800/80 bg-zinc-950 text-zinc-200">
                  {stats.mpStandings.map((row, idx) => (
                    <tr key={row.playerId}>
                      <td className="px-3 py-1.5 text-amber-400 font-bold">#{idx + 1}</td>
                      <td className="px-3 py-1.5 font-bold text-zinc-100">{row.callsign}</td>
                      {stats.mpMode === 'pvp' && (
                        <>
                          <td className="px-3 py-1.5 text-right text-amber-400 font-bold">
                            {row.kills}
                          </td>
                          <td className="px-3 py-1.5 text-right text-zinc-300">{row.deaths}</td>
                        </>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-zinc-800 bg-zinc-900 shrink-0 modal-compact-footer">
          <div className="flex flex-wrap gap-2 font-mono text-xs uppercase tracking-wider">
            {hasNextLevel && (
              <button
                type="button"
                onClick={onNextLevel}
                className="flex-1 py-2.5 bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold cursor-pointer"
              >
                Next Level (Lv {stats.levelNumber + 1})
              </button>
            )}
            <button
              type="button"
              disabled={isMp && !mpIsHost}
              onClick={onPlayAgain}
              className={`flex-1 py-2.5 font-bold ${
                isMp && !mpIsHost
                  ? 'bg-zinc-900 text-zinc-500 border border-zinc-800 cursor-not-allowed'
                  : hasNextLevel
                    ? 'bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 cursor-pointer'
                    : 'bg-amber-500 hover:bg-amber-400 text-zinc-950 cursor-pointer'
              }`}
            >
              {isMp ? (mpIsHost ? 'Host Rematch' : 'Waiting for Host...') : 'Play Again'}
            </button>
            <button
              type="button"
              onClick={onOpenStore}
              className="px-4 py-2.5 bg-zinc-900 hover:bg-zinc-800 text-amber-400 border border-amber-500/50 cursor-pointer"
            >
              Armory
            </button>
            <button
              type="button"
              onClick={onMainMenu}
              className="px-4 py-2.5 bg-zinc-950 hover:bg-zinc-900 text-zinc-400 border border-zinc-800 cursor-pointer"
            >
              {isMp ? 'Leave Room' : 'Menu'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
