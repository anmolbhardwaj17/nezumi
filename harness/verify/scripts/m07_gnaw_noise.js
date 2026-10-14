// M07 "The Night Cook's Trap" (P2-030): gnawing the glue trap's paper is heard by the night cook when he faces the trap from
// the island, and not while he works at the range with his back turned. Page-side: the body of an async function; lockstep.
// The scenario starts M07 at its first checkpoint (cp_kitchen: Haru on the floor drain, Kobu stuck on the trap behind the
// island, the cook on his cycle: the range 10 s, back to the room, then the island 5 s, facing the trap).
// Rules (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input; the script reads state, events,
// region('aiState') and the mission facts. No respawn, no teleports, no AI edits.
//   1 sneaking round the south of the island to the trap's south edge (the find objective ends there, the gnaw one starts);
//   2 with the cook at the range (his back turned, 2.2 m off): 1.5 s of gnawing: his meter stays at 0, he stays calm;
//   3 with the cook at the island facing the trap (1.6 m off, the steel island between his eyes and the rat): gnawing makes
//     him suspicious from what he heard (ai:state suspicious, reason heard), the mission event gnaw_noise and Ginko's
//     "Too loud. Stop. Wait for his back." (M07_110); the rat stops at once.
// Shots: m07_gnaw_quiet (gnawing behind his back), m07_gnaw_heard (the cook suspicious at the island).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const cook = () => {
  const g = D.region('aiState', { id: 'cook' });
  return Array.isArray(g) ? g[0] : undefined;
};
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const ctx = () => {
  const g = cook();
  return `rat ${JSON.stringify(pos().map((n) => +n.toFixed(3)))} ${player().mode} focus ${player().focus}, cook ${g ? `${g.state} m${g.meter} at ${g.pos[0].toFixed(2)},${g.pos[2].toFixed(2)} yaw ${g.bodyYaw.toFixed(2)} ${g.legs}` : 'none'}, objective ${M().objective && M().objective.id}`;
};
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx });
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  await until(`the rat at (${x}, ${z})`, () => {
    const p = pos();
    if (Math.hypot(x - p[0], z - p[2]) <= tol) return true;
    D.input('sneak', !!o.sneak);
    move(x - p[0], z - p[2]);
    return false;
  }, o.timeout ?? 25);
  D.input('move', [0, 0]);
  D.input('sneak', false);
};
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t) => D.events().filter((e) => e.t > t);
const at = (name) => D.region('anchorPos', { name });
const near = (g, a, r = 0.3) => Math.hypot(g.pos[0] - a[0], g.pos[2] - a[2]) < r;
const calm = (g) => g.state === 'patrol' || g.state === 'idle';
let lookSign = 0;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const turnTo = async (target) => {
  if (lookSign === 0) {
    const y0 = camYaw();
    D.input('look', [1, 0]);
    await S.frames(8);
    D.input('look', [0, 0]);
    await S.frames(6);
    lookSign = Math.sign(wrap(camYaw() - y0)) || 1;
  }
  for (let i = 0; i < 300; i++) {
    const diff = wrap(target - camYaw());
    if (Math.abs(diff) < 0.06) break;
    D.input('look', [lookSign * Math.max(-2.5, Math.min(2.5, diff * 3)), 0]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(6);
};
const result = {};
try {
  D.timeScale(1);
  const m0 = M();
  if (m0.id !== 'M07' || m0.checkpoint !== 'cp_kitchen') return fail(`not M07 at cp_kitchen: ${m0.id} ${m0.checkpoint}`);
  await until('the cook and Kobu', () => cook() && D.region('escort'), 6);
  const range = at('cook_range');
  const island = at('cook_island');
  const spot = at('m07_gnaw');

  // ---- 1. Sneak round the south of the island to the trap's south edge, from the south (facing the trap).
  for (const [x, z] of [[-0.75, 1.0], [0.15, 1.0], [0.15, 1.42], [spot[0], 1.42]]) await goto(x, z, { sneak: true, tol: 0.07 });
  await goto(spot[0], spot[2], { sneak: true, tol: 0.04 });
  await until('the gnaw objective', () => M().objective && M().objective.id === 'm07_free', 4);
  note(`at the trap: ${ctx()}`);

  // ---- 2. The cook at the range, back turned (seen arriving there): 1.5 s of gnawing, nothing heard.
  await until('the cook away from the range', () => !near(cook(), range), 30);
  await until('the cook back at the range, standing', () => {
    const g = cook();
    return near(g, range) && g.legs === 'idle' && calm(g);
  }, 30);
  const evQ = mark();
  D.input('gnaw', true);
  let quietPeak = 0;
  const tq = S.clock().t;
  while (S.clock().t - tq < 1.5) {
    quietPeak = Math.max(quietPeak, cook().meter);
    await S.frames(1);
  }
  const pulses = since(evQ).filter((e) => e.type === 'noise:emit' && e.data.kind === 'gnaw').length;
  const g1 = cook();
  result.quiet = { pulses, meterPeak: quietPeak, state: g1.state, mode: player().mode, gnaw: (D.region('playerState') || {}).gnaw };
  note(`behind his back: ${JSON.stringify(result.quiet)}`);
  await S.shot('m07_gnaw_quiet');
  D.input('gnaw', false);
  if (pulses < 2) return fail(`gnawing made ${pulses} noise pulses (not gnawing?): ${ctx()}`);
  if (quietPeak > 0 || !calm(g1)) return fail(`the cook heard gnawing behind his back at the range: ${JSON.stringify(result.quiet)}`);

  // ---- 3. The cook at the island facing the trap: gnaw until he is suspicious.
  await until('the cook at the island, facing the trap', () => {
    const g = cook();
    return near(g, island) && g.legs === 'idle' && calm(g) && Math.cos(g.bodyYaw) > 0.85;
  }, 30);
  const evH = mark();
  D.input('gnaw', true);
  const heard = await until('the cook to hear the gnawing', () => since(evH).find((e) => e.type === 'ai:state' && e.data.id === 'cook' && (e.data.to === 'suspicious' || e.data.to === 'investigate')), 4.5);
  D.input('gnaw', false);
  const g2 = cook();
  const evs = since(evH);
  result.heard = { to: heard.data.to, reason: heard.data.reason, meter: g2.meter, sees: g2.sees, gnawNoise: evs.some((e) => e.type === 'gnaw_noise'), pulses: evs.filter((e) => e.type === 'noise:emit' && e.data.kind === 'gnaw').length };
  note(`at the island: ${JSON.stringify(result.heard)}`);
  if (heard.data.reason !== 'heard') return fail(`the cook turned ${heard.data.to} for "${heard.data.reason}", not from the noise`);
  if (!result.heard.gnawNoise) return fail('no mission event gnaw_noise');
  await until("Ginko's warning", () => since(evH).some((e) => e.type === 'dialogue:line' && e.data && e.data.line === 'M07_110'), 4);
  // Look at him for the shot: the HUD eye and his amber cone.
  await turnTo(Math.atan2(g2.pos[0] - pos()[0], g2.pos[2] - pos()[2]));
  await S.shot('m07_gnaw_heard');
  if (M().status !== 'running') return fail(`the run is not running after the noise: ${ctx()}`);
  return { ok: true, log, result };
} catch (e) {
  return { ...fail(String(e && e.message ? e.message : e) + ` | ${ctx()}`), result };
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
  D.input('gnaw', false);
  D.input('look', [0, 0]);
}
