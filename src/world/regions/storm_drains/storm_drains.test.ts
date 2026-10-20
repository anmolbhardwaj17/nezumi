import * as fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { REGION_DEFS } from '../../../data/regions';
import { initRapier } from '../../../physics/rapier';
import { PhysicsWorld } from '../../../physics/world';
import { QUALITY_PRESETS } from '../../../render/quality';
import { evalPose, type AnchorPose, type CameraPose } from '../../../narrative/cutscene';
import type { BuiltRegion } from '../../region';
import { missingAnchors } from '../../regionManager';
import { stormDrains } from './index';
import { gonzoFeetY } from './gonzo';
import { CHAMBER, GONZO, JUNK, LANDING, LEDGE, ringPoint, STORM_DRAINS_ANCHORS, STUB_ANCHOR_IDS, WATER } from './layout';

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
  it('defines every regions.json anchor; all but entrance_grate are the P5 stubs, and the regions.json note names them', () => {
    const def = REGION_DEFS['storm_drains'];
    expect(def).toBeDefined();
    expect(missingAnchors(def ?? { anchors: [] }, built)).toEqual([]);
    expect([...STUB_ANCHOR_IDS].sort()).toEqual((def?.anchors ?? []).filter((a) => a !== 'entrance_grate').sort());
    const note = (JSON.parse(fs.readFileSync('harness/data/regions.json', 'utf8')) as { regions: Array<{ id: string; notes: string }> }).regions.find((r) => r.id === 'storm_drains')?.notes ?? '';
    for (const id of STUB_ANCHOR_IDS) expect(note, id).toContain(id);
    expect(note).toContain('P5');
  });

  it('builds the link to the alley only (entrance_grate to back_alley), with the pipe reverb', () => {
    expect(built.links).toEqual([{ to: 'back_alley', via: 'entrance_grate' }]);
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

  it('CH2_end shots 3 to 7 have camera room: each pose is clear of every collider and sees its target', () => {
    const cut = JSON.parse(fs.readFileSync('src/data/cutscenes/CH2_end.json', 'utf8')) as { shots: Array<{ id: string; place?: { region: string }; camera?: { from: CameraPose; to?: CameraPose } }> };
    const shots = cut.shots.filter((s) => s.place?.region === 'storm_drains');
    expect(shots.length).toBe(5);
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
    expect(gonzoFeetY(1)).toBeGreaterThan(WATER.y - 0.08);
    expect(gonzoFeetY(1)).toBeLessThan(WATER.y);
    expect(gonzoFeetY(0)).toBeLessThan(WATER.y - 0.2);
    // Under the water grate's light, in the open water (clear of the landing and the ledge).
    expect(Math.hypot(GONZO.x, GONZO.z)).toBeLessThan(CHAMBER.r - LEDGE.w - 0.4);
    expect(GONZO.z).toBeLessThan(LANDING.z0 - 0.5);
  });
});
