// P5-102 M33: the junk gate's cue on the tunnel step (the shared `junkGateMarker`, M31's P5-048 cue). The squeeze under the
// chamber's junk wall is hidden from the chamber (CH2_end's look is held), so while m33_tunnel needs it the HUD marker and its
// ground ring point at the squeeze's chamber mouth (gate_mouth, the ring ledge's east end).
// Page-side: the body of an async function; the scenario runs in lockstep. Staging only by the debug start, the brief
// completed by the debug API and respawns (no input moves the rat).
//   Tunnel step at the grate (the mission's start, in the chamber): the goal is gate_mouth (0.77, -2.08), the marker is drawn
//   on screen (not pinned to an edge), the ground ring is up there and the card shows the step (hint: the gap under the
//   junk). Shot m33_gate_cue.
//   Tunnel step with Haru through the squeeze (respawn junk_gate, the tunnel floor behind the junk): the goal is the step's
//   own reach_quay (0.42, -5.3).
// FAILS on any goal more than 5 cm off, or a marker pinned to the screen edge from the grate.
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
const SPOT = { gate_mouth: [0.77, -2.08], reach_quay: [0.42, -5.3] };
const near = (name) => {
  const g = hud().goal;
  return !!g && Math.hypot(g.pos[0] - SPOT[name][0], g.pos[2] - SPOT[name][1]) < 0.05;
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
  await D.startMission('M33', {});
  await until('running', () => M().status === 'running' && player(), 30, { paused: true, wallMs: 60000 });
  await until('the loading screen gone', () => !D.ui('state').loading.visible, 10, { paused: true, wallMs: 20000 });
  await S.waitSim(0.5);
  // Denki's brief at the grate: done by the debug API (its lines are another scenario's), Haru still at the grate.
  if (M().objective?.id === 'm33_brief') {
    D.mission('skipDialogue');
    D.mission('complete', { id: 'm33_brief' });
  }
  await until('the tunnel step', () => M().objective?.id === 'm33_tunnel', 5);
  await S.waitSim(0.6);
  await at(null, 'gate_mouth', 'chamber');
  await until('the marker on screen', () => hud().marker && !hud().markerEdge, 3);
  // The card shows the tunnel step (not the brief's done tick), and its words match the space: the gap under the junk.
  await until('the tunnel step on the card', () => hud().tracker && !hud().tracker.done && /junk wall/.test(hud().tracker.text || ''), 8);
  // P6-002: from Chapter 2 on a step's first hint waits out the line on screen, at most 4 s.
  await until('the tunnel step hint on the card', () => /gap under the junk/.test(hud().tracker?.hint || ''), 6);
  summary.tracker = hud().tracker;
  if (!/gap under the junk/.test(hud().tracker.hint || '')) return fail(`the tunnel step's hint does not name the gap under the junk: ${JSON.stringify(hud().tracker)}`);
  summary.ring = D.ui('state').hud.goalRingWorld;
  await S.shot('m33_gate_cue');
  await at('junk_gate', 'reach_quay', 'through');
  return { ok: true, reason: 'tunnel step: chamber -> gate_mouth (marker on screen), through the squeeze -> reach_quay', log, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
