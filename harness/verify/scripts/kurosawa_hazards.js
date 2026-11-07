// P6-029 the Kurosawa roof's hazards (GAME.md "Chapter 5 systems", Boss: Shiro). Page side, lockstep, night storm, real input for the teeth. window.__roofHaz.case:
//   lab     three bolts with a let go (real gnaw input, the progress kept), the third starts the creak and only the third, the lane on, a 6 frame sequence
//           at the boss camera's arm (kurosawa_haz_seq_<view>_<n>), the letter lands, the roof shakes, colliders swapped; a pounce into a tank leg and three into the
//           mast (slam events, antenna_bent, the mast's top moved); Shiro on the slick slides; a restart keeps the bolts; a fresh one clears. Perf: what the views add.
//   lane    the lane's edge: a rat just outside each side is safe, one just inside is knocked out, on the roof and on the catwalk, a dodge does not save it.
//   lens    the fall with the follow camera at three arms and three stands with the arm over the lane: the panel is never within the lens (FAILS under 1.75 cm, the near plane's corner at the rig's tightest).
//   neon    the roof before and after with the same view: the light and shadow the letter leaves (kurosawa_haz_after_*), read as mean colour of the roof under the sign.
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__roofHaz || { case: 'lab' };
const log = [];
const note = (s) => log.push(s);
const fail = (reason, extra = {}) => ({ ok: false, reason, log, haz: D.region('kurosawa'), ...extra });
const H = (a) => D.region('kurosawa', a);
const G = (a) => D.region('shiroBoss', a);
const now = () => S.clock().t;
const since = (t, type, sub) => D.events().filter((e) => e.t > t && e.type === type && (!sub || e.data?.type === sub));
const EAST = Math.PI / 2;
const WEST = -Math.PI / 2;
const haru = () => D.state().player;
const place = async (feet, yaw, extra = {}) => {
  D.region('cameraPlace', { feet, yaw, pitch: 0.3, ...extra });
  await S.waitSim(0.25);
};
const until = (what, fn, sec) => S.until(what, fn, sec);

D.input('move', [0, 0]);
D.ui('setting', { path: 'access.subtitles', value: false });
D.region('aiCones', { on: false });
D.region('gusts', { debris: false });
const info0 = H({});
const L = info0.lane;
const STANDS = [
  ['bolt_a', [16.44, 0.9, 5.6]],
  ['bolt_b', [16.44, 0.9, 7.1]],
  ['bolt_c', [16.44, 0.9, 8.6]],
];

/** Teeth on a bolt for `sec` of sim, real input. */
async function bite(sec) {
  D.input('gnaw', true);
  await S.waitSim(sec);
  D.input('gnaw', false);
  await S.waitSim(0.15);
}

/** The two views of the sequence: the boss camera's arm behind a rat out of the lane, and the wide one. */
async function shootBoth(n) {
  const c = D.region('cameraInfo');
  await S.shot(`kurosawa_haz_seq_follow_${n}`);
  D.setCamera({ pos: [9.6, 1.5, 10.6], target: [15.0, 1.1, 7.1] });
  await S.waitSim(0.0001);
  await S.shot(`kurosawa_haz_seq_wide_${n}`);
  D.region('cameraPlace', {});
  return c;
}

if (C.case === 'lab') {
  D.hud(true);
  // The bolts: a, with a let go half way; the prompt in reach.
  await place(STANDS[0][1], EAST);
  const ui0 = D.ui('state').hud;
  note(`prompt at a bolt: ${JSON.stringify(ui0.prompt ?? ui0.prompts ?? null)}`);
  const t0 = now();
  await bite(1.4);
  const a1 = D.region('gnaw').amounts.bolt_a;
  await S.waitSim(1.0);
  const a2 = D.region('gnaw').amounts.bolt_a;
  note(`bolt_a after 1.4 s: ${a1?.toFixed(3)}, 1 s after the let go: ${a2?.toFixed(3)}`);
  if (!(a1 > 0.35 && a1 < 0.6)) return fail(`bolt_a ${a1} after 1.4 s of teeth at 3 s a bolt`);
  if (a1 !== a2) return fail('the let go lost progress');
  await S.shot('kurosawa_haz_bite');
  await bite(1.8);
  if (H({}).cut !== 1) return fail('bolt_a is not cut after 3.2 s of teeth');
  await S.shot('kurosawa_haz_bolt_off');
  if (H({}).letter !== 'up') return fail('the first bolt moved the letter');
  await place(STANDS[1][1], EAST);
  await bite(3.2);
  if (H({}).cut !== 2 || H({}).letter !== 'up') return fail(`after two bolts: ${JSON.stringify(H({}))}`);
  await place(STANDS[2][1], EAST);
  D.input('gnaw', true);
  await until('the third bolt', () => H({}).letter === 'creak', 5);
  const t3 = since(t0, 'roof:hazard', 'creak')[0].t;
  D.input('gnaw', false);
  const evs = since(t0, 'roof:hazard').map((e) => e.data.type);
  note(`events so far: ${[...new Set(evs)].join(', ')}, bolt_cut ${evs.filter((x) => x === 'bolt_cut').length}`);
  // What a rat at the bolts sees as it starts: the lane under its feet on the deck, the letter leaning over it.
  await S.waitSim(0.3);
  await S.shot('kurosawa_haz_creak_catwalk');
  D.region('cameraPlace', { camYaw: Math.PI * 0.72, pitch: 0.55 });
  await S.waitSim(0.0001);
  await S.shot('kurosawa_haz_creak_catwalk_up');
  // The rat stands clear on the roof north of the lane, looking across it at the sign, for the sequence.
  await place([13.2, 0, L.z1 + 0.6], 2.3, { camYaw: 2.3 });
  const seqAt = [0.95, 1.4, 1.85, 2.6, 2.85, 3.4];
  const frames = [];
  for (let n = 0; n < seqAt.length; n++) {
    await S.waitSim(Math.max(0.001, t3 + seqAt[n] - now()));
    const h = H({});
    frames.push({ n: n + 1, t: +(now() - t3).toFixed(2), letter: h.letter, angle: h.angle, lane: h.view.lane, level: h.view.level });
    await shootBoth(n + 1);
  }
  note(`sequence ${JSON.stringify(frames)}`);
  const f = frames;
  if (f[0].letter !== 'creak' || !f[0].lane) return fail('the first frame has no creak or no lane', { frames });
  if (f[2].letter !== 'creak' || !(f[2].angle > 0.03)) return fail('the letter does not lean in the creak', { frames });
  if (f[3].letter !== 'fall') return fail('the fourth frame is not the fall', { frames });
  if (f[5].letter !== 'down') return fail('the sixth frame is not down', { frames });
  const end = H({});
  if (end.colliders.upright || !end.colliders.down) return fail('colliders did not swap', { end });
  const fell = since(t3, 'roof:hazard');
  const tFall = fell.find((e) => e.data.type === 'fall');
  const tDown = fell.find((e) => e.data.type === 'down');
  note(`creak to fall ${(tFall.t - t3).toFixed(2)} s, fall to down ${(tDown.t - tFall.t).toFixed(2)} s`);
  if (!tFall || !tDown || Math.abs(tFall.t - t3 - 2) > 0.1) return fail('the creak is not 2 s', { fell });
  if (D.state().player.knockedOut) return fail('the rat out of the lane was knocked out');
  await S.waitSim(1);
  await S.shot('kurosawa_haz_down_follow');
  D.setCamera({ pos: [9.6, 1.5, 10.6], target: [15.0, 0.6, 7.1] });
  await S.waitSim(0.0001);
  await S.shot('kurosawa_haz_down_wide');
  D.setCamera({ pos: [13.3, 0.5, 3.6], target: [15.0, 0.5, 7.0] });
  await S.waitSim(0.0001);
  await S.shot('kurosawa_haz_down_near');
  D.region('cameraPlace', {});

  // The fallen letter is a floor: a rat walks on it.
  const onTop = D.region('kurosawa').colliders;
  note(`colliders ${JSON.stringify(onTop)}`);

  // A restart keeps the bolts, the last back to a third.
  H({ op: 'reset', keep: true });
  await S.waitSim(0.1);
  const r1 = H({});
  note(`restart keep: ${JSON.stringify(r1.bolts)} ${r1.letter}`);
  if (r1.letter !== 'up' || !r1.colliders.upright || r1.cut !== 2) return fail('a kept restart did not stand the letter up with two bolts cut', { r1 });
  const last1 = Object.entries(r1.bolts).find(([, b]) => !b.cut);
  if (!last1 || Math.abs(last1[1].k - 2 / 3) > 0.01) return fail('the last bolt did not go back to a third of its teeth', { r1 });
  await place(STANDS[2][1], EAST);
  const tb = now();
  await bite(1.2);
  if (H({}).letter !== 'creak') return fail(`1.2 s of teeth did not finish the kept bolt: ${JSON.stringify(H({}).bolts)}`);
  note(`the kept bolt took ${(since(tb, 'roof:hazard', 'bolt_cut')[0].t - tb).toFixed(2)} s`);
  H({ op: 'reset' });
  await S.waitSim(0.1);
  const r2 = H({});
  if (r2.cut !== 0 || r2.bolts.bolt_a.k !== 0 || D.region('gnaw').amounts.bolt_a !== 0) return fail('a fresh restart left the bolts', { r2 });

  // A slam: a pounce whose path ends in a tank leg.
  await place([11.0, 0, 7.0], EAST);
  G({ op: 'spawn', at: [12.5, 0, 3.2], yaw: EAST, id: 'shiro_boss', fight: true });
  await S.waitSim(0.2);
  const ts = now();
  const p1 = H({ op: 'slam', to: [13.6, 0, 3.2] });
  note(`pounce at the leg: ${JSON.stringify({ started: p1.started, post: p1.post })}`);
  if (p1.post !== 'leg_nw' || !p1.started) return fail('the pounce path did not end in leg_nw', { p1 });
  D.setCamera({ pos: [11.8, 0.7, 1.8], target: [13.3, 0.4, 3.2] });
  await S.waitSim(1.2);
  await S.shot('kurosawa_haz_slam_leg');
  await until('the slam', () => since(ts, 'roof:hazard', 'slam').length > 0, 3);
  const se = since(ts, 'roof:hazard', 'slam')[0];
  const ss = since(ts, 'shiro:boss', 'slam')[0];
  note(`slam event ${JSON.stringify(se.data)}, shiro ${JSON.stringify(ss?.data)}`);
  if (se.data.data.post !== 'leg_nw') return fail('no slam on leg_nw', { se });
  // A pounce that ends in nothing is no slam.
  G({ op: 'remove' });
  G({ op: 'spawn', at: [12.5, 0, 4.4], yaw: EAST, id: 'shiro_boss', fight: true });
  await S.waitSim(0.2);
  const tn = now();
  const p0 = H({ op: 'slam', to: [14.0, 0, 4.4] });
  await S.waitSim(2.0);
  if (p0.post !== null || since(tn, 'roof:hazard', 'slam').length) return fail('a pounce into nothing was a slam', { p0 });
  // Three on the mast.
  D.setCamera({ pos: [11.6, 1.2, 10.6], target: [15.7, 4.2, 14.0] });
  await S.waitSim(0.0001);
  await S.shot('kurosawa_haz_mast_0');
  for (let i = 0; i < 3; i++) {
    G({ op: 'remove' });
    G({ op: 'spawn', at: [14.6, 0, 13.98], yaw: EAST, id: 'shiro_boss', fight: true });
    await S.waitSim(0.2);
    const tm = now();
    const m = H({ op: 'slam', to: [15.72, 0, 13.98] });
    if (m.post !== 'mast') return fail('the pounce path did not end in the mast', { m });
    await until('the mast slam', () => since(tm, 'roof:hazard', 'antenna_bent').length > 0, 3);
    if (i === 0) await S.shot('kurosawa_haz_mast_shudder');
    await S.waitSim(1.1);
  }
  const mh = H({});
  note(`after three: bends ${mh.bends}, top ${JSON.stringify(mh.bent)}, slams ${mh.slams}`);
  if (mh.bends !== 3) return fail('the mast did not bend three times', { mh });
  await S.shot('kurosawa_haz_mast_3');

  // The slick: Shiro in the pocket when the letter lands.
  H({ op: 'reset' });
  G({ op: 'remove' });
  G({ op: 'spawn', at: [18.2, 0, 2.2], yaw: WEST, id: 'shiro_boss', fight: true });
  await place([11.0, 0, 11.0], EAST);
  await S.waitSim(0.2);
  const tk = now();
  H({ op: 'fall' });
  await until('the slide', () => since(tk, 'roof:hazard', 'slide').length > 0, 5);
  D.setCamera({ pos: [16.6, 1.0, 3.6], target: [19.5, 0.1, 2.2] });
  await S.waitSim(0.5);
  await S.shot('kurosawa_haz_slide');
  await until('the claws', () => G().act === 'hang_claws', 3);
  await S.shot('kurosawa_haz_slide_hang');
  note(`slide ${JSON.stringify(since(tk, 'roof:hazard', 'slide')[0].data)}, act ${G().act}`);
  G({ op: 'remove' });
  H({ op: 'reset' });

  // Perf: the views on and off from the wide view, with the lane and the crash's fx up.
  await place([11.0, 0, 11.0], EAST);
  D.hud(false);
  D.setCamera({ pos: [9.6, 1.5, 10.6], target: [15.0, 1.1, 7.1] });
  H({ op: 'views', on: false });
  await S.waitSim(0.1);
  const base = await D.region('drawStats');
  H({ op: 'views', on: true });
  await S.waitSim(0.05);
  const still = await D.region('drawStats');
  H({ op: 'fall' });
  await S.waitSim(1.0);
  const creak = await D.region('drawStats');
  await until('the landing', () => H({}).letter === 'down', 4);
  await S.waitSim(0.1);
  const crash = await D.region('drawStats');
  const sum = (s) => ({ calls: Object.values(s.passes).reduce((x, p) => x + p.calls, 0), triangles: Object.values(s.passes).reduce((x, p) => x + p.triangles, 0), main: s.passes.main?.calls ?? null });
  const B = sum(base);
  const res = { base: B, still: sum(still), creak: sum(creak), crash: sum(crash) };
  const added = Math.max(res.still.calls, res.creak.calls, res.crash.calls) - B.calls;
  note(`perf ${JSON.stringify(res)}, added at most ${added} calls`);
  H({ op: 'reset' });
  D.hud(true);
  if (added > 4) return fail(`the hazards add ${added} draw calls`, { res });
  return { ok: true, log, perf: res, frames };
}

if (C.case === 'lane') {
  D.hud(false);
  const rows = [
    // A name, the rat's feet, knocked out or not.
    ['west out', [L.x0 - 0.05, 0, 7.1], false],
    ['west in', [L.x0 + 0.05, 0, 7.1], true],
    ['north out', [14.0, 0, L.z1 + 0.05], false],
    ['north in', [14.0, 0, L.z1 - 0.05], true],
    ['south out', [14.0, 0, L.z0 - 0.05], false],
    ['south in', [14.0, 0, L.z0 - -0.05], true],
    ['catwalk in', [16.4, 0.9, 7.1], true],
    ['catwalk north out', [16.4, 0.9, L.z1 + 0.05], false],
    ['catwalk south out', [16.4, 0.9, L.z0 - 0.05], false],
    ['behind the sign', [17.6, 0, 7.1], false],
  ];
  const out = [];
  // A sneak: the wind does not move him off his mark.
  D.input('sneak', true);
  for (const [name, feet, ko] of rows) {
    H({ op: 'reset' });
    D.region('health', { refill: true });
    await place(feet, EAST);
    const t = now();
    H({ op: 'fall' });
    await until(`${name}: the landing`, () => H({}).letter === 'down', 5);
    await S.waitSim(0.2);
    const hit = since(t, 'roof:hazard', 'knockout').length > 0;
    const hurt = since(t, 'player:hurt').length > 0;
    const s = D.state().player;
    out.push({ name, feet, ko: hit, hurt, knocked: s.knockedOut, grounded: s.grounded, at: s.pos.map((n) => +n.toFixed(3)) });
    if (hit !== ko || hurt !== ko) return fail(`${name}: knock out ${hit}, hurt ${hurt}, wanted ${ko}`, { out });
    await until(`${name}: back up`, () => !D.state().player.knockedOut, 6);
  }
  note(`lane rows ${JSON.stringify(out)}`);
  // A dodge at the instant does not save a rat.
  H({ op: 'reset' });
  D.region('health', { refill: true });
  await place([14.0, 0, 7.1], EAST);
  const t = now();
  H({ op: 'fall' });
  await until('just before the landing', () => H({}).letter === 'fall' && H({}).letterT > 0.92, 5);
  D.input('dodge', true);
  await S.waitSim(0.2);
  D.input('dodge', false);
  if (!since(t, 'player:hurt').length) return fail('a dodge saved the rat under the letter');
  await until('back up', () => !D.state().player.knockedOut, 6);
  // P6-031: a hit just before the landing does not save him either: the letter goes through the 0.8 s hit window, so a knock out event always has a knock out under it.
  H({ op: 'reset' });
  D.region('health', { refill: true });
  await place([14.0, 0, 7.1], EAST);
  const tw = now();
  H({ op: 'fall' });
  await until('just before the landing', () => H({}).letter === 'fall' && H({}).letterT > 0.92, 5);
  D.region('damage', { n: 1, source: 'test' });
  await until('the landing', () => H({}).letter === 'down', 3);
  await S.waitSim(0.15);
  const windowHit = since(tw, 'roof:hazard', 'knockout').length;
  if (windowHit !== 1 || D.state().player.knockedOut !== true) return fail('the hit window saved the rat under the letter', { windowHit, knocked: D.state().player.knockedOut });
  note('a rat in the hit window at the landing is knocked out: event and knock out agree');
  await until('back up', () => !D.state().player.knockedOut, 6);
  H({ op: 'reset' });
  return { ok: true, log, rows: out };
}

if (C.case === 'lens') {
  D.hud(false);
  // Each stand is outside the lane with the camera's arm reaching over it: the panel comes down across the arm.
  const stands = [
    { name: 'north', feet: [14.6, 0, L.z1 + 0.25], camYaw: 0.1 },
    { name: 'south', feet: [14.0, 0, L.z0 - 0.25], camYaw: Math.PI - 0.1 },
    { name: 'west', feet: [L.x0 - 0.7, 0, 7.1], camYaw: WEST + Math.PI + 0 },
    // Two rats it lands on: the view at the knock out.
    { name: 'under_tip', feet: [L.x0 + 0.1, 0, 7.1], camYaw: EAST, hit: true },
    { name: 'under_mid', feet: [14.6, 0, 7.1], camYaw: 0.4, hit: true },
    { name: 'catwalk', feet: [16.4, 0.9, L.z1 + 0.3], camYaw: 0.05 },
  ];
  const out = [];
  // A sneak: the wind does not carry him into the lane.
  D.input('sneak', true);
  for (const arm of [0.7, 1.1, 1.6]) {
    for (const st of stands) {
      H({ op: 'reset' });
      await place(st.feet, st.camYaw + Math.PI, { camYaw: st.camYaw + Math.PI, arm, pitch: 0.2 });
      H({ op: 'fall' });
      const ko0 = H({}).counts.knockouts;
      await S.waitSim(1.9);
      const feet1 = D.state().player.pos.map((n) => +n.toFixed(3));
      let min = 9;
      let minAt = null;
      let frames = 0;
      let shot = false;
      let end = null;
      while (H({}).letter !== 'down' || H({}).letterT < 1.2) {
        await S.frames(1);
        const g = H({ op: 'lensGap' });
        end = g.cam;
        frames++;
        if (g.gap < min) {
          min = g.gap;
          minAt = { cam: g.cam, angle: g.angle, inside: g.inside };
        }
        if (!shot && H({}).letter === 'down' && C.shots) {
          shot = true;
          await S.shot(`kurosawa_haz_lens_${st.name}_${arm}`);
        }
        if (frames > 400) return fail('the fall did not end');
      }
      if (C.shots) await S.shot(`kurosawa_haz_lens_${st.name}_${arm}_end`);
      await until('back up', () => !D.state().player.knockedOut, 6);
      out.push({ arm, stand: st.name, gap: +min.toFixed(3), frames, at: minAt, end, ko: H({}).counts.knockouts > ko0, want: st.hit === true, feet: feet1 });
    }
  }
  note(`lens rows ${JSON.stringify(out)}`);
  // 1.75 cm is the near plane's corner at the rig's tightest (CAMERA.tight).
  const bad = out.filter((r) => r.gap < 0.0175 || r.ko !== r.want);
  if (bad.length) return fail(`the panel in the lens: ${JSON.stringify(bad)}`, { out });
  H({ op: 'reset' });
  return { ok: true, log, rows: out };
}

if (C.case === 'neon') {
  D.hud(false);
  await place([11.0, 0, 3.4], EAST);
  const views = [
    ['roof', { pos: [9.2, 2.6, 7.1], target: [15.2, 0, 7.1] }],
    ['sign', { pos: [6.0, 1.4, 7.1], target: [17.0, 2.6, 7.1] }],
    ['top', { pos: [11.5, 11.0, 8.2], target: [12.0, 0, 8.0] }],
  ];
  D.region('storm', { pin: 0 });
  for (const [n, v] of views) {
    D.setCamera(v);
    await S.waitSim(0.0001);
    await S.shot(`kurosawa_haz_before_${n}`);
  }
  H({ op: 'fall' });
  await until('the landing', () => H({}).letter === 'down' && H({}).letterT > 0.7, 6);
  for (const [n, v] of views) {
    D.setCamera(v);
    await S.waitSim(0.0001);
    await S.shot(`kurosawa_haz_after_${n}`);
  }
  D.region('storm', { pin: null });
  const li = D.region('storm');
  note(`lights ${JSON.stringify(li.lights?.filter((l) => /neon/.test(l.name)))}`);
  H({ op: 'reset' });
  return { ok: true, log };
}

return fail(`unknown case ${C.case}`);
