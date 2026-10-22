import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { CatNav } from '../../world/nav/catNav';
import { shiroLabNav, shiroLabSolids, SHIRO_LAB } from '../../world/regions/shiro_lab';
import { CatWalker } from './catWalker';
import { boxOccluder } from './catReach';
import { tellPulse, TELL_PULSE } from './shiro';
import { SHIRO } from './shiroBrain';

/**
 * P4-040: Shiro's ambush crouch lies belly-down with the legs folded (it must not read as the low stalk gait), and the
 * pounce tell lifts the rump, puts the head down and pins the ears flat; the HUD eye beats twice in the tell.
 */
const nav = new CatNav(shiroLabNav(), boxOccluder(shiroLabSolids()));
const AT: [number, number, number] = [SHIRO_LAB.lane.x0, 0, SHIRO_LAB.lane.z];
const DT = 1 / 60;

interface Reading {
  low: number;
  belly: number;
  hips: number;
  head: number;
  /** The left ear bone's up axis in the world, its height (1 upright, lower as the ear tips out flat). */
  earUp: number;
  miss: number;
}

function read(w: CatWalker): Reading {
  w.sync(1);
  w.object.updateMatrixWorld(true);
  const mesh = w.model.mesh;
  mesh.skeleton.update();
  const v = new THREE.Vector3();
  const local = new THREE.Vector3();
  let low = Infinity;
  let belly = Infinity;
  const n = mesh.geometry.getAttribute('position').count;
  for (let i = 0; i < n; i += 2) {
    mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
    low = Math.min(low, v.y);
    // Under the middle of the body (cat space: x across, z along), from the haunch to the chest.
    local.copy(v);
    w.object.worldToLocal(local);
    if (Math.abs(local.x) < 0.02 && local.z > -0.1 && local.z < 0.1) belly = Math.min(belly, v.y);
  }
  const y = (b: string): number => w.model.bone(b).getWorldPosition(new THREE.Vector3()).y;
  const ear = w.model.bone('earL');
  const up = new THREE.Vector3(0, 1, 0).applyQuaternion(ear.getWorldQuaternion(new THREE.Quaternion()));
  const paws = (w as unknown as { paws: Record<string, { miss: number }> }).paws;
  return { low, belly, hips: y('hips'), head: y('head'), earUp: up.y, miss: Math.max(...Object.values(paws).map((p) => p.miss)) };
}

describe('Shiro (P4-040): the belly-down ambush and the tell', () => {
  const w = new CatWalker({ id: 's', look: 'shiro', at: AT, yaw: 0 }, () => nav, null);
  w.stage(AT, 0, [AT[0], 0, AT[2] + 3], 'stalk', 1.3);
  const stalk = read(w);
  w.stageCrouch(AT, 0, 0, 0.8);
  const ambush = read(w);
  w.stageCrouch(AT, 0, 1, 0.3);
  const tell = read(w);

  it('the ambush crouch lies on its belly with every paw folded on the floor, well under the stalk', () => {
    expect(ambush.belly, 'belly on the floor').toBeLessThan(0.02);
    expect(ambush.low, 'no vertex under the floor').toBeGreaterThan(-0.002);
    expect(ambush.miss, 'every paw reaches its spot').toBeLessThan(0.001);
    expect(stalk.hips - ambush.hips, 'hips lower than in the stalk').toBeGreaterThan(0.03);
    expect(stalk.head - ambush.head, 'head lower than in the stalk').toBeGreaterThan(0.06);
    expect(ambush.earUp, 'ears up and forward while he waits').toBeGreaterThan(0.8);
  });

  it('the tell lifts the rump, puts the head down and pins the ears flat out', () => {
    expect(tell.hips - ambush.hips, 'rump up').toBeGreaterThan(0.04);
    expect(ambush.head - tell.head, 'head down').toBeGreaterThan(0.025);
    expect(ambush.earUp - tell.earUp, 'ears pinned (tipped well off upright)').toBeGreaterThan(0.25);
    expect(tell.low, 'no vertex under the floor').toBeGreaterThan(-0.002);
  });

  it('from a run into the tell no vertex goes under the floor (the blend into the crouch)', () => {
    const r = new CatWalker({ id: 'r', look: 'shiro', at: [SHIRO_LAB.lane.x0, 0, SHIRO_LAB.lane.z], yaw: Math.PI / 2 }, () => nav, null);
    r.go([SHIRO_LAB.lane.x1, 0, SHIRO_LAB.lane.z], 'run');
    for (let k = 0; k < 60; k++) r.step(DT);
    r.crouch(null, 1);
    let low = Infinity;
    for (let k = 0; k < 40; k++) {
      r.step(DT);
      low = Math.min(low, read(r).low);
    }
    expect(low).toBeGreaterThan(-0.004);
    r.dispose();
  });

  it('the HUD eye beats as the tell starts and half way, each beat falling off in 0.2 s', () => {
    expect(TELL_PULSE.beats).toEqual([0, SHIRO.pounce.tell / 2]);
    expect(tellPulse(0)).toBe(1);
    expect(tellPulse(0.1)).toBeCloseTo(0.5, 5);
    expect(tellPulse(0.21)).toBe(0);
    expect(tellPulse(SHIRO.pounce.tell / 2)).toBe(1);
    expect(tellPulse(0.27)).toBeCloseTo(0.775, 5);
    expect(tellPulse(SHIRO.pounce.tell + 0.01)).toBe(0);
  });
});
