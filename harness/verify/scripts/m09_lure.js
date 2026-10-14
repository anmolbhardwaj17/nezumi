// M09 "The Watcher" (P2-033, the lure beat moved in from M08 and M03): a squeak or a knocked can pulls Inspector Mori at least
// 3 m from the tobacco machine. Page-side: the body of an async function; lockstep. The scenario starts M09 at cp_cover (Haru
// behind the bike rack's east end, Mori at his post facing the machine, the objective m09_lure).
// Rules (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input; the script reads state, events,
// the mission facts and region('aiState'). The one staging call is a checkpoint restart between the two parts.
//   A  a squeak from the cover: Mori turns to investigate (reason heard), walks out to the noise and stands 3 m or more from
//      the machine; the mission event mori_lured, the lure objective done, Ginko's "He is checking the noise. Go, now."
//   B  restart at cp_cover; out of the strip, a jump onto the can crate east of the bikes, a walk into a can on its north
//      edge: the can falls off and rings on the tile (a knock from the can's prop), Mori goes to look at it, 3 m or more from
//      the machine, the lure objective done again.
// Shots: m09_lure_squeak (Mori walking out to the squeak), m09_lure_crate (the rat on the crate by the cans), m09_lure_knock.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const MACHINE = [9.1, 0, 3.41];
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const mori = () => {
  const g = D.region('aiState', { id: 'mori' });
  return Array.isArray(g) ? g[0] : undefined;
};
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz, k = 1) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [((dx / len) * right[0] + (dz / len) * right[1]) * k, ((dx / len) * fwd[0] + (dz / len) * fwd[1]) * k]);
};
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const ctx = () => {
  const g = mori();
  return `rat ${JSON.stringify(pos().map((n) => +n.toFixed(3)))} ${player().mode}, mori ${g ? `${g.state} meter ${g.meter} at ${g.pos[0].toFixed(2)},${g.pos[2].toFixed(2)} goal ${JSON.stringify(g.goal)}` : 'none'}, mission ${M().status} ${M().objective && M().objective.id}`;
};
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx });
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.06;
  await until(`the rat at (${x}, ${z})`, () => {
    const p = pos();
    if (Math.hypot(x - p[0], z - p[2]) <= tol) return true;
    D.input('sneak', !!o.sneak);
    move(x - p[0], z - p[2], o.k ?? 1);
    return false;
  }, o.timeout ?? 20);
  D.input('move', [0, 0]);
  D.input('sneak', false);
};
/** Watches Mori for `simSec`: the farthest he gets from the machine, and his state changes since `i0`. */
const pulled = async (i0, simSec) => {
  let far = 0;
  await until(`Mori ${3} m from the machine`, () => {
    const g = mori();
    if (g) far = Math.max(far, flat(g.pos, MACHINE));
    return far >= 3.2;
  }, simSec);
  const evs = D.events().slice(i0);
  return {
    far: +far.toFixed(2),
    states: evs.filter((e) => e.type === 'ai:state' && e.data.id === 'mori').map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`),
    lured: evs.find((e) => e.type === 'mori_lured')?.data ?? null,
    lines: evs.filter((e) => e.type === 'dialogue:line').map((e) => e.data.line),
  };
};
const result = {};
try {
  D.timeScale(1);
  const m0 = M();
  if (m0.id !== 'M09' || m0.checkpoint !== 'cp_cover' || (m0.objective && m0.objective.id) !== 'm09_lure') return fail(`not M09 at cp_cover on m09_lure: ${m0.id} ${m0.checkpoint} ${m0.objective && m0.objective.id}`);
  await until('Mori at his post', () => mori() && flat(mori().pos, MACHINE) < 1.2, 6);
  note(`at cp_cover: ${ctx()}`);

  // ---- A. A squeak from the cover.
  const a0 = D.events().length;
  await S.press('squeak');
  await until('Mori to investigate', () => mori()?.state === 'investigate', 3);
  await S.waitSim(2.5);
  await S.shot('m09_lure_squeak');
  result.squeak = await pulled(a0, 15);
  result.squeak.done = M().done.includes('m09_lure');
  note(`squeak: ${JSON.stringify(result.squeak)}`);
  if (!result.squeak.states.some((s) => s.endsWith('>investigate:heard'))) return fail('Mori did not go to investigate the squeak (reason heard)');
  if (!(result.squeak.far >= 3)) return fail(`the squeak pulled Mori only ${result.squeak.far} m from the machine`);
  if (!result.squeak.lured || !result.squeak.done) return fail('no mori_lured event, or the lure objective is not done after the squeak');
  await until("Ginko's Go, now (M09_240)", () => D.events().slice(a0).some((e) => e.type === 'dialogue:line' && e.data.line === 'M09_240'), 6);

  // ---- B. Restart at cp_cover; the can crate.
  D.mission('restart');
  await until('the restart at cp_cover', () => M().status === 'running' && M().checkpoint === 'cp_cover' && M().objective?.id === 'm09_lure' && player() && player().grounded, 20);
  await S.waitSim(0.5);
  await until('Mori back at his post', () => mori() && flat(mori().pos, MACHINE) < 1.2 && mori().state !== 'investigate', 6);
  const crate = D.region('anchorPos', { name: 'm09_crate' });
  const top = crate[1];
  // Out of the strip past the rail's end and round to the crate's south side.
  await goto(15.75, 3.75, { sneak: true });
  await goto(crate[0], 3.5, { sneak: true });
  let onTop = false;
  for (let tries = 0; tries < 4 && !onTop; tries++) {
    await goto(crate[0], 3.62, { tol: 0.05 });
    // A run north at the crate's south face and a full jump 0.2 m short of it.
    await until('the take off point', () => {
      const p = pos();
      move(crate[0] - p[0], -1);
      return p[2] <= crate[2] + 0.42;
    }, 4);
    D.input('jump', true);
    await until('up on the crate, or down again', () => {
      const p = pos();
      move(crate[0] - p[0], -1, 0.6);
      if (player().grounded && p[1] > top - 0.03) return true;
      return player().grounded && p[1] < 0.03 && p[2] < crate[2] + 0.3;
    }, 3).catch(() => null);
    D.input('jump', false);
    D.input('move', [0, 0]);
    onTop = player().grounded && pos()[1] > top - 0.03;
    note(`jump ${tries}: ${ctx()}`);
  }
  if (!onTop) return fail('could not get up on the can crate');
  await S.waitSim(0.3);
  await S.shot('m09_lure_crate');
  // Sneaking north across the top into the cans on its north edge, until one rings on the tile (and stopping short of the
  // edge itself).
  const b0 = D.events().length;
  const knocked = () => D.events().slice(b0).find((e) => e.type === 'noise:emit' && e.data.kind === 'knock' && String(e.data.source || '').startsWith('m09_can'));
  await until('a can pushed over the edge', () => {
    const p = pos();
    if (knocked() || p[2] < crate[2] - 0.13) return true;
    D.input('sneak', true);
    move(crate[0] + 0.02 - p[0], -1);
    return false;
  }, 8);
  D.input('move', [0, 0]);
  D.input('sneak', false);
  const knock = await until('a can knocked off the crate', knocked, 3);
  note(`knock ${JSON.stringify(knock.data)}`);
  await until('Mori to investigate the can', () => mori()?.state === 'investigate', 3);
  await S.waitSim(2.5);
  await S.shot('m09_lure_knock');
  result.knock = await pulled(b0, 15);
  result.knock.done = M().done.includes('m09_lure');
  result.knock.radius = knock.data.radius;
  note(`knock: ${JSON.stringify(result.knock)}`);
  if (!result.knock.states.some((s) => s.endsWith('>investigate:heard'))) return fail('Mori did not go to investigate the knocked can (reason heard)');
  if (!(result.knock.far >= 3)) return fail(`the knocked can pulled Mori only ${result.knock.far} m from the machine`);
  if (!result.knock.lured || result.knock.lured.by !== 'knock' || !result.knock.done) return fail(`no mori_lured by a knock, or the lure objective is not done: ${JSON.stringify(result.knock.lured)}`);
  return { ok: true, log, result };
} catch (e) {
  return { ...fail(String(e && e.message ? e.message : e) + ` | ${ctx()}`), result };
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
  D.input('jump', false);
}
