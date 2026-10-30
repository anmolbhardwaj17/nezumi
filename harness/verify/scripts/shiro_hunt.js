// P4-009 Shiro the hunter in shiro_lab, mission SHIROLAB (Haru starts on the lane at rat_s, the objective is goal_n in the
// north; Shiro starts stalking from shiro_den in the west; ambush spots amb_east (watching exit_east, the 2.2 m gap between
// the pillars gap_2 and gap_3) and amb_mid (watching exit_mid)). Page side: the body of an async function. The rat is
// driven ONLY through debug.input (move, sneak, sprint, look, dodge, throw, interact); the script reads region('shiro')
// (read only), the event log (ai:shiro, ai:attack, ai:sneeze, mission events) and the HUD and audio facts. Staging is
// marked where used: region('cameraPlace', {feet}) puts the rat somewhere to start a case, region('shiro', {op}) sets
// Shiro up (place and state) for a case. One case per scenario (window.__shiroCase):
//   ambush       the bot walks the obvious way north; Shiro predicts it and waits crouched at amb_east before Haru gets to
//                exit_east (both arrival times quoted, his 1 s or more ahead); walking on, the tell and the led pounce
//                catch him (the caught flow); the chase music plays
//   lose_wire    Haru on the tower top with Shiro chasing: over the wire to the perch; Shiro cannot follow (no route,
//                the wire) and loses him 6 to 8 s after Haru gets onto the perch
//   learn        Shiro held still far off (staged), Haru hides twice in the tarp tent (A); Shiro is set searching from
//                the middle of the yard: the tent is the first hide spot he searches
//   pellet       a pepper pellet at Shiro's feet (staged 2.6 m off with no lock on Haru yet): he sneezes, is blind 3 s
//                (sight 0 while Haru walks in front of him), then searches
//   pounce_dodge the tell is 0.45 s; a dodge pressed on the tell avoids the catch (a miss, 0.8 s recovery); standing still
//                he is caught and the caught flow runs (toast Caught, back at the start, no results page)
//   shots        stills from rat height: shiro_stalk, shiro_ambush_crouch, shiro_tell (staged poses)
//   tell_live    P4-040, live brain frames: Shiro set chasing 2.5 m and 0.5 m off; half way through each tell (just after
//                the HUD eye's second beat) the play camera and Haru's eye view (rat height) are shot on the held step,
//                and the HUD eye must be beating (pulse) with Shiro crouched in the tell
// With `shot` the ambush case also shoots the live crouch at the spot when Haru is 2.5 m off and the live tell there.
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__shiroCase || {};
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const player = () => D.state().player;
const pos = () => player().pos;
const r2 = (n) => Math.round(n * 100) / 100;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const A = (n) => D.region('anchorPos', { name: n });
const sh = () => D.region('shiro').hunters.find((h) => h.id === 'shiro');
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const shEv = (t, kind) => since(t, 'ai:shiro').filter((e) => !kind || e.data.type === kind);
const states = (t) => shEv(t, 'state').map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`);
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
  const h = sh();
  return `rat ${JSON.stringify(pos().map(r2))} ${player().mode}, shiro ${h ? `${h.state} ${h.mode} at ${JSON.stringify(h.pos)} seen ${h.seen} unseen ${h.unseen}` : 'none'}, mission ${M().status}`;
};
const until = (what, fn, simSec = 30, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
/**
 * Steers once per render frame toward (x, z); `o.watch()` runs every frame and may return true to stop.
 * P4-077: close to the point (under 0.4 m) with the rat running more than 1 rad off it, the stick is let go until the rat
 * has stopped, then it turns and walks in. Steering on regardless put the rat in a 0.2 m orbit round the point (a walking
 * rat turns about 5 rad/s, so a point at its side is never reached), and a let go stick also takes the camera's yaw afresh
 * (`MoveRef`), so the next push is read against the same yaw this script reads.
 */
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
    D.input('sneak', !!o.sneak);
    D.input('sprint', !!o.sprint);
    // Hold a line of constant x (the obvious way north) while walking along it.
    const pull = o.lineX === undefined ? 0 : Math.max(-0.4, Math.min(0.4, (o.lineX - p[0]) * 6));
    move(x - p[0] + pull * d, z - p[2]);
    await S.frames(1);
  }
  if (!o.keep) {
    stop();
    D.input('sneak', false);
    D.input('sprint', false);
  }
};
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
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
/**
 * P4-040 live brain frames on one held step: the play camera (HUD on), then a rat height view from beside Haru (HUD
 * off) looking at Shiro's head; the follow camera back, the sim runs on.
 */
const liveShots = async (name) => {
  await S.holdNow();
  await S.frames(1);
  const cam = D.region('cameraInfo');
  const hud = (D.ui('state').hud.eyes ?? []).find((e) => e.id === 'shiro') ?? null;
  const w = D.region('catWalker', { id: 'shiro' })[0];
  await S.shot(`${name}_play`);
  const p = pos();
  const s = sh().pos;
  const d = Math.max(0.01, flat(p, s));
  // His head is about 0.25 m ahead of his feet: Haru's eye height 16 cm to his side (his own body out of the frame).
  const head = [s[0] + Math.sin(w.yaw) * 0.25, s[1] + 0.08, s[2] + Math.cos(w.yaw) * 0.25];
  const hd = Math.max(0.01, flat(p, head));
  const u = [(head[0] - p[0]) / hd, (head[2] - p[2]) / hd];
  D.hud(false);
  D.setCamera({ pos: [p[0] - u[1] * 0.16, p[1] + 0.075, p[2] + u[0] * 0.16], target: head });
  await S.shot(`${name}_rat`);
  D.hud(C.hud !== false);
  D.region('cameraPlace', { camYaw: cam.yaw, pitch: cam.pitch });
  S.release();
  return { dist: r2(d), state: sh().state, stateTime: sh().stateTime, mode: w.mode, eye: hud && { kind: hud.kind, shown: hud.shown, pulse: hud.pulse ?? 0 } };
};
/** Rat height still from `cam` looking at `target`. */
const still = async (name, cam, target) => {
  D.setCamera({ pos: cam, target });
  await S.frames(3);
  await S.shot(name);
};

try {
  D.hud(C.hud !== false);
  D.ui('setting', { path: 'access.subtitles', value: true });
  D.timeScale(C.scale ?? 2);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().mission !== 'SHIROLAB') return fail(`mission is ${D.state().mission}, not SHIROLAB`);
  await until('Shiro hunting', () => sh() && sh().state !== 'idle', 4);
  note(`start: rat ${JSON.stringify(pos().map(r2))}, shiro ${sh().state} at ${JSON.stringify(sh().pos)}`);

  if (C.case === 'ambush') {
    // Everything since the mission started (the pick comes in his first half second).
    const e0 = 0;
    const amb = A('amb_east');
    const exit = A('exit_east');
    let ratAtExit = null;
    let atExitShiro = null;
    let music = null;
    let liveCrouch = null;
    let liveTell = null;
    // The bot walks the obvious way: straight north along x 1.8 to the gap and on to the goal.
    await goto(1.8, 3.2, {
      lineX: 1.8,
      tol: 0.15,
      timeout: 30,
      watch: async () => {
        if (C.shot) {
          // P4-040: the live crouch at the spot with Haru 2.5 m off, and the live tell half way (after the eye's second beat).
          const h = sh();
          if (!liveCrouch && h.state === 'ambush' && h.atSpot && flat(pos(), h.pos) <= 2.5) liveCrouch = await liveShots('shiro_live_ambush');
          if (!liveTell && h.state === 'pounce' && !h.leap && h.stateTime >= 0.25) liveTell = await liveShots('shiro_live_ambush_tell');
        }
        const p = pos();
        if (!ratAtExit && p[2] >= exit[2] - 0.55) {
          ratAtExit = now();
          atExitShiro = sh();
        }
        const m = D.audio('state').music;
        if (m && (m.mood === 'chase' || m.mood === 'alert')) music = music ?? { mood: m.mood, t: now() };
        // Stop at the first landing: a catch, or a miss (then he stands still and waits for the next pounce).
        return since(e0, 'retry').length > 0 || sh().state === 'caught' || shEv(e0, 'land').length > 0;
      },
    });
    stop();
    const pick = shEv(e0, 'ambush')[0];
    const arr = shEv(e0, 'arrived')[0];
    note(`states ${JSON.stringify(states(e0))}; tells ${JSON.stringify(shEv(e0, 'tell').map((e) => [r2(e.t), e.data.data.aim]))}; lands ${JSON.stringify(shEv(e0, 'land').map((e) => [r2(e.t), e.data.data]))}`);
    if (!pick) return fail('no ambush was predicted');
    note(`ambush pick ${pick.data.data.spot} watching ${pick.data.data.exit} at ${r2(pick.t)} s: predicted Shiro ${pick.data.data.tShiro} s, Haru ${pick.data.data.tRat} s`);
    if (pick.data.data.spot !== 'amb_east') return fail(`he picked ${pick.data.data.spot}, not amb_east`);
    if (!arr) return fail('Shiro never got to the spot');
    if (!ratAtExit) return fail('the bot never got to the exit');
    const tS = arr.t - pick.t;
    const tR = ratAtExit - pick.t;
    note(`arrivals since the pick: Shiro at amb_east ${r2(tS)} s, Haru at exit_east ${r2(tR)} s (${r2(tR - tS)} s later); Shiro then ${atExitShiro.state} ${atExitShiro.mode} at spot ${atExitShiro.atSpot}, ${r2(flat(atExitShiro.pos, amb))} m from amb_east`);
    if (tR - tS < 1.0) return fail(`Shiro got there only ${r2(tR - tS)} s before Haru`);
    if (!(atExitShiro.state === 'ambush' && atExitShiro.atSpot) && atExitShiro.state !== 'pounce') return fail(`when Haru got to the exit Shiro was ${atExitShiro.state} (at spot ${atExitShiro.atSpot})`);
    // Walking on: the tell, the led pounce, the catch.
    if (!since(e0, 'retry').length) await until('the catch', () => since(e0, 'retry').length > 0, 8);
    const att = since(e0, 'ai:attack').filter((e) => e.data.id === 'shiro').map((e) => `${e.data.phase}${e.data.hit !== undefined ? `:${e.data.hit}` : ''}`);
    note(`attacks ${JSON.stringify(att)}, music ${JSON.stringify(music)}`);
    if (C.shot) {
      note(`live shots: crouch ${JSON.stringify(liveCrouch)}, tell ${JSON.stringify(liveTell)}`);
      if (!liveCrouch || liveCrouch.mode !== 'crouch') return fail(`no live crouch shot at the spot (${JSON.stringify(liveCrouch)})`);
      if (!liveTell || !(liveTell.eye && liveTell.eye.pulse > 0.5)) return fail(`no live tell shot with the HUD eye beating (${JSON.stringify(liveTell)})`);
    }
    if (!att.includes('windup') || !att.includes('pounce') || !att.includes('contact:true')) return fail(`no tell, pounce and catch at the exit (${att})`);
    const f = await caughtFlow(e0);
    note(`caught flow: toast ${f.toast}, reason ${f.reason}, results ${f.results}`);
    if (f.toast !== 'Shiro pounced' || f.results) return fail(`the caught flow did not run (${JSON.stringify(f)})`);
    if (!music) return fail('the music never went to the chase state');
  }

  if (C.case === 'pounce_dodge') {
    // Staged: Haru on the open floor west of the tent, Shiro set chasing 2.5 m off (the pounce comes as soon as he is in reach).
    const R = [0.4, 0, -2.2];
    D.region('cameraPlace', { feet: R, yaw: Math.PI / 2, pitch: 0.25 });
    D.region('shiro', { op: 'plan', spots: [] });
    D.region('shiro', { op: 'hunt', at: [-2.1, 0, -2.2], yaw: Math.PI / 2, state: 'chase' });
    let e0 = mark();
    const tell = await until('the tell', () => since(e0, 'ai:attack').find((e) => e.data.id === 'shiro' && e.data.phase === 'windup'), 10);
    // A dodge on the tell (away from him, to the north).
    move(0, 1);
    await S.press('dodge');
    stop();
    const land = await until('the landing', () => shEv(e0, 'land')[0], 3);
    const leap = shEv(e0, 'leap')[0];
    const tellLen = leap.t - tell.t;
    note(`A: tell ${r2(tellLen * 1000) / 1000} s, land ${JSON.stringify(land.data.data)}, rat ${JSON.stringify(pos().map(r2))}`);
    if (Math.abs(tellLen - 0.45) > 0.025) return fail(`the tell lasted ${tellLen.toFixed(3)} s, not 0.45`);
    if (land.data.data.hit) return fail('the dodge on the tell was caught');
    const rec = await until('the recovery to end', () => shEv(e0, 'state').find((e) => e.data.from === 'recover'), 3);
    const recStart = shEv(e0, 'state').find((e) => e.data.to === 'recover');
    note(`A: recovery ${r2(rec.t - recStart.t)} s, then ${rec.data.to}`);
    if (Math.abs(rec.t - recStart.t - 0.8) > 0.05) return fail(`recovery ${r2(rec.t - recStart.t)} s, not 0.8`);
    // B: standing still he is caught; the caught flow. (From the recovery's end: the next tell can come in that very step.)
    e0 = rec.t - 1e-6;
    await until('the second tell', () => since(e0, 'ai:attack').find((e) => e.data.id === 'shiro' && e.data.phase === 'windup'), 10);
    if (C.shot) {
      await until('the tell half way', () => sh().state === 'pounce' && sh().stateTime >= 0.25, 1);
      await S.shot('shiro_pounce_tell_play');
    }
    await until('the catch', () => since(e0, 'retry').length > 0, 6);
    const landB = shEv(e0, 'land')[0];
    note(`B: land ${JSON.stringify(landB?.data.data)}`);
    if (!landB || !landB.data.data.hit) return fail('standing still was not caught');
    const f = await caughtFlow(e0);
    const st = A('rat_s');
    note(`B caught flow: toast ${f.toast}, results ${f.results}, rat ${r2(flat(pos(), st))} m from the start, times caught ${M().timesCaught}`);
    if (f.toast !== 'Shiro pounced' || f.results || flat(pos(), st) > 0.15) return fail(`the caught flow did not run (${JSON.stringify(f)})`);
  }

  if (C.case === 'lose_wire') {
    // Staged: Haru on the tower top at the wire's foot, Shiro chasing from the floor below it.
    D.region('cameraPlace', { feet: [0.55, 1.0, -0.6], yaw: Math.PI / 2, pitch: 0.3 });
    D.region('shiro', { op: 'plan', spots: [] });
    D.region('shiro', { op: 'hunt', at: [-0.6, 0, -1.6], yaw: Math.PI / 2, state: 'chase' });
    const e0 = mark();
    // Over the wire to the perch, and on to its middle.
    await goto(2.0, -0.6, { tol: 0.12, timeout: 30 });
    await goto(2.5, -0.6, { tol: 0.06, timeout: 10 });
    const onPerch = now();
    note(`on the perch: rat ${JSON.stringify(pos().map(r2))}, shiro ${sh().state} at ${JSON.stringify(sh().pos)} seen ${sh().seen}`);
    if (pos()[1] < 1.6) return fail('the rat is not on the perch');
    const lose = await until('Shiro loses him', () => shEv(e0, 'lose')[0], 12);
    const dt = lose.t - onPerch;
    note(`lose ${JSON.stringify(lose.data.data)} ${r2(dt)} s after Haru got onto the perch; states ${JSON.stringify(states(e0))}`);
    const toLose = shEv(e0, 'state').find((e) => e.data.to === 'lose');
    if (!toLose || toLose.data.reason !== 'no_route') return fail(`lost for ${toLose?.data.reason}, not no route`);
    if (dt < 6 || dt > 8) return fail(`he lost Haru ${r2(dt)} s after the wire, not within 6 to 8 s`);
    const p = D.region('catPath', { from: sh().pos, to: pos() });
    note(`his route to Haru: ${JSON.stringify(p && { found: p.found, needs: p.needs })}`);
    if (C.shot) await still('shiro_lose_wire', [-0.4, 0.9, -2.4], [1.6, 1.0, -0.6]);
  }

  if (C.case === 'learn') {
    D.region('shiro', { op: 'forget' });
    // Staged: Shiro held still out of the way (still hunting, so the hide verb is offered as on a real hunt).
    D.region('shiro', { op: 'hunt', at: [-4.6, 0, 3.6], yaw: Math.PI, state: 'lose' });
    D.region('catHold', { id: 'shiro', on: true });
    // Haru hides twice in the tarp tent (A).
    const tent = A('hide_tent');
    for (let i = 0; i < 2; i++) {
      await goto(tent[0] - 0.45, tent[2], { tol: 0.1, timeout: 20 });
      await goto(tent[0], tent[2], { tol: 0.25, timeout: 10 });
      stop();
      await until('the hide prompt', () => (player().focus || '').startsWith('hide:'), 4);
      await S.press('interact');
      await until('hidden', () => player().hidden, 4);
      await S.waitSim(0.6);
      await S.press('interact');
      await until('out', () => !player().hidden && player().mode === 'ground', 4);
      await goto(tent[0] - 0.6, tent[2] + 0.2, { tol: 0.15, timeout: 10 });
    }
    // Then once under the pallet (B), where he stays hidden.
    const pal = A('hide_pallet');
    await goto(pal[0], pal[2] - 0.75, { tol: 0.12, timeout: 30 });
    await goto(pal[0], pal[2] - 0.32, { tol: 0.08, timeout: 10 });
    stop();
    await until('the hide prompt under the pallet', () => player().focus === 'hide:under_pallet', 4);
    await S.press('interact');
    await until('hidden under the pallet', () => player().hidden, 4);
    const mem = D.region('shiro').memory;
    note(`learned: ${JSON.stringify(mem)}`);
    if ((mem.tarp_tent ?? 0) !== 2 || (mem.under_pallet ?? 0) !== 1) return fail(`the tent was not counted twice and the pallet once (${JSON.stringify(mem)})`);
    // Staged: Shiro searching from the middle of the yard, having lost Haru there.
    const e0 = mark();
    const mid = [0.2, 0, -1.6];
    D.region('shiro', { op: 'hunt', at: mid, yaw: 0, state: 'search', known: mid });
    const order = await until('the search order', () => shEv(e0, 'search')[0], 2);
    note(`search order ${JSON.stringify(order.data.data.order)}`);
    const first = await until('the first hide spot searched', () => shEv(e0, 'searched').find((e) => e.data.data.spot !== 'last_seen'), 20, { ctx: () => `${why()}; states ${JSON.stringify(states(e0))}; ev ${JSON.stringify(shEv(e0).map((e) => [r2(e.t), e.data.type, e.data.data]))}` });
    note(`first hide spot searched: ${first.data.data.spot} at ${r2(first.t)} s`);
    if (order.data.data.order[1] !== 'tarp_tent') return fail(`the tent is not first in the search (${order.data.data.order})`);
    if (first.data.data.spot !== 'tarp_tent') return fail(`he searched ${first.data.data.spot} first`);
    note(`then: states ${JSON.stringify(states(e0))}`);
  }

  if (C.case === 'pellet') {
    // Staged: Shiro 2.6 m in front of Haru with no lock on him yet (state lose: he looks round, his meter must fill to
    // suspicious before he goes for Haru); the pellet at his feet.
    const R = [-2.2, 0, -2.2];
    const G = [0.4, 0, -2.2];
    D.region('shiro', { op: 'plan', spots: [] });
    D.region('shiro', { op: 'hunt', at: G, yaw: -Math.PI / 2, state: 'lose' });
    D.ui('setting', { path: 'camera.follow', value: 'off' });
    // The camera pitch whose screen centre lands the throw at his feet.
    const yaw = Math.atan2(G[0] - R[0], G[2] - R[2]);
    let lo = -0.05;
    let hi = 0.85;
    let best = null;
    for (let i = 0; i < 22; i++) {
      const mid = (lo + hi) / 2;
      D.region('cameraPlace', { feet: R, yaw, pitch: mid });
      const a = D.region('throw', { probe: true });
      const err = flat(a.land, G);
      if (!best || err < best.err) best = { pitch: mid, err, land: a.land };
      if (a.dist > flat(R, G)) lo = mid;
      else hi = mid;
    }
    D.region('cameraPlace', { feet: R, yaw, pitch: best.pitch });
    D.region('shiro', { op: 'hunt', at: G, yaw: -Math.PI / 2, state: 'lose' });
    note(`aim ${r2(best.err)} m off his feet`);
    const e0 = mark();
    await S.press('throw');
    const sn = await until('Shiro sneezes', () => since(e0, 'ai:sneeze').find((e) => e.data.id === 'shiro'), 4);
    const blindAt = shEv(e0, 'state').find((e) => e.data.to === 'blind');
    note(`sneeze ${JSON.stringify(sn.data)}; states ${JSON.stringify(states(e0))}`);
    if (!blindAt) return fail('he did not go blind');
    // Haru walks across in front of him while he is blind: he sees nothing.
    let maxRate = 0;
    let seen = false;
    const t0 = now();
    await goto(-0.6, -1.6, { tol: 0.12, timeout: 6, watch: () => {
      const h = sh();
      if (h.state === 'blind') {
        maxRate = Math.max(maxRate, h.rate);
        seen = seen || h.seen;
      }
      return now() - t0 > 2.4;
    } });
    const out = await until('the end of the blindness', () => shEv(e0, 'state').find((e) => e.data.from === 'blind'), 4);
    note(`blind ${r2(out.t - blindAt.t)} s (sight rate max ${maxRate}, seen ${seen}), then ${out.data.to} (${out.data.reason})`);
    if (Math.abs(out.t - blindAt.t - 3) > 0.06) return fail(`blind ${r2(out.t - blindAt.t)} s, not 3`);
    if (maxRate > 0 || seen) return fail('he saw Haru while blind');
    if (out.data.to !== 'search') return fail(`after the pepper he went to ${out.data.to}, not search`);
    if (C.shot) await S.shot('shiro_pellet_play');
  }

  if (C.case === 'tell_live') {
    // Staged (each start): Haru on the open floor facing east, Shiro set chasing `d` m off at `off` rad to the side of where
    // Haru faces; then the live brain: he closes in (from 2.5 m) or is in reach at once (0.5 m), the tell, the shots.
    const R = [0.4, 0, -2.2];
    for (const [d, off, name] of [[2.5, 0.3, 'shiro_live_tell_far'], [0.5, 0.9, 'shiro_live_tell_near']]) {
      await until('Shiro back after a reload', () => (D.region('catWalker', { id: 'shiro' }) ?? []).length > 0, 10);
      D.region('shiro', { op: 'plan', spots: [] });
      D.region('cameraPlace', { feet: R, yaw: Math.PI / 2, pitch: 0.25 });
      const a = Math.PI / 2 + off;
      const at = [R[0] + Math.sin(a) * d, 0, R[2] + Math.cos(a) * d];
      D.region('shiro', { op: 'hunt', at, yaw: a + Math.PI, state: 'chase' });
      const e0 = mark();
      const tell = await until(`the tell (${name})`, () => since(e0, 'ai:attack').find((e) => e.data.id === 'shiro' && e.data.phase === 'windup'), 10);
      const startDist = r2(flat(pos(), sh().pos));
      await until(`the tell half way (${name})`, () => sh().state === 'pounce' && !sh().leap && sh().stateTime >= 0.25, 1);
      const r = await liveShots(name);
      note(`${name}: started ${d} m off, tell began ${startDist} m off; at the shot ${JSON.stringify(r)}`);
      if (r.state !== 'pounce' || r.mode !== 'crouch') return fail(`${name}: not in the tell crouch at the shot (${JSON.stringify(r)})`);
      if (!r.eye || !r.eye.shown || r.eye.kind !== 'investigating' || !(r.eye.pulse > 0.5)) return fail(`${name}: the HUD eye is not beating in the tell (${JSON.stringify(r.eye)})`);
      // Let the leap land (a still Haru is caught: the caught flow puts him back at the start), then the next start.
      await until(`the landing (${name})`, () => shEv(e0, 'land')[0], 3);
      if (shEv(e0, 'land')[0].data.data.hit) await caughtFlow(e0);
      D.region('shiro', { op: 'stop' });
    }
  }

  if (C.case === 'shots') {
    D.hud(false);
    D.region('shiro', { op: 'stop' });
    // Haru out of the way; three stills from rat height (0.08 m) with the night lamps.
    D.region('cameraPlace', { feet: [-4.6, 0, 3.6], yaw: 0 });
    await S.waitSim(0.3);
    const P = [0.2, 0, -2.6];
    const Y = -Math.PI / 2 + 0.35;
    // Three quarters from the front at rat height (Haru's view of him), and from the side.
    const front = [P[0] - 0.8, 0.08, P[2] - 0.45];
    const side = [P[0] - 0.15, 0.1, P[2] - 1.0];
    D.region('shiro', { op: 'pose', pose: 'stalk', at: P, yaw: Y, t: 1.3, to: [-3.0, 0, -1.6] });
    const sp = D.region('catWalker', { id: 'shiro' })[0].pos;
    await still('shiro_stalk', [sp[0] - 0.85, 0.08, sp[2] - 0.5], [sp[0], 0.13, sp[2]]);
    D.region('shiro', { op: 'pose', pose: 'ambush', at: P, yaw: Y, t: 0.8 });
    await still('shiro_ambush_crouch', front, [P[0], 0.1, P[2]]);
    D.region('shiro', { op: 'pose', pose: 'tell', at: P, yaw: Y, t: 0.3, flick: 1 });
    await still('shiro_tell', front, [P[0], 0.1, P[2]]);
    D.region('shiro', { op: 'pose', pose: 'tell', at: P, yaw: Y, t: 0.42 });
    await still('shiro_tell_side', side, [P[0], 0.1, P[2]]);
    D.region('shiro', { op: 'pose', pose: 'ambush', at: P, yaw: Y, t: 0.8 });
    await still('shiro_ambush_side', side, [P[0], 0.1, P[2]]);
    D.region('shiro', { op: 'release' });
  }

  return { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
}
