import { Users } from 'lucide-react';
import type { HudSnapshot } from '../../types/game';

interface HudTopLeftStatusProps {
  hud: HudSnapshot;
  compactHud: boolean;
  onCycleSquadOrder: () => void;
}

export function HudTopLeftStatus({ hud, compactHud, onCycleSquadOrder }: HudTopLeftStatusProps) {
  return (
    <div
      className={`absolute flex flex-col gap-1 ${
        compactHud ? 'top-2 left-[96px]' : 'top-4 left-[156px] gap-1.5'
      }`}
    >
      <div
        className={`flex items-center bg-zinc-950/90 border border-zinc-700/80 ${
          compactHud ? 'gap-2 px-2 py-1' : 'gap-3 px-3 py-2'
        }`}
      >
        {hud.rangeTelemetry.active ? (
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-amber-400">
              Ballistic Range · Sandbox
            </div>
            <div className="font-display text-lg font-bold text-zinc-100 leading-tight">
              {hud.rangeTelemetry.dps} DPS
            </div>
          </div>
        ) : hud.objective.kind === 'domination' ? (
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              Domination · Race to 100
            </div>
            <div className="font-display text-lg font-bold leading-tight flex items-center gap-2">
              <span className="text-emerald-400">YOU {hud.objective.playerScore}</span>
              <span className="text-zinc-600">:</span>
              <span className="text-red-400">{hud.objective.enemyScore} AI</span>
            </div>
          </div>
        ) : hud.objective.kind === 'defusal' ? (
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              Bomb Defusal · C4 Timer
            </div>
            <div
              className={`font-display text-lg font-bold leading-tight ${
                hud.objective.bombTimerSec <= 15 ? 'text-red-400' : 'text-amber-400'
              }`}
            >
              {Math.ceil(hud.objective.bombTimerSec)}s
            </div>
          </div>
        ) : hud.objective.kind === 'escort' ? (
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-sky-400">
              Escort Payload ·{' '}
              {hud.objective.escortContested
                ? 'CONTESTED'
                : hud.objective.escortMoving
                  ? 'MOVING'
                  : 'HALTED'}
            </div>
            <div className="font-display text-lg font-bold text-zinc-100 leading-tight">
              {hud.objective.escortProgress ?? 0}% Delivered
            </div>
          </div>
        ) : hud.objective.kind === 'koth' ? (
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-amber-400">
              {hud.objective.kothHillLabel ?? 'KOTH'} · {hud.objective.kothRotateSec ?? 30}s
            </div>
            <div className="font-display text-lg font-bold leading-tight flex items-center gap-2">
              <span className="text-emerald-400">YOU {hud.objective.playerScore}</span>
              <span className="text-zinc-600">:</span>
              <span className="text-red-400">{hud.objective.enemyScore} AI</span>
            </div>
          </div>
        ) : hud.objective.kind === 'infected' ? (
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-orange-400">
              Infected Horde · Barricades {hud.objective.barricadesIntact ?? 0}/
              {hud.objective.barricadesTotal ?? 3}
            </div>
            <div className="font-display text-lg font-bold text-zinc-100 leading-tight">
              Wave {hud.gauntletWave ?? hud.wave} · {hud.activeEnemies} Hostiles
            </div>
          </div>
        ) : hud.objective.kind === 'extraction' ? (
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-emerald-400">
              Extraction Raid · Intel {hud.objective.intelCollected ?? 0}/
              {hud.objective.intelTotal ?? 3}
            </div>
            <div className="font-display text-lg font-bold text-zinc-100 leading-tight">
              {(hud.objective.intelCollected ?? 0) >= (hud.objective.intelTotal ?? 3)
                ? `Extract ${Math.round((hud.objective.extractionProgress ?? 0) * 100)}%`
                : 'Secure Data Crates'}
            </div>
          </div>
        ) : hud.modeId === 'gauntlet' ? (
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-amber-400">
              Gauntlet Endless · {(hud.gauntletCards ?? []).reduce((s, c) => s + c.count, 0)} Cards
            </div>
            <div className="font-display text-lg font-bold text-zinc-100 leading-tight">
              Wave {hud.gauntletWave ?? hud.wave} · {hud.activeEnemies} Left
            </div>
          </div>
        ) : hud.modeId === 'survival' ? (
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              {hud.waveIntermissionSec > 0 ? 'Next Wave In' : 'Wave Survival'}
            </div>
            <div className="font-display text-lg font-bold text-zinc-100 leading-tight">
              {hud.waveIntermissionSec > 0
                ? `${hud.waveIntermissionSec}s`
                : `Wave ${hud.wave}/${hud.maxWaves} · ${hud.activeEnemies} Left`}
            </div>
          </div>
        ) : hud.modeId === 'time_attack' ? (
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              Time Attack · {hud.kills}/{hud.targetKills}
            </div>
            <div
              className={`font-display text-lg font-bold leading-tight ${
                hud.timeRemainingSec <= 15 ? 'text-red-400' : 'text-zinc-100'
              }`}
            >
              {hud.timeRemainingSec}s
            </div>
          </div>
        ) : hud.modeId === 'gun_game' ? (
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              Gun Game · Tier {hud.gunGameStep}/{hud.gunGameTotal}
            </div>
            <div className="font-display text-lg font-bold text-zinc-100 leading-tight">
              {hud.kills} / {hud.targetKills} Kills
            </div>
          </div>
        ) : hud.modeId === 'last_standing' && hud.stormZone?.active ? (
          <div data-testid="hud-storm-objective">
            <div className="font-mono text-[10px] uppercase tracking-wider text-purple-300">
              Last Operative · Phase {hud.stormZone.phase} · {hud.stormZone.radius}m
            </div>
            <div className="font-display text-lg font-bold text-zinc-100 leading-tight">
              {hud.stormZone.aliveCount} Alive · Loot {hud.stormZone.lootOpened ?? 0}/
              {hud.stormZone.lootTotal ?? 6}
            </div>
          </div>
        ) : hud.modeId === 'boss_raid' && hud.bossRaid?.active ? (
          <div data-testid="hud-boss-raid-objective">
            <div className="font-mono text-[10px] uppercase tracking-wider text-rose-400 font-bold">
              Colossus Raid · Phase {hud.bossRaid.phase}/3
            </div>
            <div className="font-display text-base font-bold text-zinc-100 leading-tight">
              {hud.bossRaid.phase === 1
                ? `Generators ${hud.bossRaid.generatorsDestroyed}/${hud.bossRaid.generatorsTotal}`
                : hud.bossRaid.phase === 2
                  ? 'Breach Vault Door [E]'
                  : 'Eliminate Colossus'}
            </div>
          </div>
        ) : hud.mpRoom?.mode === 'pvp' ? (
          <div data-testid="hud-pvp-objective">
            <div className="font-mono text-[10px] uppercase tracking-wider text-red-400 font-bold">
              PvP Arena · First to {hud.mpRoom.targetPvpKills}
            </div>
            <div className="font-display text-lg font-bold text-zinc-100 leading-tight">
              {hud.kills} / {hud.mpRoom.targetPvpKills} Kills
            </div>
          </div>
        ) : (
          <div>
            <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              Elimination · Lv {hud.levelNumber}
            </div>
            <div className="font-display text-lg font-bold text-zinc-100 leading-tight">
              {hud.kills} / {hud.targetKills}
            </div>
          </div>
        )}

        <div className="w-px h-7 bg-zinc-800" />
        <div>
          <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
            Credits
          </div>
          <div className="font-mono text-sm font-bold text-amber-400 leading-tight">
            ${hud.credits.toLocaleString()}
          </div>
        </div>
      </div>

      {/* Domination A / B / C Zone Ownership Strip */}
      {hud.objective.kind === 'domination' && (
        <div
          className="flex items-center gap-1.5 font-mono text-[11px]"
          data-testid="domination-zones"
        >
          {hud.objective.points.map((pt) => (
            <div
              key={pt.id}
              className={`px-2.5 py-1 border font-bold ${
                pt.owner === 'player'
                  ? 'bg-emerald-950/90 border-emerald-400 text-emerald-300'
                  : pt.owner === 'enemy'
                    ? 'bg-red-950/90 border-red-500 text-red-300'
                    : 'bg-zinc-950/90 border-zinc-600 text-zinc-300'
              }`}
            >
              {pt.id}
              {hud.objective.capturingPointId === pt.id ? ' *' : ''}
            </div>
          ))}
        </div>
      )}

      {/* Ballistic Range Live DPS Telemetry Card */}
      {hud.rangeTelemetry.active && (
        <div
          className="px-3 py-2 bg-zinc-950/90 border border-amber-500/50 font-mono text-[11px] space-y-0.5 text-zinc-200"
          data-testid="range-telemetry"
        >
          <div className="flex justify-between gap-4">
            <span className="text-zinc-400">LAST HIT</span>
            <span className="text-amber-400 font-bold">{hud.rangeTelemetry.lastHitDamage} DMG</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-zinc-400">TOTAL DMG</span>
            <span>{hud.rangeTelemetry.totalDamage.toLocaleString()}</span>
          </div>
          <div className="flex justify-between gap-4">
            <span className="text-zinc-400">HITS / CRIT</span>
            <span>
              {hud.rangeTelemetry.targetsHit} / {hud.rangeTelemetry.headshots}
            </span>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-1.5">
        {hud.mpRoom && hud.mpRoom.roomCode && (
          <div
            className="flex items-center gap-1 px-2 py-0.5 bg-sky-950/92 border border-sky-400/75 font-mono text-[10px] font-bold text-sky-200 uppercase tracking-wider w-fit"
            data-testid="hud-mp-badge"
          >
            <Users className="w-3 h-3" />
            {hud.mpRoom.roomCode} · {hud.mpRoom.mode.toUpperCase()} · {hud.mpRoom.playerCount}P
          </div>
        )}
        {hud.riotShieldBlocking && (
          <div
            className="px-2 py-0.5 bg-sky-950/95 border border-sky-400 font-mono text-[10px] font-bold text-sky-200 uppercase tracking-wider w-fit"
            data-testid="hud-riot-shield-badge"
          >
            BALLISTIC SHIELD ACTIVE
          </div>
        )}
        {hud.stealth?.cloaked && (
          <div
            className="px-2 py-0.5 bg-slate-900/95 border border-sky-300/75 font-mono text-[10px] font-bold text-sky-200 uppercase tracking-wider w-fit"
            data-testid="hud-cloaked-badge"
          >
            OPTICAL CLOAK ACTIVE
          </div>
        )}
        {hud.dayCycle?.inDarkPocket && (
          <div
            className="px-2 py-0.5 bg-zinc-950/95 border border-indigo-400/70 font-mono text-[10px] font-bold text-indigo-300 uppercase tracking-wider w-fit"
            data-testid="hud-shadow-cover-badge"
          >
            SHADOW COVER
          </div>
        )}
        {hud.stormZone?.active && hud.stormZone.inStorm && (
          <div
            className="px-2 py-0.5 bg-purple-950/95 border border-rose-400 font-mono text-[10px] font-bold text-rose-200 uppercase tracking-wider w-fit"
            data-testid="hud-in-storm-badge"
          >
            IN STORM — MOVE TO CENTER ({hud.stormZone.radius}m)
          </div>
        )}
        {hud.gauntletCards && hud.gauntletCards.length > 0 && (
          <div className="flex flex-wrap items-center gap-1" data-testid="hud-gauntlet-cards">
            {hud.gauntletCards.slice(0, 5).map((card) => (
              <span
                key={card.id}
                className="px-1.5 py-0.5 bg-zinc-950/90 border font-mono text-[9px] font-bold uppercase"
                style={{ borderColor: card.accentHex, color: card.accentHex }}
              >
                {card.name.split(' ')[0]}
                {card.count > 1 ? ` ×${card.count}` : ''}
              </span>
            ))}
          </div>
        )}
        {hud.activeMutators.length > 0 && (
          <div
            className="px-2 py-0.5 bg-amber-950/90 border border-amber-500/70 font-mono text-[10px] font-bold text-amber-300 uppercase tracking-wider w-fit"
            data-testid="hud-mutators-badge"
          >
            {hud.activeMutators.length} Mutator{hud.activeMutators.length > 1 ? 's' : ''} Active
          </div>
        )}
        {hud.overdriveSec > 0 && (
          <div className="px-2.5 py-1 bg-purple-950/90 border border-purple-400/60 font-mono text-[11px] font-bold text-purple-200 uppercase tracking-wider w-fit">
            Overdrive {hud.overdriveSec}s
          </div>
        )}
        {hud.quadDamageSec > 0 && (
          <div
            className="px-2.5 py-1 bg-orange-950/90 border border-orange-400/70 font-mono text-[11px] font-bold text-orange-200 uppercase tracking-wider w-fit"
            data-testid="quad-damage-badge"
          >
            Quad 2x DMG · {hud.quadDamageSec}s
          </div>
        )}
      </div>

      {/* Multiplayer Squad Telemetry / PvP Standings OR Solo AI Squad Panel (Desktop) */}
      {!compactHud && hud.mpRoom && hud.mpRoom.players.length > 0 ? (
        <div
          className="px-2.5 py-1.5 bg-zinc-950/90 border border-sky-700/70 w-[264px] space-y-1.5"
          data-testid="hud-mp-roster-panel"
        >
          <div className="flex items-center justify-between font-mono text-[9px] uppercase tracking-wider">
            <span
              className={
                hud.mpRoom.mode === 'pvp' ? 'text-red-400 font-bold' : 'text-sky-400 font-bold'
              }
            >
              {hud.mpRoom.mode === 'pvp'
                ? `PVP STANDINGS · FT${hud.mpRoom.targetPvpKills}`
                : 'CO-OP SQUAD'}
            </span>
            <span className="text-zinc-400">{hud.mpRoom.playerCount} ONLINE</span>
          </div>
          <div className="space-y-1">
            {[...hud.mpRoom.players]
              .sort((a, b) =>
                hud.mpRoom?.mode === 'pvp' ? b.kills - a.kills || a.deaths - b.deaths : 0,
              )
              .map((p) => {
                const hpPct = Math.max(0, Math.min(100, (p.hp / Math.max(1, p.maxHp)) * 100));
                return (
                  <div
                    key={p.id}
                    className="px-1.5 py-1 bg-zinc-900/80 border border-zinc-800/80 space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-1 font-mono text-[9px]">
                      <span
                        className={`truncate font-bold ${
                          !p.alive
                            ? 'text-red-400 line-through'
                            : p.downed
                              ? 'text-amber-300'
                              : 'text-zinc-100'
                        }`}
                      >
                        {p.callsign}
                      </span>
                      {hud.mpRoom?.mode === 'pvp' ? (
                        <span className="text-amber-300 font-bold shrink-0">
                          {p.kills}K · {p.deaths}D
                        </span>
                      ) : (
                        <span className="text-zinc-400 text-[8px] shrink-0">
                          {p.downed ? 'DOWN' : !p.alive ? 'KIA' : `${p.hp} HP`}
                        </span>
                      )}
                    </div>
                    {hud.mpRoom?.mode === 'coop' && (
                      <div className="w-full h-1 bg-zinc-800">
                        <div
                          className={
                            !p.alive
                              ? 'h-full bg-red-600'
                              : p.downed
                                ? 'h-full bg-amber-400'
                                : 'h-full bg-emerald-400'
                          }
                          style={{ width: `${hpPct}%` }}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
          </div>
        </div>
      ) : (
        !compactHud &&
        hud.squadAllies &&
        hud.squadAllies.length > 0 && (
          <div
            className="px-2.5 py-1.5 bg-zinc-950/90 border border-zinc-700/80 w-[264px] space-y-1.5 pointer-events-auto"
            data-testid="hud-squad-panel"
            data-ui-interactive="true"
          >
            <div className="flex items-center justify-between font-mono text-[9px] uppercase tracking-wider">
              <span className="text-sky-400 font-bold">SQUAD FIRETEAM</span>
              <button
                type="button"
                onClick={onCycleSquadOrder}
                data-testid="hud-squad-order-btn"
                className="px-1.5 py-0.5 bg-zinc-900 hover:bg-zinc-800 border border-sky-500/60 text-sky-300 font-bold uppercase cursor-pointer"
              >
                [K] {(hud.squadOrder ?? 'follow').toUpperCase()}
              </button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {hud.squadAllies.map((ally) => {
                const pct = Math.max(0, Math.min(100, (ally.hp / Math.max(1, ally.maxHp)) * 100));
                return (
                  <div
                    key={ally.id}
                    className="px-1.5 py-1 bg-zinc-900/75 border border-zinc-800/80 space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-1 font-mono text-[9px]">
                      <span
                        className={
                          ally.alive ? 'text-zinc-100 font-bold' : 'text-red-400 line-through'
                        }
                      >
                        {ally.callsign}
                      </span>
                      <span className="text-zinc-400 text-[8px] truncate">{ally.stateLabel}</span>
                    </div>
                    <div className="w-full h-1 bg-zinc-800">
                      <div
                        className={ally.alive ? 'h-full bg-sky-400' : 'h-full bg-red-600'}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )
      )}
    </div>
  );
}
