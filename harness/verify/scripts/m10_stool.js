// M10 "Sakazuki" (P2-175): the jump onto the empty stool with plain inputs, and the spice shelf look up. Page-side: the body
// of an async function; lockstep. The scenario starts M10 at its second checkpoint (cp_salt: Haru on the tile in the shade of
// counter A, the cook on his stool at counter B on his cup and radio cycle).
// Part 1, input only: while the cook listens to the radio, the rat walks to 0.9 m west of the empty stool, then a person's
// jump: the stick held at the cushion's middle, jump pressed 0.3 m from it (the snout already at the cushion's rim; before
// P2-175 this went in under the cushion and down onto the tile) and held. The lip catch holds the rat at the rim, the ledge
// grab catches it, the hang pulls up with the stick held. Fails unless it ends standing on the cushion (0.47 m).
// Shots: m10_stool_run (the run up), m10_stool_air (rising at the rim), m10_stool_hang (hanging on the cushion's edge),
// m10_stool_up (standing on the cushion).
// Part 2 (a still, placed): the rat on the spice shelf's low board by the salt dish, the follow camera looking up north east
// at the range hood's underside over the ladle rail (m10_salt_lookup: its grease filters lit by its lamps, no flat black
// void over the tile wall).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const cook = () => {
  const g = D.region('aiState', { id: 'cook' });
  return Array.isArray(g) ? g[0] : undefined;
};
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const stop = () => D.input('move', [0, 0]);
const fmt = (p) => p.map((n) => n.toFixed(2)).join(',');
const ctx = () => {
  const g = cook();
  return `rat ${fmt(pos())} ${player().mode}, cook ${g ? `${g.state} seated ${g.seated} yaw ${g.bodyYaw.toFixed(2)}` : 'none'}`;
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
  D.input('sneak', false);
};
const SEAT = [0.92, -1.0]; // layout.ts M10_STOOL
const TOP = 0.47; // props.ts STOOL_TOP
const RADIO = Math.atan2(2.28 - 1.45, -0.15 + 0.93); // data.ts LOOK_RADIO
try {
  D.timeScale(1);
  const m0 = M();
  if (m0.id !== 'M10' || m0.checkpoint !== 'cp_salt') return fail(`not M10 at cp_salt: ${m0.id} ${m0.checkpoint}`);
  await until('the cook seated', () => cook() && cook().seated, 10);
  await until('the cook round at the radio', () => {
    const g = cook();
    return g && g.seated && Math.abs(wrap(g.bodyYaw - RADIO)) < 0.1;
  }, 30);
  // The run up start: 0.9 m west of the cushion's middle, on the tile.
  for (const [x, z] of [[-0.6, -0.55], [0.0, -0.75], [SEAT[0] - 0.9, SEAT[1]]]) await goto(x, z);
  await goto(SEAT[0] - 0.9, SEAT[1], { tol: 0.03 });
  note(`run up from ${ctx()}`);
  // Part 1: hold the stick at the cushion's middle (walk), press jump 0.3 m from it, hold it 0.35 s.
  let pressed = false;
  let pressT = null;
  let lastMode = '';
  let flew = false;
  let aim = [1, 0];
  let shotRun = false;
  let shotAir = false;
  let shotHang = false;
  let maxY = 0;
  const modes = [];
  for (let i = 0; i < 60 * 6; i++) {
    const p = pos();
    const m = player().mode;
    if (m !== lastMode) modes.push(`${m}@${fmt(p)}`);
    lastMode = m;
    if (m !== 'ground') flew = true;
    maxY = Math.max(maxY, p[1]);
    const gap = Math.hypot(SEAT[0] - p[0], SEAT[1] - p[2]);
    const up = m === 'ground' && player().grounded && p[1] > 0.3;
    if (up) break;
    // A person aims the stick at the cushion's middle on the run up and keeps it there.
    if (!pressed) aim = [SEAT[0] - p[0], SEAT[1] - p[2]];
    move(aim[0], aim[1]);
    if (!shotRun && gap < 0.55) {
      shotRun = true;
      await S.shot('m10_stool_run');
    }
    if (!pressed && gap <= 0.3) {
      pressed = true;
      note(`jump pressed at ${fmt(p)} (${gap.toFixed(2)} m from the middle)`);
      D.input('jump', true);
      pressT = S.clock().t;
    }
    if (pressT !== null && S.clock().t - pressT >= 0.35) D.input('jump', false);
    if (!shotAir && m === 'air' && p[1] > 0.22) {
      shotAir = true;
      await S.shot('m10_stool_air');
    }
    if (!shotHang && m === 'hang') {
      shotHang = true;
      await S.waitSim(0.05);
      await S.shot('m10_stool_hang');
    }
    if (flew && m === 'ground' && player().grounded && p[1] < 0.05) break;
    await S.frames(1);
  }
  stop();
  D.input('jump', false);
  await S.waitSim(0.5);
  const end = pos();
  note(`modes ${modes.join(' ')}; max ${maxY.toFixed(2)}; end ${ctx()}`);
  const onCushion = Math.abs(end[1] - TOP) < 0.03 && Math.hypot(end[0] - SEAT[0], end[2] - SEAT[1]) < 0.17;
  if (!onCushion) return fail(`the close take off did not get up onto the cushion: end ${fmt(end)} modes ${modes.join(' ')}`);
  if (!modes.some((m) => m.startsWith('hang'))) note('no hang: it landed on top');
  await S.shot('m10_stool_up');

  // Part 2: the spice shelf look up (a still).
  D.region('cameraPlace', { feet: [-0.6, 1.2, -1.94], yaw: Math.PI / 2 - 0.35, pitch: -0.2 });
  await S.waitSim(0.3);
  await S.shot('m10_salt_lookup');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
