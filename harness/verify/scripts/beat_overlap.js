// P2-138 forced beat overlap: every beat change of M01 and M02 happens while a line of the beat before is still on screen,
// and the next beat's instruction must still show, on time. The bot plays the mission; `debug.mission('overlap', {specs})`
// holds each listed objective, once the rat has done it, until the named line is on screen with at most `left` seconds of
// its read time to go (the rat waits at the goal; no line is frozen or cut). Then the next objective starts and the next
// instruction must start within 3 s of it (the runtime's pace table: `debug.mission('lines').pace`), with 0 pace or line
// violations and no story line cut. The "start" runs complete the objective the moment the line appears (the whole line is
// still to come): the instruction then follows that sentence as the very next line, never dropped (the pace rule's
// "behind" case; a sentence on screen is never cut).
// M01's shrine case is the bug: Ginko's ladder answer M01_070 was on screen when the rat reached the shrine and the
// squeeze instruction M01_090 was then skipped as "about to be done" by the time the line ended (P2-138).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ms = () => D.mission('state');
// [objective held, line on screen as it ends (null: the first story line on screen or shown after the rat got there), next
// objective]. The other beat changes (M01's wake to the climb, M02's pipe, lid, hide, last scrap and drop) are forced in the
// unit test src/missions/beatOverlap.test.ts, which sweeps the whole line: in the browser a hold there would stall the
// opening or the cook's search, and after the last scrap no line of that beat is left to overlap (its instruction for the
// drop, M02_210, is given during the last scrap).
const BEATS = {
  M01: [
    ['m01_climb', 'M01_070', 'm01_squeeze'],
    ['m01_squeeze', null, 'm01_pipe'],
    ['m01_pipe', null, 'm01_pups'],
  ],
  M02: [['m02_shadow', null, 'm02_scraps']],
};
// [mission, autopilot timeScale, seconds of the line left when the objective ends (null: the line just started)]
const RUNS = window.__beatRuns || [['M01', 4, 2.5], ['M01', 1, 2.5], ['M01', 4, null], ['M01', 1, null], ['M02', 4, 2.5]];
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
const table = ['run | beat change | line on screen | its read time left | next instruction | delay | note'];
try {
  for (const [mid, SCALE, LEFT] of RUNS) {
    D.mission('resetSave');
    const col = collector();
    col.poll();
    col.got.length = 0;
    await D.startMission(mid);
    await S.until(`${mid} running`, () => (col.poll(), ms().status === 'running'), 20);
    const beats = BEATS[mid];
    D.mission('overlap', { specs: beats.map(([objective, line]) => ({ objective, ...(line ? { line } : {}), ...(LEFT !== null ? { left: LEFT } : {}) })) });
    const bot = D.autopilot(mid, { timeScale: SCALE, timeoutMs: 600000 });
    try {
      await S.until(`${mid} to finish`, () => (col.poll(), ms().status === 'complete' || ms().status === 'failed'), 600, { wallMs: 600000 });
    } catch (e) {
      const f = ms();
      return fail(`${mid} x${SCALE}: ${String(e && e.message ? e.message : e)}; objective ${f.objective && f.objective.id}, done ${f.done.join(' ')}, region ${D.state().region}, overlap ${JSON.stringify(D.mission('overlap'))}, last lines ${col.got.filter((x) => x.type === 'dialogue:line').slice(-4).map((x) => x.data.line).join(' ')}`);
    }
    const r = await bot;
    col.poll();
    const tag = `${mid} x${SCALE} ${LEFT === null ? 'line start' : `${LEFT} s left`}`;
    if (!r || !r.ok) return fail(`${tag}: the bot failed: ${r && r.reason}`);
    const ev = col.got;
    const shown = new Map();
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      if (e.type !== 'dialogue:line') continue;
      const next = ev.slice(i + 1).find((x) => x.type === 'dialogue:line' || x.type === 'dialogue:end');
      // P7-351: a voiced line must stay up its voice length (the `dialogue:voice` event), not the text estimate.
      const voice = ev.slice(i + 1).find((x) => x.type === 'dialogue:voice' && x.data.line === e.data.line && (!next || x.t <= next.t));
      shown.set(e.data.line, { up: next ? next.t - e.t : null, need: voice ? voice.data.seconds : e.data.seconds, text: e.data.text, dialogue: e.data.dialogue, t: e.t });
    }
    note(`${tag}: objectives ${ev.filter((e) => e.type === 'objective_start').map((e) => `${e.data.id}@${e.t.toFixed(1)}`).join(' ')}`);
    for (const [id, s] of shown) note(`  ${s.t.toFixed(1)} ${id} up ${s.up === null ? 'still' : s.up.toFixed(2)} s (read ${s.need ? s.need.toFixed(2) : '?'}) ${s.dialogue}: ${s.text.slice(0, 50)}`);
    const ov = D.mission('overlap');
    const gate = D.mission('lines');
    note(`${tag} overlap results: ${JSON.stringify(ov.results)}`);
    note(`${tag} pace:`);
    for (const row of gate.paceTable || []) note(`  ${row}`);
    for (const [objective, line, nextObj] of beats) {
      const o = (ov.results || []).find((x) => x.objective === objective);
      if (!o || !o.forced || (line && o.line !== line)) return fail(`${tag}: ${objective} did not end while ${line ?? 'a story line'} was on screen (${JSON.stringify(o)})`);
      const row = (gate.pace || []).find((p) => p.objective === nextObj);
      if (!row) return fail(`${tag}: no pace row for ${nextObj}`);
      if (row.line === null || row.delay === null) return fail(`${tag}: ${nextObj} never got its instruction (dropped)`);
      const behind = row.behind && row.between === 0;
      table.push(`${tag} | ${objective} > ${nextObj} | ${o.line} | ${o.left.toFixed(2)} s | ${row.line} | ${row.delay.toFixed(2)} s | ${row.note || ''}`);
      // On time: within 3 s. A whole sentence still to come (the line-start runs) may hold it longer: then it must be the very
      // next line after that sentence (never dropped, never behind other lines).
      if (row.delay > 3 && !(LEFT === null && behind)) return fail(`${tag}: ${nextObj} got ${row.line} ${row.delay.toFixed(2)} s after it started (limit 3 s, ${o.left.toFixed(2)} s of ${o.line} left)`);
      if (LEFT !== null && row.delay > 3) return fail(`${tag}: ${nextObj} late`);
    }
    // No story line is cut mid sentence (a stale instruction ends on purpose with a fade; barks may replace barks).
    const instr = gate.instructions || {};
    for (const [id, s] of shown) {
      if (!s.dialogue || /_bark_/.test(s.dialogue) || s.up === null || !s.need || instr[id]) continue;
      if (s.up < s.need - 0.05) return fail(`${tag}: story line ${id} "${s.text}" cut after ${s.up.toFixed(2)} s (read ${s.need.toFixed(2)} s)`);
    }
    note(`${tag} gate: ${gate.shown} checked lines, violations ${JSON.stringify(gate.violations)}`);
    if (gate.violations.length) return fail(`${tag}: violations: ${gate.violations.join(' | ')}`);
    D.mission('abandon');
  }
  for (const row of table) note(row);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
