// P4-011 young Shiro, the kitten follower, in the past kitchen (ramen_kitchen, day, era past) with young Tetsu as the
// player. Page-side: the body of an async function. Rules (VERIFY.md autopilot): Tetsu is driven ONLY through
// window.__nezumi.debug.input; the script stages the start once (respawn kit_start, a blind and deaf old cook so the hide
// prompt is offered, region('kitten', {op: 'spawn'})), swaps that cook for a seeing one for the bolt, stages the sleep
// still at the end, and reads state and events.
//   1 Tetsu leads the kitten 8 m: west along the counters, a hop onto the cook's 0.15 m step board in front of the sink and
//     off it, a turn south and one east. The kitten follows every step of it (it hops up and down, never climbs, never goes
//     over 1.1 m/s, its bell rings as it walks, 0.35 to 0.8 m behind once caught up). Shots kitten_hop, kitten_follow.
//   2 He stops: the kitten sits after 1.0 s still (follow > sit). Shot kitten_sit.
//   3 He hides under the dish rack cloth with it close: it tucks in beside him (sit > hide). Shot kitten_hide.
//   4 Out, east 2 m, then a sprint back into the cloth: the kitten, more than 1 m behind, sits in the open.
//   5 The seeing old cook: he sees the kitten (ai:curious), walks over to look (investigate, reason curious) and it bolts to
//     its basket (sit > bolt > basket); Tetsu stays hidden and is not caught. Shot kitten_bolt.
//   6 The curled sleep against young Tetsu (region('kitten', {op: 'sleep'})), from rat height. Shots kitten_sleep, _top.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const kit = () => D.region('kitten');
const cook = () => D.region('aiState', { id: 'cook' })[0];
const fail = (reason) => ({ ok: false, reason, log, kitten: kit() });
const now = () => S.clock().t;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t) => D.events().filter((e) => e.t > t);
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const press = (action, frameCount = 5) => S.press(action, frameCount);
const anchor = (n) => D.region('anchorPos', { name: n });

const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  const wx = dx / len;
  const wz = dz / len;
  D.input('move', [wx * right[0] + wz * right[1], wx * fwd[0] + wz * fwd[1]]);
};
const stop = () => D.input('move', [0, 0]);
const why = () => {
  const k = kit();
  return `tetsu ${JSON.stringify(r2(pos()))} ${player().mode}; kitten ${k ? `${k.state} ${k.follower} ${k.verb} at ${JSON.stringify(k.pos)} gap ${k.gap} hold ${k.hold} walker ${k.walker.mode}` : 'none'}`;
};
const until = (what, fn, simSec = 24) => S.until(what, fn, simSec, { ctx: why });

// Per frame watch: Tetsu's path, the kitten's states, top speed, highest feet, walker modes, gap while following.
let path = 0;
let lastP = null;
const W = { states: [], modes: [], maxSpeed: 0, maxY: -9, gaps: [], verbs: [] };
let watchGap = false;
const watch = () => {
  const p = pos();
  if (lastP) path += flat(p, lastP);
  lastP = [...p];
  const k = kit();
  if (!k) return;
  if (W.states.at(-1) !== k.state) W.states.push(k.state);
  if (W.modes.at(-1) !== k.walker.mode) W.modes.push(k.walker.mode);
  if (W.verbs.at(-1) !== k.verb) W.verbs.push(k.verb);
  if (k.state === 'follow' || k.state === 'sit') W.maxSpeed = Math.max(W.maxSpeed, k.speed);
  if (k.pos[1] > W.maxY) W.maxAt = `${k.segments.join(' | ')} ;; ${k.verb} hop ${JSON.stringify(k.hop)} ${k.walker.mode} ${k.state}/${k.follower} at ${JSON.stringify(k.pos)} tetsu ${JSON.stringify(r2(p))} ${player().mode}`;
  W.maxY = Math.max(W.maxY, k.pos[1]);
  // The gap along the trail, on the flat only: a hop's rise and fall still count in it until the kitten has passed it.
  if (k.hop || k.pos[1] > 0.01 || p[1] > 0.01 || player().mode !== 'ground') W.hopAt = now();
  if (watchGap && k.state === 'follow' && now() - (W.hopAt ?? -9) > 1.5) W.gaps.push(k.gap);
  if (watchGap && (W.n = (W.n ?? 0) + 1) % 8 === 0) (W.series ??= []).push(`${now().toFixed(1)}:${k.gap.toFixed(2)}/${flat(k.pos, p).toFixed(2)}${k.state[0]}${player().mode[0]}${p[1].toFixed(3)}`);
};
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.08;
  const t0 = now();
  D.input('sprint', !!o.sprint);
  for (;;) {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol) break;
    if (now() - t0 > (o.timeout ?? 30)) throw new Error(`goto (${x}, ${z}) timed out (${why()})`);
    move(x - p[0], z - p[2]);
    watch();
    if (o.each) await o.each();
    await S.frames(1);
  }
  D.input('sprint', false);
  if (!o.keepMoving) stop();
};
const standFor = async (sec, each = null) => {
  const t0 = now();
  stop();
  while (now() - t0 < sec) {
    watch();
    if (each) await each();
    await S.frames(1);
  }
};
// Review shots without the HUD (the gem, the prompt and the eye over a human would cover the kitten).
const shot = async (name) => {
  D.hud(false);
  await S.frames(2);
  await S.shot(name);
  D.hud(true);
};
const followCam = async () => {
  D.region('cameraPlace', {});
  await S.frames(3);
};
const kStates = (t) => since(t).filter((e) => e.type === 'kitten:state').map((e) => `${e.data.from}>${e.data.to}`);

try {
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'ramen_kitchen') return fail('region is not ramen_kitchen');
  if (player().variant !== 'young_tetsu') return fail(`the player is ${player().variant}, not young_tetsu`);
  if (D.region('kitchenInfo').era !== 'past') return fail('the kitchen is not the past');
  // The hide prompt needs a human in the room: a blind, deaf old cook in the south east corner (he sees and hears nothing).
  if (!D.region('aiSpawn', { spec: { id: 'cook', archetype: 'old_cook', at: 'pantry_sacks', route: [], overrides: { fillRate: 0, hearing: 0 } } })) return fail('could not spawn the blind cook');
  D.respawn('kit_start');
  await S.waitSim(0.5);
  const k0 = D.region('kitten', { op: 'spawn', at: [1.75, 0, -0.55], yaw: -Math.PI / 2 });
  if (!k0) return fail('no kitten spawned');
  note(`staged: tetsu ${JSON.stringify(r2(pos()))}, kitten ${k0.state} at ${JSON.stringify(k0.pos)}`);
  await standFor(1.2);

  // ---- 1. Lead it 8 m with a hop and two turns.
  const e1 = mark();
  const board = { x0: -2.15, x1: -1.65, z: -1.2, top: 0.15 };
  await goto(-0.9, -1.0, { keepMoving: true });
  watchGap = true;
  await goto(-1.3, -1.2, { keepMoving: true, tol: 0.05 });
  // West onto the board: jump a step short of its east edge.
  let hopped = false;
  const hopModes = [];
  for (let i = 0; i < 400; i++) {
    const p = pos();
    if (hopModes.at(-1)?.m !== player().mode) hopModes.push({ m: player().mode, at: r2(p), k: kit().segments.at(-1) });
    if (!hopped && p[0] <= board.x1 + 0.3) {
      await press("jump", 14);
      hopped = true;
    }
    if (hopped && player().grounded && p[1] > 0.12 && p[0] < board.x1 - 0.1) break;
    move(-1, (board.z - p[2]) * 3);
    watch();
    await S.frames(1);
  }
  if (pos()[1] < 0.12) return fail(`Tetsu is not on the step board (${why()})`);
  if (kit().blockedBy.length) return fail(`Tetsu's hop is not one the kitten can follow: ${kit().blockedBy.join(', ')} (his modes ${JSON.stringify(hopModes)})`);
  note(`on the board: ${JSON.stringify(r2(pos()))}; kitten blocked by ${JSON.stringify(kit().blockedBy)}; modes ${JSON.stringify(hopModes)}; segs ${kit().segments.join(' | ')}`);
  // Shot: the kitten's hop onto the board, from the side and a little above (taken whenever it hops up, Tetsu walking on).
  let hopShot = false;
  const hopEach = async () => {
    const k = kit();
    if (hopShot || k.walker.mode !== 'air' || !k.hop || k.hop.t < 0.35 || k.hop.to[1] < 0.1) return;
    D.setCamera({ pos: [k.pos[0] + 0.3, 0.34, board.z + 0.62], target: [k.pos[0] - 0.14, 0.1, board.z] });
    await S.frames(1);
    note(`hop shot: kitten ${JSON.stringify(k.pos)} hop ${JSON.stringify(k.hop)}`);
    await shot('kitten_hop');
    hopShot = true;
    await followCam();
  };
  await goto(-1.95, board.z, { keepMoving: true, tol: 0.06, each: hopEach });
  // Off its south edge (a 0.15 m step down) and on south, then east.
  await goto(-1.95, -0.6, { each: hopEach });
  // A breath for it to catch up (its top speed is his walk; it waited at the take off while he stood where it lands).
  await standFor(1.2, hopEach);
  if (!hopShot) return fail(`no frame of the kitten's hop (${why()})`);
  // Shot: the kitten following behind, from rat height off to the side of the south leg.
  let followShot = false;
  await goto(-1.95, 0.35, {
    keepMoving: true,
    each: async () => {
      const k = kit();
      if (followShot || !k || k.state !== 'follow' || pos()[2] < 0.05 || k.pos[1] > 0.01) return;
      const p = pos();
      D.setCamera({ pos: [p[0] + 0.75, 0.13, (p[2] + k.pos[2]) / 2 - 0.15], target: [(p[0] + k.pos[0]) / 2, 0.06, (p[2] + k.pos[2]) / 2] });
      await S.frames(2);
      note(`follow shot: tetsu ${JSON.stringify(r2(p))}, kitten ${JSON.stringify(k.pos)} gap ${k.gap}`);
      await shot('kitten_follow');
      followShot = true;
      await followCam();
    },
  });
  await goto(-1.0, 1.0, { keepMoving: true });
  await goto(0.95, 1.05);
  watchGap = false;
  note(`lead: ${path.toFixed(2)} m; kitten states ${W.states.join(' ')}; walker modes ${W.modes.join(' ')}; verbs ${W.verbs.join(' ')}; top speed ${W.maxSpeed.toFixed(3)}; highest feet ${W.maxY.toFixed(3)}`);
  if (W.maxY > 0.3) return fail(`the kitten's hop rose to ${W.maxY.toFixed(3)} m (a 0.15 m hop): ${W.maxAt}`);
  if (path < 8) return fail(`Tetsu led it only ${path.toFixed(2)} m (need 8)`);
  if (!followShot) return fail('no frame for the follow shot');
  if (W.maxY < 0.14) return fail(`the kitten never hopped onto the board (highest feet ${W.maxY.toFixed(3)})`);
  if (!W.modes.includes('air')) return fail(`no hop pose (walker modes ${W.modes.join(' ')})`);
  if (W.maxSpeed > 1.1 + 0.02) return fail(`the kitten went ${W.maxSpeed.toFixed(3)} m/s (over 1.1)`);
  const kL = kit();
  if (kL.blockedBy.length) return fail(`the kitten was blocked on the way: ${kL.blockedBy.join(', ')}`);
  if (W.states.includes('left')) return fail('the kitten was left behind on an 8 m walk');
  const gs = W.gaps.filter((g, i) => i > 30);
  const gMax = Math.max(...gs);
  note(`gap while following: ${Math.min(...gs).toFixed(3)} to ${gMax.toFixed(3)} m; bells ${kL.bells}; series ${(W.series ?? []).join(' ')}`);
  if (gMax > 0.85) return fail(`the kitten fell ${gMax.toFixed(2)} m behind while following a walk`);
  const bells = since(e1).filter((e) => e.type === 'noise:emit' && e.data.kind === 'bell');
  if (bells.length < 40) return fail(`only ${bells.length} bell noises over the lead`);
  note(`bell noises: ${bells.length}, radii ${[...new Set(bells.map((b) => b.data.radius.toFixed(2)))].join(' ')} (surfaces ${[...new Set(bells.map((b) => b.data.surface))].join(' ')})`);

  // ---- 2. Stop: it sits after 1.0 s still.
  const e2 = mark();
  await until('the kitten sits', () => kit().state === 'sit', 6);
  note(`stopped: ${kStates(e2).join(', ')}`);
  if (!kStates(e2).includes('follow>sit')) return fail(`no follow>sit: ${kStates(e2)}`);
  await standFor(0.7);
  const ks = kit();
  if (ks.gap < 0.35 || ks.gap > 0.8) return fail(`it sits ${ks.gap} m behind (want 0.35 to 0.8)`);
  if (ks.hold !== 'sit' || ks.walker.mode !== 'sit' || ks.walker.progress < 1) return fail(`not sat down: hold ${ks.hold}, ${ks.walker.mode} ${ks.walker.progress}`);
  {
    const p = pos();
    const k = ks.pos;
    D.setCamera({ pos: [k[0] - 0.05, 0.12, k[2] + 0.62], target: [(k[0] + p[0]) / 2, 0.07, (k[2] + p[2]) / 2] });
    await S.frames(3);
    await shot('kitten_sit');
    await followCam();
  }

  // ---- 3. Hide under the dish rack cloth with it close: it hides too.
  const rack = anchor('dish_rack');
  await goto(rack[0], rack[2] + 0.05, { tol: 0.06 });
  await until('the hide prompt', () => player().focus === 'hide:hide_dish_rack', 6);
  const e3 = mark();
  const dHide = flat(kit().pos, pos());
  await press('interact');
  await until('Tetsu hidden', () => player().hidden === true, 6);
  await until('the kitten hides with him', () => kit().state === 'hide' && kit().hidden === true, 6);
  note(`hidden with it ${dHide.toFixed(2)} m away: ${kStates(e3).join(', ')}; kitten at ${JSON.stringify(kit().pos)}`);
  if (dHide > 1) return fail(`the kitten was ${dHide.toFixed(2)} m away when he hid (the case needs it within 1 m)`);
  await standFor(1);
  {
    const p = pos();
    D.setCamera({ pos: [p[0] + 0.15, 0.1, p[2] - 0.6], target: [p[0], 0.05, p[2] + 0.05] });
    await S.frames(3);
    await shot('kitten_hide');
    await followCam();
  }

  // ---- 4. Out, east 1.6 m, then a sprint back into the cloth: the kitten is too far to hide and sits in the open.
  await goto(rack[0] + 2.0, rack[2] - 0.1, { keepMoving: false, tol: 0.08 });
  await standFor(0.6);
  await goto(rack[0], rack[2] + 0.05, { sprint: true, tol: 0.06 });
  await until('the hide prompt again', () => player().focus === 'hide:hide_dish_rack', 6);
  const dFar = flat(kit().pos, pos());
  const e4 = mark();
  await press('interact');
  await until('Tetsu hidden again', () => player().hidden === true, 6);
  await until('the kitten sits in the open', () => kit().state === 'sit', 6);
  await standFor(1.2);
  const kOpen = kit();
  note(`hid with it ${dFar.toFixed(2)} m away: ${kStates(e4).join(', ') || 'no change'}; kitten ${kOpen.state} hidden ${kOpen.hidden} at ${JSON.stringify(kOpen.pos)}`);
  if (dFar <= 1) return fail(`the kitten was only ${dFar.toFixed(2)} m away (the case needs over 1 m)`);
  if (kOpen.hidden || kOpen.state !== 'sit') return fail(`the kitten should sit in the open: ${kOpen.state} hidden ${kOpen.hidden}`);

  // ---- 5. The seeing old cook: he walks over to look and it bolts to its basket.
  D.region('aiRemove', { id: 'cook' });
  await S.frames(2);
  const look = anchor('kit_cook_look');
  if (!D.region('aiSpawn', { spec: { id: 'cook', archetype: 'old_cook', at: 'kit_cook_look', route: [] } })) return fail('could not spawn the old cook');
  D.region('aiStage', { id: 'cook', at: look, yaw: Math.atan2(kOpen.pos[0] - look[0], kOpen.pos[2] - look[2]) });
  const e5 = mark();
  // P4-029: he goes to look after about 7.8 s of sim (it sits 0.55 m off, under his calm view band): 8 s flaked under load.
  await until('the cook sees the kitten', () => since(e5).some((e) => e.type === 'ai:curious' && e.data.target === kOpen.id), 14);
  const cur = since(e5).find((e) => e.type === 'ai:curious');
  await until('the kitten is in its basket', () => kit().state === 'basket', 10);
  const basket = anchor('kitten_basket');
  const kB = kit();
  const ai = since(e5).filter((e) => e.type === 'ai:state' && e.data.id === 'cook').map((e) => `${e.data.from}>${e.data.to} (${e.data.reason})`);
  note(`cook: ${ai.join(', ')}; curious at ${JSON.stringify(r2(cur.data.at))} from ${JSON.stringify(r2(cur.data.spot))}; kitten ${kStates(e5).join(', ')}, in the basket at ${JSON.stringify(kB.pos)} (basket ${JSON.stringify(r2(basket))}), flown ${JSON.stringify(kB.walker.flown.map((f) => f.kind))}`);
  if (!ai.some((s) => s.includes('>investigate (curious)'))) return fail(`the cook did not go to look: ${ai}`);
  if (!kStates(e5).some((s) => s.endsWith('>bolt')) || !kStates(e5).includes('bolt>basket')) return fail(`no bolt to the basket: ${kStates(e5)}`);
  if (flat(kB.pos, basket) > 0.06 || Math.abs(kB.pos[1] - basket[1]) > 0.03) return fail(`the kitten is not in its basket: ${JSON.stringify(kB.pos)}`);
  if (since(e5).some((e) => e.type === 'mission:event' && e.data.type === 'caught')) return fail('Tetsu was caught');
  // The cook arrives at his look spot and looks.
  await until('the cook at his look spot', () => flat(cook().pos, cur.data.spot) < 0.3, 10);
  note(`cook at ${JSON.stringify(r2(cook().pos))} ${cook().state}, tetsu hidden ${player().hidden}`);
  if (!player().hidden) return fail('Tetsu came out of hiding');
  {
    // From the corner south east of the basket, looking north west: the kitten in its basket in front, the cook behind,
    // looking at where it sat.
    const c = cook().pos;
    D.setCamera({ pos: [basket[0] + 0.3, 0.24, basket[2] + 0.28], target: [basket[0] + (c[0] - basket[0]) * 0.3, 0.2, basket[2] + (c[2] - basket[2]) * 0.3] });
    await S.frames(3);
    await shot('kitten_bolt');
    await followCam();
  }

  // ---- 6. The curled sleep against young Tetsu (M24's ending), from rat height.
  D.region('aiRemove', { id: 'cook' });
  await goto(-0.6, 1.25, { tol: 0.08 });
  await standFor(0.6);
  D.region('kitten', { op: 'sleep' });
  await standFor(1.6);
  const kS = kit();
  note(`asleep: ${kS.state} hold ${kS.hold} at ${JSON.stringify(kS.pos)}, tetsu ${JSON.stringify(r2(pos()))} yaw ${player().yaw.toFixed(2)}`);
  if (kS.state !== 'sleep' || kS.hold !== 'curl') return fail(`not asleep: ${kS.state} ${kS.hold}`);
  if (flat(kS.pos, pos()) > 0.14) return fail(`asleep ${flat(kS.pos, pos()).toFixed(2)} m from Tetsu (want against him)`);
  {
    // From rat height ahead of them, off Tetsu's left (the kitten curled against his right flank), and a look down from
    // over Tetsu's left shoulder for the curl.
    const p = pos();
    const k = kS.pos;
    const mid = [(p[0] + k[0]) / 2, 0.035, (p[2] + k[2]) / 2];
    const y = player().yaw;
    const f = [Math.sin(y), Math.cos(y)];
    const l = [Math.cos(y), -Math.sin(y)];
    D.setCamera({ pos: [mid[0] + f[0] * 0.5 + l[0] * 0.28, 0.1, mid[2] + f[1] * 0.5 + l[1] * 0.28], target: mid });
    await S.frames(3);
    await shot('kitten_sleep');
    D.setCamera({ pos: [mid[0] + l[0] * 0.3 - f[0] * 0.12, 0.32, mid[2] + l[1] * 0.3 - f[1] * 0.12], target: mid });
    await S.frames(3);
    await shot('kitten_sleep_top');
    await followCam();
  }
  return { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log, kitten: kit() };
} finally {
  D.input('move', [0, 0]);
  D.input('sprint', false);
}
