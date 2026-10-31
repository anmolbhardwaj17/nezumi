// P5-014 M33 "Gonzo's Ledger", beats 4 and 5: the bulky carry. Page side: the body of an async function; the scenario runs in
// lockstep. Rules (VERIFY.md autopilot): Haru moves only through debug.input; the only staging is the debug start at the
// last checkpoint, cp_channel (the room's bank of the channel, after the pickup), whose load gives the ledger back in the
// mouth (the script's `takeProp`).
//   1. The load: the ledger is in the mouth (carrying gonzo_ledger, the HUD's carry chip) on the home step.
//   2. Route C's way back: to the squeeze up from the pocket (planks_north's room mouth) and the stick pushed into it for 1.5 s:
//      the carry never enters it (no squeeze mode); player:blocked squeeze bulky, the mission's squeeze_blocked and Ginko's
//      M33_160 (quoted). Shot m33_bulky_blocked.
//   3. The wide way home: the bank, the current channel (swim), the lip, the chute (slide), the north quay at current_channel
//      with the ledger still in the mouth: the home step done, the end talk, the mission complete. Shot m33_bulky_home.
// FAILS when the ledger is not in the mouth after the load, the carry squeezes, no refusal comes, the ledger leaves the mouth
// on the way, or the mission does not complete.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const summary = {};
const fail = (reason) => ({ ok: false, reason: `${reason} | ${log.slice(-6).join(' / ')}`, log, summary });
const M = () => D.mission('state');
const player = () => D.state().player;
const pos = () => player().pos;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const why = () => `${M().status} ${M().objective && M().objective.id} | rat ${JSON.stringify(player() && r2(pos()))} ${player() && player().mode} carrying ${player() && player().carrying}`;
const until = (what, fn, simSec = 30, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
const since = (t, type) => D.events().filter((e) => e.t > t && e.type === type);
const mevents = (t, type) => since(t, 'mission:event').filter((e) => e.data.type === type);
const LEDGER = 'gonzo_ledger';
const stick = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag]);
};
const clear = () => {
  D.input('move', [0, 0]);
  for (const k of ['sneak', 'sprint']) D.input(k, false);
};
const carried = () => player().carrying === LEDGER;
const goto = async (pt, o = {}) => {
  const tol = o.tol ?? 0.06;
  const t0 = now();
  D.input('sneak', !!o.sneak);
  for (;;) {
    const p = pos();
    const d = Math.hypot(pt[0] - p[0], pt[1] - p[2]);
    if (d <= tol) break;
    if (!carried()) throw new Error(`the ledger left the mouth at ${JSON.stringify(r2(p))} ${player().mode}`);
    if (now() - t0 > (o.timeout ?? 20)) throw new Error(`goto ${pt} timed out at ${JSON.stringify(r2(p))} ${player().mode}`);
    stick(pt[0] - p[0], pt[1] - p[2], o.mag ?? (d < 0.2 ? 0.6 : 1));
    await S.frames(1);
  }
  if (o.stop !== false) D.input('move', [0, 0]);
  D.input('sneak', false);
};

try {
  D.ui('setting', { path: 'access.subtitles', value: true });
  D.mission('resetSave');
  D.ui('den', { save: { cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start'] } });
  await D.startMission('M33', { checkpoint: 3 });
  await until('running', () => M().status === 'running' && player(), 30, { paused: true, wallMs: 60000 });
  await until('the loading screen gone', () => !D.ui('state').loading.visible, 10, { paused: true, wallMs: 20000 });
  D.region('movePreset', { name: 'weighty' });
  D.region('aiCones', { on: false });
  await until('the ledger given back in the mouth', carried, 3);
  summary.load = { objective: M().objective && M().objective.id, carrying: player().carrying, at: r2(pos()), chip: (D.ui('state').hud || {}).carry ?? null };
  note(`cp_channel load: ${JSON.stringify(summary.load)}`);
  if (summary.load.objective !== 'm33_home') return fail(`the load is on ${summary.load.objective}, not the home step`);
  const t0 = now() - 1e-6;

  // ---- 2. Into the squeeze down to the pocket with the ledger: refused.
  await goto([-0.15, -20.42], { tol: 0.06, sneak: true });
  await goto([-0.2, -20.36], { tol: 0.04, sneak: true, mag: 0.6 });
  const tb = now() - 1e-6;
  let squeezed = false;
  for (let i = 0; i < 90; i++) {
    stick(-0.35, 1.56, 0.6);
    if (player().mode === 'squeeze') squeezed = true;
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  await S.waitSim(0.6);
  const blocked = since(tb, 'player:blocked').filter((e) => e.data.verb === 'squeeze');
  summary.blocked = blocked.map((e) => ({ t: +(e.t - t0).toFixed(2), ...e.data }));
  // (The walk up to the mouth may already have been refused once: the mission's event counts from the load.)
  summary.squeezeBlocked = mevents(t0, 'squeeze_blocked').map((e) => ({ t: +(e.t - t0).toFixed(2), reason: (e.data.data || {}).reason }));
  summary.line = since(t0, 'dialogue:line').map((e) => e.data.line);
  note(`refusal: player:blocked ${JSON.stringify(summary.blocked)}; mission squeeze_blocked ${JSON.stringify(summary.squeezeBlocked)}; lines ${summary.line.join(',')}`);
  if (squeezed) return fail('the bulky ledger went into the squeeze');
  if (!blocked.some((e) => e.data.reason === 'bulky')) return fail('no player:blocked squeeze bulky');
  if (!summary.squeezeBlocked.length) return fail('no mission squeeze_blocked event');
  await S.shot('m33_bulky_blocked');
  if (!carried()) return fail('the ledger left the mouth at the squeeze');

  // ---- 3. The wide way home: the bank, the channel, the lip, the chute, the north quay.
  const th = now() - 1e-6;
  await goto([0.45, -20.9], { tol: 0.08, sneak: true });
  let swum = false;
  let slid = false;
  const tw = now();
  for (;;) {
    const p = pos();
    const md = player().mode;
    if (md === 'swim') swum = true;
    if (md === 'slide') slid = true;
    if (!carried()) return fail(`the ledger left the mouth at ${JSON.stringify(r2(p))} ${md}`);
    if (slid && md === 'ground' && player().grounded && p[2] > -15.6) break;
    if (now() - tw > 60) return fail(`the way home timed out at ${JSON.stringify(r2(p))} ${md}`);
    const tx = p[0] < 0.6 ? 1 : (0.85 - p[0]) * 3;
    stick(tx, p[0] < 0.6 ? 0.2 : 1.0);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  await goto([0.55, -15.1], { tol: 0.1 });
  await goto([0.05, -14.2], { tol: 0.08 });
  await until('the home step done', () => M().done.includes('m33_home') || M().status === 'complete', 4, { paused: true, wallMs: 20000 });
  await S.waitSim(0.8);
  await S.shot('m33_bulky_home');
  summary.home = { swum, slid, sec: +(now() - th).toFixed(2), modes: [...new Set(since(th, 'player:mode').map((e) => e.data.to))], chute: mevents(th, 'chute_slide').length };
  await until('the mission complete', () => M().status === 'complete', 60, { paused: true, wallMs: 120000 });
  summary.complete = M().status;
  // The save after the run (a fresh save at the start): M33 done, its cheese and the shield owned.
  const sv = D.mission('save');
  const rec = (sv.missions || {}).M33 || {};
  summary.save = { cheese: sv.cheese, m33: { completed: rec.completed, bestGrade: rec.bestGrade, optionalDone: rec.optionalDone }, gadgets: sv.gadgets };
  note(`save ${JSON.stringify(summary.save)}`);
  summary.lines = since(t0, 'dialogue:line').map((e) => e.data.line);
  if (!summary.lines.includes('M33_160')) return fail(`Ginko's refusal line M33_160 did not play: ${summary.lines.join(',')}`);
  if (summary.lines.includes('M33_140')) return fail('the cp_channel load said the pickup line again (M33_140)');
  if (!rec.completed) return fail('the save does not mark M33 completed');
  if (!((sv.gadgets || {}).owned || []).includes('bottlecap_shield')) return fail(`the shield is not owned after M33: ${JSON.stringify(sv.gadgets)}`);
  note(`home ${JSON.stringify(summary.home)}; mission ${summary.complete}`);
  if (!swum || !slid) return fail(`the way home did not swim and slide: ${JSON.stringify(summary.home)}`);
  return { ok: true, reason: '', log, summary };
} catch (e) {
  clear();
  return fail(String(e && e.message ? e.message : e));
}
