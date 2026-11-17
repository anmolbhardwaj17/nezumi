// P2-116 human pace check: the bot plays M01 and M02 after a 4 s pause at the start (a player looking around first). Every
// story line must stay on screen for at least its read time (the `seconds` of its dialogue:line event) unless the player
// skipped it, and the lines Anmol's playtest lost must show in full: M01_wake lines 1 and 2 (M01_010 "Mmh... is that rain?",
// M01_020 "Haru. Hatch. Now."; since P2-129 the rest of the wake gives way to the climb instruction), the M02 scraps line
// (M02_020) and the hide line (M02_170 "The fridge. Hide under it. Now."). The objective gate still holds: no instruction under a later objective and
// no dialogue started outside its objectives (debug.mission('lines') violations), and (P2-116 attempt 3) no instruction
// line stays on screen more than 0.3 s after its objective ended (it is ended with a 0.15 s fade): checked from the events
// here and by the runtime.
// P2-129 (beat instructions on time): every objective's first instruction line starts within 3 s of the objective (the
// runtime's pace table, `debug.mission('lines').paceTable`, quoted in the log; its violations fail the gate below). Runs: M01
// at bot pace (no pause) and with the 4 s pause, M02 with the 4 s pause to the end, all at timeScale 4; then (P2-129
// attempt 2) M01 and M02 with the 4 s pause again at timeScale 1, real time, so 4x speed cannot hide a beat that is short
// in real play (the climb). In M01 Ginko's pups lines show during m01_pups for their read time: M01_160 "Pups ahead..." and
// M01_170 "Sneak. Soft paws. Watch your noise ring...". A question and its answer are one block: an answer never goes
// missing after its question (M02_070 "And the glow at the edge of my eye?" keeps M02_080). Each run logs the story and
// flavour lines heard (lines that are not instructions, before the mission's end beat).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ms = () => D.mission('state');
const MUST = { M01: ['M01_010', 'M01_020', 'M01_160', 'M01_170'], M02: ['M02_020', 'M02_170', 'M02_200', 'M02_210'] };
// At bot pace the wake is cut to the line on screen when the climb starts (P2-129): only its first line is a must there.
const MUST_BOT = { M01: ['M01_010', 'M01_160', 'M01_170'] };
// Lines that must show while this objective is current.
const DURING = { M01_160: 'm01_pups', M01_170: 'm01_pups', M02_170: 'm02_hide' };
// [mission, start pause in seconds, autopilot timeScale]
const RUNS = [['M01', 0, 4], ['M01', 4, 4], ['M02', 4, 4], ['M01', 4, 1], ['M02', 4, 1]];
// The debug event log keeps only the last 600 events (a whole M02 run has more): collect the ones we need every frame.
const KEEP = new Set(['dialogue:line', 'dialogue:voice', 'dialogue:end', 'objective_start']);
const collector = () => {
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
      atLast = all.filter((e) => e.t === lastT).length;
    }
  };
  return { got, poll };
};
try {
  for (const [mid, PAUSE, SCALE] of RUNS) {
    D.mission('resetSave');
    const col = collector();
    col.poll();
    col.got.length = 0; // only events from now on (the opening line starts in the step the mission starts)
    await D.startMission(mid);
    await S.until(`${mid} running`, () => (col.poll(), ms().status === 'running'), 20);
    if (PAUSE) await S.until(`${PAUSE} s pause`, () => (col.poll(), ms().elapsed >= PAUSE), PAUSE + 5);
    // timeScale 4: the sim runs 4 steps per frame (lockstep); every time below is mission or sim seconds.
    const bot = D.autopilot(mid, { timeScale: SCALE, timeoutMs: 600000 });
    await S.until(`${mid} to finish`, () => (col.poll(), ms().status === 'complete' || ms().status === 'failed'), 400, { wallMs: 600000 });
    const r = await bot;
    col.poll();
    if (!r || !r.ok) return fail(`${mid} (pause ${PAUSE} s, timeScale ${SCALE}): the bot failed: ${r && r.reason}`);
    const ev = col.got;
    const lines = ev.filter((e) => e.type === 'dialogue:line');
    const shown = new Map();
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      if (e.type !== 'dialogue:line') continue;
      const next = ev.slice(i + 1).find((x) => x.type === 'dialogue:line' || x.type === 'dialogue:end');
      // P7-351: a voiced line must stay up its voice length (the `dialogue:voice` event), not the text estimate.
      const voice = ev.slice(i + 1).find((x) => x.type === 'dialogue:voice' && x.data.line === e.data.line && (!next || x.t <= next.t));
      shown.set(e.data.line, { up: next ? next.t - e.t : null, need: voice ? voice.data.seconds : e.data.seconds, text: e.data.text, dialogue: e.data.dialogue, t: e.t, cutBy: next && next.type === 'dialogue:line' && next.data.dialogue !== e.data.dialogue ? next.data.dialogue : null });
    }
    const tag = `${mid} pause ${PAUSE} s x${SCALE}`;
    note(`${tag}: ${lines.length} lines; objectives ${ev.filter((e) => e.type === 'objective_start').map((e) => `${e.data.id}@${e.t.toFixed(1)}`).join(' ')}`);
    for (const [id, s] of shown) note(`  ${s.t.toFixed(1)} ${id} up ${s.up === null ? 'still' : s.up.toFixed(2)} s (read ${s.need ? s.need.toFixed(2) : '?'}) ${s.dialogue}: ${s.text.slice(0, 50)}`);
    {
      const instrIds = D.mission('lines').instructions || {};
      const endAt = ev.find((e) => e.type === 'objective_start' && /_end$/.test(e.data.id));
      const heard = [...shown].filter(([id, s]) => id && !instrIds[id] && !/_bark_/.test(s.dialogue || '') && (!endAt || s.t < endAt.t));
      note(`${tag} story and flavour lines heard before the end beat (${heard.length}): ${heard.map(([id, s]) => `${id} "${s.text}"`).join(' | ')}`);
    }
    const objAt = (t) => {
      let o = null;
      for (const e of ev) if (e.type === 'objective_start' && e.t <= t + 1e-6) o = e.data.id;
      return o;
    };
    for (const id of (PAUSE === 0 ? MUST_BOT : MUST)[mid] || []) {
      const s = shown.get(id);
      if (!s) return fail(`${tag}: line ${id} never showed`);
      if (s.up !== null && s.need && s.up < s.need - 0.05) return fail(`${tag}: line ${id} "${s.text}" was up ${s.up.toFixed(2)} s, shorter than its read time ${s.need.toFixed(2)} s`);
      const want = DURING[id];
      if (want && (objAt(s.t) !== want || objAt(s.t + (s.need || 0) - 0.1) !== want)) return fail(`${tag}: line ${id} "${s.text}" did not show for its read time during ${want} (from ${objAt(s.t)} to ${objAt(s.t + (s.need || 0) - 0.1)})`);
    }
    const gate = D.mission('lines');
    note(`${tag} pace (objective, start, first instruction, its start, delay, end; mission clock):`);
    for (const row of gate.paceTable || []) note(`  ${row}`);
    // On time: within 3 s, or the very next line after the sentence that was on screen as the objective started (never cut).
    // P7-351: lines now run at their real voice length, which includes the voice file's load time (wall clock under
    // timeScale), so the 3 s rule gets 0.25 s of slack (M01 m01_pups measured 3.02 s once, 2.9 s on rerun).
    const PACE_LIMIT = 3.25;
    for (const row of gate.pace || []) if (row.judged && (row.delay === null || (row.delay > PACE_LIMIT && !(row.behind && row.between === 0)))) return fail(`${tag}: ${row.objective} got its first instruction ${row.line ?? 'never'}${row.delay !== null ? ` ${row.delay.toFixed(2)} s` : ''} after it started (limit ${PACE_LIMIT} s)`);
    // A stale instruction: an objective outside the line's own starts while it is up; it must leave within 0.3 s.
    const instr = gate.instructions || {};
    const endedStale = new Set();
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      if (e.type !== 'dialogue:line' || !instr[e.data.line]) continue;
      const rest = ev.slice(i + 1);
      const leave = rest.find((x) => x.type === 'dialogue:line' || x.type === 'dialogue:end');
      const leaveT = leave ? leave.t : (D.events().at(-1)?.t ?? e.t);
      const ends = rest.find((x) => x.type === 'objective_start' && x.t < leaveT && !instr[e.data.line].includes(x.data.id));
      if (ends && leaveT - ends.t > 0.3) return fail(`${tag}: instruction ${e.data.line} "${e.data.text}" stayed ${(leaveT - ends.t).toFixed(2)} s after ${ends.data.id} started (limit 0.3 s)`);
      if (ends) endedStale.add(e.data.line);
      if (ends) note(`  ${e.data.line} ended ${(leaveT - ends.t).toFixed(2)} s after ${ends.data.id} started`);
    }
    // No story line is cut mid sentence (a bark may replace a bark; a line still on screen at the end is not judged).
    for (const [id, s] of shown) {
      if (!s.dialogue || /_bark_/.test(s.dialogue) || s.up === null || !s.need || endedStale.has(id)) continue; // a stale instruction is ended on purpose
      if (s.up < s.need - 0.05) return fail(`${tag}: story line ${id} "${s.text}" cut after ${s.up.toFixed(2)} s (read ${s.need.toFixed(2)} s)${s.cutBy ? ` by ${s.cutBy}` : ''}`);
    }
    note(`${tag} gate: ${gate.shown} checked lines, violations ${JSON.stringify(gate.violations)}`);
    if (gate.violations.length) return fail(`${tag}: lines outside their objectives: ${gate.violations.join(' | ')}`);
    D.mission('abandon');
  }
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
