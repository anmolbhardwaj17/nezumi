// P2-110: the results Next button after M01 on a fresh save. Page-side: the body of an async function.
// Debug only to get there (reset the save, start M01, force its objectives done, skip the finale); from the results screen on,
// input only (the keyboard like a player): Next reads "Next: Kitchen After Close", is focused, and Enter starts M02 (a mission
// start event with id M02).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const OBJECTIVES = ['m01_move', 'm01_climb', 'm01_squeeze', 'm01_pipe', 'm01_pups'];
try {
  D.mission('resetSave');
  await D.startMission('M01');
  await S.until('M01 running', () => ms().status === 'running', 20);
  await S.waitSim(0.5);
  for (const id of OBJECTIVES) {
    D.mission('complete', { id });
    await S.frames(2);
  }
  await S.until('the finale', () => ms().objective && ms().objective.id === 'm01_end', 10);
  for (let i = 0; i < 60 && ms().status !== 'complete'; i++) {
    D.mission('skipDialogue');
    // P7-190: the end talk is the outro cutscene now: skip it the same way (debug, setup only).
    if (D.ui('state').cutscene?.playing) D.ui('cutscene', { skip: true });
    await S.frames(3);
  }
  if (ms().status !== 'complete') return fail(`mission status ${ms().status}, objective ${ms().objective && ms().objective.id}`);
  await S.until('the results screen', () => ui().screen === 'results', 6, { paused: true });
  await S.frames(24); // the results screen draws in (UI frames; the sim is paused under it)
  const r = ui().results;
  const labels = r.items.map((it) => it.label);
  note(`results rows ${JSON.stringify(labels)}, focus ${r.focus}`);
  const next = r.items.find((it) => it.id === 'next');
  if (!next) return fail(`no Next button after M01: ${JSON.stringify(labels)}`);
  if (next.label !== 'Next: Kitchen After Close') return fail(`Next reads "${next.label}"`);
  if (r.focus !== 'next') return fail(`Next is not focused: ${r.focus}`);
  await window.__shot('results_next_m01');
  // Input only from here: Enter on the focused Next.
  const t0 = S.clock().t;
  await S.key('Enter');
  await S.until('M02 to start', () => D.events().some((e) => e.type === 'start' && e.t >= t0 && e.data && e.data.id === 'M02'), 30, { paused: true, wallMs: 60000 });
  await S.until('M02 running', () => ms().status === 'running' && ms().id === 'M02' && ui().screen === 'play', 30, { wallMs: 60000 });
  note(`Enter on Next started ${ms().id} (${ms().objective && ms().objective.text})`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
