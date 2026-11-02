// P5-023 Ginko's commands (GAME.md "Chapter 4 systems": Ally escort commands), debug mission ALLYLAB in ally_lab at night.
// Page side: the body of an async function; the scenario runs in lockstep. Haru is driven ONLY through debug.input (move,
// jump, look, ally_hold, ally_distract); the script reads state, events and region('ally') (read only probes: her info,
// her screen box, the distract aim). Staging: the camera's aim before a distract press (region('cameraPlace') with no feet:
// the screen centre is the marker, as in throw_lab and cat_lure_lab) and run B's restart. The rat is never moved by them.
//   Run A: Ginko follows Haru 0.8 to 1.6 m behind (the HUD chip: Following, the hint names both buttons); `ally_hold` (1):
//          Waiting, she stays put while Haru hops onto the low crate (a 0.32 m hop: a route she cannot follow) and looks round;
//          `ally_hold` again on the crate: she walks his trail to the crate's foot, cannot follow and calls once (ally:call);
//          Haru hops down beside her and she follows again; at the basin rack Haru aims at the can pile in the dark nook and
//          presses `ally_distract` (2): she runs there (Distracting), rattles (ally:rattle start sends the attendant to look,
//          ai:state investigate reason rattle), and Haru slips along the east lane to the drain hole (the mission completes)
//          while she runs back: no detection, no escort_spotted.
//   Run B: a restart; Haru sends her to the cans at the wrong moment (the attendant has just left his east end and walks
//          west toward the gap round the rack, under the work lamp): he sees her (escort_spotted id ginko) and it costs her a
//          pip (ally:hurt pips 2; the chip shows Hurt and two pips). Run A sends her as he arrives at his east end instead.
// Framing (the camera rule, Anmol 2026-10-29): every 0.25 s of sim from Ginko's spawn to run A's end, every actor: Haru whole
// in the frame; Ginko never covers Haru (her drawn box over his, nearer the lens) and the lens never inside her; the attendant
// never hides Haru and the lens never inside him. Ginko leaves and comes back into the lens (moving) and the attendant walks
// into it while he goes to look: both sampled. Negative control: NEZUMI_QUERY=allycamneg=1 pins Ginko's drawn body between
// the lens and Haru for 1 s of sim at the rack: the check must FAIL.
// Shots: ally_chip_following, ally_chip_waiting, ally_chip_distracting, ally_chip_hurt (the HUD chip), ally_prompts_kb and
// ally_prompts_pad (the command prompts on keyboard and on an Xbox pad), ally_beside (Ginko next to Haru from the play
// camera), ally_blocked (Haru on the crate, Ginko at its foot), ally_marker (the marker at the cans), ally_rattle (her rattle
// with the attendant coming), ally_slip.
const D = window.__nezumi.debug;
const S = window.__sim;
const NEG = /[?&]allycamneg=1/.test(location.search) || window.__allyNeg === true;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log, summary: log.slice(-14).join(' | ') });
const player = () => D.state().player;
const pos = () => player().pos;
const ally = () => D.region('ally');
const M = () => D.mission('state');
const ui = () => D.ui('state');
const chip = () => ui().hud.ally;
const A = (n) => D.region('anchorPos', { name: n });
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const R2 = (p) => p.map(r2);
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const mark = () => now() - 1e-6;
const guard = () => (D.region('aiState', { id: 'attendant' }) || [])[0] || null;
const why = () => {
  const g = guard();
  const a = ally();
  return `rat ${JSON.stringify(R2(pos()))} ${player().mode}; ginko ${a ? `${a.ally} at ${JSON.stringify(a.pos)} gap ${a.gap}` : 'none'}; attendant ${g ? `${g.state} at ${JSON.stringify(R2(g.pos))}` : 'none'}; mission ${M().status}`;
};
const until = (what, fn, simSec = 20, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
const quote = (t0) =>
  since(t0)
    .filter((e) => /^ally:/.test(e.type) || (e.type === 'mission:event' && /escort_spotted|detected|ally_hurt|caught/.test(e.data && e.data.type)) || (e.type === 'ai:state' && e.data && e.data.id === 'attendant'))
    .map((e) => `${(e.t - t0).toFixed(2)} ${e.type} ${JSON.stringify(e.data)}`);
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz, mag = 1) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [((dx * r[0] + dz * r[1]) / len) * mag, ((dx * f[0] + dz * f[1]) / len) * mag]);
};
const stop = () => D.input('move', [0, 0]);

// ---- Framing samples (every 0.25 s of sim while the window is open) -----------------------------------------------------
const rows = [];
const problems = [];
let win = false;
let nextAt = 0;
const seen = { ginko: { n: 0, on: 0, enters: 0, wasOn: null, minLens: Infinity }, guard: { n: 0, on: 0, enters: 0, wasOn: null, minLens: Infinity } };
const overlap = (a, b) => {
  const w = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0);
  const h = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0);
  return w > 0 && h > 0 ? w * h : 0;
};
const sample = () => {
  const t = now();
  const rs = D.region('ratScreen');
  const rd = D.region('ratDrawn');
  const g = guard();
  const gPts = g ? [[g.pos[0], g.pos[1] + 0.25, g.pos[2]], [g.pos[0], g.pos[1] + 0.95, g.pos[2]]] : [];
  const p = pos();
  const sc = D.region('screenOf', { points: [[p[0], p[1] + 0.06, p[2]], ...gPts] });
  const W = sc.w;
  const H = sc.h;
  const haru = !!rs && rs.visible && rs.x0 >= 0 && rs.y0 >= 0 && rs.x1 <= W && rs.y1 <= H;
  const haruLens = sc.pts[0].dist;
  const row = { t: r3(t), haru, ginko: null, guard: null };
  if (!haru) problems.push(`${t.toFixed(2)} s Haru not whole in the frame: ${JSON.stringify(rs && [rs.x0, rs.y0, rs.x1, rs.y1].map(Math.round))}`);
  const gs = D.region('ally', { op: 'screen' });
  const a = ally();
  if (gs && a) {
    const on = gs.visible && gs.x1 > 0 && gs.x0 < W && gs.y1 > 0 && gs.y0 < H;
    const gl = sc.lens ? Math.hypot(a.pos[0] - sc.lens[0], a.pos[1] + 0.05 - sc.lens[1], a.pos[2] - sc.lens[2]) : Infinity;
    const share = rd && on ? overlap(gs, rd) / Math.max(1, (rd.x1 - rd.x0) * (rd.y1 - rd.y0)) : 0;
    const s = seen.ginko;
    s.n++;
    if (on) s.on++;
    if (s.wasOn === false && on) s.enters++;
    s.wasOn = on;
    if (gs.lens < s.minLens) {
      s.minLens = gs.lens;
      s.minLensAt = r3(t);
      s.minLensOn = on;
    }
    row.ginko = { on, share: r2(share), lens: r3(gs.lens), nearer: gl < haruLens - 0.05, state: a.ally };
    if (on && share > 0.2 && gl < haruLens - 0.05) problems.push(`${t.toFixed(2)} s Ginko covers Haru (${Math.round(share * 100)}% of his body, ${r2(gl)} m from the lens, Haru ${r2(haruLens)} m)`);
    if (gs.lens < 0.06) problems.push(`${t.toFixed(2)} s the lens is inside Ginko (${r3(gs.lens)} m)`);
  }
  if (g && gPts.length) {
    const q = [sc.pts[1], sc.pts[2]];
    const on = q[0].on || q[1].on;
    const s = seen.guard;
    s.n++;
    if (on) s.on++;
    if (s.wasOn === false && on) s.enters++;
    s.wasOn = on;
    s.minLens = Math.min(s.minLens, q[0].dist);
    row.guard = { on, lens: r3(q[0].dist), state: g.state };
    if (q[0].front && q[0].dist < 0.3) problems.push(`${t.toFixed(2)} s the lens is inside the attendant (${q[0].dist} m)`);
    for (const x of q) if (rd && x.on && x.x > rd.x0 && x.x < rd.x1 && x.y > rd.y0 && x.y < rd.y1 && x.dist < haruLens - 0.05) problems.push(`${t.toFixed(2)} s the attendant hides Haru`);
  }
  rows.push(row);
};
/** One frame (a sample when one is due). */
const tick = async () => {
  if (win && now() >= nextAt) {
    nextAt += 0.25;
    sample();
  }
  await S.frames(1);
};
const waitTicks = async (what, fn, sec = 20) => {
  const t0 = now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (now() - t0 > sec) throw new Error(`timeout waiting for ${what} after ${sec} s of sim (${why()})`);
    await tick();
  }
};
const ticksFor = async (sec) => {
  const t = now() + sec;
  await waitTicks(`${sec} s`, () => now() >= t, sec + 2);
};
/** A clean press of a button (released, held for 2 frames, released), sampling meanwhile. */
const tap = async (action) => {
  D.input(action, false);
  await tick();
  D.input(action, true);
  await tick();
  await tick();
  D.input(action, false);
  await tick();
};
/** Walks to (x, z) steering every frame (lets go to turn when it would orbit the point, as shiro_hunt.js). */
const goto = async (pt, o = {}) => {
  const tol = o.tol ?? 0.08;
  const t0 = now();
  const w0 = performance.now();
  let last = null;
  let lastT = t0;
  let halt = false;
  for (;;) {
    const p = pos();
    const d = flat(p, pt);
    if (d <= tol || (o.until && o.until())) break;
    if (now() - t0 > (o.timeout ?? 30) || performance.now() - w0 > 120000) throw new Error(`goto ${JSON.stringify(R2(pt))} timed out (${why()})`);
    const dt = now() - lastT;
    if (last && dt > 0) {
      const sp = flat(p, last) / dt;
      const off = Math.abs(wrap(Math.atan2(pt[0] - p[0], pt[2] - p[2]) - Math.atan2(p[0] - last[0], p[2] - last[2])));
      if (d < 0.4 && sp > 0.15 && off > 1.0) halt = true;
      else if (halt && sp <= 0.1) halt = false;
      last = p;
      lastT = now();
    } else if (!last) last = p;
    if (halt) stop();
    else move(pt[0] - p[0], pt[2] - p[2], o.mag ?? (d < (o.slowAt ?? 0.2) ? (o.slow ?? 0.5) : 1));
    await tick();
  }
  if (o.stop !== false) stop();
};
/** Turns the follow camera (not the rat) so the screen centre puts the marker on `target`: yaw toward it, a pitch search. */
const aimAt = async (target) => {
  const feet = pos();
  const yaw = Math.atan2(target[0] - feet[0], target[2] - feet[2]);
  const want = flat(feet, target);
  let lo = -0.05;
  let hi = 0.85;
  let best = null;
  for (let i = 0; i < 22; i++) {
    const mid = (lo + hi) / 2;
    D.region('cameraPlace', { yaw, pitch: mid });
    const a = D.region('ally', { op: 'aim' });
    if (!a) throw new Error(`no aim at pitch ${mid}`);
    const err = flat(a.land, target);
    if (!best || err < best.err) best = { pitch: mid, err, land: a.land, dist: a.dist, yaw };
    if (a.dist > want) lo = mid;
    else hi = mid;
  }
  D.region('cameraPlace', { yaw, pitch: best.pitch });
  await tick();
  await tick();
  note(`aim: camera yaw ${r3(yaw)} pitch ${r3(best.pitch)}: the marker at ${JSON.stringify(R2(best.land))} (${r2(best.dist)} m from Haru, ${r2(best.err)} m off ${JSON.stringify(R2(target))})`);
  return best;
};
const shot = async (name) => {
  await S.shot(name);
};
const chipSays = (what) => `chip ${JSON.stringify(chip() && { state: chip().state, text: chip().text, pips: chip().pips, prompts: chip().prompts })} ${what}`;

const summary = { runA: {}, runB: {}, framing: {} };
try {
  // ---- Run A -------------------------------------------------------------------------------------------------------------
  await until('Ginko with Haru (ALLYLAB spawned her)', () => ally() && player() && player().grounded && chip(), 10);
  const tA = mark();
  win = true;
  nextAt = now();
  await ticksFor(0.6);
  const c0 = chip();
  note(chipSays('at the start'));
  if (!c0 || c0.state !== 'following' || c0.text !== 'Following') return fail(`the chip does not say Following: ${JSON.stringify(c0)}`);
  if (!(c0.prompts || []).some((p) => p.word === 'Wait' && p.glyph === '1') || !(c0.prompts || []).some((p) => p.word === 'Distract' && p.glyph === '2')) return fail(`the chip's prompts are not 1 Wait and 2 Distract: ${JSON.stringify(c0.prompts)}`);
  const hintEv = since(tA - 2, 'hud:hint').find((e) => e.data.id === 'ally_commands') || D.events().find((e) => e.type === 'hud:hint' && e.data.id === 'ally_commands');
  const tracker = ui().hud.tracker || {};
  note(`one-time hint: ${hintEv ? JSON.stringify(hintEv.data.text) : 'none'}; tracker hint now ${JSON.stringify(tracker.hint)}`);
  if (!hintEv && !/Press 1 .*Press 2/.test(String(tracker.hint))) return fail('no one-time hint for the commands');
  await shot('ally_chip_following');
  await shot('ally_prompts_kb');

  // Follow: north 1 m, then west to the crate's front.
  const gaps = [];
  const gapTick = () => {
    const a = ally();
    if (a && a.ally === 'follow') gaps.push(a.gap);
  };
  const start = pos();
  await goto([start[0], 0, start[2] + 1.0], { until: () => (gapTick(), false) });
  const CF = A('crate_front');
  await goto([CF[0] + 0.6, 0, CF[2] + 0.05], { until: () => (gapTick(), false) });
  await goto(CF, { tol: 0.05, until: () => (gapTick(), false) });
  await waitTicks('Ginko to stop behind Haru', () => ally().ally === 'follow' && ally().gap <= 1.6 && flat(ally().pos, pos()) <= 1.6, 6);
  await ticksFor(1.0);
  const ga = gaps.filter((g, i) => i > 30);
  summary.runA.followGap = { min: r3(Math.min(...ga)), max: r3(Math.max(...ga)), n: ga.length, stand: r3(flat(ally().pos, pos())) };
  note(`follow: trail gap ${summary.runA.followGap.min} to ${summary.runA.followGap.max} m over ${ga.length} steps; standing ${summary.runA.followGap.stand} m from Haru`);
  if (summary.runA.followGap.max > 1.65 || summary.runA.followGap.stand < 0.75) return fail(`the follow gap left 0.8 to 1.6 m: ${JSON.stringify(summary.runA.followGap)}`);
  // Ginko next to Haru from the play camera: the camera (not the rat) turned round to his side (staging, as the aim) at the
  // first yaw that has both whole in the frame and apart.
  {
    const h = pos();
    const g = ally().pos;
    const base = Math.atan2(h[0] - g[0], h[2] - g[2]);
    let pick = null;
    const tried = [];
    for (const off of [1.8, -1.8, 2.0, -2.0, 1.6, -1.6, 2.2, -2.2, 2.4, -2.4]) {
      D.region('cameraPlace', { yaw: base + off, pitch: 0.32 });
      await S.frames(2);
      const gs = D.region('ally', { op: 'screen' });
      const rd = D.region('ratDrawn');
      const W = gs.w;
      const H = gs.h;
      const inside = (b) => b && b.x0 > 8 && b.y0 > 8 && b.x1 < W - 8 && b.y1 < H - 8;
      tried.push(`${off}: g ${JSON.stringify(gs && [gs.x0, gs.y0, gs.x1, gs.y1, gs.visible].map((v) => (typeof v === 'number' ? Math.round(v) : v)))} h ${JSON.stringify(rd && [rd.x0, rd.y0, rd.x1, rd.y1].map(Math.round))} yaw ${r3(camYaw())}`);
      if (gs.visible && inside(gs) && inside(rd) && overlap(gs, rd) === 0) {
        pick = { off, g: [gs.x0, gs.y0, gs.x1, gs.y1].map(Math.round), h: [rd.x0, rd.y0, rd.x1, rd.y1].map(Math.round) };
        break;
      }
    }
    await ticksFor(0.3);
    await shot('ally_beside');
    if (!pick) note(`beside tried: ${tried.join(' | ')}`);
    note(`beside: ${pick ? `camera ${r3(pick.off)} rad off her bearing: Ginko's box ${JSON.stringify(pick.g)}, Haru's ${JSON.stringify(pick.h)}` : 'no yaw had both whole in the frame'}`);
    if (!pick) return fail('no camera yaw shows Ginko and Haru side by side');
  }

  // Wait here.
  const tW = mark();
  await tap('ally_hold');
  await waitTicks('Ginko waiting', () => ally().ally === 'wait', 2);
  const waitAt = ally().pos;
  await ticksFor(0.4);
  if (chip().state !== 'waiting' || chip().text !== 'Waiting' || !(chip().prompts || []).some((p) => p.word === 'Follow')) return fail(`the chip does not say Waiting (with 1 Follow): ${JSON.stringify(chip())}`);
  await shot('ally_chip_waiting');
  // The route she cannot follow: hop onto the low crate (north west), look round from its top.
  const CT = A('crate_top');
  await goto([CF[0], 0, CF[2] + 0.28], { tol: 0.04, slowAt: 0.3, slow: 0.4 });
  move(CT[0] - pos()[0], CT[2] - pos()[2], 0.6);
  await tick();
  await tap('jump');
  await waitTicks('Haru on the crate', () => player().grounded && pos()[1] > 0.28 && player().mode === 'ground', 4);
  await goto(CT, { tol: 0.06, slowAt: 0.15, slow: 0.35 });
  await ticksFor(1.2);
  const waited = flat(ally().pos, waitAt);
  note(`Haru on the crate at ${JSON.stringify(R2(pos()))}; Ginko waited ${r3(waited)} m from her spot (${ally().ally})`);
  if (waited > 0.02 || ally().ally !== 'wait') return fail(`Ginko did not hold her spot while Haru climbed: moved ${waited} m, ${ally().ally}`);
  summary.runA.wait = { held: r3(waited) };
  // Follow again: she walks to the crate's foot, cannot hop it, and calls once.
  const tF = mark();
  await tap('ally_hold');
  await waitTicks('Ginko blocked at the crate', () => ally().ally === 'blocked', 8);
  await ticksFor(3.0);
  const calls = since(tF, 'ally:call');
  await shot('ally_blocked');
  note(`blocked at ${JSON.stringify(ally().pos)}: ${calls.length} call(s) ${JSON.stringify(calls.map((e) => e.data))}; chip ${chip().text}`);
  if (calls.length !== 1) return fail(`expected one call when she could not follow, got ${calls.length}`);
  if (ally().pos[1] > 0.05) return fail(`Ginko climbed onto the crate: ${JSON.stringify(ally().pos)}`);
  summary.runA.blocked = { at: ally().pos, calls: calls.length, chip: chip().text };
  // Down beside her: she follows again.
  const gp = ally().pos;
  await goto([gp[0] + 0.15, 0, gp[2]], { tol: 0.25, until: () => pos()[1] < 0.05 && flat(pos(), gp) < 0.38, timeout: 8 });
  await goto([gp[0] + 0.3, 0, gp[2] + 0.05], { tol: 0.06, until: () => pos()[1] < 0.05 && flat(pos(), gp) < 0.36, timeout: 8 });
  stop();
  await waitTicks('Ginko following again', () => ally().ally === 'follow', 4);
  note(`down beside her: ${ally().ally}; events ${quote(tW).slice(-6).join(' | ')}`);

  // To the rack; the distract to the cans in the dark nook.
  const WAIT = A('ally_wait');
  await goto([WAIT[0] + 0.1, 0, WAIT[2] - 0.9]);
  await goto(WAIT, { tol: 0.05 });
  await waitTicks('Ginko stopped behind Haru', () => ally().ally === 'follow' && ally().gap < 1.4 && ally().gap > 0.7, 5);
  await ticksFor(0.8);
  // Her way round a corner (read only): from behind the rack to the aisle north of it, on her nav grid.
  {
    const to = ally().pos[2] > 0.8 ? [0.6, 0, 0.2] : [0.6, 0, 1.6];
    const rt = D.region('ally', { op: 'route', to });
    note(`route probe: from ${JSON.stringify(ally().pos)} to ${JSON.stringify(to)}: ${rt && rt.points ? `${rt.points.length} points ${JSON.stringify(rt.points)}` : 'none'}; grid built in ${rt && rt.gridMs} ms`);
    summary.runA.route = rt;
    if (!rt || !rt.points || rt.points.length < 2) return fail(`no way round the rack for her: ${JSON.stringify(rt)}`);
  }

  if (NEG) {
    // Negative control: her body pinned between the lens and Haru for 1 s of sim (the check must fail).
    const lens = D.region('screenOf', { points: [pos()] }).lens;
    const h = pos();
    const k = 0.45;
    const at = [h[0] + (lens[0] - h[0]) * k, h[1] + 0.06 + (lens[1] - h[1] - 0.06) * k - 0.05, h[2] + (lens[2] - h[2]) * k];
    D.region('ally', { op: 'pin', at });
    note(`NEGATIVE CONTROL: Ginko pinned at ${JSON.stringify(R2(at))} between the lens and Haru for 1 s`);
    await ticksFor(1.0);
    D.region('ally', { op: 'pin', at: null });
    await ticksFor(0.3);
  }
  // A player sends her as the attendant arrives at his east end and looks south (walking west, or from his west end, he
  // looks over her way round the rack's end).
  // The moment he gets there (he stands 3 s there looking south): away from it first, then back on it.
  await waitTicks('the attendant away from his east end', () => guard() && flat(guard().pos, A('guard_b')) > 0.4, 14);
  await waitTicks('the attendant arriving at his east end', () => guard() && guard().state === 'patrol' && flat(guard().pos, A('guard_b')) < 0.05, 14);
  const RS = A('rattle_spot');
  await aimAt(RS);
  await ticksFor(0.3);
  const thr = D.region('throw');
  note(`marker shown ${thr.marker} at ${JSON.stringify(thr.aim && thr.aim.land)}`);
  if (!thr.marker) return fail('the marker does not show for Ginko');
  await shot('ally_marker');
  const tD = mark();
  await tap('ally_distract');
  const cmd = await waitTicks('the distract command', () => since(tD, 'ally:command').find((e) => e.data.cmd === 'distract'), 1);
  note(`distract: ${JSON.stringify(cmd.data)}; her nav grid built in ${ally().gridMs} ms`);
  if (!cmd.data.ok) return fail(`the distract was refused: ${JSON.stringify(cmd.data)}`);
  await ticksFor(0.3);
  if (chip().state !== 'distracting' || chip().text !== 'Distracting') return fail(`the chip does not say Distracting: ${JSON.stringify(chip())}`);
  await shot('ally_chip_distracting');
  const rs = await waitTicks('the rattle start', () => since(tD, 'ally:rattle').find((e) => e.data.phase === 'start'), 8);
  note(`rattle: ${JSON.stringify(rs.data)} ${(rs.t - tD).toFixed(2)} s after the press`);
  if (!(rs.data.guards || []).includes('attendant')) return fail(`the rattle sent no attendant to look: ${JSON.stringify(rs.data)}`);
  const look = await waitTicks('the attendant going to look', () => since(tD, 'ai:state').find((e) => e.data.id === 'attendant' && e.data.reason === 'rattle'), 2);
  note(`attendant: ${JSON.stringify(look.data)}`);
  await ticksFor(1.0);
  await shot('ally_rattle');
  // The slip: along the rack's south side and up the east lane to the drain hole while he looks at the cans.
  const LS = A('lane_south');
  const GOAL = A('ally_goal');
  await goto([LS[0] - 0.3, 0, LS[2]], { tol: 0.12, stop: false });
  await goto([LS[0], 0, LS[2] + 0.6], { tol: 0.12, stop: false });
  await goto([LS[0], 0, GOAL[2] - 0.9], { tol: 0.12, stop: false });
  await shot('ally_slip');
  await goto(GOAL, { tol: 0.1, until: () => M().status !== 'running', timeout: 20 });
  await until('the mission complete', () => M().status === 'complete' || M().status === 'won' || ui().screen === 'missionEnd' || ui().screen === 'results', 6);
  const backEv = await waitTicks('Ginko back from the nook', () => since(tD, 'ally:state').find((e) => e.data.from === 'back'), 10).catch(() => null);
  win = false;
  const qa = quote(tA);
  summary.runA.events = qa;
  note(`run A events: ${qa.join(' | ')}`);
  const bad = since(tA).filter((e) => e.type === 'mission:event' && /detected|escort_spotted|ally_hurt|caught/.test(e.data.type));
  if (bad.length) return fail(`run A was seen: ${bad.map((e) => JSON.stringify(e.data)).join(', ')}`);
  if (!since(tA, 'mission:complete').length && !/complete|won/.test(M().status)) note(`mission status ${M().status}`);
  note(`run A: complete (${M().status}); Ginko ${backEv ? `ran back (${JSON.stringify(backEv.data)})` : 'still away at the end'}`);

  // ---- Framing verdict ---------------------------------------------------------------------------------------------------
  summary.framing = {
    samples: rows.length,
    from: rows[0] && rows[0].t,
    to: rows.length ? rows[rows.length - 1].t : null,
    ginko: { ...seen.ginko, wasOn: undefined, minLens: r3(seen.ginko.minLens) },
    attendant: { ...seen.guard, wasOn: undefined, minLens: r3(seen.guard.minLens) },
    problems: problems.length,
  };
  note(`framing: ${rows.length} samples every 0.25 s of sim from ${summary.framing.from} to ${summary.framing.to}; Ginko on screen in ${seen.ginko.on}, entered the frame ${seen.ginko.enters} times, lens never nearer than ${r3(seen.ginko.minLens)} m (at ${seen.ginko.minLensAt} s, on screen ${seen.ginko.minLensOn}); attendant on screen in ${seen.guard.on}, entered ${seen.guard.enters} times, lens ${r3(seen.guard.minLens)} m+; problems ${problems.length}`);
  if (problems.length) return { ok: false, reason: `framing${NEG ? ' (negative control)' : ''}: ${problems.length} bad samples: ${problems.slice(0, 3).join('; ')}`, log, summary };
  if (seen.ginko.enters < 1 || seen.guard.enters < 1) return fail(`a moving actor never came into the lens while sampled (Ginko ${seen.ginko.enters}, attendant ${seen.guard.enters})`);

  // ---- Run B: she is seen, a pip ------------------------------------------------------------------------------------------
  await D.startMission('ALLYLAB');
  await until('run B: Ginko with Haru', () => M().status === 'running' && ally() && ally().pips === 3 && player() && player().grounded, 20, { wallMs: 60000 });
  S.progress('run B');
  const tB = mark();
  await ticksFor(0.5);
  await goto([WAIT[0] + 0.1, 0, WAIT[2] - 0.9]);
  await goto(WAIT, { tol: 0.05 });
  await waitTicks('run B: Ginko stopped', () => ally().ally === 'follow' && ally().gap < 1.4, 5);
  await ticksFor(0.6);
  // The wrong moment: he has just left his east end and walks west toward the gap round the rack's end.
  await waitTicks('run B: the attendant at his east end', () => guard() && guard().state === 'patrol' && flat(guard().pos, A('guard_b')) < 0.05, 14);
  await waitTicks('run B: the attendant walking west', () => guard() && guard().state === 'patrol' && flat(guard().pos, A('guard_b')) > 0.35, 14);
  // The same send as run A, at the wrong moment: her way round the rack's west end crosses the work lamp's pool in front of
  // him.
  await aimAt(A('rattle_spot'));
  const tS = mark();
  await tap('ally_distract');
  const cmdB = await waitTicks('run B: the distract command', () => since(tS, 'ally:command').find((e) => e.data.cmd === 'distract'), 1);
  note(`run B: distract ${JSON.stringify(cmdB.data)}`);
  if (!cmdB.data.ok) return fail(`run B: the distract was refused: ${JSON.stringify(cmdB.data)}`);
  const hurt = await waitTicks('run B: Ginko seen (a pip)', () => since(tS, 'ally:hurt')[0], 10).catch((e) => {
    note(`run B events: ${quote(tS).join(' | ')}`);
    throw e;
  });
  await ticksFor(0.3);
  const ch = chip();
  await shot('ally_chip_hurt');
  const spot = since(tS, 'mission:event').find((e) => e.data.type === 'escort_spotted');
  note(`run B: ${JSON.stringify(spot && spot.data)} -> ally:hurt ${JSON.stringify(hurt.data)}; ${chipSays('after the pip')}`);
  summary.runB = { spotted: spot && spot.data, hurt: hurt.data, chip: ch && { text: ch.text, pips: ch.pips }, events: quote(tB) };
  if (hurt.data.pips !== 2 || !spot || spot.data.data.id !== 'ginko') return fail(`run B: expected escort_spotted id ginko and 2 pips left: ${JSON.stringify(summary.runB)}`);
  if (!ch || ch.pips !== 2) return fail(`run B: the chip shows ${ch && ch.pips} pips`);
  note(`run B events: ${quote(tB).join(' | ')}`);

  // ---- The prompts on a pad (an Xbox pad's Guide press makes it the prompt device) ------------------------------------------
  const pads = (() => {
    const mk = (id, index) => ({ id, index, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons: Array.from({ length: 18 }, () => ({ pressed: false, value: 0 })) });
    return { xbox: mk('Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)', 0) };
  })();
  const realPads = navigator.getGamepads.bind(navigator);
  navigator.getGamepads = () => [pads.xbox];
  try {
    pads.xbox.buttons[16] = { pressed: true, value: 1 };
    await S.frames(4);
    pads.xbox.buttons[16] = { pressed: false, value: 0 };
    await until('the pad prompts', () => (chip() && (chip().prompts || []).some((p) => p.glyph === 'Left')) || null, 3).catch(() => null);
    await ticksFor(0.3);
    const pc = chip();
    note(`pad prompts: ${JSON.stringify(pc && pc.prompts)}`);
    await shot('ally_prompts_pad');
    if (!pc || !(pc.prompts || []).some((p) => p.glyph === 'Left') || !(pc.prompts || []).some((p) => p.glyph === 'Down')) return fail(`the pad prompts are not the D-pad left and down: ${JSON.stringify(pc && pc.prompts)}`);
    summary.prompts = { keyboard: c0.prompts, pad: pc.prompts };
  } finally {
    navigator.getGamepads = realPads;
    await S.key('KeyL');
  }
  return { ok: true, log, summary };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log, summary };
} finally {
  stop();
  for (const a of ['jump', 'ally_hold', 'ally_distract', 'look']) D.input(a, a === 'look' ? [0, 0] : false);
}
