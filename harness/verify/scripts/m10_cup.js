// M10 "Sakazuki" (P2-034): climbing to the cook's cup while he faces it gets the rat seen. Page-side: the body of an async
// function; lockstep. The scenario starts M10 at its second checkpoint (cp_salt: Haru on the tile in the shade of counter A,
// the salt taken; the cook on his stool at counter B, on his cycle: his cup 7 s, a swivel round to the radio on the rack, the
// radio 11 s, back).
// Rules (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input; the script reads state, events,
// region('aiState') and the mission facts. No respawn, no teleports, no AI edits.
//   1 across the north lane, while he listens to the radio, into the lee of the empty stool (south west of it): unseen, calm;
//   2 he swivels back and looks down at his cup: the rat waits until he has faced it for a moment (still calm, meter 0);
//   3 a jump and a grab onto the empty stool's cushion, a jump onto the counter, along it toward the cup: he sees the rat
//     (ai:state of the cook to suspicious or worse, reason seen) before it reaches the cup.
// Shot: m10_cup_seen (the cook turned on the rat on the counter).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const PI = Math.PI;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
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
const stop = () => D.input('move', [0, 0]);
const fmt = (p) => p.map((n) => n.toFixed(2)).join(',');
const ctx = () => {
  const g = cook();
  return `rat ${fmt(pos())} ${player().mode}, cook ${g ? `${g.state} m${g.meter} seated ${g.seated} yaw ${g.bodyYaw.toFixed(2)} sees ${g.sees}` : 'none'}, objective ${M().objective && M().objective.id}`;
};
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx });
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.06;
  await until(`the rat at (${x}, ${z})`, () => {
    const p = pos();
    if (Math.hypot(x - p[0], z - p[2]) <= tol) return true;
    D.input('sneak', true);
    move(x - p[0], z - p[2]);
    return false;
  }, o.timeout ?? 30);
  stop();
};
/** A jump placed by position (as the autopilot's jump step): runs the line from `from` to `to`, presses as it passes `from`. */
const jumpLine = async (from, to, hold, label) => {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const ux = (to[0] - from[0]) / len;
  const uz = (to[1] - from[1]) / len;
  for (let i = 0; ; i++) {
    const p = pos();
    const along = (p[0] - from[0]) * ux + (p[2] - from[1]) * uz;
    if (along >= -0.01) break;
    if (i > 600) throw new Error(`${label}: no take-off at ${fmt(p)}`);
    move(from[0] + ux * (along + 0.25) - p[0], from[1] + uz * (along + 0.25) - p[2]);
    await S.frames(1);
  }
  const p0 = pos();
  move(to[0] - p0[0], to[1] - p0[2]);
  await S.simPress('jump', hold);
  await until(`${label}: in the air`, () => player().mode !== 'ground', 1);
  await until(`${label}: standing again`, () => {
    const p = pos();
    move(to[0] - p[0], to[1] - p[2]);
    return player().mode === 'ground' && player().grounded;
  }, 5);
  stop();
  note(`${label}: down at ${fmt(pos())}`);
};
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t) => D.events().filter((e) => e.t > t);
const seated = (g, yaw, tol) => g && g.seated && (g.state === 'idle' || g.state === 'patrol') && Math.abs(wrap(g.bodyYaw - yaw)) < tol;
const RADIO = Math.atan2(2.28 - 1.45, -0.15 + 0.93); // data.ts LOOK_RADIO
const SEAT = [0.92, -1.0]; // layout.ts M10_STOOL
try {
  D.timeScale(1);
  const m0 = M();
  if (m0.id !== 'M10' || m0.checkpoint !== 'cp_salt') return fail(`not M10 at cp_salt: ${m0.id} ${m0.checkpoint}`);
  await until('the cook seated', () => cook() && cook().seated, 10);
  // 1: across the north lane while he listens to the radio, into the stool's lee.
  await until('the cook round at the radio', () => seated(cook(), RADIO, 0.1), 30);
  for (const [x, z] of [[-0.6, -0.55], [0.1, -0.5], [0.52, -0.57]]) await goto(x, z);
  const g1 = cook();
  note(`in the lee: ${ctx()}`);
  if (!g1 || g1.state !== 'idle' || g1.meter > 0.05) return fail(`seen on the way in: ${ctx()}`);
  // 2: he swivels back to his cup; the rat waits for him to settle on it.
  await until('the cook back at his cup', () => seated(cook(), PI, 0.05), 25);
  await S.waitSim(0.5);
  if (cook().meter > 0.05 || cook().state !== 'idle') return fail(`seen in the lee: ${ctx()}`);
  note(`he faces his cup: ${ctx()}`);
  // 3: up the stool and onto the counter, toward the cup, while he faces it.
  const t0 = mark();
  await goto(SEAT[0] - 0.55, SEAT[1], { tol: 0.04 });
  let seen = null;
  const seenNow = () => {
    seen = since(t0).find((e) => e.type === 'ai:state' && e.data.id === 'cook' && ['suspicious', 'investigate', 'alert'].includes(e.data.to)) ?? null;
    return seen !== null;
  };
  await jumpLine([SEAT[0] - 0.36, SEAT[1]], [SEAT[0] + 0.1, SEAT[1]], 0.3, 'onto the cushion');
  if (!seenNow()) {
    await goto(SEAT[0], SEAT[1] + 0.05, { tol: 0.04, timeout: 6 });
    if (!seenNow()) await jumpLine([SEAT[0], SEAT[1] - 0.06], [SEAT[0], -1.62], 0.25, 'onto the counter');
  }
  if (!seenNow()) {
    let k = 0;
    await until('seen on the way to the cup', () => {
      if (seenNow()) return true;
      const p = pos();
      if (k++ % 10 === 0) note(`toward the cup: ${ctx()} light ${player().light}`);
      D.input('sneak', true);
      if (Math.hypot(1.05 - p[0], -1.48 - p[2]) < 0.04) stop();
      else move(1.05 - p[0], -1.48 - p[2]);
      return false;
    }, 4);
  }
  stop();
  D.input('sneak', false);
  if (!seen) return fail(`never seen on the way to the cup: ${ctx()}`);
  note(`seen: ${JSON.stringify(seen.data)} at ${fmt(pos())}`);
  if (M().done.includes('m10_sake')) return fail('took the sake before he saw the rat');
  await S.waitSim(0.6);
  await S.shot('m10_cup_seen');
  return { ok: true, log, data: { seen: seen.data, at: pos() } };
} catch (e) {
  stop();
  return fail(`${e.message} | ${ctx()}`);
}
