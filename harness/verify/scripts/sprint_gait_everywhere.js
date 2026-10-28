// P4-072: sprint is always the bounding gallop. Holds sprint about 3 s of sim in every main region (den, ramen_kitchen,
// back_alley, shotengai, rooftops, inari_shrine, sento) and on move_course: the open run lane, a 10 degree ramp up and
// down, a wet floor, carrying a pup, a balance line (the 1.4 m/s line sprint), at low stamina (then the stamina runs out:
// a tired trot), and as young Tetsu. The gait probe (`region('gaitProbe')`) records every animator frame while sprint is
// active: the gait state (must be 'run' in every judged frame), the touch downs (pairs land together, front pair then
// hind pair) and the flight (all four feet up). Each case is quoted in the log. Rules (VERIFY.md autopilot): the rat moves
// only through debug.input; respawn, loadRegion, playAs, pupCarry, the stamina bar and the probe's ramp and wet patch
// (colliders on the run lane) are setup. Sim time waits (lockstep).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const problems = [];
const cases = {};
const player = () => D.state().player;
const r2 = (n) => Math.round(n * 100) / 100;

function stickToward(w) {
  const c = D.region('cameraYaw');
  const f = [Math.sin(c), Math.cos(c)];
  const rt = [-Math.cos(c), Math.sin(c)];
  return [w[0] * rt[0] + w[1] * rt[1], w[0] * f[0] + w[1] * f[1]];
}
const angDiff = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

function release() {
  D.input('move', [0, 0]);
  D.input('sprint', false);
  D.input('sneak', false);
}

/**
 * Sprints from where the rat stands for `seconds` of sim. `heading` (world yaw) or the longest open run; `steer` keeps it
 * in open floor (when less than 1.2 m is clear ahead it turns to the clearest heading, nearest first). Returns the probe's
 * summary plus what the run did.
 */
async function sprint(name, o = {}) {
  release();
  await S.until(`${name}: the rat on the ground`, () => player() && player().grounded, 8);
  await S.waitSim(0.4);
  let heading = typeof o.heading === 'number' ? o.heading : D.region('gaitProbe', { op: 'open', reach: 6 }).yaw;
  const steer = o.steer !== false;
  const seconds = o.seconds ?? 3;
  D.region('gaitProbe', { op: 'start' });
  D.input('sprint', true);
  const t0 = D.clock().t;
  let tCheck = t0;
  let turns = 0;
  let exhaustedAt = null;
  let tired = null;
  while (D.clock().t - t0 < seconds) {
    const now = D.clock().t;
    if (steer && now - tCheck >= 0.1) {
      tCheck = now;
      const open = D.region('gaitProbe', { op: 'open', reach: 3, all: true });
      const ahead = open.all.reduce((b, x) => (angDiff(x.yaw, heading) < angDiff(b.yaw, heading) ? x : b), open.all[0]);
      if (ahead.dist < 1.2) {
        const ok = open.all.filter((x) => x.dist >= 2).sort((a, b) => angDiff(a.yaw, heading) - angDiff(b.yaw, heading));
        heading = (ok[0] ?? open).yaw;
        turns++;
      }
    }
    D.input('move', stickToward([Math.sin(heading), Math.cos(heading)]));
    const p = player();
    if (o.watchTired && p.exhausted && exhaustedAt === null) exhaustedAt = now;
    if (o.watchTired && exhaustedAt !== null && tired === null && now - exhaustedAt >= 0.8) {
      tired = { ratState: p.ratState, speed: r2(D.region('playerInfo').speed ?? 0), tired: D.region('gaitProbe').tired };
      if (o.tiredShot) await S.shot(o.tiredShot);
    }
    await S.frames(1);
  }
  const s = D.region('gaitProbe');
  D.region('gaitProbe', { op: 'stop' });
  release();
  const p = player();
  const row = { gallop: s.gallop, gallopShare: s.gallopShare, states: s.states, pairShare: s.pairShare, orderShare: s.orderShare, flightShare: s.flightShare, rate: s.rate, speed: s.speed, downs: s.downs, blocks: s.blocks.slice(0, 24), seconds: s.seconds, skids: s.skids, noIk: s.noIk, carryLow: s.carryLow, turns, variant: p.variant ?? 'haru', mode: p.mode };
  if (tired) {
    row.tiredTrot = tired;
    log.push(`${name}: stamina out ${r2(exhaustedAt - t0)} s in; 0.8 s later ${tired.ratState} at ${tired.speed} m/s, tired look weight ${tired.tired}`);
  }
  cases[name] = row;
  log.push(`${name}: ${s.gallop ? 'GALLOP' : 'NOT GALLOP'} states ${JSON.stringify(s.states)} pairs ${s.pairShare} order ${s.orderShare} (front pair, hind pair alternating: ${s.blocks.slice(0, 12)}) flight ${s.flightShare} ${s.rate} cycles/s at ${s.speed} m/s (${s.seconds} s judged, ${turns} turns, ${s.skids} skid frames${s.noIk ? `, IK off ${s.noIk} frames ${JSON.stringify(s.noIkAt)}` : ''})`);
  if (!s.gallop) problems.push(`${name}: not a clean gallop (states ${JSON.stringify(s.states)}, pairs ${s.pairShare}, order ${s.orderShare}, downs ${s.downs}, no IK ${s.noIk})`);
  if (s.seconds < (o.minSeconds ?? 1.5)) problems.push(`${name}: only ${s.seconds} s of sprint judged`);
  return row;
}

async function load(region, extra = {}) {
  await D.loadRegion(region, { time: 'night', weather: 'clear', ...extra });
  await S.until(`${region} loaded with the rat on the ground`, () => D.state().region === region && player() && player().grounded, 30);
  await S.waitSim(0.3);
}

try {
  // ---- Every main region, from an anchor with open floor ahead (picked by the probe's open run, P4-072 survey).
  const regions = [
    ['den', 'a_bridge_west'],
    ['ramen_kitchen', 'kit_start'],
    ['back_alley', 'ac_units'],
    ['shotengai', 'ramen_noren'],
    ['rooftops', 'start'],
    ['inari_shrine', 'fox_statue_left'],
    ['sento', 'bucket_stack'],
  ];
  for (const [region, anchor] of regions) {
    await load(region);
    if (!D.respawn(anchor)) problems.push(`${region}: no anchor ${anchor}`);
    await sprint(region);
  }

  // ---- move_course: the open lane, a ramp, a wet floor, a pup in the mouth, a balance line, low stamina.
  await load('move_course');
  D.respawn('s_run_lane');
  await sprint('lane', { heading: 0, steer: false });
  D.region('gaitProbe', { op: 'stage', what: 'ramp' });
  D.respawn('s_run_lane');
  const ramp = await sprint('slope', { heading: 0, steer: false });
  D.region('gaitProbe', { op: 'stage', what: null });
  D.region('gaitProbe', { op: 'stage', what: 'wet' });
  D.respawn('s_run_lane');
  await sprint('wet_floor', { heading: 0, steer: false });
  D.region('gaitProbe', { op: 'stage', what: null });
  D.respawn('s_run_lane');
  await S.waitSim(0.3);
  const pup = D.region('pupCarry', { take: true });
  if (!pup || !pup.carrying) problems.push(`carry_pup: the pup was not taken (${JSON.stringify(pup)})`);
  await sprint('carry_pup', { heading: 0, steer: false });
  if (!player().carrying) problems.push('carry_pup: the pup was dropped during the sprint');
  log.push(`carry_pup: the pup's lowest point over the feet ${cases.carry_pup.carryLow} m over the sprint`);
  if (!(cases.carry_pup.carryLow >= 0.001)) problems.push(`carry_pup: the pup touches or sinks into the floor (lowest ${cases.carry_pup.carryLow} m)`);
  D.region('pupCarry', { remove: true });
  D.respawn('on_pipe');
  await S.waitSim(0.3);
  const onLine = player().mode;
  await sprint('balance_line', { heading: Math.PI / 2, steer: false, seconds: 2.4, minSeconds: 1.2 });
  if (onLine !== 'balance') problems.push(`balance_line: the rat was not on the pipe (mode ${onLine})`);
  D.respawn('s_run_lane');
  await S.waitSim(0.3);
  D.region('gaitProbe', { op: 'stamina', value: 0.3 });
  const low = await sprint('low_stamina', { heading: 0, steer: false, seconds: 3, minSeconds: 1, watchTired: true, tiredShot: 'sprint_gait_tired' });
  if (!low.tiredTrot) problems.push('low_stamina: the stamina never ran out');
  else if (low.tiredTrot.ratState !== 'walk' || !(low.tiredTrot.tired > 0.9)) problems.push(`low_stamina: out of stamina the rat is ${low.tiredTrot.ratState} (tired ${low.tiredTrot.tired}), not a tired trot`);

  // ---- Young Tetsu (the flashback rat) on the lane.
  D.region('playAs', { variant: 'young_tetsu' });
  await load('move_course');
  D.respawn('s_run_lane');
  await sprint('young_tetsu', { heading: 0, steer: false });
  if (cases.young_tetsu.variant !== 'young_tetsu') problems.push(`young_tetsu: the player is ${cases.young_tetsu.variant}`);
  D.region('playAs', { variant: null });
  void ramp;
  return { ok: problems.length === 0, reason: problems.join('; '), log, cases };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log, cases };
} finally {
  release();
  try {
    D.region('gaitProbe', { op: 'stop' });
    D.region('playAs', { variant: null });
  } catch {}
}
