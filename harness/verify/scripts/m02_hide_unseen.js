// M02 hide beat without the fridge (P5-037, Anmol 2026-10-29: "if i dont get caught i dont have to hide as well right but game
// doesnt allow to proceed until i hide there"). Rules (VERIFY.md autopilot): the rat is driven ONLY through debug.input; the
// script reads state, events and region('aiState'). No teleports, no AI edits.
//   M02 from its second checkpoint (on the floor drain, two scraps in, the lid beat active). The rat sneaks east of the bin and
//   tucks in behind it against the south wall (not a hide press: never `hidden`), then stands still. The lid falls, the cook
//   searches the lid, the drain, the fridge front and the range, gives up without seeing the rat, and the hide beat ends: the
//   objective moves on to the last scrap with no catch and no alert. Shots m02_unseen_search (the cook searching, the rat behind
//   the bin) and m02_unseen_done (the next objective on the tracker).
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
  return `rat ${JSON.stringify(pos().map((n) => +n.toFixed(2)))}, hidden ${player().hidden}, cook ${g ? `${g.state} sees ${g.sees} meter ${(+g.meter).toFixed(2)} at ${JSON.stringify(g.pos.map((n) => +n.toFixed(2)))}` : 'none'}, objective ${ms().objective?.id}`;
};
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx: cookCtx, ...o });
/** Walks (sneak held) to a floor point (x, z), steering every frame; stops within `tol`. */
const walkTo = async (x, z, tol = 0.05, simSec = 20) => {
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
  const m0 = ms();
  if (m0.objective?.id !== 'm02_lid') return fail(`objective ${m0.objective?.id}, not m02_lid`);
  const t0 = S.clock().t;
  // Watch every frame: never tucked in, the cook never alert, the mission never fails.
  const seen = { hidden: false, alert: false, maxMeter: 0, sees: 0 };
  watch = setInterval(() => {
    const p = player();
    const g = guard();
    if (p && p.hidden) seen.hidden = true;
    if (g && g.state === 'alert') seen.alert = true;
    if (g) seen.maxMeter = Math.max(seen.maxMeter, +g.meter || 0);
    if (g && g.sees) seen.sees++;
  }, 16);
  // ---- Behind the bin: the cook starts at the range facing the fridge for 9 s; sneak east of the bin (clear of the cheese rind
  // and the glue trap) and along the south wall into the gap behind it.
  D.input('sneak', true);
  await walkTo(-0.6, 1.2, 0.06);
  await walkTo(-0.6, 1.93, 0.05);
  await walkTo(-0.9, 1.93, 0.05);
  D.input('sneak', false);
  D.input('move', [0, 0]);
  note(`behind the bin: ${cookCtx()}`);
  // Turn the camera to look past the bin toward the drain and the range (a still view; the rat stands still).
  D.region('cameraAim', { yaw: Math.PI, pitch: 0.28, keep: true });
  // ---- The lid falls (the hide beat), he searches.
  D.timeScale(3);
  await until('the clang (the hide objective)', () => ms().objective?.id === 'm02_hide', 60);
  note(`clang: ${cookCtx()}`);
  await until('the cook searching', () => guard()?.state === 'search', 30);
  note(`search: ${cookCtx()}`);
  const tSearch = S.clock().t;
  // The still: a few seconds into his search (he is at the lid or on his way to the drain).
  await until('a few seconds of search', () => S.clock().t - tSearch >= 6 || guard()?.state !== 'search', 10);
  D.timeScale(1);
  await S.shot('m02_unseen_search');
  D.timeScale(3);
  // ---- He gives up; the beat ends with the rat where it is.
  await until('the hide beat done', () => ms().done.includes('m02_hide') || ms().status !== 'running', 90);
  D.timeScale(1);
  const m1 = ms();
  note(`after: status ${m1.status}, objective ${m1.objective?.id}, done ${JSON.stringify(m1.done)}, caught ${m1.timesCaught}, ${cookCtx()}`);
  if (m1.status !== 'running') return fail(`mission ${m1.status}`);
  if (!m1.done.includes('m02_hide')) return fail('the hide beat did not end');
  if (m1.objective?.id !== 'm02_last') return fail(`objective after the hide beat is ${m1.objective?.id}`);
  if (m1.timesCaught !== 0) return fail(`caught ${m1.timesCaught} times`);
  const gaveUp = D.events().find((e) => e.type === 'ai:state' && e.data?.id === 'cook' && e.data?.from === 'search' && e.data?.to === 'return' && e.t > t0);
  if (!gaveUp) return fail('no search>return event: the beat did not end on the cook giving up');
  const p1 = pos();
  if (Math.hypot(p1[0] + 0.9, p1[2] - 1.93) > 0.2) return fail(`the rat moved off its spot behind the bin: ${JSON.stringify(p1)}`);
  note(`watch: ${JSON.stringify(seen)}`);
  if (seen.hidden) return fail('the rat was tucked into a hide spot (the point is to stay unseen without one)');
  if (seen.alert) return fail('the cook went alert');
  // The tracker shows the next step.
  await until('the tracker on the last scrap', () => /last scrap/i.test(ui().hud.tracker?.text || ''), 6).catch(() => null);
  note(`tracker: ${JSON.stringify(ui().hud.tracker)}`);
  await S.shot('m02_unseen_done');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  if (watch) clearInterval(watch);
  D.input('move', [0, 0]);
  D.input('sneak', false);
  D.timeScale(1);
}
