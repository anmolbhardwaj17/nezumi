// M02 scrap markers (P5-037, Anmol 2026-10-29: "in kitchen top we have to pick something from there, that marker is wrong").
// SHOT script (cameraPlace puts the rat, like the kitchen views): M02 from its first checkpoint (the scraps beat). For each scrap
// the rat stands where that scrap is the nearest and the HUD marker must sit on it at its own height: the chashu end on the range's
// back shelf (1.27 m up) seen from counter A (the kitchen top), the cheese rind and the noodle clump on the tile. Then the noodle
// clump is picked up (an interact press) and the marker must move to the floor drain while it is carried. Checks:
// mission('state').target is the scrap (within 3 cm, height included) or the drain, the HUD marker is on screen (not at the edge)
// and the goal ring lies under the target at its height (on the back shelf for the chashu, on the tile for the others). Shots m02_marker_chashu, m02_marker_rind, m02_marker_noodle,
// m02_marker_drain. Timing: lockstep, every wait a game condition with a timeout in sim seconds; shots hold the sim.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const anchor = (name) => D.region('anchorPos', { name });
const near3 = (a, b, tol) => !!a && !!b && Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= tol;
const fmt = (p) => (p ? JSON.stringify(p.map((n) => +n.toFixed(3))) : 'null');

/** The HUD marker is on screen (not at the edge) and the goal ring lies under the target at its height (on the shelf, on the tile). */
const markerCheck = (target) => {
  const h = ui().hud;
  if (!h.marker) return { ok: false, why: `marker hidden (faded ${h.markerFaded})` };
  if (h.markerEdge) return { ok: false, why: `marker at the screen edge (${h.markerAt})` };
  const ring = h.goalRingWorld;
  const rp = ring && ring.visible ? ring.pos : null;
  const ringOk = !!rp && Math.hypot(rp[0] - target[0], rp[2] - target[2]) < 0.05 && Math.abs(rp[1] - target[1]) < 0.1;
  return { ok: ringOk, why: `marker on screen at ${h.markerAt}, ring ${rp ? fmt(rp) : 'none'} r ${ring ? ring.radius : '-'}` };
};

/** Puts the rat at `feet` facing `yaw`, lets a few frames run and checks the marker is on `want`. */
const standAndCheck = async (label, feet, yaw, pitch, want, camYaw = yaw) => {
  D.region('cameraPlace', { feet, yaw, pitch, camYaw });
  await S.frames(4);
  await S.until(`${label}: the marker on its target`, () => near3(ms().target, want, 0.03), 3).catch(() => null);
  const t = ms().target;
  note(`${label}: rat ${fmt(D.state().player.pos)}, target ${fmt(t)}, want ${fmt(want)}`);
  if (!near3(t, want, 0.03)) return `${label}: the marker points at ${fmt(t)}, not ${fmt(want)}`;
  // Let the spring arm and the marker's screen easing settle on the new spot before judging it.
  await S.waitSim(0.3);
  await S.shot(`m02_marker_${label}`);
  const m = markerCheck(want);
  note(`${label}: ${m.why}, camera ${JSON.stringify((D.region('cameraInfo') || {}).pos)}`);
  if (!m.ok) return `${label}: ${m.why}`;
  return null;
};

try {
  D.ui('setting', { path: 'access.objectiveMarker', value: true });
  if (D.state().region !== 'ramen_kitchen') return fail(`region ${D.state().region}`);
  await S.until('the scraps objective', () => ms().objective?.id === 'm02_scraps', 10);
  // Slow the sim: the rat is put in front of the cook's range for a moment; the stills hold the sim anyway.
  D.timeScale(0.25);
  const chashu = anchor('scrap_chashu');
  const rind = anchor('scrap_rind');
  const noodle = anchor('scrap_noodle');
  const drain = anchor('floor_drain');
  if (!chashu || !rind || !noodle || !drain) return fail('missing anchors');
  if (chashu[1] < 1.2) return fail(`the chashu anchor is not up on the back shelf: ${fmt(chashu)}`);
  // 1. The kitchen top (P2-067 route 1): on the spice shelf's low board at its east end, where the hop onto the back shelf starts,
  // facing east along the shelf to the chashu end (north of the stock pots); the camera behind and south west, out over counter A.
  const top = [-0.42, 1.2, -1.94];
  let bad = await standAndCheck('chashu', top, Math.PI / 2, 0.15, chashu, Math.PI / 2 + 0.3);
  if (bad) return fail(bad);
  // 2. The cheese rind, from the tile east of it along the south wall (the camera behind the rat has the open tile, not the
  // island), turned a little so the rat does not stand in front of the scrap on screen.
  bad = await standAndCheck('rind', [0.05, 0, 1.68], -Math.PI / 2, 0.2, rind, -Math.PI / 2 + 0.45);
  if (bad) return fail(bad);
  // 3. The noodle clump, from the east (it is nearer than the rind by more than the marker's 0.3 m hold).
  bad = await standAndCheck('noodle', [0.9, 0, 1.12], -Math.PI / 2, 0.05, noodle);
  if (bad) return fail(bad);
  // 4. Pick the noodle clump up (a step in front of it, facing it) and the marker moves to the drain.
  D.region('cameraPlace', { feet: [noodle[0] + 0.1, 0, noodle[2]], yaw: -Math.PI / 2, pitch: 0.25 });
  D.timeScale(1);
  await S.frames(4);
  await S.until('the Pick up prompt', () => /pick up/i.test(ui().hud.prompt || ''), 3).catch(() => null);
  await S.press('interact', 3);
  await S.until('the noodle clump in the mouth', () => D.state().player?.carrying === 'scrap_noodle', 3).catch(() => null);
  if (D.state().player?.carrying !== 'scrap_noodle') return fail(`no pick up: carrying ${D.state().player?.carrying}, prompt ${ui().hud.prompt}`);
  D.timeScale(0.25);
  // From south east of the drain, facing it.
  const from = [-0.45, 0, 1.2];
  bad = await standAndCheck('drain', from, Math.atan2(drain[0] - from[0], drain[2] - from[2]), 0.08, [drain[0], 0, drain[2]]);
  if (bad) return fail(bad);
  if (ms().status !== 'running') return fail(`mission ${ms().status}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('interact', false);
  D.timeScale(1);
}
