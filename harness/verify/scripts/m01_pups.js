// M01 pups and the optional objective (P1-012). Page-side script (async function body). Uses debug placement only to set up
// views; the pups react to the real input actions (walking up to them).
//  1. close-ups of the sleeping pups, 2. walk up to pup1 until it stirs and wakes (wake meter fed by step noise),
//  3. a woken pup counts as a detection, 4. finishing the mission now gives optional NOT done and grade B.
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const pups = () => D.region('pups');
const until = async (what, fn, ms = 15000) => {
  const t0 = performance.now();
  while (performance.now() - t0 < ms) {
    const v = fn();
    if (v) return v;
    await sleep(40);
  }
  throw new Error(`timeout waiting for ${what}: ${JSON.stringify(pups())}`);
};
try {
  await D.startMission('M01');
  await until('player', () => D.state().player && D.state().player.grounded, 8000);
  const p0 = pups();
  if (!Array.isArray(p0) || p0.length !== 3) return fail(`expected 3 pups, got ${JSON.stringify(p0)}`);
  if (!p0.every((p) => p.state === 'asleep')) return fail('pups should start asleep');
  note('3 pups asleep');

  // Close-ups from a fixed camera (debug camera, like the den stills).
  D.setCamera({ pos: [2.1, 0.1, -0.35], target: [2.45, 0.03, -0.85] });
  await sleep(400);
  await window.__shot('m01_pups_asleep_close');
  D.setCamera({ pos: [2.2, 0.35, 0.2], target: [2.5, 0.0, 0.5] });
  await sleep(300);
  await window.__shot('m01_pups_asleep_top');

  // Walk up to pup1 at (2.3, 0.25). The camera is the follow camera facing it.
  D.region('cameraPlace', { feet: [1.55, 0, 0.0], yaw: 1.08, pitch: 0.26 });
  await sleep(500);
  await window.__shot('m01_pups_approach');
  D.timeScale(1);
  // Sprint (loud) toward pup1: its step noise stirs and then wakes it. Stop for each shot so the rat does not run on.
  D.input('sprint', true);
  D.input('move', [0, 1]);
  await until('pup1 to stir', () => pups()[0].state !== 'asleep', 20000);
  D.input('move', [0, 0]);
  D.input('sprint', false);
  await sleep(150);
  await window.__shot('m01_pups_stirred');
  note(`pup1 ${pups()[0].state} meter ${pups()[0].meter}`);
  D.input('sprint', true);
  D.input('move', [0, 1]);
  await until('pup1 to wake', () => pups()[0].state === 'awake', 20000);
  D.input('move', [0, 0]);
  D.input('sprint', false);
  await sleep(500);
  await window.__shot('m01_pups_awake');
  note('pup1 woke');
  D.setCamera({ pos: [1.95, 0.1, -0.1], target: [2.3, 0.05, 0.25] });
  await sleep(500);
  await window.__shot('m01_pups_awake_close');
  const f = D.mission('state');
  const awake = pups().filter((p) => p.state === 'awake').length;
  if (f.detections < 1 || f.detections !== awake) return fail(`every woken pup counts as one detection: ${awake} awake, ${f.detections} detections`);
  note(`${awake} pup(s) woke, detections ${f.detections}`);
  if (!D.events().some((e) => e.type === 'detected')) return fail('no detected event for the woken pup');

  // Finish the mission now: the optional objective must NOT be done and the grade must drop to B.
  D.timeScale(4);
  for (const id of ['m01_move', 'm01_climb', 'm01_squeeze', 'm01_pipe', 'm01_pups']) D.mission('complete', { id });
  await until('the finale', () => D.mission('state').objective && D.mission('state').objective.id === 'm01_end', 5000);
  for (let i = 0; i < 40 && D.mission('state').status !== 'complete'; i++) {
    D.mission('skipDialogue');
    await sleep(120);
  }
  const res = D.mission('state').results;
  if (!res) return fail('no results after the finale');
  note(`results: grade ${res.grade}, detections ${res.detections}, optional ${JSON.stringify(res.optional)}`);
  if (!res.optional || res.optional.done !== false) return fail('optional "do not wake any pups" must not be done after a pup woke');
  const want = res.detections <= 2 ? 'B' : 'C';
  if (res.grade !== want) return fail(`grade should be ${want} after ${res.detections} detection(s), got ${res.grade}`);
  await sleep(400);
  await window.__shot('m01_results_pup_woke');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('sprint', false);
  D.input('move', [0, 0]);
  D.timeScale(1);
}
