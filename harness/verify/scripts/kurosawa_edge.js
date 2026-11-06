// P6-027: the wind at the roof's gap and on the guy wire, real input only after staging. Page side (async function body), lockstep, night storm.
//   1 A rat standing at the gap with no sneak in a gust is carried out through it (player:blown_off) and lands on the frame under the edge.
//   2 The strut brings him back up to the roof.
//   3 A sneaking rat at the gap holds through a whole gust: his feet stay on the roof.
//   4 A rat running the guy wire in a gust with sprint held is thrown off; a rat walking it with no lean is thrown off too.
//   5 A rat off the frame falls into the kill volume: a knock out.
// FAILS when any of these does not happen. Shots kurosawa_edge_*.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const P = Math.PI;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const now = () => S.clock().t;
const since = (t, type) => D.events().filter((e) => e.t > t && e.type === type);
const summary = {};
const camYaw = () => D.region('cameraYaw');
const stick = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz);
  const yaw = camYaw();
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag]);
};
const stop = () => D.input('move', [0, 0]);
const clear = () => {
  stop();
  for (const k of ['sneak', 'sprint', 'jump']) D.input(k, false);
};
const fail = (reason) => ({ ok: false, reason: `${reason} | at ${r2(pos())} ${mode()}`, log, summary });
const untilPhase = async (phase, simSec = 12) => {
  const t0 = now();
  while (now() - t0 < simSec) {
    const z = D.region('gusts')?.zones?.[0];
    if (z && z.phase === phase) return true;
    await S.frames(1);
  }
  return false;
};
try {
  if (D.state().region !== 'kurosawa_hq') return fail('region is not kurosawa_hq');
  D.ui('setting', { path: 'access.subtitles', value: false });
  clear();
  // ---- 1: no sneak at the gap: out through it.
  D.region('gusts', { seek: 'warning', offset: -0.05 });
  D.region('cameraPlace', { feet: [19.5, 0, 2.2], yaw: -P / 2, pitch: 0.15 });
  const t1 = now();
  if (!(await untilPhase('gust'))) return fail('no gust came');
  await S.shot('kurosawa_edge_gust');
  await S.until('the rat lands on the frame', () => pos()[1] < -1.2 && mode() === 'ground' && player().grounded, 6);
  summary.blownOff = since(t1, 'player:blown_off').length;
  log.push(`1: on the frame at ${JSON.stringify(r2(pos()))}, blown_off events ${summary.blownOff}`);
  if (!summary.blownOff) return fail('no player:blown_off');
  await S.waitSim(0.3);
  await S.shot('kurosawa_edge_frame');
  // ---- 2: back up the strut.
  D.region('gusts', { seek: 'quiet' });
  const t2 = now();
  for (let i = 0; i < 1800 && !/climb|pole/.test(mode()); i++) {
    stick(20.08 - pos()[0], 2.2 - pos()[2], 0.7);
    await S.frames(1);
  }
  if (!/climb|pole/.test(mode())) return fail('never took the strut');
  for (let i = 0; i < 1800; i++) {
    if (mode() === 'ground' && player().grounded && pos()[1] > -0.1) break;
    D.input('move', [0, 1]);
    await S.frames(1);
  }
  stop();
  summary.strutSeconds = +(now() - t2).toFixed(2);
  log.push(`2: back on the roof at ${JSON.stringify(r2(pos()))} in ${summary.strutSeconds} s`);
  if (!(pos()[1] > -0.1)) return fail('not back on the roof');
  // ---- 3: braced at the gap: he holds.
  D.region('gusts', { seek: 'warning', offset: -0.05 });
  D.region('cameraPlace', { feet: [19.45, 0, 2.2], yaw: -P / 2, pitch: 0.15 });
  D.input('sneak', true);
  await S.frames(4);
  await untilPhase('gust');
  const t3 = now();
  let lowest = 0;
  while (now() - t3 < 1.7) {
    lowest = Math.min(lowest, pos()[1]);
    await S.frames(1);
  }
  D.input('sneak', false);
  summary.bracedLowest = +lowest.toFixed(3);
  log.push(`3: braced, lowest ${lowest.toFixed(3)} at ${JSON.stringify(r2(pos()))}`);
  if (lowest < -0.05) return fail('a sneaking rat went out through the gap');
  // ---- 4: the guy wire in a gust: at the gallop and at a walk with no lean, each from the block.
  for (const [name, sprint] of [['gallop', true], ['walk', false]]) {
    clear();
    D.region('gusts', { seek: 'quiet' });
    D.region('cameraPlace', { feet: [15.05, 0.34, 9.62], yaw: 0.14, pitch: 0.2 });
    await S.waitSim(0.3);
    let thrown = null;
    const t4 = now();
    let on = false;
    for (let i = 0; i < 3000; i++) {
      const p = pos();
      if (mode() === 'balance') {
        if (!on) {
          on = true;
          // On the wire: bring the gust on now.
          D.region('gusts', { seek: 'gust', offset: 0.05 });
        }
      } else if (on) {
        thrown = mode();
        break;
      }
      if (now() - t4 > 12) break;
      D.input('sprint', sprint);
      // Stick along the wire, a slow pace on the walk so the gust catches him on it.
      stick(15.62 - p[0], 13.7 - p[2], sprint ? 1 : 0.42);
      await S.frames(1);
    }
    clear();
    summary[`thrown_${name}`] = thrown;
    log.push(`4 ${name}: on the wire ${on}, off as ${thrown} at ${JSON.stringify(r2(pos()))} after ${(now() - t4).toFixed(2)} s`);
    if (!on) return fail(`${name}: never on the wire`);
    if (thrown === null || pos()[1] > 1.75) return fail(`${name}: the gust did not throw him off`);
    await S.waitSim(1.0);
  }
  // ---- 5: off the frame: a knock out.
  clear();
  D.region('gusts', { seek: 'quiet' });
  D.region('cameraPlace', { feet: [20.8, -1.3, 2.2], yaw: P / 2, pitch: 0.2 });
  const t5 = now();
  for (let i = 0; i < 600; i++) {
    if (pos()[0] > 21.1) break;
    stick(1, 0, 0.8);
    await S.frames(1);
  }
  stop();
  await S.until('the knock out', () => since(t5, 'player:kill').length > 0 || since(t5, 'player:knockout').length > 0 || since(t5, 'player:hurt').length > 0 || pos()[1] > -1, 8).catch(() => null);
  const evs = D.events().filter((e) => e.t > t5 && /player:(kill|knock|hurt|respawn|fell)/.test(e.type)).map((e) => e.type);
  summary.fall = [...new Set(evs)];
  log.push(`5: ${JSON.stringify(summary.fall)} at ${JSON.stringify(r2(pos()))}`);
  if (!evs.length) return fail('no knock out past the frame');
  return { ok: true, log, summary };
} catch (e) {
  return fail(`threw: ${e && e.message}`);
}
