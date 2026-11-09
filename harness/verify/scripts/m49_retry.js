// P6-036 M49: a knock out returns to the phase start with Shiro reset (scenario m49_retry). Page side: the body of an async function; lockstep.
// M49 starts at its checkpoint 2 (cp_phase2: the mission's script starts the fight at phase 2 with Haru on its start). Haru then stands still, no input
// at all, until the brain knocks him out (Shiro never idles, so within 90 s of sim). FAILS unless: a boss:phase retry for phase 2 comes; the brain is in
// phase 2 with 0 slams right after it; Shiro stands within 3 m of the phase 2 start and Haru within 1.5 m of his start; the mission is still running
// (a knock out is never a mission fail); the mission raised `retry_phase2` and `knocked_out`; and M49_470 (M49_ko) plays. Quotes the events and numbers.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const M = () => D.mission('state');
const fightNow = () => D.region('shiroFight');
const d2 = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const got = [];
let lastT = -Infinity;
let atLast = 0;
const KEEP = new Set(['boss:phase', 'mission:event', 'dialogue:line']);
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
const clearInput = () => {
  D.input('move', [0, 0]);
  for (const k of ['sneak', 'sprint', 'jump', 'interact', 'gnaw', 'dodge', 'attack', 'gadget', 'squeak']) D.input(k, false);
};
try {
  D.ui('setting', { path: 'access.subtitles', value: true });
  D.mission('resetSave');
  D.ui('den', { save: { cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start', 'ch4_complete', 'ch5_start'] } });
  poll();
  got.length = 0;
  await D.startMission('M49', { checkpoint: 2 });
  await S.until('M49 running', () => (poll(), M().status === 'running'), 30, { paused: true, wallMs: 60000 });
  await S.until('the brain on phase 2', () => (poll(), fightNow() && fightNow().brain && fightNow().brain.phase === 2), 30, { wallMs: 60000 });
  await S.frames(3);
  const start = { shiro: fightNow().shiro.pos.slice(), haru: D.state().player.pos.slice() };
  note(`phase 2 start: Shiro ${JSON.stringify(start.shiro.map((v) => +v.toFixed(2)))} Haru ${JSON.stringify(start.haru.map((v) => +v.toFixed(2)))}`);
  clearInput();
  let retry = null;
  await S.until(
    'a knock out and the retry',
    () => {
      poll();
      retry = got.find((e) => e.type === 'boss:phase' && e.data.retry) || null;
      return retry !== null;
    },
    90,
    { wallMs: 600000 },
  );
  // Read right after the retry (a few frames: the brain has put everything back).
  const f = fightNow();
  const after = { phase: f.brain.phase, slams: f.brain.slams, shiroOff: +d2(f.shiro.pos, start.shiro).toFixed(2), haruOff: +d2(D.state().player.pos, start.haru).toFixed(2), status: M().status };
  await S.waitSim(9);
  poll();
  const mev = (type) => got.filter((e) => e.type === 'mission:event' && e.data.type === type).map((e) => `${e.data.type}@${e.t.toFixed(1)}`);
  const summary = {
    retry: { n: retry.data.n, t: +retry.t.toFixed(1) },
    after,
    retryEvents: [...mev('retry_phase2'), ...mev('knocked_out'), ...mev('retry')],
    lines: got.filter((e) => e.type === 'dialogue:line' && /^M49_/.test(e.data.line || '')).map((e) => `${e.data.line}@${e.t.toFixed(1)}`),
    objective: M().objective && M().objective.id,
    status: M().status,
    later: { phase: fightNow().brain.phase, mode: fightNow().brain.mode },
  };
  note(JSON.stringify(summary));
  await S.shot('m49_retry_after');
  const bad = [];
  if (retry.data.n !== 2) bad.push(`the retry was for phase ${retry.data.n}`);
  if (after.phase !== 2) bad.push(`the brain was in phase ${after.phase} after the retry`);
  if (after.slams !== 0) bad.push(`${after.slams} slams after the retry`);
  if (after.shiroOff > 3) bad.push(`Shiro ${after.shiroOff} m off the phase start`);
  if (after.haruOff > 1.5) bad.push(`Haru ${after.haruOff} m off the phase start`);
  if (summary.status !== 'running') bad.push(`the mission is ${summary.status} after a knock out`);
  if (!summary.retryEvents.some((x) => x.startsWith('retry_phase2'))) bad.push('no retry_phase2 mission event');
  if (!summary.retryEvents.some((x) => x.startsWith('knocked_out'))) bad.push('no knocked_out mission event');
  if (!summary.lines.some((x) => x.startsWith('M49_470'))) bad.push('M49_470 (the M49_ko line) did not play');
  return { ok: bad.length === 0, reason: bad.join('; ') || `a knock out sent phase 2 back to its start: ${JSON.stringify(after)}`, log, summary };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  clearInput();
}
