// P7-173 and P6-080: a step's marker ring is where the step is done, and M27's way back from the sill is a plain walk.
// Case from window.__ringCase:
//   m20  SHOT script (cameraPlace puts the rat, like m02_markers): M20 fresh, step 1 "Go to the staff room at the back". The
//        goal ring must sit just inside the staff door on the corridor floor (anchor m20_staff_in, Anmol 2026-11-10: the ring was
//        on the hall side and standing in it did nothing). The rat is put in the middle of the ring, standing still: the ambush
//        must start and step 1 must complete there (within the ambush lines' 12 s cap). Shot ring_m20_staff.
//   m27  M27 from cp_window (on Mori's sill after the reveal, the leave step current). The plank lies from the window unit to the
//        sill; the marker is on its foot on the unit. Shot ring_m27_sill: the player's own camera on the sill, turned by the
//        mission's camera hint to look back toward the window unit (P7-179: yaw within 0.2 of -0.8), the plank in view. Then by input only (move and sneak, never jump): along the plank onto the
//        window unit (never in the air on the way), off its south end onto roof D: the leave step done. Shots
//        ring_m27_plank (half way along it) and ring_m27_unit.
// Timing: lockstep, every wait a game condition with a timeout in sim seconds; shots hold the sim.
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__ringCase || 'm20';
const log = [];
const summary = {};
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason: `${reason} | ${log.slice(-6).join(' / ')}`, log, summary });
const M = () => D.mission('state');
const ui = () => D.ui('state');
const anchor = (name) => D.region('anchorPos', { name });
const fmt = (p) => (p ? JSON.stringify(p.map((n) => +n.toFixed(3))) : 'null');
const raised = (type) => D.events().some((e) => e.type === 'mission:event' && e.data && e.data.type === type);
const ring = () => {
  const r = ui().hud.goalRingWorld;
  return r && r.visible ? r : null;
};

async function started(id, cp) {
  await D.startMission(id, cp === undefined ? {} : { checkpoint: cp });
  await S.until(`${id} running`, () => M().status === 'running', 30, { paused: true, wallMs: 60000 });
  await S.until('the loading screen gone', () => !ui().loading.visible, 10, { paused: true, wallMs: 20000 });
  await S.until('the rat on its feet', () => D.state().player && D.state().player.grounded === true, 10);
}

/** Walks toward (x, z) by camera relative input (sneaking when `sneak`) until `done()` or `sec` sim seconds. */
async function walkUntil(x, z, done, sec, sneak, watch) {
  const t0 = S.clock().t;
  D.input('sneak', !!sneak);
  try {
    while (!done()) {
      if (S.clock().t - t0 > sec) throw new Error(`walk toward (${x}, ${z}) not done in ${sec} s (rat at ${fmt(D.state().player.pos)}, mode ${D.state().player.mode})`);
      if (watch) watch();
      const p = D.state().player.pos;
      const dx = x - p[0];
      const dz = z - p[2];
      const len = Math.hypot(dx, dz) || 1;
      const yaw = D.region('cameraYaw');
      const fwd = [Math.sin(yaw), Math.cos(yaw)];
      const right = [-Math.cos(yaw), Math.sin(yaw)];
      D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
      await S.frames(1);
    }
  } finally {
    D.input('move', [0, 0]);
    D.input('sneak', false);
  }
}

try {
  D.ui('setting', { path: 'access.objectiveMarker', value: true });
  if (C === 'm20') {
    await started('M20');
    await S.until('step 1 current', () => M().objective && M().objective.id === 'm20_staff', 10);
    const want = anchor('m20_staff_in');
    await S.until('the goal ring drawn', () => !!ring(), 5).catch(() => null);
    const r = ring();
    note(`step 1 ring ${r ? fmt(r.pos) : 'none'} r ${r ? r.radius : '-'}, anchor m20_staff_in ${fmt(want)}`);
    if (!r || !want) return fail(`no ring (${!!r}) or no anchor m20_staff_in (${!!want})`);
    if (Math.hypot(r.pos[0] - want[0], r.pos[2] - want[2]) > 0.05) return fail(`the ring is at ${fmt(r.pos)}, not on m20_staff_in ${fmt(want)}`);
    summary.ring = r.pos;
    // Put the rat in the middle of the ring, facing north up the corridor, and let it stand.
    D.region('cameraPlace', { feet: [r.pos[0], 0, r.pos[2]], yaw: 0, pitch: -0.25, camYaw: -0.6 });
    await S.frames(4);
    await S.until('the ambush (standing in the ring)', () => raised('ambush'), 3);
    note(`ambush at ${fmt(D.state().player.pos)}`);
    await S.waitSim(0.4);
    await S.shot('ring_m20_staff');
    await S.until('step 1 complete', () => M().done.includes('m20_staff'), 14);
    note(`step 1 done; objective now ${M().objective && M().objective.id}`);
    summary.done = M().done;
  } else if (C === 'm27') {
    await started('M27', 4);
    await S.until('the leave step current', () => M().objective && M().objective.id === 'm27_leave', 10);
    await S.waitSim(1.2);
    const p0 = D.state().player.pos;
    const r = ring();
    note(`on the sill ${fmt(p0)}, ring ${r ? fmt(r.pos) : 'none'}, hint "${ui().hud && ui().hud.tracker ? ui().hud.tracker.hint : ''}"`);
    // The marker on the plank's foot on the window unit (west of the sill, up at the unit's top).
    if (!r || r.pos[0] > 36.8 || r.pos[0] < 36.2 || Math.abs(r.pos[1] - 1.18) > 0.05) return fail(`the ring is not on the plank's foot: ${r ? fmt(r.pos) : 'none'}`);
    // P7-179: the sill's camera hint: the view looks back toward the window unit (yaw about -0.8, north west: the plank and its foot's ring in frame),
    // not along the wall (about 0 or PI); the plank landed with Denki's line.
    await S.until('the camera turned to the way out', () => Math.abs(D.region('cameraYaw') + 0.8) < 0.2, 3).catch(() => null);
    const camYaw = D.region('cameraYaw');
    note(`sill camera yaw ${camYaw.toFixed(3)}`);
    summary.sillYaw = +camYaw.toFixed(3);
    if (Math.abs(camYaw + 0.8) > 0.2) return fail(`the sill camera does not face the way out: yaw ${camYaw.toFixed(3)} (want about -0.8)`);
    if (!raised('plank_across')) return fail('no plank_across (the plank never landed)');
    await S.shot('ring_m27_sill_line');
    // Once Denki's line is off screen (the subtitle tilt gone) the view the player has on the sill.
    await S.until("Denki's line off screen", () => !document.querySelector('.subtitle-box:not([hidden])'), 6).catch(() => null);
    await S.waitSim(0.6);
    if (Math.abs(D.region('cameraYaw') + 0.8) > 0.2) return fail(`the sill camera turned away from the way out: yaw ${D.region('cameraYaw').toFixed(3)}`);
    await S.shot('ring_m27_sill');
    let air = null;
    const watch = () => {
      const pl = D.state().player;
      if (!air && pl.mode !== 'ground' && pl.pos[0] > 36.3) air = `${pl.mode} at ${fmt(pl.pos)}`;
    };
    const t0 = S.clock().t;
    const jumpCount = () => D.events().filter((e) => e.type === 'noise:emit' && e.data && e.data.kind === 'jump' && e.t >= t0).length;
    // Along the plank, sneaking, to its middle (a shot), then on onto the window unit's top past the plank's foot.
    await walkUntil(37.3, 13.03, () => D.state().player.pos[0] < 37.3, 10, true, watch);
    await S.shot('ring_m27_plank');
    await walkUntil(36.35, 13.05, () => D.state().player.pos[0] < 36.45, 10, true, watch);
    const onUnit = D.state().player.pos;
    note(`on the window unit ${fmt(onUnit)}`);
    if (air) return fail(`off the ground on the way back over the plank: ${air}`);
    if (Math.abs(onUnit[1] - 1.18) > 0.06) return fail(`not on the window unit's top: ${fmt(onUnit)}`);
    await S.waitSim(0.5);
    await S.shot('ring_m27_unit');
    // Off the unit's south end onto roof D (behind it, out of the window's view): the leave step is done.
    await walkUntil(36.4, 12.15, () => M().done.includes('m27_leave'), 12, true);
    const jumps = jumpCount();
    note(`leave done at ${fmt(D.state().player.pos)}; jumps ${jumps}`);
    if (jumps > 0) return fail(`${jumps} jumps on the way back`);
    summary.done = M().done;
  } else {
    return fail(`unknown case ${C}`);
  }
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
