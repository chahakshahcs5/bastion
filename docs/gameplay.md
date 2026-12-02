# BASTION Gameplay & Systems Guide

A player and developer reference covering BASTION's game modes, worlds, arsenal, operators, enemies, progression, and controls.

---

## 1. Game Modes (13 Modes)

Defined in [`apps/web/src/data/GameModes.ts`](../apps/web/src/data/GameModes.ts):

| Mode ID         | Name                        | Objective / Rules                                                                                                                    |
| --------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `elimination`   | **Elimination**             | Clear all hostile targets across the sector to advance through 10 campaign tiers.                                                    |
| `survival`      | **Wave Survival**           | Endure 5 escalating hostile squads with armory buy intermissions between waves.                                                      |
| `gauntlet`      | **Gauntlet (Roguelike)**    | Endless escalating waves. Draft 1 of 3 stackable upgrade cards after every cleared wave.                                             |
| `escort`        | **Escort Payload**          | Stay beside the armored APC convoy to drive it through ambushes to 100% extraction.                                                  |
| `koth`          | **King of the Hill**        | Capture and hold the command zone as it rotates every 30s. First to 100 points wins.                                                 |
| `infected`      | **Infected Horde**          | Survive relentless melee-infected swarms, repair breached barricades (`E`), and roll the Mystery Weapon Box (`$250 CR`).             |
| `time_attack`   | **Time Attack**             | 90-second blitz where each kill adds `+4s`. Reach the elimination quota before time expires.                                         |
| `gun_game`      | **Gun Game**                | Auto-advance through a curated 10-weapon escalation ladder every 2 kills.                                                            |
| `domination`    | **Domination**              | Capture and hold tactical zones A, B, and C to reach 100 control points first.                                                       |
| `defusal`       | **Bomb Defusal**            | Breach enemy defenses and hold `E` at the armed terminal before the 75s timer expires.                                               |
| `extraction`    | **Extraction Raid**         | Secure 3 glowing Intel Crates (`+$300/crate`), then hold the green Flare Zone for 6s to extract.                                     |
| `last_standing` | **Last Operative Standing** | Deploy with a sidearm, scavenge tiered weapon loot crates, and outlast rival operatives inside a shrinking plasma storm ring.        |
| `boss_raid`     | **Colossus Boss Raid**      | 3-phase raid: shatter 3 Shield Generators, plant C4 to breach the Vault Blast Door, then destroy the Colossus Boss & aerial gunship. |

Plus **Arena Forge** (custom 16×16 grid sandbox editor with biome selection) and **Live Multiplayer Ops** (WebSocket **Co-op Squad** & **PvP Skirmish** rooms up to 8 players).

---

## 2. Arenas, Biomes & Weather (8 Worlds · 8 Weathers · 10 Tiers)

Defined in [`apps/web/src/data/WorldsCatalog.ts`](../apps/web/src/data/WorldsCatalog.ts) and [`apps/web/src/data/OperatorAbilities.ts`](../apps/web/src/data/OperatorAbilities.ts):

| World ID            | Arena Name             | Biome Boss                             | Dynamic Biome Hazard                        |
| ------------------- | ---------------------- | -------------------------------------- | ------------------------------------------- |
| `bastion_courtyard` | **Desert Bastion**     | Dune Behemoth (Siege Walker)           | Desert Sandstorm (reduced visibility)       |
| `obsidian_foundry`  | **Obsidian Foundry**   | Magma Titan-X (Volcanic Juggernaut)    | Magma Surge (center floor hazard)           |
| `frostbite_outpost` | **Frostbite Outpost**  | Cryo-Walker Mk.IV (Glacier Automaton)  | Arctic Whiteout (high winds & chill)        |
| `neon_citadel`      | **Neon Citadel**       | Cyber-Warden Prime (Apex Enforcer)     | Grid EMP Surge (disrupts hostile drones)    |
| `neon_dockyard`     | **Harbor Dockyard**    | Ironclad Dreadnought (Harbor Exo-Mech) | Harbor EMP Squall (shocks turrets & drones) |
| `verdant_ruins`     | **Verdant Sanctuary**  | Apex Xeno-Hydra (Bio-Stalker Alpha)    | Toxic Spore Bloom (low center basin hazard) |
| `orbital_deck`      | **Aegis Orbital Deck** | Orbital Valkyrie (Assault Gunship)     | Gravity Failure (low-gravity boost jumps)   |
| `target_range`      | **Woodland Range**     | Range Titan-X (Test Automaton)         | — (proving ground with live DPS telemetry)  |

Every biome boss features **3 destructible armor weakpoints** (e.g., left/right pauldrons or thrusters + central core) before exposing full core damage.

**Selectable Weather Presets (8)**: `clear`, `sandstorm`, `blizzard`, `embers`, `night`, `rain`, `toxic_fog`, `eclipse`.

**Campaign Difficulty Tiers (10)**: Levels 1–10 scale enemy HP (`1.0x` to `2.0x`), enemy damage, squad size, credit bonuses, and gravity (low-G on Levels 7 and 10).

---

## 3. Arsenal & Gunsmith (34 Weapons · 8 Throwables · 4 Gadgets)

### Weapon Classes (34 Weapons)

- **Assault Rifles (7)**: `M41 Carbine`, `AK-74 Raider`, `MK17 Heavy`, `F22 Pulse`, `AS-9 Whisper`, `XM-8 Hybrid`, `VX-9 Pulse Carbine`
- **SMGs (5)**: `MP-9 Viper`, `KR-45 Vector`, `P-90 Bastion`, `UMP-45 Enforcer`, `MP-7 Spec-Ops`
- **Shotguns (4)**: `M870 Breacher`, `S-12 Combat`, `DB-2 Havoc`, `AA-12 Cyclone`
- **Marksman & Sniper Rifles (6)**: `MK14 Marksman`, `M24 Recon`, `VSS-10 Phantom`, `AWM Titan .338`, `MK-9 Gauss Railgun`, `M107 .50 AMR`
- **LMGs & Heavy Specials (5)**: `M249 Sawback`, `RPK-16 Anvil`, `M134 Vulcan Rotary`, `Hydra Lock-On Launcher` (homing), `Helios Plasma Cutter` (thermal beam)
- **Sidearms & Melee/Shield (7)**: `P220 Tactical`, `G18 Tempest`, `Hawk .50`, `Python .357`, `MK23 SOCOM`, `Aegis Riot Shield` (frontal block), `Ronin Cyber Katana` (melee)

### Gunsmith Attachments & Camos

Customize any weapon across 5 slots in [`apps/web/src/data/AttachmentsCatalog.ts`](../apps/web/src/data/AttachmentsCatalog.ts):

- **Optics (8)**: Factory, Tactical Irons, EOTech Holo, ACOG (`1.5x/2.4x`), Hybrid (`1.5x/3.0x`), Longshot (`3.5x/6x`), Variable (`3x/6x/10x`), Thermal IR (`2x/4.5x`)
- **Muzzles (3)**: Standard Brake, Tactical Suppressor (`-15%` recoil, silenced), Heavy Compensator (`-28%` recoil)
- **Magazines (3)**: Standard, Extended (`+35%` capacity), Quickdraw (`+26%` reload speed)
- **Underbarrel Rails (3)**: Clean Rail, Red Laser Sight (`-35%` hip spread), Angled Foregrip (`-22%` recoil)
- **Camos (13)**: Credit & kill-mastery finishes including `Cobalt Mastery` (5 kills), `Damascus Steel PBR` (8 kills), `Obsidian Gold` (10 kills), `24K Gold Blueprint` (15 kills), and `Obsidian Pulse` (30 kills).

### Throwables (8) & Gadgets (4)

- **Throwables**: `M67 Frag`, `M84 Flashbang`, `M18 Smoke`, `TH3 Thermite`, `LN2 Cryo Cell`, `M85 Cluster Frag`, `E-9 EMP Disruptor`, `RS-4 Recon Dart`.
- **Deployable Gadgets**: `Auto-Turret` (`4`), `Recon UAV` (`5`), `Claymore Mine` (`6`), `Orbital Strike` (`7`).
- **Kill Scorestreaks**: Unlock at **3 kills** (EMP), **5 kills** (Supply Drop), and **7 kills** (Airstrike) via `8`, `9`, `0`.

---

## 4. Playable Operators & Active Ultimates (9 Operators)

Defined in [`apps/web/src/data/PlayerModels.ts`](../apps/web/src/data/PlayerModels.ts) and [`apps/web/src/data/OperatorAbilities.ts`](../apps/web/src/data/OperatorAbilities.ts):

| Operator     | Role               | Active Ultimate (`X`)                                             | Passive Combat Profile                            |
| ------------ | ------------------ | ----------------------------------------------------------------- | ------------------------------------------------- |
| **Vanguard** | Assault Specialist | **Tactical Overdrive** (`+35%` move/fire speed & ammo top-up, 7s) | 100 HP / 50 Armor · Balanced handling             |
| **Specter**  | Recon Flanker      | **Recon Pulse** (Wallhack threat scan + speed burst, 8s)          | 95 HP / 45 Armor · `+14%` speed, `+8%` reload     |
| **Aegis**    | Heavy Breacher     | **Aegis Barrier** (Energy shield + `+50` Armor, 10s)              | 125 HP / 100 Armor · Reinforced exo-plating       |
| **Striker**  | Mercenary Tech     | **Smart Barrage** (Micro-missiles on up to 4 hostiles)            | 100 HP / 60 Armor · `+18%` reload, `+25%` credits |
| **Wraith**   | Arctic Marksman    | **Cryo Focus** (Slow-mo + `1.5x` precision damage, 6s)            | 100 HP / 65 Armor · `+20%` headshot multiplier    |
| **Ghost**    | Covert Infiltrator | **Optical Cloak** (Stealth camouflage + `+45%` stealth dmg, 7s)   | 95 HP / 55 Armor · `+16%` speed, `+15%` headshot  |
| **Pyro**     | Demolitions Expert | **Incendiary Dash** (Thermal surge scorching hostiles within 7m)  | 115 HP / 85 Armor · `+15%` credits                |
| **Valkyrie** | Combat Medic       | **Nano-Heal Pulse** (`+65` HP & `+40` Armor + regen aura, 6s)     | 110 HP / 65 Armor · `+3.5 HP/s` continuous regen  |
| **Ronin**    | Cyber Blade Runner | **Blade Rush** (Bullet-time cyber slash within 6.5m)              | 105 HP / 75 Armor · `+20%` speed, `+22%` reload   |

---

## 5. Enemy Archetypes (10 Breeds)

Defined in [`apps/web/src/data/EnemyCatalog.ts`](../apps/web/src/data/EnemyCatalog.ts) and driven by the deterministic FSM in [`apps/web/src/enemy/EnemyFSM.ts`](../apps/web/src/enemy/EnemyFSM.ts):

- `trooper` (Vanguard Trooper), `rusher` (Breacher), `marksman` (Overwatch Marksman), `heavy` (Iron Juggernaut), `drone` (Hover Recon Drone), `medic` (Field Specialist), `cryo` (Cryo Specialist), `pyro` (Pyro Incinerator), `stalker` (Phantom Stalker), and `striker_drone` (Striker Gunship).
- Enemies track stealth suspicion cones (`PATROL` -> `ALERT` -> `CHASE` -> `WINDUP` -> `ATTACK` / `STRAFE`), use attack tokens so squads telegraph shots cleanly, and respond to flashbangs/EMP stuns and smoke line-of-sight occlusion.

---

## 6. Perks, Mutators, Career & Prestige

- **Perks (Equip up to 2)**: `Fast Regen`, `Scavenger`, `Flak Jacket`, `Dead Silence`, `Sleight Reload`, `Bounty Hunter`.
- **Match Mutators (Reward Stacking)**: `Headshots Only` (`+50%`), `Low Gravity` (`+25%`), `One-Hit Tactical` (`+60%`), `Fog of War` (`+35%`), `Boss Rush` (`+75%`).
- **Gauntlet Cards (10 stackable cards)**: `Vampire Siphon`, `Ricochet Rounds`, `Chain Lightning`, `Thruster Double Jump`, `Explosive Reloads`, `Cryo Rounds`, `Titan Plating`, `Overclocked Mag`, `Executioner Crits`, `Scavenger Surge`.
- **Career & Prestige**: 9 Career Ranks (`Recruit` to `Vanguard Legend` at `12,500 XP`), Prestige Ranks (`+15%` permanent Credits & XP per Prestige), Daily & Weekly Contracts, 10 Achievements, IndexedDB local storage, and optional PostgreSQL cloud sync + Global Leaderboard.

---

## 7. Controls Reference

### Keyboard & Mouse (Default Bindings)

| Action                               | Default Key                | Action                     | Default Key                  |
| ------------------------------------ | -------------------------- | -------------------------- | ---------------------------- |
| Move                                 | `W` `A` `S` `D` / Arrows   | Fire / ADS                 | `Left Click` / `Right Click` |
| Sprint                               | `Shift`                    | Crouch / Slide             | `C` / `Ctrl`                 |
| Jump / Jetpack / Wall-Run            | `Space`                    | Reload                     | `R`                          |
| Quick Melee / Rear Takedown          | `F`                        | Interact / Defuse / Repair | `E`                          |
| Throw / Cycle Tactical               | `G` / `T`                  | Cycle Scope Zoom           | `Q`                          |
| Peek / Lean Left & Right             | `Z` / `X`                  | Operator Ultimate Ability  | `V`                          |
| Switch Weapon Slots                  | `1` `2` `3` / Wheel        | Deploy Gadgets (1–4)       | `4` `5` `6` `7`              |
| Scorestreaks (EMP / Supply / Strike) | `8` `9` `0`                | Armor Plate / Grapple      | `H` / `J` (`Left Alt`)       |
| FPV Recon Drone / Tactical Ping      | `Y` / `O` (`Middle Click`) | Cycle Squad AI Order       | `K`                          |
| Alt-Fire / A-Wall / Breach C4        | `;` / `,` / `.`            | Night Vision / Flashlight  | `N` / `L`                    |
| Quick Buy Ammo / Open Armory         | `U` / `B`                  | Toggle FPS/TPS Camera      | `\`                          |
| Inspect Weapon / Mute / Pause        | `I` / `M` / `P` (`Esc`)    | Debug Performance HUD      | `F3` / `` ` ``               |

### Gamepad & Mobile Touch

- **Gamepad Presets**: `Default`, `Tactical`, and `Bumper Jumper`, plus custom button/axis remapping, radial deadzone tuning, and full menu navigation.
- **Mobile & PWA**: Auto-detecting multi-touch controls with drag-and-drop HUD layout customizer, optional gyro aim (`off` / `ads` / `always`), landscape orientation prompt, and offline PWA caching.
