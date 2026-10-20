// human_staff_patrol (P3-011). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY
// through window.__nezumi.debug.input (move, jump); the script reads state, events, region('aiState'), region('balls') and
// region('playerInfo'). Debug cameras are placed only for stills, then handed back to the follow camera.
// Region stealth_lab_staff: the pachinko roar over the room, the ball box on its step in the west, the rat north of it in the
// dark. Pachinko staff walk a loop round the table (nw, ne, se, sw, 1 s at each); the bagman counts money at the table's north
// side; a customer walks in from the south east and sits on his stool.
//   A  the staff walks his loop: he passes all four posts in loop order (nw, ne, se, sw) and comes round again.
//   B  the bagman sits counting (seated, counting pose, eyes down) and glances up now and then (ai:glance); the customer
//      walks to his stool and sits, an ambient walker (no HUD eye, his meter never moves). Stills: an overview, the bagman
//      counting from the table top (rat height), the customer from the floor.
//   C  when the staff reaches his south west post the rat pushes the box off the step: it spills, the staff is called
//      (heard, masking ignored), turns to the spill and sweeps it (the broom in his left hand, the tray in his right), then
//      walks his loop again. A rat height still of him sweeping.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const REGION = 'stealth_lab_staff';
const LOOP = [['nw', -1.2, 1.75], ['ne', 1.05, 1.75], ['se', 1.05, -1.05], ['sw', -0.5, -1.05]];
const STOOL = [2.5, 0.05];
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const ai = (id) => {
  const g = D.region('aiState', { id });
  return Array.isArray(g) ? g[0] : undefined;
};
const box = () => (D.region('playerInfo').props || []).find((p) => p.id === 'ball_box');
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t) => D.events().filter((e) => e.t > t);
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
const why = () => {
  const g = ai('staff');
  return `rat ${JSON.stringify(pos().map(r2))}, staff ${g ? `${g.state} meter ${g.meter} at ${JSON.stringify(g.pos.map(r2))}` : 'none'}`;
};
const until = (what, fn, simSec = 30) => S.until(what, fn, simSec, { ctx: why });
const clean = (on) => {
  D.ui('setting', { path: 'access.subtitles', value: !on });
  D.region('aiCones', { on: !on });
};
const still = async (name, pose) => {
  stop();
  const yaw0 = camYaw();
  clean(true);
  D.setCamera(pose);
  await S.frames(2);
  await S.shot(name);
  clean(false);
  D.region('cameraPlace', { yaw: yaw0 });
  await S.frames(2);
};
/** Steers to (x, z) every frame (camera relative, as a player would). */
const goto = async (x, z, tol = 0.1) => {
  const t0 = S.clock().t;
  for (;;) {
    const p = pos();
    if (Math.hypot(x - p[0], z - p[2]) <= tol) break;
    if (S.clock().t - t0 > 15) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(p.map(r2))}`);
    move(x - p[0], z - p[2]);
    watch();
    await S.frames(1);
  }
  stop();
};
/** The loop post the staff stands on now (within 0.15 m), or null. */
const postOf = (p) => {
  for (const [id, x, z] of LOOP) if (Math.hypot(p[0] - x, p[2] - z) < 0.15) return id;
  return null;
};
const visits = [];
let staffMax = 0;
const watch = () => {
  const g = ai('staff');
  if (!g) return;
  staffMax = Math.max(staffMax, g.meter);
  const at = postOf(g.pos);
  if (at && visits[visits.length - 1] !== at) visits.push(at);
};
const wait = async (what, fn, simSec) => {
  const t0 = S.clock().t;
  while (!fn()) {
    if (S.clock().t - t0 > simSec) throw new Error(`timed out waiting for ${what} (${why()}; visits ${visits.join(',')})`);
    watch();
    await S.frames(1);
  }
};
const inLoopOrder = (seq) => {
  const order = LOOP.map((l) => l[0]).join('');
  const s = seq.join('');
  return (order + order).includes(s);
};

try {
  D.ui('setting', { path: 'access.colorblind', value: false });
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== REGION) return fail(`region is ${D.state().region}, not ${REGION}`);
  for (const id of ['staff', 'bagman', 'customer']) if (!ai(id)) return fail(`no ${id} in the lab`);
  const e0 = mark();
  D.hud(false);

  // ---- A. The loop: all four posts in loop order, and round again to the first post seen.
  await wait('the staff round his loop', () => visits.length >= 5, 50);
  const firstFive = visits.slice(0, 5);
  note(`staff posts in order: ${visits.join(' ')}; staff meter max ${staffMax}`);
  if (new Set(firstFive.slice(0, 4)).size !== 4 || firstFive[4] !== firstFive[0] || !inLoopOrder(firstFive.slice(0, 4))) return fail(`the staff did not walk his loop in order: ${visits.join(' ')}`);
  const lapEvents = since(e0).filter((e) => e.type === 'ai:state' && e.data.id === 'staff').map((e) => `${e.data.from}>${e.data.to}`);
  if (lapEvents.some((s) => /suspicious|investigate|alert/.test(s))) return fail(`the staff noticed something on his loop: ${lapEvents.join(' ')}`);

  // ---- B. The bagman counting and glancing; the customer seated, ambient.
  const bag = ai('bagman');
  const cus = ai('customer');
  const glances = since(e0).filter((e) => e.type === 'ai:glance' && e.data.id === 'bagman').map((e) => `${e.data.up ? 'up' : 'down'}#${e.data.window}@${r2(e.t)}`);
  note(`bagman seated ${bag.seated} counting ${JSON.stringify(bag.counting)} glances ${glances.join(' ')}; customer seated ${cus.seated} ambient ${cus.ambient} meter ${cus.meter} at ${JSON.stringify(cus.pos.map(r2))}`);
  if (!bag.seated || !bag.counting) return fail(`the bagman is not seated counting: ${JSON.stringify(bag)}`);
  if (glances.filter((g) => g.startsWith('up')).length < 1) return fail('the bagman never glanced up');
  if (!cus.ambient || !cus.seated || cus.meter !== 0 || Math.hypot(cus.pos[0] - STOOL[0], cus.pos[2] - STOOL[1]) > 0.08) return fail(`the customer is not seated on his stool: ${JSON.stringify(cus)}`);
  const eyes = (D.ui('state')?.hud?.eyes || []).map((e) => e.id);
  if (eyes.includes('customer')) return fail(`the customer has a HUD eye: ${eyes.join(',')}`);
  await still('staff_patrol_overview', { pos: [-2.6, 3.4, -2.8], target: [0.4, 0, 0.4] });
  // The bagman from the table top (where the rat stands by the cigarette box), counting with his eyes on the cash.
  await wait('the bagman counting (eyes down)', () => ai('bagman').counting && ai('bagman').counting.eyesDown, 10);
  await still('staff_patrol_bagman_counting_rat', { pos: [-0.12, 0.8, -0.02], target: [0.02, 1.12, 0.78] });
  await wait('the bagman glancing up', () => ai('bagman').counting && ai('bagman').counting.lift > 0.9, 12);
  await still('staff_patrol_bagman_glance_rat', { pos: [-0.12, 0.8, -0.02], target: [0.02, 1.12, 0.78] });
  await still('staff_patrol_customer_rat', { pos: [1.55, 0.12, -0.75], target: [2.45, 0.62, 0.05] });

  // ---- C. Knock the box over while the staff is at his south west post; he turns to the spill and sweeps it.
  await wait('the staff at his south west post', () => postOf(ai('staff').pos) === 'sw', 30);
  const eC = mark();
  move(0, -1);
  await until('the rat at the step', () => pos()[2] < 0.2, 6);
  await S.simPress('jump', 0.2);
  let spill = null;
  const tC = S.clock().t;
  while (S.clock().t - tC < 8 && !spill) {
    spill = since(eC).find((e) => e.type === 'world:balls' && e.data.phase === 'spill') || null;
    const bx = box();
    if (bx && bx.pos[2] < -0.655) stop();
    else move(0, -1);
    watch();
    await S.frames(1);
  }
  stop();
  if (!spill) return fail(`the box did not spill (box ${JSON.stringify(box())}, rat ${JSON.stringify(pos().map(r3))})`);
  await until('the staff called to the spill', () => since(eC).some((e) => e.type === 'ai:sweep' && e.data.id === 'staff' && e.data.phase === 'called'), 2);
  const called = since(eC).find((e) => e.type === 'ai:sweep' && e.data.id === 'staff' && e.data.phase === 'called');
  note(`spill ${spill.data.count} balls; called ${JSON.stringify(called.data)}`);
  // Back off the step to the north and wait in the dark north west corner while he comes (stealth_lab.ts LAB.ballHide).
  for (const [x, z] of [[-2.22, 0.15], [-2.6, 1.0], [-2.6, 2.1]]) await goto(x, z);
  await until('the staff sweeping', () => since(eC).some((e) => e.type === 'ai:sweep' && e.data.id === 'staff' && e.data.phase === 'sweep'), 12);
  await S.waitSim(0.8);
  const sw = ai('staff');
  const at = sw.chore ? sw.chore.at : spill.data.pos;
  // He faces the spill (turned a little right of it, so the broom in his left hand works on it).
  const bearing = Math.atan2(at[0] - sw.pos[0], at[2] - sw.pos[2]);
  const off = Math.atan2(Math.sin(bearing - sw.bodyYaw), Math.cos(bearing - sw.bodyYaw));
  note(`sweeping at ${JSON.stringify(sw.pos.map(r2))} body yaw ${r2(sw.bodyYaw)}, the spill ${r2(off)} rad off his heading; chore ${JSON.stringify(sw.chore)}`);
  if (!sw.chore || !sw.chore.sweeping || sw.chore.idle !== 'sweep') return fail(`the staff is not sweeping with the broom: ${JSON.stringify(sw.chore)}; staff events ${since(eC).filter((e) => (e.type === 'ai:sweep' || e.type === 'ai:state') && e.data.id === 'staff').map((e) => e.data.phase || `${e.data.from}>${e.data.to}:${e.data.reason}`).join(' ')}`);
  if (Math.abs(off) > 0.75) return fail(`the staff does not face the spill (${r2(off)} rad off)`);
  // From the floor west of the spill, looking east over the balls at him sweeping (the lit room behind him).
  await still('staff_patrol_sweep_rat', { pos: [at[0] - 0.25, 0.1, at[2] - 0.35], target: [sw.pos[0], 0.62, sw.pos[2]] });
  // Only staff sweep: the bagman stays at his desk (not his job), the customer on his stool.
  const helpers = since(eC).filter((e) => e.type === 'ai:sweep' && e.data.id !== 'staff' && e.data.phase === 'called').map((e) => e.data.id);
  if (helpers.length) return fail(`not staff, but called to sweep: ${helpers.join(',')}`);
  if (!ai('bagman').seated) return fail('the bagman left his desk');
  await until('the sweep done', () => since(eC).some((e) => e.type === 'ai:sweep' && e.data.id === 'staff' && (e.data.phase === 'done' || e.data.phase === 'abort')), 14);
  const done = since(eC).find((e) => e.type === 'ai:sweep' && e.data.id === 'staff' && (e.data.phase === 'done' || e.data.phase === 'abort'));
  if (done.data.phase !== 'done') return fail('the sweep was aborted');
  // Back on his loop: he reaches one of his posts again.
  const nBefore = visits.length;
  await wait('the staff back on his loop', () => visits.length > nBefore, 20);
  note(`sweep done; back on the loop at ${visits[visits.length - 1]} (posts ${visits.join(' ')}); bagman glances ${since(e0).filter((e) => e.type === 'ai:glance' && e.data.id === 'bagman' && e.data.up).length}`);
  D.hud(true);
} catch (e) {
  stop();
  return fail(`exception: ${e && e.message ? e.message : e}`);
}
return { ok: true, reason: null, log };
