import { describe, expect, it } from 'vitest';
import { HumanAnimator, type HumanEvent } from './animator';
import {
  BODY, HUMAN_STATES, STOMP, ankleOf, cycleLength, cycleTime, footPlants, gaitShape, neutralPose, solveGait, solveIdle, solvePeer, solveReach,
  solveRide, solveSit, solveStomp, solveTurn, solveLook, wristOf, POSE_KEYS,
} from './index';
import { BIKE } from './bikeSpec';
import { HumanModel } from './humanModel';

const finite = (p: Record<string, number>): boolean => Object.values(p).every((v) => Number.isFinite(v));

describe('foot plants', () => {
  it('left lands at whole cycles, right at half cycles, in order, and never twice', () => {
    expect(footPlants(0, 1)).toEqual([{ foot: 'R', cycle: 0.5 }, { foot: 'L', cycle: 1 }]);
    expect(footPlants(0.4, 0.6)).toEqual([{ foot: 'R', cycle: 0.5 }]);
    expect(footPlants(0.6, 0.9)).toEqual([]);
    expect(footPlants(1, 1.4)).toEqual([]);
    expect(footPlants(0.999, 1.001)).toEqual([{ foot: 'L', cycle: 1 }]);
    const all = footPlants(0, 10);
    expect(all).toHaveLength(20);
    all.forEach((p, i) => expect(p.foot).toBe(i % 2 === 0 ? 'R' : 'L'));
  });

  it('walking at 1.1 m/s plants every half cycle time, alternating feet (animator events)', () => {
    const model = new HumanModel('officer');
    const anim = new HumanAnimator(model);
    const plants: Array<{ t: number; foot: string }> = [];
    let t = 0;
    for (let i = 0; i < 60 * 8; i++) {
      t += 1 / 60;
      for (const e of anim.update(1 / 60, { state: 'walk', speed: 1.1 }) as HumanEvent[]) if (e.type === 'plant') plants.push({ t, foot: e.foot });
    }
    expect(plants.length).toBeGreaterThanOrEqual(15);
    const half = cycleTime(1.1, model.variant.heavy) / 2;
    for (let i = 1; i < plants.length; i++) {
      const prev = plants[i - 1];
      const cur = plants[i];
      if (!prev || !cur) throw new Error('missing');
      expect(cur.foot).not.toBe(prev.foot);
      expect(Math.abs(cur.t - prev.t - half)).toBeLessThan(1 / 60 + 1e-6);
    }
    model.dispose();
  });

  it('a faster walk plants faster and a jog faster again', () => {
    expect(cycleTime(0.5)).toBeGreaterThan(cycleTime(2.3));
    expect(cycleTime(1.1)).toBeCloseTo(1.05, 2);
    expect(cycleTime(2.5)).toBeCloseTo(0.7, 2);
    expect(cycleLength(1.1)).toBeCloseTo(1.155, 2);
  });
});

describe('gait keeps the feet planted', () => {
  for (const v of [0.5, 1.1, 1.6, 2.3]) {
    it(`the stance foot does not slide or sink at ${v} m/s`, () => {
      const g = gaitShape(v);
      const len = cycleLength(v);
      const p = neutralPose();
      const flatWorld: number[] = [];
      let minY = 9;
      for (let i = 0; i < 400; i++) {
        const c = i / 400;
        solveGait(p, c, v);
        const a = ankleOf(p, 'L');
        minY = Math.min(minY, a.y);
        // Left foot stance fraction k = c / stance; flat foot between `flat` and `heelOff`.
        const k = c / g.stance;
        if (c < g.stance && k > g.flat + 0.02 && k < g.heelOff - 0.02) flatWorld.push(c * len + a.z);
      }
      expect(flatWorld.length).toBeGreaterThan(20);
      const spread = Math.max(...flatWorld) - Math.min(...flatWorld);
      expect(spread).toBeLessThan(0.006);
      // The ankle never goes under the sole line (ankle height 8.5 cm).
      expect(minY).toBeGreaterThan(BODY.ankleY - 0.004);
    });
  }

  it('hips stay reachable: no pose asks for a leg longer than a leg', () => {
    for (const v of [0.35, 1.1, 2.3, 3]) {
      const p = neutralPose();
      for (let i = 0; i < 100; i++) {
        solveGait(p, i / 100, v);
        for (const side of ['L', 'R'] as const) {
          const a = ankleOf(p, side);
          const dz = a.z - p.hipsZ;
          const dy = a.y - (BODY.hipY + p.hipsY);
          expect(Math.hypot(dz, dy)).toBeLessThan(BODY.thigh + BODY.shin);
        }
      }
    }
  });
});

describe('stomp', () => {
  const ankleR = (t: number): { z: number; y: number } => {
    const p = neutralPose();
    solveStomp(p, t);
    return ankleOf(p, 'R');
  };

  it('the wind-up is 0.6 s: the foot lands exactly 0.6 s after the wind-up starts', () => {
    expect(STOMP.windup).toBe(0.6);
    expect(STOMP.contact - 0).toBe(0.6);
    expect(ankleR(0.6).y).toBeCloseTo(BODY.ankleY, 2);
    expect(ankleR(0).y).toBeCloseTo(BODY.ankleY, 2);
  });

  it('the foot rises during the wind-up, hangs high, then falls onto the floor', () => {
    expect(ankleR(0.2).y).toBeGreaterThan(0.25);
    expect(ankleR(0.4).y).toBeGreaterThan(0.5);
    expect(ankleR(0.5).y).toBeGreaterThan(0.5);
    let prev = ankleR(0.5).y;
    for (let t = 0.51; t <= 0.6001; t += 0.01) {
      const y = ankleR(t).y;
      expect(y).toBeLessThanOrEqual(prev + 1e-9);
      prev = y;
    }
    // Planted at the landing spot afterwards.
    expect(ankleR(0.65).z).toBeCloseTo(0.36, 1);
  });

  it('the animator reports the wind-up at 0 and the contact 0.6 s later (within one step)', () => {
    const model = new HumanModel('night_cook');
    const anim = new HumanAnimator(model);
    anim.update(1 / 60, { state: 'idle' });
    const ev: Array<{ t: number; type: string }> = [];
    let t = 0;
    for (let i = 0; i < 120; i++) {
      t += 1 / 60;
      for (const e of anim.update(1 / 60, { state: 'stomp' })) ev.push({ t, type: e.type });
    }
    const wind = ev.find((e) => e.type === 'stomp_windup');
    const hit = ev.filter((e) => e.type === 'stomp_contact');
    expect(wind).toBeDefined();
    expect(hit).toHaveLength(1);
    expect((hit[0]?.t ?? 0) - (wind?.t ?? 0)).toBeGreaterThan(0.6 - 1 / 60 - 1e-6);
    expect((hit[0]?.t ?? 0) - (wind?.t ?? 0)).toBeLessThan(0.6 + 1 / 60 + 1e-6);
    model.dispose();
  });
});

describe('other poses', () => {
  it('every state gives finite numbers', () => {
    for (const st of HUMAN_STATES) {
      const p = neutralPose();
      for (let i = 0; i < 20; i++) {
        const t = i * 0.37;
        if (st === 'walk') solveGait(p, t, 1.1);
        else if (st === 'run') solveGait(p, t, 2.3);
        else if (st === 'turn') solveTurn(p, t, 2);
        else if (st === 'look') solveLook(p, t);
        else if (st === 'peer') solvePeer(p, (i % 5) / 4, t);
        else if (st === 'stomp') solveStomp(p, i * 0.07);
        else if (st === 'reach') solveReach(p, (i % 5) / 4, t);
        else if (st === 'sit') solveSit(p, t);
        else if (st === 'ride') solveRide(p, t, t);
        else solveIdle(p, t);
        expect(finite(p), st).toBe(true);
      }
    }
    expect(POSE_KEYS.length).toBeGreaterThan(30);
  });

  it('standing: both ankles on the floor line, hips about 0.89 m up', () => {
    const p = neutralPose();
    solveIdle(p, 0.3);
    for (const s of ['L', 'R'] as const) expect(ankleOf(p, s).y).toBeCloseTo(BODY.ankleY, 2);
    expect(BODY.hipY + p.hipsY).toBeGreaterThan(0.87);
    expect(BODY.hipY + p.hipsY).toBeLessThan(0.9);
  });

  it('crouch to peer: hips down to about half height, feet on the floor, hands reach the knees', () => {
    const p = neutralPose();
    solvePeer(p, 1, 0);
    expect(BODY.hipY + p.hipsY).toBeLessThan(0.6);
    for (const s of ['L', 'R'] as const) expect(ankleOf(p, s).y).toBeCloseTo(BODY.ankleY, 2);
    expect(wristOf(p, 'L').y).toBeLessThan(0.55);
  });

  it('grab reach: the right wrist gets to the floor target', () => {
    const p = neutralPose();
    solveReach(p, 1, 0, { z: 0.5, y: 0.1 });
    const w = wristOf(p, 'R');
    expect(Math.hypot(w.z - 0.5, w.y - 0.14)).toBeLessThan(0.03);
    for (const s of ['L', 'R'] as const) expect(ankleOf(p, s).y).toBeCloseTo(BODY.ankleY, 2);
  });

  it('sitting at a counter: hips on the stool, feet on the floor, hands at the counter', () => {
    const p = neutralPose();
    solveSit(p, 0, undefined, 0.47, 0.92);
    expect(BODY.hipY + p.hipsY).toBeCloseTo(0.55, 1);
    for (const s of ['L', 'R'] as const) expect(ankleOf(p, s).y).toBeCloseTo(BODY.ankleY, 2);
    const w = wristOf(p, 'L');
    expect(Math.abs(w.y - 0.94)).toBeLessThan(0.04);
  });

  it('riding: the feet follow the pedals and the hands stay on the grips', () => {
    for (let i = 0; i < 12; i++) {
      const crank = i / 12;
      const p = neutralPose();
      solveRide(p, crank, 0);
      const th = crank * Math.PI * 2;
      const pedalL = { z: BIKE.crank.z + BIKE.crankLen * Math.sin(th), y: BIKE.crank.y + BIKE.crankLen * Math.cos(th) };
      const a = ankleOf(p, 'L');
      expect(Math.hypot(a.z - (pedalL.z - 0.12), a.y - (pedalL.y + 0.1))).toBeLessThan(0.02);
      const w = wristOf(p, 'R');
      expect(Math.hypot(w.z - (BIKE.grips.z - 0.03), w.y - (BIKE.grips.y + 0.03))).toBeLessThan(0.03);
    }
  });
});

describe('long coat drape (P2-181)', () => {
  const hemH = (p: ReturnType<typeof neutralPose>, c: number, c2: number): number => {
    const up = p.pelvisPitch + c;
    return BODY.hipY + p.hipsY - 0.34 * Math.cos(up) - 0.25 * Math.cos(up + c2);
  };
  it('walking and standing keep each panel straight (no knee bend)', () => {
    for (const p of [solveGait(neutralPose(), 0.3, 1), solveIdle(neutralPose(), 1.2)]) {
      for (const k of ['coatFL2', 'coatFR2', 'coatBL2', 'coatBR2'] as const) expect(Math.abs(p[k])).toBeLessThan(1e-9);
    }
  });
  it('a deep reach drapes: front flaps along the thighs, lower flaps hang, every hem off the floor', () => {
    const p = solveReach(neutralPose(), 0.78, 0.5, { z: 0.42, y: 0.12 });
    for (const [c, c2, th] of [[p.coatFL, p.coatFL2, p.thighL], [p.coatFR, p.coatFR2, p.thighR]] as const) {
      // The upper flap follows the thigh (a rigid panel stayed 0.4 rad or more off it and opened a tent).
      expect(Math.abs(p.pelvisPitch + c + th)).toBeLessThan(0.3);
      expect(Math.abs(p.pelvisPitch + c + c2)).toBeLessThan(1.2);
      expect(hemH(p, c, c2)).toBeGreaterThan(0.02);
    }
    for (const [c, c2] of [[p.coatBL, p.coatBL2], [p.coatBR, p.coatBR2]] as const) {
      // The back hangs over the seat, then the lower flap tips out along the floor only as far as the hem needs.
      expect(p.pelvisPitch + c).toBeLessThan(0.7);
      expect(hemH(p, c, c2)).toBeGreaterThan(0.02);
      expect(hemH(p, c, c2)).toBeLessThan(0.06);
    }
  });
});
