// M05 "Grates and Gutters" (P2-025): Denki, the clan's mouse tinkerer, meets Haru at the broken vent. Page-side: the body of
// an async function; lockstep. The scenario starts M05 at its second checkpoint (cp_line, AC4's top). Staging for a still:
// one debug place of the rat on the vent's ledge at the meeting spot facing the vent (that finishes the cat beat, the talk
// starts and Denki turns to her), then a fixed close camera from over the alley (debug.setCamera).
// Checks: the objective is m05_denki and Denki's first line (M05_160) shows. Shots (read them: Denki small, white and tan,
// his LED glowing, turned to Haru): m05_denki (the two of them close), m05_denki_wide.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx: () => `rat ${JSON.stringify(pos())} objective ${M().objective && M().objective.id}` });
try {
  const m0 = M();
  if (m0.id !== 'M05' || m0.checkpoint !== 'cp_line') return fail(`not M05 at cp_line: ${m0.id} ${m0.checkpoint}`);
  const vent = D.region('anchorPos', { name: 'denki_vent' });
  const meet = [vent[0] - 0.1, vent[1], 1.15];
  const ev0 = D.events().length;
  D.region('cameraPlace', { feet: meet, yaw: 0, pitch: 0.2 });
  await until('the Denki objective', () => M().objective && M().objective.id === 'm05_denki', 6);
  await until("Denki's first line", () => D.events().slice(ev0).some((e) => e.type === 'dialogue:line' && e.data && e.data.line === 'M05_160'), 8);
  // He turns round to her (a quick mouse, under a second).
  await S.waitSim(1.2);
  note(`objective ${M().objective.id}, rat ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}`);
  const p = pos();
  // From the ledge's east end, low: the two of them side on, nose to nose, the vent's glow behind.
  D.setCamera({ pos: [p[0] + 0.42, p[1] + 0.1, p[2] + 0.0], target: [p[0] - 0.02, p[1] + 0.04, p[2] + 0.17] });
  await S.frames(3);
  await S.shot('m05_denki');
  D.setCamera({ pos: [p[0] + 0.55, p[1] + 0.3, p[2] - 0.75], target: [p[0], p[1] + 0.05, p[2] + 0.2] });
  await S.frames(3);
  await S.shot('m05_denki_wide');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
