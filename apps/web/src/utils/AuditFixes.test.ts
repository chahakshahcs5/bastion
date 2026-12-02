import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as THREE from 'three';
import { disposeObjectSafe } from '../assetSystem/AssetManager';
import { MultiplayerClient } from '../multiplayer/MultiplayerClient';
import { sanitizeCareerBundle } from '../storage/LocalCareerDB';
import { sanitizeProgression } from './EconomySystem';
import { DEFAULT_KEYBINDS, formatKeyCode, sanitizeKeybinds } from './KeybindStore';

class FakeWebSocket {
  public static instances: FakeWebSocket[] = [];
  public static OPEN = 1;
  public static CONNECTING = 0;
  public static CLOSED = 3;
  public readyState = FakeWebSocket.OPEN;
  public sent: Array<Record<string, unknown>> = [];
  public onopen: (() => void) | null = null;
  public onmessage: ((evt: { data: string }) => void) | null = null;
  public onclose: (() => void) | null = null;
  public onerror: (() => void) | null = null;

  constructor(public readonly url: string) {
    FakeWebSocket.instances.push(this);
  }

  public send(raw: string): void {
    this.sent.push(JSON.parse(raw) as Record<string, unknown>);
  }

  public close(): void {
    this.readyState = FakeWebSocket.CLOSED;
    this.onclose?.();
  }

  public emitMessage(msg: Record<string, unknown>): void {
    this.onmessage?.({ data: JSON.stringify(msg) });
  }
}

describe('Audit Regression Fixes', () => {
  it('assigns unique conflict-free default keybinds including operatorAbility and Backslash', () => {
    const values = Object.values(DEFAULT_KEYBINDS);
    assert.equal(new Set(values).size, values.length);
    assert.notEqual(DEFAULT_KEYBINDS.operatorAbility, DEFAULT_KEYBINDS.leanRight);
    assert.equal(formatKeyCode('Backslash'), '\\');

    const clean = sanitizeKeybinds({ operatorAbility: 'KeyF', cameraToggle: 'invalid!' });
    assert.equal(clean.operatorAbility, 'KeyF');
    assert.equal(clean.cameraToggle, DEFAULT_KEYBINDS.cameraToggle);
  });

  it('hardens sanitizeProgression and sanitizeCareerBundle against malformed cloud payloads', () => {
    const dirtyProg = sanitizeProgression({
      credits: -999,
      throwables: { frag: Number.NaN, flash: 9999 } as never,
      gadgets: { turret: -10, uav: Infinity } as never,
      weaponConfigs: ['not-a-record'] as never,
      weaponKills: { m41_carbine: -5, ak74_raider: 12.9 } as never,
      highestLevel: 999,
    });
    assert.equal(dirtyProg.credits, 0);
    assert.equal(dirtyProg.throwables.flash, 20);
    assert.equal(dirtyProg.gadgets.turret, 0);
    assert.deepEqual(dirtyProg.weaponConfigs, {});
    assert.equal(dirtyProg.weaponKills.m41_carbine, undefined);
    assert.equal(dirtyProg.weaponKills.ak74_raider, 12);
    assert.equal(dirtyProg.highestLevel, 10);

    const dirtyCareer = sanitizeCareerBundle({
      profile: {
        id: 'primary',
        callsign: '!!!',
        xp: -50,
        prestigeLevel: 500,
        unlockedAchievements: ['first_blood', 123 as never, 'first_blood'],
      },
      contracts: [{ bad: true }],
      leaderboard: [
        { id: 'bad', score: -100, modeId: 'nonexistent', worldId: 'bastion_courtyard' },
      ],
    });
    assert.equal(dirtyCareer.profile.callsign, 'VANGUARD-01');
    assert.equal(dirtyCareer.profile.xp, 0);
    assert.equal(dirtyCareer.profile.prestigeLevel, 50);
    assert.deepEqual(dirtyCareer.profile.unlockedAchievements, ['first_blood']);
    assert.equal(dirtyCareer.contracts.length, 3);
    assert.ok(dirtyCareer.leaderboard.length >= 6);
  });

  it('updates MultiplayerClient playerId when reconnect receives session_expired', () => {
    FakeWebSocket.instances = [];
    const origWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const origWs = Object.getOwnPropertyDescriptor(globalThis, 'WebSocket');

    Object.defineProperty(globalThis, 'window', {
      value: { location: { protocol: 'http:', host: 'localhost:5173' } },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'WebSocket', {
      value: FakeWebSocket,
      configurable: true,
      writable: true,
    });

    try {
      const client = new MultiplayerClient();
      let expiredCount = 0;
      const connectedIds: Array<string | null> = [];
      client.subscribe({
        onConnectionChange: (conn, pid) => {
          if (conn) connectedIds.push(pid);
        },
        onSessionExpired: () => {
          expiredCount += 1;
        },
      });

      client.connect();
      const ws1 = FakeWebSocket.instances[0];
      assert.ok(ws1);
      ws1.onopen?.();
      ws1.emitMessage({
        type: 'welcome',
        playerId: 'op_old',
        reconnectToken: 'tok_old',
        rooms: [],
      });
      assert.equal(client.playerId, 'op_old');

      ws1.emitMessage({
        type: 'room_state',
        room: {
          code: 'ROOM01',
          hostId: 'op_old',
          mode: 'coop',
          worldId: 'bastion_courtyard',
          started: true,
          matchVersion: 1,
          targetPvpKills: 10,
          winnerId: null,
          winnerCallsign: null,
          players: [],
        },
      });

      // Simulate dropped socket & reconnect after server grace timer expired
      ws1.close();
      client.connect();
      const ws2 = FakeWebSocket.instances[1];
      assert.ok(ws2);
      ws2.onopen?.();
      assert.ok(
        ws2.sent.some((m) => m.type === 'resume_session' && m.reconnectToken === 'tok_old'),
      );

      ws2.emitMessage({
        type: 'welcome',
        playerId: 'op_new',
        reconnectToken: 'tok_new',
        rooms: [],
      });
      assert.equal(client.playerId, 'op_old'); // Wait until resume result arrives

      ws2.emitMessage({ type: 'session_expired' });
      assert.equal(expiredCount, 1);
      assert.equal(client.currentRoom, null);
      assert.equal(client.playerId, 'op_new');
      assert.equal(connectedIds[connectedIds.length - 1], 'op_new');

      client.disconnect();
    } finally {
      if (origWindow) {
        Object.defineProperty(globalThis, 'window', origWindow);
      } else {
        // @ts-expect-error cleanup test shim
        delete globalThis.window;
      }
      if (origWs) {
        Object.defineProperty(globalThis, 'WebSocket', origWs);
      } else {
        // @ts-expect-error cleanup test shim
        delete globalThis.WebSocket;
      }
    }
  });

  it('disposeObjectSafe skips sharedAssetGeo geometries while disposing owned geometries', () => {
    const group = new THREE.Group();
    const sharedGeo = new THREE.BoxGeometry(1, 1, 1);
    const ownedGeo = new THREE.BoxGeometry(1, 1, 1);
    let sharedDisposed = false;
    let ownedDisposed = false;
    sharedGeo.dispose = () => {
      sharedDisposed = true;
    };
    ownedGeo.dispose = () => {
      ownedDisposed = true;
    };

    const mat = new THREE.MeshBasicMaterial();
    const sharedMesh = new THREE.Mesh(sharedGeo, mat);
    sharedMesh.userData.sharedAssetGeo = true;
    const ownedMesh = new THREE.Mesh(ownedGeo, mat);
    group.add(sharedMesh, ownedMesh);

    disposeObjectSafe(group);
    assert.equal(sharedDisposed, false);
    assert.equal(ownedDisposed, true);
    mat.dispose();
  });
});
