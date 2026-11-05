// P6-047 M41 counter A (page side: the body of an async function; lockstep). The scenario starts M41 at cp_kitchen (the
// kitchen's floor drain under the raid). The real bot (M41.solution.ts, input only) plays the counter leg up the power cord onto
// counter A and stops once the noren objective shows (the rat on the cord's top by Obaa Miso). Two modes (window.__m41Wait.mode):
//   wait  (m41_counter_wait)   fairness: the rat stands still there, as a player listening to Miso's lines does, for `hold` sim
//                              seconds (default 70: several beats of every kitchen man's route, more than her talk). Every 0.25 s
//                              each kitchen man is sampled (state, meter, sees, zone, why not, gaze yaw). PASS: no man sees
//                              the rat there for more than 3 s in all (a head leading a turn may glimpse it; before P6-047
//                              man 1's look round held it ~20 s of the 70, his meter to 0.27), no meter reaches 0.1, and none
//                              leaves his beat west for the counter. Quotes each man's
//                              highest meter, gaze range, first sighting and why he did not see. Stills m41_counter_wait, m41_counter_men (the camera
//                              turned to the men).
//   alert (m41_counter_alert)  the stall of P6-047 staged (region('aiAlert') puts raid_kit_1 on to the rat, staging only): he
//                              comes to the counter's foot and stands alert under the rat he cannot reach; he gives it up within
//                              RAID.reachGiveUp s (ai:state alert to return, reason out_of_reach), walks back to his beat and is
//                              calm again; then the real bot goes on from its recovery step (no kitchen man on to the rat) down
//                              off the counter, along the west wall and out under the noren to the arcade. No still (the
//                              follow camera sits inside the man standing behind the rat).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const r2 = (n) => Math.round(n * 100) / 100;
const M = () => D.mission('state');
const opts = window.__m41Wait || {};
const MODE = String(opts.mode || 'wait');
const HOLD = Number(opts.hold ?? 70);
const MEN = ['raid_kit_1', 'raid_kit_2', 'raid_kit_3'];
// A man may glimpse the counter for a moment as his head leads a turn (rate ~0.03/s); he must never look at it for long.
const GLIMPSE = 3;
const QUIET = 0.1;
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const man = (id) => {
  const r = D.region('aiState', { id });
  return Array.isArray(r) ? (r[0] ?? null) : r;
};
const m0 = M();
note(`start: ${m0.id} checkpoint ${m0.checkpoint} objective ${m0.objective?.id} region ${D.state().region} mode ${MODE}`);
await S.until('the scroll in the mouth and Kobu behind', () => D.state().player?.carrying === 'oath_scroll' && !!D.region('escort'), 10, { wallMs: 30000 });
const res = await D.autopilot('M41', { timeScale: 2, timeoutMs: 300000, resumeAt: 'the counter objective', stopAtObjective: 'm41_noren' });
note(`bot: ${JSON.stringify({ ok: res.ok, reason: res.reason, detections: res.detections })}`);
if (!res.ok) return fail(`the bot did not reach counter A: ${res.reason}`);
// The reach completes on the cord near its top: the stick held on (as the bot's climb does) up onto the counter's top.
D.input('move', [0, 1]);
await S.until('up on counter A', () => D.state().player.mode === 'ground' && Math.abs(D.state().player.pos[1] - 0.9) < 0.04, 8, { wallMs: 30000 }).catch(() => null);
D.input('move', [0, 0]);
await S.waitSim(0.5);
const p0 = D.state().player.pos;
note(`on counter A at ${JSON.stringify(p0.map(r2))} mode ${D.state().player.mode}`);
if (Math.abs(p0[1] - 0.9) > 0.05) return fail(`not on counter A: ${JSON.stringify(p0.map(r2))}`);

// ---- wait: stand still by Obaa Miso and sample the men (before the alert mode in this file: no still follows its staged alert).
if (MODE === 'wait') {
  const stats = Object.fromEntries(MEN.map((id) => [id, { max: 0, maxAt: null, firstSees: null, sees: 0, samples: 0, states: {}, why: {}, gaze: [9, -9], minX: 9 }]));
  const t0 = S.clock().t;
  let shotTaken = false;
  while (S.clock().t - t0 < HOLD) {
    await S.waitSim(0.25);
    const t = S.clock().t - t0;
    for (const id of MEN) {
      const g = man(id);
      if (!g) continue;
      const st = stats[id];
      st.samples++;
      st.states[g.state] = (st.states[g.state] ?? 0) + 1;
      if (g.meter > st.max) {
        st.max = g.meter;
        st.maxAt = r2(t);
      }
      if (g.legs === 'idle') st.gaze = [Math.min(st.gaze[0], r2(g.yaw)), Math.max(st.gaze[1], r2(g.yaw))];
      if (g.sees) {
        st.sees++;
        if (st.firstSees === null) st.firstSees = { t: r2(t), zone: g.zone, rate: g.rate, pos: g.pos.map(r2), yaw: r2(g.yaw), state: g.state };
      } else st.why[g.blind] = (st.why[g.blind] ?? 0) + 1;
      st.minX = Math.min(st.minX, r2(g.pos[0]));
    }
    if (!shotTaken && t >= 6) {
      shotTaken = true;
      await S.shot('m41_counter_wait');
    }
  }
  // The camera turned round to the men (the rat stays put): man 1 at his stop facing east, his cone on the floor away from counter A.
  const toMen = Math.atan2(1.0 - p0[0], -0.7 - p0[2]);
  const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));
  for (let i = 0; i < 400 && Math.abs(wrap(D.region('cameraYaw') - toMen)) > 0.06; i++) {
    D.input('look', [wrap(D.region('cameraYaw') - toMen) > 0 ? 0.5 : -0.5, 0]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.until('man 1 at a stop', () => man('raid_kit_1')?.legs === 'idle', 12, { wallMs: 30000 }).catch(() => null);
  await S.waitSim(1.0);
  note(`camera yaw ${r2(D.region('cameraYaw'))} (to the men ${r2(toMen)}); man 1 ${JSON.stringify({ pos: man('raid_kit_1')?.pos.map(r2), gaze: man('raid_kit_1')?.yaw, sees: man('raid_kit_1')?.sees })}`);
  await S.shot('m41_counter_men');
  const p1 = D.state().player.pos;
  note(`after ${HOLD} s: rat ${JSON.stringify(p1.map(r2))}, mission ${M().status} ${M().objective?.id}`);
  for (const id of MEN) note(`${id}: ${JSON.stringify(stats[id])}`);
  const bad = MEN.filter((id) => stats[id].sees * 0.25 > GLIMPSE || stats[id].max >= QUIET || stats[id].minX < 0.3);
  if (bad.length) return fail(`a kitchen man sees the rat waiting by Obaa Miso: ${bad.map((id) => `${id} sees ${stats[id].sees} of ${stats[id].samples} samples, max meter ${r2(stats[id].max)} at ${stats[id].maxAt} s, west to x ${stats[id].minX}, first sees ${JSON.stringify(stats[id].firstSees)}`).join('; ')}`, { summary: stats });
  return { ok: true, log, summary: { hold: HOLD, men: stats } };
}

// ---- alert: the stall staged, the give up, then the bot on.
const t0 = S.clock().t;
const tMark = D.events().at(-1)?.t ?? 0;
if (!D.region('aiAlert', { id: 'raid_kit_1' })) return fail('aiAlert raid_kit_1 failed');
note(`raid_kit_1 put on to the rat: ${JSON.stringify(man('raid_kit_1'))}`);
// He comes to the counter's foot and stands there alert (the rat 0.9 m up, out of his reach).
let under = null;
const states = () => D.events().filter((e) => e.t > tMark && e.type === 'ai:state' && e.data?.id === 'raid_kit_1').map((e) => `${e.t.toFixed(1)} ${e.data.from}>${e.data.to} ${e.data.reason}`);
while (S.clock().t - t0 < 40) {
  await S.waitSim(0.25);
  const g = man('raid_kit_1');
  if (!g) return fail('raid_kit_1 is gone');
  if (g.state === 'alert' && g.legs === 'idle' && Math.hypot(g.pos[0] - p0[0], g.pos[2] - p0[2]) < 1.0) {
    under ??= { t: r2(S.clock().t - t0), pos: g.pos.map(r2), meter: g.meter };
  }
  if (g.state === 'return') break;
}
const gaveUp = D.events().find((e) => e.t > tMark && e.type === 'ai:state' && e.data?.id === 'raid_kit_1' && e.data?.reason === 'out_of_reach');
note(`raid_kit_1 states: ${states().join(', ')}`);
note(`under the counter: ${JSON.stringify(under)}; gave up: ${gaveUp ? `${(gaveUp.t - tMark).toFixed(1)} s after the alert` : 'never'}`);
if (!under) return fail(`raid_kit_1 never stood alert under the counter: ${states().join(', ')}`);
if (!gaveUp) return fail(`raid_kit_1 never gave up the rat out of his reach: ${states().join(', ')}, now ${JSON.stringify(man('raid_kit_1'))}`);
await S.until('raid_kit_1 back on his beat, calm', () => ['patrol', 'idle'].includes(man('raid_kit_1')?.state), 30, { wallMs: 60000 }).catch(() => null);
const back = man('raid_kit_1');
note(`raid_kit_1 after: ${back.state} at ${JSON.stringify(back.pos.map(r2))} meter ${back.meter}`);
if (!['patrol', 'idle'].includes(back.state)) return fail(`raid_kit_1 not back at work: ${back.state} ${states().join(', ')}`);
// The real bot goes on from its recovery step down off the counter and out under the noren.
const res2 = await D.autopilot('M41', { timeScale: 2, timeoutMs: 300000, resumeAt: 'the counter leg down, no kitchen man on to the rat', stopAtObjective: 'm41_walkway' });
note(`bot on: ${JSON.stringify({ ok: res2.ok, reason: res2.reason, detections: res2.detections })}`);
if (!res2.ok) return fail(`the bot did not get out under the noren after the man gave up: ${res2.reason}`, { steps: (res2.steps || []).slice(-12) });
note(`region ${D.state().region}, objective ${M().objective?.id}, status ${M().status}`);
if (D.state().region !== 'shotengai') return fail(`not out in the arcade: ${D.state().region}`);
return { ok: true, log, summary: { under, gaveUpAfter: r2(gaveUp.t - tMark), states: states(), back: { state: back.state, pos: back.pos } } };
