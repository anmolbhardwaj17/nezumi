// P3-015 Dobu-kai tail, lose and thief chase in combat_lab (GAME.md "Chapter 2 systems", Tail and lose). Page side: the
// body of an async function. The case comes from window.__rivalChase.case (a scenario eval step):
//   tail   two grunts spawned tailing (`region('rivals', {op: 'spawn', rats: [{tail: {keep}}]})`, staging). Haru walks a
//          12 m route (input only); the grunts keep 3 to 5 m behind him on his trail (the trail gap and the straight
//          distance are quoted every second), stop when he stops, never attack. Part A: he crawls through the pocket's
//          9 cm slot (a squeeze gap) and hides: both grunts wait at the slot and lose him (rival:lost too_big). Part B (a
//          fresh start): he jumps onto the line step and walks the bamboo pole over the pocket wall (a balance line):
//          both lose him (rival:lost balance_line). Then they taunt and walk off.
//   thief  the thief's scripted run (`rivals: [{kind: 'thief', run: 'thief', carry: 'capsule'}]`, combat_lab's route): an
//          input only bot follows him round the room over the pallet and the line step to his goal (thief:goal, never
//          thief:lost). Then a fresh run with Haru standing still: thief:lost once Haru is more than 8 m behind for 6 s.
// Haru is driven ONLY through debug.input; staging is the respawn and the spawn.
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__rivalChase || { case: 'tail' };
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const rivals = () => D.region('rivals') || { rats: [], fights: [], log: [] };
const rat = (id) => rivals().rats.find((r) => r.id === id) || null;
const player = () => D.state().player;
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r2 = (p) => p.map((n) => +n.toFixed(2));
const fail = (reason, extra = {}) => ({ ok: false, reason, log, summary: { rivals: rivals(), ...extra }, ...(extra.metrics ? { metrics: extra.metrics } : {}) });
const anchor = (name) => D.region('anchorPos', { name });

D.input('move', [0, 0]);
D.region('movePreset', { name: 'weighty' });

/** Stick toward a world direction (dx, dz) at `mag` (1: a walk), relative to the camera's move yaw. */
const stick = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag]);
};
/** Walks to `pt` (steering every frame); `each` runs every frame. */
const goto = async (pt, o = {}) => {
  const tol = o.tol ?? 0.12;
  const t0 = now();
  for (;;) {
    const p = player().pos;
    const d = flat(p, pt);
    if (d <= tol) break;
    if (now() - t0 > (o.timeout ?? 20)) throw new Error(`goto ${r2(pt)} timed out at ${r2(p)}`);
    stick(pt[0] - p[0], pt[2] - p[2], o.mag ?? (d < 0.3 ? 0.5 : 1));
    if (o.each) o.each();
    await S.frames(1);
  }
  if (o.stop !== false) D.input('move', [0, 0]);
};

const tailCase = async () => {
  // The route: west along the south wall, north, east toward the pocket; the corners are cut at 45 degrees (a straight
  // distance stays near the trail gap round them).
  const W1a = [-0.4, 0, -3.1];
  const W1b = [-1.2, 0, -2.3];
  const W2a = [-1.2, 0, 0.85];
  const W2b = [-0.4, 0, 1.65];
  const samples = [];
  const quote = { A: [], B: [] };
  let lastQuote = -9;
  let part = 'A';
  let measuring = false;
  const sample = () => {
    const t = now();
    const p = player().pos;
    const g1 = rat('grunt_1');
    const g2 = rat('grunt_2');
    if (!g1 || !g2) return;
    const row = { t: +t.toFixed(2), d1: +flat(p, g1.pos).toFixed(2), d2: +flat(p, g2.pos).toFixed(2), gap1: g1.tail ? +g1.tail.gap.toFixed(2) : null, gap2: g2.tail ? +g2.tail.gap.toFixed(2) : null, v1: g1.speed, v2: g2.speed, m1: g1.mode, m2: g2.mode };
    if (measuring) samples.push({ part, ...row });
    if (t - lastQuote >= 1 - 1e-6) {
      lastQuote = t;
      quote[part].push(row);
    }
  };
  const spawn = () =>
    D.region('rivals', {
      op: 'spawn',
      rats: [
        { id: 'grunt_1', anchor: 'tail_grunt_1', tail: { keep: 3.9 } },
        { id: 'grunt_2', anchor: 'tail_grunt_2', tail: { keep: 4.5 } },
      ],
    });
  const waitLost = async (t0, why) => {
    await S.until(`both grunts to lose him (${why})`, () => since(t0, 'rival:lost').length >= 2, 25);
    return since(t0, 'rival:lost').map((e) => e.data);
  };

  // ---- Part A: the squeeze gap.
  await S.freshStart('tail_start', 0.5);
  D.region('health', { refill: true });
  D.region('rivals', { op: 'remove' });
  const tA = mark();
  const sA = now();
  spawn();
  note('spawned grunt_1 (keep 3.9 m) and grunt_2 (keep 4.5 m) tailing at the south east corner');
  // Measure once Haru has walked 3.4 m (both grunts on his trail).
  await goto(W1a, { each: sample, stop: false });
  await goto(W1b, { each: sample, stop: false });
  measuring = true;
  await goto(W2a, { each: sample });
  // He stops: they stop at their own gaps.
  const tStop = now();
  for (let i = 0; i < 150; i++) {
    sample();
    await S.frames(1);
  }
  const stopRow = { haru: r2(player().pos), g1: rat('grunt_1'), g2: rat('grunt_2') };
  note(`stood 2.5 s at ${r2(player().pos)}: grunt_1 speed ${stopRow.g1.speed} gap ${stopRow.g1.tail.gap} (keep 3.9), grunt_2 speed ${stopRow.g2.speed} gap ${stopRow.g2.tail.gap} (keep 4.5)`);
  // A fixed camera: Haru and the two grunts standing behind him on his trail.
  D.hud(false);
  D.region('aiCones', { on: false });
  const hp = player().pos;
  const g1p = stopRow.g1.pos;
  const g2p = stopRow.g2.pos;
  // From the arena side, square to the line from the last grunt to Haru, 2 m off its middle.
  const back = g1p[2] < g2p[2] ? g1p : g2p;
  const ux = hp[0] - back[0];
  const uz = hp[2] - back[2];
  const ul = Math.hypot(ux, uz) || 1;
  const side = uz / ul > 0 ? 1 : -1;
  const mid = [(hp[0] + back[0]) / 2, 0, (hp[2] + back[2]) / 2];
  D.setCamera({ pos: [mid[0] + (uz / ul) * 2.1 * side, 0.3, mid[2] - (ux / ul) * 2.1 * side], target: [mid[0], 0.1, mid[2]] });
  await S.frames(3);
  await S.shot('rival_tail_stop');
  D.hud(true);
  D.region('aiCones', { on: true });
  D.region('cameraPlace', { yaw: Math.PI / 2 });
  await S.frames(2);
  const W3 = [2.3, 0, 1.65];
  await goto(W2b, { each: sample, stop: false });
  await goto(W3, { each: sample });
  measuring = false;
  // Through the slot north, then into the far corner of the pocket (out of sight of the slot).
  const gapZ = anchor('gap_mouth')[2];
  for (let i = 0; i < 600 && player().mode !== 'squeeze'; i++) {
    const p = player().pos;
    stick((2.3 - p[0]) * 4, 1, 0.6);
    sample();
    await S.frames(1);
  }
  if (player().mode !== 'squeeze') return fail(`Haru never squeezed into the slot (${r2(player().pos)})`, { quote });
  for (let i = 0; i < 900 && !(player().mode === 'ground' && player().pos[2] > gapZ + 0.25); i++) {
    stick(0, 1, 0.6);
    sample();
    await S.frames(1);
  }
  await goto(anchor('pocket_hide'), { each: sample, mag: 0.6 });
  note(`through the slot and hiding at ${r2(player().pos)}`);
  // Both wait at the slot (rival:blocked too_big), then lose him.
  // The shot of them waiting (or, if they give up first, of the moment they do).
  await S.until('both grunts waiting at the slot', () => {
    sample();
    const a = rat('grunt_1');
    const b = rat('grunt_2');
    const waiting = (r) => r && r.mode === 'tail' && r.tail && r.tail.block && r.speed < 0.05;
    return (waiting(a) && waiting(b)) || since(tA, 'rival:lost').length > 0;
  }, 12);
  D.hud(false);
  D.region('aiCones', { on: false });
  D.setCamera({ pos: [2.95, 0.32, 1.35], target: [2.25, 0.05, 2.15] });
  await S.frames(3);
  await S.shot('rival_tail_gap_wait');
  D.hud(true);
  D.region('aiCones', { on: true });
  const lostA = await waitLost(tA, 'squeeze gap');
  const blockedA = since(tA, 'rival:blocked').map((e) => e.data);
  const barksA = since(tA, 'rival:bark').map((e) => `${e.data.id}:${e.data.state}`);
  note(`part A rival:lost ${JSON.stringify(lostA)}; blocked ${JSON.stringify(blockedA)}; barks ${barksA.join(' ')}`);
  note(`part A states ${since(tA, 'rival:state').map((e) => `${(e.t - sA).toFixed(2)}:${e.data.id}:${e.data.from}>${e.data.to}(${e.data.reason})`).join(' ')}`);
  await S.waitSim(1.5);
  const walkOffA = ['grunt_1', 'grunt_2'].map((id) => ({ id, mode: rat(id)?.mode, speed: rat(id)?.speed }));
  const attacksA = since(tA, 'rival:attack').length;
  const hurtA = since(tA, 'player:hurt').length;

  // ---- Part B: the balance line (a fresh start, fresh grunts, a fresh trail).
  part = 'B';
  lastQuote = -9;
  await S.freshStart('tail_start', 0.5);
  D.region('rivals', { op: 'remove' });
  const tB = mark();
  spawn();
  await goto(W1a, { each: sample, stop: false });
  await goto(W1b, { each: sample, stop: false });
  measuring = true;
  await goto(W2a, { each: sample, stop: false });
  await goto(W2b, { each: sample, stop: false });
  await goto([0.62, 0, 1.65], { each: sample, stop: false });
  measuring = false;
  const step = anchor('line_step');
  await goto(step, { each: sample, tol: 0.06 });
  // Jump north onto the 0.2 m step (a held jump), then onto the pole's start and east along it.
  let onStep = false;
  for (let tries = 0; tries < 3 && !onStep; tries++) {
    if (tries > 0) await goto(step, { each: sample, tol: 0.06 });
    stick(0, 1, 0.7);
    await S.frames(4);
    D.input('jump', true);
    for (let i = 0; i < 14; i++) {
      stick(0.62 - player().pos[0], 1, 0.7);
      sample();
      await S.frames(1);
    }
    D.input('jump', false);
    await S.until('landed', () => {
      sample();
      return player().grounded;
    }, 3);
    D.input('move', [0, 0]);
    await S.frames(10);
    onStep = player().pos[1] > 0.15;
  }
  if (!onStep) return fail(`Haru could not get onto the line step (${r2(player().pos)})`, { quote });
  note(`on the step at ${r2(player().pos)}`);
  await goto([0.52, 0.2, 2.95], { each: sample, tol: 0.05, mag: 0.4 });
  // Stand, then turn on the spot to face along the pole (a Weighty rat that turns while moving swings wide off it).
  D.input('move', [0, 0]);
  for (let i = 0; i < 20; i++) {
    sample();
    await S.frames(1);
  }
  note(`at the pole's end at ${r2(player().pos)}`);
  let balanced = false;
  for (let i = 0; i < 900; i++) {
    const p = player();
    if (p.mode === 'balance') balanced = true;
    if (balanced && p.mode !== 'balance' && p.mode !== 'air' && p.pos[0] > 2.3) break;
    stick(1, (2.95 - p.pos[2]) * 3, p.mode === 'balance' ? 0.8 : 0.45);
    if (p.mode === 'balance' && p.pos[0] > 1.0 && p.pos[0] < 1.2 && !log.some((l) => l.includes('on the pole'))) {
      note(`on the pole at ${r2(p.pos)}`);
      await S.shot('rival_tail_line');
    }
    sample();
    await S.frames(1);
  }
  if (!balanced) return fail(`Haru never got onto the pole (${r2(player().pos)}, mode ${player().mode})`, { quote });
  await goto(anchor('pocket_hide'), { each: sample, mag: 0.6 });
  note(`over the pole and hiding at ${r2(player().pos)}`);
  // The shot of them waiting (or, if they give up first, of the moment they do).
  await S.until('both grunts waiting before the pole', () => {
    sample();
    const a = rat('grunt_1');
    const b = rat('grunt_2');
    const waiting = (r) => r && r.mode === 'tail' && r.tail && r.tail.block && r.speed < 0.05;
    return (waiting(a) && waiting(b)) || since(tB, 'rival:lost').length > 0;
  }, 12);
  D.hud(false);
  D.region('aiCones', { on: false });
  D.setCamera({ pos: [0.15, 0.42, 1.95], target: [0.72, 0.2, 2.9] });
  await S.frames(3);
  await S.shot('rival_tail_line_wait');
  D.hud(true);
  D.region('aiCones', { on: true });
  const lostB = await waitLost(tB, 'balance line');
  const blockedB = since(tB, 'rival:blocked').map((e) => e.data);
  const barksB = since(tB, 'rival:bark').map((e) => `${e.data.id}:${e.data.state}`);
  note(`part B rival:lost ${JSON.stringify(lostB)}; blocked ${JSON.stringify(blockedB)}; barks ${barksB.join(' ')}`);
  await S.waitSim(1.5);
  const walkOffB = ['grunt_1', 'grunt_2'].map((id) => ({ id, mode: rat(id)?.mode, speed: rat(id)?.speed }));
  const attacksB = since(tB, 'rival:attack').length;
  const hurtB = since(tB, 'player:hurt').length;

  // ---- The numbers.
  const band = (part, key) => samples.filter((s) => s.part === part).map((s) => s[key]).filter((v) => typeof v === 'number');
  const range = (xs) => (xs.length ? [Math.min(...xs), Math.max(...xs)] : null);
  const metrics = {
    gapA: { grunt_1: range(band('A', 'gap1')), grunt_2: range(band('A', 'gap2')) },
    gapB: { grunt_1: range(band('B', 'gap1')), grunt_2: range(band('B', 'gap2')) },
    distA: { grunt_1: range(band('A', 'd1')), grunt_2: range(band('A', 'd2')) },
    distB: { grunt_1: range(band('B', 'd1')), grunt_2: range(band('B', 'd2')) },
    quoteA: quote.A,
    quoteB: quote.B,
    stop: { at: +(tStop - sA).toFixed(2), grunt_1: { speed: stopRow.g1.speed, gap: stopRow.g1.tail.gap }, grunt_2: { speed: stopRow.g2.speed, gap: stopRow.g2.tail.gap } },
    lostA,
    lostB,
    blockedA,
    blockedB,
    barks: { A: [...new Set(barksA)], B: [...new Set(barksB)] },
    walkOff: { A: walkOffA, B: walkOffB },
    attacks: attacksA + attacksB,
    hurt: hurtA + hurtB,
  };
  note(`trail gaps A ${JSON.stringify(metrics.gapA)} B ${JSON.stringify(metrics.gapB)}; straight A ${JSON.stringify(metrics.distA)} B ${JSON.stringify(metrics.distB)}`);
  for (const [part, g] of [['A', metrics.gapA], ['B', metrics.gapB]]) {
    for (const [id, r] of Object.entries(g)) {
      if (!r) return fail(`part ${part}: no gap samples for ${id}`, { metrics });
      if (r[0] < 3 || r[1] > 5) return fail(`part ${part}: ${id} kept ${r[0]} to ${r[1]} m behind on the trail (want 3 to 5)`, { metrics });
    }
  }
  for (const [part, g] of [['A', metrics.distA], ['B', metrics.distB]]) {
    for (const [id, r] of Object.entries(g)) {
      if (r[0] < 3 || r[1] > 5) return fail(`part ${part}: ${id} was ${r[0]} to ${r[1]} m from Haru in a straight line (want 3 to 5)`, { metrics });
    }
  }
  for (const r of [stopRow.g1, stopRow.g2]) if (r.speed > 0.05) return fail(`${r.id} did not stop when Haru stopped (speed ${r.speed})`, { metrics });
  if (metrics.attacks > 0 || metrics.hurt > 0) return fail(`a tailing grunt attacked (${metrics.attacks} attacks, ${metrics.hurt} hits)`, { metrics });
  const lostOk = (list, why) => ['grunt_1', 'grunt_2'].every((id) => list.some((e) => e.id === id && e.was === 'tail' && e.why === why && e.unseen >= 5));
  if (!lostOk(lostA, 'too_big') || !lostA.every((e) => e.gap === 'pocket_gap')) return fail(`part A: not both lost too_big at pocket_gap (${JSON.stringify(lostA)})`, { metrics });
  if (!lostOk(lostB, 'balance_line')) return fail(`part B: not both lost balance_line (${JSON.stringify(lostB)})`, { metrics });
  if (![...barksA, ...barksB].some((b) => b.endsWith(':taunt'))) return fail('no taunt bark after the lose', { metrics });
  if (![...walkOffA, ...walkOffB].every((w) => w.mode === 'return' || w.mode === 'idle')) return fail(`they did not walk off (${JSON.stringify([...walkOffA, ...walkOffB])})`, { metrics });
  return { ok: true, metrics, summary: metrics, log };
};

const thiefCase = async () => {
  // ---- Part 1: the bot follows the thief to his goal (input only: it reads the read only rivals snapshot).
  await S.freshStart('thief_haru', 0.5);
  D.region('health', { refill: true });
  D.region('rivals', { op: 'remove' });
  const t1 = mark();
  const s1 = now();
  D.region('rivals', { op: 'spawn', rats: [{ id: 'thief', kind: 'thief', anchor: 'thief_start', run: 'thief', carry: 'capsule' }] });
  const route = rat('thief').run.points;
  note(`thief spawned with the capsule: ${route.length} route points, ${rat('thief').run.length} m`);
  let i = 1;
  const behind = [];
  let shotRun = false;
  let shotHop = false;
  let shotGoal = false;
  // Arc of each route point (the hop onto the line step is the 9th point).
  const cum = [0];
  for (let k = 1; k < route.length; k++) cum.push(cum[k - 1] + flat(route[k - 1].at, route[k].at));
  /** A fixed camera shot, then the follow camera back on the same move yaw (the bot steers by it). */
  const fixedShot = async (name, pose) => {
    const yaw = D.region('cameraYaw');
    D.hud(false);
    D.region('aiCones', { on: false });
    D.setCamera(pose);
    await S.frames(2);
    await S.shot(name);
    D.hud(true);
    D.region('aiCones', { on: true });
    D.region('cameraPlace', { camYaw: yaw });
  };
  for (let n = 0; n < 60 * 60; n++) {
    const th = rat('thief');
    if (!th || th.mode === 'gone' || since(t1, 'thief:goal').length) break;
    const p = player().pos;
    behind.push(th.run.behind);
    // The next route point; a hop point is jumped onto, a corner is taken at a walk.
    let q = route[i];
    while (q && flat(p, q.at) < (q.move === 'hop' ? 0.16 : 0.3) && i < route.length - 1) q = route[++i];
    if (!q) break;
    const d = flat(p, q.at);
    const next = route[i + 1];
    const turn = next ? Math.abs(Math.atan2(Math.sin(Math.atan2(next.at[0] - q.at[0], next.at[2] - q.at[2]) - Math.atan2(q.at[0] - p[0], q.at[2] - p[2])), Math.cos(Math.atan2(next.at[0] - q.at[0], next.at[2] - q.at[2]) - Math.atan2(q.at[0] - p[0], q.at[2] - p[2])))) : 0;
    const corner = d < 0.9 && turn > 0.9;
    const hopNear = q.move === 'hop' && d < 0.42 && player().grounded && player().pos[1] < q.at[1] - 0.05;
    D.input('sprint', !corner && q.move !== 'hop' && d > 0.5);
    if (hopNear) {
      D.input('jump', true);
      for (let k = 0; k < 12; k++) {
        const pp = player().pos;
        stick(q.at[0] - pp[0], q.at[2] - pp[2], 0.8);
        await S.frames(1);
      }
      D.input('jump', false);
      continue;
    }
    stick(q.at[0] - p[0], q.at[2] - p[2], corner ? 0.7 : 1);
    // The game camera with the thief ahead of Haru (within 2.4 m and near the middle of the view).
    const yawNow = D.region('cameraYaw');
    const toThief = Math.atan2(th.pos[0] - p[0], th.pos[2] - p[2]);
    const off = Math.abs(Math.atan2(Math.sin(toThief - yawNow), Math.cos(toThief - yawNow)));
    if (!shotRun && flat(p, th.pos) < 2.4 && off < 0.4 && th.run.s > 2) {
      shotRun = true;
      await S.shot('thief_chase_run');
    }
    // The thief hopping onto the line step with the capsule in his mouth, from a fixed camera beside it.
    if (!shotHop && th.run.s > cum[8] + 0.15 && th.run.s < cum[9] + 0.3) {
      shotHop = true;
      await fixedShot('thief_chase_hop', { pos: [-0.25, 0.3, 2.5], target: [0.5, 0.2, 2.86] });
    }
    // Nearly at his goal behind the crate stack.
    if (!shotGoal && th.run.s > th.run.length - 1.1) {
      shotGoal = true;
      await fixedShot('thief_chase_goal', { pos: [-2.55, 0.38, 2.15], target: [-3.3, 0.05, 1.0] });
    }
    await S.frames(1);
  }
  D.input('sprint', false);
  D.input('move', [0, 0]);
  const goal = since(t1, 'thief:goal')[0] || (await S.until('thief:goal', () => since(t1, 'thief:goal')[0], 8));
  const lost1 = since(t1, 'thief:lost');
  const chase1 = { start: since(t1, 'chase:start').map((e) => e.data), end: since(t1, 'chase:end').map((e) => e.data) };
  const goalAt = anchor('thief_goal');
  const follow = { at: +(goal.t - s1).toFixed(2), behindAtGoal: goal.data.behind, haruToGoal: +flat(player().pos, goalAt).toFixed(2), maxBehind: +Math.max(...behind).toFixed(2), lost: lost1.length, chase: chase1 };
  note(`followed to the goal in ${follow.at} s: thief:goal ${JSON.stringify(goal.data)}; Haru ${follow.haruToGoal} m from the goal; most behind ${follow.maxBehind} m; chase ${JSON.stringify(chase1)}`);
  await S.waitSim(0.3);

  // ---- Part 2: Haru stands still: more than 8 m behind for 6 s fires thief:lost.
  await S.freshStart('thief_haru', 0.5);
  D.region('rivals', { op: 'remove' });
  const t2 = mark();
  const s2 = now();
  D.region('rivals', { op: 'spawn', rats: [{ id: 'thief', kind: 'thief', anchor: 'thief_start', run: 'thief', carry: 'capsule' }] });
  let over8 = null;
  const lostEv = await S.until('thief:lost', () => {
    const th = rat('thief');
    if (over8 === null && th && th.run.behind > 8) over8 = now();
    return since(t2, 'thief:lost')[0];
  }, 30);
  const tLost = lostEv.t;
  const still = { over8: +(over8 - s2).toFixed(2), lostAt: +(tLost - s2).toFixed(2), after8: +(tLost - over8).toFixed(2), lost: lostEv.data, haruMoved: +flat(player().pos, anchor('thief_haru')).toFixed(3), chaseEnd: since(t2, 'chase:end').map((e) => e.data) };
  note(`stood still: more than 8 m behind after ${still.over8} s, thief:lost at ${still.lostAt} s (${still.after8} s later): ${JSON.stringify(lostEv.data)}; chase end ${JSON.stringify(still.chaseEnd)}`);
  const metrics = { follow, still };
  if (!goal) return fail('the thief never reached his goal', { metrics });
  if (lost1.length > 0) return fail('the bot lost the thief', { metrics });
  if (follow.haruToGoal > 5) return fail(`Haru was ${follow.haruToGoal} m from the goal when the thief got there`, { metrics });
  if (!chase1.start.length || !chase1.end.some((e) => e.outcome === 'won')) return fail(`chase events wrong (${JSON.stringify(chase1)})`, { metrics });
  if (still.after8 < 5.9 || still.after8 > 6.2) return fail(`thief:lost came ${still.after8} s after Haru fell 8 m behind (want 6 s)`, { metrics });
  if (still.haruMoved > 0.05) return fail(`Haru moved ${still.haruMoved} m while standing still`, { metrics });
  if (!still.chaseEnd.some((e) => e.outcome === 'lost')) return fail('no chase:end lost', { metrics });
  return { ok: true, metrics, summary: metrics, log };
};

// A wait that times out fails with the rivals' snapshot and the log (not a bare page error).
try {
  if (C.case === 'tail') return await tailCase();
  if (C.case === 'thief') return await thiefCase();
} catch (e) {
  return fail(String((e && e.message) || e), { player: player() });
}
return fail(`unknown case ${C.case}`);
