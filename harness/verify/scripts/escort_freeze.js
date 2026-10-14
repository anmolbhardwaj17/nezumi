// P2-029 escort in the stealth lab: Kobu freezes when Haru sneaks, squeaks when left behind, and the cook sees him.
// Page-side: the body of an async function. Rules (VERIFY.md autopilot): Haru is driven ONLY through
// window.__nezumi.debug.input; the script stages Kobu once (region('escort', {op: 'spawn'}), 0.45 m behind Haru) and then
// only reads state, events and region('aiState').
//   A  along the dark west wall: walk (Kobu follows), then hold sneak and keep moving: Kobu stops within 0.5 s and stays
//      still; sneak on until he is over 3 m behind: he squeaks (escort:squeak, the HUD hint toward him, shot escort_squeak);
//      let go of sneak: he moves again within 0.5 s.
//   B  walk into lamp A's pool in front of the cook and pace there with Kobu following: the cook sees Kobu (aiState
//      escort.sees) and, when he goes alert with Kobu in sight, the raw mission:event escort_spotted fires (shot escort_spotted).
// Timing (P2-122): lockstep, the script steers once per render frame, waits are game conditions with sim second timeouts.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const kobu = () => D.region('escort');
const guard = () => {
  const g = D.region('aiState', { id: 'cook' });
  return Array.isArray(g) ? g[0] : undefined;
};
const fail = (reason) => ({ ok: false, reason, log, kobu: kobu() });
const now = () => S.clock().t;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t) => D.events().filter((e) => e.t > t);

const camYaw = () => D.region('cameraYaw');
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  const wx = dx / len;
  const wz = dz / len;
  D.input('move', [wx * right[0] + wz * right[1], wx * fwd[0] + wz * fwd[1]]);
};
let lookSign = 0;
const turnTo = async (target) => {
  if (lookSign === 0) {
    const y0 = camYaw();
    D.input('look', [1, 0]);
    await S.frames(8);
    D.input('look', [0, 0]);
    await S.frames(6);
    lookSign = Math.sign(wrap(camYaw() - y0)) || 1;
  }
  for (let i = 0; i < 400; i++) {
    const diff = wrap(target - camYaw());
    if (Math.abs(diff) < 0.06) break;
    D.input('look', [lookSign * Math.max(-2.5, Math.min(2.5, diff * 3)), 0]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(8);
};
const stop = () => D.input('move', [0, 0]);
const why = () => {
  const k = kobu();
  const g = guard();
  return `haru ${JSON.stringify(r2(pos()))} ${player().mode}, kobu ${k ? `${k.state} ${k.verb} at ${JSON.stringify(k.pos)} gap ${k.gap} speed ${k.speed}` : 'none'}, cook ${g ? `${g.state} meter ${g.meter}` : 'none'}`;
};
const until = (what, fn, simSec = 24) => S.until(what, fn, simSec, { ctx: why });
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.08;
  const t0 = now();
  for (;;) {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol) break;
    if (now() - t0 > (o.timeout ?? 40)) throw new Error(`goto (${x}, ${z}) timed out (${why()})`);
    if (o.each) o.each();
    D.input('sneak', !!o.sneak);
    move(x - p[0], z - p[2]);
    await S.frames(1);
  }
  stop();
  if (!o.keepSneak) D.input('sneak', false);
  await S.waitSim(o.settle ?? 0.2);
};
const shot = S.shot;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);

try {
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'stealth_lab') return fail('region is not stealth_lab');
  if (!guard()) return fail('the lab has no guard named cook');

  // ---- Staging: a step north of the start corner, Kobu 0.45 m behind Haru.
  await goto(-2.5, -1.7, { tol: 0.05 });
  const k0 = D.region('escort', { op: 'spawn' });
  if (!k0) return fail('no escort spawned');
  note(`Kobu spawned at ${JSON.stringify(k0.pos)}, Haru at ${JSON.stringify(r2(pos()))}`);

  // ---- A. Walk north along the dark west wall; Kobu follows.
  let walkedGap = 0;
  await goto(-2.5, -0.9, { each: () => (walkedGap = Math.max(walkedGap, kobu().gap)) });
  // Keep walking and press sneak mid stride.
  let moving = false;
  for (let i = 0; i < 90 && pos()[2] < -0.5; i++) {
    move(0, 1);
    await S.frames(1);
    moving = kobu().speed > 0.2;
    if (moving && pos()[2] > -0.6) break;
  }
  if (!moving) return fail(`Kobu is not walking behind Haru before the sneak (${why()})`);
  const tSneak = now();
  D.input('sneak', true);
  let tStop = -1;
  let stillAfter = true;
  let squeakAt = -1;
  let hudSqueak = null;
  const eA = mark();
  const t0 = now();
  // Sneak on north (Kobu frozen) until he is over 3 m behind and has squeaked.
  while (now() - t0 < 16) {
    const p = pos();
    move(-2.5 - p[0], 1);
    const k = kobu();
    if (tStop < 0 && k.speed === 0 && k.rate === 0) tStop = now();
    if (tStop >= 0 && k.speed > 0) stillAfter = false;
    const sq = since(eA).find((e) => e.type === 'escort:squeak');
    if (sq && squeakAt < 0) {
      squeakAt = now();
      stop();
      await S.frames(2);
      hudSqueak = D.ui('state').hud.squeak;
      await shot('escort_squeak');
      note(`squeak at gap ${k.gap}: hud ${JSON.stringify(hudSqueak)}`);
      break;
    }
    await S.frames(1);
  }
  const kA = kobu();
  note(`sneak: Kobu stopped ${(tStop - tSneak).toFixed(3)} s after the press, state ${kA.state}, gap ${kA.gap}`);
  if (tStop < 0) return fail(`Kobu never stopped while Haru sneaked (${why()})`);
  if (tStop - tSneak > 0.5) return fail(`Kobu stopped ${(tStop - tSneak).toFixed(3)} s after Haru began to sneak (over 0.5 s)`);
  if (!stillAfter) return fail('Kobu moved again while Haru still sneaked');
  if (kA.state !== 'freeze') return fail(`Kobu's state while Haru sneaks is ${kA.state}, not freeze`);
  if (squeakAt < 0) return fail(`Kobu never squeaked when left over 3 m behind (${why()})`);
  if (!hudSqueak) return fail('the HUD showed no squeak hint toward Kobu');
  if (!(kA.gap > 3)) return fail(`Kobu squeaked at a gap of ${kA.gap} m (not over 3 m)`);
  // Let go of sneak and walk on: he moves again within 0.5 s.
  D.input('sneak', false);
  const tRelease = now();
  let tMove = -1;
  for (let i = 0; i < 120; i++) {
    const p = pos();
    move(-2.5 - p[0], 1);
    await S.frames(1);
    if (kobu().speed > 0.02) {
      tMove = now();
      break;
    }
  }
  stop();
  note(`released: Kobu moved ${(tMove - tRelease).toFixed(3)} s after`);
  if (tMove < 0 || tMove - tRelease > 0.5) return fail(`Kobu moved again ${tMove < 0 ? 'never' : `${(tMove - tRelease).toFixed(3)} s`} after Haru stopped sneaking (over 0.5 s)`);
  const barks = kobu().barks;
  if (!barks.includes('freeze') || !barks.includes('left_behind')) return fail(`Kobu's barks ${JSON.stringify(barks)} lack freeze or left_behind`);

  // ---- B. Lamp A's pool in front of the cook: pace there with Kobu following until the cook goes alert.
  await goto(-2.3, 2.0, { tol: 0.15, timeout: 30 });
  await until('Kobu caught up', () => kobu().gap < 0.8, 20);
  const pool = D.region('anchorPos', { name: 'pool_a' });
  const eB = mark();
  await goto(pool[0] - 0.6, pool[2] - 0.2, { tol: 0.15, timeout: 30 });
  const pace = [[-0.3, -0.5], [-0.9, -0.5], [-0.9, -0.1], [-0.3, -0.1]];
  let pi = 0;
  let seenKobu = 0;
  let kobuRate = 0;
  let shotSpotted = false;
  const t1 = now();
  while (now() - t1 < 90) {
    const g = guard();
    if (g.escort && g.escort.sees) seenKobu++;
    if (g.escort) kobuRate = Math.max(kobuRate, g.escort.rate);
    if (g.state === 'alert') break;
    const t = pace[pi % pace.length];
    const target = [pool[0] + t[0], pool[2] + t[1]];
    const p = pos();
    if (Math.hypot(target[0] - p[0], target[1] - p[2]) < 0.1) pi++;
    move(target[0] - p[0], target[1] - p[2]);
    await S.frames(1);
  }
  stop();
  const spotted = since(eB).filter((e) => e.type === 'escort_spotted');
  const k = kobu();
  const g = guard();
  note(`pool: cook ${g.state} meter ${g.meter} focus ${g.focus}, saw Kobu ${seenKobu} frames, Kobu light ${k.light} at ${JSON.stringify(k.pos)}, escort_spotted x${spotted.length}, Kobu's peak sight rate ${kobuRate.toFixed(3)}`);
  if (g.state !== 'alert') return fail(`the cook never went alert in the pool (${why()})`);
  if (seenKobu === 0) return fail('the cook never had Kobu in sight in the pool');
  if (spotted.length === 0) return fail('no mission:event escort_spotted when the cook went alert with Kobu in sight');
  if (!(k.light > 0.25)) return fail(`Kobu was not in the lamp's light (light ${k.light})`);
  // Look at the cook with Kobu in the frame.
  await turnTo(Math.atan2(g.pos[0] - pos()[0], g.pos[2] - pos()[2]) + 0.35);
  await shot('escort_spotted');
  shotSpotted = true;
  return { ok: true, log, walkedGap, spotted: spotted.length, shots: { spotted: shotSpotted } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
  D.timeScale(1);
}
