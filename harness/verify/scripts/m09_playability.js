// P2-172: three M09 fixes from the P2-033 verifier, as a player meets them. Page-side: the body of an async function; lockstep.
// Setup only: startMission (fresh, cp_cover, cp_hidden) and, for the last stills, a fixed camera. The rat moves by
// debug.input only.
//   1 The start view (fresh run, Haru talking about Mori): the camera looks west down the south row (the bikes, the can
//     crate, the tobacco machine behind them), Mori is in frame. Shot m09p_start.
//   2 cp_cover: a squeak lures Mori out, the rat sneaks to the coin return and takes the capsule (Take). Then E is tapped twice
//     more at the cup (the double tap the verifier saw): no Drop prompt shows at the cup and the capsule stays in the mouth.
//     Shot m09p_cup_taken.
//   3 cp_hidden: from a step outside the pawn shop's shutter gap the rat walks in (Hide prompt), presses E and tucks in. While
//     HIDDEN the whole rat (head, hips, every tail point) is inside the pocket: behind the shutter line and between the gap's
//     ends. Shots m09p_gap_hidden (the game's hide camera) and m09p_gap_outside (rat height from the arcade).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const CAPSULE = 'm04_capsule_prop';
const MACHINE = [9.1, 0, 3.41];
const GAP = { x0: 13.4, x1: 14.2, front: 3.9 };
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const r2 = (v) => v.map((n) => +n.toFixed(2));
const mori = () => (D.region('aiState') || []).find((g) => g.id === 'mori');
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const ctx = () => {
  const g = mori();
  const m = M();
  return `rat ${JSON.stringify(r2(pos()))} ${player().mode} carrying ${player().carrying} focus ${player().focus}, mori ${g ? `${g.state} at ${g.pos[0].toFixed(2)},${g.pos[2].toFixed(2)}` : 'none'}, mission ${m.status} ${m.objective && m.objective.id}`;
};
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx });
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.06;
  await until(`the rat at (${x}, ${z})`, () => {
    const p = pos();
    if (Math.hypot(x - p[0], z - p[2]) <= tol) return true;
    D.input('sneak', !!o.sneak);
    move(x - p[0], z - p[2]);
    return false;
  }, o.timeout ?? 20);
  D.input('move', [0, 0]);
  D.input('sneak', false);
};
const start = async (cp) => {
  D.startMission('M09', cp > 0 ? { checkpoint: cp } : {});
  await until(`M09 cp ${cp} running`, () => {
    const s = D.state();
    const m = M();
    return s.mission === 'M09' && m && m.status === 'running' && (cp === 0 || m.checkpoint) && s.player && s.player.grounded;
  }, 60);
};
const result = {};
try {
  D.timeScale(1);
  // ---- 1. The start view.
  await start(0);
  await S.waitSim(1.2);
  const ci = D.region('cameraInfo');
  const g0 = mori();
  const sees = g0 ? [0.3, 0.9, 1.6].map((y) => D.region('cameraSees', { point: [g0.pos[0], y, g0.pos[2]] })) : [];
  result.start = { pos: r2(pos()), camDir: ci && r2(ci.dir), mori: g0 && r2(g0.pos), sees: sees.map((s) => (s ? `${s.inView ? 'in' : 'out'}${s.blocked ? ' blocked' : ''}` : '-')) };
  note(`start: ${JSON.stringify(result.start)}`);
  await S.shot('m09p_start');
  if (!ci || !(ci.dir[0] < -0.9)) return fail(`the start camera does not look west: ${JSON.stringify(ci && ci.dir)}`);
  if (!sees.length || !sees.every((s) => s && s.inView)) return fail(`Mori is not in frame at the start: ${JSON.stringify(result.start.sees)}`);
  if (!sees.some((s) => s && !s.blocked)) return fail('Mori is wholly hidden at the start');

  // ---- 2. The capsule taken, then E twice more at the cup: no Drop.
  await start(1);
  await S.waitSim(0.5);
  const cupFront = D.region('anchorPos', { name: 'drop_tobacco_machine' });
  await until('Mori at his post', () => mori() && flat(mori().pos, MACHINE) < 1.2, 6);
  await S.press('squeak');
  await until('Mori to go and look (the lure beat done)', () => M().done.includes('m09_lure'), 4);
  await goto(13.9, 3.75, { sneak: true });
  await goto(12.28, 3.75, { sneak: true });
  await until('Mori out at the noise', () => mori() && mori().pos[0] > 13.9, 20);
  await goto(12.26, 3.3, { sneak: true });
  await goto(11.2, 3.2, { sneak: true });
  await goto(cupFront[0], cupFront[2], { tol: 0.05 });
  await until('the Take prompt', () => {
    if (player().focus === 'm09_take_capsule') return true;
    move(0, 1);
    return false;
  }, 3);
  D.input('move', [0, 0]);
  await S.press('interact');
  await until('the capsule in the mouth', () => player().carrying === CAPSULE, 3);
  const foci = new Set();
  const prompts = new Set();
  for (let i = 0; i < 2; i++) {
    await S.frames(6);
    await S.press('interact');
  }
  for (let i = 0; i < 30; i++) {
    await S.frames(2);
    foci.add(String(player().focus));
    const hud = D.ui('state').hud;
    prompts.add(String(hud && hud.prompt));
  }
  result.cup = { carrying: player().carrying, foci: [...foci], prompts: [...prompts], at: r2(pos()) };
  note(`after the take and two more taps: ${JSON.stringify(result.cup)}`);
  await S.shot('m09p_cup_taken');
  if (player().carrying !== CAPSULE) return fail(`the double tap dropped the capsule: carrying ${player().carrying}`);
  if (foci.has('drop_tobacco') || [...prompts].some((p) => /drop/i.test(p))) return fail(`a Drop prompt showed at the cup: ${JSON.stringify(result.cup)}`);

  // ---- 3. The shutter gap hide holds the whole rat.
  await start(2);
  await S.waitSim(0.5);
  if (player().carrying !== CAPSULE) return fail(`cp_hidden without the capsule in the mouth: ${player().carrying}`);
  const mid = (GAP.x0 + GAP.x1) / 2;
  await goto(mid + 0.15, -GAP.front + 0.3, { sneak: true, tol: 0.05 });
  await until('the Hide prompt at the shutter gap', () => {
    if (player().focus === 'hide:hide_shutter_gap') return true;
    D.input('sneak', true);
    move(0, -1);
    return false;
  }, 4);
  D.input('move', [0, 0]);
  D.input('sneak', false);
  await S.frames(2);
  await S.press('interact');
  await until('hidden in the shutter gap', () => player().mode === 'hide' && player().hidden, 3);
  await S.waitSim(1.0);
  const rp = D.region('ratPoints');
  const pts = [['head', rp.head], ['hips', rp.hips], ...rp.tail.map((p, i) => [`tail${i}`, p])];
  const out = pts.filter(([, p]) => !(p[2] < -GAP.front - 0.005 && p[0] > GAP.x0 + 0.005 && p[0] < GAP.x1 - 0.005)).map(([n, p]) => `${n} ${JSON.stringify(r2(p))}`);
  result.gap = { hidden: player().hidden, spot: player().hideSpot, head: r2(rp.head), hips: r2(rp.hips), tailTip: r2(rp.tail[rp.tail.length - 1]), outside: out, hud: D.ui('state').hud && D.ui('state').hud.prompt };
  note(`in the gap: ${JSON.stringify(result.gap)}`);
  await S.shot('m09p_gap_hidden');
  D.setCamera({ pos: [mid + 0.35, 0.09, -GAP.front + 0.55], target: [mid, 0.04, -GAP.front - 0.05] });
  await S.frames(3);
  await S.shot('m09p_gap_outside');
  if (out.length) return fail(`parts of the rat stick out of the shutter gap while hidden: ${out.join(', ')}`);
  return { ok: true, log, result };
} catch (e) {
  return { ...fail(String(e && e.message ? e.message : e) + ` | ${ctx()}`), result };
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
}
