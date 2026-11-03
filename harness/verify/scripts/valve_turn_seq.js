// P5-096: Haru turning valve A's wheel (the `wheel_turn` clip, played while the 3 s hold runs). Page side (async function
// body), lockstep, night storm, nobody else in the arena. Haru walks onto the painted ring by input only (as arena_hazards
// does) and HOLDS interact; while the hold runs, stills at 0.2, 0.6, 1.0, 1.5, 2.0 and 2.6 s from a fixed camera on his left
// side (`valve_turn_side_<n>`) and from behind his left shoulder (`valve_turn_three_quarter_<n>`), both close on the wheel,
// then six side stills over the 1 s after the open (`valve_turn_after_<n>`: the body hops back onto the feet).
// FAILS when there is no `valve:turn` at the press, no `valve:open` 3.0 s later, or a still without the hold under way.
// Sheet `sheet_valve_turn` (both rows). The paws on the rim and the clearances are measured in vitest (clipProbe.test.ts).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const arena = () => D.region('arena');
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const why = () => `rat ${JSON.stringify(r2(pos()))} ${player().mode}`;
const until = (what, fn, simSec = 10) => S.until(what, fn, simSec, { ctx: why });
let C = [0, 0];

const stickFor = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return [0, 0];
  const yaw = D.region('cameraYaw');
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  return [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag];
};
const goto = async (x, z, tol, mag) => {
  const t0 = now();
  try {
    for (;;) {
      const p = pos();
      const d = Math.hypot(x - p[0], z - p[2]);
      if (d <= tol) break;
      if (now() - t0 > 12) throw new Error(`did not reach ${x.toFixed(2)},${z.toFixed(2)} (${why()})`);
      D.input('move', stickFor(x - p[0], z - p[2], d < 0.15 ? 0.5 : mag));
      await S.frames(1);
    }
  } finally {
    D.input('move', [0, 0]);
  }
};

const shots = { side: [], three_quarter: [], after: [] };
const TIMES = [0.2, 0.6, 1.0, 1.5, 2.0, 2.6];
/** Stills after the open (s), from the side: the body back onto the feet. */
const AFTER = [0.05, 0.12, 0.2, 0.3, 0.5, 1.0];
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  D.region('movePreset', { name: 'weighty' });
  D.region('rivals', { op: 'remove' });
  D.region('gonzo', { op: 'remove' });
  D.region('arena', { op: 'reset' });
  D.region('water', { level: 0 });
  for (const k of ['move', 'interact', 'sneak', 'sprint']) D.input(k, k === 'move' ? [0, 0] : false);
  await S.freshStart('valve_a', 0.5);
  C = arena().center;
  // Onto the painted ring, a nudge out toward the wall, the prompt focused (arena_hazards' `toValve`).
  const v = D.region('anchorPos', { name: 'valve_a' });
  await goto(v[0], v[2], 0.04, 0.7);
  const a = Math.atan2(v[0] - C[0], v[2] - C[1]);
  for (let i = 0; i < 12; i++) {
    D.input('move', stickFor(Math.sin(a), Math.cos(a), 0.35));
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  await S.waitSim(0.25);
  await until('valve_a focused', () => player().focus === 'valve_a', 2);
  await S.waitSim(1.0);
  note(`at valve A ${JSON.stringify(r2(pos()))}`);
  const wheel = arena().wheels.find((w) => w.id === 'valve_a').at;
  // Cameras: the wheel's outward direction (from the arena's middle) is the way Haru faces; his left is that turned a
  // quarter to the right seen from above (the model's +x).
  const out = [Math.sin(a), Math.cos(a)];
  const left = [out[1], -out[0]];
  const look = [wheel[0] - out[0] * 0.05, wheel[1] - 0.08, wheel[2] - out[1] * 0.05];
  const cams = {
    side: { pos: [look[0] + left[0] * 0.5, look[1] + 0.03, look[2] + left[1] * 0.5], target: look },
    three_quarter: { pos: [look[0] + left[0] * 0.36 - out[0] * 0.36, look[1] + 0.1, look[2] + left[1] * 0.36 - out[1] * 0.36], target: look },
  };
  const t0 = now();
  D.input('interact', true);
  let k = 0;
  let open = null;
  try {
    while (k < TIMES.length) {
      const t = now() - t0;
      if (t >= TIMES[k] - 1e-6) {
        const hold = player().hold;
        if (!hold || hold.id !== 'valve_a') throw new Error(`no hold under way at ${t.toFixed(2)} s (${JSON.stringify(hold)})`);
        for (const view of ['side', 'three_quarter']) {
          D.setCamera(cams[view]);
          await S.frames(1);
          const name = `valve_turn_${view}_${k}`;
          await S.shot(name);
          shots[view].push(name);
        }
        note(`still ${k} at ${t.toFixed(2)} s, hold ${player().hold?.k}`);
        k++;
        continue;
      }
      if (now() - t0 > 5) throw new Error('the hold ran out before every still');
      await S.frames(1);
    }
    for (;;) {
      open = since(t0, 'valve:open').find((e) => e.data.id === 'valve_a') ?? null;
      if (open || now() - t0 > 5) break;
      await S.frames(1);
    }
    // The way back after the open (interact still held: the hold is over): a short hop off the wheel onto the feet.
    D.setCamera(cams.side);
    for (const dt of AFTER) {
      while (open && now() - open.t < dt - 1e-6) await S.frames(1);
      const name = `valve_turn_after_${shots.after.length}`;
      await S.shot(name);
      shots.after.push(name);
    }
  } finally {
    D.input('interact', false);
  }
  const turn = since(t0 - 1e-3, 'valve:turn').find((e) => e.data.id === 'valve_a') ?? null;
  if (!turn) throw new Error('no valve:turn at the press');
  if (!open) throw new Error('valve A did not open while held');
  const held = +(open.t - turn.t).toFixed(3);
  note(`valve A open after ${held} s held`);
  if (Math.abs(held - 3.0) > 0.06) throw new Error(`valve A opened after ${held} s held (want 3.0)`);
  const sheets = [
    {
      name: 'sheet_valve_turn',
      title: 'Haru turning valve A (wheel_turn)',
      subtitle: 'interact held 3 s: stills from his left side and from behind his left shoulder',
      times: TIMES.map((t) => `+${t.toFixed(1)} s`),
      tile: [320, 180],
      rows: [
        { label: 'side', shots: shots.side },
        { label: 'three quarter', shots: shots.three_quarter },
        { label: 'after the open', sub: '+0.05 0.12 0.2 0.3 0.5 1.0 s', shots: shots.after },
      ],
    },
  ];
  return { ok: true, log, summary: { held, sheets } };
} catch (e) {
  D.input('interact', false);
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
