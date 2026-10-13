// Shotengai floor noise (P2-019): a rat walking on the wet tile is heard at least twice as far as on the flattened cardboard
// laid in front of the vending row. Page-side: the body of an async function; the scenario runs in lockstep.
// The setup is one respawn; then the rat walks east at a steady walk (full stick, no sneak or sprint) from the tile onto the
// cardboard strip (x 4.35 to 6.0 at z 2.2 to 2.95) with input only. The player's step `noise:emit` events carry the radius
// and the surface under the feet.
// FAILS when there are fewer than 3 steady steps on either surface, or the mean tile step radius is under 2 times the mean
// cardboard one.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const player = () => D.state().player;
const pos = () => player().pos;
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const Z = 2.58;
try {
  await S.until('player on the ground', () => player() && player().grounded, 16);
  if (!D.respawn('start')) return { ok: false, reason: 'no start anchor', log };
  await S.waitSim(0.5);
  // Walk to the lane's start (x 1.8), then east along it at a steady walk.
  for (let i = 0; i < 1200 && Math.hypot(1.8 - pos()[0], Z - pos()[2]) > 0.06; i++) {
    move(1.8 - pos()[0], Z - pos()[2]);
    await S.frames(1);
  }
  const e0 = D.events().length;
  for (let i = 0; i < 2400 && pos()[0] < 5.85; i++) {
    move(1, (Z - pos()[2]) * 3);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  const steps = D.events()
    .slice(e0)
    .filter((e) => e.type === 'noise:emit' && e.data.kind === 'step')
    .map((e) => ({ x: e.data.pos[0], r: e.data.radius, s: e.data.surface }));
  // Steady steps only: tile after the rat is up to speed (x 2.9 to 4.3), cardboard clear of its west edge (x 4.5 on).
  const tile = steps.filter((s) => s.s === 'tile' && s.x > 2.9 && s.x < 4.3);
  const card = steps.filter((s) => s.s === 'cardboard' && s.x > 4.5);
  const mean = (a) => a.reduce((t, s) => t + s.r, 0) / Math.max(1, a.length);
  const ratio = mean(tile) / Math.max(1e-6, mean(card));
  log.push(`tile steps ${tile.map((s) => s.r.toFixed(2)).join(' ')} (mean ${mean(tile).toFixed(3)} m)`);
  log.push(`cardboard steps ${card.map((s) => s.r.toFixed(2)).join(' ')} (mean ${mean(card).toFixed(3)} m)`);
  log.push(`tile / cardboard ${ratio.toFixed(2)}`);
  if (tile.length < 3 || card.length < 3) return { ok: false, reason: `too few steady steps (tile ${tile.length}, cardboard ${card.length})`, log };
  if (ratio < 2) return { ok: false, reason: `wet tile is only ${ratio.toFixed(2)} times as loud as the cardboard (need 2)`, log };
  return { ok: true, log, tile: mean(tile), cardboard: mean(card), ratio };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  D.input('move', [0, 0]);
}
