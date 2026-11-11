// P2-110: the results Next button after M02 on a fresh save. Page-side: the body of an async function.
// Debug only to get there (reset the save, start M02, force its objectives done, skip Miso's talk); from the results screen
// on, input only (the keyboard like a player). Core 30 (P2-160): the story goes on with M04 (M03 is a held back side job);
// M04 is built since P2-021, so Next names it, enabled and focused (the old bug showed "Next: Rain on Tin", back to M01
// which a fresh save has not done); Back to den is one row down (P2-026), and Enter on it goes to the den hub.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const OBJECTIVES = ['m02_pipe', 'm02_shadow', 'm02_scraps', 'm02_lid', 'm02_hide', 'm02_last', 'm02_drop'];
try {
  D.mission('resetSave');
  await D.startMission('M02');
  await S.until('M02 running', () => ms().status === 'running', 20);
  await S.waitSim(0.5);
  for (const id of OBJECTIVES) {
    D.mission('complete', { id });
    await S.frames(2);
  }
  await S.until('the closing talk', () => ms().objective && ms().objective.id === 'm02_end', 10);
  for (let i = 0; i < 60 && ms().status !== 'complete'; i++) {
    D.mission('skipDialogue');
    // P7-190: the end talk is the outro cutscene now: skip it the same way (debug, setup only).
    if (D.ui('state').cutscene?.playing) D.ui('cutscene', { skip: true });
    await S.frames(3);
  }
  if (ms().status !== 'complete') return fail(`mission status ${ms().status}, objective ${ms().objective && ms().objective.id}`);
  const save = D.mission('save');
  note(`save: M01 done ${!!(save.missions.M01 && save.missions.M01.completed)}, M02 done ${!!(save.missions.M02 && save.missions.M02.completed)}`);
  if (save.missions.M01 && save.missions.M01.completed) return fail('the save was not fresh: M01 is done');
  await S.until('the results screen', () => ui().screen === 'results', 6, { paused: true });
  await S.frames(24); // the results screen draws in (UI frames; the sim is paused under it)
  const r = ui().results;
  const labels = r.items.map((it) => it.label);
  note(`results rows ${JSON.stringify(labels)}, focus ${r.focus}`);
  const next = r.items.find((it) => it.id === 'next');
  if (!next || next.label !== 'Next: Paper in a Capsule' || next.disabled || next.tag) return fail(`Next after M02 must be M04, enabled (it is built): ${JSON.stringify(next)}`);
  if (labels.some((l) => /Rain on Tin/i.test(l))) return fail(`the results offer M01: ${JSON.stringify(labels)}`);
  if (r.focus !== 'next') return fail(`Next is not focused: ${r.focus}`);
  if (!r.items.some((it) => it.id === 'den')) return fail('Back to den is gone from the results');
  if (!r.items.some((it) => it.id === 'quit')) return fail('Quit to title is gone from the results');
  // The optional row follows Objectives (rows by label, not by count: P2-113 added Times caught).
  const dts = [...document.querySelectorAll('.results-list .results-row dt')];
  const optional = dts[dts.findIndex((d) => d.textContent === 'Objectives') + 1] ?? null;
  note(`optional row label "${optional ? optional.textContent : 'none'}"`);
  if (!optional || optional.textContent !== 'Never fully detected') return fail(`optional row label is "${optional ? optional.textContent : 'none'}"`);
  await window.__shot('results_next_m02');
  // Input only from here: down to Back to den (rows by id, never by count), Enter.
  for (let i = 0; i < 6 && ui().results.focus !== 'den'; i++) await S.key('ArrowDown');
  if (ui().results.focus !== 'den') return fail(`could not focus Back to den: ${ui().results.focus}`);
  await S.key('Enter');
  await S.until('the den hub', () => D.ui('den').active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  note(`Enter on the focused row went to the den hub (next job ${D.ui('den').next.id})`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
