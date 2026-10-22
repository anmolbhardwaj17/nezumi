// Carrying a pup by the scruff (P4-012, GAME.md "Chapter 3 systems": Swimming; M28's flood). Page-side: the body of an async
// function. Rules (VERIFY.md autopilot): the rat moves and picks up only through debug.input (move, sprint, interact);
// staging is respawns, region('pupCarry') (a sleeping pup laid on the floor, or put straight in the mouth), debug cameras.
// Region move_course (the swim pool), then the den (the matchbox drawer squeeze).
//   A  Swim speed alone: s_swim_pool, the stick west: the mean speed 1.4 to 2.6 s.
//   B  The pick up: on the pool's deck (s_swim) a pup lies 14 cm ahead; interact picks it up (carrying it, bulky).
//      Then with it in the mouth, walked off the deck into the water: swimming with the pup.
//   C  Swim speed carrying the pup: s_swim_pool with the pup in the mouth: the same run, x0.8 of A (0.77 to 0.83).
//      Interact while swimming does not drop it (player:blocked drop swimming, still carrying).
//   D  The squeeze refused: the den (dry), the rat at the drawer chest's east mouth (a_chest_east) with a pup in the mouth,
//      pushing west into the 9 cm slot for 2 s: player:blocked squeeze bulky, never in squeeze mode, the feet never past
//      the chest's face. The pup put down (interact), the same push crawls through (squeeze mode).
//   Stills: pup_carry_swim_side, pup_carry_swim_three_quarter (swimming with the pup), pup_carry_deck (the pick up),
//   pup_carry_squeeze (refused at the slot).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const r4 = (n) => (typeof n === 'number' ? Math.round(n * 10000) / 10000 : n);
const fail = (reason, extra = {}) => ({ ok: false, reason: `${reason} | ${log.slice(-6).join(' / ')}`, log, ...extra });
const player = () => D.state().player;
const pos = () => player().pos;
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const clearInputs = () => {
  D.input('move', [0, 0]);
  D.input('sprint', false);
  D.input('interact', false);
};
const since = (t) => D.events().filter((e) => e.t > t);
const summary = {};
const shots = [];
const still = async (name, pose) => {
  D.setCamera(pose);
  await S.frames(8);
  await S.shot(name);
  shots.push(name);
};

/** Swims west from s_swim_pool for 2.6 s of sim (steered every frame); the mean speed from 1.4 to 2.6 s. */
async function swimWest(label) {
  clearInputs();
  D.respawn('s_swim_pool');
  await S.frames(10);
  if (player().mode !== 'swim') throw new Error(`${label}: not swimming after the respawn (${player().mode})`);
  const t0 = S.clock().t;
  let a = null;
  let b = null;
  const modes = new Set();
  for (;;) {
    move(-1, 0);
    await S.frames(1);
    const t = S.clock().t - t0;
    modes.add(player().mode);
    if (a === null && t >= 1.4) a = { t, x: pos()[0] };
    if (t >= 2.6) {
      b = { t, x: pos()[0] };
      break;
    }
  }
  clearInputs();
  const v = Math.abs(b.x - a.x) / (b.t - a.t);
  const res = { label, v: r4(v), modes: [...modes], carrying: player().carrying, bulky: player().carryingBulky };
  note(JSON.stringify(res));
  return res;
}

try {
  if (D.state().region !== 'move_course') return fail(`region is ${D.state().region}, not move_course`);
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  D.timeScale(1);

  // ---- A. Alone.
  const alone = await swimWest('alone');
  if (alone.modes.length !== 1 || alone.modes[0] !== 'swim') return fail(`A: left the water: ${JSON.stringify(alone)}`);

  // ---- B. The pick up on the deck with the real interact, then into the water with it.
  clearInputs();
  D.respawn('s_swim');
  await S.frames(12);
  const laid = D.region('pupCarry', {});
  note(`pup laid ${JSON.stringify(laid)}`);
  await S.frames(20);
  if (player().focus !== laid.id) return fail(`B: no Pick up prompt for the pup (focus ${player().focus})`);
  await S.press('interact', 3);
  await S.frames(4);
  if (player().carrying !== laid.id || player().carryingBulky !== true) return fail(`B: interact did not pick the pup up: ${JSON.stringify({ carrying: player().carrying, bulky: player().carryingBulky })}`);
  await still('pup_carry_deck', { pos: [-5.5, 0.52, -3.64], target: [-5.22, 0.46, -3.45] });
  // Walk off the deck's west edge into the water with it.
  const tB = S.clock().t;
  for (let i = 0; i < 150 && player().mode !== 'swim'; i++) {
    move(-1, 0);
    await S.frames(1);
  }
  clearInputs();
  if (player().mode !== 'swim' || player().carrying !== laid.id) return fail(`B: not swimming with the pup: ${JSON.stringify({ mode: player().mode, carrying: player().carrying })}`);
  note(`B: in the water with the pup after ${r4(S.clock().t - tB)} s`);
  D.region('pupCarry', { remove: true });

  // ---- C. Carrying a pup: x0.8; no drop in the water.
  D.respawn('s_swim_pool');
  await S.frames(4);
  const held = D.region('pupCarry', { take: true });
  if (held.carrying !== held.id) return fail(`C: the pup is not in the mouth: ${JSON.stringify(held)}`);
  const carry = await swimWest('carrying');
  if (carry.carrying !== held.id || carry.bulky !== true) return fail(`C: lost the pup: ${JSON.stringify(carry)}`);
  const ratio = carry.v / alone.v;
  note(`C: carrying ${carry.v} / alone ${alone.v} = ${r4(ratio)}`);
  if (ratio < 0.77 || ratio > 0.83) return fail(`C: carrying swims x${r4(ratio)}, want x0.8 (0.77 to 0.83)`);
  const tDrop = S.clock().t;
  await S.press('interact', 3);
  await S.frames(4);
  const blockedDrop = since(tDrop).filter((e) => e.type === 'player:blocked').map((e) => e.data);
  if (player().carrying !== held.id || !blockedDrop.some((b) => b.verb === 'drop' && b.reason === 'swimming')) return fail(`C: interact in the water: ${JSON.stringify({ carrying: player().carrying, blocked: blockedDrop })}`);
  // The stills: swimming with the pup, side on and three quarter (a short swim west first).
  D.respawn('s_swim_pool');
  await S.frames(4);
  for (let i = 0; i < 40; i++) {
    move(-1, 0);
    await S.frames(1);
  }
  await still('pup_carry_swim_side', 'swim_pool_side');
  await still('pup_carry_swim_three_quarter', 'swim_pool_three_quarter');
  clearInputs();
  summary.swim = { alone: alone.v, carrying: carry.v, ratio: r4(ratio), dropInWater: blockedDrop };
  D.region('pupCarry', { remove: true });

  // ---- D. The den: refused at the drawer squeeze with the pup, through it without.
  clearInputs();
  await D.loadRegion('den', { time: 'night', weather: 'clear', era: 'present' });
  await S.until('the den and the rat', () => D.state().region === 'den' && player() && player().grounded, 20);
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.respawn('a_chest_east');
  await S.frames(12);
  const pd = D.region('pupCarry', { take: true });
  if (pd.carrying !== pd.id) return fail(`D: the pup is not in the mouth: ${JSON.stringify(pd)}`);
  // The chest's east face (the slot's opening); its mouth point is 4 cm outside it.
  const faceX = -0.85 + 0.15;
  const push = async (sec) => {
    const t0 = S.clock().t;
    const modes = new Set();
    let minX = Infinity;
    while (S.clock().t - t0 < sec) {
      move(-1, 0);
      await S.frames(1);
      modes.add(player().mode);
      minX = Math.min(minX, pos()[0]);
    }
    clearInputs();
    return { modes: [...modes], minX: r4(minX), blocked: since(t0).filter((e) => e.type === 'player:blocked').map((e) => e.data) };
  };
  const refused = await push(2.0);
  note(`D: with the pup ${JSON.stringify(refused)}`);
  if (refused.modes.includes('squeeze') || refused.minX <= faceX || !refused.blocked.some((b) => b.verb === 'squeeze' && b.reason === 'bulky')) return fail(`D: the pup carry was not refused at the squeeze: ${JSON.stringify(refused)}`);
  await still('pup_carry_squeeze', { pos: [-0.3, 0.2, 0.95], target: [-0.7, 0.05, 1.3] });
  // Put the pup down (interact with nothing else in reach drops it), back off, and the same push crawls through.
  await S.press('interact', 3);
  await S.frames(10);
  if (player().carrying !== null) return fail(`D: the pup was not put down (${player().carrying})`);
  D.respawn('a_chest_east');
  await S.frames(12);
  const through = await push(2.0);
  note(`D: without the pup ${JSON.stringify({ modes: through.modes, minX: through.minX })}`);
  if (!through.modes.includes('squeeze')) return fail(`D: without the pup the squeeze did not start: ${JSON.stringify(through)}`);
  summary.squeeze = { refused, without: { modes: through.modes, minX: through.minX } };
  D.region('pupCarry', { remove: true });
  return { ok: true, summary, shots, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  clearInputs();
}
