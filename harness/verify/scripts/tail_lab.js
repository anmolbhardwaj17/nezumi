// Tail a human (P4-013, GAME.md "Chapter 3 systems": Tail a human). Page-side: the body of an async function. Rules (VERIFY.md
// autopilot): the rat is driven ONLY through window.__nezumi.debug.input (move, sneak, sprint); the script reads state, events,
// region('tail') (read only), region('anchorPos') and region('cameraYaw'). Setups: respawn on an anchor and Mori spawned with
// region('aiSpawn') (a fresh tail meter each time). The camera is placed only for one still (setCamera, then cameraPlace).
// Region test_street_long at dusk: Mori (`mori`, tail: true) walks the road from tail_0 (z 8.5) to tail_4 (z 42).
//   A  the bot follows him 7 to 9 m back for 30 m of his walk (he looks back on his schedule: the bot stands still then): the
//      meter stays green the whole way (bands logged every 2 s, every tail:band event quoted).
//   B  a fresh start; the bot stands still: amber past 12 m, red past 16 m (why lost), tail:fail lost 5 s after the red.
//   C  a fresh start with Haru in front of him: walking about in his view within 3 m is red (why in_view), he notices (suspicious,
//      stops), goes alert: tail:fail seen.
// Shots: tail_meter_green, tail_meter_amber, tail_meter_red (HUD on, a demo objective so the meter sits under the tracker),
// tail_lab_mori (Mori from behind, the bot's view of him).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log, summary: log.slice(-12).join(' | ') });
const r2 = (n) => Math.round(n * 100) / 100;
const tail = () => D.region('tail');
const meter = () => tail().meter;
const mori = () => tail().target;
const anchor = (name) => D.region('anchorPos', { name });
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const now = () => S.clock().t;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const stop = () => {
  D.input('move', [0, 0]);
  D.input('sprint', false);
};
const why = () => {
  const m = meter();
  const g = mori();
  return `rat ${JSON.stringify(pos().map(r2))}, meter ${m ? `${m.band}/${m.why} ${m.dist} m unseen ${m.unseen} red ${m.redFor}${m.failed ? ` failed ${m.failed}` : ''}` : 'none'}, mori ${g ? `${g.state} at ${JSON.stringify(g.pos)} ${g.tail ? `${g.tail.phase} next ${g.tail.next}` : ''}` : 'none'}`;
};
const until = (what, fn, simSec = 30) => S.until(what, fn, simSec, { ctx: why });
const quote = (e) => `@${e.t.toFixed(2)}s ${e.type} ${e.type === 'tail:band' ? `${e.data.from}>${e.data.to} (${e.data.why}) ${e.data.dist} m unseen ${e.data.unseen} s` : e.type === 'tail:fail' ? `${e.data.why} ${e.data.dist} m` : e.type === 'tail:look' ? `${e.data.phase} #${e.data.index} at z ${r2(e.data.pos[2])}` : JSON.stringify(e.data)}`;
const ROUTE = ['tail_0', 'tail_1', 'tail_2', 'tail_3', 'tail_4'];
const spawnMori = () => {
  D.region('aiRemove', { id: 'mori' });
  if (!D.region('aiSpawn', { spec: { id: 'mori', archetype: 'mori', route: ROUTE, tail: { seed: 'tail_lab' } } })) throw new Error('Mori did not spawn');
};
const hudShot = async (name) => {
  await S.frames(2);
  await S.shot(name);
};

try {
  D.timeScale(SCALE);
  D.ui('setting', { path: 'access.subtitles', value: false });
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'test_street_long') return fail(`region is ${D.state().region}, not test_street_long`);
  D.ui('demoObjective', { title: 'Tail Lab', text: 'Follow Mori without being seen', step: 1, total: 1 });

  // ---- A: follow 30 m of his walk, 7 to 9 m back, still while he looks back.
  if (!D.respawn('tail_rat')) return fail('no anchor tail_rat');
  spawnMori();
  await S.waitSim(0.3);
  if (!meter()) return fail(`no tail meter after the spawn (${why()})`);
  const eA = mark();
  const z0 = mori().pos[2];
  let nextLog = now();
  let greenShot = false;
  let moriShot = false;
  const bandsA = [];
  for (;;) {
    const g = mori();
    const m = meter();
    if (!g || !m) return fail(`A: lost the meter or Mori (${why()})`);
    if (g.pos[2] - z0 >= 30) break;
    if (now() - eA > 80) return fail(`A: Mori did not walk 30 m in 80 s (${why()})`);
    const p = pos();
    const d = flat(p, g.pos);
    const looking = g.tail && (g.tail.phase === 'look' || g.tail.phase === 'tell');
    // Keep 7 to 9 m back, walking straight at him; stand still while he looks back.
    if (looking || d < 7.4) stop();
    else move(g.pos[0] - p[0], g.pos[2] - p[2]);
    if (now() >= nextLog) {
      bandsA.push(`${r2(now() - eA)}s ${m.band} ${r2(d)} m${g.tail ? ` ${g.tail.phase}` : ''}`);
      nextLog += 2;
    }
    if (!greenShot && m.band === 'green' && now() - eA > 4 && !looking) {
      greenShot = true;
      await hudShot('tail_meter_green');
    }
    if (!moriShot && m.band === 'green' && now() - eA > 9 && !looking && d > 7) {
      moriShot = true;
      // The bot's view of him from rat height, a step behind the rat (the street ahead, Mori walking away).
      D.hud(false);
      const yaw0 = camYaw();
      D.setCamera({ pos: [p[0] - 0.25, 0.22, p[2] - 0.9], target: [g.pos[0], 0.9, g.pos[2]] });
      await S.frames(2);
      await S.shot('tail_lab_mori');
      D.region('cameraPlace', { yaw: yaw0 });
      D.hud(true);
    }
    await S.frames(1);
  }
  stop();
  const evA = since(eA).filter((e) => e.type === 'tail:band' || e.type === 'tail:fail' || e.type === 'tail:look');
  note(`A bands every 2 s: ${bandsA.join(', ')}`);
  for (const e of evA) note(`A ${quote(e)}`);
  const looksA = evA.filter((e) => e.type === 'tail:look' && e.data.phase === 'look');
  if (looksA.length < 1) return fail('A: Mori never looked back in 30 m');
  const tellsA = evA.filter((e) => e.type === 'tail:look' && e.data.phase === 'tell');
  note(`A: first look back ${r2(looksA[0].t - eA)} s after the start, its tell ${r2(looksA[0].t - tellsA[0].t)} s before it`);
  if (evA.some((e) => e.type === 'tail:band' || e.type === 'tail:fail')) return fail(`A: the meter left green: ${evA.filter((e) => e.type !== 'tail:look').map(quote).join('; ')}`);
  if (meter().band !== 'green') return fail(`A: the meter ends ${meter().band}`);
  note(`A: followed Mori ${r2(mori().pos[2] - z0)} m, green all the way`);

  // ---- B: a fresh start; the bot stands still while he walks away.
  if (!D.respawn('tail_rat')) return fail('no anchor tail_rat');
  spawnMori();
  await S.waitSim(0.3);
  const eB = mark();
  let amberShot = false;
  let redShot = false;
  for (;;) {
    const m = meter();
    if (m.failed) break;
    if (now() - eB > 40) return fail(`B: no fail in 40 s (${why()})`);
    if (!amberShot && m.band === 'amber' && m.dist > 13) {
      amberShot = true;
      await hudShot('tail_meter_amber');
    }
    if (!redShot && m.band === 'red' && m.redFor > 1.2) {
      redShot = true;
      await hudShot('tail_meter_red');
    }
    await S.frames(1);
  }
  const evB = since(eB).filter((e) => e.type === 'tail:band' || e.type === 'tail:fail');
  for (const e of evB) note(`B ${quote(e)}`);
  const toAmber = evB.find((e) => e.type === 'tail:band' && e.data.to === 'amber');
  const toRed = evB.find((e) => e.type === 'tail:band' && e.data.to === 'red');
  const failB = evB.find((e) => e.type === 'tail:fail');
  if (!toAmber || toAmber.data.why !== 'far' || toAmber.data.dist <= 12 || toAmber.data.dist > 12.2) return fail(`B: amber not at 12 m (${toAmber ? quote(toAmber) : 'none'})`);
  if (!toRed || toRed.data.why !== 'lost' || toRed.data.dist <= 16 || toRed.data.dist > 16.2) return fail(`B: red not at 16 m (${toRed ? quote(toRed) : 'none'})`);
  if (!failB || failB.data.why !== 'lost') return fail(`B: no tail:fail lost (${failB ? quote(failB) : 'none'})`);
  const redToFail = failB.t - toRed.t;
  note(`B: amber at ${toAmber.data.dist} m, red at ${toRed.data.dist} m, tail:fail lost ${r2(redToFail)} s after the red`);
  if (Math.abs(redToFail - 5) > 0.1) return fail(`B: the fail came ${r2(redToFail)} s after the red, not 5`);
  if (!amberShot || !redShot) return fail('B: missed the amber or red still');

  // ---- C: a fresh start with Haru in front of him: walking about in his view within 3 m.
  D.ui('demoObjective', { title: 'Tail Lab', text: 'Do not let him see you', step: 1, total: 1 });
  if (!D.respawn('tail_front')) return fail('no anchor tail_front');
  spawnMori();
  await S.waitSim(0.3);
  const eC = mark();
  let side = 1;
  let inViewSeen = null;
  for (;;) {
    const m = meter();
    const g = mori();
    if (m.failed) break;
    if (now() - eC > 30) return fail(`C: no fail in 30 s (${why()})`);
    if (!inViewSeen && m.why === 'in_view') inViewSeen = { t: now() - eC, dist: m.dist };
    const p = pos();
    const d = flat(p, g.pos);
    // Pace across his path 2 to 2.8 m in front of him (walking keeps the rat easy to see).
    const ahead = [g.pos[0] + side * 0.6, g.pos[2] + 2.4];
    D.input('sprint', true);
    if (d < 2 || Math.abs(p[0] - ahead[0]) < 0.12) side = -side;
    move(ahead[0] - p[0], ahead[1] - p[2]);
    await S.frames(1);
  }
  stop();
  const evC = since(eC).filter((e) => e.type === 'tail:band' || e.type === 'tail:fail' || (e.type === 'ai:state' && e.data.id === 'mori'));
  for (const e of evC) note(`C ${quote(e)}`);
  const failC = evC.find((e) => e.type === 'tail:fail');
  if (!inViewSeen) return fail('C: never red in_view within 3 m');
  note(`C: red in_view ${r2(inViewSeen.t)} s in at ${inViewSeen.dist} m`);
  if (!failC || failC.data.why !== 'seen') return fail(`C: no tail:fail seen (${failC ? quote(failC) : 'none'})`);
  if (!evC.some((e) => e.type === 'ai:state' && e.data.to === 'alert')) return fail('C: Mori never went alert');
  if (!evC.some((e) => e.type === 'tail:band' && e.data.to === 'red' && e.data.why === 'in_view')) return fail('C: no red band for in_view');

  stop();
  D.ui('demoObjective', {});
  return { ok: true, log, summary: log.filter((l) => /A:|B:|C:/.test(l)).join(' | ') };
} catch (e) {
  stop();
  return fail(String(e && e.message ? e.message : e));
}
