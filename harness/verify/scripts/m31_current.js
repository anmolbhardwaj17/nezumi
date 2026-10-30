// P5-010 M31 "Into the Drowned Quarter", beat 1: swimming against the canal's head current. Page-side: the body of an async
// function; the scenario runs in lockstep. Rules (VERIFY.md autopilot): the rat moves only through debug.input (move,
// sprint); the staging is the debug start at cp_raft (on the north quay at the ferry's end, the Chapter 4 card marked seen).
//   From cp_raft Haru walks to the canal's head and off the quay into the water, lets the 0.8 m/s current (reach_head) take
//   him 0.4 m, then swims straight north against it WITHOUT the sprint for 3 s of sim (steered every frame): he is carried
//   back (quoted: z at the start and the end, the net speed, + is south, down the current). Then 2 s WITH the sprint swim
//   (0.8 against 0.8): he about holds (quoted). The mission events current_enter and current_against are quoted.
// FAILS when he is not in the 0.8 m/s current, he makes ground north without the sprint or drifts back less than 0.3 m in
// the 3 s, or the script raises no current_against. Shot m31_current_swim (in the current, the foam).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const summary = {};
const fail = (reason) => ({ ok: false, reason: `${reason} | ${log.slice(-6).join(' / ')}`, log, summary });
const M = () => D.mission('state');
const player = () => D.state().player;
const pos = () => player().pos;
const r3 = (n) => Math.round(n * 1000) / 1000;
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const why = () => `${M().status} ${M().objective && M().objective.id} | rat ${JSON.stringify(player() && pos().map(r3))} ${player() && player().mode}`;
const until = (what, fn, simSec = 30, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
const mevents = (t, type) => D.events().filter((e) => e.t > t && e.type === 'mission:event' && e.data.type === type);
const zone = () => {
  const p = pos();
  return (D.region('flows').flows || []).find((f) => p[0] >= f.min[0] && p[0] <= f.max[0] && p[2] >= f.min[1] && p[2] <= f.max[1]) || null;
};
/** Swims toward (x, z) for `sec` of sim, sampling z every frame. */
const swim = async (x, z, sec, sprint, shotName = null) => {
  const t0 = S.clock().t;
  const z0 = pos()[2];
  const zs = [];
  D.input('sprint', sprint);
  while (S.clock().t - t0 < sec) {
    const p = pos();
    if (player().mode !== 'swim') throw new Error(`left the water at ${JSON.stringify(p.map(r3))} (${player().mode})`);
    zs.push(p[2]);
    if (shotName && S.clock().t - t0 > sec / 2) {
      await S.shot(shotName);
      shotName = null;
    }
    move(x - p[0], z - p[2]);
    await S.frames(1);
  }
  D.input('sprint', false);
  const z1 = pos()[2];
  const dt = S.clock().t - t0;
  return { z0: r3(z0), z1: r3(z1), sec: r3(dt), net: r3((z1 - z0) / dt), minZ: r3(Math.min(...zs)) };
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.mission('resetSave');
  D.ui('den', { save: { cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start'] } });
  await D.startMission('M31', { checkpoint: 1 });
  await until('running', () => M().status === 'running' && player(), 30, { paused: true, wallMs: 60000 });
  await until('the loading screen gone', () => !D.ui('state').loading.visible, 10, { paused: true, wallMs: 20000 });
  await S.waitSim(0.5);
  const t0 = D.events().at(-1)?.t ?? 0;
  note(`at cp_raft ${JSON.stringify(pos().map(r3))}, objective ${M().objective && M().objective.id}`);
  // To the canal's head, steered every frame.
  for (let i = 0; i < 900; i++) {
    const p = pos();
    if (Math.hypot(-0.02 - p[0], -14.2 - p[2]) < 0.06) break;
    move(-0.02 - p[0], -14.2 - p[2]);
    await S.frames(1);
  }
  // Off the quay south into the water; let the current take him 0.4 m.
  await until('in the water', () => {
    move(0, 1);
    return player().mode === 'swim';
  }, 4);
  D.input('move', [0, 0]);
  await until('carried into the head current', () => pos()[2] > -13.6, 4);
  const z = zone();
  summary.zone = z ? { id: z.id, speed: z.speed } : null;
  note(`swimming at ${JSON.stringify(pos().map(r3))} in ${JSON.stringify(summary.zone)}`);
  // Against it, no sprint.
  const against = await swim(pos()[0], -15, 3, false, 'm31_current_swim');
  summary.against = against;
  note(`against 0.8 without the sprint: ${JSON.stringify(against)}`);
  const sprint = await swim(pos()[0], -15, 2, true);
  summary.sprint = sprint;
  note(`against 0.8 with the sprint swim: ${JSON.stringify(sprint)}`);
  D.input('move', [0, 0]);
  await S.waitSim(0.3);
  summary.events = { current_enter: mevents(t0, 'current_enter').map((e) => e.data), current_against: mevents(t0, 'current_against').map((e) => r3(e.t)) };
  note(`events ${JSON.stringify(summary.events)}`);
  if (!summary.zone || Math.abs((summary.zone.speed ?? 0) - 0.8) > 1e-6) return fail(`not in the 0.8 m/s current: ${JSON.stringify(summary.zone)}`);
  if (against.net <= 0 || against.z1 - against.z0 < 0.3) return fail(`without the sprint he was not carried back 0.3 m in 3 s: ${JSON.stringify(against)}`);
  if (summary.events.current_against.length === 0) return fail('no current_against mission event');
  if (summary.events.current_enter.length === 0) return fail('no current_enter mission event');
  return { ok: true, log, summary };
} catch (e) {
  return fail(String((e && e.message) || e));
} finally {
  D.input('move', [0, 0]);
  D.input('sprint', false);
}
