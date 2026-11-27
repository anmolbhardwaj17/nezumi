// Crow lab (P4-006). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is moved ONLY through
// window.__nezumi.debug.input (move, dodge); setups put it on an anchor with respawn (full pips); the script reads state,
// events and region('crows') (read only). Stills hold the sim and place a debug camera, then hand back to the follow camera.
// Region crow_lab (day): an open roof; crow_a circles 7.6 m over the middle; a bed sheet over a drying rack (top 0.44 m) is
// the cover; Karasu perches on a beer crate.
//   A  a rat standing in the open is locked (the HUD crow eye fills), dived (the shadow grows on the spot; shot 0.5 s
//      before impact) and hit: a pip lost, a 0.5 m knockback, events quoted
//   B  a rat under the laundry is never locked or dived in 20 s of sim
//   C  a rat in the open dodges on the telegraph (0.45 s into the dive): the crow misses (why dodge), no pip lost
//   D  locked in the open, the rat walks under the sheet before the dive: the lock breaks (lost, why cover), no dive
//   E  at night the crow roosts on the parapet and never locks a rat in the open
// Shots: crow_lab_lock_eye, crow_lab_dive_shadow (close on the spot), crow_lab_dive_wide (the crow and the spot),
// crow_lab_hit, crow_lab_laundry, crow_lab_dodge, crow_lab_roost.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const REGION = 'crow_lab';
const player = () => D.state().player;
const pos = () => player().pos;
const r2 = (n) => Math.round(n * 100) / 100;
const fail = (reason) => ({ ok: false, reason: `${reason} | ${log.slice(-6).join(' / ')}`, log });
const crow = () => (D.region('crows', { id: 'crow_a' }).crows || [])[0];
const tNow = () => S.clock().t;
const since = (t) => D.events().filter((e) => e.t > t);
const crowEv = (t) => since(t).filter((e) => e.type === 'ai:crow' && e.data.id === 'crow_a');
const line = (t) => crowEv(t).map((e) => `${r2(e.t)} ${e.data.phase}${e.data.why ? `(${e.data.why})` : ''}${e.data.dist !== undefined ? ` d${e.data.dist}` : ''}`).join(', ');
const missionTypes = (t) => since(t).filter((e) => e.type === 'mission:event' && String(e.data.type).startsWith('crow_')).map((e) => e.data.type);
const why = () => {
  const c = crow();
  return `rat ${JSON.stringify(pos().map(r2))} pips ${player().health.pips}, crow ${c ? `${c.mode} t ${c.t} lock ${c.lockT} cd ${c.cooldown} at ${JSON.stringify(c.pos)}` : 'none'}`;
};
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx: why });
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
/** A still from a debug camera on the held step, then the follow camera back. */
const still = async (name, pose) => {
  const yaw0 = camYaw();
  await S.holdNow();
  D.setCamera(pose);
  await S.shot(name);
  D.region('cameraPlace', { yaw: yaw0 });
  S.release();
  await S.frames(2);
};
/** A camera beyond the spot from the crow, at 0.32 m, aimed between the spot and the crow so both are in frame. */
const diveCam = (spot, at) => {
  let dx = spot[0] - at[0];
  let dz = spot[2] - at[2];
  const l = Math.hypot(dx, dz) || 1;
  dx /= l;
  dz /= l;
  const cam = [spot[0] + dx * 3.0 - dz * 0.5, spot[1] + 0.32, spot[2] + dz * 3.0 + dx * 0.5];
  const dir = (p) => {
    const v = [p[0] - cam[0], p[1] - cam[1], p[2] - cam[2]];
    const m = Math.hypot(...v);
    return v.map((x) => x / m);
  };
  const a = dir([spot[0], spot[1] + 0.05, spot[2]]);
  const b = dir(at);
  const mid = [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  return { pos: cam, target: [cam[0] + mid[0] * 3, cam[1] + mid[1] * 3, cam[2] + mid[2] * 3] };
};
/** Holds a step, puts the rat on `anchor` (full pips) and crow_a back on its circle at `theta` (no cooldown), lets
 * `settle` s run. Returns the sim time of the hold (every event of the new setup comes after it). */
/** A close camera on the spot from the side away from the crow (the bird comes in over the rat toward the camera). */
const closeCam = (spot, at, dist = 1.3, h = 0.5) => {
  let dx = spot[0] - at[0];
  let dz = spot[2] - at[2];
  const l = Math.hypot(dx, dz) || 1;
  dx /= l;
  dz /= l;
  return { pos: [spot[0] + dx * dist - dz * 0.35, spot[1] + h, spot[2] + dz * dist + dx * 0.35], target: [spot[0], spot[1] + 0.12, spot[2]] };
};
const fresh = async (anchor, theta, settle = 0.3) => {
  stop();
  const t = await S.holdAt(S.hold().t + 1 / 60);
  if (!D.respawn(anchor)) throw new Error(`no anchor ${anchor}`);
  D.region('crows', { op: 'reset', id: 'crow_a', theta });
  await S.holdAt(t + settle);
  S.release();
  return t;
};

try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.ui('setting', { path: 'access.colorblind', value: false });
  D.timeScale(1);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== REGION) return fail(`region is ${D.state().region}, not ${REGION}`);
  const snap = D.region('crows');
  const c0 = crow();
  if (!c0 || c0.npc) return fail(`no flying crow crow_a: ${JSON.stringify(snap)}`);
  const karasu = (snap.crows || []).find((c) => c.id === 'karasu');
  if (!karasu || !karasu.npc || karasu.look !== 'karasu') return fail(`no perched Karasu: ${JSON.stringify(snap.crows)}`);
  note(`crow_a ${c0.mode} alt ${c0.alt} at ${JSON.stringify(c0.pos)}; karasu ${karasu.mode} at ${JSON.stringify(karasu.pos)}; tuning ${JSON.stringify(snap.tuning)}`);
  // P7-437: a locking crow lines its stoop up lower, CROW.line.height m over the rat (the flatter dive); circling, 6 to 10 m.
  const lo = c0.mode === 'lock' && snap.tuning.line ? snap.tuning.line.height - 0.6 : 6;
  if (c0.alt < lo || c0.alt > 10) return fail(`crow_a ${c0.mode === 'lock' ? 'lines up' : 'circles'} ${c0.alt} m over the roof (${lo} to 10)`);

  // ---- A: a rat standing in the open is dived and hit.
  let t0 = await fresh('open', 3.6);
  const pips0 = player().health.pips;
  await until('crow_a locks on the rat in the open', () => crow().mode === 'lock', 6);
  const lockE = crowEv(t0).find((e) => e.data.phase === 'lock');
  if (!lockE) return fail(`no lock event: ${line(t0)}`);
  const lockT = lockE.t;
  // The HUD eye while it locks (the crow badge), half way through the lock.
  await until('the lock half full', () => crow().lockFill >= 0.5, 2);
  const eyes = (D.ui('state').hud.eyes || []).filter((e) => e.source === 'crow');
  note(`lock eye ${JSON.stringify(eyes)}`);
  if (eyes.length !== 1 || !eyes[0].shown || eyes[0].kind !== 'suspicious') return fail(`no suspicious crow eye on the HUD while locking: ${JSON.stringify(D.ui('state').hud.eyes)}`);
  await S.shot('crow_lab_lock_eye');
  await until('crow_a dives', () => crow().mode === 'dive', 3);
  const diveE = crowEv(t0).find((e) => e.data.phase === 'dive');
  if (!diveE) return fail(`no dive event: ${line(t0)}`);
  const lockLen = diveE.t - lockT;
  note(`lock ${r2(lockLen)} s (lock at ${r2(lockT)}, dive at ${r2(diveE.t)})`);
  if (Math.abs(lockLen - 1.2) > 0.05) return fail(`the lock took ${r2(lockLen)} s, not 1.2`);
  // 0.5 s before impact: the shadow on the spot, half grown.
  await S.holdAt(diveE.t + 0.5);
  const mid = crow();
  note(`0.5 s before impact: diveU ${mid.diveU} spot ${JSON.stringify(mid.spot)} shadow ${JSON.stringify(mid.shadow)} crow at ${JSON.stringify(mid.pos)}`);
  if (!mid.shadow || !mid.shadow.visible || mid.shadow.opacity < 0.4 || Math.hypot(mid.shadow.pos[0] - mid.spot[0], mid.shadow.pos[2] - mid.spot[2]) > 0.01) return fail(`no telegraph shadow on the spot 0.5 s before impact: ${JSON.stringify(mid.shadow)}`);
  D.hud(false);
  const yawA = camYaw();
  D.setCamera(closeCam(mid.spot, mid.pos, 1.15, 0.62));
  await S.shot('crow_lab_dive_shadow');
  D.setCamera(diveCam(mid.spot, mid.pos));
  await S.shot('crow_lab_dive_wide');
  D.hud(true);
  D.region('cameraPlace', { yaw: yawA });
  S.release();
  await until('the strike', () => crowEv(t0).some((e) => e.data.phase === 'hit' || e.data.phase === 'miss'), 2);
  const strike = crowEv(t0).find((e) => e.data.phase === 'hit' || e.data.phase === 'miss');
  const aimE = crowEv(t0).find((e) => e.data.phase === 'aim');
  note(`A events: ${line(t0)}; mission ${missionTypes(t0).join(', ')}`);
  if (strike.data.phase !== 'hit') return fail(`a still rat in the open was not hit: ${line(t0)}`);
  if (!aimE || Math.abs(strike.t - aimE.t - 0.4) > 0.03) return fail(`the spot was not fixed 0.4 s before impact: ${line(t0)}`);
  if (Math.abs(strike.t - diveE.t - 1.0) > 0.03) return fail(`the telegraph did not last 1.0 s: ${line(t0)}`);
  const hitPos = pos().slice();
  await S.waitSim(0.6);
  const pips1 = player().health.pips;
  const hurt = since(t0).filter((e) => e.type === 'player:hurt');
  const knock = Math.hypot(pos()[0] - hitPos[0], pos()[2] - hitPos[2]);
  const fromSpot = Math.hypot(pos()[0] - strike.data.spot[0], pos()[2] - strike.data.spot[2]);
  note(`hit: pips ${pips0} -> ${pips1}; player:hurt ${JSON.stringify(hurt.map((e) => e.data))}; moved ${r2(knock)} m after the strike (now ${r2(fromSpot)} m from the spot)`);
  if (pips1 !== pips0 - 1 || hurt.length !== 1 || !String(hurt[0].data.source).startsWith('crow:')) return fail(`the hit did not take exactly one pip through the damage API (pips ${pips0} -> ${pips1})`);
  if (fromSpot < 0.4 || fromSpot > 0.62) return fail(`knockback left the rat ${r2(fromSpot)} m from the spot (about 0.5)`);
  if (!missionTypes(t0).includes('crow_shadow') || !missionTypes(t0).includes('crow_hit')) return fail(`missing crow_shadow / crow_hit mission events: ${missionTypes(t0)}`);
  await still('crow_lab_hit', { pos: [pos()[0] + 1.1, 0.3, pos()[2] - 1.0], target: [pos()[0], 0.35, pos()[2]] });
  // Cooldown: no new lock within 4 s of the strike, even standing in the open.
  await until('the cooldown to run out', () => crow().mode === 'lock', 8);
  const relock = crowEv(strike.t).find((e) => e.data.phase === 'lock');
  note(`relock ${r2(relock.t - strike.t)} s after the strike`);
  if (relock.t - strike.t < 4 - 0.02) return fail(`crow_a locked again ${r2(relock.t - strike.t)} s after its strike (cooldown 4 s)`);

  // ---- B: under the laundry, never dived in 20 s.
  t0 = await fresh('under_laundry', 1.0);
  const pipsB = player().health.pips;
  let closest = 99;
  await until('20 s under the sheet', () => {
    const c = crow();
    closest = Math.min(closest, Math.hypot(c.pos[0] - pos()[0], c.pos[2] - pos()[2]));
    return tNow() - t0 >= 20;
  }, 22);
  note(`B 20 s under the laundry: crow events [${line(t0)}], crow came within ${r2(closest)} m across, pips ${pipsB} -> ${player().health.pips}`);
  if (crowEv(t0).some((e) => e.data.phase === 'lock' || e.data.phase === 'dive')) return fail(`the crow locked or dived on the rat under the laundry: ${line(t0)}`);
  if (closest > 8) return fail(`the crow never came within 8 m (the test proves nothing): ${r2(closest)}`);
  // From the sheet's open east end: the rat in the shade under it.
  await still('crow_lab_laundry', { pos: [pos()[0] + 1.35, 0.2, pos()[2] + 0.12], target: [pos()[0], 0.12, pos()[2]] });

  // ---- C: a dodge on the telegraph.
  t0 = await fresh('open', 3.6);
  const pipsC = player().health.pips;
  await until('crow_a dives again', () => crow().mode === 'dive', 6);
  const diveC = crowEv(t0).find((e) => e.data.phase === 'dive');
  await S.holdAt(diveC.t + 0.45);
  D.input('dodge', true);
  await S.holdAt(diveC.t + 0.55);
  D.input('dodge', false);
  const act = player().combat.act;
  S.release();
  await S.waitSim(0.2);
  const yawC = camYaw();
  await S.holdNow();
  D.hud(false);
  const cd = crow();
  D.setCamera(closeCam([pos()[0], pos()[1], pos()[2]], cd.pos, 1.4, 0.45));
  await S.shot('crow_lab_dodge');
  D.hud(true);
  D.region('cameraPlace', { yaw: yawC });
  S.release();
  await until('the strike after the dodge', () => crowEv(t0).some((e) => e.data.phase === 'hit' || e.data.phase === 'miss'), 2);
  await S.waitSim(0.3);
  const strikeC = crowEv(t0).find((e) => e.data.phase === 'hit' || e.data.phase === 'miss');
  const dodged = since(t0).filter((e) => e.type === 'player:dodged');
  note(`C events: ${line(t0)}; act at the press ${act}; mission ${missionTypes(t0).join(', ')}; player:dodged ${dodged.length}; pips ${pipsC} -> ${player().health.pips}`);
  if (act !== 'dodge') return fail(`the dodge press did not start a dodge (act ${act})`);
  if (strikeC.data.phase !== 'miss' || strikeC.data.why !== 'dodge') return fail(`the dodge on the telegraph did not avoid the hit: ${line(t0)}`);
  if (player().health.pips !== pipsC) return fail(`a pip was lost after the dodge (${pipsC} -> ${player().health.pips})`);
  if (!missionTypes(t0).includes('crow_dodged')) return fail('no crow_dodged mission event');

  // ---- D: cover breaks the lock (a short settle: the lock starts the moment the rat stands in the open).
  t0 = await fresh('laundry_east', 1.0, 0.05);
  await until('crow_a locks on the rat beside the laundry', () => crow().mode === 'lock', 8);
  const goal = [1.6, -1.2];
  await until('the rat walks under the sheet', () => {
    const p = pos();
    const d = Math.hypot(goal[0] - p[0], goal[1] - p[2]);
    if (d < 0.12) {
      stop();
      return true;
    }
    move(goal[0] - p[0], goal[1] - p[2]);
    return false;
  }, 3);
  await S.waitSim(2.5);
  note(`D events: ${line(t0)}; mission ${missionTypes(t0).join(', ')}`);
  const lost = crowEv(t0).find((e) => e.data.phase === 'lost');
  if (!lost || lost.data.why !== 'cover') return fail(`walking under the sheet did not break the lock: ${line(t0)}`);
  if (crowEv(t0).some((e) => e.data.phase === 'dive')) return fail(`the crow dived although the rat reached cover in the lock: ${line(t0)}`);

  // ---- E: night: the crows roost.
  await D.loadRegion(REGION, { time: 'night', weather: 'clear' });
  await until(`${REGION} at night`, () => D.state().region === REGION && player() && player().grounded, 20);
  await S.freshStart('open', 0.3);
  t0 = tNow();
  await S.waitSim(6);
  const cn = crow();
  note(`E night: crow_a ${cn.mode} at ${JSON.stringify(cn.pos)}; events ${line(t0)}`);
  if (cn.mode !== 'roost') return fail(`crow_a does not roost at night (${cn.mode})`);
  if (crowEv(t0).some((e) => e.data.phase === 'lock')) return fail(`a roosting crow locked on the rat: ${line(t0)}`);
  await still('crow_lab_roost', { pos: [cn.pos[0] + 0.8, 0.3, cn.pos[2] - 1.6], target: [cn.pos[0], cn.pos[1] + 0.1, cn.pos[2]] });
  return { ok: true, log, summary: log.join(' | ') };
} catch (e) {
  stop();
  return fail(String(e && e.message ? e.message : e));
}
