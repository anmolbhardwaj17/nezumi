import { describe, expect, it } from 'vitest';
import type { Vec3Tuple } from '../../core/events';
import { lightLevel, type LightSource } from '../../systems/light';
import { perceive } from '../ai/perception';
import { ESCALATION, NOTICE_FLOOR, THRESHOLDS } from '../ai/tuning';
import { CAMP, CampMind, LampFlicker, PatrolRoute, PatrolWalker, lampBeam, whistleCalls, type CampFoe } from './camp';
import { CAMP_LAB } from '../../world/regions/camp_lab';

const DT = 1 / 60;
const dark = { light: 0.1, occluded: () => false };
const flat = (a: Vec3Tuple, b: Vec3Tuple): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** The seconds a constant sight rate takes from 0 to alert through the escalation bands. */
function expectedAlert(rate: number): number {
  let t = 0;
  let lo = 0;
  for (const band of ESCALATION) {
    const hi = Math.min(THRESHOLDS.alert, band.below);
    if (hi > lo) t += (hi - lo) / (rate * band.speed);
    lo = hi;
    if (lo >= THRESHOLDS.alert) break;
  }
  return t;
}

/** A sentry on a 1.5 m tower at the origin facing +z, its lens at the head, aimed at a floor point `aim` m out. */
function sentryRig(aim = 4): { feet: Vec3Tuple; lens: Vec3Tuple; aimPt: Vec3Tuple; src: LightSource; on: { k: number } } {
  const feet: Vec3Tuple = [0, 1.5, 0];
  const lens: Vec3Tuple = [0, 1.6, 0.12];
  const aimPt: Vec3Tuple = [0, 0, aim];
  const b = lampBeam(lens, aimPt);
  const on = { k: 1 };
  const src: LightSource = {
    kind: 'spot',
    pos: lens,
    dir: b.dir,
    get intensity() {
      return CAMP.lamp.intensity * on.k;
    },
    distance: CAMP.lamp.range,
    decay: CAMP.lamp.decay,
    angle: CAMP.lamp.angle,
    penumbra: CAMP.lamp.penumbra,
  };
  return { feet, lens, aimPt, src, on };
}

describe('patrol route and walker (P5-006)', () => {
  it('walks the camp_lab loop at 1.0 m/s and stops 2 s at every corner', () => {
    const route = new PatrolRoute(CAMP_LAB.patrol);
    expect(route.length).toBeCloseTo(2 * (2.4 + 3.0), 6);
    const w = new PatrolWalker(route, 0.9);
    const stops: Array<{ t: number; corner: number; s: number }> = [];
    let t = 0;
    let lastS = w.s;
    let pausedFor = 0;
    for (let i = 0; i < Math.round(40 / DT); i++) {
      const was = w.walking;
      w.step(DT);
      t += DT;
      if (was && !w.walking) stops.push({ t, corner: w.corner, s: w.s });
      if (!was && !w.walking) {
        // Standing still while it looks round.
        expect(w.s).toBeCloseTo(lastS, 9);
        pausedFor += DT;
      } else {
        const moved = route.wrap(w.s - lastS);
        if (moved > 0) expect(moved / DT).toBeLessThanOrEqual(CAMP.patrol.speed + 1e-6);
      }
      lastS = w.s;
    }
    // The first corner (SE) is 1.5 m on: reached about 1.5 s in; then a corner every leg plus 2 s.
    expect(stops[0]?.corner).toBe(1);
    expect(stops[0]?.t ?? 0).toBeGreaterThan(1.45);
    expect(stops[0]?.t ?? 0).toBeLessThan(1.57);
    for (let k = 1; k < stops.length; k++) {
      const leg = k % 2 === 1 ? 3.0 : 2.4;
      expect((stops[k]?.t ?? 0) - (stops[k - 1]?.t ?? 0)).toBeCloseTo(leg + CAMP.patrol.pause, 1);
    }
    expect(stops.map((s) => s.corner).slice(0, 5)).toEqual([1, 2, 3, 0, 1]);
    expect(pausedFor).toBeGreaterThan(stops.length * CAMP.patrol.pause - 2.1);
  });

  it('a pair keeps its gap: the partner a body behind on the route, never closer than the corner chord, never farther', () => {
    const route = new PatrolRoute(CAMP_LAB.patrol);
    const w = new PatrolWalker(route, 0.9);
    let minGap = Infinity;
    let maxGap = 0;
    let pausedTogether = 0;
    let prevB: Vec3Tuple = route.at(w.s - CAMP.patrol.gap).pos;
    for (let i = 0; i < Math.round(60 / DT); i++) {
      const was = w.walking;
      w.step(DT);
      const a = w.pose().pos;
      const b = route.at(w.s - CAMP.patrol.gap).pos;
      const g = flat(a, b);
      minGap = Math.min(minGap, g);
      maxGap = Math.max(maxGap, g);
      // While the lead looks round at a corner the partner stands too.
      if (!was && !w.walking) {
        expect(flat(b, prevB)).toBeLessThan(1e-9);
        pausedTogether += DT;
      }
      prevB = b;
    }
    // Round a right angle corner the straight gap dips to gap / sqrt 2 at most; on a leg it is the gap.
    expect(maxGap).toBeLessThanOrEqual(CAMP.patrol.gap + 1e-6);
    expect(maxGap).toBeGreaterThan(CAMP.patrol.gap - 1e-3);
    expect(minGap).toBeGreaterThanOrEqual(CAMP.patrol.gap / Math.SQRT2 - 1e-3);
    expect(pausedTogether).toBeGreaterThan(10);
  });

  it('nearest finds the station of a point beside the loop', () => {
    const route = new PatrolRoute(CAMP_LAB.patrol);
    const s = route.nearest([3.5, 0, -1.2]);
    expect(route.at(s).pos[0]).toBeCloseTo(3.5, 6);
    expect(route.at(s).pos[2]).toBeCloseTo(-1.5, 6);
  });
});

describe('the sentry lamp flicker (P5-006)', () => {
  it('goes out for 1.5 s every 6 to 9 s, after a 0.4 s sputter', () => {
    const f = new LampFlicker('tower_a');
    const gaps: Array<{ start: number; len: number }> = [];
    let prev = f.phase;
    let start = 0;
    let sputterStart = -1;
    for (let i = 0; i < Math.round(90 / DT); i++) {
      f.advance(DT);
      const ph = f.phase;
      if (ph === 'sputter' && prev === 'on') sputterStart = f.t;
      if (ph === 'gap' && prev !== 'gap') {
        start = f.t;
        expect(start - sputterStart).toBeCloseTo(CAMP.lamp.flicker.sputter, 1);
      }
      if (ph !== 'gap' && prev === 'gap') gaps.push({ start, len: f.t - start });
      if (ph === 'gap') expect(f.factor).toBe(0);
      else expect(f.factor).toBeGreaterThan(0.1);
      prev = ph;
    }
    expect(gaps.length).toBeGreaterThanOrEqual(8);
    for (const g of gaps) expect(g.len).toBeCloseTo(CAMP.lamp.flicker.gap, 1);
    for (let k = 1; k < gaps.length; k++) {
      const lit = (gaps[k]?.start ?? 0) - (gaps[k - 1]?.start ?? 0) - CAMP.lamp.flicker.gap;
      expect(lit).toBeGreaterThanOrEqual(6 - 0.05);
      expect(lit).toBeLessThanOrEqual(9 + 0.05);
    }
  });

  it('seek puts the next gap where staging asks', () => {
    const f = new LampFlicker('tower_b');
    f.seek('gap', 0.5);
    expect(f.phase).not.toBe('gap');
    expect(f.nextGapIn).toBeCloseTo(0.5, 6);
    f.advance(0.6);
    expect(f.phase).toBe('gap');
    expect(f.gapLeft).toBeCloseTo(CAMP.lamp.flicker.gap - 0.1, 6);
  });
});

describe('camp senses on the shared meter (P5-006)', () => {
  const foeAt = (pos: Vec3Tuple, movement: CampFoe['movement']): CampFoe => ({ pos, movement, hidden: false, out: false });

  it('a still rat in shadow 3 m in front of a grunt is not seen (under the notice floor); a walking one is', () => {
    const m = new CampMind('grunt');
    const self = { pos: [0, 0, 0] as Vec3Tuple, yaw: 0, scale: 1.18 };
    for (let i = 0; i < Math.round(10 / DT); i++) m.sense(DT, self, foeAt([0, 0, 3], 'still'), dark, null);
    expect(m.last?.reason).toBe('seen');
    expect(m.last?.rate ?? 1).toBeLessThan(NOTICE_FLOOR);
    expect(m.meter.value).toBe(0);
    expect(m.act).toBe('patrol');
    // A sentry's wide cone in the shade does no better.
    const s = new CampMind('sentry');
    const top = { pos: [0, 1.5, 0] as Vec3Tuple, yaw: 0, scale: 1.14 };
    for (let i = 0; i < Math.round(10 / DT); i++) s.sense(DT, top, foeAt([0, 0, 3], 'still'), dark, null);
    expect(s.meter.value).toBe(0);
    // Walking in the same shade the grunt notices him (suspicious within 4 s).
    const w = new CampMind('grunt');
    let t = 0;
    while (w.meter.state === 'unaware' && t < 10) {
      w.sense(DT, self, foeAt([0, 0, 3], 'walk'), dark, null);
      t += DT;
    }
    expect(w.meter.state).toBe('suspicious');
    expect(t).toBeLessThan(4);
    expect(w.act).toBe('wary');
  });

  it('a walking rat in the lamp cone 3 m out fills the sentry to alert in the expected time (about 1.8 s), lit by the lamp', () => {
    const rig = sentryRig(3);
    const ratPos: Vec3Tuple = [0, 0, 3];
    const light = lightLevel(ratPos, [rig.src], 0.08, () => false);
    expect(light).toBeGreaterThan(0.55);
    const beam = lampBeam(rig.lens, rig.aimPt);
    const m = new CampMind('sentry');
    const self = { pos: rig.feet, yaw: 0, scale: 1.14 };
    const env = { light, occluded: () => false };
    const rate = perceive(m.observer(self, beam), { pos: ratPos, movement: 'walk', hidden: false }, env).rate;
    const want = expectedAlert(rate);
    // About 1.8 s from unaware to alert (suspicious in about 0.35 s): the HUD eye fills while he can still step out.
    expect(want).toBeGreaterThan(1.2);
    expect(want).toBeLessThan(2.4);
    let t = 0;
    while (m.meter.state !== 'alert' && t < 10) {
      m.sense(DT, self, foeAt(ratPos, 'walk'), env, beam);
      t += DT;
    }
    expect(m.meter.state).toBe('alert');
    expect(Math.abs(t - want)).toBeLessThan(2.5 * DT);
    // Beyond the lamp's 7 m of light but inside its 12 m sight a running rat is still seen down the beam (in the dark, much
    // slower); without the beam the 6 m eyes do not reach him at all.
    const far: Vec3Tuple = [0, 0, 10];
    const beamFar = lampBeam(rig.lens, [0, 0, 10]);
    const farLight = lightLevel(far, [rig.src], 0.08, () => false);
    const farP = perceive(m.observer(self, beamFar), { pos: far, movement: 'sprint', hidden: false }, { light: farLight, occluded: () => false });
    expect(farP.reason).toBe('seen');
    expect(farP.rate).toBeGreaterThan(NOTICE_FLOOR);
    expect(farP.rate).toBeLessThan(rate / 2);
    expect(perceive(m.observer(self, null), { pos: far, movement: 'sprint', hidden: false }, { light: farLight, occluded: () => false }).reason).toBe('out_of_range');
  });

  it('the flicker gap lowers sight to the shade value: no beam, no lamp light, the same rate as a rat standing in the dark', () => {
    const rig = sentryRig(3);
    const ratPos: Vec3Tuple = [0, 0, 3];
    const ambient = 0.08;
    const m = new CampMind('sentry');
    const self = { pos: rig.feet, yaw: 0, scale: 1.14 };
    const lit = perceive(m.observer(self, lampBeam(rig.lens, rig.aimPt)), { pos: ratPos, movement: 'walk', hidden: false }, { light: lightLevel(ratPos, [rig.src], ambient, () => false), occluded: () => false }).rate;
    // The gap: the flicker's factor is 0, so the source gives nothing and the sentry has no beam.
    const f = new LampFlicker('tower_a');
    f.seek('gap', 0);
    f.advance(0.2);
    expect(f.phase).toBe('gap');
    rig.on.k = f.factor;
    const lightGap = lightLevel(ratPos, [rig.src], ambient, () => false);
    expect(lightGap).toBeCloseTo(ambient, 9);
    const gap = perceive(m.observer(self, null), { pos: ratPos, movement: 'walk', hidden: false }, { light: lightGap, occluded: () => false }).rate;
    const shade = perceive(m.observer(self, null), { pos: ratPos, movement: 'walk', hidden: false }, { light: ambient, occluded: () => false }).rate;
    expect(gap).toBeCloseTo(shade, 12);
    expect(lit).toBeGreaterThan(gap * 6);
  });

  it('an alert sentry whistles once; rivals within 12 m are called to hunt, those beyond are not', () => {
    const s = new CampMind('sentry');
    const self = { pos: [0, 1.5, 0] as Vec3Tuple, yaw: 0, scale: 1.14 };
    const lit = { light: 0.9, occluded: () => false };
    for (let i = 0; i < Math.round(4 / DT); i++) s.sense(DT, self, foeAt([0, 0, 2.5], 'sprint'), lit, lampBeam([0, 1.6, 0.12], [0, 0, 2.5]));
    const whistles = s.events.filter((e) => e.kind === 'whistle');
    expect(whistles.length).toBe(1);
    expect(s.events.some((e) => e.kind === 'bark' && e.state === 'whistle')).toBe(true);
    expect(s.act).toBe('track');
    const at = (whistles[0] as { at: Vec3Tuple }).at;
    const grunts = [
      { id: 'near', pos: [5, 0, 0] as Vec3Tuple },
      { id: 'edge', pos: [0, 0, 11.85] as Vec3Tuple },
      { id: 'over', pos: [0, 0, 12.2] as Vec3Tuple },
      { id: 'far', pos: [-20, 0, 0] as Vec3Tuple },
    ].map((g) => ({ ...g, mind: new CampMind('grunt') }));
    const called = whistleCalls(self.pos, grunts.map((g) => ({ id: g.id, pos: g.pos, act: g.mind.act })), CAMP.whistle.call);
    expect(called.sort()).toEqual(['edge', 'near']);
    for (const g of grunts) if (called.includes(g.id)) g.mind.called(at);
    expect(grunts.find((g) => g.id === 'near')?.mind.act).toBe('hunt');
    expect(grunts.find((g) => g.id === 'edge')?.mind.act).toBe('hunt');
    expect(grunts.find((g) => g.id === 'over')?.mind.act).toBe('patrol');
    expect(grunts.find((g) => g.id === 'far')?.mind.act).toBe('patrol');
    // A downed rat and one already hunting are not called again.
    expect(whistleCalls(self.pos, [{ id: 'd', pos: [1, 0, 0], act: 'down' }, { id: 'h', pos: [1, 0, 0], act: 'hunt' }])).toEqual([]);
  });

  it('a found stunned body makes the patrol investigate, never alert', () => {
    const m = new CampMind('grunt');
    const self = { pos: [0, 0, 0] as Vec3Tuple, yaw: 0, scale: 1.18 };
    const body = { id: 'gori', pos: [0.3, 0, 2.2] as Vec3Tuple, down: true, scale: 1.18 };
    m.sense(DT, self, null, dark, null, [body]);
    expect(m.act).toBe('investigate');
    expect(m.meter.state).toBe('investigating');
    expect(m.meter.value).toBeLessThan(THRESHOLDS.alert);
    expect(m.goal).toEqual(body.pos);
    expect(m.bodyGoal).toBe(true);
    expect(m.events.some((e) => e.kind === 'body' && e.id === 'gori')).toBe(true);
    expect(m.events.some((e) => e.kind === 'bark' && e.state === 'body_found')).toBe(true);
    // It keeps seeing the body: no more meter from it, never alert; at the body it looks round, then goes back calm.
    let maxV = m.meter.value;
    for (let i = 0; i < Math.round(3 / DT); i++) {
      m.sense(DT, self, null, dark, null, [body]);
      maxV = Math.max(maxV, m.meter.value);
    }
    expect(maxV).toBeLessThan(THRESHOLDS.alert);
    m.arrived();
    expect(m.act).toBe('look');
    for (let i = 0; i < Math.round((CAMP.investigate.look + 0.1) / DT); i++) {
      m.sense(DT, self, null, dark, null, [body]);
      m.stepLook(DT);
    }
    expect(m.act).toBe('return');
    expect(m.meter.value).toBeLessThanOrEqual(CAMP.calm + 1e-9);
    expect(m.events.some((e) => e.kind === 'act' && e.to === 'hunt')).toBe(false);
    m.returned();
    expect(m.act).toBe('patrol');
    // A body out of sight (behind it) is not found.
    const n = new CampMind('grunt');
    n.sense(DT, self, null, dark, null, [{ ...body, pos: [0, 0, -2] }]);
    expect(n.act).toBe('patrol');
  });

  it('hears a sprint 2 m off, not through masking at half; a sneak only right beside it', () => {
    const self = { pos: [0, 0, 0] as Vec3Tuple, yaw: 0, scale: 1.18 };
    const sprint = { kind: 'step' as const, pos: [0, 0, -2] as Vec3Tuple, radius: 2.4, lure: false, source: 'player' };
    expect(new CampMind('grunt').hear(sprint, self, [])).toBeGreaterThan(0);
    expect(new CampMind('grunt').hear(sprint, self, [{ center: [0, 0, 0], radius: 3, factor: 0.5 }])).toBe(0);
    const sneak = { ...sprint, radius: 0.28 };
    expect(new CampMind('grunt').hear(sneak, self, [])).toBe(0);
    expect(new CampMind('grunt').hear({ ...sneak, pos: [0, 0, -0.1] }, self, [])).toBeGreaterThan(0);
  });

  it('a pair shares an alarm: the partner raised to the same meter at the same spot', () => {
    const a = new CampMind('grunt');
    const b = new CampMind('grunt');
    a.meter.stimulate(0.65, [1, 0, 2]);
    b.share(a.meter.value, [1, 0, 2]);
    expect(b.meter.state).toBe('investigating');
    expect(b.act).toBe('investigate');
    expect(b.goal).toEqual([1, 0, 2]);
  });
});
