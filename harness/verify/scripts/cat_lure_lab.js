// P5-022 the food lure and the hired market cat (GAME.md "Chapter 4 systems": Food lure), mission CATLURELAB in shiro_lab at
// night. Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY through
// window.__nezumi.debug.input (move, throw); the script reads state, events, region('marketCat') and region('throw') (read
// only, the aim probe too). The one staging call is the camera's aim before the throw (region('cameraPlace') with no feet:
// the screen centre is the aim, as in throw_lab); the rat is never moved by it.
//   The market cat lurks north of the middle gap; when Haru sets off from lure_start the mission script pulls the ambush
//   trigger (cat:ambush) and the cat runs to its post in the gap, facing south (ai:marketcat ambush, state ambush>guard).
//   A (no throw): Haru walks to lure_throw (outside its cone), then to the gap's south east edge and waits there: the cat
//     sees him and pounces (state guard>pounce, tell, leap, land hit), the caught flow runs (mission:event caught by
//     market_cat, toast "The market cat pounced", back at lure_start).
//   B (the throw): the same walk to lure_throw; the HUD throw chip shows the fish scrap (2 left, the throw glyph; the one-time
//     hint said what it does); the camera aimed so the marker sits at lure_scrap (south west of the post); one press: the
//     scrap lies (throw:event scrap), it turns the cat (throw:event lure, ai:marketcat lure), the cat walks over and eats
//     (ai:marketcat eat) facing away from Haru; Haru walks through the gap behind it to lure_goal: never seen, no pounce, the
//     mission completes.
// Shots: cat_lure_marker (the marker at the scrap spot, the HUD chip), cat_lure_eat_play (the cat eating, play camera), and
// cat_lure_slip (Haru in the gap behind the eating cat).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log, summary: log.slice(-14).join(' | ') });
const player = () => D.state().player;
const pos = () => player().pos;
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const A = (n) => D.region('anchorPos', { name: n });
const mc = () => (D.region('marketCat').cats || []).find((c) => c.id === 'market_cat');
const th = () => D.region('throw');
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const mcEv = (t, kind) => since(t, 'ai:marketcat').filter((e) => !kind || e.data.type === kind);
const states = (t) => mcEv(t, 'state').map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`);
const thEv = (t, phase) => since(t, 'throw:event').filter((e) => !phase || e.data.phase === phase);
const M = () => D.mission('state');
const ui = () => D.ui('state');
const now = () => S.clock().t;
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const stop = () => D.input('move', [0, 0]);
const why = () => {
  const c = mc();
  return `rat ${JSON.stringify(pos().map(r2))} ${player().mode}, cat ${c ? `${c.state} ${c.mode} at ${JSON.stringify(c.pos)} sight ${c.sight} seen ${c.seen} off ${c.ratOff}` : 'none'}, mission ${M().status}`;
};
const until = (what, fn, simSec = 30, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
/** Steers once per render frame toward (x, z) (shiro_hunt.js's goto: lets go to turn when it would orbit the point). */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.1;
  const t0 = now();
  let last = null;
  let lastT = t0;
  let halt = false;
  for (;;) {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol) break;
    if (now() - t0 > (o.timeout ?? 40)) throw new Error(`goto (${x}, ${z}) timed out (${why()})`);
    if (o.watch && (await o.watch())) break;
    const dt = now() - lastT;
    if (last && dt > 0) {
      const sp = flat(p, last) / dt;
      const off = Math.abs(wrap(Math.atan2(x - p[0], z - p[2]) - Math.atan2(p[0] - last[0], p[2] - last[2])));
      if (d < 0.4 && sp > 0.15 && off > 1.0) halt = true;
      else if (halt && sp <= 0.1) halt = false;
      last = p;
      lastT = now();
    } else if (!last) last = p;
    if (halt) {
      stop();
      await S.frames(1);
      continue;
    }
    move(x - p[0], z - p[2]);
    await S.frames(1);
  }
  if (!o.keep) stop();
};
/** Waits for the caught flow to run to its end; returns {toast, results}. */
const caughtFlow = async (t0) => {
  let resultsSeen = false;
  await until('the caught flow to end', () => {
    const u = ui();
    if (u.results !== null || u.screen === 'results') resultsSeen = true;
    return u.retry.phase === 'idle' && M().status === 'running' && since(t0).some((e) => e.type === 'restart');
  }, 20);
  const retry = since(t0, 'retry')[0];
  const toastEv = await until('the reason toast', () => D.events().find((e) => e.type === 'hud:toast' && retry && e.w >= retry.w), 5);
  return { toast: toastEv.data.text, results: resultsSeen, reason: retry?.data.reason };
};
/** Turns the follow camera (not the rat) so the screen centre lands the throw on `target`: yaw toward it, a pitch search. */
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
    const a = D.region('throw', { probe: true });
    if (!a) throw new Error(`no aim at pitch ${mid}`);
    const err = flat(a.land, target);
    if (!best || err < best.err) best = { pitch: mid, err, land: a.land, dist: a.dist, yaw };
    if (a.dist > want) lo = mid;
    else hi = mid;
  }
  D.region('cameraPlace', { yaw, pitch: best.pitch });
  await S.frames(2);
  note(`aim: camera yaw ${r3(yaw)} pitch ${r3(best.pitch)} lands ${JSON.stringify(best.land.map(r2))} (${r2(best.dist)} m, ${r2(best.err)} m off ${JSON.stringify(target.map(r2))})`);
  return best;
};
/** The opening: Haru sets off (the trigger), walks to lure_throw; the cat springs to its post and guards. */
const opening = async (tag) => {
  await until(`${tag}: the market cat lurking`, () => mc() && mc().state === 'lurk' && player() && player().grounded, 15);
  const e0 = mark();
  const T = A('lure_throw');
  const P = A('lure_post');
  await goto(T[0], T[2], { tol: 0.08 });
  await until(`${tag}: the cat guarding its post`, () => mc().state === 'guard' && flat(mc().pos, P) < 0.35, 10);
  const amb = mcEv(e0, 'ambush')[0];
  const trig = since(e0, 'cat:ambush')[0];
  if (!amb || !trig) return { err: `${tag}: no ambush (cat:ambush ${!!trig}, ai:marketcat ambush ${!!amb})` };
  note(`${tag}: cat:ambush ${JSON.stringify(trig.data)} -> ai:marketcat ambush ${JSON.stringify(amb.data.data)}; states ${states(e0).join(', ')}`);
  const c = mc();
  note(`${tag}: at lure_throw ${JSON.stringify(pos().map(r2))}; the cat guards at ${JSON.stringify(c.pos)} yaw ${c.yaw} (Haru ${c.ratDist} m off, ${r2(c.ratOff)} rad off its facing, sight ${c.sight}, seen ${c.seen})`);
  if (c.seen || c.state !== 'guard') return { err: `${tag}: the cat saw Haru at lure_throw (${why()})` };
  return { e0 };
};

try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.ui('setting', { path: 'camera.follow', value: 'off' });
  await until('the mission running', () => M().status === 'running' && D.state().region === 'shiro_lab', 20);
  const start = A('lure_start');
  const edge = [0.3, 0, 1.05];

  // ---- A: no throw. The cat sees Haru at the gap and pounces: the caught flow.
  let o = await opening('A');
  if (o.err) return fail(o.err);
  const eA = o.e0;
  const hud0 = ui().hud;
  note(`A: HUD throw chip ${JSON.stringify(hud0.throwChip)}`);
  if (!hud0.throwChip || hud0.throwChip.id !== 'fish_scrap' || hud0.throwChip.left !== 2 || !hud0.throwChip.glyph) return fail(`A: the throw chip should show the fish scrap with 2 left: ${JSON.stringify(hud0.throwChip)}`);
  const hint = D.events().filter((e) => e.type === 'hud:hint' && e.data.id === 'fish_scrap')[0];
  const seenHint = (D.mission('save').eventsSeen || []).includes('hint:fish_scrap');
  note(`A: the one-time hint: ${hint ? JSON.stringify(hint.data.text) : 'not in the log'} (save eventsSeen hint:fish_scrap ${seenHint})`);
  if (!seenHint) return fail('A: the fish scrap hint never went up');
  await goto(edge[0], edge[2], { tol: 0.08 });
  note(`A: Haru waits at the gap's edge ${JSON.stringify(pos().map(r2))}`);
  // A still rat: the led aim of a pounce from a walk may land short of him (as Shiro's); the next one catches him.
  await until('A: a pounce lands on Haru', () => mcEv(eA, 'land').some((e) => e.data.data.hit) || M().status !== 'running', 10);
  const tells = mcEv(eA, 'tell').map((e) => JSON.stringify(e.data.data.aim));
  const leaps = mcEv(eA, 'leap').map((e) => JSON.stringify(e.data.data));
  const lands = mcEv(eA, 'land').map((e) => e.data.data);
  const land = lands.find((l) => l.hit);
  note(`A: states ${states(eA).join(', ')}; tells at ${tells.join(' ')}; leaps ${leaps.join(' ')}; lands ${JSON.stringify(lands)}`);
  if (!land) return fail(`A: the cat did not catch Haru (${why()})`);
  const caughtEv = since(eA, 'mission:event').find((e) => e.data.type === 'caught');
  note(`A: mission:event ${JSON.stringify(caughtEv?.data)}`);
  if (!caughtEv || caughtEv.data.data.by !== 'market_cat') return fail(`A: no mission:event caught by market_cat`);
  const fA = await caughtFlow(eA);
  note(`A: caught flow: toast "${fA.toast}", reason ${fA.reason}, results ${fA.results}, Haru ${r2(flat(pos(), start))} m from lure_start`);
  if (fA.toast !== 'The market cat pounced' || fA.results || fA.reason !== 'caught') return fail(`A: the caught flow did not run (${JSON.stringify(fA)})`);
  S.progress('A caught');

  // ---- B: the throw. The scrap turns the cat; Haru slips through behind it.
  o = await opening('B');
  if (o.err) return fail(o.err);
  const eB = o.e0;
  const t0 = th();
  if (t0.item !== 'fish_scrap' || t0.left !== 2) return fail(`B: the pouch should be full again (${JSON.stringify({ item: t0.item, left: t0.left })})`);
  const scrapAt = A('lure_scrap');
  const aim = await aimAt(scrapAt);
  if (aim.err > 0.3) return fail(`B: no camera pitch lands the scrap at lure_scrap (best ${r2(aim.err)} m off)`);
  await S.frames(3);
  const tm = th();
  if (!tm.marker || !tm.aim || flat(tm.aim.land, scrapAt) > 0.35) return fail(`B: the marker is not at the scrap spot: ${JSON.stringify(tm.aim)}`);
  note(`B: the marker at ${JSON.stringify(tm.aim.land.map(r2))} (${r2(flat(tm.aim.land, scrapAt))} m off lure_scrap)`);
  await S.shot('cat_lure_marker');
  // The shot may let the follow camera ease a little: aim again on the step of the press.
  await aimAt(scrapAt);
  const e1 = mark();
  D.input('throw', true);
  await S.frames(2);
  D.input('throw', false);
  await until('B: the scrap lies', () => thEv(e1, 'scrap').length > 0, 4);
  const sc = thEv(e1, 'scrap')[0];
  const toss = thEv(e1, 'toss')[0];
  note(`B: throw:event toss ${JSON.stringify({ at: toss.data.at.map(r2), left: toss.data.left, dist: toss.data.dist })}, scrap ${JSON.stringify({ id: sc.data.id, at: sc.data.at.map(r2) })}`);
  await until('B: the scrap turns the cat', () => thEv(e1, 'lure').length > 0, 2);
  const lu = thEv(e1, 'lure')[0];
  const mlu = mcEv(e1, 'lure')[0];
  note(`B: throw:event lure ${JSON.stringify(lu.data.cats)}; ai:marketcat lure ${JSON.stringify(mlu?.data.data)}`);
  if (!lu.data.cats.includes('market_cat')) return fail('B: the scrap did not turn the market cat');
  await until('B: the cat eats', () => mcEv(e1, 'eat').length > 0, 6);
  const eat = mcEv(e1, 'eat')[0];
  const ce = mc();
  const faceOff = ce.ratOff;
  note(`B: ai:marketcat eat ${JSON.stringify(eat.data.data)} at ${JSON.stringify(eat.data.pos)}; Haru ${ce.ratDist} m off, ${r2(faceOff)} rad off its facing (it faces away)`);
  if (faceOff === null || faceOff < 1.6) return fail(`B: the eating cat does not face away from Haru (${faceOff} rad)`);
  await S.waitSim(0.6);
  await S.shot('cat_lure_eat_play');
  // Through the gap behind it to the goal; it must never see Haru.
  let worst = { off: Infinity, sight: 0 };
  const watch = async () => {
    // The goal reached: the mission ends and takes its cat out.
    if (M().status !== 'running') return true;
    const c = mc();
    if (!c) throw new Error(`B: the market cat is gone (${JSON.stringify(D.region('marketCat'))}, mission ${M().status}, region ${D.state().region}, events ${JSON.stringify(since(e1).slice(-6).map((e) => e.type + ':' + JSON.stringify(e.data).slice(0, 80)))})`);
    if (c.ratOff !== null && c.ratOff < worst.off) worst = { off: c.ratOff, sight: Math.max(worst.sight, c.sight) };
    worst.sight = Math.max(worst.sight, c.sight);
    return c.state !== 'eat' && c.state !== 'lured' && c.state !== 'return';
  };
  await goto(edge[0], edge[2], { tol: 0.1, keep: true, watch });
  const G = A('lure_goal');
  let shotTaken = false;
  await goto(G[0], G[2], {
    tol: 0.15,
    watch: async () => {
      if (!shotTaken && pos()[2] > 1.55) {
        shotTaken = true;
        await S.shot('cat_lure_slip');
      }
      return M().status !== 'running' || (await watch());
    },
  });
  await until('B: the mission completes', () => M().status !== 'running' || ui().screen === 'missionEnd' || ui().screen === 'results', 6);
  const sB = states(eB);
  note(`B: states ${sB.join(', ')}; the cat's sight peaked at ${r3(worst.sight)}, Haru never nearer than ${r2(worst.off)} rad to its facing; mission ${M().status}`);
  if (sB.some((s) => s.includes('>pounce') || s.includes('>chase'))) return fail(`B: the cat went after Haru (${sB.join(', ')})`);
  if (mcEv(eB, 'leap').length > 0) return fail('B: the cat leapt');
  if (M().status !== 'complete') return fail(`B: the mission did not complete (${M().status})`);
  const ate = mcEv(eB, 'ate')[0];
  note(`B: done at ${JSON.stringify(pos().map(r2))} (${r2(flat(pos(), G))} m from lure_goal)${ate ? '; the cat had eaten' : '; the cat was still eating'}`);
  return { ok: true, log, summary: log.slice(-6).join(' | ') };
} catch (e) {
  return fail(`${e && e.message ? e.message : e}`);
} finally {
  stop();
  D.ui('setting', { path: 'camera.follow', value: 'strong' });
}
