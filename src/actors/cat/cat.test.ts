import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { EventBus, type GameEvents, type Vec3Tuple } from '../../core/events';
import { CatActor, type CatEnv, type CatPlayerView } from './cat';
import { CAT_BONE_NAMES } from './catRig';
import { CatModel } from './catModel';
import { catPose, namedPose, type CatPoseName } from './catPoses';
import { boxOccluder } from './catReach';

/**
 * The cat actor on its crate with a fake world (P2-023 attempt 2): the stealth lab's 0.3 m crate as the only occluder, the
 * rat placed by hand. Checks the blind spot fix end to end (sight, the leap arc, the catch) and when `detected` is sent.
 * A still rat in dim light takes the cat about 3.5 s to notice (sight meter to suspicious), hence the long loops.
 */
const DT = 1 / 60;
const CAT_AT: Vec3Tuple = [1.8, 0.3, -1.15];
const occluded = boxOccluder([{ min: [1.55, 0, -1.45], max: [2.05, 0.3, -1.0] }]);

function setup(rat: Vec3Tuple, yaw = -Math.PI / 2) {
  const bus = new EventBus<GameEvents>();
  const events: Array<{ type: string; data: unknown }> = [];
  bus.onAny((type, data) => events.push({ type, data }));
  const view: CatPlayerView = { pos: rat, movement: 'still', hidden: false, squeezed: false, scale: 1 };
  const env: CatEnv = { player: () => view, light: () => 0.3, occluded, masking: () => [] };
  const cat = new CatActor({ id: 'cat', at: CAT_AT, yaw }, bus, null);
  return { bus, events, view, env, cat };
}

const detected = (ev: Array<{ type: string; data: unknown }>): number => ev.filter((e) => e.type === 'mission:event' && (e.data as { type: string }).type === 'detected').length;

describe('the cat on its crate (actor, fake world)', () => {
  it('awake, it sees a still rat 0.5 m in front of it on the floor, crouches, leaps over the edge and catches it', () => {
    const s = setup([CAT_AT[0] - 0.5, 0, CAT_AT[2]]);
    s.cat.forceWake(s.view.pos);
    const states: string[] = [];
    let eyes = new Set<string>();
    for (let k = 0; k < 8 / DT && s.cat.state !== 'caught'; k++) {
      s.cat.step(DT, s.env);
      if (states.at(-1) !== s.cat.state) states.push(s.cat.state);
      eyes = eyes.add(`${s.cat.state}:${s.cat.info().eye.state}`);
    }
    expect(states).toEqual(['awake', 'crouch', 'pounce', 'caught']);
    // The crouch is the orange warning; red only from the leap on.
    expect(eyes.has('crouch:investigate')).toBe(true);
    expect([...eyes].some((e) => e.startsWith('crouch:alert'))).toBe(false);
    expect(eyes.has('pounce:alert')).toBe(true);
    expect(detected(s.events)).toBe(1);
    s.cat.dispose();
  });

  it('the same 0.85 m to the north east: it turns, crouches and catches it', () => {
    const s = setup([CAT_AT[0] + 0.85 * Math.SQRT1_2, 0, CAT_AT[2] + 0.85 * Math.SQRT1_2], -1.9);
    s.cat.forceWake(s.view.pos);
    const states: string[] = [];
    for (let k = 0; k < 10 / DT && s.cat.state !== 'caught'; k++) {
      s.cat.step(DT, s.env);
      if (states.at(-1) !== s.cat.state) states.push(s.cat.state);
    }
    expect(states).toEqual(['awake', 'crouch', 'pounce', 'caught']);
    s.cat.dispose();
  });

  it('a crouch called off at once (the rat ducks into a squeeze gap) sends no detected event and never turns the eye red', () => {
    const s = setup([CAT_AT[0] - 0.6, 0, CAT_AT[2]]);
    s.cat.forceWake(s.view.pos);
    for (let k = 0; k < 8 / DT && s.cat.state !== 'crouch'; k++) s.cat.step(DT, s.env);
    expect(s.cat.state).toBe('crouch');
    let red = false;
    s.view.squeezed = true;
    for (let k = 0; k < 2 / DT; k++) {
      s.cat.step(DT, s.env);
      if (s.cat.info().eye.state === 'alert') red = true;
    }
    expect(s.cat.state).toBe('awake');
    expect(red).toBe(false);
    expect(detected(s.events)).toBe(0);
    expect(s.events.some((e) => e.type === 'ai:attack' && (e.data as { phase: string }).phase === 'pounce')).toBe(false);
    s.cat.dispose();
  });

  it('walking toward an awake cat does not call off its crouch: it leaps', () => {
    const s = setup([CAT_AT[0] - 1.3, 0, CAT_AT[2]]);
    s.cat.forceWake(s.view.pos);
    s.view.movement = 'walk';
    const states: string[] = [];
    for (let k = 0; k < 8 / DT && s.cat.state !== 'pounce'; k++) {
      // A walk at 0.35 m/s toward the crate, stopping 0.3 m short of the cat (the rat would be under the crate's edge).
      const x = Math.min(CAT_AT[0] - 0.3, s.view.pos[0] + 0.35 * DT);
      s.view.pos = [x, 0, CAT_AT[2]];
      s.cat.step(DT, s.env);
      if (states.at(-1) !== s.cat.state) states.push(s.cat.state);
    }
    expect(states).toEqual(['awake', 'crouch', 'pounce']);
    s.cat.dispose();
  });

  it('a rat tucked against the foot of the crate is under its nose but out of reach (no clear leap)', () => {
    const s = setup([1.5, 0, CAT_AT[2]]);
    s.cat.forceWake(s.view.pos);
    for (let k = 0; k < 3 / DT; k++) s.cat.step(DT, s.env);
    expect(s.cat.info().clear).toBe(false);
    expect(['awake', 'land']).toContain(s.cat.state);
    s.cat.dispose();
  });

  it('dives nose first off the crate (never rears up, which head on read as a cat standing)', () => {
    const s = setup([CAT_AT[0] - 0.7, 0, CAT_AT[2]]);
    s.cat.forceWake(s.view.pos);
    for (let k = 0; k < 8 / DT && s.cat.state !== 'pounce'; k++) s.cat.step(DT, s.env);
    expect(s.cat.state).toBe('pounce');
    const leap = s.cat.brain.leap;
    expect(leap).not.toBeNull();
    for (let k = 0; k < (leap as NonNullable<typeof leap>).time / DT - 1; k++) {
      s.cat.step(DT, s.env);
      s.cat.sync(1);
      s.cat.model.object.updateMatrixWorld(true);
      const head = s.cat.model.bonePos('head');
      const hips = s.cat.model.bonePos('hips');
      // The head never ends up above the hips by more than a few cm.
      expect(head.y - hips.y).toBeLessThan(0.06);
    }
    s.cat.dispose();
  });
});

describe('hunt poses (crouch, pounce, land, caught)', () => {
  const POSES: CatPoseName[] = ['crouch', 'pounce', 'land', 'caught'];
  it('mirror left and right: the same pitch, opposite yaw and roll', () => {
    for (const name of POSES) {
      const p = namedPose(name);
      for (const n of CAT_BONE_NAMES) {
        if (!n.endsWith('L')) continue;
        const l = CAT_BONE_NAMES.indexOf(n) * 3;
        const r = CAT_BONE_NAMES.indexOf(`${n.slice(0, -1)}R`) * 3;
        expect(p.rot[r + 1], `${name} ${n} pitch`).toBeCloseTo(p.rot[l + 1] as number, 6);
        expect(p.rot[r], `${name} ${n} yaw`).toBeCloseTo(-(p.rot[l] as number), 6);
        expect(p.rot[r + 2], `${name} ${n} roll`).toBeCloseTo(-(p.rot[l + 2] as number), 6);
      }
    }
  });

  it('the crouch puts head and chest down and the rump up, keeps the paws on the surface, and narrows the pupils', () => {
    const m = new CatModel({ shadow: false });
    const measure = (name: CatPoseName): { head: number; rumpTop: number; minY: number; rearLow: number; pupil: number } => {
      const p = catPose(name, { t: 1.3, seed: 0, look: null, ears: null, windup: name === 'crouch' ? 0.25 : null });
      m.apply(p);
      m.object.updateMatrixWorld(true);
      m.mesh.skeleton.update();
      const v = new THREE.Vector3();
      let minY = Infinity;
      let rumpTop = -Infinity;
      let rearLow = Infinity;
      const bind = m.mesh.geometry.getAttribute('position');
      for (let i = 0; i < bind.count; i++) {
        m.mesh.getVertexPosition(i, v);
        minY = Math.min(minY, v.y);
        if (v.z < -0.08 && v.z > -0.2) rumpTop = Math.max(rumpTop, v.y);
        // The hind legs and feet (by their bind position): planted, never floating under a raised rump.
        if (bind.getZ(i) < -0.06 && bind.getZ(i) > -0.22 && Math.abs(bind.getX(i)) > 0.02) rearLow = Math.min(rearLow, v.y);
      }
      return { head: m.bonePos('head').y, rumpTop, minY, rearLow, pupil: p.pupil };
    };
    const awake = measure('awake');
    const crouch = measure('crouch');
    expect(crouch.head).toBeLessThan(awake.head - 0.05);
    expect(crouch.rumpTop).toBeGreaterThan(awake.rumpTop + 0.03);
    expect(crouch.rumpTop).toBeGreaterThan(crouch.head + 0.06);
    expect(crouch.minY).toBeGreaterThan(-0.012);
    expect(crouch.rearLow).toBeLessThan(0.008);
    expect(crouch.pupil).toBeLessThan(awake.pupil * 0.4);
    m.dispose();
  });

  it('in the air the hind legs stay tucked: nothing hangs under the belly', () => {
    const m = new CatModel({ shadow: false });
    m.apply(catPose('pounce', { t: 1.3, seed: 0, look: null, ears: null, windup: null }));
    m.object.updateMatrixWorld(true);
    for (const leg of ['hockL', 'hockR', 'kneeL', 'kneeR']) expect(m.bonePos(leg).y, leg).toBeGreaterThan(0.015);
    m.dispose();
  });
});
