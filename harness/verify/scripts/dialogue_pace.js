// P2-116 human pace check: the bot plays M01 and M02 after a 4 s pause at the start (a player looking around first). Every
// story line must stay on screen for at least its read time (the `seconds` of its dialogue:line event) unless the player
// skipped it, and the lines Anmol's playtest lost must show in full: M01_wake lines 1 to 3 (M01_010 "Mmh... is that rain?",
// M01_020 "Haru. Hatch. Now...", M01_030 "Coming! Just... stretching."), the M02 scraps line (M02_020) and the hide line
// (M02_170 "The fridge. Hide under it. Now."). The objective gate still holds: no instruction under a later objective and
// no dialogue started outside its objectives (debug.mission('lines') violations), and (P2-116 attempt 3) no instruction
// line stays on screen more than 0.3 s after its objective ended (it is ended with a 0.15 s fade): checked from the events
// here and by the runtime.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ms = () => D.mission('state');
const PAUSE = 4;
const MUST = { M01: ['M01_010', 'M01_020', 'M01_030'], M02: ['M02_020', 'M02_170'] };
// M01 runs to the end; M02 runs until 6 s into the hide objective (the hide lines are what the playtest lost).
try {
  for (const mid of ['M01', 'M02']) {
    D.mission('resetSave');
    await D.startMission(mid);
    await S.until(`${mid} running`, () => ms().status === 'running', 20);
    const ev0 = D.events().length;
    await S.waitSim(PAUSE);
    const bot = D.autopilot(mid, { timeScale: 1, timeoutMs: 400000 });
    let hideAt = null;
    await S.until(`${mid} to reach the checked part`, () => {
      const o = ms().objective;
      if (mid === 'M02' && o && o.id === 'm02_hide' && hideAt === null) hideAt = S.clock().t;
      return mid === 'M02' ? hideAt !== null && S.clock().t - hideAt > 8 : ms().status === 'complete';
    }, 300, { wallMs: 600000 });
    if (mid === 'M01') await bot;
    const ev = D.events().slice(ev0).filter((e) => e.type === 'dialogue:line' || e.type === 'dialogue:end' || e.type === 'objective_start');
    const lines = ev.filter((e) => e.type === 'dialogue:line');
    const shown = new Map();
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      if (e.type !== 'dialogue:line') continue;
      const next = ev.slice(i + 1).find((x) => x.type === 'dialogue:line' || x.type === 'dialogue:end');
      shown.set(e.data.line, { up: next ? next.t - e.t : null, need: e.data.seconds, text: e.data.text, dialogue: e.data.dialogue, t: e.t, cutBy: next && next.type === 'dialogue:line' && next.data.dialogue !== e.data.dialogue ? next.data.dialogue : null });
    }
    note(`${mid}: ${lines.length} lines; objectives ${ev.filter((e) => e.type === 'objective_start').map((e) => `${e.data.id}@${e.t.toFixed(1)}`).join(' ')}`);
    for (const [id, s] of shown) note(`  ${s.t.toFixed(1)} ${id} up ${s.up === null ? 'still' : s.up.toFixed(2)} s (read ${s.need ? s.need.toFixed(2) : '?'}) ${s.dialogue}: ${s.text.slice(0, 50)}`);
    for (const id of MUST[mid]) {
      const s = shown.get(id);
      if (!s) return fail(`${mid}: line ${id} never showed`);
      if (s.up !== null && s.need && s.up < s.need - 0.05) return fail(`${mid}: line ${id} "${s.text}" was up ${s.up.toFixed(2)} s, shorter than its read time ${s.need.toFixed(2)} s`);
    }
    const gate = D.mission('lines');
    // A stale instruction: an objective outside the line's own starts while it is up; it must leave within 0.3 s.
    const instr = gate.instructions || {};
    const endedStale = new Set();
    for (let i = 0; i < ev.length; i++) {
      const e = ev[i];
      if (e.type !== 'dialogue:line' || !instr[e.data.line]) continue;
      const rest = ev.slice(i + 1);
      const leave = rest.find((x) => x.type === 'dialogue:line' || x.type === 'dialogue:end');
      const leaveT = leave ? leave.t : D.events().at(-1)?.t ?? e.t;
      const ends = rest.find((x) => x.type === 'objective_start' && x.t < leaveT && !instr[e.data.line].includes(x.data.id));
      if (ends && leaveT - ends.t > 0.3) return fail(`${mid}: instruction ${e.data.line} "${e.data.text}" stayed ${(leaveT - ends.t).toFixed(2)} s after ${ends.data.id} started (limit 0.3 s)`);
      if (ends) endedStale.add(e.data.line);
      if (ends) note(`  ${e.data.line} ended ${(leaveT - ends.t).toFixed(2)} s after ${ends.data.id} started`);
    }
    // No story line is cut mid sentence (a bark may replace a bark; a line still on screen at the end is not judged).
    for (const [id, s] of shown) {
      if (!s.dialogue || /_bark_/.test(s.dialogue) || s.up === null || !s.need || endedStale.has(id)) continue; // a stale instruction is ended on purpose
      if (s.up < s.need - 0.05) return fail(`${mid}: story line ${id} "${s.text}" cut after ${s.up.toFixed(2)} s (read ${s.need.toFixed(2)} s)${s.cutBy ? ` by ${s.cutBy}` : ''}`);
    }
    note(`${mid} gate: ${gate.shown} checked lines, violations ${JSON.stringify(gate.violations)}`);
    if (gate.violations.length) return fail(`${mid}: lines outside their objectives: ${gate.violations.join(' | ')}`);
    D.mission('abandon');
  }
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
