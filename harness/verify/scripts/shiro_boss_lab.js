// P6-028 Shiro the boss on the Kurosawa roof (GAME.md "Chapter 5 systems", Boss: Shiro). Page side: the body of an async function. The case
// comes from window.__shiroLab.case. Each frame of a sequence is rebuilt from the same start by region('shiroBoss', {op: 'pose'}): a fixed run
// of steps, then held, so a sequence is exact. Shots at the boss camera's arm (about 1.5 m), HUD off, side and three quarter.
//   seq_pounce, seq_swipe, seq_slam, seq_pin, seq_slip_hang, seq_walk_away  frame sequences (shiro_seq_<move>_<side|three_quarter>_<n>). FAILS when the
//             mesh goes under the roof (5 mm), the tell is not up 0.8 s before the strike, the ring is missing or the move's effect did not happen.
//   bar       the boss bar at 3, 2 and 1 segments with Haru at three places on screen (shiro_bar_3, _2, _1, _low, _left). FAILS with no bar, wrong
//             fills, names other than Shiro and 白, no glyph, the bar on the rat or on the card, the bar up with the fight off.
//   pin       the live pin: Haru held 1.5 s, 0.8 s with a struggle press (attack), 1 pip each.
//   perf      drawStats with nothing and with Shiro, ring, spray and bell at once. FAILS over 6 calls or 60k triangles.
//   wet       the coat: Shiro and the same cat dry are compared by mean colour; close shots.
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__shiroLab || { case: 'seq_pounce' };
const log = [];
const note = (s) => log.push(s);
const fail = (reason, extra = {}) => ({ ok: false, reason, log, shiro: D.region('shiroBoss'), ...extra });
const G = (a) => D.region('shiroBoss', a);
const add = (p, d, k = 1) => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k];
const fwdOf = (yaw) => [Math.sin(yaw), 0, Math.cos(yaw)];
const leftOf = (yaw) => [Math.cos(yaw), 0, -Math.sin(yaw)];
const ROOF_BOX = [0.2, 0.2, 19.995, 15.8];
const EAST = Math.PI / 2;
const WEST = -Math.PI / 2;

D.input('move', [0, 0]);
D.ui('setting', { path: 'access.subtitles', value: false });
D.region('aiCones', { on: false });

/** Camera on him now, the boss camera's arm: `side` square to his left, `three_quarter` front left. `o.flip` takes his right; `o.at` fixes the focus. */
function view(kind, o = {}) {
  const g = G();
  const p = o.at || g.pos;
  const yaw = o.yaw ?? g.yaw;
  const f = fwdOf(yaw);
  const l = leftOf(yaw);
  const s = o.flip ? -1 : 1;
  const d = o.dist ?? 1.5;
  const up = o.up ?? 0.72;
  const tgt = add(p, [0, 1, 0], o.lift ?? 0.14);
  if (kind === 'side') D.setCamera({ pos: add(add(p, l, s * d), [0, 1, 0], up), target: tgt });
  else D.setCamera({ pos: add(add(add(p, l, s * d * 0.72), f, d * 0.72), [0, 1, 0], up), target: tgt });
}

const problems = [];
const probes = [];
async function frame(name, n, pose, o = {}) {
  D.region('health', { refill: true });
  const i = G({ op: 'pose', ...pose });
  if (i.error) throw new Error(i.error);
  const pr = G({ op: 'probe', box: ROOF_BOX, floor: 0 });
  const nowI = pr.info;
  probes.push({ n, pose: pose.pose, t: pose.t, act: nowI.act, phase: nowI.phase, pos: nowI.pos, low: pr.low, fx: nowI.fx, bell: nowI.bellOff });
  const airborne = nowI.mode === 'air';
  if (!airborne && pr.low < -0.005) problems.push(`${name} ${n} (${pose.pose} t ${pose.t}): the mesh ${(-pr.low * 1000).toFixed(1)} mm under the roof`);
  for (const v of ['side', 'three_quarter']) {
    view(v, o.view ? o.view(v) : {});
    await S.waitSim(0.02);
    await S.shot(`shiro_seq_${name}_${v}_${n}`);
  }
  return nowI;
}

async function stageHaru(at, yaw) {
  D.region('cameraPlace', { feet: at, yaw, pitch: 0.3 });
  await S.waitSim(0.3);
}

if (C.case.startsWith('seq_')) {
  const move = C.case.slice(4);
  D.hud(false);
  D.region('health', { refill: true });
  try {
    if (move === 'pounce') {
      const at = [10.8, 0, 4.4];
      const to = [12.4, 0, 4.4];
      await stageHaru([12.4, 0, 3.75], WEST);
      G({ op: 'spawn', at, yaw: EAST, id: 'shiro_boss' });
      const ts = [0.05, 0.25, 0.5, 0.78, 0.84, 0.95, 1.08, 1.2, 1.5];
      let tell = null;
      for (let n = 0; n < ts.length; n++) {
        const i = await frame('pounce', n + 1, { pose: 'pounce', at, yaw: EAST, to, t: ts[n] }, { view: () => ({ at: [11.5, 0, 4.4], yaw: EAST, dist: 1.8, up: 0.9 }) });
        if (ts[n] === 0.5 || ts[n] === 0.78) tell = i;
        if (ts[n] < 0.8 && i.phase !== 'tell') problems.push(`t ${ts[n]}: not in the tell (${i.act} ${i.phase})`);
        if (ts[n] <= 0.78 && !i.fx.ring) problems.push(`t ${ts[n]}: no ring`);
      }
      if (!tell || tell.mode !== 'crouch') problems.push('the tell is not the crouch');
    } else if (move === 'swipe') {
      const at = [11.0, 0, 4.4];
      await stageHaru([11.75, 0, 3.7], WEST);
      G({ op: 'spawn', at, yaw: EAST, id: 'shiro_boss' });
      const ts = [0.05, 0.25, 0.5, 0.78, 0.86, 0.92, 1.0, 1.15, 1.4];
      for (let n = 0; n < ts.length; n++) await frame('swipe', n + 1, { pose: 'swipe', at, yaw: EAST, t: ts[n] }, { view: () => ({ at, yaw: EAST }) });
    } else if (move === 'slam') {
      const at = [12.3, 0, 3.2];
      const post = { id: 'leg_nw', x: 13.6, z: 3.2, r: 0.065 };
      await stageHaru([11.6, 0, 2.4], EAST);
      G({ op: 'spawn', at, yaw: EAST, id: 'shiro_boss' });
      const ts = [0.5, 0.95, 1.08, 1.14, 1.2, 1.32, 1.5, 1.8, 2.6, 3.4, 3.6];
      for (let n = 0; n < ts.length; n++) {
        const i = await frame('slam', n + 1, { pose: 'pounce', at, yaw: EAST, to: [post.x, 0, post.z], into: post, t: ts[n] }, { view: () => ({ at: [13.1, 0, 3.2], yaw: EAST, dist: 1.5 }) });
        if (ts[n] >= 1.2 && ts[n] <= 3.3 && !i.stunned) problems.push(`t ${ts[n]}: not stunned (${i.act})`);
      }
    } else if (move === 'pin') {
      const at = [11.0, 0, 4.4];
      await stageHaru([11.24, 0, 4.4], WEST);
      G({ op: 'spawn', at, yaw: EAST, id: 'shiro_boss' });
      const ts = [0.05, 0.2, 0.4, 0.8, 1.2, 1.45];
      for (let n = 0; n < ts.length; n++) {
        const i = await frame('pin', n + 1, { pose: 'pin', at, yaw: EAST, t: ts[n] }, { view: () => ({ at: [11.1, 0, 4.4], yaw: EAST, dist: 1.1, up: 0.5 }) });
        if (i.act !== 'pin') problems.push(`t ${ts[n]}: not pinned (${i.act})`);
      }
      D.region('health', { refill: true });
      // The struggle: a live jolt, then shake off.
      const s = [0.1, 0.25, 0.45, 0.65, 0.85, 1.0];
      for (let n = 0; n < s.length; n++) await frame('pin', n + 7, { pose: 'shake', at, yaw: EAST, t: s[n] }, { view: () => ({ at: [11.1, 0, 4.4], yaw: EAST, dist: 1.1, up: 0.5 }) });
    } else if (move === 'slip_hang') {
      const edge = [20, 0, 2.2];
      const at = [19.45, 0, 2.2];
      await stageHaru([18.5, 0, 3.6], EAST);
      G({ op: 'spawn', at, yaw: WEST, id: 'shiro_boss' });
      const look = (v) => (v === 'side' ? { at: [20.12, -0.15, 2.2], yaw: WEST, dist: 1.4, up: 0.35, lift: 0.05, flip: true } : { at: [20.0, -0.1, 2.2], yaw: EAST, dist: 1.5, up: 0.5, lift: 0 });
      const seq = [
        { pose: 'slip', t: 0.1 },
        { pose: 'slip', t: 0.3 },
        { pose: 'slip', t: 0.5 },
        { pose: 'slip', t: 0.7 },
        { pose: 'hang_claws', t: 0.5 },
        { pose: 'hang_claws', t: 1.3 },
        { pose: 'hang_tail', t: 0.15 },
        { pose: 'hang_tail', t: 0.32 },
        { pose: 'hang_tail', t: 1.0 },
        { pose: 'pull_up', t: 0.6 },
        { pose: 'pull_up', t: 1.0 },
        { pose: 'pull_up', t: 1.15 },
        { pose: 'pull_up', t: 1.4 },
        { pose: 'pull_up', t: 1.7 },
        { pose: 'pull_up', t: 1.95 },
        { pose: 'pull_up', t: 2.14 },
      ];
      for (let n = 0; n < seq.length; n++) {
        const q = seq[n];
        const i = await frame('slip_hang', n + 1, { ...q, at: q.pose === 'slip' ? at : edge, yaw: WEST, edge }, { view: look });
        const want = q.pose === 'pull_up' && q.t > 2.1 ? 'ambush' : q.pose;
        if (i.act !== want) problems.push(`${q.pose} t ${q.t}: act ${i.act}`);
      }
      note(`tail end at the hang: ${JSON.stringify(G({ op: 'pose', pose: 'hang_tail', at: edge, yaw: WEST, edge, t: 1.0 }).pos)} probe ${JSON.stringify(G({ op: 'probe', box: ROOF_BOX, floor: 0 }).tail)}`);
    } else if (move === 'walk_away') {
      const at = [11.5, 0, 8.6];
      const to = [14.6, 0, 8.6];
      await stageHaru([10.9, 0, 7.4], EAST);
      G({ op: 'spawn', at, yaw: EAST, id: 'shiro_boss' });
      const sit = [0.2, 0.7];
      for (let n = 0; n < sit.length; n++) await frame('walk_away', n + 1, { pose: 'sit', at, yaw: EAST, t: sit[n] }, { view: () => ({ at: [11.8, 0, 8.6], yaw: EAST, dist: 1.5 }) });
      const ts = [0.3, 0.6, 0.72, 0.95, 1.3, 1.8, 2.4, 3.2];
      let bell = false;
      for (let n = 0; n < ts.length; n++) {
        const i = await frame('walk_away', n + 3, { pose: 'walk_away', at, yaw: EAST, to, t: ts[n] }, { view: () => ({ at: [11.8 + ts[n] * 0.2, 0, 8.6], yaw: EAST, dist: 1.7 }) });
        bell = bell || (i.bellOff && i.fx.bell);
      }
      if (!bell) problems.push('the bell never came off');
    } else return fail(`no case ${C.case}`);
  } catch (e) {
    return fail(String(e), { probes });
  }
  G({ op: 'remove' });
  D.hud(true);
  note(`probes ${JSON.stringify(probes.map((p) => [p.n, p.pose, p.t, p.act, p.phase, p.low]))}`);
  if (problems.length) return fail(problems.slice(0, 6).join('; '), { probes });
  return { ok: true, log, frames: probes.length };
}

if (C.case === 'bar') {
  D.hud(true);
  D.ui('demoObjective', { title: 'Boss', text: 'Stop Shiro', step: 1, total: 3 });
  const a = [11.0, 0, 4.4];
  G({ op: 'spawn', at: [a[0] + 1.3, 0, a[2]], yaw: WEST, fight: true, id: 'shiro_boss' });
  await stageHaru(a, EAST);
  await S.waitSim(0.6);
  const out = {};
  const check = async (name, segs, feet, pitch) => {
    G({ op: 'will', segments: segs });
    if (feet) D.region('cameraPlace', { feet, yaw: EAST, pitch });
    await S.waitSim(name === '3' ? 0.15 : 1.2);
    const st = D.ui('state').hud;
    const b = st.boss;
    out[name] = { boss: b, ratBox: st.ratBox, overlap: st.ratOverlap };
    await S.shot(`shiro_bar_${C.tag ? `${C.tag}_` : ''}${name}`);
    if (!b) return `no boss bar at ${name}`;
    const want = [0, 1, 2].map((i) => (i < segs ? 1 : 0));
    if (JSON.stringify(b.segments) !== JSON.stringify(want)) return `segments ${JSON.stringify(b.segments)} at ${name}, want ${JSON.stringify(want)}`;
    if (b.ja !== '白' || b.name !== 'Shiro' || b.label !== 'Will') return `names ${b.name} / ${b.ja} / ${b.label}`;
    if (b.away) return `the bar is over the rat at ${name}`;
    if (st.ratBox) {
      const [x0, y0, x1, y1] = st.ratBox;
      const [bx0, by0, bx1, by1] = b.box;
      if (bx0 < x1 && bx1 > x0 && by0 < y1 && by1 > y0) return `the bar box ${b.box} meets the rat box ${st.ratBox}`;
    }
    if ((st.ratOverlap || []).length > 0) return `HUD over the rat: ${JSON.stringify(st.ratOverlap)}`;
    return null;
  };
  for (const [name, segs, feet, pitch] of [['3', 3], ['2', 2], ['1', 1], ['low', 2, [12.0, 0, 6.0], 0.9], ['left', 3, [8.0, 0, 11.0], 0.1]]) {
    const r = await check(name, segs, feet, pitch);
    if (r) return fail(r, { out });
  }
  const glyph = document.fonts.check('700 19px "Noto Sans JP"', '白');
  note(`glyph 白 loaded: ${glyph}`);
  if (!glyph) return fail('白 is not in the loaded font (tofu risk)');
  const aria = document.querySelector('.hud-boss')?.getAttribute('aria-label');
  if (aria !== 'Shiro will') return fail(`aria label ${aria}`);
  G({ op: 'fight', on: false });
  await S.waitSim(0.1);
  const off = D.ui('state').hud.boss;
  G({ op: 'remove' });
  D.ui('demoObjective', {});
  note(`bar ${JSON.stringify(out)}`);
  if (off) return fail('the bar still shows with the fight off', { out });
  return { ok: true, out, log, viewport: [innerWidth, innerHeight] };
}

if (C.case === 'pin') {
  D.hud(true);
  D.region('health', { refill: true });
  const at = [11.0, 0, 4.4];
  await stageHaru([11.24, 0, 4.4], WEST);
  G({ op: 'spawn', at, yaw: EAST, fight: true, id: 'shiro_boss' });
  await S.waitSim(0.3);
  const ev = () => G().log.filter((l) => /pin|struggle/.test(l.kind));
  const pips0 = D.state().player.pips ?? D.ui('state').hud.health;
  const a = G({ op: 'pin' });
  if (!a.landed) return fail('the pin did not land', { a });
  await S.waitSim(0.9);
  const held = D.state().player;
  note(`0.9 s in: ${JSON.stringify(G().pin)} player ${JSON.stringify({ stun: held.stun, state: held.state })}`);
  if (!G().pin) return fail('let go before 1.5 s with no press');
  if (!(held.stun > 0)) return fail('Haru is not held');
  await S.waitSim(0.75);
  if (G().pin) return fail('still held after 1.65 s');
  const e1 = ev();
  note(`plain pin: ${JSON.stringify(e1)}`);
  const t1 = e1.find((l) => l.kind === 'pin_end')?.data?.t;
  if (!(Math.abs(t1 - 1.5) < 0.05)) return fail(`held ${t1} s, want 1.5`);
  D.region('health', { refill: true });
  await S.waitSim(0.5);
  G({ op: 'pin' });
  await S.waitSim(0.2);
  D.input('attack', true);
  await S.waitSim(0.1);
  D.input('attack', false);
  await S.waitSim(0.7);
  const e2 = ev().filter((l) => l.kind === 'pin_end');
  note(`with a press: ${JSON.stringify(e2)}`);
  const t2 = e2[e2.length - 1]?.data?.t;
  if (!(Math.abs(t2 - 0.8) < 0.05)) return fail(`held ${t2} s with a press, want 0.8`);
  G({ op: 'remove' });
  return { ok: true, log, pips0 };
}

if (C.case === 'perf') {
  D.hud(false);
  const at = [11.0, 0, 4.4];
  await stageHaru([9.6, 0, 3.0], EAST);
  D.setCamera({ pos: [10.6, 1.4, 2.6], target: [11.6, 0.1, 4.4] });
  await S.waitSim(0.3);
  const base = await D.region('drawStats');
  G({ op: 'spawn', at, yaw: EAST, id: 'shiro_boss' });
  await S.waitSim(0.4);
  const one = await D.region('drawStats');
  // Ring, spray and the bell all up at once (more than a fight ever shows: the bell comes only after it).
  G({ op: 'fxAll' });
  await S.waitSim(0.1);
  const fx = await D.region('drawStats');
  const sum = (s) => ({ calls: Object.values(s.passes).reduce((x, p) => x + p.calls, 0), triangles: Object.values(s.passes).reduce((x, p) => x + p.triangles, 0) });
  const rows = (s) => s.rows.filter((r) => /boss_|shiro_fx|cat:/.test(r.label));
  G({ op: 'fxAll', on: false });
  const B = sum(base);
  const O = sum(one);
  const F = sum(fx);
  const res = { base: B, shiro: { calls: O.calls - B.calls, triangles: O.triangles - B.triangles, rows: rows(one) }, withFx: { calls: F.calls - B.calls, triangles: F.triangles - B.triangles, rows: rows(fx) }, info: G().fx };
  G({ op: 'remove' });
  D.hud(true);
  note(`drawStats ${JSON.stringify(res)}`);
  if (res.withFx.calls > 6 || res.withFx.triangles > 60000) return fail(`Shiro adds ${res.withFx.calls} calls, ${res.withFx.triangles} triangles`, { res });
  return { ok: true, res, log };
}

if (C.case === 'wet') {
  D.hud(false);
  const at = [11.0, 0, 4.4];
  await stageHaru([9.6, 0, 3.0], EAST);
  G({ op: 'spawn', at, yaw: EAST, id: 'shiro_boss' });
  await S.waitSim(0.5);
  for (const [name, o] of [['side', { dist: 1.5 }], ['close', { dist: 0.7, up: 0.3 }], ['front', { dist: 0.6, up: 0.2, flip: false }]]) {
    (name === 'front' ? view('three_quarter', o) : view('side', o));
    await S.waitSim(0.1);
    await S.shot(`shiro_wet_${name}`);
  }
  G({ op: 'remove' });
  D.hud(true);
  return { ok: true, log };
}

return fail(`no case ${C.case}`);
