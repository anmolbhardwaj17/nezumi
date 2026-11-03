// P5-048 M31: the junk gate's cue. The squeeze under the junk wall's east end is hidden from the chamber (CH2_end's look
// is held), so while M31 needs it the HUD marker and its ground ring point at the squeeze's mouth on the player's side.
// Page-side: the body of an async function; the scenario runs in lockstep. Staging only by the debug start and respawns
// (no input moves the rat).
//   Gate step from the grate (the mission's start, in the chamber): the goal is the ring ledge's east end (gate_mouth,
//   0.77, -2.08), the marker is drawn on screen (not pinned to an edge) and the ground ring is up there. Shot m31_gate_cue.
//   Gate step with Haru through the squeeze (respawn junk_gate, the tunnel floor behind the junk): the goal is the step's
//   own reach_quay (0.42, -5.3).
//   Home step (checkpoint cp_stash) on the south quay (respawn reach_quay): the goal is the squeeze's tunnel mouth
//   (junk_gate, 0.6, -2.94). Shot m31_gate_cue_home. Back in the chamber (respawn gate_mouth): the grate (0.16, 1.02).
// FAILS on any goal more than 5 cm off.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const summary = {};
const fail = (reason) => ({ ok: false, reason: `${reason} | ${log.slice(-6).join(' / ')}`, log, summary });
const M = () => D.mission('state');
const player = () => D.state().player;
const hud = () => D.ui('state').hud;
const why = () => `${M().status} ${M().objective && M().objective.id} | goal ${JSON.stringify(hud().goal)}`;
const until = (what, fn, simSec = 30, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
const SPOT = { gate_mouth: [0.77, -2.08], junk_gate: [0.6, -2.94], reach_quay: [0.42, -5.3], entrance_grate: [0.16, 1.02] };
const near = (name) => {
  const g = hud().goal;
  return !!g && Math.hypot(g.pos[0] - SPOT[name][0], g.pos[2] - SPOT[name][1]) < 0.05;
};
const start = async (checkpoint) => {
  await D.startMission('M31', checkpoint ? { checkpoint } : {});
  await until('running', () => M().status === 'running' && player(), 30, { paused: true, wallMs: 60000 });
  await until('the loading screen gone', () => !D.ui('state').loading.visible, 10, { paused: true, wallMs: 20000 });
  await S.waitSim(0.5);
};
const at = async (anchor, goal, label) => {
  if (anchor) {
    D.respawn(anchor);
    await S.waitSim(0.4);
  }
  await until(`${label}: the goal at ${goal}`, () => near(goal), 3);
  summary[label] = { objective: M().objective && M().objective.id, rat: player().pos.map((n) => Math.round(n * 100) / 100), goal: hud().goal, marker: hud().marker, edge: hud().markerEdge };
  note(`${label}: goal ${JSON.stringify(hud().goal)} (${goal})`);
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.mission('resetSave');
  D.ui('den', { save: { cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start'] } });
  await start(0);
  if (M().objective?.id !== 'm31_gate') return fail(`the run starts on ${M().objective?.id}, not m31_gate`);
  await at(null, 'gate_mouth', 'chamber');
  await until('the marker on screen', () => hud().marker && !hud().markerEdge, 3);
  const ring = D.ui('state').hud.goalRingWorld;
  summary.ring = ring;
  await S.shot('m31_gate_cue');
  await at('junk_gate', 'reach_quay', 'through');
  await start(2);
  if (M().objective?.id !== 'm31_home') return fail(`cp_stash starts on ${M().objective?.id}, not m31_home`);
  await at('reach_quay', 'junk_gate', 'home_quay');
  await S.shot('m31_gate_cue_home');
  await at('gate_mouth', 'entrance_grate', 'home_chamber');
  return { ok: true, reason: `gate step: chamber -> gate_mouth, through -> reach_quay; home step: quay -> junk_gate, chamber -> grate`, log, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
