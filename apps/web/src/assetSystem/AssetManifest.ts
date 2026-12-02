import type {
  EnemyArchetype,
  PickupType,
  ThrowableType,
  WeaponCategory,
  WeaponDefinition,
  WorldLayoutStyle,
} from '../types/game';

/**
 * Strongly-typed manifest of 170+ real open-source (CC0 / MIT / BSD-3-Clause)
 * local game assets stored under /public/assets/.
 * Zero external runtime URLs — 100% local & PWA offline-cacheable.
 */
export const ASSET_MANIFEST = {
  characters: {
    // Core rigged humanoids & synths
    soldier: '/assets/models/characters/soldier.glb',
    xbot: '/assets/models/characters/xbot.glb',
    tacticalGunner: '/assets/models/characters/tactical_gunner.glb',
    cyberRunner: '/assets/models/characters/cyber_runner.glb',
    knightCyber: '/assets/models/characters/knight_cyber.glb',
    // Distinct Bio-Astronaut species breeds
    astroPanda: '/assets/models/characters/astro_panda.glb',
    astroFrog: '/assets/models/characters/astro_frog.glb',
    astroBee: '/assets/models/characters/astro_bee.glb',
    astroFlamingo: '/assets/models/characters/astro_flamingo.glb',
    // Armored Mech breeds
    mechStan: '/assets/models/characters/mech_stan.glb',
    mechMike: '/assets/models/characters/mech_mike.glb',
    mechLeela: '/assets/models/characters/mech_leela.glb',
    mechGeorge: '/assets/models/characters/mech_george.glb',
    mechPanda: '/assets/models/characters/mech_panda.glb',
    mechFrog: '/assets/models/characters/mech_frog.glb',
    // Cyberpunk Droid & Alien Xeno enemy breeds
    cyberBiped: '/assets/models/characters/cyber_biped.glb',
    cyberHeavy: '/assets/models/characters/cyber_heavy.glb',
    cyberDrone: '/assets/models/characters/cyber_drone.glb',
    alienSmall: '/assets/models/characters/alien_small.glb',
    alienStalker: '/assets/models/characters/alien_stalker.glb',
    spaceGunship: '/assets/models/characters/space_gunship.glb',
    // Legacy & Boss breeds
    enemyHeavy: '/assets/models/characters/enemy_heavy.glb',
    enemyDrone: '/assets/models/characters/enemy_drone.glb',
    mechBoss: '/assets/models/characters/mech_boss.glb',
    robotBoss: '/assets/models/characters/robot_boss.glb',
  },
  weapons: {
    // Assault & Battle Rifles
    ar1: '/assets/models/weapons/ar_1.glb',
    ar2: '/assets/models/weapons/ar_2.glb',
    qAr1: '/assets/models/weapons/q_ar_1.glb',
    qAr2: '/assets/models/weapons/q_ar_2.glb',
    qAr3: '/assets/models/weapons/q_ar_3.glb',
    qAr4: '/assets/models/weapons/q_ar_4.glb',
    qAr5: '/assets/models/weapons/q_ar_5.glb',
    qAr6: '/assets/models/weapons/q_ar_6.glb',
    machinegun: '/assets/models/weapons/machinegun.glb',
    // LMGs & Heavy Launchers
    lmg: '/assets/models/weapons/lmg.glb',
    qLauncher1: '/assets/models/weapons/q_launcher_1.glb',
    qLauncher2: '/assets/models/weapons/q_launcher_2.glb',
    // SMGs & PDWs
    smg: '/assets/models/weapons/smg.glb',
    smgSilenced: '/assets/models/weapons/smg_silenced.glb',
    qSmg1: '/assets/models/weapons/q_smg_1.glb',
    qSmg2: '/assets/models/weapons/q_smg_2.glb',
    // Shotguns (pump, tactical, sawed-off double-barrel, automatic)
    shotgun: '/assets/models/weapons/shotgun.glb',
    survShotgun1: '/assets/models/weapons/surv_shotgun_1.glb',
    survShotgun2: '/assets/models/weapons/surv_shotgun_2.glb',
    survShotgunSawed: '/assets/models/weapons/surv_shotgun_sawed.glb',
    // Snipers, DMRs & Railguns
    sniper: '/assets/models/weapons/sniper.glb',
    qSniper1: '/assets/models/weapons/q_sniper_1.glb',
    qSniper2: '/assets/models/weapons/q_sniper_2.glb',
    qSniper3: '/assets/models/weapons/q_sniper_3.glb',
    qCrossbow1: '/assets/models/weapons/q_crossbow_1.glb',
    // Sidearms, Pistols & Revolvers
    pistol: '/assets/models/weapons/pistol.glb',
    pistolSilenced: '/assets/models/weapons/pistol_silenced.glb',
    qPistol1: '/assets/models/weapons/q_pistol_1.glb',
    qPistol2: '/assets/models/weapons/q_pistol_2.glb',
    qPistol3: '/assets/models/weapons/q_pistol_3.glb',
    survPistol1: '/assets/models/weapons/surv_pistol_1.glb',
    survPistol2: '/assets/models/weapons/surv_pistol_2.glb',
    survRevolver1: '/assets/models/weapons/surv_revolver_1.glb',
    survRevolver2: '/assets/models/weapons/surv_revolver_2.glb',
    // Melee & Tactical Special Weapons
    knife: '/assets/models/weapons/knife.glb',
    riotShield: '/assets/models/weapons/riot_shield.glb',
    katanaBlade: '/assets/models/weapons/katana_blade.glb',
    tacticalTomahawk: '/assets/models/weapons/tactical_tomahawk.glb',
    homingLauncher: '/assets/models/weapons/homing_launcher.glb',
    plasmaCutter: '/assets/models/weapons/plasma_cutter.glb',
  },
  attachments: {
    scopeLarge: '/assets/models/attachments/scope_large.glb',
    scopeSmall: '/assets/models/attachments/scope_small.glb',
    silencer: '/assets/models/attachments/silencer.glb',
    clipLarge: '/assets/models/attachments/clip_large.glb',
    bulletCasing: '/assets/models/attachments/bullet_casing.glb',
    bulletShell: '/assets/models/attachments/bullet_shell.glb',
    bulletSniper: '/assets/models/attachments/bullet_sniper.glb',
  },
  throwables: {
    frag: '/assets/models/throwables/grenade_frag.glb',
    flash: '/assets/models/throwables/grenade_flash.glb',
    smoke: '/assets/models/throwables/grenade_smoke.glb',
    scifi: '/assets/models/throwables/grenade_scifi.glb',
    thermite: '/assets/models/throwables/grenade_thermite.glb',
    cryo: '/assets/models/throwables/grenade_cryo.glb',
    emp: '/assets/models/throwables/grenade_emp.glb',
    cluster: '/assets/models/throwables/grenade_cluster.glb',
    sensor: '/assets/models/throwables/mine_sensor.glb',
  },
  pickups: {
    medkit: '/assets/models/pickups/medkit.glb',
    armorVest: '/assets/models/pickups/armor_vest.glb',
    armorTank: '/assets/models/pickups/armor_tank.glb',
    ammoCrate: '/assets/models/pickups/ammo_crate.glb',
    lootbox: '/assets/models/pickups/lootbox.glb',
    battery: '/assets/models/pickups/battery.glb',
    stimPack: '/assets/models/pickups/stim_pack.glb',
    intelBoard: '/assets/models/pickups/intel_board.glb',
  },
  gadgets: {
    turret: '/assets/models/gadgets/turret.glb',
    claymore: '/assets/models/gadgets/claymore.glb',
    sensorAntenna: '/assets/models/gadgets/sensor_antenna.glb',
    droneFpv: '/assets/models/gadgets/drone_fpv.glb',
    flakTurret: '/assets/models/gadgets/flak_turret.glb',
  },
  props: {
    // Core tactical props
    barrelRed: '/assets/models/props/barrel_red.glb',
    propaneTank: '/assets/models/props/propane_tank.glb',
    barrier: '/assets/models/props/barrier.glb',
    computerConsole: '/assets/models/props/computer_console.glb',
    container: '/assets/models/props/container.glb',
    crateWood: '/assets/models/props/crate_wood.glb',
    radarAntenna: '/assets/models/props/radar_antenna.glb',
    rockA: '/assets/models/props/rock_a.glb',
    rockB: '/assets/models/props/rock_b.glb',
    tankApc: '/assets/models/props/tank_apc.glb',
    // Tactical Expansion & Interactive Arena Props
    overclockBench: '/assets/models/props/overclock_bench.glb',
    supplyCrate: '/assets/models/props/supply_crate.glb',
    floodlightTower: '/assets/models/props/floodlight_tower.glb',
    dropshipGunship: '/assets/models/props/dropship_gunship.glb',
    reconBuggy: '/assets/models/props/recon_buggy.glb',
    breachDoor: '/assets/models/props/breach_door.glb',
    holoBillboard: '/assets/models/props/holo_billboard.glb',
    ancientObelisk: '/assets/models/props/ancient_obelisk.glb',
    crateStack: '/assets/models/props/crate_stack.glb',
    fuelCanister: '/assets/models/props/fuel_canister.glb',
    bountyUplink: '/assets/models/props/bounty_uplink.glb',
    shieldGenerator: '/assets/models/props/shield_generator.glb',
    // Desert & Military Base props
    tankDesert: '/assets/models/props/tank_desert.glb',
    tankHeavy: '/assets/models/props/tank_heavy.glb',
    cactus: '/assets/models/props/cactus.glb',
    palmTree: '/assets/models/props/palm_tree.glb',
    deadTree: '/assets/models/props/dead_tree.glb',
    tentCamp: '/assets/models/props/tent_camp.glb',
    // Arctic / Alpine props
    pineSnow1: '/assets/models/props/pine_snow_1.glb',
    pineSnow2: '/assets/models/props/pine_snow_2.glb',
    geodesicDome: '/assets/models/props/geodesic_dome.glb',
    snowRover: '/assets/models/props/snow_rover.glb',
    // Jungle / Ancient Ruins props
    pineGreen: '/assets/models/props/pine_green.glb',
    jungleTree1: '/assets/models/props/jungle_tree_1.glb',
    jungleTree2: '/assets/models/props/jungle_tree_2.glb',
    bushLush: '/assets/models/props/bush_lush.glb',
    ruinArch: '/assets/models/props/ruin_arch.glb',
    ruinColumn: '/assets/models/props/ruin_column.glb',
    ruinStatue: '/assets/models/props/ruin_statue.glb',
    ruinTorch: '/assets/models/props/ruin_torch.glb',
    // Volcanic Foundry & Cyberpunk City props
    lavaSpire: '/assets/models/props/lava_spire.glb',
    cyberPipe: '/assets/models/props/cyber_pipe.glb',
    cyberTank: '/assets/models/props/cyber_tank.glb',
    cyberTurret: '/assets/models/props/cyber_turret.glb',
    cyberSign1: '/assets/models/props/cyber_sign_1.glb',
    cyberSign2: '/assets/models/props/cyber_sign_2.glb',
    cyberAc: '/assets/models/props/cyber_ac.glb',
    cyberAntenna: '/assets/models/props/cyber_antenna.glb',
    cityTower1: '/assets/models/props/city_tower_1.glb',
    cityTower2: '/assets/models/props/city_tower_2.glb',
    // Harbor / Coastal Port props
    cargoShip: '/assets/models/props/cargo_ship.glb',
    harborBoat: '/assets/models/props/harbor_boat.glb',
    // Deep-Space Orbital Hangar props
    starfighter1: '/assets/models/props/starfighter_1.glb',
    starfighter2: '/assets/models/props/starfighter_2.glb',
    spacePlanet1: '/assets/models/props/space_planet_1.glb',
    spacePlanet2: '/assets/models/props/space_planet_2.glb',
    solarArray: '/assets/models/props/solar_array.glb',
    scifiColumn: '/assets/models/props/scifi_column.glb',
    // Target Range props
    rangeWatchtower: '/assets/models/props/range_watchtower.glb',
    rangeTarget: '/assets/models/props/range_target.glb',
  },
  skyboxes: {
    desert: '/assets/textures/skyboxes/sky_desert.jpg',
    cyber: '/assets/textures/skyboxes/sky_cyber.jpg',
    arctic: '/assets/textures/skyboxes/sky_arctic.jpg',
    volcanic: '/assets/textures/skyboxes/sky_volcanic.jpg',
    orbital: '/assets/textures/skyboxes/sky_cyber.jpg',
  },
  camos: {
    carbon: '/assets/textures/camos/camo_carbon.jpg',
    damascus: '/assets/textures/camos/camo_damascus.jpg',
    tactical: '/assets/textures/camos/camo_tactical.jpg',
    desert: '/assets/textures/camos/camo_desert.jpg',
  },
  pbrTextures: {
    concreteDiff: '/assets/textures/pbr/concrete_diff.jpg',
    concreteNor: '/assets/textures/pbr/concrete_nor.jpg',
    concreteRough: '/assets/textures/pbr/concrete_rough.jpg',
    metalDiff: '/assets/textures/pbr/metal_diff.jpg',
    metalNor: '/assets/textures/pbr/metal_nor.jpg',
    metalRough: '/assets/textures/pbr/metal_rough.jpg',
    asphaltDiff: '/assets/textures/pbr/asphalt_diff.jpg',
    asphaltNor: '/assets/textures/pbr/asphalt_nor.jpg',
    asphaltRough: '/assets/textures/pbr/asphalt_rough.jpg',
    rockDiff: '/assets/textures/pbr/rock_diff.jpg',
    rockNor: '/assets/textures/pbr/rock_nor.jpg',
    rockRough: '/assets/textures/pbr/rock_rough.jpg',
    snowDiff: '/assets/textures/pbr/snow_diff.jpg',
    snowNor: '/assets/textures/pbr/snow_nor.jpg',
    snowRough: '/assets/textures/pbr/snow_rough.jpg',
    woodDiff: '/assets/textures/pbr/wood_diff.jpg',
    woodNor: '/assets/textures/pbr/wood_nor.jpg',
    woodRough: '/assets/textures/pbr/wood_rough.jpg',
    // Poly Haven 1K PBR sets for distinct world biomes (diffuse + normal + roughness)
    sandDiff: '/assets/textures/pbr/sand_diff.jpg',
    sandNor: '/assets/textures/pbr/sand_nor.jpg',
    sandRough: '/assets/textures/pbr/sand_rough.jpg',
    grassDiff: '/assets/textures/pbr/grass_diff.jpg',
    grassNor: '/assets/textures/pbr/grass_nor.jpg',
    grassRough: '/assets/textures/pbr/grass_rough.jpg',
    mossStoneDiff: '/assets/textures/pbr/moss_stone_diff.jpg',
    mossStoneNor: '/assets/textures/pbr/moss_stone_nor.jpg',
    mossStoneRough: '/assets/textures/pbr/moss_stone_rough.jpg',
    volcanicDiff: '/assets/textures/pbr/volcanic_diff.jpg',
    volcanicNor: '/assets/textures/pbr/volcanic_nor.jpg',
    volcanicRough: '/assets/textures/pbr/volcanic_rough.jpg',
    rustDiff: '/assets/textures/pbr/rust_diff.jpg',
    rustNor: '/assets/textures/pbr/rust_nor.jpg',
    rustRough: '/assets/textures/pbr/rust_rough.jpg',
    scifiPlateDiff: '/assets/textures/pbr/scifi_plate_diff.jpg',
    scifiPlateNor: '/assets/textures/pbr/scifi_plate_nor.jpg',
    scifiPlateRough: '/assets/textures/pbr/scifi_plate_rough.jpg',
    brickDiff: '/assets/textures/pbr/brick_diff.jpg',
    brickNor: '/assets/textures/pbr/brick_nor.jpg',
    brickRough: '/assets/textures/pbr/brick_rough.jpg',
  },
  vfxTextures: {
    muzzle01: '/assets/textures/vfx/muzzle_01.png',
    muzzle02: '/assets/textures/vfx/muzzle_02.png',
    fire01: '/assets/textures/vfx/fire_01.png',
    flame01: '/assets/textures/vfx/flame_01.png',
    smoke01: '/assets/textures/vfx/smoke_01.png',
    smoke04: '/assets/textures/vfx/smoke_04.png',
    spark01: '/assets/textures/vfx/spark_01.png',
    spark05: '/assets/textures/vfx/spark_05.png',
    circle02: '/assets/textures/vfx/circle_02.png',
    flare01: '/assets/textures/vfx/flare_01.png',
    scorch01: '/assets/textures/vfx/scorch_01.png',
    decalBullet: '/assets/textures/vfx/decal_bullet.png',
    decalCrack: '/assets/textures/vfx/decal_crack.png',
    decalFrost: '/assets/textures/vfx/decal_frost.png',
    decalShieldRing: '/assets/textures/vfx/decal_shield_ring.png',
    muzzlePlasma: '/assets/textures/vfx/muzzle_plasma.png',
    beamGlow: '/assets/textures/vfx/beam_glow.png',
  },
  audio: {
    shotRifle: '/assets/audio/shot_rifle.wav',
    shotShotgun: '/assets/audio/shot_shotgun.wav',
    shotSniper: '/assets/audio/shot_sniper.wav',
    shotPlasma: '/assets/audio/shot_plasma.wav',
    shotLauncher: '/assets/audio/shot_launcher.wav',
    shotSuppressed: '/assets/audio/shot_suppressed.ogg',
    shotBeam: '/assets/audio/shot_beam.ogg',
    missileLock: '/assets/audio/missile_lock.ogg',
    ricochet: '/assets/audio/ricochet.ogg',
    explosion: '/assets/audio/explosion.wav',
    barrelExplode: '/assets/audio/barrel_explode.wav',
    glassShatter: '/assets/audio/glass_shatter.ogg',
    woodBreak: '/assets/audio/wood_break.ogg',
    shieldBlock: '/assets/audio/shield_block.ogg',
    armorPlate: '/assets/audio/armor_plate.ogg',
    armorBreak: '/assets/audio/armor_break.ogg',
    grappleZip: '/assets/audio/grapple_zip.ogg',
    droneHum: '/assets/audio/drone_hum.ogg',
    jetFlyby: '/assets/audio/jet_flyby.ogg',
    empBlast: '/assets/audio/emp_blast.ogg',
    breachBlast: '/assets/audio/breach_blast.ogg',
    radioCallout: '/assets/audio/radio_callout.ogg',
    ambDesert: '/assets/audio/amb_desert.ogg',
    ambCyber: '/assets/audio/amb_cyber.ogg',
    ambOrbital: '/assets/audio/amb_orbital.ogg',
    reloadOut: '/assets/audio/reload_out.wav',
    reloadIn: '/assets/audio/reload_in.wav',
    reloadBolt: '/assets/audio/reload_bolt.wav',
    pickup: '/assets/audio/pickup.wav',
    weaponSwitch: '/assets/audio/weapon_switch.wav',
    playerHurt: '/assets/audio/player_hurt.wav',
    melee: '/assets/audio/melee.wav',
    footstep: '/assets/audio/footstep.wav',
    footstepConcrete: '/assets/audio/footstep_concrete.ogg',
    footstepSnow: '/assets/audio/footstep_snow.ogg',
    footstepGrass: '/assets/audio/footstep_grass.ogg',
    footstepWood: '/assets/audio/footstep_wood.ogg',
    grenadeBounce: '/assets/audio/grenade_bounce.wav',
    uiClick: '/assets/audio/ui_click.wav',
    uiConfirm: '/assets/audio/ui_confirm.wav',
    hitmarker: '/assets/audio/hitmarker.mp3',
    musicAmbient: '/assets/audio/music_ambient.ogg',
    // Military Tactical Voiceovers (CC0 Kenney Voiceover Pack)
    voFireInTheHole: '/assets/audio/vo_fire_in_the_hole.ogg',
    voReloading: '/assets/audio/vo_reloading.ogg',
    voTargetDestroyed: '/assets/audio/vo_target_destroyed.ogg',
    voTargetEngaged: '/assets/audio/vo_target_engaged.ogg',
    voGoGoGo: '/assets/audio/vo_go_go_go.ogg',
    voHold: '/assets/audio/vo_hold.ogg',
    voCoverMe: '/assets/audio/vo_cover_me.ogg',
    voMedic: '/assets/audio/vo_medic.ogg',
    voSuppressingFire: '/assets/audio/vo_suppressing_fire.ogg',
    voBackup: '/assets/audio/vo_backup.ogg',
    voLookOut: '/assets/audio/vo_look_out.ogg',
    voMissionCompleted: '/assets/audio/vo_mission_completed.ogg',
    voMissionFailed: '/assets/audio/vo_mission_failed.ogg',
    voObjectiveAchieved: '/assets/audio/vo_objective_achieved.ogg',
    voPowerUp: '/assets/audio/vo_power_up.ogg',
    voMultiKill: '/assets/audio/vo_multi_kill.ogg',
    voFinalRound: '/assets/audio/vo_final_round.ogg',
    voPrepare: '/assets/audio/vo_prepare.ogg',
  },
} as const;

export type CharacterAssetKey = keyof typeof ASSET_MANIFEST.characters;
export type WeaponAssetKey = keyof typeof ASSET_MANIFEST.weapons;
export type AttachmentAssetKey = keyof typeof ASSET_MANIFEST.attachments;
export type ThrowableAssetKey = keyof typeof ASSET_MANIFEST.throwables;
export type PickupAssetKey = keyof typeof ASSET_MANIFEST.pickups;
export type GadgetAssetKey = keyof typeof ASSET_MANIFEST.gadgets;
export type PropAssetKey = keyof typeof ASSET_MANIFEST.props;
export type SkyboxAssetKey = keyof typeof ASSET_MANIFEST.skyboxes;
export type CamoTextureKey = keyof typeof ASSET_MANIFEST.camos;
export type PbrTextureKey = keyof typeof ASSET_MANIFEST.pbrTextures;
export type VfxTextureKey = keyof typeof ASSET_MANIFEST.vfxTextures;
export type AudioAssetKey = keyof typeof ASSET_MANIFEST.audio;

export function getAllManifestPaths(): string[] {
  const out: string[] = [];
  for (const group of Object.values(ASSET_MANIFEST)) {
    for (const url of Object.values(group)) {
      out.push(url);
    }
  }
  return out;
}

export type LocomotionClipIntent = 'idle' | 'walk' | 'run' | 'attack' | 'death';

/**
 * Pure helper that selects the best matching animation clip name from any GLB's
 * embedded clip list (handling Three.js Soldier/Xbot/RobotExpressive and Quaternius
 * `CharacterArmature|...`, `HumanArmature|...`, `Idle_Gun`, `Flying_Idle`, etc.).
 */
export function selectAnimationClipName(
  clipNames: readonly string[],
  intent: LocomotionClipIntent,
): string | null {
  if (clipNames.length === 0) return null;
  const patterns: Record<LocomotionClipIntent, RegExp[]> = {
    idle: [
      /(^|\|)idle$/i,
      /(^|\|)idle_gun(_pointing)?$/i,
      /(^|\|)flying_idle$/i,
      /idle/i,
      /standing/i,
    ],
    walk: [/(^|\|)walk(ing)?$/i, /walk/i, /fast_flying/i, /sneak/i, /run/i],
    run: [/(^|\|)run(ning)?$/i, /run/i, /fast_flying/i, /walk/i],
    attack: [
      /(^|\|)(shoot|gun_shoot|idle_shoot|attack|punch)$/i,
      /shoot|attack|punch|headbutt|slash|kick/i,
      /idle/i,
    ],
    death: [/(^|\|)(death|dead)$/i, /death|dead|die/i],
  };

  for (const re of patterns[intent]) {
    const found = clipNames.find((name) => re.test(name));
    if (found) return found;
  }
  return clipNames[0];
}

const Z_ALIGNED_WEAPONS = new Set<WeaponAssetKey>([
  'machinegun',
  'lmg',
  'smg',
  'smgSilenced',
  'shotgun',
  'sniper',
  'pistol',
  'pistolSilenced',
  'homingLauncher',
  'plasmaCutter',
  'riotShield',
  'katanaBlade',
]);

/**
 * Returns true if the weapon GLB's barrel natively extends along the X axis
 * (Quaternius modular sci-fi & survival guns) vs Z axis (Kenney blasters).
 */
export function isXAlignedWeaponAsset(key: WeaponAssetKey): boolean {
  return !Z_ALIGNED_WEAPONS.has(key);
}

/**
 * Unified Y-axis rotation to point any weapon GLB straight forward:
 * - Player FPS/TPS viewmodel & Store Preview face `-Z` (`facePositiveZ = false`)
 * - Enemy rigs face `+Z` (`facePositiveZ = true`)
 */
export function getWeaponModelRotY(key: WeaponAssetKey, facePositiveZ = false): number {
  if (isXAlignedWeaponAsset(key)) {
    return facePositiveZ ? -Math.PI / 2 : Math.PI / 2;
  }
  return facePositiveZ ? 0 : Math.PI;
}

const WEAPON_ID_TO_ASSET: Record<string, WeaponAssetKey> = {
  // 7 Assault Rifles — every single rifle has a distinct 3D model!
  m41_carbine: 'qAr1',
  ak74_raider: 'qAr2',
  scar_heavy: 'qAr3',
  famas_burst: 'qAr4',
  val_stealth: 'qAr5',
  xm8_hybrid: 'qAr6',
  plasma_carbine: 'ar2',

  // 5 SMGs — distinct compact silhouettes!
  mp9_viper: 'qSmg1',
  vector_45: 'qSmg2',
  p90_pdw: 'smg',
  ump_tactical: 'machinegun',
  mp7_specops: 'smgSilenced',

  // 4 Shotguns — real pump, tactical, sawed-off double-barrel, automatic drum!
  m870_breacher: 'survShotgun1',
  spas12_tactical: 'survShotgun2',
  db_devastator: 'survShotgunSawed',
  aa12_cyclone: 'shotgun',

  // 6 Snipers & Precision Rifles — distinct long-barrel & rail silhouettes!
  dmr_vanguard: 'qSniper1',
  m24_recon: 'qSniper2',
  vss_shadow: 'qSniper3',
  awm_titan: 'sniper',
  gauss_rail: 'qCrossbow1',
  m107_barrett: 'ar1',

  // 5 LMGs & Heavy / Special Weapons!
  m249_saw: 'lmg',
  rpk_anvil: 'qLauncher1',
  m134_vulcan: 'qLauncher2',
  hydra_homing: 'homingLauncher',
  helios_beam: 'plasmaCutter',

  // 7 Sidearms, Riot Shield & Melee Katana!
  p220_sidearm: 'survPistol1',
  g18_auto: 'qPistol1',
  deagle_50: 'survPistol2',
  revolver_357: 'survRevolver1',
  mk23_socom: 'pistolSilenced',
  aegis_shield: 'riotShield',
  ronin_katana: 'katanaBlade',
};

/**
 * Maps every one of the 34 WeaponDefinitions to its own distinct real 3D GLB model.
 */
export function getWeaponAssetKey(
  weapon: Pick<WeaponDefinition, 'id' | 'category' | 'suppressed'>,
): WeaponAssetKey {
  const direct = WEAPON_ID_TO_ASSET[weapon.id];
  if (direct) return direct;
  if (weapon.category === 'assault') return 'qAr1';
  if (weapon.category === 'smg') return weapon.suppressed ? 'smgSilenced' : 'qSmg1';
  if (weapon.category === 'shotgun') return 'survShotgun1';
  if (weapon.category === 'sniper') return 'qSniper1';
  if (weapon.category === 'lmg') return 'lmg';
  return weapon.suppressed ? 'pistolSilenced' : 'survPistol1';
}

/**
 * Maps each weapon category to the matching real 3D ejected bullet casing / shell GLB.
 */
export function getBulletAssetKey(category: WeaponCategory): AttachmentAssetKey {
  if (category === 'shotgun') return 'bulletShell';
  if (category === 'sniper') return 'bulletSniper';
  return 'bulletCasing';
}

/**
 * Maps each of the 10 EnemyArchetypes to a genuinely distinct rigged character breed
 * (Soldiers, Bipedal Gun-Walkers, Bio-Astronauts, Armored Mechs, Xeno Aliens, Gunships).
 */
export function getEnemyCharacterAssetKey(archetype: EnemyArchetype): CharacterAssetKey {
  switch (archetype) {
    case 'trooper':
      return 'soldier';
    case 'rusher':
      return 'cyberBiped';
    case 'marksman':
      return 'astroBee';
    case 'heavy':
      return 'cyberHeavy';
    case 'drone':
      return 'cyberDrone';
    case 'medic':
      return 'alienSmall';
    case 'cryo':
      return 'mechLeela';
    case 'pyro':
      return 'mechGeorge';
    case 'stalker':
      return 'alienStalker';
    case 'striker_drone':
      return 'spaceGunship';
    default:
      return 'soldier';
  }
}

/**
 * Maps each of the 9 playable operators to a completely distinct rigged character breed
 * (Human Soldier, Commando Gunner, Heavy Siege Mech, Cyber Runner, Avian Exo-Suit,
 * Synth Android, Pyro Assault Mech, Red Panda Medic, Cyber-Knight Ronin).
 */
export function getOperatorCharacterAssetKey(operatorId: string): CharacterAssetKey {
  switch (operatorId) {
    case 'vanguard':
      return 'soldier';
    case 'specter':
      return 'tacticalGunner';
    case 'aegis':
      return 'mechStan';
    case 'striker':
      return 'cyberRunner';
    case 'wraith':
      return 'astroFlamingo';
    case 'ghost':
      return 'xbot';
    case 'pyro':
      return 'mechMike';
    case 'medic':
      return 'astroPanda';
    case 'ronin':
      return 'knightCyber';
    default:
      return 'soldier';
  }
}

/**
 * Maps each of the 10 pickup types to its real 3D GLB model.
 */
export function getPickupAssetKey(type: PickupType): {
  category: 'pickups' | 'throwables';
  key: PickupAssetKey | ThrowableAssetKey;
} {
  switch (type) {
    case 'medkit':
      return { category: 'pickups', key: 'medkit' };
    case 'armor':
      return { category: 'pickups', key: 'armorVest' };
    case 'ammo':
      return { category: 'pickups', key: 'ammoCrate' };
    case 'grenade':
      return { category: 'throwables', key: 'frag' };
    case 'credits':
      return { category: 'pickups', key: 'lootbox' };
    case 'overdrive':
      return { category: 'pickups', key: 'stimPack' };
    case 'quad_damage':
      return { category: 'pickups', key: 'armorTank' };
    case 'gadget_pack':
      return { category: 'pickups', key: 'battery' };
    case 'adrenaline':
      return { category: 'pickups', key: 'stimPack' };
    case 'intel_cache':
      return { category: 'pickups', key: 'intelBoard' };
  }
}

/**
 * Maps each of the 8 throwable types to its own distinct real 3D GLB grenade model.
 */
export function getThrowableAssetKey(type: ThrowableType): ThrowableAssetKey {
  switch (type) {
    case 'frag':
      return 'frag';
    case 'cluster':
      return 'cluster';
    case 'flash':
      return 'flash';
    case 'smoke':
      return 'smoke';
    case 'thermite':
      return 'thermite';
    case 'cryo':
      return 'cryo';
    case 'emp':
      return 'emp';
    case 'sensor':
      return 'sensor';
    default:
      return 'scifi';
  }
}

export interface WorldPbrMaterialSet {
  wallDiff: PbrTextureKey;
  wallNor: PbrTextureKey;
  wallRough: PbrTextureKey;
  groundDiff: PbrTextureKey;
  groundNor: PbrTextureKey;
  groundRough: PbrTextureKey;
  rockDiff: PbrTextureKey;
  rockNor: PbrTextureKey;
  rockRough: PbrTextureKey;
}

/**
 * Selects the matching real Poly Haven CC0 1K equirectangular skybox per biome.
 */
export function getWorldSkyboxKey(layoutStyle: WorldLayoutStyle): SkyboxAssetKey {
  switch (layoutStyle) {
    case 'courtyard':
    case 'ruins':
    case 'range':
      return 'desert';
    case 'foundry':
      return 'volcanic';
    case 'outpost':
      return 'arctic';
    case 'citadel':
    case 'dockyard':
      return 'cyber';
    case 'orbital':
      return 'orbital';
    default:
      return 'desert';
  }
}

/**
 * Selects the matching biome ambient audio bed per layout style.
 */
export function getWorldAmbientAudioKey(layoutStyle: WorldLayoutStyle): AudioAssetKey {
  switch (layoutStyle) {
    case 'citadel':
    case 'dockyard':
      return 'ambCyber';
    case 'orbital':
    case 'foundry':
      return 'ambOrbital';
    default:
      return 'ambDesert';
  }
}

/**
 * Selects distinct real Poly Haven 1K PBR diffuse, normal, and roughness maps for every single world biome.
 */
export function getWorldPbrPreset(layoutStyle: WorldLayoutStyle): WorldPbrMaterialSet {
  switch (layoutStyle) {
    case 'courtyard':
      return {
        wallDiff: 'brickDiff',
        wallNor: 'brickNor',
        wallRough: 'brickRough',
        groundDiff: 'sandDiff',
        groundNor: 'sandNor',
        groundRough: 'sandRough',
        rockDiff: 'rockDiff',
        rockNor: 'rockNor',
        rockRough: 'rockRough',
      };
    case 'foundry':
      return {
        wallDiff: 'rustDiff',
        wallNor: 'rustNor',
        wallRough: 'rustRough',
        groundDiff: 'volcanicDiff',
        groundNor: 'volcanicNor',
        groundRough: 'volcanicRough',
        rockDiff: 'volcanicDiff',
        rockNor: 'volcanicNor',
        rockRough: 'volcanicRough',
      };
    case 'outpost':
      return {
        wallDiff: 'concreteDiff',
        wallNor: 'concreteNor',
        wallRough: 'concreteRough',
        groundDiff: 'snowDiff',
        groundNor: 'snowNor',
        groundRough: 'snowRough',
        rockDiff: 'rockDiff',
        rockNor: 'rockNor',
        rockRough: 'rockRough',
      };
    case 'citadel':
      return {
        wallDiff: 'scifiPlateDiff',
        wallNor: 'scifiPlateNor',
        wallRough: 'scifiPlateRough',
        groundDiff: 'asphaltDiff',
        groundNor: 'asphaltNor',
        groundRough: 'asphaltRough',
        rockDiff: 'metalDiff',
        rockNor: 'metalNor',
        rockRough: 'metalRough',
      };
    case 'dockyard':
      return {
        wallDiff: 'concreteDiff',
        wallNor: 'concreteNor',
        wallRough: 'concreteRough',
        groundDiff: 'asphaltDiff',
        groundNor: 'asphaltNor',
        groundRough: 'asphaltRough',
        rockDiff: 'rustDiff',
        rockNor: 'rustNor',
        rockRough: 'rustRough',
      };
    case 'ruins':
      return {
        wallDiff: 'mossStoneDiff',
        wallNor: 'mossStoneNor',
        wallRough: 'mossStoneRough',
        groundDiff: 'grassDiff',
        groundNor: 'grassNor',
        groundRough: 'grassRough',
        rockDiff: 'mossStoneDiff',
        rockNor: 'mossStoneNor',
        rockRough: 'mossStoneRough',
      };
    case 'orbital':
      return {
        wallDiff: 'scifiPlateDiff',
        wallNor: 'scifiPlateNor',
        wallRough: 'scifiPlateRough',
        groundDiff: 'metalDiff',
        groundNor: 'metalNor',
        groundRough: 'metalRough',
        rockDiff: 'scifiPlateDiff',
        rockNor: 'scifiPlateNor',
        rockRough: 'scifiPlateRough',
      };
    case 'range':
    default:
      return {
        wallDiff: 'brickDiff',
        wallNor: 'brickNor',
        wallRough: 'brickRough',
        groundDiff: 'grassDiff',
        groundNor: 'grassNor',
        groundRough: 'grassRough',
        rockDiff: 'rockDiff',
        rockNor: 'rockNor',
        rockRough: 'rockRough',
      };
  }
}
