// P5-021 M35 "Evidence" from one entry (scenarios m35_entry_a and m35_entry_b: window.__m35Entry = 'A' | 'B'), the whole
// mission by the autopilot with input only (src/missions/solutions/M35.solution.ts reads the entry). Page side: the body of an
// async function; lockstep. Staging: a fresh save with the chapter cards seen, M35 started from its start (station_vent).
//   A: up the cable conduit into vent A, the duct, the ceiling pipe, the stairs; Mori's drawer first (his coffee run), then the
//      cameras timed to hall_end; the code; twelve magnet pulls; back past the file rows while Mori pours; vent B; exit_vent.
//   B: the squeeze into vent B; the transfer grille; the feed cable gnawed (the cameras first); under the monitor desk while the
//      officer checks the blind cameras; the file aisle; Mori's drawer; the code; twelve pulls; west down the dark hall; vent B.
// FAILS when the bot fails, the mission does not complete, the vent taken is not the one asked for, the pair is not done in
// the entry's order, the pull is not twelve tubes through the grille, or Haru was caught. Quotes (summary): the events in
// order (heist:entry, camera:blind, drawer:open, keypad:ok, magnet:pull count and ways, the objectives' ends), the time, the
// detections, the save after the run. Shots m35_entry_<a|b>_<beat shot> (the solution's own stills, renamed).
const D = window.__nezumi.debug;
const S = window.__sim;
const R = String(window.__m35Entry || 'B').toUpperCase();
const pre = `m35_entry_${R.toLowerCase()}`;
const log = [];
const note = (s) => log.push(s);
const summary = { entry: R };
const M = () => D.mission('state');
const fail = (reason) => {
  // The station's men's state changes and patrol jobs, and Haru's loud noises, to read what went wrong.
  summary.staff = got.filter((e) => e.type === 'ai:state' || e.type === 'ai:patrol').map((e) => `${e.t.toFixed(1)} ${e.type === 'ai:state' ? `${e.data.id} ${e.data.from}>${e.data.to} (${e.data.reason})` : `${e.data.id} ${e.data.phase}`}`).slice(-40);
  summary.loud = got.filter((e) => e.type === 'noise:emit' && e.data.source === 'player' && e.data.radius > 1.5).map((e) => `${e.t.toFixed(1)} ${e.data.kind} ${e.data.radius.toFixed(2)} ${e.data.pos.map((n) => n.toFixed(1))}`).slice(-15);
  summary.pilot = globalThis.__pilotStep;
  return { ok: false, reason, log, summary };
};
const KEEP = new Set(['heist:entry', 'camera:blind', 'drawer:open', 'keypad:ok', 'keypad:wrong', 'heist:alarm', 'magnet:pull', 'mission:event', 'ai:caught', 'dialogue:line', 'ai:state', 'ai:patrol', 'noise:emit']);
// The event ring holds 600: poll it all run and keep what matters (by event time and a per time count).
const got = [];
let lastT = -Infinity;
let atLast = 0;
const poll = () => {
  const all = D.events();
  let skip = atLast;
  for (const e of all) {
    if (e.t < lastT) continue;
    if (e.t === lastT && skip > 0) {
      skip--;
      continue;
    }
    if (KEEP.has(e.type)) got.push(e);
  }
  const tail = all.at(-1);
  if (tail) {
    lastT = tail.t;
    atLast = all.filter((x) => x.t === lastT).length;
  }
};
const shotHook = window.__shot;
try {
  window.__m35Entry = R;
  if (typeof shotHook === 'function') window.__shot = (n) => shotHook(String(n).replace(/^m35_/, `${pre}_`));
  D.ui('setting', { path: 'access.subtitles', value: true });
  D.mission('resetSave');
  D.ui('den', { save: { cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start'] } });
  poll();
  got.length = 0;
  await D.startMission('M35');
  await S.until('M35 running', () => (poll(), M().status === 'running'), 30, { paused: true, wallMs: 60000 });
  let botDone = null;
  const bot = D.autopilot('M35', { timeScale: 4, timeoutMs: 600000 }).then((r) => (botDone = r));
  try {
    // The bot gives up (a catch sends the run back to a checkpoint) or the mission ends.
    await S.until('M35 to finish', () => (poll(), botDone !== null || M().status === 'complete' || M().status === 'failed'), 900, { wallMs: 720000 });
  } catch (e) {
    const f = M();
    return fail(`${String(e && e.message ? e.message : e)}; objective ${f.objective && f.objective.id}, done ${f.done.join(' ')}, pilot ${globalThis.__pilotStep}`);
  }
  const r = await bot;
  poll();
  const f = M();
  summary.bot = { ok: r && r.ok, reason: r && r.reason, missionSec: +(f.elapsed || 0).toFixed(1), detections: f.detections, caught: f.timesCaught, retries: f.retries };
  if (!r || !r.ok) return fail(`the bot failed: ${r && r.reason}`);
  if (f.status !== 'complete') return fail(`the mission ended ${f.status}`);
  const mev = (type) => got.filter((e) => e.type === 'mission:event' && e.data.type === type);
  const ends = mev('objective_complete').map((e) => `${e.data.data ? e.data.data.id : e.data.id}@${e.t.toFixed(1)}`);
  const ev = (type) => got.filter((e) => e.type === type);
  summary.events = {
    entry: ev('heist:entry').map((e) => `${e.data.id}@${e.t.toFixed(1)}`),
    blind: ev('camera:blind').map((e) => `${e.data.cameras.length} cameras@${e.t.toFixed(1)}`),
    drawer: ev('drawer:open').map((e) => `${e.data.id} ${e.data.item}@${e.t.toFixed(1)}`),
    keypad: ev('keypad:ok').map((e) => `${e.data.id}@${e.t.toFixed(1)}`),
    wrongs: ev('keypad:wrong').length,
    pulls: ev('magnet:pull').length,
    pullWays: [...new Set(ev('magnet:pull').map((e) => `${e.data.via} ${e.data.to}`))],
    pullDist: ev('magnet:pull').map((e) => e.data.dist),
    caught: ev('ai:caught').length,
    objectives: ends,
    missionEvents: [...new Set(got.filter((e) => e.type === 'mission:event').map((e) => e.data.type))].filter((t) => !/^objective_/.test(t)),
    lines: got.filter((e) => e.type === 'dialogue:line').length,
  };
  summary.save = D.mission('save');
  note(`events ${JSON.stringify(summary.events)}`);
  const want = R === 'A' ? 'vent_a' : 'vent_b';
  if (summary.events.entry[0] && !summary.events.entry[0].startsWith(want)) return fail(`took ${summary.events.entry[0]}, not ${want}`);
  if (summary.events.entry.length !== 1) return fail(`entry events ${summary.events.entry.join(' ')}`);
  const idx = (id) => ends.findIndex((s) => s.startsWith(`${id}@`));
  const cams = idx('m35_cameras');
  const drawer = idx('m35_drawer');
  if (cams < 0 || drawer < 0) return fail(`the pair not done: ${ends.join(' ')}`);
  if (R === 'B' && !(cams < drawer)) return fail(`B should blind the cameras first: ${ends.join(' ')}`);
  if (R === 'A' && !(drawer < cams)) return fail(`A should open the drawer first: ${ends.join(' ')}`);
  if (R === 'B' && summary.events.blind.length !== 1) return fail('B: no camera:blind');
  if (summary.events.pulls !== 12) return fail(`${summary.events.pulls} pulls, not 12`);
  if (summary.events.caught > 0 || f.timesCaught > 0) return fail('Haru was caught');
  return { ok: true, log, summary, metrics: { missionSec: summary.bot.missionSec, detections: f.detections, pulls: summary.events.pulls } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  if (typeof shotHook === 'function') window.__shot = shotHook;
  delete window.__m35Entry;
}
