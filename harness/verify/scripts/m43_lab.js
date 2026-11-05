// P6-017 M43 "Kujo Facility" labs (page side: the body of an async function; lockstep). `window.__m43Lab` picks one:
// gas: from cp_chambers, Haru walks into the south chamber with real input in its gas phase (staging: the region clock is moved
//   to the fill, `region('gasCycle', {seek})`): `player:hurt` source gas, the pips go down, `gas:phase` in order, the HUD ring and
//   the step's hint names the cycle (dark, red, gas, clear). Quotes the events.
// camera: from cp_chambers, Haru walks into the lab camera's cone with real input and stands there: `ai:camera` to alert,
//   `camera_spotted`, the script's `alarm` with who was sent, a `detected` by the camera, staff on the way (`ai:state`), Ginko's
//   "Seen!" (M43_290), the optional lost. Quotes the events.
// waits (P6-047 fairness): staged spots (region('cameraPlace') moves the rat, nothing else): at every place the mission makes
//   the player wait, the rat stands still and every staff member and camera is sampled every 0.25 s for the whole wait: the brief
//   at vent_route, a full gas cycle and more at each chamber mouth, Tetsu's talk at the bars. FAILS when anyone sees the rat there
//   for over 3 s in all, or a meter passes 0.3.
// high: up on the duct past the collar the steps run on (no floor needed); a catch restarts at cp_chambers back on the duct, with
//   Ginko's retry line, the region's own Tetsu still hidden beside the cast body.
const D = window.__nezumi.debug;
const S = window.__sim;
const MODE = window.__m43Lab;
const log = [];
const summary = { mode: MODE };
const P = Math.PI;
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const M = () => D.mission('state');
const pl = () => D.state().player;
const pos = () => pl().pos;
const ctx = () => `${M().status} ${M().objective?.id} at ${pos().map((n) => n.toFixed(2))} ${pl().mode} pips ${pl().health?.pips}`;
const fail = (reason) => ({ ok: false, reason: `${reason} (${ctx()})`, log, summary });
const until = (what, fn, simSec = 20, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const since = (t, type) => D.events().filter((e) => e.t >= t && (!type || e.type === type));
const quote = (evs) => evs.map((e) => `${e.t.toFixed(2)} ${e.type} ${JSON.stringify(e.data ?? {}).slice(0, 130)}`);
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz);
  const yaw = camYaw();
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', l < 1e-6 ? [0, 0] : [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag]);
};
const stop = () => D.input('move', [0, 0]);
const walkTo = async (x, z, o = {}) => {
  const t0 = S.clock().t;
  for (;;) {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= (o.tol ?? 0.1)) break;
    if (S.clock().t - t0 > (o.timeout ?? 20)) throw new Error(`walk to ${x}, ${z} timed out at ${p.map((n) => n.toFixed(2))}`);
    D.input('sprint', !!o.sprint);
    move(x - p[0], z - p[2], d < 0.2 ? 0.6 : 1);
    await S.frames(1);
  }
  stop();
  D.input('sprint', false);
};
const place = async (feet, yaw) => {
  D.region('cameraPlace', { feet, yaw, pitch: 0.1 });
  await S.frames(4);
};
/** Everyone's eyes on the rat for `sec` s of sim: seconds seen by each, the top meter. */
const watch = async (label, sec) => {
  const t0 = S.clock().t;
  const seen = {};
  let top = 0;
  let next = 0;
  const yawOf = {};
  while (S.clock().t - t0 < sec) {
    await S.frames(2);
    const t = S.clock().t - t0;
    if (t < next) continue;
    next = t + 0.25;
    for (const g of (D.region('aiState') || []).filter((x) => x && x.pos)) {
      if (g.sees) seen[g.id] = (seen[g.id] || 0) + 0.25;
      top = Math.max(top, g.meter);
      yawOf[g.id] = g.state;
    }
    for (const c of [].concat(D.region('cctv') || [])) {
      if (c.sees) seen[c.id] = (seen[c.id] || 0) + 0.25;
      top = Math.max(top, c.meter);
    }
  }
  const worst = Math.max(0, ...Object.values(seen));
  note(`wait ${label}: ${sec} s; seen ${JSON.stringify(seen)}; top meter ${top.toFixed(3)}; staff ${JSON.stringify(yawOf)}`);
  (summary.waits = summary.waits || {})[label] = { seen, top: +top.toFixed(3) };
  return { worst, top };
};

try {
  D.ui('setting', { path: 'access.subtitles', value: true });
  if (MODE === 'gas') {
    await until('the gas step', () => M().objective?.id === 'm43_gas', 12);
    const t0 = S.clock().t;
    await walkTo(9.75, 3.51, { tol: 0.08 });
    const pips0 = pl().health.pips;
    await S.frames(10);
    D.region('gasCycle', { seek: 'fill', id: 'gas_south', at: 0.2 });
    await S.waitSim(0.6);
    const tIn = S.clock().t;
    const hud = D.ui('state').hud;
    note(`hint at the mouth: ${JSON.stringify(hud.hint ?? hud.tracker?.hint ?? null)}; gas ring ${JSON.stringify(hud.gas ?? null).slice(0, 160)}`);
    for (let i = 0; i < 3000; i++) {
      if (pl().health.pips < pips0 || S.clock().t - tIn > 8) break;
      move(1, 0);
      await S.frames(1);
    }
    stop();
    await S.waitSim(0.3);
    const hurts = since(t0, 'player:hurt');
    const phases = since(t0, 'gas:phase').filter((e) => e.data.id === 'gas_south');
    summary.hurts = quote(hurts);
    summary.phases = phases.map((e) => e.data.phase);
    note(`events: ${quote([...phases, ...hurts]).join(' | ')}`);
    note(`pips ${pips0} to ${pl().health.pips}`);
    if (!hurts.some((e) => /gas/.test(String(e.data.source)))) return fail('no player:hurt source gas in the gas phase');
    if (!(pl().health.pips < pips0)) return fail('the gas cost no pip');
    const text = String(M().objective?.hint ?? hud.hint ?? hud.tracker?.hint ?? '');
    note(`step hint: ${text}`);
    if (!/dark, red, gas, clear/.test(text)) return fail(`the hint does not name the cycle: ${text}`);
    return { ok: true, log, summary };
  }
  if (MODE === 'camera') {
    await until('the gas step', () => M().objective?.id === 'm43_gas', 12);
    D.mission('skipDialogue');
    const t0 = S.clock().t;
    await walkTo(8.2, 4.5, { tol: 0.15, sprint: true });
    // Up and down in the cone (a walking rat, as a player who runs the floor under it).
    const alert = () => [].concat(D.region('cctv') || []).some((c) => c.state === 'alert');
    for (let i = 0; i < 40 && !alert(); i++) await walkTo(i % 2 ? 7.3 : 6.4, i % 2 ? 7.4 : 8.8, { tol: 0.15 });
    if (!alert()) return fail('the lab camera never went alert');
    await S.waitSim(1.2);
    const cams = since(t0, 'ai:camera').filter((e) => e.data.phase === 'state' || e.data.phase === 'spotted');
    const mis = since(t0, 'mission:event').filter((e) => ['camera_spotted', 'alarm', 'detected'].includes(e.data?.type) || e.type === 'alarm');
    const staff = since(t0, 'ai:state').filter((e) => /^kujo/.test(e.data.id));
    const events = D.events().filter((e) => e.t >= t0 && ['camera_spotted', 'alarm', 'detected'].includes(e.type));
    note(`events: ${quote([...cams, ...mis, ...events, ...staff]).join(' | ')}`);
    const alarm = [...mis, ...events].find((e) => e.type === 'alarm' || e.data?.type === 'alarm');
    if (!alarm) return fail('no alarm event');
    if (!staff.some((e) => ['investigate', 'alert', 'search'].includes(e.data.to))) return fail('no staff answered the alarm');
    const stats = M();
    summary.detections = stats.detections ?? stats.stats?.detections ?? null;
    await until("Ginko's Seen!", () => D.events().some((e) => e.t >= t0 && e.type === 'dialogue:line' && e.data?.line === 'M43_290'), 12);
    return { ok: true, log, summary };
  }
  if (MODE === 'waits') {
    const bad = [];
    const judge = (label, r) => {
      if (r.worst > 3 || r.top > 0.3) bad.push(`${label}: seen ${r.worst} s, top meter ${r.top.toFixed(3)}`);
    };
    // The brief, as a player who stands and listens (a fresh start: its lines run about 25 s).
    await until('the brief', () => M().objective?.id === 'm43_brief', 10);
    judge('vent_route', await watch('vent_route', 25));
    await until('the duct step', () => M().objective?.id !== 'm43_brief', 20);
    D.mission('skipDialogue');
    await place([9.75, 0, 3.51], P / 2);
    await until('the gas step', () => M().objective?.id === 'm43_gas', 6);
    judge('south_mouth', await watch('south_mouth', 28));
    await place([9.75, 0, 5.49], P / 2);
    judge('north_mouth', await watch('north_mouth', 28));
    D.mission('skipDialogue');
    await place([24.26, 0.6, 4.8], P);
    await until('the talk', () => M().objective?.id === 'm43_talk', 10, { wallMs: 60000 });
    judge('tetsu_bars', await watch('tetsu_bars', 18));
    summary.bad = bad;
    if (bad.length) return fail(`a wait spot is watched: ${bad.join('; ')}`);
    return { ok: true, log, summary };
  }
  if (MODE === 'high') {
    await until('the brief', () => M().objective?.id === 'm43_brief', 10);
    D.mission('skipDialogue');
    await until('the duct step', () => {
      D.mission('skipDialogue');
      return M().objective?.id === 'm43_duct';
    }, 30);
    await place([11.5, 3.3, 4.5], P / 2);
    await until('the checkpoint at the chambers, up on the duct', () => M().checkpoint === 'cp_chambers', 6);
    note(`steps done up on the duct: ${JSON.stringify(M().done)}, objective ${M().objective?.id}`);
    D.mission('fail', { reason: 'caught' });
    await until('the restart', () => M().status === 'running' && !D.ui('state').retry?.active && pl() && Math.abs(pos()[1] - 3.3) < 0.1 && Math.hypot(pos()[0] - 11.5, pos()[2] - 4.5) < 0.2, 20, { wallMs: 60000 }).catch((e) => note(String(e)));
    note(`restart at ${pos().map((n) => n.toFixed(2))}, objective ${M().objective?.id}, checkpoint ${M().checkpoint}`);
    summary.restart = pos();
    if (Math.abs(pos()[1] - 3.3) > 0.1) return fail('a restart reached up on the duct did not go back on the duct');
    await until("Ginko's retry line", () => D.events().some((e) => e.type === 'dialogue:line' && e.data?.line === 'M43_310'), 8);
    const prison = D.region('kujoPrisoners', {});
    note(`the region's Tetsu shown ${prison.tetsu.shown}`);
    if (prison.tetsu.shown) return fail("the region's own Tetsu is shown beside the cast body");
    return { ok: true, log, summary };
  }
  return fail(`unknown lab ${MODE}`);
} catch (e) {
  stop();
  return fail(String(e && e.message ? e.message : e));
}
