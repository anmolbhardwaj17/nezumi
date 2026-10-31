// P5-014 M33 "Gonzo's Ledger", beat 3: the sneak takedown lesson in the mission. Page side: the body of an async function;
// the scenario runs in lockstep. Rules (VERIFY.md autopilot): Haru moves only through debug.input; the staging is the debug
// start at cp_gate (the scrap door), the other camp rats taken out (the watch post sentry and both pairs: only Gori, the lone
// pacer on the yard's west strip, stays) and one placement of Haru (region cameraPlace) in the dark under the shelf behind the
// trash bag in the yard's north west corner while Gori walks away south.
//   1. Through the junk gate by input (the yard step). Placed behind the bag while Gori's back is turned: the mission raises
//      back_turned (Ginko's M33_080 and Haru's M33_090), the yard step's hint names the bite ({attack}).
//   2. Gori turns at the south end and walks back north; at the north end he looks south (his back to the corner): Haru sneaks
//      out behind him, the HUD's Takedown prompt shows with the attack glyph (shot m33_takedown_prompt), attack bites his nape:
//      takedown:done, the mission's takedown_done (M33_100), the optional "No takedowns" row lost.
//   3. Haru walks off east into the ledger pipe's mouth. Gori stays down; his stir 27 s in (mission:event grunt_waking,
//      Ginko's M33_110; shot m33_takedown_stir) and the wake at 30 s (takedown:wake): the times quoted.
// FAILS when a step does not come: no back_turned, no prompt, no takedown, a stir or wake outside 26 to 28.5 s and 29 to 31.5 s.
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
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const camp = () => D.region('camp') || { rats: [] };
const rat = (id) => camp().rats.find((r) => r.id === id) || null;
const combat = () => (D.region('combat') || {}).player || {};
const hud = () => D.ui('state').hud;
const why = () => `${M().status} ${M().objective && M().objective.id} | rat ${JSON.stringify(player() && r2(pos()))} ${player() && player().mode}`;
const until = (what, fn, simSec = 30, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
const since = (t, type) => D.events().filter((e) => e.t > t && e.type === type);
const mevents = (t, type) => since(t, 'mission:event').filter((e) => e.data.type === type);
const lines = (t) => since(t, 'dialogue:line').map((e) => e.data.line);
const DECK = 0.5;
const GORI = 'fort_gori';
const OTHERS = ['fort_watch', 'fort_w_a', 'fort_w_b', 'fort_e_a', 'fort_e_b'];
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
  for (const k of ['sneak', 'sprint', 'attack']) D.input(k, false);
};
const goto = async (pt, o = {}) => {
  const tol = o.tol ?? 0.06;
  const t0 = now();
  D.input('sneak', !!o.sneak);
  for (;;) {
    const p = pos();
    const d = Math.hypot(pt[0] - p[0], pt[1] - p[2]);
    if (d <= tol) break;
    if (o.each && o.each()) break;
    if (now() - t0 > (o.timeout ?? 20)) throw new Error(`goto ${pt} timed out at ${JSON.stringify(r2(p))} ${player().mode}`);
    stick(pt[0] - p[0], pt[1] - p[2], o.mag ?? (d < 0.2 ? 0.6 : 1));
    await S.frames(1);
  }
  if (o.stop !== false) D.input('move', [0, 0]);
};
/** Turns the camera (look input) until its yaw is `target`. */
const lookTo = async (target) => {
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  const y0 = D.region('cameraYaw');
  D.input('look', [1, 0]);
  await S.frames(6);
  D.input('look', [0, 0]);
  await S.frames(4);
  const sign = Math.sign(wrap(D.region('cameraYaw') - y0)) || 1;
  for (let i = 0; i < 300; i++) {
    const d = wrap(target - D.region('cameraYaw'));
    if (Math.abs(d) < 0.06) break;
    D.input('look', [sign * Math.max(-2.5, Math.min(2.5, d * 3)), 0]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(6);
};
const tap = async (action) => {
  D.input(action, true);
  await S.frames(2);
  D.input(action, false);
};

try {
  D.ui('setting', { path: 'access.subtitles', value: true });
  D.mission('resetSave');
  D.ui('den', { save: { cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start'] } });
  await D.startMission('M33', { checkpoint: 1 });
  await until('running', () => M().status === 'running' && player(), 30, { paused: true, wallMs: 60000 });
  await until('the loading screen gone', () => !D.ui('state').loading.visible, 10, { paused: true, wallMs: 20000 });
  await until('the camp spawned', () => rat(GORI) && rat('fort_e_a'), 5);
  D.region('movePreset', { name: 'weighty' });
  for (const id of OTHERS) D.region('rivals', { op: 'remove', id });
  D.region('aiCones', { on: false });
  note(`camp now: ${camp().rats.map((r) => r.id).join(',')}`);
  const t0 = now() - 1e-6;

  // ---- 1. Through the junk gate by input: the yard step.
  await goto([-0.55, -16.36], { tol: 0.04, sneak: true });
  for (let i = 0; i < 900 && !(player().mode === 'ground' && pos()[2] < -16.78); i++) {
    stick(0, -1, 0.6);
    await S.frames(1);
  }
  clear();
  await until('the yard step', () => M().objective && M().objective.id === 'm33_yard', 5);
  note(`through the gate at ${JSON.stringify(r2(pos()))}`);

  // Gori walking away south (his back to the north west corner), then Haru placed behind the trash bag under the shelf.
  await until('Gori walking south, half way down', () => {
    const g = rat(GORI);
    return g && g.route && g.route.pause === 0 && g.route.s > 1.75 && g.route.s < 2.4;
  }, 30);
  const hide = [-3.68, DECK, -19.76];
  // Facing east along the shelf's shadow toward Gori's north end (the way out from behind the bag), the camera behind him.
  const APPROACH = 1.28;
  D.region('cameraPlace', { feet: hide, yaw: APPROACH, pitch: 0.25, camYaw: APPROACH });
  await S.waitSim(0.5);
  await until('back_turned', () => mevents(t0, 'back_turned').length > 0, 3).catch(() => null);
  summary.backTurned = mevents(t0, 'back_turned').map((e) => ({ t: +(e.t - t0).toFixed(2), ...(e.data.data || {}) }));
  summary.hint = M().objective && M().objective.hint;
  note(`back_turned ${JSON.stringify(summary.backTurned)}; hint "${summary.hint}"`);
  if (!summary.backTurned.length) return fail('no back_turned with Gori walking away from Haru');
  if (!/Sneak up behind/.test(summary.hint || '')) return fail(`the yard hint did not name the takedown: "${summary.hint}"`);

  // ---- 2. Gori back at the north end, looking south: sneak out behind him, the prompt, the bite.
  await until('Gori paused at the north end', () => {
    const g = rat(GORI);
    return g && g.route && g.route.corner === 1 && g.route.pause > 2.6;
  }, 30);
  const g0 = rat(GORI);
  note(`Gori at the north end ${JSON.stringify(r2(g0.pos))} facing ${g0.yaw.toFixed(2)}, ${g0.state} meter ${g0.meter}`);
  if (g0.state !== 'unaware' && g0.state !== 'suspicious') return fail(`Gori is ${g0.state} before Haru moved`);
  // Out from behind the bag east along the wall under the shelf, then the camera turned toward his back (the bag behind).
  const tp = now() - 1e-6;
  await goto([-3.42, -19.8], { sneak: true, tol: 0.06 });
  await lookTo(0.95);
  let firstPrompt = null;
  const watch = () => {
    const g = rat(GORI);
    if (!firstPrompt && combat().prompt === GORI) firstPrompt = { at: +(now() - t0).toFixed(2), d: +flat(pos(), g.pos).toFixed(3) };
    return combat().prompt === GORI && flat(pos(), g.pos) <= 0.45;
  };
  if (!watch()) await goto([g0.pos[0] - 0.05, g0.pos[2] - 0.32], { sneak: true, each: watch, tol: 0.05, mag: 0.6, timeout: 6 });
  D.input('move', [0, 0]);
  await S.frames(3);
  summary.prompt = { first: firstPrompt, combat: combat().prompt, hud: hud().prompt, focus: player().focus, d: +flat(pos(), rat(GORI).pos).toFixed(3) };
  note(`prompt ${JSON.stringify(summary.prompt)}`);
  if (!firstPrompt || combat().prompt !== GORI) return fail(`no Takedown prompt behind Gori (combat ${JSON.stringify(combat())})`);
  await S.shot('m33_takedown_prompt');
  if (!/takedown/i.test(JSON.stringify(hud().prompt || ''))) return fail(`the HUD prompt is not the takedown: ${JSON.stringify(hud().prompt)} (camera ${JSON.stringify(D.region('cameraInfo'))})`);
  await tap('attack');
  await until('the takedown to land', () => since(tp, 'takedown:done').length > 0, 2);
  const done = since(tp, 'takedown:done')[0];
  const tDown = done.t;
  summary.takedown = { t: +(tDown - t0).toFixed(2), id: done.data.id, by: done.data.by, sec: done.data.sec };
  D.input('sneak', false);
  await S.waitSim(1.0);
  summary.optional = hud().optional;
  note(`takedown ${JSON.stringify(summary.takedown)}; optional row ${JSON.stringify(summary.optional)}`);
  if (!summary.optional || summary.optional.state !== 'lost') return fail(`the "No takedowns" row is not lost: ${JSON.stringify(summary.optional)}`);
  await S.shot('m33_takedown_down');

  // ---- 3. Off east to the ledger pipe's mouth; the stir and the wake.
  await goto([-2.4, -19.62], { sneak: true, tol: 0.1 });
  await goto([-1.7, -19.7], { sneak: true, tol: 0.08 });
  clear();
  await until('the stir', () => mevents(tDown, 'grunt_waking').length > 0, 31);
  const stir = mevents(tDown, 'grunt_waking')[0];
  await S.waitSim(0.6);
  await S.shot('m33_takedown_stir');
  await until('the wake', () => since(tDown, 'takedown:wake').length > 0, 6);
  const wake = since(tDown, 'takedown:wake')[0];
  summary.stirAfter = +(stir.t - tDown).toFixed(2);
  summary.wakeAfter = +(wake.t - tDown).toFixed(2);
  summary.mission = ['back_turned', 'takedown_done', 'grunt_waking'].map((k) => `${k}:${mevents(t0, k).map((e) => (e.t - t0).toFixed(2)).join(',')}`);
  summary.lines = lines(t0);
  note(`stir after ${summary.stirAfter} s, wake after ${summary.wakeAfter} s; mission ${summary.mission.join(' ')}; lines ${summary.lines.join(' ')}`);
  if (summary.stirAfter < 26 || summary.stirAfter > 28.5) return fail(`the stir came ${summary.stirAfter} s after the takedown (want about 27)`);
  if (summary.wakeAfter < 29 || summary.wakeAfter > 31.5) return fail(`the wake came ${summary.wakeAfter} s after the takedown (want about 30)`);
  for (const id of ['M33_080', 'M33_100', 'M33_110']) if (!summary.lines.includes(id)) return fail(`line ${id} did not play`);
  return { ok: true, reason: '', log, summary };
} catch (e) {
  clear();
  return fail(String(e && e.message ? e.message : e));
}
