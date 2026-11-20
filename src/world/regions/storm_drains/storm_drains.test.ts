import * as fs from 'node:fs';
import * as THREE from 'three';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REGION_DEFS } from '../../../data/regions';
import { initRapier } from '../../../physics/rapier';
import { PhysicsWorld } from '../../../physics/world';
import { QUALITY_PRESETS } from '../../../render/quality';
import { evalPose, type AnchorPose, type CameraPose } from '../../../narrative/cutscene';
import type { BuiltRegion } from '../../region';
import { missingAnchors } from '../../regionManager';
import { collectRegionLights } from '../../../systems/lightSources';
import { stormDrains } from './index';
import { gonzoFeetY } from './gonzo';
import { CHAMBER, GONZO, JUNK, LANDING, LEDGE, OUTFLOW, ringPoint, STORM_DRAINS_ANCHORS, STUB_ANCHOR_IDS, WATER } from './layout';
import { CANAL, FLOOR, REACH, REACH_ANCHORS, REACH_CULL, REACH_FLOWS, REACH_RAFTS, reachDrawnFrom } from './reachLayout';
import { bakeOccluders, layoutHash, RENDER_CULL } from '../../../render/bakeData';
import { RAFT } from '../../../systems/rafts';
import { canClimbOut } from '../../../actors/player/swim';
import { findSentryLamps } from '../../../actors/dobu/sentryLamp';
import { connectorFor } from '../../connectors/defs';
import { canClimbOut as climbOut } from '../../../actors/player/swim';
import { CHANNEL, CHUTE, CULVERT, DECK, FORT_ANCHORS, FORT_CULL, FORT_FLOWS, FORT_SLIDES, FORT_SQUEEZES, fortDrawnFrom, JAMB, LEDGER, LEDGER_ROOM, POCKET, YARD } from './fortLayout';
import { fortCampSpawns } from './fort';
import { SQUEEZE } from '../../../systems/squeeze';
import { WaterLevel } from '../../../systems/waterLevel';
import { bedDepth, floats } from '../../../actors/player/swim';
import { pickFocus } from '../../../systems/interact';
import { inCurrent } from '../../../systems/currents';
import { sampleWater } from '../../../systems/water';
import {
  ARENA,
  ARENA_ANCHORS,
  ARENA_CULL,
  ARENA_CUT_CAMS,
  ARENA_FLOW,
  ARENA_RISING,
  ARENA_WATER,
  arenaCurrentZone,
  arenaDrawnFrom,
  arenaPoint,
  arenaPolar,
  EAST_POLE,
  ENTRY,
  inArena,
  INFLOW,
  LOW_FLOOR,
  OUTFLOW_SLOT,
  OVER_PIPE,
  overPipeTop,
  PLATFORM,
  platformGaps,
  PLATFORMS,
  RAMPS,
  RING_WALK,
  STANDS,
  VALVES,
  WEST_STEPS,
} from './arenaLayout';

let built: BuiltRegion;
let physics: PhysicsWorld;

beforeAll(async () => {
  await initRapier();
  built = await stormDrains.build({ quality: QUALITY_PRESETS.medium }, { time: 'night', weather: 'rain', era: 'present' });
  physics = new PhysicsWorld();
  physics.addStatics(built.colliders);
  physics.step();
});
afterAll(() => {
  physics.dispose();
  built.dispose();
});

const anchorPose = (name: string): AnchorPose | null => {
  const a = built.anchors[name];
  if (!a) return null;
  const p = 'pos' in a ? a.pos : a;
  return { pos: [p.x, p.y, p.z], yaw: 'pos' in a ? a.yaw : 0 };
};

describe('storm drains entrance chamber (P3-028)', () => {
  it('defines every regions.json anchor; all but entrance_grate and the reach (P5-007) are the P5 stubs, and the regions.json note names them', () => {
    const def = REGION_DEFS['storm_drains'];
    expect(def).toBeDefined();
    expect(missingAnchors(def ?? { anchors: [] }, built)).toEqual([]);
    const builtHere = ['entrance_grate', 'current_channel', 'junk_gate', 'sentry_tower', 'ledger_room', 'sento_outflow', 'arena', 'valve_a', 'valve_b'];
    expect([...STUB_ANCHOR_IDS].sort()).toEqual((def?.anchors ?? []).filter((a) => !builtHere.includes(a)).sort());
    for (const id of builtHere) expect(STUB_ANCHOR_IDS as readonly string[], id).not.toContain(id);
    const note = (JSON.parse(fs.readFileSync('harness/data/regions.json', 'utf8')) as { regions: Array<{ id: string; notes: string }> }).regions.find((r) => r.id === 'storm_drains')?.notes ?? '';
    for (const id of STUB_ANCHOR_IDS) expect(note, id).toContain(id);
    expect(note).toContain('P5');
  });

  it('builds the links to the alley (entrance_grate) and P5-013 the sento (sento_outflow, its connector), with the pipe reverb', () => {
    expect(built.links).toEqual([
      { to: 'back_alley', via: 'entrance_grate' },
      { to: 'sento', via: 'sento_outflow' },
    ]);
    expect(REGION_DEFS['sento']?.links.some((l) => l.to === 'storm_drains' && l.via === 'drain_channel')).toBe(true);
    expect(connectorFor('storm_drains', 'sento_outflow')?.def.id).toBe('conn_sento_drains');
    expect(connectorFor('sento', 'drain_channel')?.to.via).toBe('sento_outflow');
    expect(REGION_DEFS['back_alley']?.links.some((l) => l.to === 'storm_drains' && l.via === 'drain_entrance')).toBe(true);
    expect(built.reverb).toBe('pipe');
  });

  it('every dry anchor stands on a floor at its height (the landing, the ledge, the stub walkway)', () => {
    for (const [name, a] of Object.entries(STORM_DRAINS_ANCHORS)) {
      if (name === 'dive_spot' || name === 'gonzo_rise') continue;
      const g = physics.groundHeight(a.pos[0], a.pos[2], a.pos[1] + 0.3);
      expect(g, name).not.toBeNull();
      expect(Math.abs((g as number) - a.pos[1]), name).toBeLessThan(0.01);
    }
    // The ring ledge all round (but the outflow mouth): its top is the ledge height at mid width.
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      if (Math.abs(Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI))) < 0.45) continue;
      const [x, z] = ringPoint(CHAMBER.r - LEDGE.w / 2, a);
      const g = physics.groundHeight(x, z, LEDGE.top + 0.3);
      expect(g, `ledge at ${a.toFixed(2)}`).not.toBeNull();
      expect(Math.abs((g as number) - LEDGE.top), `ledge at ${a.toFixed(2)}`).toBeLessThan(0.012);
    }
  });

  it('the water is deep: the dive spot and gonzo_rise lie over the hidden bed, inside the kill volume under the surface', () => {
    for (const name of ['dive_spot', 'gonzo_rise']) {
      const a = STORM_DRAINS_ANCHORS[name];
      if (!a) throw new Error(name);
      const g = physics.groundHeight(a.pos[0], a.pos[2], WATER.y + 0.3);
      expect(g, name).toBeCloseTo(WATER.bed, 3);
      const inKill = (built.killVolumes ?? []).some((k) => a.pos[0] >= k.min[0] && a.pos[0] <= k.max[0] && a.pos[2] >= k.min[2] && a.pos[2] <= k.max[2] && WATER.bed + 0.01 >= k.min[1] && WATER.bed + 0.01 <= k.max[1]);
      expect(inKill, name).toBe(true);
    }
    // The landing's lip and the ledge stay out of it.
    for (const k of built.killVolumes ?? []) expect(k.max[1]).toBeLessThan(LANDING.top - 0.1);
  });

  it('the junk wall closes the outflow: a rat height ray north along the tunnel stops in it', () => {
    for (const x of [-0.6, -0.2, 0.2, 0.6]) {
      const hit = physics.raycastWorld({ x, y: LEDGE.top + 0.06, z: -1.6 }, { x: 0, y: 0, z: -1 }, 4);
      expect(hit, `x ${x}`).not.toBeNull();
      const z = -1.6 - (hit?.toi ?? 0);
      // The drum and the bags in front stick out of the wall's box by a few centimetres.
      expect(z, `x ${x}`).toBeLessThanOrEqual(JUNK.z1 + 0.08);
      expect(z, `x ${x}`).toBeGreaterThanOrEqual(JUNK.z0 - 0.3);
    }
  });

  it('CH2_end shots 1 to 7 (P3-036: all in the chamber) have camera room: each pose is clear of every collider and sees its target', () => {
    const cut = JSON.parse(fs.readFileSync('src/data/cutscenes/CH2_end.json', 'utf8')) as { shots: Array<{ id: string; place?: { region: string }; camera?: { from: CameraPose; to?: CameraPose } }> };
    const shots = cut.shots.filter((s) => s.place?.region === 'storm_drains');
    expect(shots.length).toBe(7);
    for (const s of shots) {
      for (const p of [s.camera?.from, s.camera?.to]) {
        if (!p) continue;
        const pose = evalPose(p, anchorPose);
        expect(pose, s.id).not.toBeNull();
        if (!pose) continue;
        const [x, y, z] = pose.pos;
        expect(physics.sphereTouchesWorld({ x, y, z }, 0.04), `${s.id} camera ${pose.pos.map((v) => v.toFixed(2)).join(',')} inside geometry`).toBe(false);
        expect(y, `${s.id} camera over the water`).toBeGreaterThan(WATER.y + 0.05);
        const d = [pose.target[0] - x, pose.target[1] - y, pose.target[2] - z];
        const len = Math.hypot(d[0] as number, d[1] as number, d[2] as number);
        const hit = physics.raycastWorld({ x, y, z }, { x: (d[0] as number) / len, y: (d[1] as number) / len, z: (d[2] as number) / len }, len - 0.02);
        expect(hit, `${s.id} line to its target blocked`).toBeNull();
      }
    }
  });

  it('Gonzo shows from the waist up at rise 1 and is fully under at rise 0', () => {
    expect(gonzoFeetY(1)).toBeGreaterThan(WATER.y - 0.09);
    expect(gonzoFeetY(1)).toBeLessThan(WATER.y);
    expect(gonzoFeetY(0)).toBeLessThan(WATER.y - 0.2);
    // Under the water grate's light, in the open water (clear of the landing and the ledge).
    expect(Math.hypot(GONZO.x, GONZO.z)).toBeLessThan(CHAMBER.r - LEDGE.w - 0.4);
    expect(GONZO.z).toBeLessThan(LANDING.z0 - 0.5);
  });

  it('P3-036 cutscene staging: Gonzo rises over time and sinks, the thief runs and goes under with rings, the end resets it', () => {
    const look = { lighting: { practicals: 1 } } as unknown as Parameters<NonNullable<BuiltRegion['update']>>[2];
    const info = (): { gonzo: { rise: number; visible: boolean } | null; thief: { under: boolean; visible: boolean } | null; rising: boolean } => (built.debugCommand?.('drainInfo', {}) as { staging: never }).staging;
    let t = 100;
    const step = (sec: number): void => {
      for (let i = 0; i < Math.round(sec * 60); i++) built.update?.((t += 1 / 60), 1 / 60, look);
    };
    step(0.1);
    built.cutsceneStage?.({ gonzo: { rise: 0.05, to: 1, over: 2, face: 'smug' }, thief: { from: [0.02, LANDING.top, 2.55], to: [0.44, LANDING.top, 0.92], speed: 1.9, delay: 0.35, leap: 0.42 } });
    step(1.0);
    const mid = info();
    expect(mid.rising).toBe(true);
    expect(mid.gonzo?.rise).toBeGreaterThan(0.2);
    expect(mid.gonzo?.rise).toBeLessThan(0.9);
    expect(mid.thief?.under).toBe(false);
    step(1.2);
    const up = info();
    expect(up.gonzo?.rise).toBeCloseTo(1, 5);
    expect(up.rising).toBe(false);
    expect(up.thief?.under).toBe(true);
    expect(up.thief?.visible).toBe(false);
    // The thief went under at the dive spot: its rings started there.
    const water = (built.debugCommand?.('drainInfo', {}) as { water: { dive: [number, number, number] } }).water;
    expect(Math.hypot(water.dive[0] - 0.48, water.dive[1] - 0.55)).toBeLessThan(0.05);
    expect(water.dive[2]).toBeGreaterThan(100);
    built.cutsceneStage?.({ gonzo: { to: 0, over: 1 } });
    step(1.1);
    expect(info().gonzo?.visible).toBe(false);
    built.cutsceneStage?.(null);
    expect(info().gonzo).toBeNull();
    expect(info().thief).toBeNull();
  });

  it('P4-038 cutscene lights: in the scene at 0 in play, up with stage light, off at the reset, never seen by the light gem', () => {
    const lights = ['drains_cut_fill', 'drains_cut_rim'].map((n) => built.root.getObjectByName(n) as THREE.PointLight | THREE.SpotLight | undefined);
    for (const l of lights) {
      expect(l).toBeDefined();
      expect(l?.visible).toBe(true);
      expect(l?.intensity).toBe(0);
    }
    const gem = collectRegionLights(built.root).map((s) => s.id);
    expect(gem).not.toContain('drains_cut_fill');
    expect(gem).not.toContain('drains_cut_rim');
    const level = (): number => ((built.debugCommand?.('drainInfo', {}) as { staging: { light: number } }).staging.light);
    built.cutsceneStage?.({ light: 1 });
    expect(level()).toBe(1);
    for (const l of lights) expect(l?.intensity ?? 0).toBeGreaterThan(0);
    built.cutsceneStage?.({ light: 0.5 });
    expect(level()).toBe(0.5);
    built.cutsceneStage?.(null);
    expect(level()).toBe(0);
    for (const l of lights) expect(l?.intensity).toBe(0);
  });

  it('P5-007 every reach anchor stands on a floor the rat reaches; the gate mouths on the ledge and the tunnel floor', () => {
    for (const [name, a] of Object.entries(REACH_ANCHORS)) {
      const g = physics.groundHeight(a.pos[0], a.pos[2], a.pos[1] + 0.3);
      expect(g, name).not.toBeNull();
      expect(Math.abs((g as number) - a.pos[1]), name).toBeLessThan(0.012);
      // Clear of every collider at rat height (a capsule's middle 6 cm over the feet).
      expect(physics.sphereTouchesWorld({ x: a.pos[0], y: a.pos[1] + 0.06, z: a.pos[2] }, 0.035), `${name} inside geometry`).toBe(false);
    }
    const gate = built.squeezeGaps?.find((g) => g.id === 'junk_gate');
    expect(gate).toBeDefined();
    for (const m of [gate?.a, gate?.b]) {
      const g = physics.groundHeight(m?.[0] ?? 0, m?.[2] ?? 0, (m?.[1] ?? 0) + 0.3);
      expect(Math.abs((g ?? -9) - FLOOR)).toBeLessThan(0.012);
    }
    // The gate runs under the junk wall (its two mouths either side of the junk's box).
    expect(gate?.a[2]).toBeGreaterThan(JUNK.z1);
    expect(gate?.b[2]).toBeLessThan(JUNK.z0);
  });

  it('P5-007 the canal: currents and rafts inside it, the rafts 2 cm off its banks at full sway, a swimmer climbs out onto every bank', () => {
    expect(built.flows?.map((f) => f.id).filter((id) => id.startsWith('reach_')).sort()).toEqual(REACH_FLOWS.map((f) => f.id).sort());
    for (const f of REACH_FLOWS) {
      expect(f.min[0]).toBeGreaterThanOrEqual(CANAL.x0);
      expect(f.max[0]).toBeLessThanOrEqual(CANAL.x1);
      expect(f.speed).toBeGreaterThanOrEqual(0.25);
      expect(f.speed).toBeLessThanOrEqual(0.9);
    }
    expect(REACH_RAFTS.filter((r) => r.sinks).length).toBe(1);
    const halves: Record<string, [number, number]> = { crate_lid: [0.3, 0.225], foam_block: [0.35, 0.25], bottle_bundle: [0.5, 0.25] };
    for (const r of REACH_RAFTS) {
      const [hl, hw] = halves[r.kind] as [number, number];
      const across = hw * Math.cos(RAFT.sway) + hl * Math.sin(RAFT.sway);
      for (const end of [r.a, r.b]) {
        expect(end[0] - across - CANAL.x0, `${r.id} west`).toBeGreaterThanOrEqual(0.02);
        expect(CANAL.x1 - (end[0] + across), `${r.id} east`).toBeGreaterThanOrEqual(0.02);
        const along = hl * Math.cos(RAFT.sway) + hw * Math.sin(RAFT.sway);
        expect(end[1] - along - CANAL.z0, `${r.id} north`).toBeGreaterThanOrEqual(0.02);
        expect(CANAL.z1 - (end[1] + along), `${r.id} south`).toBeGreaterThanOrEqual(0.02);
      }
    }
    expect(canClimbOut(FLOOR, CANAL.surface)).toBe(true);
    // The water is swimmable (deeper than the swim's 0.08 m) and over the hidden bed, never a kill volume.
    expect(CANAL.surface - CANAL.bed).toBeGreaterThan(0.08);
    for (const kv of built.killVolumes ?? []) expect(kv.max[2] < CANAL.z0 || kv.min[2] > CANAL.z1 || kv.max[1] < CANAL.bed).toBe(true);
  });

  it('P5-007 routes: the shelf pipe, the high pipe and the downpipe are built; the camp is two sentries on towers and a patrol pair (P5-013: and the fortress: a watch post, two pairs)', () => {
    // P5-026: and the arena's overhead pipe and its east pole.
    expect(built.balanceLines?.map((l) => l.id).sort()).toEqual(['arena_pipe', 'high_pipe', 'shelf_pipe']);
    expect(built.poles?.map((p) => p.id)).toEqual(['reach_downpipe', 'arena_pole']);
    const camp = built.campSpawns ?? [];
    expect(camp.filter((r) => r.kind === 'sentry').length).toBe(3);
    expect(camp.filter((r) => r.route || r.pair).length).toBe(6);
    expect(findSentryLamps(built.root).length).toBe(3);
    // Each sentry stands on its deck.
    for (const r of camp.filter((x) => x.kind === 'sentry')) {
      const g = physics.groundHeight(r.at[0], r.at[2], r.at[1] + 0.2);
      expect(Math.abs((g ?? -9) - r.at[1]), r.id).toBeLessThan(0.012);
    }
  });

  it('P5-007 CH2_end stays as it was: no reach light reaches a surface of the chamber (cone and distance), the chamber anchors unmoved', () => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      for (const y of [0, 0.5, 1.0, 1.5, 2.0, CHAMBER.top]) {
        const [x, z] = ringPoint(CHAMBER.r, a);
        pts.push(new THREE.Vector3(x, y, z));
      }
    }
    for (let x = JUNK.x0; x <= JUNK.x1; x += 0.2) for (const y of [0.2, 0.7, 1.2, JUNK.top]) pts.push(new THREE.Vector3(x, y, JUNK.z1));
    const reachLights: string[] = [];
    built.root.updateMatrixWorld(true);
    built.root.traverse((o) => {
      const l = o as THREE.PointLight | THREE.SpotLight;
      if (!(l as THREE.Light).isLight || l.userData['sentryLamp'] === true) return;
      const p = l.getWorldPosition(new THREE.Vector3());
      if (p.z > -4.4) return;
      reachLights.push(l.name);
      for (const q of pts) {
        const d = q.distanceTo(p);
        if (l.distance > 0 && d >= l.distance) continue;
        if ((l as THREE.SpotLight).isSpotLight) {
          const s = l as THREE.SpotLight;
          const axis = s.target.getWorldPosition(new THREE.Vector3()).sub(p).normalize();
          const ang = Math.acos(Math.min(1, axis.dot(q.clone().sub(p).normalize())));
          if (ang > s.angle) continue;
        }
        throw new Error(`${l.name} reaches the chamber at ${q.toArray().map((v) => v.toFixed(2)).join(',')}`);
      }
    });
    expect(reachLights.length).toBeGreaterThanOrEqual(5);
    expect(STORM_DRAINS_ANCHORS['entrance_grate']?.pos).toEqual([0.16, LANDING.top, 1.02]);
  });

  it('P5-049 reach cull: only reach drawables behind the junk wall, hidden from the chamber, drawn from the gate on; the haze card the other way round; lights never hidden', () => {
    built.root.updateMatrixWorld(true);
    const culled: THREE.Object3D[] = [];
    built.root.traverse((o) => {
      // P5-013: the fortress's drawables have their own cull line too (asserted in its own test).
      if (o.userData[RENDER_CULL] === true && o.userData['fortCull'] !== true && o.userData['arenaCull'] !== true) culled.push(o);
    });
    expect(culled.length).toBeGreaterThanOrEqual(20);
    for (const o of culled) {
      expect((o as THREE.Light).isLight, o.name).toBeFalsy();
      const b = new THREE.Box3().setFromObject(o);
      if (b.isEmpty()) continue;
      // Everything hidden lies behind the junk wall's chamber face (the cull hides nothing of the chamber).
      expect(b.max.z, o.name).toBeLessThanOrEqual(JUNK.z1 + 0.01);
    }
    // The show line is a metre on the chamber side of the junk wall: the reach is drawn before a camera reaches the gate.
    expect(REACH_CULL.showZ - JUNK.z1).toBeGreaterThanOrEqual(0.9);
    expect(reachDrawnFrom(STORM_DRAINS_ANCHORS['entrance_grate']?.pos[2] ?? 0)).toBe(false);
    expect(reachDrawnFrom(REACH_ANCHORS['gate_mouth']?.pos[2] ?? 0)).toBe(true);
    // The haze card: just behind the junk, facing the chamber (+z), across the whole tunnel, in front of the gate's exit.
    const haze = built.root.getObjectByName('drains_tunnel_haze') as THREE.Mesh;
    expect(haze).toBeDefined();
    const hb = new THREE.Box3().setFromObject(haze);
    expect(hb.min.z).toBeLessThan(JUNK.z0);
    expect(hb.max.z).toBeGreaterThan(REACH.z1);
    expect(hb.min.x).toBeLessThanOrEqual(-OUTFLOW.halfW);
    expect(hb.max.x).toBeGreaterThanOrEqual(OUTFLOW.halfW);
    expect(hb.max.y).toBeGreaterThanOrEqual(OUTFLOW.top);
    expect(haze.geometry.getAttribute('normal').getZ(0)).toBeCloseTo(1);
    // Driven by the region's update: the chamber view hides the reach after the warm up frames and shows the card.
    const lights = (): number => {
      let n = 0;
      built.root.traverse((o) => {
        if ((o as THREE.Light).isLight && o.visible) n++;
      });
      return n;
    };
    const lightsBefore = lights();
    const cam = new THREE.PerspectiveCamera();
    const look = { lighting: { practicals: 1 } } as unknown as Parameters<NonNullable<BuiltRegion['update']>>[2];
    const step = (z: number, n = 1): void => {
      cam.position.set(0, 0.4, z);
      cam.updateMatrixWorld(true);
      for (let i = 0; i < n; i++) built.update?.(i / 60, 1 / 60, look, cam);
    };
    step(1.2, REACH_CULL.afterFrames + 2);
    expect(culled.every((o) => !o.visible)).toBe(true);
    expect(haze.visible).toBe(true);
    expect(lights()).toBe(lightsBefore);
    step(REACH_CULL.showZ - 0.05);
    expect(culled.every((o) => o.visible)).toBe(true);
    expect(haze.visible).toBe(false);
    expect(lights()).toBe(lightsBefore);
    // The bake and the probes read the hidden reach as shown: the layout hash and the occluders are the same either way.
    const shownHash = layoutHash(built.root).hash;
    const shownOcc = bakeOccluders(built.root).length;
    step(1.2);
    expect(culled.every((o) => !o.visible)).toBe(true);
    expect(layoutHash(built.root).hash).toBe(shownHash);
    expect(bakeOccluders(built.root).length).toBe(shownOcc);
    step(REACH_CULL.showZ - 0.05);
  });
  it('P5-013 every fortress anchor stands on a floor the rat reaches, clear of colliders', () => {
    for (const [name, a] of Object.entries(FORT_ANCHORS)) {
      const g = physics.groundHeight(a.pos[0], a.pos[2], a.pos[1] + 0.2);
      expect(g, name).not.toBeNull();
      expect(Math.abs((g as number) - a.pos[1]), name).toBeLessThan(0.012);
      expect(physics.sphereTouchesWorld({ x: a.pos[0], y: a.pos[1] + 0.06, z: a.pos[2] }, 0.035), `${name} inside geometry`).toBe(false);
    }
    // The ledger room's anchor is in the room (its floor at the deck's height), the outflow on the reach's east ledge.
    const lr = FORT_ANCHORS['ledger_room']?.pos ?? [0, 0, 0];
    expect(lr[0]).toBeGreaterThan(LEDGER_ROOM.x0);
    expect(lr[2]).toBeLessThan(LEDGER_ROOM.z1);
    expect(lr[1]).toBeCloseTo(DECK, 5);
    expect(FORT_ANCHORS['sento_outflow']?.pos[0]).toBeGreaterThan(CANAL.x1);
  });

  it('P5-013 the squeezes: the junk gate through the jamb beside the scrap door, route C under the planks via the pocket; every mouth on its floor', () => {
    const ids = (built.squeezeGaps ?? []).map((g) => g.id).sort();
    expect(ids).toEqual(['fort_gate', 'junk_gate', 'planks_north', 'planks_south'].sort());
    for (const gap of FORT_SQUEEZES) {
      for (const m of [gap.a, gap.b]) {
        const g = physics.groundHeight(m[0], m[2], m[1] + 0.2);
        expect(Math.abs((g ?? -9) - m[1]), `${gap.id} mouth ${m.join(',')}`).toBeLessThan(0.012);
        expect(physics.sphereTouchesWorld({ x: m[0], y: m[1] + 0.045, z: m[2] }, 0.03), `${gap.id} mouth inside geometry`).toBe(false);
      }
    }
    const gate = FORT_SQUEEZES.find((g) => g.id === 'fort_gate');
    expect((gate?.a[2] ?? 0) - SQUEEZE.mouthInset).toBeGreaterThanOrEqual(JAMB.z1 - 1e-6);
    expect((gate?.b[2] ?? 0) + SQUEEZE.mouthInset).toBeLessThanOrEqual(JAMB.z0 + 1e-6);
    // The pocket under the planks: the rat stands on the old floor with the planks over it (no way out but the squeezes).
    const px = (POCKET.x0 + POCKET.x1) / 2;
    const pz = (POCKET.z0 + POCKET.z1) / 2;
    expect(physics.groundHeight(px, pz, POCKET.lid - 0.05)).toBeCloseTo(POCKET.floor, 2);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const hit = physics.raycastWorld({ x: px, y: POCKET.floor + 0.12, z: pz }, { x: dx, y: 0, z: dz }, 1.0);
      expect(hit, `pocket open toward ${dx},${dz}`).not.toBeNull();
      expect(hit?.toi ?? 9).toBeLessThan(0.7);
    }
  });

  it('P5-013 the current channel: 0.7 m/s south, swimmable, a climb out onto the deck and the room floor, the chute a 10 to 50 degree slide down to the old floor', () => {
    const ch = FORT_FLOWS.find((f) => f.id === 'fort_channel');
    expect(ch?.speed).toBe(0.7);
    expect(ch?.dir).toEqual([0, 1]);
    expect(CHANNEL.surface - CHANNEL.bed).toBeGreaterThan(0.08);
    expect(climbOut(DECK, CHANNEL.surface)).toBe(true);
    for (const f of built.flows ?? []) expect(f.speed).toBeLessThanOrEqual(0.9);
    const chute = FORT_SLIDES[0];
    const [a, b] = chute?.points ?? [];
    if (!a || !b) throw new Error('no chute');
    const deg = (Math.atan2(a[1] - b[1], Math.hypot(a[0] - b[0], a[2] - b[2])) * 180) / Math.PI;
    expect(deg).toBeGreaterThan(10);
    expect(deg).toBeLessThan(50);
    expect(b[1]).toBeCloseTo(0.14, 3);
    expect(b[2]).toBeGreaterThan(CULVERT.z0);
    // The chute's surface under its line (the collider is the slab the slide rides).
    const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2] as const;
    expect(Math.abs((physics.groundHeight(mid[0], mid[2], mid[1] + 0.2) ?? -9) - mid[1])).toBeLessThan(0.015);
    expect(CHUTE.top).toBeLessThan(CHANNEL.surface);
    // The walkway's ramp rises north from the old floor to the gate's landing (the deck's height).
    const rampY = (z: number): number => physics.groundHeight(-0.2, z, DECK + 0.2) ?? -9;
    expect(rampY(-15.3)).toBeCloseTo(0.14, 2);
    expect(rampY(-15.85)).toBeGreaterThan(0.28);
    expect(rampY(-15.85)).toBeLessThan(0.36);
    expect(rampY(-16.4)).toBeCloseTo(DECK, 2);
    // No kill volume over the channel or the fortress (it is swum, not drowned in).
    for (const kv of built.killVolumes ?? []) expect(kv.min[2]).toBeGreaterThan(YARD.z1);
  });

  it('P5-013 the ledger is a bulky carry on the room floor; the fortress camp stands on its floors; the chain swings clear', () => {
    const led = (built.props ?? []).find((p) => p.id === 'gonzo_ledger');
    expect(led?.carry?.bulky).toBe(true);
    expect(led?.pos[1]).toBeCloseTo(DECK + LEDGER.half[1] + 0.001, 4);
    expect(physics.groundHeight(LEDGER.x, LEDGER.z, DECK + 0.2)).toBeCloseTo(DECK, 2);
    for (const r of fortCampSpawns()) {
      const g = physics.groundHeight(r.at[0], r.at[2], r.at[1] + 0.2);
      expect(Math.abs((g ?? -9) - r.at[1]), r.id).toBeLessThan(0.012);
    }
    const cord = (built.swingCords ?? []).find((c) => c.id === 'fort_chain');
    expect(cord).toBeDefined();
    if (!cord) return;
    // The arc (0.6 m round the pivot, 65 degrees each way north and south) stays off every collider.
    for (let a = -65; a <= 65; a += 5) {
      const t = (a * Math.PI) / 180;
      const p = { x: cord.pivot[0], y: cord.pivot[1] - Math.cos(t) * cord.length, z: cord.pivot[2] - Math.sin(t) * cord.length };
      expect(physics.sphereTouchesWorld(p, 0.04), `chain arc at ${a}`).toBe(false);
    }
  });

  it('P5-013 fortress cull: hidden from the chamber and the south part of the reach, drawn from FORT_CULL.showZ north; lights never hidden', () => {
    const fortObjs: THREE.Object3D[] = [];
    built.root.traverse((o) => {
      if (o.userData['fortCull'] === true) fortObjs.push(o);
    });
    expect(fortObjs.length).toBeGreaterThanOrEqual(10);
    for (const o of fortObjs) expect((o as THREE.Light).isLight, o.name).toBeFalsy();
    expect(fortDrawnFrom(FORT_ANCHORS['fort_culvert']?.pos[2] ?? 0)).toBe(true);
    expect(fortDrawnFrom(REACH_ANCHORS['reach_quay']?.pos[2] ?? 0)).toBe(false);
    const cam = new THREE.PerspectiveCamera();
    const look = { lighting: { practicals: 1 } } as unknown as Parameters<NonNullable<BuiltRegion['update']>>[2];
    const step = (z: number, n = 1): void => {
      cam.position.set(0, 0.4, z);
      cam.updateMatrixWorld(true);
      for (let i = 0; i < n; i++) built.update?.(i / 60, 1 / 60, look, cam);
    };
    step(-5.0, REACH_CULL.afterFrames + 2);
    expect(fortObjs.every((o) => !o.visible)).toBe(true);
    step(FORT_CULL.showZ - 0.1);
    expect(fortObjs.every((o) => o.visible)).toBe(true);
    step(1.2);
    expect(fortObjs.every((o) => !o.visible)).toBe(true);
    step(-14.0);
    expect(fortObjs.every((o) => o.visible)).toBe(true);
  });

  // ---------------------------------------------------------------------------------------------------------------------
  // P5-026: Gonzo's arena.

  it('P5-026 every arena anchor stands on a floor the rat reaches (the walkway, the low ring, the platforms, the stands, the tunnel), clear of colliders', () => {
    const rows: string[] = [];
    for (const [name, a] of Object.entries(ARENA_ANCHORS)) {
      const g = physics.groundHeight(a.pos[0], a.pos[2], a.pos[1] + 0.2);
      expect(g, name).not.toBeNull();
      expect(Math.abs((g as number) - a.pos[1]), name).toBeLessThan(0.012);
      expect(physics.sphereTouchesWorld({ x: a.pos[0], y: a.pos[1] + 0.06, z: a.pos[2] }, 0.035), `${name} inside geometry`).toBe(false);
      rows.push(`${name} ${(g as number).toFixed(3)}`);
    }
    // The start is on the walkway at the tunnel's mouth (east), the valves on the walkway (west), the low ring under them.
    expect(ARENA_ANCHORS['arena']?.pos[1]).toBeCloseTo(RING_WALK.top, 5);
    expect(arenaPolar(ARENA_ANCHORS['arena']?.pos[0] ?? 0, ARENA_ANCHORS['arena']?.pos[2] ?? 0).a).toBeCloseTo(Math.PI / 2, 3);
    for (const v of ['valve_a', 'valve_b']) expect(ARENA_ANCHORS[v]?.pos[1], v).toBeCloseTo(RING_WALK.top, 5);
    expect(ARENA_ANCHORS['arena_low']?.pos[1]).toBe(LOW_FLOOR);
    // The low ring's floor everywhere inside the walkway, and in the gap out to the wall.
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 12) {
      for (const r of [1.0, 3.0, 5.3]) {
        const [x, z] = arenaPoint(r, a);
        const g = physics.groundHeight(x, z, 0.3);
        if (RAMPS.some((rp) => Math.abs(Math.atan2(Math.sin(a - rp.a), Math.cos(a - rp.a))) * r < rp.w / 2 + 0.05 && r > rp.rIn - 0.05)) continue;
        expect(Math.abs((g ?? -9) - LOW_FLOOR), `floor at ${r}, ${((a * 180) / Math.PI).toFixed(0)}`).toBeLessThan(0.012);
      }
    }
    // The walkway's top all round its span (and none over the gap).
    for (let a = RING_WALK.a0 + 0.02; a < RING_WALK.a1; a += 0.05) {
      const [x, z] = arenaPoint(6.3, a);
      const g = physics.groundHeight(x, z, RING_WALK.top + 0.3);
      // The pipe's stands (and the west stand's junk steps south of it) stand on the walkway.
      if (z - OVER_PIPE.z > -0.3 && z - OVER_PIPE.z < 1.25 && Math.abs(Math.abs(x - ARENA.cx) - 6.3) < 0.6) continue;
      expect(Math.abs((g ?? -9) - RING_WALK.top), `walkway at ${((a * 180) / Math.PI).toFixed(0)}`).toBeLessThan(0.012);
    }
    const [gx, gz] = arenaPoint(6.6, 0.2);
    expect(physics.groundHeight(gx, gz, 0.4)).toBeCloseTo(LOW_FLOOR, 2);
    expect(rows.length).toBeGreaterThanOrEqual(15);
  });

  it('P5-027 the CH4_end helper anchors: Gonzo down on the low ring by the outflow wall, Haru on the rim over him, every camera point 15 cm off the walls and 0.6 m or more from Haru', () => {
    const g = ARENA_ANCHORS['cut_gonzo_down'];
    const h = ARENA_ANCHORS['cut_haru_rim'];
    if (!g || !h) throw new Error('missing cut anchors');
    expect(g.pos[1]).toBe(LOW_FLOOR);
    expect(h.pos[1]).toBeCloseTo(RING_WALK.top, 5);
    // Gonzo against the walkway's face (his body's half length off it), Haru a body length or two away on the rim.
    expect(RING_WALK.r0 - arenaPolar(g.pos[0], g.pos[2]).r).toBeLessThan(0.35);
    expect(Math.hypot(g.pos[0] - h.pos[0], g.pos[2] - h.pos[2])).toBeLessThan(1.0);
    for (const [name, c] of Object.entries(ARENA_CUT_CAMS)) {
      expect(physics.sphereTouchesWorld({ x: c.pos[0], y: c.pos[1], z: c.pos[2] }, 0.15), `${name} within 15 cm of a wall`).toBe(false);
      expect(Math.hypot(c.pos[0] - h.pos[0], c.pos[1] - h.pos[1] - 0.1, c.pos[2] - h.pos[2]), `${name} from Haru`).toBeGreaterThanOrEqual(0.6);
      expect(built.anchors[name], name).toBeDefined();
    }
  });

  it('P5-026 the valves: prompts on the walkway in front of each wheel, picked facing the wheel; reached along the walkway from the start and up a ramp from the low ring', () => {
    const its = built.interactables ?? [];
    for (const v of VALVES) {
      const it = its.find((i) => i.id === v.id);
      expect(it, v.id).toBeDefined();
      if (!it) continue;
      const a = ARENA_ANCHORS[v.id];
      if (!a) throw new Error(v.id);
      // The painted ring (the anchor) is on the walkway, the prompt's point at the wheel 0.33 m out.
      expect(physics.groundHeight(a.pos[0], a.pos[2], a.pos[1] + 0.2)).toBeCloseTo(RING_WALK.top, 2);
      expect(Math.hypot(it.pos[0] - a.pos[0], it.pos[2] - a.pos[2])).toBeLessThan(it.radius - 0.05);
      expect(pickFocus(its, a.pos, [Math.sin(a.yaw), Math.cos(a.yaw)], false)?.id).toBe(v.id);
      // Not from the low ring under it (0.6 down) nor the next valve along.
      expect(pickFocus(its, [a.pos[0], LOW_FLOOR, a.pos[2]], [Math.sin(a.yaw), Math.cos(a.yaw)], false)).toBeNull();
      // The wheel in front of the rat (its collider stops the nose short of it, never in the way of the prompt).
      const hit = physics.raycastWorld({ x: a.pos[0], y: a.pos[1] + 0.2, z: a.pos[2] }, { x: Math.sin(a.yaw), y: 0, z: Math.cos(a.yaw) }, 1.0);
      expect(hit?.toi ?? 9).toBeLessThan(0.4);
    }
    // From the start along the walkway (route A): a rat height ray between samples finds nothing but the stands' and the
    // valves' own parts off the rat's line (r 6.3), and the floor is there all the way round both ways.
    const walk = (from: number, to: number): number => {
      let len = 0;
      const n = Math.ceil(Math.abs(to - from) / 0.03);
      for (let i = 0; i < n; i++) {
        const a0 = from + ((to - from) * i) / n;
        const a1 = from + ((to - from) * (i + 1)) / n;
        const [x0, z0] = arenaPoint(6.3, a0);
        const [x1, z1] = arenaPoint(6.3, a1);
        len += Math.hypot(x1 - x0, z1 - z0);
        expect(physics.groundHeight(x1, z1, RING_WALK.top + 0.2), `walkway ${a1}`).not.toBeNull();
      }
      return len;
    };
    const lenB = walk(Math.PI / 2, VALVES[1].a);
    const lenA = walk(Math.PI / 2, VALVES[0].a);
    expect(lenA).toBeGreaterThan(lenB);
    // From the low ring: each valve is a short walk along the walkway from a ramp's top, and the ramp climbs steadily.
    for (const v of VALVES) {
      const rp = [...RAMPS].sort((p, q) => Math.abs(Math.atan2(Math.sin(p.a - v.a), Math.cos(p.a - v.a))) - Math.abs(Math.atan2(Math.sin(q.a - v.a), Math.cos(q.a - v.a))))[0];
      if (!rp) throw new Error('no ramp');
      let last = LOW_FLOOR;
      for (let r = rp.rIn - 0.2; r <= RING_WALK.r0 + 0.2; r += 0.1) {
        const [x, z] = arenaPoint(r, rp.a);
        const g = physics.groundHeight(x, z, RING_WALK.top + 0.1) ?? -9;
        expect(g, `${rp.id} at ${r.toFixed(1)}`).toBeGreaterThanOrEqual(last - 0.005);
        expect(g - last, `${rp.id} step at ${r.toFixed(1)}`).toBeLessThan(0.06);
        last = g;
      }
      expect(last).toBeCloseTo(RING_WALK.top, 2);
      const [tx, tz] = arenaPoint(RING_WALK.r0 + 0.2, rp.a);
      const p = ARENA_ANCHORS[v.id]?.pos ?? [0, 0, 0];
      expect(Math.hypot(p[0] - tx, p[2] - tz), `${v.id} from ${rp.id}`).toBeLessThan(2.8);
    }
  });

  it('P5-099 nothing gets under a ramp: the space under each slab is solid from its foot to the walkway, side to side', () => {
    for (const rp of RAMPS) {
      // Every point under the slab at rat height (feet to back) is inside a collider.
      for (let r = rp.rIn + 0.3; r <= RING_WALK.r0 - 0.05; r += 0.1) {
        for (const side of [-0.3, 0, 0.3]) {
          const [x, z] = arenaPoint(r, rp.a);
          const px = x + Math.cos(rp.a) * side;
          const pz = z - Math.sin(rp.a) * side;
          const under = (RING_WALK.top - LOW_FLOOR) * ((r - rp.rIn) / (RING_WALK.r0 - rp.rIn)) - 0.07;
          for (const y of [0.03, 0.08]) if (y < under) expect(physics.sphereTouchesWorld({ x: px, y: LOW_FLOOR + y, z: pz }, 0.02), `${rp.id} r ${r.toFixed(2)} side ${side} y ${y}`).toBe(true);
        }
      }
      // A rat beside the ramp's foot walking in under it stops at its side face.
      const [fx, fz] = arenaPoint(rp.rIn + 0.62, rp.a);
      const nx = Math.cos(rp.a);
      const nz = -Math.sin(rp.a);
      const hit = physics.castSphere({ x: fx + nx * 0.6, y: LOW_FLOOR + 0.04, z: fz + nz * 0.6 }, { x: -nx, y: 0, z: -nz }, 0.6, 0.02);
      expect(hit, `${rp.id} side`).not.toBeNull();
      expect(hit ?? 0).toBeLessThan(0.6 - rp.w / 2 + 0.02);
    }
  });

  it('P5-026/P5-027 the water of the low ring: the dry sheet 0.02, valve A floods to 0.06 (a wade: no rat swims), phase 3 to 0.3 (swim depth, a swimmer climbs out by the ramps)', () => {
    const levels: string[] = [];
    const info = (): { water: { level: number; sheetY: number } } => built.debugCommand?.('arena', {}) as { water: { level: number; sheetY: number } };
    built.risingWater?.show?.(0);
    expect(info().water.sheetY).toBeCloseTo(ARENA_WATER.dry, 4);
    levels.push(`dry sheet ${info().water.sheetY}`);
    const wl = new WaterLevel(ARENA_RISING);
    expect(wl.zone()).toBeNull();
    const [lx, lz] = arenaPoint(3.0, 0.5);
    const floor = physics.groundHeight(lx, lz, 1) ?? -9;
    expect(floor).toBeCloseTo(LOW_FLOOR, 3);
    for (const [name, lv] of [['low', ARENA_WATER.low], ['full', ARENA_WATER.full]] as const) {
      wl.hold(lv);
      built.risingWater?.show?.(wl.level);
      const z = wl.zone();
      expect(z, name).not.toBeNull();
      if (!z) continue;
      const s = sampleWater([z], [lx, floor, lz]);
      expect(s?.depth, name).toBeCloseTo(lv, 4);
      expect(floats(bedDepth(wl.surface, floor)), name).toBe(name === 'full');
      expect(info().water.sheetY, name).toBeCloseTo(lv, 4);
      // The walkway is dry at every level (its top over the surface); the platforms too.
      expect(wl.surface).toBeLessThan(RING_WALK.top);
      for (const p of PLATFORMS) expect(p.top).toBeGreaterThan(wl.surface + 0.3);
      levels.push(`${name} ${s?.depth}`);
    }
    // At the full flood (0.3 under the walkway's top) a swimmer climbs out by the ramps, not up the walkway's face.
    expect(canClimbOut(RING_WALK.top, LOW_FLOOR + ARENA_WATER.full)).toBe(false);
    // The zone covers the whole low ring and nothing of the fortress (its box ends west of the yard's wall).
    expect(ARENA_RISING.box.max[0]).toBeLessThan(ENTRY.x0);
    built.risingWater?.show?.(0);
    expect(levels.length).toBe(3);
  });

  it('P5-026 the flood current: 0.9 m/s from the inflow (west) to the outflow slot (east, under the start), through the middle, clear of the ramps and the platforms; it pushes swimmers only', () => {
    expect(ARENA_FLOW.speed).toBe(0.9);
    expect(ARENA_FLOW.dir).toEqual([1, 0]);
    const [ix] = arenaPoint(RING_WALK.r0, INFLOW.a);
    const [ox, oz] = arenaPoint(RING_WALK.r0, OUTFLOW_SLOT.a);
    expect(ARENA_FLOW.min[0]).toBeCloseTo(ix, 3);
    expect(ARENA_FLOW.max[0]).toBeCloseTo(ox, 3);
    expect(ARENA_FLOW.min[1]).toBeLessThan(oz);
    expect(ARENA_FLOW.max[1]).toBeGreaterThan(oz);
    // Rat height rays along its box find only the walkway's faces at its ends (no ramp, platform, junk or pillar inside).
    for (const dz of [-0.5, 0, 0.5]) {
      const hit = physics.raycastWorld({ x: ix + 0.05, y: 0.08, z: ARENA.cz + dz }, { x: 1, y: 0, z: 0 }, 12);
      expect(hit?.toi ?? 0, `current lane ${dz}`).toBeGreaterThan(ox - ix - 0.2);
    }
    const z = arenaCurrentZone(ARENA_WATER.low);
    const swim = sampleWater([z], [ARENA.cx, LOW_FLOOR + ARENA_WATER.low - 0.05, ARENA.cz]);
    expect(inCurrent(swim)).toBe(true);
    expect(swim?.flow[0]).toBeCloseTo(0.9, 3);
  });

  it('P5-026 the platform ring: five iron platforms over the gap (0.9 to 1.2), every jump 0.4 to 1.1 m and at most 0.3 m up; each its own collider and group', () => {
    const gaps = platformGaps();
    expect(gaps.length).toBe(6);
    for (const g of gaps) {
      expect(g.gap, `${g.from} to ${g.to}`).toBeLessThanOrEqual(1.1);
      expect(g.gap, `${g.from} to ${g.to}`).toBeGreaterThan(0.4);
      expect(g.rise, `${g.from} to ${g.to}`).toBeLessThanOrEqual(0.3 + 1e-9);
    }
    expect(PLATFORMS.length).toBe(5);
    for (const p of PLATFORMS) {
      expect(p.top).toBeGreaterThanOrEqual(0.9);
      expect(p.top).toBeLessThanOrEqual(1.2);
      const [x, z] = arenaPoint(PLATFORM.r, p.a);
      expect(physics.groundHeight(x, z, p.top + 0.2)).toBeCloseTo(p.top, 2);
      // Over the gap (no walkway under it), its collider tagged with its id (P5-027 moves it), its group drawn.
      expect(arenaPolar(x, z).a < RING_WALK.a0 || arenaPolar(x, z).a > RING_WALK.a1).toBe(true);
      // P5-027: the plate on its id (phase 3 moves it), the pillar on its own tag.
      expect(built.colliders.filter((c) => c.tag === p.id).length).toBe(1);
      expect(built.colliders.filter((c) => c.tag === `${p.id}_pillar`).length).toBe(1);
      expect(built.root.getObjectByName(p.id)).toBeDefined();
      // Room over each platform for a rat and the camera (nothing within 0.5 m over its top).
      expect(physics.sphereTouchesWorld({ x, y: p.top + 0.3, z }, 0.2)).toBe(false);
    }
  });

  it('P5-026 the overhead pipe: a balance line from stand to stand over the arena, the stands at its top, the east pole up onto the east stand, the west steps down', () => {
    const line = built.balanceLines?.find((l) => l.id === 'arena_pipe');
    expect(line).toBeDefined();
    if (!line) return;
    const [a, b] = line.points;
    if (!a || !b) throw new Error('pipe');
    const top = overPipeTop();
    for (const s of [STANDS.east, STANDS.west]) {
      expect(physics.groundHeight((s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2, top + 0.2)).toBeCloseTo(top, 2);
    }
    expect(a[0]).toBeGreaterThan(STANDS.east.x0);
    expect(b[0]).toBeLessThan(STANDS.west.x1);
    expect(Math.abs(a[0] - b[0])).toBeGreaterThan(10);
    // Clear over the line (a rat walking it, the camera behind) all the way.
    for (let u = 0.05; u < 0.95; u += 0.05) {
      const x = a[0] + (b[0] - a[0]) * u;
      expect(physics.sphereTouchesWorld({ x, y: top + 0.08, z: OVER_PIPE.z }, 0.05), `over the pipe at ${u.toFixed(2)}`).toBe(false);
    }
    const pole = built.poles?.find((p) => p.id === 'arena_pole');
    expect(pole?.foot[1]).toBeCloseTo(RING_WALK.top, 5);
    expect(pole?.top[1]).toBeCloseTo(top, 5);
    expect(pole?.exit?.[1]).toBeCloseTo(top, 5);
    expect(Math.hypot((pole?.foot[0] ?? 0) - EAST_POLE.x, (pole?.foot[2] ?? 0) - EAST_POLE.z)).toBeLessThan(1e-6);
    // The west steps: each a drop of at most 0.4 m from the stand down to the walkway.
    let y = top;
    for (const st of WEST_STEPS) {
      expect(physics.groundHeight(st.x, st.z, st.top + 0.2)).toBeCloseTo(st.top, 2);
      expect(y - st.top).toBeLessThanOrEqual(0.4);
      y = st.top;
    }
    expect(y - RING_WALK.top).toBeLessThanOrEqual(0.4);
  });

  it('P5-026 arena cull: hidden from the chamber, the reach and the yard east, drawn from the yard west and in the arena; from inside it the reach and the fortress are hidden; lights never hidden', () => {
    const arenaObjs: THREE.Object3D[] = [];
    // The current's cue sheet and P5-027's foam line are culled with the arena but shown only with the current on or the
    // water deep enough (asserted below).
    built.root.traverse((o) => {
      if (o.userData['arenaCull'] === true && o.name !== 'arena_current_cues' && o.name !== 'arena_foam') arenaObjs.push(o);
    });
    const cues = built.root.getObjectByName('arena_current_cues') as THREE.Mesh;
    expect(cues.userData['arenaCull']).toBe(true);
    expect(arenaObjs.length).toBeGreaterThanOrEqual(10);
    for (const o of arenaObjs) expect((o as THREE.Light).isLight, o.name).toBeFalsy();
    const reachObjs: THREE.Object3D[] = [];
    const fortObjs: THREE.Object3D[] = [];
    built.root.traverse((o) => {
      if (o.userData['fortCull'] === true) fortObjs.push(o);
      else if (o.userData[RENDER_CULL] === true && o.userData['arenaCull'] !== true) reachObjs.push(o);
    });
    // Every arena drawable lies west of the yard's west wall (none reaches into the fortress).
    built.root.updateMatrixWorld(true);
    for (const o of arenaObjs) {
      const bb = new THREE.Box3().setFromObject(o);
      if (!bb.isEmpty()) expect(bb.max.x, o.name).toBeLessThanOrEqual(ENTRY.x0 + 0.02);
    }
    expect(arenaDrawnFrom(0, 1.0)).toBe(false);
    expect(arenaDrawnFrom(-1.7, -18.0)).toBe(false);
    expect(arenaDrawnFrom(-3.5, -18.5)).toBe(true);
    expect(inArena(ARENA.cx)).toBe(true);
    expect(inArena(-3.5)).toBe(false);
    const lights = (): number => {
      let n = 0;
      built.root.traverse((o) => {
        if ((o as THREE.Light).isLight && o.visible) n++;
      });
      return n;
    };
    const before = lights();
    const cam = new THREE.PerspectiveCamera();
    const look = { lighting: { practicals: 1 } } as unknown as Parameters<NonNullable<BuiltRegion['update']>>[2];
    const step = (x: number, z: number, n = 1): void => {
      cam.position.set(x, 0.8, z);
      cam.updateMatrixWorld(true);
      for (let i = 0; i < n; i++) built.update?.(i / 60, 1 / 60, look, cam);
    };
    const endHaze = built.root.getObjectByName('arena_haze_end') as THREE.Mesh;
    const doorHaze = built.root.getObjectByName('arena_haze_door') as THREE.Mesh;
    step(0, 1.2, REACH_CULL.afterFrames + 2);
    expect(arenaObjs.every((o) => !o.visible)).toBe(true);
    step(-1.7, -18.0);
    expect(arenaObjs.every((o) => !o.visible)).toBe(true);
    expect(fortObjs.every((o) => o.visible)).toBe(true);
    expect(endHaze.visible).toBe(true);
    step(-3.4, -19.4);
    expect(arenaObjs.every((o) => o.visible)).toBe(true);
    expect(endHaze.visible).toBe(false);
    step(ARENA.cx + 5.0, ARENA.cz);
    expect(arenaObjs.every((o) => o.visible)).toBe(true);
    expect(fortObjs.every((o) => !o.visible)).toBe(true);
    expect(reachObjs.every((o) => !o.visible)).toBe(true);
    expect(doorHaze.visible).toBe(true);
    expect(lights()).toBe(before);
    expect(cues.visible).toBe(false);
    built.debugCommand?.('arena', { current: true });
    expect(cues.visible).toBe(true);
    step(0, 1.2);
    expect(cues.visible).toBe(false);
    built.debugCommand?.('arena', { current: false });
    // P5-027: the foam line shows from 3 cm of water, and only while the arena is drawn.
    const foam = built.root.getObjectByName('arena_foam') as THREE.Group;
    step(ARENA.cx + 5.0, ARENA.cz);
    expect(foam.visible).toBe(false);
    built.risingWater?.show?.(0.06);
    expect(foam.visible).toBe(true);
    step(0, 1.2);
    expect(foam.visible).toBe(false);
    step(ARENA.cx + 5.0, ARENA.cz);
    expect(foam.visible).toBe(true);
    built.risingWater?.show?.(0);
    expect(foam.visible).toBe(false);
    step(-14.0 + 12.0, -12.0);
    expect(fortObjs.every((o) => o.visible)).toBe(true);
    expect(ARENA_CULL.insideX).toBeLessThan(ENTRY.x0);
  });
});
