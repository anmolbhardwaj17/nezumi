// P6-026 M46: waiting out the 75 s clock on the boat. From cp_cage: a real chew of Tetsu's string (input), the clock starts, the gangway lifts;
// the rat then stands on the deck. At 0 the boat casts off (`boat:state depart`), 6 s later `boat_missed`: the run fails with the reason
// `boat_left` ("The boat left"), back at the cage checkpoint: Tetsu's cage shut again, the clock off, the boat at her mooring.
// FAILS on any of those missing. Quotes the events (summary.events).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const summary = {};
const M = () => D.mission('state');
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log, summary });
const wall = { paused: true, wallMs: 12000 };
const seen = [];
const keep = new Set();
const harvest = () => {
  for (const e of D.events()) {
    const key = `${e.t}:${e.type}:${JSON.stringify(e.data ?? {}).slice(0, 80)}`;
    if (keep.has(key)) continue;
    keep.add(key);
    const d = e.data?.data ?? {};
    if (e.type === 'boat:state') seen.push({ t: +e.t.toFixed(2), type: `boat:${e.data.phase}` });
    else if (e.type === 'mission:event' && /boat_|tetsu_freed|retry|^fail$|restart|knockout/.test(e.data?.type ?? '')) seen.push({ t: +e.t.toFixed(2), type: e.data.type, ...(d.reason ? { reason: d.reason } : {}), ...(d.text ? { text: d.text } : {}), ...(d.checkpoint ? { checkpoint: d.checkpoint } : {}) });
  }
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('gusts', { debris: false });
  const m0 = M();
  if (m0.id !== 'M46' || m0.objective?.id !== 'm46_tetsu') return fail(`not M46 at the cage: ${m0.id} ${m0.objective?.id}`);
  await S.waitSim(0.6);
  D.input('gnaw', true);
  await S.until('Tetsu out', () => M().objective?.id === 'm46_others', 10);
  D.input('gnaw', false);
  const t0 = S.clock().t;
  summary.clockAtStart = M().objective?.timerLeft ?? null;
  note(`clock started: ${summary.clockAtStart}`);
  await S.waitSim(4);
  harvest();
  summary.boatAfterGangway = D.region('boat');
  if (!(summary.boatAfterGangway.lift > 0.9)) return fail(`the gangway did not lift: ${JSON.stringify(summary.boatAfterGangway).slice(0, 160)}`);
  for (let i = 0; i < 2400; i++) {
    await S.frames(4);
    harvest();
    if (S.clock().t - t0 > 74 && seen.some((e) => e.type === 'restart')) break;
    if (S.clock().t - t0 > 100) break;
  }
  await S.until('back in play', () => M().status === 'running' && D.state().player?.grounded === true && M().objective?.id === 'm46_tetsu', 14, wall);
  harvest();
  summary.seconds = +(S.clock().t - t0).toFixed(1);
  summary.events = seen;
  const dep = seen.find((e) => e.type === 'boat:depart');
  const miss = seen.find((e) => e.type === 'boat_missed');
  const retry = seen.find((e) => e.type === 'retry' && e.reason);
  note(`events ${JSON.stringify(seen)}`);
  if (!dep) return fail('the boat did not cast off');
  if (dep.t - t0 < 73 || dep.t - t0 > 77) return fail(`she cast off at ${(dep.t - t0).toFixed(1)} s, not 75`);
  if (!miss) return fail('no boat_missed');
  if (miss.t - dep.t < 5 || miss.t - dep.t > 8) return fail(`boat_missed ${(miss.t - dep.t).toFixed(1)} s after she left`);
  if (!retry || retry.reason !== 'boat_left' || retry.text !== 'The boat left') return fail(`no named retry: ${JSON.stringify(retry)}`);
  if (retry.checkpoint !== 'cp_cage') return fail(`back at ${retry.checkpoint}, not the cage`);
  const b = D.region('boat');
  summary.boatAfter = { pull: b.pull, departing: b.departing };
  if (b.pull !== 0 || b.departing) return fail(`the boat did not come back: ${JSON.stringify(summary.boatAfter)}`);
  const p = D.state().player.pos;
  summary.at = p;
  if (Math.hypot(p[0] - 44.35, p[2] - 32.84) > 0.4) return fail(`not at the cage: ${p}`);
  await S.shot('m46_timer_back');
  return { ok: true, log, summary };
} catch (e) {
  harvest();
  summary.events = seen;
  return fail(String(e.message || e));
}
