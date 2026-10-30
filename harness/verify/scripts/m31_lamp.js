// P5-010 M31 "Into the Drowned Quarter", beat 2: the sentries' lighter lamps in the mission. Page-side: the body of an async
// function; the scenario runs in lockstep. Rules (VERIFY.md autopilot): the rat moves only through debug.input; the staging
// is the debug start at cp_raft (the Chapter 4 card marked seen) and a respawn on the west shelf (route B) before each case.
//   Gap: Haru on the shelf at wait_a, still in the dark until sentry_a's lamp sputters out, then across its pool to past_a in
//     the flicker gap: no whistle, no mission `detected`, sentry_a never alert (its meter's peak quoted).
//   Lit: Haru on the shelf at wait_b while sentry_b's lamp burns (its next gap 3 s or more away), then a WALK (no sneak) into
//     the middle of its pool and along it: sentry_b's meter fills, it whistles (dobu:whistle quoted with the rats it called),
//     the called camp rats hunt (their act quoted), the mission raises `detected` and `sentry_whistle`.
// FAILS when the gap crossing is seen (a whistle, a detection, the meter alert) or the lit walk is not whistled at, nobody
// hunts, or the mission events do not come. Shots m31_lamp_gap, m31_lamp_lit.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const summary = {};
const fail = (reason) => ({ ok: false, reason: `${reason} | ${log.slice(-6).join(' / ')}`, log, summary });
const M = () => D.mission('state');
const player = () => D.state().player;
const pos = () => player().pos;
const r3 = (n) => Math.round(n * 1000) / 1000;
const SX = -3.78;
const move = (dx, dz, mag = 1) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [((dx / len) * right[0] + (dz / len) * right[1]) * mag, ((dx / len) * fwd[0] + (dz / len) * fwd[1]) * mag]);
};
const why = () => `${M().status} ${M().objective && M().objective.id} | rat ${JSON.stringify(player() && pos().map(r3))} ${player() && player().mode}`;
const until = (what, fn, simSec = 30, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
const since = (t, type) => D.events().filter((e) => e.t > t && e.type === type);
const mevents = (t, type) => since(t, 'mission:event').filter((e) => e.data.type === type);
const camp = () => D.region('camp') || { rats: [] };
const rat = (id) => camp().rats.find((r) => r.id === id) || null;
const anchor = (name) => D.region('anchorPos', { name });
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
/** Respawned on the shelf at `name`, standing, the camera behind him looking north along it. */
const onShelf = async (name) => {
  D.respawn(name);
  await S.frames(20);
  await until('standing on the shelf', () => player().mode === 'ground' && player().grounded && Math.abs(pos()[1] - 0.7) < 0.04, 4);
  await lookTo(Math.PI);
};
/** Walks along the shelf to z, steered every frame; `sprint`, `sneak` as asked. Samples the sentry's meter. */
const walkTo = async (z, o = {}) => {
  let peak = 0;
  const t0 = S.clock().t;
  D.input('sprint', !!o.sprint);
  D.input('sneak', !!o.sneak);
  while (S.clock().t - t0 < (o.timeout ?? 12)) {
    const p = pos();
    peak = Math.max(peak, rat(o.sentry)?.meter ?? 0);
    if (Math.abs(z - p[2]) < 0.08) break;
    if (p[1] < 0.6) throw new Error(`fell off the shelf at ${JSON.stringify(p.map(r3))}`);
    if (o.stop && o.stop()) break;
    move((SX - p[0]) * 3, z - p[2], o.mag ?? 1);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  D.input('sprint', false);
  D.input('sneak', false);
  return peak;
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.mission('resetSave');
  D.ui('den', { save: { cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start'] } });
  await D.startMission('M31', { checkpoint: 1 });
  await until('running', () => M().status === 'running' && player(), 30, { paused: true, wallMs: 60000 });
  await until('the loading screen gone', () => !D.ui('state').loading.visible, 10, { paused: true, wallMs: 20000 });
  await until('the camp spawned', () => rat('sentry_a') && rat('sentry_b'), 5);
  D.region('aiCones', { on: false });

  // ---- Gap: across sentry_a's pool while its flame is out.
  await onShelf('wait_a');
  const tg = S.clock().t;
  await until("sentry_a's lamp to go out", () => {
    const l = rat('sentry_a').lamp;
    return !!l && ((l.phase === 'sputter' && l.nextGapIn <= 0.12) || (l.phase === 'gap' && l.gapLeft >= 1.35));
  }, 30);
  const lamp0 = { ...rat('sentry_a').lamp };
  const tc = S.clock().t;
  const peakA = await walkTo(anchor('past_a')[2], { sprint: true, sentry: 'sentry_a' });
  summary.gap = { lampAtStart: { phase: lamp0.phase, gapLeft: lamp0.gapLeft, nextGapIn: lamp0.nextGapIn }, crossed: r3(S.clock().t - tc), meterPeak: r3(peakA), lampAfter: rat('sentry_a').lamp.phase, stateAfter: rat('sentry_a').state };
  await S.waitSim(1.0);
  summary.gap.whistles = since(tg, 'dobu:whistle').map((e) => e.data.id);
  summary.gap.detected = mevents(tg, 'detected').length;
  summary.gap.alert = since(tg, 'rival:detect').filter((e) => e.data.to === 'alert').map((e) => e.data.id);
  note(`gap crossing: ${JSON.stringify(summary.gap)}`);
  await S.shot('m31_lamp_gap');
  if (summary.gap.whistles.length || summary.gap.detected || summary.gap.alert.length) return fail(`the crossing in the flicker gap was seen: ${JSON.stringify(summary.gap)}`);

  // ---- Lit: a walk into sentry_b's pool while it burns.
  await onShelf('wait_b');
  await until("sentry_b's lamp burning with its next gap 3 s off", () => {
    const l = rat('sentry_b').lamp;
    return !!l && l.phase === 'on' && l.nextGapIn >= 3;
  }, 30);
  const tl = S.clock().t;
  const tl0 = D.events().at(-1)?.t ?? 0;
  const whistled = () => since(tl0, 'dobu:whistle').length > 0;
  // Into the pool's middle (the lamp's aim on the shelf, z about -12), then slowly on along it until the whistle.
  const peakB = await walkTo(-11.9, { sentry: 'sentry_b', stop: whistled });
  if (!whistled()) await walkTo(anchor('past_b')[2], { sentry: 'sentry_b', stop: whistled, mag: 0.35, timeout: 10 });
  await until('the whistle', whistled, 6).catch(() => null);
  await S.shot('m31_lamp_lit');
  await S.waitSim(1.0);
  const w = since(tl0, 'dobu:whistle')[0];
  const hunts = since(tl0, 'rival:state').filter((e) => e.data.to === 'hunt' || e.data.to === 'fight').map((e) => `${e.data.id}:${e.data.to}`);
  const acts = camp().rats.map((r) => `${r.id}:${r.act}`);
  summary.lit = {
    walkedIn: r3(S.clock().t - tl),
    meterPeak: r3(Math.max(peakB, rat('sentry_b')?.meter ?? 0)),
    alert: since(tl0, 'rival:detect').filter((e) => e.data.to === 'alert').map((e) => `${e.data.id}@${r3(e.t)}`),
    whistle: w ? { id: w.data.id, at: r3(w.t), radius: w.data.radius, called: w.data.called } : null,
    hunts,
    acts,
    missionDetected: mevents(tl0, 'detected').map((e) => (e.data.data || {}).by || '?'),
    missionWhistle: mevents(tl0, 'sentry_whistle').map((e) => (e.data.data || {}).id || '?'),
  };
  note(`lit walk: ${JSON.stringify(summary.lit)}`);
  if (!summary.lit.whistle) return fail(`a walk in sentry_b's lamp pool was not whistled at: ${JSON.stringify(summary.lit)}`);
  const called = summary.lit.whistle.called || [];
  if (called.length === 0 || (hunts.length === 0 && !acts.some((a) => /hunt|fight/.test(a)))) return fail(`nobody hunts after the whistle: ${JSON.stringify(summary.lit)}`);
  if (summary.lit.missionDetected.length === 0 || summary.lit.missionWhistle.length === 0) return fail(`no mission detected or sentry_whistle event: ${JSON.stringify(summary.lit)}`);
  return { ok: true, log, summary };
} catch (e) {
  return fail(String((e && e.message) || e));
} finally {
  D.input('move', [0, 0]);
  D.input('sprint', false);
  D.input('sneak', false);
  D.input('look', [0, 0]);
}
