// P5-024 M38 "Bathhouse Truce": the two stealth lines into the boiler room with Ginko, by the autopilot with input only
// (M38.solution.ts; window.__m38Line = 'steam' or 'tops'). Page side: the body of an async function; lockstep. No staging: a
// fresh start at entrance_shoes, the bot plays until the boiler room step is done (Haru at the envoy with Ginko in the room).
//   steam: Ginko follows all the way: north of the dozing bather's bench to the glass door's west side while the attendant is
//          in the hall, then through the glass door, up the east aisle into the steam pocket by the drain and to the staff
//          door's gap while he sweeps the bath front.
//   tops:  Ginko told to wait at the towel (ally:command hold wait), Haru up the towel onto the locker tops (the lookout, the
//          mission's towel_climb and on_tops), back down beside her (hold: follow), to the glass door, and when the attendant
//          sweeps his hall stop by the east aisle Ginko is sent to rattle the stools by the island (ally:command distract,
//          ally:rattle start with the attendant sent to look, ai:state investigate reason rattle); Haru to the gap, she follows.
// FAILS when the bot fails, the boiler room step is not done, Ginko was seen or hurt (escort_spotted, ally:hurt), Haru was
// detected or caught, or (tops) no wait, no lookout on the tops or no distract that sent the attendant. Quotes the events.
const D = window.__nezumi.debug;
const S = window.__sim;
const LINE = String(window.__m38Line || 'steam') === 'tops' ? 'tops' : 'steam';
const pre = `m38_stealth_${LINE}`;
const log = [];
const note = (s) => log.push(s);
const summary = { line: LINE };
const M = () => D.mission('state');
const KEEP = new Set(['ai:patrol', 'mission:event', 'ally:command', 'ally:rattle', 'ally:hurt', 'ally:state', 'ally:call', 'ai:state', 'ai:caught', 'escort:grabbed', 'dialogue:line', 'player:mode']);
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
const fail = (reason) => {
  summary.events = got.filter((e) => e.type !== 'player:mode').slice(-30).map((e) => `${e.t.toFixed(1)} ${e.type} ${JSON.stringify(e.data).slice(0, 140)}`);
  summary.pilot = globalThis.__pilotStep;
  return { ok: false, reason, log, summary };
};
const shotHook = window.__shot;
try {
  window.__m38Line = LINE;
  if (typeof shotHook === 'function') window.__shot = (n) => shotHook(String(n).replace(/^m38_/, `${pre}_`));
  D.ui('setting', { path: 'access.subtitles', value: true });
  D.mission('resetSave');
  D.ui('den', { save: { cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start'], eventsSeen: ['ch1_intro'] } });
  poll();
  got.length = 0;
  await D.startMission('M38');
  await S.until('M38 running', () => (poll(), M().status === 'running'), 30, { paused: true, wallMs: 60000 });
  let botDone = null;
  const bot = D.autopilot('M38', { timeScale: 4, timeoutMs: 600000 }).then((r) => (botDone = r));
  try {
    await S.until('the boiler room step', () => (poll(), M().done.includes('m38_boiler') || (botDone !== null && !botDone.ok) || M().status !== 'running'), 400, { wallMs: 300000 });
  } catch (e) {
    const f = M();
    return fail(`${String(e && e.message ? e.message : e)}; objective ${f.objective && f.objective.id}, done ${f.done.join(' ')}, pilot ${globalThis.__pilotStep}`);
  }
  poll();
  if (botDone && !botDone.ok) return fail(`the bot failed: ${botDone.reason}`);
  const f = M();
  if (!f.done.includes('m38_boiler')) return fail(`the boiler room step is not done (${f.status}, ${f.objective && f.objective.id})`);
  const ev = (type) => got.filter((e) => e.type === type);
  const mev = (type) => ev('mission:event').filter((e) => e.data.type === type);
  const ally = D.region('ally');
  summary.events = {
    objectives: mev('objective_complete').map((e) => `${(e.data.data && e.data.data.id) || e.data.id}@${e.t.toFixed(1)}`),
    commands: ev('ally:command').map((e) => `${e.data.cmd} ${e.data.ok ? 'ok' : 'refused'} ${e.data.order || ''}${e.data.to ? ` to ${JSON.stringify(e.data.to.map((n) => +n.toFixed(2)))} ${e.data.dist} m` : ''}@${e.t.toFixed(1)}`),
    rattles: ev('ally:rattle').filter((e) => e.data.phase !== 'noise').map((e) => `${e.data.phase} at ${JSON.stringify(e.data.at.map((n) => +n.toFixed(2)))} guards ${JSON.stringify(e.data.guards || [])} ${e.data.why || ''}@${e.t.toFixed(1)}`),
    attendant: ev('ai:state').filter((e) => e.data.id === 'attendant').map((e) => `${e.data.from}>${e.data.to} (${e.data.reason})@${e.t.toFixed(1)}`),
    spotted: mev('escort_spotted').map((e) => JSON.stringify(e.data.data)),
    hurt: ev('ally:hurt').map((e) => JSON.stringify(e.data)),
    detected: mev('detected').length,
    caught: ev('ai:caught').length + mev('caught').length,
    lines: [...new Set(ev('dialogue:line').map((e) => e.data.line))],
    missionEvents: [...new Set(ev('mission:event').map((e) => e.data.type))].filter((t) => !/^objective_|^start$|checkpoint/.test(t)),
    tops: ev('player:mode').some((e) => e.data.to === 'climb'),
  };
  summary.ginko = ally && { pips: ally.pips, state: ally.state, pos: ally.pos };
  summary.missionSec = +(f.elapsed || 0).toFixed(1);
  note(`events ${JSON.stringify(summary.events)}`);
  if (summary.events.spotted.length > 0 || summary.events.hurt.length > 0) return fail(`Ginko was seen: ${summary.events.spotted.join(' ')} ${summary.events.hurt.join(' ')}`);
  if (summary.events.caught > 0) return fail('Haru was caught');
  if (summary.events.detected > 0) return fail(`${summary.events.detected} detections`);
  if (!ally || ally.pips !== 3) return fail(`Ginko is not whole in the boiler room: ${JSON.stringify(summary.ginko)}`);
  if (LINE === 'tops') {
    const me = summary.events.missionEvents;
    if (!summary.events.commands.some((c) => c.startsWith('hold ok wait'))) return fail('tops: Ginko was never told to wait');
    if (!me.includes('on_tops') || !me.includes('towel_climb')) return fail(`tops: no lookout on the locker tops (${me.join(' ')})`);
    if (!summary.events.commands.some((c) => c.startsWith('distract ok'))) return fail('tops: no distract sent');
    if (!summary.events.rattles.some((r) => r.startsWith('start') && r.includes('attendant'))) return fail(`tops: her rattle sent no attendant to look (${summary.events.rattles.join(' ')})`);
  } else if (summary.events.commands.some((c) => c.startsWith('distract'))) return fail('steam: the steam line sends no distract');
  return { ok: true, log, summary, metrics: { missionSec: summary.missionSec } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  if (typeof shotHook === 'function') window.__shot = shotHook;
}
