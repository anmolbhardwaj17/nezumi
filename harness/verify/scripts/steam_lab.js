// Steam cover lab (P4-004, GAME.md "Chapter 3 systems": Steam cover). Page-side: the body of an async function. Rules
// (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input (move); the script reads state, events,
// region('hazards') and region('aiState'). Staging only: region('aiSpawn') puts the booth's guard on his spot (anchor
// `steam_guard`, facing west into the booth), respawn at `s_steam_booth` between runs, region('hazards', {steam}) moves the
// region clock to the middle of the steam's thick or thin phase (a seek, not a hold: the volume keeps swelling and thinning),
// region('hazards', {smoke: false}) takes the steam out for the clear air run, debug cameras for stills.
// Region move_course: the steam booth (a tiled alcove on a slatted duckboard, one steam volume on a 13 s swell and thin cycle).
//   A  thick phase: the rat walks the duckboard north and back for WALK_S s, 2.55 m from the guard, his eye line through the
//      steam: every step's sight is through steam (reason smoke) at 0.3 of the clear rate; his meter stays under suspicious.
//   B  clear air (the steam off): the same walk: he sees it (reason seen) and his meter passes suspicious.
//   C  thin phase: the steam thinned out hides nothing (sight factor 1, reason seen).
//   Stills: steam_lab_thick (from beside the guard, the rat in the steam), steam_lab_clear (the same view, the steam off),
//   steam_lab_thin, steam_lab_rat (low across the duckboard at the thick phase).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const REGION = 'move_course';
const GUARD = 'steam_guard';
const WALK_S = 4.0;
const DT = 1 / 60;
const r3 = (n) => Math.round(n * 1000) / 1000;
const r4 = (n) => Math.round(n * 10000) / 10000;
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const player = () => D.state().player;
const pos = () => player().pos;
const H = (a) => D.region('hazards', a || {});
const guard = () => {
  const g = D.region('aiState', { id: GUARD });
  return Array.isArray(g) ? g[0] : undefined;
};
const info = D.region('courseInfo');
const B = info && info.numbers && info.numbers.STEAM_BOOTH;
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
  const g = guard();
  return `rat ${JSON.stringify(pos().map(r3))} mode ${player().mode}${g ? `, guard ${g.state} meter ${g.meter} rate ${g.rate} ${g.blind}` : ''}`;
};
const until = (what, fn, simSec = 30) => S.until(what, fn, simSec, { ctx: why });
const clean = (on) => {
  D.ui('setting', { path: 'access.subtitles', value: !on });
  D.region('aiCones', { on: !on });
};
const shots = [];
const still = async (name, pose) => {
  stop();
  const yaw0 = camYaw();
  clean(true);
  D.setCamera(pose);
  await S.frames(8);
  await S.shot(name);
  shots.push(name);
  D.region('aiCones', { on: true });
  D.region('cameraPlace', { yaw: yaw0 });
  await S.frames(2);
};
const summary = {};

/** One walk: respawn at the duckboard's south end, walk north and back between the walk ends for WALK_S s, the guard's sight each step. */
async function walk(label) {
  D.respawn('s_steam_booth');
  // The light at the rat is sampled at 10 Hz: stand a moment so the first sample is the booth's.
  await S.frames(12);
  // A thick walk starts 1.9 s before the middle of the thick phase, so all of it is inside the phase (about 5.7 s of 13).
  if (label === 'thick') {
    H({ steam: 'thick', id: 'booth_steam' });
    H({ steamClock: H().clock - (WALK_S / 2 - 0.1) });
  }
  const rows = [];
  let last = pos();
  const [z0, z1] = B.walk;
  let goal = z1;
  const t0 = S.clock().t;
  while (S.clock().t - t0 < WALK_S) {
    const p = pos();
    if (goal === z1 && p[2] >= z1 - 0.05) goal = z0;
    else if (goal === z0 && p[2] <= z0 + 0.05) goal = z1;
    move(B.ratX - p[0], goal - p[2]);
    await S.frames(1);
    const g = guard();
    const h = H();
    const st = (h.smoke || []).find((v) => v.id === 'booth_steam');
    const now = pos();
    const speed = Math.hypot(now[0] - last[0], now[2] - last[2]) / DT;
    last = now;
    rows.push({ t: r3(S.clock().t - t0), pos: now.map(r3), speed: r3(speed), rate: g.rate, blind: g.blind, meter: g.meter, state: g.state, thick: st && st.steam ? st.steam.thickness : null, sight: st && st.steam ? st.steam.sight : null, light: r3(D.region('lightAt')) });
  }
  stop();
  const g = guard();
  const walking = rows.filter((r) => r.speed > 0.6);
  const meanRate = walking.length > 0 ? walking.reduce((a, r) => a + r.rate, 0) / walking.length : 0;
  const maxMeter = Math.max(...rows.map((r) => r.meter));
  note(`${label}: ${rows.length} steps, walking ${walking.length}, mean rate ${r4(meanRate)}, meter max ${maxMeter}, end ${g.state} ${g.meter}; reasons ${[...new Set(rows.map((r) => r.blind))].join(',')}; light ${rows[0] ? rows[0].light : null}`);
  return { rows, walking, meanRate, maxMeter, end: { state: g.state, meter: g.meter } };
}

try {
  if (D.state().region !== REGION) return fail(`region is ${D.state().region}, not ${REGION}`);
  if (!B) return fail('no STEAM_BOOTH numbers in courseInfo');
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  const h0 = H();
  const vol = (h0.smoke || []).find((v) => v.id === 'booth_steam');
  if (!vol || !vol.steam) return fail(`no steam volume in the booth: ${JSON.stringify(h0.smoke)}`);
  note(`steam: ${JSON.stringify(vol)} clock ${h0.clock}`);
  D.region('aiRemove', { id: GUARD });
  if (!D.region('aiSpawn', { spec: { id: GUARD, archetype: 'night_cook', at: 'steam_guard', route: [] } })) return fail('could not spawn the booth guard');
  await S.frames(10);
  const g0 = guard();
  if (!g0) return fail('no booth guard');
  note(`guard at ${JSON.stringify(g0.pos)} yaw ${g0.yaw}`);
  D.hud(false);

  // ---- A. Thick phase: the walk through the steam.
  const thick = await walk('thick');
  const stA = H();
  // ---- C. The thin phase (the steam thinned out): a short walk, the sight factor 1.
  await until('the guard calm before the thin walk', () => guard().meter === 0, 30);
  const thinRows = [];
  D.respawn('s_steam_booth');
  await S.frames(12);
  H({ steam: 'thin', id: 'booth_steam' });
  H({ steamClock: H().clock - 0.25 });
  for (let k = 0; k < 30; k++) {
    move(0, 1);
    await S.frames(1);
    const g = guard();
    thinRows.push({ rate: g.rate, blind: g.blind, sight: (H().smoke || [])[0].steam.sight });
  }
  stop();
  // ---- B. Clear air: the same walk with the steam taken out (and the guard calm again first).
  H({ smoke: false });
  await until('the guard calm before the clear walk', () => guard().meter === 0 && guard().state !== 'investigate', 40);
  const clear = await walk('clear');
  // His meter: the clear walk passes suspicious; the steam walk never gets there.
  // Step by step, while the clear guard is still unaware (his head still), the steam rate over the clear rate at the same step.
  const pairs = [];
  for (let i = 0; i < Math.min(thick.rows.length, clear.rows.length); i++) {
    const a = thick.rows[i];
    const c = clear.rows[i];
    if (c.meter >= 0.3) break;
    if (c.rate > 0 && a.speed > 0.6) pairs.push(a.rate / c.rate);
  }
  const ratio = pairs.length > 0 ? pairs.reduce((x, y) => x + y, 0) / pairs.length : null;
  const thickAll = thick.rows.every((r) => r.thick !== null && r.thick >= 0.999);
  const thickSmoke = thick.walking.every((r) => r.blind === 'smoke');
  const clearSeen = clear.walking.filter((r) => r.blind === 'seen').length;
  summary.thick = { steps: thick.rows.length, walking: thick.walking.length, meanRate: r4(thick.meanRate), maxMeter: thick.maxMeter, end: thick.end, everyStepThick: thickAll, everyWalkingStepSmoke: thickSmoke, light: thick.rows[0] ? thick.rows[0].light : null };
  summary.clear = { steps: clear.rows.length, walking: clear.walking.length, seenSteps: clearSeen, meanRate: r4(clear.meanRate), maxMeter: clear.maxMeter, end: clear.end, firstSuspicious: (clear.rows.find((r) => r.meter >= 0.3) || {}).t ?? null };
  summary.ratio = { steps: pairs.length, mean: ratio === null ? null : r4(ratio), min: pairs.length ? r4(Math.min(...pairs)) : null, max: pairs.length ? r4(Math.max(...pairs)) : null };
  summary.thin = { steps: thinRows.length, sight: [...new Set(thinRows.map((r) => r.sight))], reasons: [...new Set(thinRows.map((r) => r.blind))] };
  summary.distance = r3(Math.hypot(B.guard[0] - B.ratX, B.guard[2] - (B.walk[0] + B.walk[1]) / 2));
  note(`summary ${JSON.stringify(summary)}`);
  note(`steam after A ${JSON.stringify((stA.smoke || [])[0])}`);

  // Stills (the steam back on, the guard calm): from beside the guard at the thick and thin phases, the steam off, and low.
  // Subtitles off first (a bark of his would sit in the shot).
  D.ui('setting', { path: 'access.subtitles', value: false });
  H({ smoke: true });
  await until('the guard calm for the stills', () => guard().meter === 0 && guard().state !== 'investigate', 40);
  D.respawn('s_steam_booth');
  await S.frames(6);
  for (let k = 0; k < 24; k++) {
    move(0, 1);
    await S.frames(1);
  }
  stop();
  await S.frames(10);
  // Over the guard's shoulder (beside him, not in him): his eye line into the booth.
  const side = { pos: [-3.35, 1.25, 12.2], target: [B.ratX, 0.2, 11.1] };
  H({ steam: 'thick', id: 'booth_steam', steamHold: true });
  await still('steam_lab_thick', side);
  await still('steam_lab_rat', { pos: [-5.0, 0.32, 10.25], target: [B.ratX, 0.12, 11.1] });
  H({ steam: 'thin', id: 'booth_steam' });
  await still('steam_lab_thin', side);
  H({ smoke: false });
  await still('steam_lab_clear', side);
  H({ smoke: true, steamHold: false });
  clean(false);
  D.region('aiRemove', { id: GUARD });
  D.hud(true);

  const problems = [];
  if (summary.distance < 2.3 || summary.distance > 2.8) problems.push(`the walk is ${summary.distance} m from the guard, not about 2.5`);
  if (!thickAll) problems.push('the steam was not at its thick phase for the whole walk');
  if (!thickSmoke) problems.push(`not every walking step was seen through steam: ${[...new Set(thick.walking.map((r) => r.blind))].join(',')}`);
  // His brain state (idle at his post) never turns to the rat: no suspicious, investigate or alert.
  const roused = (st) => ['suspicious', 'investigate', 'alert', 'chase', 'search'].includes(st);
  if (thick.maxMeter >= 0.3 || roused(thick.end.state) || thick.rows.some((r) => roused(r.state))) problems.push(`through the thick steam his meter reached ${thick.maxMeter} (${thick.end.state})`);
  if (clear.maxMeter < 0.3) problems.push(`in clear air his meter only reached ${clear.maxMeter}`);
  if (clearSeen < clear.walking.length * 0.8) problems.push(`in clear air he saw only ${clearSeen} of ${clear.walking.length} walking steps`);
  if (ratio === null || Math.abs(ratio - 0.3) > 0.02 || pairs.length < 20) problems.push(`steam over clear sight rate ${ratio} over ${pairs.length} steps (want 0.3)`);
  if (summary.thin.sight.some((x) => x !== 1) || summary.thin.reasons.includes('smoke')) problems.push(`thinned out steam still hid: ${JSON.stringify(summary.thin)}`);
  if (problems.length > 0) return fail(problems.join('; '), { summary, shots });
  return { ok: true, log, summary, shots };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e), { summary });
}
