// M02 hide beat under the fridge (P5-037: the suggested spot still works). Rules (VERIFY.md autopilot): the rat is driven ONLY
// through debug.input; the script reads state, events and region('aiState'). No teleports, no AI edits.
//   M02 from its second checkpoint (on the floor drain, two scraps in, the lid beat active). While the cook faces the fridge at
//   the east end of his lane the rat waits behind the island; when he walks back west it walks across the room to the fridge,
//   squeezes into the pocket under it and presses Hide (player.hidden). The lid falls, the cook searches (the fridge front among
//   his spots, within 1.5 m of the pocket) and gives up: the hide beat ends with the rat still tucked in, no alert, no catch.
//   Shots m02_fridge_hidden (tucked in, the cook searching) and m02_fridge_done (the next objective).
// Timing: lockstep; the script steers once per render frame and every wait is a game condition with a timeout in sim seconds.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const player = () => D.state().player;
const pos = () => player().pos;
const ms = () => D.mission('state');
const ui = () => D.ui('state');
const guard = () => {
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
const cookCtx = () => {
  const g = guard();
  return `rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}, hidden ${player().hidden}, mode ${player().mode}, cook ${g ? `${g.state} ${g.legs} sees ${g.sees} meter ${(+g.meter).toFixed(2)} at ${JSON.stringify(g.pos.map((n) => +n.toFixed(2)))}` : 'none'}, objective ${ms().objective?.id}`;
};
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx: cookCtx, ...o });
/** Walks to a floor point (x, z), steering every frame; stops within `tol`. */
const walkTo = async (x, z, tol = 0.06, simSec = 20) => {
  await until(`the rat at (${x}, ${z})`, () => {
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    if (Math.hypot(dx, dz) <= tol) {
      move(0, 0);
      return true;
    }
    move(dx, dz);
    return false;
  }, simSec);
  D.input('move', [0, 0]);
};

let watch = null;
try {
  D.ui('setting', { path: 'access.colorblind', value: false });
  if (D.state().region !== 'ramen_kitchen') return fail(`region ${D.state().region}`);
  if (ms().objective?.id !== 'm02_lid') return fail(`objective ${ms().objective?.id}, not m02_lid`);
  const t0 = S.clock().t;
  const seen = { alert: false, maxMeter: 0, nearWhileHidden: 99 };
  watch = setInterval(() => {
    const g = guard();
    const p = player();
    if (!g || !p) return;
    if (g.state === 'alert') seen.alert = true;
    seen.maxMeter = Math.max(seen.maxMeter, +g.meter || 0);
    if (p.hidden && g.state === 'search') seen.nearWhileHidden = Math.min(seen.nearWhileHidden, Math.hypot(g.pos[0] - 2.08, g.pos[2] + 1.05));
  }, 16);
  // ---- Behind the island (south of it) while he looks toward the fridge from the east end of his lane.
  D.input('sneak', true);
  await walkTo(-1.0, 1.15, 0.08);
  await walkTo(0.25, 1.15, 0.08);
  D.input('sneak', false);
  // ---- When he walks back west (his back to the east half), across to the fridge: the east lane clear of the rack's posts.
  D.timeScale(2);
  await until('the cook walking west', () => {
    const g = guard();
    return !!g && g.legs === 'walk' && g.pos[0] < 0.2 && g.state === 'patrol';
  }, 60);
  D.timeScale(1);
  note(`go: ${cookCtx()}`);
  await walkTo(1.0, 1.15, 0.1);
  await walkTo(1.95, 1.0, 0.1);
  await walkTo(1.95, -0.6, 0.1);
  await walkTo(1.75, -1.05, 0.06);
  // Into the slot (east), then on into the pocket past its inner mouth (x 2.08).
  D.input('sneak', true);
  await until('in the pocket', () => {
    move(1, 0);
    return pos()[0] > 2.12;
  }, 12);
  D.input('move', [0, 0]);
  D.input('sneak', false);
  note(`in the pocket: ${cookCtx()}`);
  // Hide: the prompt may be held back while a line plays; press until tucked in.
  await until('tucked in under the fridge', () => {
    if (player().hidden) return true;
    if (Math.round(S.clock().t * 4) % 3 === 0) D.input('interact', true);
    else D.input('interact', false);
    return false;
  }, 12);
  D.input('interact', false);
  note(`hidden: spot ${player().hideSpot}, ${cookCtx()}`);
  // ---- The lid, the search, the end.
  D.timeScale(3);
  await until('the clang (the hide objective)', () => ms().objective?.id === 'm02_hide' || ms().done.includes('m02_hide'), 60);
  await until('the cook searching', () => guard()?.state === 'search' || ms().done.includes('m02_hide'), 30);
  await until('the cook searching near the pocket', () => seen.nearWhileHidden < 1.5 || ms().done.includes('m02_hide'), 40);
  D.timeScale(1);
  await S.shot('m02_fridge_hidden');
  D.timeScale(3);
  await until('the hide beat done', () => ms().done.includes('m02_hide') || ms().status !== 'running', 90);
  D.timeScale(1);
  const m1 = ms();
  note(`after: status ${m1.status}, objective ${m1.objective?.id}, caught ${m1.timesCaught}, ${cookCtx()}, watch ${JSON.stringify(seen)}`);
  if (m1.status !== 'running') return fail(`mission ${m1.status}`);
  if (!m1.done.includes('m02_hide')) return fail('the hide beat did not end');
  if (m1.objective?.id !== 'm02_last') return fail(`objective after the hide beat is ${m1.objective?.id}`);
  if (!player().hidden || player().hideSpot !== 'hide_fridge') return fail(`not tucked in under the fridge at the end (hidden ${player().hidden}, spot ${player().hideSpot})`);
  if (seen.alert) return fail('the cook went alert');
  if (m1.timesCaught !== 0) return fail(`caught ${m1.timesCaught} times`);
  if (!(seen.nearWhileHidden < 1.5)) return fail(`the cook never searched within 1.5 m of the pocket while the rat hid (closest ${seen.nearWhileHidden})`);
  const gaveUp = D.events().find((e) => e.type === 'ai:state' && e.data?.id === 'cook' && e.data?.from === 'search' && e.data?.to === 'return' && e.t > t0);
  if (!gaveUp) return fail('no search>return event');
  await S.shot('m02_fridge_done');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  if (watch) clearInterval(watch);
  D.input('move', [0, 0]);
  D.input('sneak', false);
  D.input('interact', false);
  D.timeScale(1);
}
