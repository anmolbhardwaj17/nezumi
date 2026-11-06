// P6-024: the mooring ropes, the stern jump, the sea and the boat's departure. Page side: the body of an async function, in lockstep. Staging
// places the rat and moves the gust clock (`region('gusts', {seek})`, debris off for a clean measure); every move after that is real input.
//   1 the climb: bollard a up rope a at a walk: speed along the rope (0.55 m/s) in the middle metre, no gust.
//   2 a gust while walking on it throws the rat off (`player:blown_off` what 'line').
//   3 the same gust while sneaking on it: no throw, it reaches the top.
//   4 a sprint jump from the stern gate lands on the dock: take off to touch down distance, over the 1.2 m gap.
//   5 a walking step off the lip reaches the sea: a knock out (`player:knockout` cause 'volume').
//   6 a gust at the lip: a rat that does not sneak goes over (`player:blown_off` what 'ledge'), a sneaking rat is held.
//   7 the boat leaves: the gangway lifts, the ropes slip (a rat on a rope drops), it pulls 3 m in 6 s and carries a rat on the deck.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const bad = [];
const summary = {};
const P = Math.PI;
const now = () => S.clock().t;
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const r3 = (p) => p.map((n) => +n.toFixed(3));
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const since = (t, type) => D.events().filter((e) => e.t > t && e.type === type);
const camYaw = () => D.region('cameraYaw');
const stickFor = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return [0, 0];
  const yaw = camYaw();
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  return [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag];
};
const move = (dx, dz, mag = 1) => D.input('move', stickFor(dx, dz, mag));
const clear = () => {
  D.input('move', [0, 0]);
  for (const k of ['sneak', 'sprint', 'jump']) D.input(k, false);
};
const place = async (feet, yaw, pitch = 0.2, settle = 0.5) => {
  clear();
  D.region('cameraPlace', { feet, yaw, pitch });
  await S.waitSim(settle);
};
const backUp = async () => {
  // Out of a knock out or off the water: wait for the respawn (a knock out holds a while before it).
  await S.until('back on the ground', () => !player().knockedOut && player().grounded, 12).catch(() => null);
  clear();
  await S.waitSim(1.2);
};
const TOP_A = [41.86, 28.36];
const BOL_A = [40.2, 0.4, 25.95];
const onRope = async (s0) => {
  // Bollard a, stepping up onto the rope at a walk.
  await place(BOL_A, 0.66, 0.25);
  for (let i = 0; i < 300 && mode() !== 'balance'; i++) {
    move(TOP_A[0] - pos()[0], TOP_A[1] - pos()[2], 1);
    await S.frames(1);
  }
  if (mode() !== 'balance') throw new Error(`never on the rope (${mode()} at ${r3(pos())})`);
  if (s0) for (let i = 0; i < 600 && pos()[1] < s0; i++) {
    move(TOP_A[0] - pos()[0], TOP_A[1] - pos()[2], 1);
    await S.frames(1);
  }
};
try {
  if (D.state().region !== 'harbor') return { ok: false, reason: 'region is not harbor', log };
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  D.region('gusts', { debris: false });
  const info0 = D.region('boat');
  summary.lengths = info0.lengths;
  note(`boat ${JSON.stringify(info0).slice(0, 240)}`);

  // ---- 1 the climb.
  D.region('gusts', { seek: 'quiet' });
  await onRope(0.55);
  await S.shot('harbor_rope_low');
  let a = null;
  let b = null;
  for (let i = 0; i < 1200; i++) {
    const p = pos();
    const t = now();
    if (!a && p[1] > 0.75) a = { t, p: [...p] };
    if (a && !b && p[1] > 1.25) b = { t, p: [...p] };
    if (b) break;
    if (mode() !== 'balance') throw new Error(`came off the rope in the climb: ${mode()} at ${r3(p)}`);
    if (D.region('gusts').zones[0].phase !== 'quiet') D.region('gusts', { seek: 'quiet' });
    move(TOP_A[0] - p[0], TOP_A[1] - p[2], 1);
    await S.frames(1);
  }
  if (!a || !b) throw new Error('the climb did not pass the measure marks');
  const dist = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1], b.p[2] - a.p[2]);
  summary.climb = { speed: +(dist / (b.t - a.t)).toFixed(3), dist: +dist.toFixed(3), slopeDeg: +((Math.atan2(b.p[1] - a.p[1], Math.hypot(b.p[0] - a.p[0], b.p[2] - a.p[2])) * 180) / P).toFixed(1) };
  note(`climb ${JSON.stringify(summary.climb)}`);
  await S.shot('harbor_rope_mid');
  if (Math.abs(summary.climb.speed - 0.55) > 0.04) bad.push(`climb speed ${summary.climb.speed}`);
  if (summary.climb.slopeDeg < 25 || summary.climb.slopeDeg > 35) bad.push(`slope ${summary.climb.slopeDeg}`);

  // ---- 2 a gust while walking on it throws the rat off.
  await onRope(0.8);
  const t2 = now();
  D.region('gusts', { seek: 'gust', offset: -0.2 });
  let thrown = null;
  for (let i = 0; i < 400 && !thrown; i++) {
    move(TOP_A[0] - pos()[0], TOP_A[1] - pos()[2], 1);
    await S.frames(1);
    thrown = since(t2, 'player:blown_off').at(-1) || null;
    if (!thrown && mode() !== 'balance' && i > 10) break;
  }
  await S.shot('harbor_rope_thrown');
  if (!thrown || thrown.data.what !== 'line') bad.push(`walking: no blown_off line (mode ${mode()} at ${r3(pos())})`);
  summary.walkThrown = thrown ? { ...thrown.data, after: +(thrown.t - t2).toFixed(2) } : null;
  note(`walking thrown ${JSON.stringify(summary.walkThrown)}`);
  clear();
  await S.waitSim(1.5);
  await backUp();

  // ---- 3 the same gust while sneaking on it.
  await onRope(0.8);
  const t3 = now();
  D.region('gusts', { seek: 'gust', offset: -0.2 });
  D.input('sneak', true);
  let held = true;
  for (let i = 0; i < 900; i++) {
    const p = pos();
    if (mode() !== 'balance') {
      held = mode() === 'ground' && p[1] > 1.4;
      break;
    }
    move(TOP_A[0] - p[0], TOP_A[1] - p[2], 0.9);
    await S.frames(1);
    if (now() - t3 > 1.0 && now() - t3 < 1.1 && !summary.sneakShot) {
      summary.sneakShot = true;
      await S.shot('harbor_rope_sneak_gust');
    }
  }
  const blown3 = since(t3, 'player:blown_off');
  summary.sneak = { blown: blown3.length, held, end: r3(pos()), mode: mode() };
  note(`sneaking ${JSON.stringify(summary.sneak)}`);
  if (blown3.length) bad.push(`sneaking: thrown off ${JSON.stringify(blown3[0].data)}`);
  if (!held) bad.push(`sneaking: not held on the rope (${mode()} at ${r3(pos())})`);
  clear();
  await S.waitSim(0.3);

  // ---- 4 a sprint jump from the stern gate.
  D.region('gusts', { seek: 'quiet' });
  await place([45.2, 1.48, 31.2], P, 0.2);
  const t4 = now();
  let take = null;
  let land = null;
  let jumpT = 0;
  for (let i = 0; i < 900; i++) {
    const p = pos();
    if (!take && p[2] < 28.5) {
      take = [...p];
      D.input('jump', true);
      jumpT = now();
    } else if (take && now() - jumpT > 0.3) D.input('jump', false);
    if (take && player().grounded && mode() === 'ground' && now() - jumpT > 0.2) {
      land = [...p];
      break;
    }
    if (player().knockedOut) break;
    D.input('sprint', true);
    move(0, -1, 1);
    if (take && !summary.airShot && now() - jumpT > 0.3) {
      summary.airShot = true;
      await S.shot('harbor_rope_jump_air');
    }
    await S.frames(1);
  }
  clear();
  await S.waitSim(0.3);
  await S.shot('harbor_rope_jump_landed');
  summary.jump = { take: take ? r3(take) : null, land: land ? r3(land) : null, dist: take && land ? +Math.hypot(land[0] - take[0], land[2] - take[2]).toFixed(3) : null, gap: 1.2, roll: since(t4, 'player:land').map((e) => JSON.stringify(e.data).slice(0, 70)).slice(-1)[0] };
  note(`stern jump ${JSON.stringify(summary.jump)}`);
  if (!land || land[2] > 26.98 || land[1] > 0.05) bad.push(`stern jump did not land on the dock: ${JSON.stringify(summary.jump)}`);

  // ---- 5 a step off the lip: the sea.
  D.region('gusts', { seek: 'quiet' });
  await place([30.0, 0, 26.7], 0, 0.2, 0.3);
  const t5 = now();
  for (let i = 0; i < 400 && !player().knockedOut; i++) {
    move(0, 1, 0.7);
    await S.frames(1);
    if (i === 8) await S.shot('harbor_rope_lip');
  }
  clear();
  const ko = since(t5, 'player:knockout').at(-1);
  summary.sea = ko ? ko.data : null;
  note(`the sea ${JSON.stringify(summary.sea)}`);
  if (!ko || ko.data.cause !== 'volume') bad.push(`the sea: no knock out (${mode()} at ${r3(pos())})`);
  await S.waitSim(2.5);
  await backUp();

  // ---- 6 a gust at the lip.
  D.region('gusts', { seek: 'quiet' });
  await place([31.0, 0, 26.75], 0, 0.2, 0.3);
  const t6 = now();
  D.region('gusts', { seek: 'gust', offset: -0.1 });
  for (let i = 0; i < 300 && since(t6, 'player:knockout').length === 0; i++) await S.frames(1);
  const over = since(t6, 'player:blown_off').at(-1);
  summary.lipWalk = over ? over.data : null;
  note(`lip, no sneak ${JSON.stringify(summary.lipWalk)}, knocked out ${player().knockedOut}`);
  if (!over || over.data.what !== 'ledge') bad.push(`lip: no blown_off ledge at ${r3(pos())}`);
  await S.waitSim(2.5);
  await backUp();
  D.region('gusts', { seek: 'quiet' });
  await place([31.0, 0, 26.75], 0, 0.2, 0.3);
  D.input('sneak', true);
  await S.waitSim(0.3);
  const t6b = now();
  D.region('gusts', { seek: 'gust', offset: -0.1 });
  await S.waitSim(1.8);
  const held6 = since(t6b, 'player:blown_off').length === 0 && !player().knockedOut && pos()[1] > -0.02;
  summary.lipSneak = { held: held6, at: r3(pos()) };
  note(`lip, sneak ${JSON.stringify(summary.lipSneak)}`);
  if (!held6) bad.push(`lip: a sneaking rat went over at ${r3(pos())}`);
  clear();

  // ---- 7 the boat leaves, a rat on its deck.
  D.region('gusts', { seek: 'quiet' });
  await place([44.1, 1.48, 29.4], 0, 0.2);
  const z0 = pos()[2];
  const t7 = now();
  D.region('boat', { op: 'gangway' });
  await S.waitSim(2.6);
  // Stills from the dock (a fixed camera): the rat stays on the deck.
  const VIEW = { pos: [38.6, 1.0, 25.2], target: [44.6, 1.7, 29.6] };
  D.hud(false);
  D.setCamera(VIEW);
  await S.waitSim(0.1);
  await S.shot('harbor_boat_gangway_up');
  D.region('boat', { op: 'depart' });
  const st = [];
  await S.waitSim(3);
  st.push(D.region('boat').pull);
  await S.shot('harbor_boat_leaving');
  await S.waitSim(3.2);
  const end = D.region('boat');
  st.push(end.pull);
  await S.shot('harbor_boat_gone');
  D.hud(true);
  summary.departure = { pull: end.pull, gone: end.gone, ratMoved: +(pos()[2] - z0).toFixed(3), states: since(t7, 'boat:state').map((e) => `${(e.t - t7).toFixed(2)} ${e.data.phase}`), mids: st };
  note(`departure ${JSON.stringify(summary.departure)}`);
  if (Math.abs(end.pull - 3) > 0.01) bad.push(`pull ${end.pull}`);
  if (Math.abs(summary.departure.ratMoved - 3) > 0.1) bad.push(`the rat on deck moved ${summary.departure.ratMoved}`);
  if (!(end.gone || []).every(Boolean)) bad.push('the ropes did not slip');
  if (end.gangwayIn) bad.push('the gangway did not lift');
  D.region('boat', { op: 'reset' });
  return { ok: bad.length === 0, reason: bad.join('; '), log, summary };
} catch (e) {
  clear();
  return { ok: false, reason: String(e && e.message ? e.message : e), log, summary };
}
