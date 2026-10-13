// M04 "Paper in a Capsule", rule two (P2-021): the capsule is wider than Haru, so no squeeze gap takes her while she carries
// it. Page-side: the body of an async function. The scenario starts M04 at its arcade checkpoint (cp_arcade: the rat at the
// ramen noren with the capsule in its mouth). Rules (VERIFY.md autopilot): input only through window.__nezumi.debug.input;
// the script reads state and events. No respawn, no teleports.
//   The rat walks across the arcade to the vending row (before the officer's first lap) and pushes into the 9 cm slot under
//   the first vending machine, the tight gap on the way along the row: the squeeze is refused (`player:blocked` squeeze
//   bulky, the mission event capsule_too_big), the rat never enters squeeze mode nor the pocket, and Ginko's "It will not fit.
//   Find another way around." plays (dialogue:line M04_120). Back at the noren doorway (still, out of the lane) while it waits
//   for the line. Shot m04_capsule_tight (at the slot, refused).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const CAPSULE = 'm04_capsule_prop';
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const ctx = () => `rat ${JSON.stringify(pos().map((n) => +n.toFixed(3)))} ${player().mode} carrying ${player().carrying}`;
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const goto = async (x, z, tol = 0.06, simSec = 20) => {
  await until(`the rat at (${x}, ${z})`, () => {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol) return true;
    move(x - p[0], z - p[2]);
    return false;
  }, simSec);
  D.input('move', [0, 0]);
};

try {
  D.timeScale(SCALE);
  const m0 = M();
  if (m0.id !== 'M04' || m0.checkpoint !== 'cp_arcade') return fail(`not M04 at cp_arcade: ${m0.id} ${m0.checkpoint}`);
  await until('the capsule in the mouth', () => player().carrying === CAPSULE, 5);
  // The slot under the first vending machine (shotengai layout VENDING_GAPS[0]): its outer mouth faces the arcade.
  const slot = { x: 4.72, outer: 3.09, inner: 3.37 };
  await goto(slot.x, 2.7, 0.05, 20);
  await S.waitSim(0.3);
  const e0 = D.events().length;
  // Push straight into the slot for 2 s of sim (a player trying to duck under the machine).
  const t0 = S.clock().t;
  let maxZ = -9;
  const modes = new Set();
  await until('2 s of pushing into the slot', () => {
    const p = pos();
    maxZ = Math.max(maxZ, p[2]);
    modes.add(player().mode);
    move(slot.x - p[0], 1);
    return S.clock().t - t0 >= 2;
  }, 6);
  D.input('move', [0, 0]);
  const ev = D.events().slice(e0);
  const blocked = ev.find((e) => e.type === 'player:blocked' && e.data.verb === 'squeeze');
  const tooBig = ev.find((e) => e.type === 'capsule_too_big');
  note(`pushed into the slot: blocked ${JSON.stringify(blocked?.data ?? null)}, capsule_too_big ${!!tooBig}, modes ${[...modes].join(',')}, deepest z ${maxZ.toFixed(3)} (outer mouth ${slot.outer}), ${ctx()}`);
  await S.shot('m04_capsule_tight');
  if (!blocked || blocked.data.reason !== 'bulky') return fail('no squeeze refused (player:blocked squeeze bulky) at the vending slot');
  if (!tooBig) return fail('no capsule_too_big mission event');
  if (modes.has('squeeze')) return fail('the rat entered squeeze mode with the capsule');
  if (maxZ > slot.outer + 0.02) return fail(`the rat got into the slot (z ${maxZ.toFixed(3)} past the mouth at ${slot.outer})`);
  if (player().carrying !== CAPSULE) return fail('the capsule left the mouth');
  // Out of the lane to the noren doorway (still) while Ginko gets to the line.
  await goto(6.0, -3.6, 0.1, 25);
  const line = await until("Ginko's M04_120", () => D.events().slice(e0).find((e) => e.type === 'dialogue:line' && e.data.line === 'M04_120'), 40);
  note(`line ${line.data.line}: ${line.data.text}`);
  return { ok: true, log, refused: blocked.data };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
}
