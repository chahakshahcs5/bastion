import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  ASSET_MANIFEST,
  getAllManifestPaths,
  getBulletAssetKey,
  getEnemyCharacterAssetKey,
  getOperatorCharacterAssetKey,
  getPickupAssetKey,
  getThrowableAssetKey,
  getWeaponAssetKey,
  getWorldPbrPreset,
  selectAnimationClipName,
} from './AssetManifest';
import { ALL_ENEMY_ARCHETYPES } from '../data/EnemyCatalog';
import { PLAYER_MODELS } from '../data/PlayerModels';
import { THROWABLES_CATALOG } from '../data/ThrowablesCatalog';
import { WEAPONS_CATALOG } from '../data/WeaponsCatalog';
import { WORLDS_CATALOG } from '../data/WorldsCatalog';
import type { PickupType } from '../types/game';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_ROOT = fs.existsSync(path.resolve(process.cwd(), 'public'))
  ? path.resolve(process.cwd(), 'public')
  : path.resolve(__dirname, '../../public');

test('every AssetManifest entry exists on disk under public/ with valid binary magic header', () => {
  const paths = getAllManifestPaths();
  assert.ok(paths.length >= 90, `Expected at least 90 local assets, got ${paths.length}`);

  for (const relUrl of paths) {
    assert.ok(relUrl.startsWith('/assets/'), `Asset URL must be local /assets/...: ${relUrl}`);
    const absPath = path.join(PUBLIC_ROOT, relUrl.replace(/^\//, ''));
    assert.ok(fs.existsSync(absPath), `Missing asset on disk: ${absPath}`);
    const buf = fs.readFileSync(absPath);
    assert.ok(buf.length > 256, `Asset unexpectedly tiny (${buf.length}B): ${relUrl}`);

    if (relUrl.endsWith('.glb')) {
      assert.equal(buf.subarray(0, 4).toString('ascii'), 'glTF', `Invalid GLB magic in ${relUrl}`);
      const jsonLen = buf.readUInt32LE(12);
      const gltfJson = JSON.parse(buf.subarray(20, 20 + jsonLen).toString('utf8')) as {
        images?: Array<{ uri?: string; bufferView?: number }>;
      };
      for (const img of gltfJson.images ?? []) {
        assert.equal(
          img.uri,
          undefined,
          `GLB ${relUrl} references external texture URI "${img.uri}" instead of embedding it`,
        );
      }
    } else if (relUrl.endsWith('.png')) {
      assert.equal(buf[0], 0x89, `Invalid PNG header in ${relUrl}`);
      assert.equal(buf[1], 0x50, `Invalid PNG header in ${relUrl}`);
    } else if (relUrl.endsWith('.jpg') || relUrl.endsWith('.jpeg')) {
      assert.equal(buf[0], 0xff, `Invalid JPG header in ${relUrl}`);
      assert.equal(buf[1], 0xd8, `Invalid JPG header in ${relUrl}`);
    } else if (relUrl.endsWith('.wav')) {
      assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', `Invalid WAV header in ${relUrl}`);
    } else if (relUrl.endsWith('.ogg')) {
      assert.equal(buf.subarray(0, 4).toString('ascii'), 'OggS', `Invalid OGG header in ${relUrl}`);
    } else if (relUrl.endsWith('.mp3')) {
      const isId3 = buf.subarray(0, 3).toString('ascii') === 'ID3';
      const isFrame = buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0;
      assert.ok(isId3 || isFrame, `Invalid MP3 header in ${relUrl}`);
    }
  }
});

test('selectAnimationClipName matches Soldier, Xbot, Quaternius Enemy, and Mech Boss clips', () => {
  const soldierClips = ['Idle', 'Run', 'TPose', 'Walk'];
  assert.equal(selectAnimationClipName(soldierClips, 'idle'), 'Idle');
  assert.equal(selectAnimationClipName(soldierClips, 'walk'), 'Walk');
  assert.equal(selectAnimationClipName(soldierClips, 'run'), 'Run');

  const xbotClips = ['agree', 'headShake', 'idle', 'run', 'sad_pose', 'sneak_pose', 'walk'];
  assert.equal(selectAnimationClipName(xbotClips, 'idle'), 'idle');
  assert.equal(selectAnimationClipName(xbotClips, 'walk'), 'walk');
  assert.equal(selectAnimationClipName(xbotClips, 'run'), 'run');

  const heavyClips = [
    'CharacterArmature|Attack',
    'CharacterArmature|Death',
    'CharacterArmature|Idle',
    'CharacterArmature|Run',
    'CharacterArmature|Shoot',
    'CharacterArmature|Walk',
  ];
  assert.equal(selectAnimationClipName(heavyClips, 'idle'), 'CharacterArmature|Idle');
  assert.equal(selectAnimationClipName(heavyClips, 'attack'), 'CharacterArmature|Attack');
  assert.equal(selectAnimationClipName(heavyClips, 'death'), 'CharacterArmature|Death');

  const mechClips = ['Death', 'Idle', 'Punch', 'Run', 'Shoot', 'Walk'];
  assert.equal(selectAnimationClipName(mechClips, 'idle'), 'Idle');
  assert.equal(selectAnimationClipName(mechClips, 'walk'), 'Walk');
  assert.equal(selectAnimationClipName(mechClips, 'attack'), 'Punch');
  assert.equal(selectAnimationClipName(mechClips, 'death'), 'Death');
});

test('every weapon, enemy, operator, pickup, throwable, and world maps to a valid local asset', () => {
  const weaponKeys = new Set<string>();
  for (const w of WEAPONS_CATALOG) {
    const key = getWeaponAssetKey(w);
    assert.ok(ASSET_MANIFEST.weapons[key], `Missing weapon GLB for ${w.id}`);
    weaponKeys.add(key);
    const bulletKey = getBulletAssetKey(w.category);
    assert.ok(ASSET_MANIFEST.attachments[bulletKey], `Missing bullet GLB for ${w.category}`);
  }
  assert.ok(
    weaponKeys.size >= 25,
    `Expected at least 25 unique weapon GLBs, got ${weaponKeys.size}`,
  );

  const enemyKeys = new Set<string>();
  for (const arch of ALL_ENEMY_ARCHETYPES) {
    const key = getEnemyCharacterAssetKey(arch);
    assert.ok(ASSET_MANIFEST.characters[key], `Missing enemy GLB for ${arch}`);
    enemyKeys.add(key);
  }
  assert.equal(
    enemyKeys.size,
    ALL_ENEMY_ARCHETYPES.length,
    'Every enemy archetype must use a distinct character breed',
  );

  const operatorKeys = new Set<string>();
  for (const op of PLAYER_MODELS) {
    const key = getOperatorCharacterAssetKey(op.id);
    assert.ok(ASSET_MANIFEST.characters[key], `Missing operator GLB for ${op.id}`);
    operatorKeys.add(key);
  }
  assert.equal(
    operatorKeys.size,
    PLAYER_MODELS.length,
    'Every playable operator must use a distinct character breed',
  );

  const allPickups: PickupType[] = [
    'medkit',
    'armor',
    'ammo',
    'grenade',
    'credits',
    'overdrive',
    'quad_damage',
    'gadget_pack',
    'adrenaline',
    'intel_cache',
  ];
  for (const pk of allPickups) {
    const m = getPickupAssetKey(pk);
    const url =
      m.category === 'pickups'
        ? ASSET_MANIFEST.pickups[m.key as keyof typeof ASSET_MANIFEST.pickups]
        : ASSET_MANIFEST.throwables[m.key as keyof typeof ASSET_MANIFEST.throwables];
    assert.ok(url, `Missing pickup GLB for ${pk}`);
  }

  for (const th of THROWABLES_CATALOG) {
    const key = getThrowableAssetKey(th.id);
    assert.ok(ASSET_MANIFEST.throwables[key], `Missing throwable GLB for ${th.id}`);
  }

  for (const world of WORLDS_CATALOG) {
    const pbr = getWorldPbrPreset(world.layoutStyle);
    assert.ok(ASSET_MANIFEST.pbrTextures[pbr.wallDiff], `Missing wallDiff for ${world.id}`);
    assert.ok(ASSET_MANIFEST.pbrTextures[pbr.groundDiff], `Missing groundDiff for ${world.id}`);
    assert.ok(ASSET_MANIFEST.pbrTextures[pbr.rockDiff], `Missing rockDiff for ${world.id}`);
  }
});
