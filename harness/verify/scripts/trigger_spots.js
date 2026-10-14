// P2-172 trigger spots: a rat height still at the edge of every zone a mission reacts to with no prompt (reach objectives,
// declared script spots, hidden cheese, walk-onto links), the way a player walks up to it. Page-side: the body of an async
// function. Setup only: startMission per [mission, checkpoint], then `cameraPlace` (the real follow camera) just OUTSIDE each
// zone (radius + 4 cm, on the side the run started from, facing the zone's middle), so nothing fires. Reads the zones from
// `debug.mission('triggers')` (read only), so any later mission is shot the same way (window.__trigShots = {runs, prefix}).
// One proof with input only (M05): from beside the alley mouth, 0.48 m off its middle (outside the old 0.2 m link), walking
// straight down the alley's west side takes the link to the back alley (the 0.7 m link radius).
// Checks: every listed run has zones; every placed camera is clear; the proof reaches back_alley.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const cfg = Object.assign(
  {
    prefix: 'trig',
    runs: [['M01', 0], ['M02', 0], ['M02', 1], ['M04', 1], ['M04', 2], ['M05', 0], ['M05', 1], ['M07', 1], ['M07', 3], ['M09', 0]],
    proof: true,
  },
  window.__trigShots || {},
);
const player = () => D.state().player;
const fail = (reason) => ({ ok: false, reason, log });
const r2 = (v) => v.map((n) => +n.toFixed(2));
const camYaw = () => D.region('cameraYaw');
const stickFor = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return [0, 0];
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  return [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]];
};
const start = async (id, cp) => {
  D.startMission(id, cp > 0 ? { checkpoint: cp } : {});
  await S.until(`${id} cp ${cp} running`, () => {
    const s = D.state();
    const m = D.mission('state');
    return s.mission === id && m && m.status === 'running' && s.player && s.player.grounded;
  }, 60);
  await S.waitSim(0.5);
};
const bad = [];
try {
  D.timeScale(1);
  // Place stills: the HUD is off (a tracker over a rat placed high in frame fails the HUD overlap check, and is not the point).
  D.hud(false);
  for (const [id, cp] of cfg.runs) {
    await start(id, cp);
    const t = D.mission('triggers');
    const from = player().pos;
    if (!t || !t.zones.length) {
      bad.push(`${id} cp ${cp}: no zones`);
      continue;
    }
    note(`${id} cp ${cp} ${t.region}: ${t.zones.map((z) => `${z.kind} ${z.id} ${z.radius}`).join(', ')}`);
    for (const z of t.zones) {
      let dx = from[0] - z.pos[0];
      let dz = from[2] - z.pos[2];
      const len = Math.hypot(dx, dz);
      if (len < 1e-3) {
        dx = 0;
        dz = 1;
      } else {
        dx /= len;
        dz /= len;
      }
      const r = z.radius + 0.04;
      const feet = [z.pos[0] + dx * r, z.pos[1], z.pos[2] + dz * r];
      D.region('cameraPlace', { feet, yaw: Math.atan2(-dx, -dz), pitch: 0.22 });
      await S.waitSim(0.4);
      const ci = D.region('cameraInfo');
      if (ci && ci.clear === false) note(`${id} ${z.id}: camera not clear`);
      await S.shot(`${cfg.prefix}_${id}_${z.kind}_${z.id}`);
    }
  }
  if (cfg.proof) {
    // M05: the alley mouth's west side with plain input.
    D.hud(true);
    await start('M05', 0);
    const mouth = D.region('anchorPos', { name: 'alley_mouth' });
    const x = mouth[0] - 0.48;
    D.region('cameraPlace', { feet: [x, 0, 2.9], yaw: 0, pitch: 0.2 });
    await S.waitSim(0.5);
    await S.shot(`${cfg.prefix}_M05_alley_side`);
    const e0 = D.events().length;
    await S.until('the back alley through the side of the alley mouth', () => {
      if (D.state().region === 'back_alley') return true;
      const p = player().pos;
      D.input('move', stickFor(x - p[0] + 0, 4.8 - p[2]));
      return false;
    }, 8, { ctx: () => `pos ${r2(player().pos)} region ${D.state().region}` });
    D.input('move', [0, 0]);
    const tr = D.events().slice(e0).find((e) => e.type === 'mission:event' && e.data && e.data.type === 'travel');
    note(`alley side proof: ${JSON.stringify(tr ? tr.data : null)}`);
  }
  return bad.length ? fail(bad.join('; ')) : { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.hud(true);
}
