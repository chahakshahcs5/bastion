import { Zap } from 'lucide-react';
import { GADGETS_CATALOG } from '../../data/AttachmentsCatalog';
import { getThrowableById } from '../../data/ThrowablesCatalog';
import type { HudSnapshot, ScorestreakId } from '../../types/game';
import type { TouchLayoutConfig } from '../../utils/TouchLayoutStore';

interface HudBottomControlsProps {
  hud: HudSnapshot;
  touchActive: boolean;
  touchLayout: TouchLayoutConfig;
  stanceLabel: string;
  onSelectWeaponSlot: (slotIndex: number) => void;
  onUseGadget: (gadgetIndex: number) => void;
  onTriggerAbility: () => void;
  onTriggerArmorPlate: () => void;
  onTriggerGrapple: () => void;
  onToggleFpvDrone: () => void;
  onTriggerPing: () => void;
  onTriggerScorestreak: (id: ScorestreakId) => void;
  onToggleAltFire?: () => void;
  onDeployAWall?: () => void;
  onPlantBreach?: () => void;
}

export function HudBottomControls({
  hud,
  touchActive,
  touchLayout,
  stanceLabel,
  onSelectWeaponSlot,
  onUseGadget,
  onTriggerAbility,
  onTriggerArmorPlate,
  onTriggerGrapple,
  onToggleFpvDrone,
  onTriggerPing,
  onTriggerScorestreak,
  onToggleAltFire,
  onDeployAWall,
  onPlantBreach,
}: HudBottomControlsProps) {
  const hpPct = Math.max(0, Math.min(100, (hud.health / Math.max(1, hud.maxHealth)) * 100));
  const armorPct = Math.max(0, Math.min(100, (hud.armor / Math.max(1, hud.maxArmor)) * 100));
  const isLowHp = hud.health <= 30;
  const isLowAmmo = hud.ammoInMag <= Math.max(2, Math.floor(hud.magSize * 0.25));
  const throwableDef = getThrowableById(hud.activeThrowable);
  const throwableCount = hud.throwableCounts[hud.activeThrowable] ?? 0;

  if (touchActive) {
    return (
      <div
        className="fixed z-20 flex flex-col items-center gap-1 pointer-events-auto"
        style={{
          left: `${touchLayout.hudDock.x}%`,
          top: `${touchLayout.hudDock.y}%`,
          transform: `translate(-50%, -50%) scale(${touchLayout.hudDock.scale})`,
          opacity: touchLayout.hudDock.opacity,
        }}
        data-testid="touch-hud-dock"
        data-ui-interactive="true"
      >
        <div className="flex items-center gap-1 font-mono text-[9px]" data-testid="hud-gadgets">
          {GADGETS_CATALOG.map((g, idx) => {
            const count = hud.gadgetCounts[g.id] ?? 0;
            return (
              <button
                key={g.id}
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onUseGadget(idx);
                }}
                disabled={count <= 0}
                className={`px-2 py-1 border touch-none cursor-pointer ${
                  count > 0
                    ? 'bg-zinc-950/92 border-sky-500/75 text-sky-300 active:bg-sky-500 active:text-zinc-950'
                    : 'bg-zinc-950/65 border-zinc-800 text-zinc-600'
                }`}
              >
                {g.name.split(' ')[0].slice(0, 4)} ×{count}
              </button>
            );
          })}
        </div>

        {hud.modeId !== 'gun_game' && (
          <div className="flex items-center gap-1 font-mono text-[10px]">
            {hud.loadoutNames.map((name, idx) => (
              <button
                key={idx}
                type="button"
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onSelectWeaponSlot(idx);
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectWeaponSlot(idx);
                }}
                data-testid={`touch-slot-${idx}`}
                className={`px-2.5 py-1.5 border touch-none cursor-pointer ${
                  idx === hud.activeSlot
                    ? 'bg-amber-500 text-zinc-950 border-amber-300 font-bold'
                    : 'bg-zinc-950/90 text-zinc-200 border-zinc-600 active:bg-zinc-800'
                }`}
              >
                {idx + 1}:{name.split(' ')[0]}
              </button>
            ))}
          </div>
        )}

        {hud.ability && (
          <button
            type="button"
            onClick={onTriggerAbility}
            data-testid="hud-ability-btn"
            data-ui-interactive="true"
            className={`pointer-events-auto w-full px-2.5 py-1 bg-zinc-950/92 border flex items-center justify-between gap-2 cursor-pointer ${
              hud.ability.activeRemainingSec > 0
                ? 'border-emerald-400 bg-emerald-950/85'
                : hud.ability.ready
                  ? 'border-amber-400 bg-amber-950/80'
                  : 'border-zinc-700/85'
            }`}
          >
            <span
              className="flex items-center gap-1 font-mono text-[9px] font-bold uppercase truncate"
              style={{ color: hud.ability.accentHex }}
            >
              <Zap className="w-3 h-3 shrink-0" />
              {hud.ability.name}
            </span>
            <span className="font-mono text-[9px] font-bold uppercase text-amber-300 shrink-0">
              {hud.ability.activeRemainingSec > 0
                ? `${hud.ability.activeRemainingSec}s`
                : hud.ability.ready
                  ? 'TAP ULT'
                  : `${hud.ability.charge}%`}
            </span>
          </button>
        )}

        <div className="w-full px-2.5 py-1.5 bg-zinc-950/92 border border-zinc-700/85 flex items-center gap-3">
          <div className="w-28 sm:w-32 space-y-1">
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[9px] text-sky-400 w-5">AR</span>
              <div className="flex-1 h-1.5 bg-zinc-800">
                <div className="h-full bg-sky-400" style={{ width: `${armorPct}%` }} />
              </div>
              <span className="font-mono text-[9px] text-sky-300 font-bold w-6 text-right">
                {hud.armor}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <span
                className={`font-mono text-[9px] w-5 ${isLowHp ? 'text-red-400 font-bold' : 'text-emerald-400'}`}
              >
                HP
              </span>
              <div className="flex-1 h-2 bg-zinc-800">
                <div
                  className={`h-full ${isLowHp ? 'bg-red-500' : 'bg-emerald-500'}`}
                  style={{ width: `${hpPct}%` }}
                />
              </div>
              <span
                className={`font-mono text-[9px] font-bold w-6 text-right ${isLowHp ? 'text-red-400' : 'text-zinc-100'}`}
              >
                {hud.health}
              </span>
            </div>
          </div>

          <div className="w-px h-7 bg-zinc-800" />

          <div className="text-right min-w-[82px]">
            <div className="font-mono text-[9px] uppercase text-zinc-400 truncate max-w-[110px]">
              {hud.weaponName}
            </div>
            <div className="flex items-baseline justify-end gap-1 font-mono leading-none mt-0.5">
              <span className={`text-lg font-bold ${isLowAmmo ? 'text-red-400' : 'text-zinc-50'}`}>
                {hud.ammoInMag}
              </span>
              <span className="text-[11px] text-zinc-500">/ {hud.reserveAmmo}</span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      {/* Desktop Bottom-Left: Tactical Tools + Ultimate + Vitality + Jetpack */}
      <div className="absolute bottom-4 left-4 w-64 flex flex-col gap-1.5">
        <div
          className="grid grid-cols-3 gap-1 font-mono text-[9px] pointer-events-auto"
          data-testid="hud-tactical-expansion-tools"
          data-ui-interactive="true"
        >
          <button
            type="button"
            onClick={() => onToggleAltFire?.()}
            data-testid="hud-altfire-btn"
            title="Alt-Fire / Akimbo Dual-Wield / 40mm HE [;]"
            disabled={!hud.altFire || !hud.altFire.label}
            className={`px-1.5 py-1 border text-center cursor-pointer truncate ${
              hud.altFire && hud.altFire.label
                ? hud.altFire.akimboActive ||
                  (hud.altFire.modeLabel === 'READY' && hud.altFire.grenadeCooldownSec <= 0)
                  ? 'bg-amber-500 text-zinc-950 border-amber-300 font-bold'
                  : 'bg-zinc-950/92 hover:bg-zinc-800 border-amber-500/60 text-amber-300'
                : 'bg-zinc-950/65 border-zinc-800 text-zinc-600 cursor-default'
            }`}
          >
            [;] {hud.altFire && hud.altFire.label ? hud.altFire.label : 'ALT'}
          </button>
          <button
            type="button"
            onClick={() => onDeployAWall?.()}
            data-testid="hud-awall-btn"
            title="Deploy One-Way Amped Energy A-Wall [,]"
            className={`px-1.5 py-1 border text-center cursor-pointer truncate ${
              hud.aWall?.active
                ? 'bg-sky-400 text-zinc-950 border-sky-200 font-bold'
                : (hud.aWall?.cooldownSec ?? 0) <= 0
                  ? 'bg-zinc-950/92 hover:bg-zinc-800 border-sky-400/70 text-sky-300'
                  : 'bg-zinc-950/75 border-zinc-800 text-zinc-500'
            }`}
          >
            [,]{' '}
            {hud.aWall?.active
              ? `A-WALL ${hud.aWall.hpPct}%`
              : (hud.aWall?.cooldownSec ?? 0) > 0
                ? `WALL ${hud.aWall?.cooldownSec}s`
                : 'A-WALL'}
          </button>
          <button
            type="button"
            onClick={() => onPlantBreach?.()}
            data-testid="hud-breach-btn"
            title="Plant Breach C4 on Blast Door [.] or [E]"
            className="px-1.5 py-1 bg-zinc-950/92 hover:bg-zinc-800 border border-orange-500/70 text-orange-300 text-center cursor-pointer truncate"
          >
            [.] C4 ×{hud.breachCharges ?? 0}
          </button>
        </div>

        <div
          className="grid grid-cols-3 gap-1 font-mono text-[9px] pointer-events-auto"
          data-testid="hud-nextwave-tools"
          data-ui-interactive="true"
        >
          {hud.grapple && (
            <button
              type="button"
              onClick={onTriggerGrapple}
              data-testid="hud-grapple-btn"
              title="Grapple Hook Zip-Launch [J or Alt]"
              className={`px-1.5 py-1 border text-center cursor-pointer truncate ${
                hud.grapple.active
                  ? 'bg-emerald-500 text-zinc-950 border-emerald-300 font-bold'
                  : hud.grapple.ready
                    ? 'bg-zinc-950/92 hover:bg-zinc-800 border-emerald-500/70 text-emerald-300'
                    : 'bg-zinc-950/75 border-zinc-800 text-zinc-500'
              }`}
            >
              [J] GRAP{!hud.grapple.ready ? ` ${hud.grapple.cooldownSec}s` : ''}
            </button>
          )}
          {hud.fpvDrone && (
            <button
              type="button"
              onClick={onToggleFpvDrone}
              data-testid="hud-drone-btn"
              title="Deploy / Exit FPV Recon Drone [Y]"
              className={`px-1.5 py-1 border text-center cursor-pointer truncate ${
                hud.fpvDrone.active
                  ? 'bg-sky-400 text-zinc-950 border-sky-200 font-bold'
                  : hud.fpvDrone.ready
                    ? 'bg-zinc-950/92 hover:bg-zinc-800 border-sky-400/70 text-sky-300'
                    : 'bg-zinc-950/75 border-zinc-800 text-zinc-500'
              }`}
            >
              [Y] DRONE
              {!hud.fpvDrone.ready && !hud.fpvDrone.active ? ` ${hud.fpvDrone.cooldownSec}s` : ''}
            </button>
          )}
          <button
            type="button"
            onClick={onTriggerPing}
            data-testid="hud-ping-btn"
            title="3D Tactical Ping [Middle-Click or O]"
            className="px-1.5 py-1 bg-zinc-950/92 hover:bg-zinc-800 border border-amber-500/60 text-amber-300 text-center cursor-pointer truncate"
          >
            [O] PING
          </button>
        </div>

        {hud.ability && (
          <button
            type="button"
            onClick={onTriggerAbility}
            data-testid="hud-ability-btn"
            data-ui-interactive="true"
            className={`pointer-events-auto w-full px-3 py-1.5 bg-zinc-950/92 border text-left cursor-pointer transition-colors ${
              hud.ability.activeRemainingSec > 0
                ? 'border-emerald-400 bg-emerald-950/85'
                : hud.ability.ready
                  ? 'border-amber-400 bg-amber-950/80'
                  : 'border-zinc-700/80 hover:border-zinc-500'
            }`}
          >
            <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider">
              <span
                className="flex items-center gap-1 font-bold"
                style={{ color: hud.ability.accentHex }}
              >
                <Zap className="w-3 h-3 shrink-0" />
                {hud.ability.name}
              </span>
              <span className={hud.ability.ready ? 'text-amber-300 font-bold' : 'text-zinc-400'}>
                {hud.ability.activeRemainingSec > 0
                  ? `ACTIVE ${hud.ability.activeRemainingSec}s`
                  : hud.ability.ready
                    ? hud.gamepadConnected
                      ? '[LB+RB] READY'
                      : '[V] READY'
                    : `${hud.ability.charge}%`}
              </span>
            </div>
            <div className="w-full h-1.5 bg-zinc-800 mt-1 overflow-hidden">
              <div
                className="h-full transition-all duration-100"
                style={{
                  width: `${hud.ability.activeRemainingSec > 0 ? 100 : hud.ability.charge}%`,
                  backgroundColor: hud.ability.accentHex,
                }}
              />
            </div>
          </button>
        )}

        <div className="w-full px-3.5 py-2.5 bg-zinc-950/90 border border-zinc-700/80 space-y-2">
          <div className="flex items-center justify-between font-mono text-[11px] uppercase tracking-wider">
            <span className="text-zinc-300">{hud.operatorName}</span>
            <span
              className={
                hud.isSliding
                  ? 'text-amber-400 font-bold'
                  : hud.isInspecting
                    ? 'text-sky-400 font-bold'
                    : 'text-zinc-500'
              }
            >
              {stanceLabel}
            </span>
          </div>

          <div className="space-y-0.5">
            <div className="flex items-center justify-between font-mono text-[11px]">
              <span className="text-sky-400">ARMOR</span>
              <div
                className="flex items-center gap-1.5 pointer-events-auto"
                data-ui-interactive="true"
              >
                <button
                  type="button"
                  onClick={onTriggerArmorPlate}
                  data-testid="hud-plate-btn"
                  title="Insert Ballistic Armor Plate (H)"
                  className={`px-1.5 py-0.5 border text-[9px] font-bold uppercase cursor-pointer ${
                    (hud.armorPlates ?? 0) > 0 && hud.armor < hud.maxArmor
                      ? 'bg-sky-500 text-zinc-950 border-sky-300'
                      : 'bg-zinc-900 border-zinc-700 text-sky-300 hover:bg-zinc-800'
                  }`}
                >
                  [H] PLATE ×{hud.armorPlates ?? 0}
                </button>
                {(hud.selfReviveKits ?? 0) > 0 && (
                  <span
                    className="px-1 py-0.5 bg-emerald-950/80 border border-emerald-500/60 text-emerald-300 text-[9px] font-bold"
                    title="Auto / Hold-E Self-Revive Kit"
                  >
                    REV ×{hud.selfReviveKits}
                  </span>
                )}
                <span className="text-sky-300 font-bold">{hud.armor}</span>
              </div>
            </div>
            <div className="w-full h-1.5 bg-zinc-800">
              <div
                className="h-full bg-sky-400 transition-all duration-75"
                style={{ width: `${armorPct}%` }}
              />
            </div>
          </div>

          <div className="space-y-0.5">
            <div className="flex justify-between font-mono text-xs">
              <span className={isLowHp ? 'text-red-400 font-bold' : 'text-zinc-300'}>HEALTH</span>
              <span className={`font-bold ${isLowHp ? 'text-red-400' : 'text-zinc-100'}`}>
                {hud.health} / {hud.maxHealth}
              </span>
            </div>
            <div className="w-full h-2.5 bg-zinc-800">
              <div
                className={`h-full transition-all duration-75 ${isLowHp ? 'bg-red-500' : 'bg-emerald-500'}`}
                style={{ width: `${hpPct}%` }}
              />
            </div>
          </div>

          {hud.jetpack && (
            <div className="space-y-0.5" data-testid="hud-jetpack-bar">
              <div className="flex justify-between font-mono text-[9px] uppercase tracking-wider">
                <span className={hud.jetpack.active ? 'text-amber-300 font-bold' : 'text-zinc-400'}>
                  {hud.jetpack.wallRunning ? 'WALL-RUN GLIDE' : 'JETPACK [HOLD SPACE]'}
                </span>
                <span className="text-amber-300 font-bold">{hud.jetpack.fuelPct}%</span>
              </div>
              <div className="w-full h-1 bg-zinc-800">
                <div
                  className="h-full bg-amber-400 transition-all duration-75"
                  style={{ width: `${Math.max(0, Math.min(100, hud.jetpack.fuelPct))}%` }}
                />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Desktop Bottom-Right: Scorestreaks + Gadgets + Loadout + Weapon & Ammo */}
      <div className="absolute bottom-4 right-4 flex flex-col items-end gap-1.5">
        {hud.scorestreaks && (
          <div
            className="flex items-center gap-1 font-mono text-[10px] pointer-events-auto"
            data-testid="hud-scorestreaks"
            data-ui-interactive="true"
          >
            <span className="px-1.5 py-1 bg-zinc-950/90 border border-zinc-800 text-zinc-400">
              STRK {hud.scorestreaks.streakKills}
            </span>
            <button
              type="button"
              onClick={() => onTriggerScorestreak('emp')}
              data-testid="hud-streak-emp-btn"
              title="3-Kill Scorestreak: Tactical EMP Pulse [8]"
              className={`px-1.5 py-1 border cursor-pointer ${
                hud.scorestreaks.empReady
                  ? 'bg-sky-500 text-zinc-950 border-sky-300 font-bold'
                  : 'bg-zinc-950/80 border-zinc-800 text-zinc-500'
              }`}
            >
              [8] EMP
            </button>
            <button
              type="button"
              onClick={() => onTriggerScorestreak('supply_drop')}
              data-testid="hud-streak-drop-btn"
              title="5-Kill Scorestreak: Parachute Supply Drop [9]"
              className={`px-1.5 py-1 border cursor-pointer ${
                hud.scorestreaks.supplyDropReady
                  ? 'bg-amber-500 text-zinc-950 border-amber-300 font-bold'
                  : 'bg-zinc-950/80 border-zinc-800 text-zinc-500'
              }`}
            >
              [9] DROP
            </button>
            <button
              type="button"
              onClick={() => onTriggerScorestreak('airstrike')}
              data-testid="hud-streak-strike-btn"
              title="7-Kill Scorestreak: Precision Carpet Airstrike [0]"
              className={`px-1.5 py-1 border cursor-pointer ${
                hud.scorestreaks.airstrikeReady
                  ? 'bg-red-500 text-zinc-950 border-red-300 font-bold'
                  : 'bg-zinc-950/80 border-zinc-800 text-zinc-500'
              }`}
            >
              [0] STRIKE
            </button>
          </div>
        )}

        <div
          className="flex items-center gap-1 font-mono text-[10px] pointer-events-auto"
          data-testid="hud-gadgets"
          data-ui-interactive="true"
        >
          {GADGETS_CATALOG.map((g, idx) => {
            const count = hud.gadgetCounts[g.id] ?? 0;
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => onUseGadget(idx)}
                disabled={count <= 0}
                className={`px-2 py-1 border cursor-pointer ${
                  count > 0
                    ? 'bg-zinc-950/92 hover:bg-zinc-800 border-sky-500/70 text-sky-300'
                    : 'bg-zinc-950/75 border-zinc-800 text-zinc-600 cursor-default'
                }`}
              >
                [{g.hotkey}] {g.name.split(' ')[0]} ×{count}
              </button>
            );
          })}
        </div>

        {hud.modeId !== 'gun_game' && (
          <div
            className="flex items-center gap-1 font-mono text-[10px] pointer-events-auto"
            data-ui-interactive="true"
          >
            {hud.loadoutNames.map((name, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => onSelectWeaponSlot(idx)}
                className={`px-2 py-1 border cursor-pointer ${
                  idx === hud.activeSlot
                    ? 'bg-amber-500 text-zinc-950 border-amber-400 font-bold'
                    : 'bg-zinc-950/85 hover:bg-zinc-800 text-zinc-400 border-zinc-800'
                }`}
              >
                [{idx + 1}] {name.split(' ')[0]}
              </button>
            ))}
          </div>
        )}

        <div className="px-4 py-2.5 bg-zinc-950/90 border border-zinc-700/80 flex items-center gap-4">
          <div className="text-right">
            <div className="font-mono text-[10px] uppercase tracking-wider text-zinc-400">
              {hud.gamepadConnected
                ? `[LB] ${throwableDef.name} · [D-Left] Cycle`
                : `[G] ${throwableDef.name} · [T] Cycle`}
            </div>
            <div className="font-mono text-sm font-bold text-amber-400">×{throwableCount}</div>
          </div>

          <div className="w-px h-9 bg-zinc-800" />

          <div className="text-right">
            <div className="flex items-center justify-end gap-1.5 font-mono text-[11px] uppercase tracking-wider text-zinc-300">
              <span>{hud.weaponName}</span>
              {hud.overclock && hud.overclock.tier > 0 && (
                <span
                  className="px-1.5 py-0.5 bg-zinc-900 border text-[9px] font-bold uppercase"
                  style={{
                    borderColor: hud.overclock.accentHex,
                    color: hud.overclock.accentHex,
                  }}
                  data-testid="hud-overclock-badge"
                >
                  {hud.overclock.label}
                </span>
              )}
              {hud.zoomLevels.length > 1 && (
                <span className="px-1 bg-zinc-900 border border-zinc-700 text-[9px] text-amber-400">
                  {hud.zoomFovMult.toFixed(1)}x
                </span>
              )}
            </div>
            <div className="flex items-baseline justify-end gap-1.5 font-mono leading-none mt-0.5">
              <span className={`text-2xl font-bold ${isLowAmmo ? 'text-red-400' : 'text-zinc-50'}`}>
                {hud.ammoInMag}
              </span>
              <span className="text-sm text-zinc-500">/ {hud.reserveAmmo}</span>
            </div>
            <div className="font-mono text-[9px] uppercase tracking-wider text-zinc-500 mt-0.5">
              {hud.autoBuyAmmo ? (
                <span className="text-emerald-400">AUTO-AMMO ON (${hud.ammoPackPrice})</span>
              ) : hud.gamepadConnected ? (
                <span>[D-Right] Buy Ammo ${hud.ammoPackPrice} · [Y] Swap</span>
              ) : (
                <span>[U] Buy Ammo ${hud.ammoPackPrice}</span>
              )}
            </div>
          </div>
        </div>
      </div>
    </>
  );
}
