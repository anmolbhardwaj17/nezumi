import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import type { Vec3Tuple } from '../../core/events';
import type { LeaderFrame } from '../ai/follower';
import { catBodyPlan, catBodyPose, CatGaitClock, emptyPaws, gaitRig, LEGS } from './catGait';
import { CatModel } from './catModel';
import { emptyCatPose } from './catPoses';
import { rigBone } from './catRig';
import { catShape } from './catShape';
import { CatWalker } from './catWalker';
import { bellRadius, hopY, KITTEN, KittenBrain, type KittenEvent, type KittenOut } from './kitten';

const DT = 1 / 60;

/** Tetsu as the trail recorder reads him. */
function frame(pos: Vec3Tuple, yaw = 0, o: Partial<LeaderFrame> = {}): LeaderFrame {
  return { pos: [...pos], yaw, mode: 'ground', speed: 0, sneaking: false, sprinting: false, airJumps: 1, hidden: false, ...o };
}

/** A leader walking along +z: `run(seconds, speed)` moves him and steps the kitten; collects every out. */
class Lead {
  pos: Vec3Tuple = [0, 0, 0];
  yaw = 0;
  outs: KittenOut[] = [];
  events: KittenEvent[] = [];
  constructor(readonly k: KittenBrain) {}
  step(o: Partial<LeaderFrame> = {}): KittenOut {
    const out = this.k.step(DT, frame(this.pos, this.yaw, o));
    this.outs.push(out);
    this.events.push(...out.events);
    return out;
  }
  run(seconds: number, speed: number, o: Partial<LeaderFrame> = {}): void {
    for (let i = 0; i < Math.round(seconds / DT); i++) {
      this.pos = [this.pos[0] + Math.sin(this.yaw) * speed * DT, this.pos[1], this.pos[2] + Math.cos(this.yaw) * speed * DT];
      this.step({ speed, ...o });
    }
  }
  stand(seconds: number, o: Partial<LeaderFrame> = {}): void {
    for (let i = 0; i < Math.round(seconds / DT); i++) this.step(o);
  }
}

const kitten = (at: Vec3Tuple = [0, 0, -0.5]): { k: KittenBrain; L: Lead } => {
  const k = new KittenBrain(at, 0, [0, 0, 0]);
  return { k, L: new Lead(k) };
};

describe('young Shiro, the kitten follower (P4-011)', () => {
  it('follows 0.35 to 0.8 m behind on the trail and never goes over 1.1 m/s', () => {
    const { L } = kitten();
    L.run(6, 1.1);
    const walking = L.outs.slice(Math.round(2 / DT));
    for (const o of walking) {
      expect(o.gap).toBeGreaterThanOrEqual(KITTEN.tune.minGap - 1e-6);
      expect(o.gap).toBeLessThanOrEqual(0.8);
    }
    expect(Math.max(...L.outs.map((o) => o.speed))).toBeLessThanOrEqual(1.1 + 1e-6);
    L.stand(2);
    const last = L.outs.at(-1) as KittenOut;
    expect(last.gap).toBeGreaterThanOrEqual(0.35);
    expect(last.gap).toBeLessThanOrEqual(0.8);
    // Tetsu sprints (2.6 m/s): the kitten keeps its 1.1 m/s and falls behind.
    L.run(2, 2.6, { sprinting: true });
    expect(Math.max(...L.outs.map((o) => o.speed))).toBeLessThanOrEqual(1.1 + 1e-6);
    expect((L.outs.at(-1) as KittenOut).gap).toBeGreaterThan(2);
  });

  it('rings its bell once per 0.12 m walked, 0.6 m times the surface; never while sitting', () => {
    expect(bellRadius('tile')).toBeCloseTo(0.6, 6);
    expect(bellRadius('metal')).toBeCloseTo(0.84, 6);
    expect(bellRadius('cloth')).toBeCloseTo(0.15, 6);
    const { k, L } = kitten();
    L.run(4, 1.1);
    let walked = 0;
    for (let i = 1; i < L.outs.length; i++) {
      const a = (L.outs[i - 1] as KittenOut).pos;
      const b = (L.outs[i] as KittenOut).pos;
      walked += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    }
    const bells = L.events.filter((e) => e.kind === 'bell').length;
    expect(walked).toBeGreaterThan(3);
    expect(Math.abs(bells - walked / KITTEN.bellStep)).toBeLessThanOrEqual(1.5);
    expect(k.bells).toBe(bells);
    // Sat still: no bell.
    L.stand(3);
    const before = k.bells;
    L.stand(3);
    expect(k.bells).toBe(before);
  });

  it('sits after 1.0 s standing still', () => {
    const { L } = kitten();
    L.run(2, 1.1);
    L.stand(4);
    let lastMove = -1;
    let sat = -1;
    L.outs.forEach((o, i) => {
      if (o.speed >= 0.03) lastMove = i;
      if (sat < 0 && o.state === 'sit') sat = i;
    });
    const t = (sat - lastMove) * DT;
    expect(t).toBeGreaterThanOrEqual(KITTEN.sitAfter - 1e-6);
    expect(t).toBeLessThanOrEqual(KITTEN.sitAfter + 2 * DT);
    expect((L.outs.at(-1) as KittenOut).hold).toBe('sit');
    // Walking on, it stands and follows again.
    L.run(1.5, 1.1);
    expect((L.outs.at(-1) as KittenOut).state).toBe('follow');
  });

  it('mews (1.5 m noise) and sits once more than 3 m behind, mews every 4 s, and comes when Tetsu is back within 1 m', () => {
    const { k, L } = kitten();
    L.run(1, 1.1);
    L.run(4, 2.6, { sprinting: true });
    const firstMew = L.outs.findIndex((o) => o.events.some((e) => e.kind === 'mew'));
    expect(firstMew).toBeGreaterThan(0);
    // No mew while the gap was 3 m or less; the first one on the step it went over.
    expect((L.outs[firstMew - 1] as KittenOut).gap).toBeLessThanOrEqual(KITTEN.behind);
    expect((L.outs[firstMew] as KittenOut).gap).toBeGreaterThan(KITTEN.behind);
    expect((L.outs[firstMew] as KittenOut).state).toBe('left');
    const stopped = (L.outs[firstMew] as KittenOut).pos;
    L.stand(4.5);
    expect(k.mews).toBe(2);
    expect((L.outs.at(-1) as KittenOut).hold).toBe('sit');
    expect(Math.hypot((L.outs.at(-1) as KittenOut).pos[2] - stopped[2])).toBeLessThan(0.25);
    // Tetsu comes back to it: within 1 m it follows him again.
    L.yaw = Math.PI;
    const far = (L.outs.at(-1) as KittenOut).pos;
    L.run((L.pos[2] - far[2] - 0.9) / 1.1, 1.1);
    L.stand(0.1);
    expect(k.state).not.toBe('left');
    expect(L.events.some((e) => e.kind === 'state' && e.from === 'left' && e.to === 'follow')).toBe(true);
  });

  it('hides with Tetsu when within 1 m as he tucks in; further off it sits in the open', () => {
    const near = kitten();
    near.L.run(2, 1.1);
    near.L.stand(0.5);
    const d0 = Math.hypot(near.L.pos[2] - near.k.pos[2]);
    expect(d0).toBeLessThanOrEqual(1);
    near.L.pos = [near.L.pos[0], 0, near.L.pos[2] + 0.1];
    near.L.stand(2, { mode: 'hide', hidden: true });
    expect(near.k.state).toBe('hide');
    expect(near.k.hidden).toBe(true);
    // Beside him (to his left, a little back), not on him.
    expect(Math.hypot(near.k.pos[0] - near.L.pos[0], near.k.pos[2] - near.L.pos[2])).toBeLessThan(0.25);
    // Out again: it follows.
    near.L.run(2, 1.1);
    expect(near.k.state).toBe('follow');

    const far = kitten();
    far.L.run(1, 1.1);
    far.L.run(0.8, 2.6);
    const d1 = Math.hypot(far.L.pos[2] - far.k.pos[2]);
    expect(d1).toBeGreaterThan(1);
    expect(d1).toBeLessThan(3);
    far.L.stand(2.5, { mode: 'hide', hidden: true });
    expect(far.k.state).toBe('sit');
    expect(far.k.hidden).toBe(false);
  });

  it('P4-029 (M24): starts in its basket held in while hungry, Tetsu close does not fetch it; release hops it out', () => {
    const basket: Vec3Tuple = [5.46, 0.28, -1.29];
    const k = new KittenBrain(basket, 0, [5.05, 0.18, -1.22]);
    const L = new Lead(k);
    const ev: KittenEvent[] = [];
    k.inBasket(basket, -Math.PI / 2, ev);
    k.keepIn = true;
    expect(k.state).toBe('basket');
    expect(ev).toEqual([expect.objectContaining({ kind: 'state', to: 'basket' })]);
    // Tetsu on the stoop 0.41 m away (inside the 0.45 m fetch): held in, sat, quiet, never seen in the basket.
    L.pos = [5.05, 0.18, -1.22];
    L.stand(2);
    expect(k.state).toBe('basket');
    expect((L.outs.at(-1) as KittenOut).hold).toBe('sit');
    expect(L.events.filter((e) => e.kind === 'bell')).toHaveLength(0);
    expect(k.seen('old_cook')).toBe(false);
    // Fed: out of the basket (the owner hops it out), then on the trail.
    const out: KittenEvent[] = [];
    k.release(out);
    expect(k.keepIn).toBe(false);
    expect(k.state).toBe('out');
    expect(out).toEqual([expect.objectContaining({ kind: 'state', from: 'basket', to: 'out', reason: 'fed' })]);
    k.landed([5.3, 0.18, -1.2], -Math.PI / 2, L.pos);
    expect(k.state).toBe('follow');
    // Not held in: back in its basket a close Tetsu fetches it as before.
    k.inBasket(basket, 0);
    L.stand(0.1);
    expect(k.state).toBe('out');
  });

  it('P4-029: hops the alley stoop (18 cm) up and down with Tetsu, never 0.3 m', () => {
    expect(KITTEN.hopUp).toBeGreaterThanOrEqual(0.18);
    expect(KITTEN.hopDown).toBeGreaterThanOrEqual(0.18);
    expect(KITTEN.hopUp).toBeLessThan(0.3);
  });

  it('bolts when a human sees it (not when hidden), sits in its basket, and Tetsu fetches it out', () => {
    const { k, L } = kitten();
    L.run(1.5, 1.1);
    const ev: KittenEvent[] = [];
    expect(k.seen('old_cook', ev)).toBe(true);
    expect(k.state).toBe('bolt');
    expect(ev).toEqual([expect.objectContaining({ kind: 'state', from: 'follow', to: 'bolt' })]);
    // It no longer follows: Tetsu walking on does not move it (the owner runs it to the basket).
    const at = [...k.pos];
    L.run(1, 1.1);
    expect(k.pos).toEqual(at);
    const basket: Vec3Tuple = [1.4, 0.1, 1.68];
    k.arrived(basket, 0.5);
    expect(k.state).toBe('basket');
    expect(L.step().hold).toBe('sit');
    expect(k.seen('old_cook')).toBe(false);
    L.pos = [1.4, 0, 2.0];
    L.step();
    expect(k.state).toBe('out');
    k.landed([1.4, 0, 1.88], 0, L.pos);
    expect(k.state).toBe('follow');
    // Hidden with Tetsu it is not seen.
    const h = kitten();
    h.L.run(2, 1.1);
    h.L.stand(0.4);
    h.L.stand(2, { mode: 'hide', hidden: true });
    expect(h.k.hidden).toBe(true);
    expect(h.k.seen('old_cook')).toBe(false);
  });

  it('hops 0.15 m with Tetsu but never a higher jump, a climb or a squeeze', () => {
    for (const [rise, ok] of [
      [0.15, true],
      [0.3, false],
    ] as const) {
      const { k, L } = kitten([0, 0, -0.6]);
      L.run(1, 1.1);
      // A hop: 0.3 s in the air along +z, landing `rise` up.
      const z0 = L.pos[2];
      for (let i = 1; i <= 18; i++) {
        const t = i / 18;
        L.pos = [0, rise * t + 0.25 * Math.sin(Math.PI * t), z0 + 0.3 * t];
        L.step({ mode: 'air', speed: 1 });
      }
      L.pos = [0, rise, L.pos[2]];
      L.run(1.5, 1.1);
      L.stand(2);
      const seg = k.follower.trail.segments.find((s) => s.verb === 'jump');
      expect(seg?.followable).toBe(ok);
      if (!ok) expect(seg?.why).toBe('too high');
      const top = Math.max(...L.outs.map((o) => o.pos[1]));
      if (ok) {
        expect(k.pos[1]).toBeCloseTo(rise, 3);
        expect(L.outs.some((o) => o.hop !== null)).toBe(true);
      } else expect(top).toBeLessThan(0.01);
    }
    const c = kitten();
    c.L.run(1, 1.1);
    c.L.stand(0.1, { mode: 'climb' });
    c.L.run(0.4, 0.5, { mode: 'squeeze' });
    const why = c.k.follower.trail.segments.filter((s) => !s.followable).map((s) => s.why);
    expect(why).toEqual(['no climb', 'no squeeze']);
  });

  it('curls up asleep on `sleep` (hidden, no bell) and follows again on `wake`', () => {
    const { k, L } = kitten();
    L.run(1, 1.1);
    k.sleep([0.1, 0, 0.6], 1.2);
    const o = L.step();
    expect(o.hold).toBe('curl');
    expect(k.hidden).toBe(true);
    k.wake(L.pos);
    L.run(1, 1.1);
    expect(k.state).toBe('follow');
  });

  it("its own hop arc tops out a few cm over the landing, whatever the leader's jump did", () => {
    const h = { from: [0, 0, 0] as Vec3Tuple, to: [0, 0.15, 0.4] as Vec3Tuple };
    let top = 0;
    for (let t = 0; t <= 1.0001; t += 0.05) top = Math.max(top, hopY({ ...h, t }));
    expect(hopY({ ...h, t: 0 })).toBeCloseTo(0, 6);
    expect(hopY({ ...h, t: 1 })).toBeCloseTo(0.15, 6);
    expect(top).toBeGreaterThan(0.15);
    expect(top).toBeLessThan(0.25);
  });
});

describe("young Shiro's body (P4-011): short strides, the sit and the curl on the standing rig", () => {
  /** World toe of a leg from the posed bones. */
  const toe = (m: CatModel, leg: 'LF' | 'RF' | 'LH' | 'RH'): THREE.Vector3 => {
    const bone = m.bone(leg[1] === 'F' ? `wrist${leg[0]}` : `hock${leg[0]}`);
    const bh = rigBone(m.look.rig, bone.name.slice(4)).head;
    const t = m.look.rig.toes[leg];
    return new THREE.Vector3(t[0] - bh[0], t[1] - bh[1], t[2] - bh[2]).applyMatrix4(bone.matrixWorld);
  };

  it('planted paws do not slip at its walk and its bound (strides x 0.72, the clock the same)', () => {
    const m = new CatModel({ look: 'kit_shiro', shadow: false });
    const G = gaitRig(m.look.rig);
    const pose = emptyCatPose();
    const DT = 1 / 60;
    const mul = m.look.stride ?? 1;
    expect(mul).toBeLessThan(1);
    for (const [g, v] of [['walk', 0.5], ['run', 1.1]] as const) {
      const clock = new CatGaitClock();
      const last: Record<string, THREE.Vector3 | null> = { LF: null, RF: null, LH: null, RH: null };
      let slip = 0;
      for (let k = 0; k < 120; k++) {
        clock.advance(v * DT, v, m.look.scale, mul);
        const paws = emptyPaws();
        const w = { walk: g === 'walk' ? 1 : 0, stalk: 0, run: g === 'run' ? 1 : 0 };
        catBodyPose(G, { mode: 'move', t: 0, speed: v, weights: w, phases: clock.phase, vy: 0, jump: null, narrow: 0, turn: 0, life: k * DT, seed: 1, scale: m.look.scale, strideMul: mul, pupil: 1, look: null }, pose, paws);
        m.object.position.set(0, 0, v * DT * (k + 1));
        m.apply(pose);
        m.object.updateMatrixWorld(true);
        for (const id of LEGS) {
          if (!paws[id].stance) {
            last[id] = null;
            continue;
          }
          const p = toe(m, id);
          const l = last[id];
          if (l) slip = Math.max(slip, Math.hypot(p.x - l.x, p.z - l.z));
          last[id] = p;
        }
      }
      expect(slip, `${g} slip`).toBeLessThan(0.0005);
    }
    m.dispose();
  });

  it('sat and curled up asleep, no body vertex goes more than 2 mm under the floor (hair locks 5 mm); asleep its eyes are shut', () => {
    for (const hold of ['sit', 'curl'] as const) {
      const w = new CatWalker({ id: 'k', look: 'kit_shiro', at: [0, 0, 0], yaw: 0 }, () => null, null);
      for (let k = 0; k < 90; k++) w.drive([0, 0, 0], 0, 1 / 60, { hold });
      w.sync(1);
      w.object.updateMatrixWorld(true);
      const mesh = w.model.mesh;
      mesh.skeleton.update();
      const v = new THREE.Vector3();
      let low = Infinity;
      let lowHair = Infinity;
      let high = -Infinity;
      const lockStart = catShape('kit_shiro').lockStart;
      for (let i = 0; i < mesh.geometry.getAttribute('position').count; i++) {
        mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
        if (i < lockStart) low = Math.min(low, v.y);
        else lowHair = Math.min(lowHair, v.y);
        high = Math.max(high, v.y);
      }
      const info = w.info();
      expect(info.mode).toBe(hold);
      expect(info.progress).toBe(1);
      expect(low, `${hold} lowest`).toBeGreaterThan(-0.002);
      // Decision 2026-11-08: thin hair may brush the floor a little more than the body; the coat lies flat there anyway.
      expect(lowHair, `${hold} lowest hair`).toBeGreaterThan(-0.005);
      // Sat up it is taller than standing (the ears about 18 cm); curled it is low (under 12 cm).
      if (hold === 'sit') expect(high).toBeGreaterThan(0.17);
      else expect(high).toBeLessThan(0.12);
      w.dispose();
    }
    const G = gaitRig(new CatModel({ look: 'kit_shiro', shadow: false }).look.rig);
    const base = { t: 1, speed: 0, weights: { walk: 0, stalk: 0, run: 0 }, phases: { walk: 0, stalk: 0, run: 0 }, vy: 0, jump: null, narrow: 0, turn: 0, life: 0, seed: 1, scale: 0.42, pupil: 1, eyeOpen: 0.9, look: null };
    expect(catBodyPlan(G, { ...base, mode: 'curl' }).pose.eyeOpen).toBe(0);
    expect(catBodyPlan(G, { ...base, mode: 'sit' }).pose.eyeOpen).toBeCloseTo(0.9, 6);
  });
});

