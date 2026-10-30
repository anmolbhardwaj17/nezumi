// Stealth lab, alert (P2-012). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY
// through window.__nezumi.debug.input (move, sneak, sprint, look); the script reads state, events, region('aiState') and the
// HUD facts. No respawn, no teleports, no AI edits. The caught flow (P2-113) is held at the end of its catch hold for one
// still (debug ui('retryHold')).
// Mission LAB (the stealth lab with a reach objective, the checkpoint cp_crate and the night cook).
//   A  reach the crate: objective done and the checkpoint is saved
//   B  walk in lamp A's pool in front of the cook: suspicious (eyes shot), then sprint at him: alert (eyes shots, bark, stinger)
//   C  stand still: he runs up, stops, winds the stomp up (foot shadow shot), the foot lands: caught (fail reason caught)
//   D  the caught flow, no results screen: back at the checkpoint with the cook calm, the objective already done, a toast naming the cook (P5-054)
// Timing (P2-093): the scenario runs in lockstep, the script steers once per render frame and every wait is a game
// condition with a timeout in sim seconds (window.__sim, harness/verify/scripts/lib/sim.js). Shots hold the sim on a step.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const guard = () => {
  const g = D.region('aiState', { id: 'cook' });
  return Array.isArray(g) ? g[0] : undefined;
};
// The event log keeps only the last 600 entries, so index slices go stale: mark a moment with `mark()` and read with `since(t)`.
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t) => D.events().filter((e) => e.t > t);
const aiEvents = (t = 0) => since(t).filter((e) => e.type === 'ai:state').map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`);

const camYaw = () => D.region('cameraYaw');
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  const wx = dx / len;
  const wz = dz / len;
  D.input('move', [wx * right[0] + wz * right[1], wx * fwd[0] + wz * fwd[1]]);
};
let lookSign = 0;
const turnTo = async (target) => {
  if (lookSign === 0) {
    const y0 = camYaw();
    D.input('look', [1, 0]);
    await S.frames(8);
    D.input('look', [0, 0]);
    await S.frames(6);
    lookSign = Math.sign(wrap(camYaw() - y0)) || 1;
  }
  for (let i = 0; i < 400; i++) {
    const diff = wrap(target - camYaw());
    if (Math.abs(diff) < 0.06) break;
    D.input('look', [lookSign * Math.max(-2.5, Math.min(2.5, diff * 3)), 0]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(8);
};
const stop = () => D.input('move', [0, 0]);
const cookCtx = () => {
  const g = guard();
  return `rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}, cook ${g ? `${g.state} meter ${g.meter} at ${JSON.stringify(g.pos)}` : 'none'}`;
};
/** Waits on a condition polled per frame; `simSec` of sim (o.paused: the sim stands still, only the wall cap counts). */
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx: cookCtx, ...o });
/** Steers once per render frame; `timeout` and `settle` are sim seconds. */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.1;
  const t0 = S.clock().t;
  for (;;) {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol) break;
    if (S.clock().t - t0 > (o.timeout ?? 50)) throw new Error(`goto (${x}, ${z}) timed out after ${o.timeout ?? 50} s of sim at ${JSON.stringify(p.map((n) => +n.toFixed(2)))}`);
    if (o.watch) o.watch();
    D.input('sneak', !!o.sneak);
    D.input('sprint', !!o.sprint && d > 0.15);
    move(x - p[0], z - p[2]);
    await S.frames(1);
  }
  stop();
  D.input('sneak', false);
  D.input('sprint', false);
  await S.waitSim(o.settle ?? 0.2);
};
const shot = S.shot;
// Turn the camera toward the cook (the follow camera then shows him in the frame).
const lookAtCook = async () => {
  stop();
  const g = guard();
  const p = pos();
  await turnTo(Math.atan2(g.pos[0] - p[0], g.pos[2] - p[2]));
};


const dist2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const anchor = (name) => D.region('anchorPos', { name });

const ui = () => D.ui('state');
const key = S.key;
const missionState = () => D.mission('state');
// Attacks are asserted from the recorded ai:attack events (P2-070), never from a sampled frame: a slow frame or a long shot
// can step past the whole 0.6 s wind-up. Shots of a phase hold the sim on an exact step instead (region('simHold')).
const attacks = (t, phase) => since(t).filter((e) => e.type === 'ai:attack' && e.data.id === 'cook' && (!phase || e.data.phase === phase));
const holdNow = S.holdNow;
const release = S.release;
// Hold the sim `at` seconds into the cook's current wind-up (if it has not passed), shoot, release. Returns whether it shot.
const shootWindupAt = async (name, at) => {
  const g = guard();
  const t = D.region('simHold').t;
  if (g.attack !== 'windup' || g.attackT > at) return false;
  await S.holdAt(t + (at - g.attackT));
  const ok = guard().attack === 'windup';
  if (ok) await window.__shot(name);
  release();
  return ok;
};
const barkLines = (t) => since(t).filter((e) => e.type === 'dialogue:line' && String(e.data.dialogue ?? '').startsWith('CH1_bark')).map((e) => e.data.dialogue);

try {
  D.ui('setting', { path: 'access.colorblind', value: false }); // a setting from an earlier scenario must not leak in
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().mission !== 'LAB') return fail(`mission is ${D.state().mission}, not LAB`);
  if (!guard()) return fail('the lab has no guard named cook');
  const e0 = mark();

  // ---- A. Behind the crate: the objective and the checkpoint.
  const spot = anchor('squeak_spot');
  await goto(spot[0], spot[2], { sneak: true, tol: 0.1 });
  await until('the checkpoint', () => missionState().checkpoint === 'cp_crate', 8);
  note(`checkpoint ${missionState().checkpoint}, objectives done ${JSON.stringify(missionState().done)}`);

  // ---- B. The lamp A pool, in front of the cook: walk until suspicious, then sprint at him.
  const pool = anchor('pool_a');
  await goto(-2.5, 1.0, { sneak: true, tol: 0.15, timeout: 40 });
  await until('the cook calm', () => guard().meter < 0.02, 60);
  const eB = mark();
  const pace = [[-0.3, -0.5], [-0.8, -0.5], [-0.8, -0.1], [-0.3, -0.1]];
  await goto(pool[0] - 0.9, pool[2] + 0.2, { tol: 0.15, timeout: 30 });
  let pi = 0;
  let sprint = false;
  let shotSusp = false;
  let shotAlert = false;
  let hudAtSusp = null;
  const t0 = S.clock().t;
  const trace = [];
  let lastTrace = -9;
  while (S.clock().t - t0 < 120) {
    const g = guard();
    if (S.clock().t - lastTrace > 3) {
      lastTrace = S.clock().t;
      if (ui().paused) return fail(`the game paused while the rat paced (screen ${ui().screen}, mission ${missionState().status})`);
      trace.push(`${g.age} ${g.state} m${g.meter} ${g.sees ? g.zone : g.blind} d${dist2(g.pos, pos()).toFixed(2)} st${g.stateTime} ${g.legs}`);
    }
    if (g.state === 'suspicious' && !shotSusp) {
      shotSusp = true;
      hudAtSusp = ui().hud.eyes;
      note(`suspicious: meter ${g.meter}; eyes ${JSON.stringify(hudAtSusp)}`);
      await shot('hud_eyes_suspicious');
    }
    if (g.state === 'suspicious' || g.state === 'investigate') sprint = true;
    if (g.state === 'alert') {
      shotAlert = true;
      break;
    }
    const t = pace[pi % pace.length];
    const target = [pool[0] + t[0], pool[2] + t[1]];
    const p = pos();
    if (Math.hypot(target[0] - p[0], target[1] - p[2]) < 0.1) pi++;
    D.input('sprint', sprint);
    move(target[0] - p[0], target[1] - p[2]);
    await S.frames(1);
  }
  stop();
  D.input('sprint', false);
  if (!shotAlert) return fail(`the cook never reached alert (state ${guard().state}, meter ${guard().meter}); ui ${ui().screen} paused ${ui().paused} visible ${document.visibilityState}; trace ${trace.slice(-6).join(' | ')}`);
  // From here on the game runs at quarter speed (the wind-up is asserted from ai:attack events; shots hold the sim).
  D.timeScale(0.25);
  const gA = guard();
  note(`alert: meter ${gA.meter}, cook at ${JSON.stringify(gA.pos)}, rat at ${pos().map((n) => +n.toFixed(2))}`);
  if (!hudAtSusp || hudAtSusp.length !== 1 || hudAtSusp[0].kind !== 'suspicious' || !(hudAtSusp[0].fill > 0.25)) return fail(`the eye at suspicious is wrong: ${JSON.stringify(hudAtSusp)}`);
  // The HUD draws once per render frame, so it can lag the state by one frame: wait until it shows the alert eye.
  await until('the HUD alert eye', () => ui().hud.eyes[0]?.kind === 'alert', 2).catch(() => null);
  const hudAlert = ui().hud.eyes;
  note(`alert eyes ${JSON.stringify(hudAlert)}`);
  if (hudAlert.length !== 1 || hudAlert[0].kind !== 'alert' || hudAlert[0].fill < 0.95) return fail(`the eye at alert is wrong: ${JSON.stringify(hudAlert)}`);
  // Freeze the sim for the HUD shots so the cook cannot run the whole stomp while the shots are taken (the HUD still draws).
  await holdNow();
  await window.__shot('hud_eyes_alert');
  // The colorblind set: same state, blue to orange and a burst shape.
  D.ui('setting', { path: 'access.colorblind', value: true });
  // The HUD reads facts every 6th frame (it draws while the sim is held).
  await until('the colorblind eye', () => ui().hud.eyes[0]?.shape === 'burst', 1, { paused: true, wallMs: 3000 }).catch(() => null);
  const hudCb = ui().hud.eyes;
  if (hudCb[0].shape !== 'burst' || hudCb[0].color !== '#FF9E3D') return fail(`the colorblind eye is wrong: ${JSON.stringify(hudCb)}`);
  await window.__shot('hud_eyes_colorblind');
  D.ui('setting', { path: 'access.colorblind', value: false });
  release();
  const sfxStinger = D.events().some((e) => e.type === 'mission:event' && e.data?.type === 'detected');
  if (!sfxStinger) return fail('no detected mission event on alert');
  // ---- C. Stand still: he runs up, winds up, the foot lands.
  const chase = [];
  let windupShot = false;
  let landShot = false;
  let failEvent = null;
  D.ui('retryHold', { phase: 'hold' }); // the caught flow stops at the end of its catch hold for the still below
  const tC = S.clock().t;
  while (S.clock().t - tC < 15 && !failEvent) {
    const g = guard();
    if (g.state !== 'alert') chase.push(g.state);
    if (g.attack === 'windup' && !windupShot) {
      windupShot = true;
      note(`wind-up polled at ${g.attackT}: cook at ${JSON.stringify(g.pos)}, spot ${JSON.stringify(g.stompSpot)}, rat ${pos().map((n) => +n.toFixed(2))}`);
      if (!(await shootWindupAt('stealth_lab_stomp_windup', 0.3))) note('wind-up shot missed (the wind-up was past 0.3 s when polled)');
    }
    if (windupShot && !landShot && g.attack === 'windup') {
      landShot = true;
      await shootWindupAt('stealth_lab_stomp_land', 0.55);
    }
    failEvent = since(eB).find((e) => e.type === 'fail');
    if (!failEvent) await S.frames(1);
  }
  // The wind-up, from the recorded events: a wind-up after the alert, then the foot came down on the rat.
  const windups = attacks(eB, 'windup');
  const contacts = attacks(eB, 'contact');
  note(`attack events ${attacks(eB).map((e) => `${e.data.phase}${e.data.hit === undefined ? '' : e.data.hit ? ':hit' : ':miss'}@${e.t.toFixed(2)}`).join(', ')}; polled ${windupShot}`);
  if (windups.length === 0) return fail(`no stomp wind-up event (cook ${guard().state}, attack ${guard().attack}, events ${attacks(eB).map((e) => e.data.phase)})`);
  const windupEv = windups.at(-1);
  const windupSpot = windupEv.data.spot;
  const contactEv = contacts.find((e) => e.t >= windupEv.t);
  if (!contactEv || !contactEv.data.hit) return fail(`the stomp after the wind-up did not land on the rat (contact ${JSON.stringify(contactEv?.data)})`);
  if (Math.abs(contactEv.t - windupEv.t) > 3) return fail(`wind-up to contact took ${(contactEv.t - windupEv.t).toFixed(2)} s`);
  // Barks: the suspicious line played, the alert shout waited behind it.
  const barks = barkLines(eB);
  note(`barks ${barks.join(', ')}`);
  if (!barks.includes('CH1_bark_night_cook_suspicious') || !barks.includes('CH1_bark_night_cook_alert')) return fail(`barks missing: ${barks}`);
  if (!failEvent) return fail(`the rat standing still was not caught (cook ${guard().state}, attack ${guard().attack})`);
  note(`fail event ${JSON.stringify(failEvent.data)}, mission ${missionState().status}`);
  if (failEvent.data.reason !== 'caught') return fail(`mission failed for ${failEvent.data.reason}, not caught`);
  if (!['retrying', 'starting'].includes(missionState().status)) return fail(`mission status ${missionState().status} (want the caught flow)`);
  if (Math.hypot(windupSpot[0] - guard().pos[0], windupSpot[2] - guard().pos[2]) > 0.5) return fail('the stomp spot is not in front of the cook');
  // The flow stops at the end of its catch hold: the stomp pose, never a results screen.
  await until('the catch hold', () => ui().retry.phase === 'hold', 2, { paused: true });
  D.timeScale(SCALE);
  await shot('stealth_lab_caught');
  if (ui().screen === 'results' || ui().results) return fail('the results screen opened');
  D.ui('retryHold', { phase: null });

  // ---- D. The caught flow: back at the checkpoint, the cook calm, the objective done.
  if (!(await until('play after the caught flow', () => ui().retry.phase === 'idle' && ui().screen === 'play' && !ui().paused && missionState().status === 'running', 20, { paused: true }))) return fail(`the flow did not resume play: ${ui().screen} ${missionState().status}`);
  // P2B-107: the toast is wall clock (1.5 s) and can be gone before a read at a fixed sim time on a loaded page: wait for
  // the HUD's own `hud:toast` event after the catch (by wall time, so a shifted event log is fine).
  const toastEv = await until('the reason toast (hud:toast after the catch)', () => D.events().find((e) => e.type === 'hud:toast' && e.w >= failEvent.w), 5);
  if (!/^(The cook (saw|heard) you|Too loud on [a-z ]+\. The cook heard you)$/.test(toastEv.data.text)) return fail(`the toast reads ${JSON.stringify(toastEv.data.text)}`);
  await until('player on the ground', () => player() && player().grounded, 16);
  await S.waitSim(1.0);
  const p1 = pos();
  const m1 = missionState();
  note(`after retry: rat ${p1.map((n) => +n.toFixed(2))}, checkpoint ${m1.checkpoint}, done ${JSON.stringify(m1.done)}, cook ${guard()?.state} meter ${guard()?.meter}`);
  if (dist2(p1, spot) > 0.5) return fail(`retry did not put the rat at the checkpoint (rat ${p1}, checkpoint ${spot})`);
  if (!m1.done.includes('reach_crate')) return fail(`the checkpoint objective is not done after retry: ${JSON.stringify(m1.done)}`);
  if (!guard() || guard().state !== 'patrol' || guard().meter > 0.01 || guard().caught) return fail(`the cook was not reset: ${JSON.stringify(guard())}`);
  return { ok: true, log, chase: [...new Set(chase)] };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.ui('retryHold', { phase: null });
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
  D.ui('setting', { path: 'access.colorblind', value: false });
  release();
  D.timeScale(1);
}
