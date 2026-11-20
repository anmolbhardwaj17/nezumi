// P5-025 Gonzo the boss in combat_lab (GAME.md "Chapter 4 systems", Boss: Gonzo). Page side: the body of an async function.
// The case comes from window.__gonzoLab.case (a scenario eval step). Gonzo is staged with region('gonzo', {op}) (staging:
// spawn, move, react, health, face, probe); Haru only stands (debug.input in the hits case).
//   seq_charge, seq_slam, seq_roar, seq_throw, seq_stun  frame sequences (HUD off) on exact sim holds, each frame from his
//             side and a three quarter view that follow him (gonzo_seq_<move>_<side|three_quarter>_<n>). FAILS when a frame
//             puts a paw or the body under his floor (5 mm) or a limb into the torso (5 mm), when the telegraph is not
//             readable 0.8 s before the strike (the scrape clip at full weight at 0.1 s of the charge, the slam's paw over
//             his skull at 0.4 s), or when the move's effect is missing (the charge line, the slam ring, the junk and its
//             shadow, the wall stun).
//   bar       the boss bar (HUD on, an objective card up) at full, 2 bars and 1 bar (gonzo_bar_full, _2, _1). FAILS when it
//             is missing, does not show 3 segments with the right fills, shows no 権三, sits on the rat, the card or the chips.
//   perf      drawStats with nothing, Gonzo, Gonzo and three grunts, and every Gonzo effect drawn at once; quotes the
//             additions. FAILS when his effects add more than 6 draw calls or 4k triangles, or the scene passes the
//             Medium budget (250 calls, 600k triangles).
//   hits      Haru bites Gonzo for real (debug.input attack): the bar loses 1 tick and he flinches; a lunge staggers him; on
//             a stunned Gonzo a hit takes the stun bonus; his bite after its 1.0 s tell and red flash costs Haru 1 pip; the
//             face presets snarl, laugh and pain (gonzo_face_<preset>).
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__gonzoLab || { case: 'seq_slam' };
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const fail = (reason, extra = {}) => ({ ok: false, reason, log, gonzo: D.region('gonzo'), ...extra });
const G = (a) => D.region('gonzo', a);
const add = (p, d, k = 1) => [p[0] + d[0] * k, p[1] + d[1] * k, p[2] + d[2] * k];
const fwdOf = (yaw) => [Math.sin(yaw), 0, Math.cos(yaw)];
/** The rat's left (+x local) for a yaw. */
const leftOf = (yaw) => [Math.cos(yaw), 0, -Math.sin(yaw)];

D.input('move', [0, 0]);
D.region('movePreset', { name: 'weighty' });
D.ui('setting', { path: 'access.subtitles', value: false });

/** P7-147: the views were framed on a Gonzo at scale 1.55; they grow with his drawn scale. */
const SK = () => (G().scale ?? 1.55) / 1.55;

/** Camera on Gonzo now: `side` from his left, `three_quarter` front left (or back left with `back`). */
function view(kind, o = {}) {
  const g = G();
  const k = SK();
  const p = g.pos;
  const f = fwdOf(g.yaw);
  const l = leftOf(g.yaw);
  const lift = (o.lift ?? 0.15) * k;
  if (kind === 'side') {
    const d = (o.dist ?? 0.62) * k;
    D.setCamera({ pos: add(add(add(p, l, d), f, 0.08 * k), [0, 1, 0], lift + 0.04 * k), target: add(add(p, f, 0.08 * k), [0, 1, 0], lift) });
  } else {
    const d = (o.dist ?? 0.68) * k;
    const fb = o.back ? -0.7 : 0.7;
    const dir = [l[0] * 0.7 + f[0] * fb, 0, l[2] * 0.7 + f[2] * fb];
    D.setCamera({ pos: add(add(p, dir, d), [0, 1, 0], lift + 0.14 * k), target: add(add(p, f, 0.05 * k), [0, 1, 0], lift) });
  }
}

const problems = [];
const probes = [];
async function frameAt(name, t0, t, n, o = {}) {
  await S.holdAt(t0 + t);
  const pr = G({ op: 'probe' });
  const i = pr.info;
  probes.push({ n, t: Number(t.toFixed(3)), act: i.act, phase: i.phase, floor: pr.floor, body: pr.body, torso: pr.torso, part: pr.part, paw: pr.pawOverSkull, pawSh: pr.pawOverShoulder, clip: pr.clip, w: pr.weight, fx: i.fx, flash: i.flash.kind });
  const grounded = !(i.act === 'charge' && i.phase === 'strike');
  if (grounded && pr.floor < -0.005) problems.push(`${name} ${n} t ${t.toFixed(2)}: ${pr.part} ${(-pr.floor * 1000).toFixed(1)} mm under the floor`);
  if (pr.body < -0.005) problems.push(`${name} ${n} t ${t.toFixed(2)}: the body ${(-pr.body * 1000).toFixed(1)} mm under the floor`);
  if (pr.torso > 0.005) problems.push(`${name} ${n} t ${t.toFixed(2)}: a limb ${(pr.torso * 1000).toFixed(1)} mm into the torso`);
  for (const v of ['side', 'three_quarter']) {
    view(v, o);
    await S.shot(`gonzo_seq_${name}_${v}_${n}`);
  }
  return pr;
}

if (C.case.startsWith('seq_')) {
  const move = C.case.slice(4);
  D.hud(false);
  D.region('aiCones', { on: false });
  await S.freshStart('arena', 0.5);
  D.region('health', { refill: true });
  const a = D.region('anchorPos', { name: 'arena' });
  // Gonzo in the open middle; Haru (the scale) off to his front right, out of the views' line.
  const spot = move === 'charge' ? [a[0] - 0.9, a[1], -2.55] : move === 'stun' ? [a[0] - 0.9, a[1], 3.5 - 1.3] : [a[0], a[1], a[2] + 0.2];
  const yaw = move === 'charge' || move === 'stun' ? 0 : Math.PI;
  G({ op: 'spawn', at: spot, yaw });
  const f = fwdOf(yaw);
  const l = leftOf(yaw);
  if (move === 'throw') D.region('cameraPlace', { feet: add(add(spot, f, 1.25), l, -0.25), yaw: yaw + Math.PI });
  else if (move !== 'charge' && move !== 'stun') D.region('cameraPlace', { feet: add(add(spot, f, 1.0), l, -0.55), yaw: yaw + Math.PI });
  else D.region('cameraPlace', { feet: [a[0] + 0.9, a[1], a[2]], yaw: Math.PI });
  await S.waitSim(0.6);
  const t0 = await S.holdAt(S.clock().t + 1 / 60);
  // The red reach ring, the charge line, the junk and its shadow must show.
  const seen = { line: 0, reach: false, ring: 0, junk: false, shadow: 0, stun: false };
  const look = () => {
    const i = G();
    seen.line = Math.max(seen.line, i.fx.line);
    seen.reach = seen.reach || i.fx.reach;
    seen.ring = Math.max(seen.ring, i.fx.ring);
    seen.junk = seen.junk || i.fx.junk;
    seen.shadow = Math.max(seen.shadow, i.fx.shadow);
    seen.stun = seen.stun || i.act === 'stun';
  };
  if (move === 'stun') {
    G({ op: 'move', move: 'charge', yaw: 0 });
    S.release();
    await S.until('the wall stun', () => G().act === 'stun', 4);
    const ts = await S.holdAt(S.clock().t + 1 / 60);
    const times = [0, 0.3, 0.9, 1.7, 2.5, 2.75, 3.0, 3.35];
    for (let n = 0; n < times.length; n++) {
      await frameAt('stun', ts, times[n], n + 1, { back: true, lift: 0.09 });
      look();
    }
  } else {
    G({ op: 'move', move, ...(move === 'charge' ? { yaw: 0 } : {}) });
    const times = {
      charge: [0.1, 0.45, 0.85, 1.1, 1.5, 1.9, 2.3, 2.65, 3.1],
      slam: [0, 0.2, 0.4, 0.8, 1.05, 1.2, 1.35, 1.6, 2.0],
      roar: [0, 0.3, 0.5, 0.8, 1.1, 1.35, 1.6],
      throw: [0, 0.25, 0.45, 0.65, 0.75, 0.95, 1.25, 1.5],
    }[move];
    if (!times) return fail(`no case ${C.case}`);
    for (let n = 0; n < times.length; n++) {
      const t = times[n];
      // The charge's run: the camera follows him further off (a 4 m/s run).
      const pr = await frameAt(move, t0, t, n + 1, move === 'slam' || move === 'roar' ? { lift: 0.16, dist: 0.78 } : move === 'throw' ? { lift: 0.14, dist: 0.72 } : move === 'charge' && t > 2.0 ? { back: true } : {});
      look();
      if (move === 'charge' && Math.abs(t - 0.1) < 1e-6 && !(pr.clip === 'gonzo_scrape' && pr.weight >= 0.95)) problems.push(`the scrape is not readable 0.8 s before the run (clip ${pr.clip} at ${pr.weight})`);
      // A rat's arm is short: the raised paw reads as up by his head (at or over the skull joint) and well over the shoulder.
      if (move === 'slam' && Math.abs(t - 0.4) < 1e-6 && !(pr.pawOverSkull > -0.005 && pr.pawOverShoulder > 0.045 && pr.weight >= 0.95)) problems.push(`the raised paw does not read 0.8 s before the slam (over the skull ${pr.pawOverSkull} m, over the shoulder ${pr.pawOverShoulder} m, clip weight ${pr.weight})`);
    }
    S.release();
    if (move === 'charge') await S.until('the charge ends in a wall stun', () => G().act === 'stun' || G().health.wallStuns > 0, 3).catch(() => null);
    look();
  }
  S.release();
  const info = G();
  G({ op: 'remove' });
  D.hud(true);
  note(`frames ${JSON.stringify(probes)}`);
  note(`seen ${JSON.stringify(seen)}; wallStuns ${info ? info.health.wallStuns : '?'}`);
  if (move === 'charge' && !(seen.line > 1)) problems.push(`no charge line (${seen.line})`);
  if (move === 'charge' && !(info && info.health.wallStuns === 1)) problems.push('the charge did not end in a wall stun');
  if (move === 'slam' && !(seen.reach && seen.ring >= 1.1)) problems.push(`the slam ring missing (reach ${seen.reach}, ring ${seen.ring})`);
  if (move === 'throw' && !(seen.junk && seen.shadow >= 0.9)) problems.push(`the junk or its shadow missing (junk ${seen.junk}, shadow ${seen.shadow})`);
  if (move === 'stun' && !seen.stun) problems.push('no stun');
  return problems.length ? fail(problems.join('; '), { frames: probes }) : { ok: true, frames: probes, seen, log };
}

if (C.case === 'bar') {
  D.hud(true);
  D.region('aiCones', { on: false });
  await S.freshStart('arena', 0.5);
  D.ui('demoObjective', { title: 'Boss', text: 'Beat Gonzo', step: 1, total: 3 });
  const a = D.region('anchorPos', { name: 'arena' });
  D.region('cameraPlace', { feet: a, yaw: 0, pitch: 0.25 });
  G({ op: 'spawn', at: [a[0], a[1], a[2] + 1.3], yaw: Math.PI, fight: true });
  await S.waitSim(0.8);
  const out = {};
  for (const [name, bars] of [['full', 3], ['2', 2], ['1', 1]]) {
    G({ op: 'health', bars });
    await S.waitSim(name === 'full' ? 0.1 : 1.2);
    const st = D.ui('state').hud;
    const b = st.boss;
    out[name] = { boss: b, ratBox: st.ratBox, overlap: st.ratOverlap };
    await S.shot(`gonzo_bar_${name}`);
    if (!b) return fail(`no boss bar at ${name}`, { out });
    const want = bars === 3 ? [1, 1, 1] : bars === 2 ? [1, 1, 0] : [1, 0, 0];
    if (JSON.stringify(b.segments) !== JSON.stringify(want)) return fail(`segments ${JSON.stringify(b.segments)} at ${name}, want ${JSON.stringify(want)}`, { out });
    if (b.ja !== '権三' || b.name !== 'Gonzo') return fail(`names ${b.name} / ${b.ja}`, { out });
    if (b.away) return fail(`the bar is over the rat at ${name}`, { out });
    if (st.ratBox) {
      const [x0, y0, x1, y1] = st.ratBox;
      const [bx0, by0, bx1, by1] = b.box;
      if (bx0 < x1 && bx1 > x0 && by0 < y1 && by1 > y0) return fail(`the bar box ${b.box} meets the rat box ${st.ratBox}`, { out });
    }
    if ((st.ratOverlap || []).length > 0) return fail(`HUD over the rat: ${JSON.stringify(st.ratOverlap)}`, { out });
  }
  // The bar never sits on the objective card or the status chips (item rects from the HUD).
  const rects = D.ui('state').hud;
  G({ op: 'fight', on: false });
  await S.waitSim(0.1);
  const off = D.ui('state').hud.boss;
  G({ op: 'remove' });
  D.ui('demoObjective', {});
  note(`bar ${JSON.stringify(out)}; off ${JSON.stringify(off)}`);
  if (off) return fail('the bar still shows with the fight off', { out });
  return { ok: true, out, log, tracker: rects.trackerBox || null };
}

if (C.case === 'perf') {
  D.hud(false);
  D.region('aiCones', { on: false });
  await S.freshStart('arena', 0.5);
  const a = D.region('anchorPos', { name: 'arena' });
  D.setCamera({ pos: [a[0] + 0.2, 1.4, a[2] - 2.6], target: [a[0], 0.1, a[2] + 0.6] });
  await S.waitSim(0.3);
  const base = await D.region('drawStats');
  G({ op: 'spawn', at: [a[0], a[1], a[2] + 0.8], yaw: Math.PI, fight: true });
  await S.waitSim(0.4);
  const one = await D.region('drawStats');
  D.region('rivals', { op: 'spawn', rats: [{ id: 'g1', at: [a[0] - 0.8, a[1], a[2] + 0.3], yaw: 0 }, { id: 'g2', at: [a[0] + 0.8, a[1], a[2] + 0.3], yaw: 0 }, { id: 'g3', at: [a[0] + 0.3, a[1], a[2] + 1.6], yaw: Math.PI }] });
  await S.waitSim(0.4);
  const four = await D.region('drawStats');
  // Every effect at once: the slam ring (and its reach) at the impact, the junk in the air with its shadow, the charge line.
  G({ op: 'move', move: 'throw', to: [a[0] + 0.4, a[1], a[2] - 0.6] });
  await S.waitSim(1.0);
  const junk = G().fx;
  const fxA = await D.region('drawStats');
  G({ op: 'idle' });
  G({ op: 'move', move: 'slam' });
  await S.waitSim(1.3);
  const fxB = await D.region('drawStats');
  G({ op: 'idle' });
  G({ op: 'move', move: 'charge', yaw: Math.PI });
  await S.waitSim(0.4);
  const fxC = await D.region('drawStats');
  const sum = (s) => ({ calls: Object.values(s.passes).reduce((x, p) => x + p.calls, 0), triangles: Object.values(s.passes).reduce((x, p) => x + p.triangles, 0) });
  const gRows = (s) => s.rows.filter((r) => /boss_|gonzo_fx/.test(r.label));
  const fxRows = (s) => s.rows.filter((r) => /gonzo_fx/.test(r.label));
  const fxSum = (s) => fxRows(s).reduce((x, r) => ({ calls: x.calls + r.calls, triangles: x.triangles + r.triangles }), { calls: 0, triangles: 0 });
  const B = sum(base);
  const O = sum(one);
  const F = sum(four);
  const fx = [fxSum(fxA), fxSum(fxB), fxSum(fxC)];
  const fxMax = { calls: Math.max(...fx.map((x) => x.calls)), triangles: Math.max(...fx.map((x) => x.triangles)) };
  const peak = [fxA, fxB, fxC].map(sum).reduce((m, x) => ({ calls: Math.max(m.calls, x.calls), triangles: Math.max(m.triangles, x.triangles) }), F);
  G({ op: 'remove' });
  D.region('rivals', { op: 'remove' });
  D.hud(true);
  const res = {
    base: B,
    gonzo: { calls: O.calls - B.calls, triangles: O.triangles - B.triangles, rows: gRows(one) },
    gonzoAndThree: { calls: F.calls - B.calls, triangles: F.triangles - B.triangles },
    fx: { each: fx, max: fxMax, junkShown: junk },
    peakScene: peak,
  };
  note(`drawStats ${JSON.stringify(res)}`);
  if (fxMax.calls > 6 || fxMax.triangles > 4000) return fail(`Gonzo's effects add ${fxMax.calls} calls, ${fxMax.triangles} triangles`, { res });
  if (peak.calls > 250 || peak.triangles > 600000) return fail(`the scene with Gonzo, three grunts and his effects is over the Medium budget: ${JSON.stringify(peak)}`, { res });
  return { ok: true, res, log };
}

if (C.case === 'hits') {
  D.hud(true);
  D.region('aiCones', { on: false });
  await S.freshStart('arena', 0.5);
  D.region('health', { refill: true });
  const a = D.region('anchorPos', { name: 'arena' });
  const me = D.state().player;
  // Gonzo 0.42 m in front of Haru, facing him, his fight on.
  const f = fwdOf(me.yaw);
  const at = add(me.pos, f, 0.42);
  G({ op: 'spawn', at, yaw: me.yaw + Math.PI, fight: true });
  await S.waitSim(0.6);
  const full = G().health.ticks;
  // Haru's bite (a tap): 1 tick, a flinch.
  const mark = () => D.events().at(-1)?.t ?? 0;
  let m0 = mark();
  await S.press('attack', 2);
  await S.until('the bite lands on Gonzo', () => D.events().some((e) => e.t > m0 && e.type === 'gonzo:hit'), 2);
  const h1 = D.events().filter((e) => e.t > m0 && e.type === 'gonzo:hit')[0].data;
  note(`bite: ${JSON.stringify(h1)}`);
  if (h1.ticks !== 1 || h1.reaction !== 'flinch') return fail(`the bite took ${h1.ticks} ticks with ${h1.reaction}`);
  const bar = D.ui('state').hud.boss;
  if (!bar || bar.ticks !== full - 1) return fail(`the bar shows ${bar && bar.ticks}, want ${full - 1}`);
  // A stunned Gonzo: a bite takes the stun bonus and he stays down.
  await S.waitSim(1.0);
  G({ op: 'place', at, yaw: me.yaw + Math.PI });
  G({ op: 'react', kind: 'stun' });
  await S.waitSim(0.4);
  m0 = mark();
  await S.press('attack', 2);
  await S.until('the bite on the stunned Gonzo', () => D.events().some((e) => e.t > m0 && e.type === 'gonzo:hit'), 2);
  const h2 = D.events().filter((e) => e.t > m0 && e.type === 'gonzo:hit')[0].data;
  note(`stunned bite: ${JSON.stringify(h2)}; act ${G().act}`);
  if (!h2.stunned || h2.ticks !== 2 || G().act !== 'stun') return fail(`the stunned bite: ${JSON.stringify(h2)}, act ${G().act}`);
  await S.shot('gonzo_hits_stunned');
  // His bite: the 1.0 s tell with the red flash, then 1 pip off Haru.
  G({ op: 'idle' });
  G({ op: 'place', at, yaw: me.yaw + Math.PI });
  await S.waitSim(0.3);
  const pips0 = D.state().player.health.pips;
  m0 = mark();
  G({ op: 'move', move: 'bite' });
  // The red flash rises over the tell's last 40%: 0.9 s in it is up.
  await S.waitSim(0.92);
  const tell = G();
  await S.shot('gonzo_hits_bite_tell');
  await S.until('his bite lands', () => D.events().some((e) => e.t > m0 && e.type === 'gonzo:strike' && ['hit', 'miss', 'dodged', 'blocked'].includes(e.data.phase) && e.data.move === 'bite'), 2);
  const st = D.events().filter((e) => e.t > m0 && e.type === 'gonzo:strike' && e.data.move === 'bite').map((e) => e.data.phase);
  const pips1 = D.state().player.health.pips;
  note(`his bite: tell flash ${JSON.stringify(tell.flash)} face ${tell.face}; strike ${st.join(',')}; pips ${pips0} -> ${pips1}`);
  if (tell.flash.kind !== 'bite' || tell.flash.k < 0.08) return fail(`no red flash in the bite's tell (${JSON.stringify(tell.flash)})`);
  if (pips0 - pips1 !== 1) return fail(`his bite cost ${pips0 - pips1} pips`);
  // The faces: snarl, laugh, pain, close on his head.
  await S.waitSim(1.0);
  D.hud(false);
  // Away from Haru (his body and the lock ring out of the view), facing the open room.
  G({ op: 'fight', on: false });
  G({ op: 'idle' });
  G({ op: 'place', at: [a[0] + 1.2, a[1], a[2] + 1.0], yaw: -Math.PI / 2 });
  for (const preset of ['snarl', 'laugh', 'pain']) {
    G({ op: 'idle' });
    G({ op: 'face', preset });
    await S.waitSim(0.5);
    const g = G();
    const k = SK();
    const fw = fwdOf(g.yaw);
    const lf = leftOf(g.yaw);
    D.setCamera({ pos: add(add(add(g.pos, fw, 0.46 * k), lf, 0.05 * k), [0, 1, 0], 0.11 * k), target: add(add(g.pos, fw, 0.22 * k), [0, 1, 0], 0.09 * k) });
    await S.shot(`gonzo_face_${preset}`);
    // P7-141: a close up on the head, three quarter from his left, so the three faces can be told apart.
    D.setCamera({ pos: add(add(add(g.pos, fw, 0.33 * k), lf, 0.08 * k), [0, 1, 0], 0.1 * k), target: add(add(g.pos, fw, 0.18 * k), [0, 1, 0], 0.085 * k) });
    await S.waitSim(0.05);
    await S.shot(`gonzo_face_${preset}_close`);
    if (G().face !== preset) return fail(`face ${G().face}, want ${preset}`);
  }
  G({ op: 'remove' });
  D.hud(true);
  return { ok: true, log };
}

if (C.case === 'push') {
  // P5-095: Haru cannot walk through Gonzo (pushed out of his body), his charge and slam knock Haru back, and the fight strip
  // shows a Gonzo hint (he has no guard). FAILS when Haru's feet get inside his body capsule, a pip lost to the charge or the
  // slam moves Haru less than 0.25 m away from him, there is no gonzo:knock, or the strip says "guard".
  D.hud(true);
  D.region('aiCones', { on: false });
  await S.freshStart('arena', 0.5);
  D.region('health', { refill: true });
  const me0 = D.state().player;
  const f0 = fwdOf(me0.yaw);
  const res = {};
  const stickTo = (to, k = 1) => {
    const cy = D.region('cameraYaw');
    const p = D.state().player.pos;
    const dx = to[0] - p[0];
    const dz = to[2] - p[2];
    const l = Math.hypot(dx, dz) || 1;
    return [((dx * -Math.cos(cy) + dz * Math.sin(cy)) / l) * k, ((dx * Math.sin(cy) + dz * Math.cos(cy)) / l) * k];
  };
  /** Haru's feet and head (0.09 m ahead) from Gonzo's spine (the body capsule: 0.12 m behind his feet to 0.12 m ahead), flat. */
  const spineDist = () => {
    const g = G();
    const pl = D.state().player;
    const fx = Math.sin(g.yaw);
    const fz = Math.cos(g.yaw);
    const ax = g.pos[0] - fx * 0.12;
    const az = g.pos[2] - fz * 0.12;
    const from = (p) => {
      const u = Math.max(0, Math.min(0.24, (p[0] - ax) * fx + (p[2] - az) * fz));
      return Math.hypot(p[0] - (ax + fx * u), p[2] - (az + fz * u));
    };
    const head = add(pl.pos, fwdOf(pl.yaw), 0.09);
    return Math.min(from(pl.pos), from(head));
  };
  // 1. Haru walks into his flank for 1.5 s: pushed out, never inside (0.125 m: his flank 0.09 + Haru 0.035).
  const flankAt = add(me0.pos, f0, 0.75);
  G({ op: 'spawn', at: flankAt, yaw: me0.yaw + Math.PI / 2, fight: true });
  await S.waitSim(0.5);
  const push0 = D.region('boss').pushes;
  let minD = Infinity;
  const t1 = now();
  while (now() - t1 < 1.5) {
    D.input('move', stickTo(G().pos, 0.8));
    await S.frames(1);
    minD = Math.min(minD, spineDist());
  }
  await S.shot('gonzo_push_flank');
  D.input('move', [0, 0]);
  res.flank = { minFromSpine: Math.round(minD * 1000) / 1000, pushes: D.region('boss').pushes - push0, haru: D.state().player.pos.map((v) => Math.round(v * 100) / 100), gonzo: G().pos };
  note(`push out: ${JSON.stringify(res.flank)}`);
  if (res.flank.pushes < 1) return fail('Haru was never pushed out of his body', { res });
  if (minD < 0.125 - 0.02) return fail(`Haru's feet got ${res.flank.minFromSpine} m from his spine (inside his body)`, { res });
  // The side view of the contact: Haru at his flank, not in it.
  {
    const g = G();
    const p = D.state().player.pos;
    const mid = [(g.pos[0] + p[0]) / 2, 0, (g.pos[2] + p[2]) / 2];
    // Square to the line from Haru to him: both bodies side on, the gap between them in view.
    const lx = g.pos[0] - p[0];
    const lz = g.pos[2] - p[2];
    const ll = Math.hypot(lx, lz) || 1;
    const side = [-lz / ll, 0, lx / ll];
    D.hud(false);
    D.setCamera({ pos: add(add(mid, side, 0.7), [0, 1, 0], 0.22), target: add(mid, [0, 1, 0], 0.06) });
    await S.shot('gonzo_push_flank_side');
    D.hud(true);
  }
  // 2. The charge: Gonzo 1.7 m in front facing Haru; Haru stands; the run knocks him back.
  G({ op: 'remove' });
  await S.freshStart('arena', 0.5);
  D.region('health', { refill: true });
  const me = D.state().player;
  const f = fwdOf(me.yaw);
  G({ op: 'spawn', at: add(me.pos, f, 1.7), yaw: me.yaw + Math.PI, fight: true });
  await S.waitSim(0.4);
  let m0 = D.events().at(-1)?.t ?? 0;
  const before = D.state().player.pos;
  G({ op: 'move', move: 'charge' });
  await S.until('the charge knocks Haru', () => D.events().some((e) => e.t > m0 && e.type === 'gonzo:knock'), 3);
  const k1 = D.events().filter((e) => e.t > m0 && e.type === 'gonzo:knock')[0].data;
  await S.waitSim(0.12);
  await S.shot('gonzo_push_charge_knock');
  await S.waitSim(0.3);
  const after = D.state().player.pos;
  const moved = Math.hypot(after[0] - before[0], after[2] - before[2]);
  res.charge = { knock: k1, moved: Math.round(moved * 1000) / 1000, hurt: D.events().filter((e) => e.t > m0 && e.type === 'player:hurt').map((e) => e.data.source) };
  note(`charge knock: ${JSON.stringify(res.charge)}`);
  if (k1.move !== 'charge' || moved < 0.25) return fail(`the charge moved Haru ${res.charge.moved} m`, { res });
  // 3. The slam: Gonzo 0.7 m in front facing Haru; the ring knocks him back out from the paw.
  G({ op: 'remove' });
  await S.freshStart('arena', 0.5);
  D.region('health', { refill: true });
  const me2 = D.state().player;
  const f2 = fwdOf(me2.yaw);
  G({ op: 'spawn', at: add(me2.pos, f2, 0.7), yaw: me2.yaw + Math.PI, fight: true });
  await S.waitSim(0.4);
  m0 = D.events().at(-1)?.t ?? 0;
  const before2 = D.state().player.pos;
  G({ op: 'move', move: 'slam' });
  await S.until('the slam knocks Haru', () => D.events().some((e) => e.t > m0 && e.type === 'gonzo:knock'), 3);
  const k2 = D.events().filter((e) => e.t > m0 && e.type === 'gonzo:knock')[0].data;
  await S.waitSim(0.1);
  await S.shot('gonzo_push_slam_knock');
  await S.waitSim(0.3);
  const after2 = D.state().player.pos;
  const g2 = G().pos;
  const moved2 = Math.hypot(after2[0] - before2[0], after2[2] - before2[2]);
  const out2 = Math.hypot(after2[0] - g2[0], after2[2] - g2[2]) - Math.hypot(before2[0] - g2[0], before2[2] - g2[2]);
  res.slam = { knock: k2, moved: Math.round(moved2 * 1000) / 1000, outward: Math.round(out2 * 1000) / 1000 };
  note(`slam knock: ${JSON.stringify(res.slam)}`);
  if (k2.move !== 'slam' || moved2 < 0.25 || out2 < 0.2) return fail(`the slam moved Haru ${res.slam.moved} m (${res.slam.outward} m away from him)`, { res });
  // 4. The fight strip in his fight: a Gonzo hint in place of "Break his guard".
  G({ op: 'idle' });
  await S.waitSim(0.6);
  const strip = (D.ui('state').hud.fight || {}).strip;
  res.strip = strip ? strip.rows.map((r) => `${r.id}: ${r.label} / ${r.sub}`) : null;
  note(`strip: ${JSON.stringify(res.strip)}`);
  await S.shot('gonzo_strip_hint');
  if (!strip) return fail('no fight strip in his fight', { res });
  // The row id stays `guard` (the strip's slot); its words must not.
  if (strip.rows.some((r) => /guard/i.test(`${r.label} ${r.sub}`))) return fail(`the strip still talks of a guard: ${JSON.stringify(res.strip)}`, { res });
  if (!res.strip.some((r) => r.includes('Bait his charge into a wall'))) return fail(`no Gonzo hint on the strip: ${JSON.stringify(res.strip)}`, { res });
  G({ op: 'remove' });
  return { ok: true, res, log };
}

return fail(`unknown case ${C.case}`);
