// Facility systems lab (P6-018, GAME.md "Chapter 5 systems": Sprinklers and the master switch, Conveyor). Page-side: the body of an
// async function. Rules (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input (move, jump, gnaw,
// interact); the script reads state, events, region('facility') and region('cctv'). Staging only: respawn at the lab's anchors,
// debug cameras for stills, region('propPlace') drops the loose can on the belt's start.
//   W  the wires: three, 'Bite the cables' with the chew ring, one bitten part way, let go and resumed; 2 s of teeth each;
//      `cages:open` right after the third wire and not before.
//   V  the valve: held with two let goes; the wheel keeps its turn; opens after 3 s of held time in all.
//   R  the rain: `sprinklers:on`, the burst and the loop in the audio log, the rain drawn, the gem unchanged, masking x0.5 in a room,
//      the two rain cameras fogged (cone off, `camera:blind`, `ai:camera` off) and the dock's camera still on.
//   S  the staff: two go out by the front door (`facility:staff` out, gone from the guards), two stand at the dock posts.
//   C  the conveyor: hop on, stand still, ride end to end through the curtain: time and speed quoted, 0.4 m/s within 4%; off the end
//      the hum masks by the belt in the dry dock, not far from it. The can rides at the belt's speed.
//   Stills: facility_wires_cut, facility_valve_turn, facility_valve_hold, facility_rain_overview, facility_rain_hall, facility_rain_rat,
//   facility_blind_camera, facility_live_camera, facility_wet_floor, facility_belt_ride, facility_curtain, facility_belt_end.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const player = () => D.state().player;
const pos = () => player().pos;
const F = (op) => D.region('facility', op ? { op } : {});
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const hud = () => D.ui('state').hud;
const stop = () => {
  D.input('move', [0, 0]);
  D.input('sprint', false);
};
const camYaw = () => D.region('cameraYaw');
const stick = (dx, dz) => {
  const len = Math.hypot(dx, dz) || 1;
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const shot = async (name, pose) => {
  stop();
  const yaw0 = camYaw();
  if (pose) D.setCamera(pose);
  await S.frames(3);
  await S.shot(name);
  if (pose) D.region('cameraPlace', { yaw: yaw0 });
  await S.frames(2);
};
const cctv = (id) => [].concat(D.region('cctv', { id }))[0];

// ---- W: the wires.
D.respawn('s_wires');
await S.waitSim(0.6);
{
  const h = hud();
  if (!/Bite the cables/.test(h.prompt || '')) return fail(`the prompt reads ${h.prompt}`);
  if (!h.chewRing) return fail('no chew ring on the prompt');
  note(`prompt "${h.prompt}"`);
}
const cutOne = async (expectLeft, firstLetGo) => {
  const t0 = now();
  let teeth = 0;
  const hold = async (stopAt) => {
    D.input('gnaw', true);
    const a = now();
    while (now() - a < 4) {
      await S.frames(1);
      if (stopAt !== null && now() - a >= stopAt) break;
      if (since(t0, 'wire:cut').length > 0) break;
    }
    D.input('gnaw', false);
    teeth += now() - a;
  };
  if (firstLetGo) {
    await hold(0.9);
    await S.waitSim(0.5);
    const amounts = D.region('gnaw').amounts || {};
    const part = Object.entries(amounts).find(([k, v]) => /^cable_/.test(k) && (v > 0.2 || (v && v.amount > 0.2)));
    if (!part) return { err: `no wire kept its progress after a let go: ${JSON.stringify(amounts)}` };
    note(`let go at 0.9 s: ${JSON.stringify(part)}`);
  }
  await hold(null);
  const cut = since(t0, 'wire:cut')[0];
  if (!cut) return { err: `no wire cut (expected ${expectLeft} left) ${JSON.stringify(pos())} mode ${player().mode}` };
  if (cut.data.left !== expectLeft) return { err: `wire:cut left ${cut.data.left}, want ${expectLeft}` };
  note(`wire ${cut.data.id} cut, ${cut.data.left} left, ${r2(teeth)} s of teeth`);
  await S.waitSim(0.5);
  return { teeth, cut };
};
const tStart = now();
const w1 = await cutOne(2, true);
if (w1.err) return fail(w1.err);
if (since(tStart, 'cages:open').length) return fail('cages opened after the first wire');
await shot('facility_wires_one', { pos: [-3.85, 0.3, 0.1], target: [-4.42, 0.06, 0.42] });
const w2 = await cutOne(1, false);
if (w2.err) return fail(w2.err);
if (since(tStart, 'cages:open').length) return fail('cages opened after the second wire');
const w3 = await cutOne(0, false);
if (w3.err) return fail(w3.err);
const open = since(tStart, 'cages:open');
if (open.length !== 1) return fail(`cages:open fired ${open.length} times`);
if (!(Math.abs(open[0].t - w3.cut.t) < 0.05)) return fail('cages:open is not at the third wire');
for (const [n, w] of [[1, w1], [2, w2], [3, w3]]) if (!(w.teeth > 1.85 && w.teeth < 2.5)) return fail(`wire ${n} took ${r2(w.teeth)} s of teeth`);
const wires = { teeth: [r2(w1.teeth), r2(w2.teeth), r2(w3.teeth)], cagesOpenAt: r2(open[0].t - tStart), by: open[0].data.by };
note(`cages:open by ${open[0].data.by}`);
await S.waitSim(0.6);
await shot('facility_wires_cut', { pos: [-3.85, 0.42, 0.0], target: [-4.42, 0.2, 0.42] });

// ---- The rain's before: the gem, the cameras, the staff.
D.respawn('s_valve');
await S.waitSim(0.6);
const gemAt = [2.0, 0.05, -1.6];
const gem0 = D.region('lightAt', { pos: gemAt });
for (const id of ['cam_office', 'cam_hall', 'cam_dock']) {
  const c = cctv(id);
  if (!c || c.state === 'off') return fail(`${id} is off before the rain: ${JSON.stringify(c)}`);
}
if (F('valve').sprinklers.on) return fail('the sprinklers are on before the valve');
const mask0 = D.region('masking').atRat;
if (mask0 !== 1) return fail(`rain masking before the valve: ${mask0}`);

// ---- V: the valve, two let goes.
const tV = now();
const holdFor = async (s, still) => {
  D.input('interact', true);
  const a = now();
  let taken = !still;
  while (now() - a < s) {
    await S.frames(1);
    if (!taken && now() - a > 0.5) {
      taken = true;
      const yaw0 = camYaw();
      D.setCamera(still);
      await S.frames(1);
      await S.shot('facility_valve_hold');
      D.region('cameraPlace', { yaw: yaw0 });
    }
    if (since(tV, 'valve:open').length) break;
  }
  D.input('interact', false);
  await S.frames(2);
  return now() - a;
};
const held1 = await holdFor(1.0);
await S.waitSim(0.5);
const k1 = F('valve').k;
if (!(k1 > 0.27 && k1 < 0.4)) return fail(`after 1 s the wheel stands at ${k1}`);
await shot('facility_valve_turn', { pos: [1.55, 0.3, -1.95], target: [2.0, 0.16, -2.5] });
const held2 = await holdFor(0.9, { pos: [1.45, 0.28, -1.95], target: [2.0, 0.14, -2.4] });
await S.waitSim(0.5);
const v2 = F('valve');
if (!(v2.k > 0.56 && v2.k < 0.72)) return fail(`after 1.9 s the wheel stands at ${v2.k}`);
if (v2.open || v2.letGoes !== 2) return fail(`two let goes: ${JSON.stringify(v2)}`);
const held3 = await holdFor(2.2);
const vOpen = since(tV, 'valve:open')[0];
if (!vOpen) return fail(`the valve did not open: ${JSON.stringify(F('valve'))}`);
const valve = { held: [r2(held1), r2(held2), r2(held3)], total: r2(held1 + held2 + held3), k1, k2: v2.k, letGoes: F('valve').letGoes, presses: F('valve').presses };
if (valve.total < 2.85 || valve.total > 3.3) return fail(`the valve took ${valve.total} s of held time`);
if (valve.letGoes !== 2) return fail(`let goes ${valve.letGoes}`);
if (since(tV, 'valve:cancel').length !== 2) return fail('two valve:cancel events expected');
note(`valve open after ${valve.total} s held (${valve.held})`);

// ---- R: the rain.
await S.waitSim(0.5);
const on = since(tV, 'sprinklers:on')[0];
if (!on) return fail('no sprinklers:on');
const sp = F('valve').sprinklers;
if (!sp.on || !sp.rain.on || !(sp.rain.streaks > 200)) return fail(`the rain is not drawn: ${JSON.stringify(sp.rain)}`);
const lg = (D.audio('log') || {}).events || [];
const said = (id) => lg.some((e) => e.id === id);
if (!said('sfx_sprinkler_burst') || !said('sfx_sprinkler_rain_loop')) return fail(`sprinkler sounds missing: ${lg.slice(-8).map((e) => `${e.type} ${e.id}`)}`);
const gem1 = D.region('lightAt', { pos: gemAt });
if (JSON.stringify(gem0) !== JSON.stringify(gem1)) return fail(`the gem moved: ${JSON.stringify([gem0, gem1])}`);
const mask1 = D.region('masking').atRat;
if (mask1 !== 0.5) return fail(`rain masking in the hall reads ${mask1}`);
const blind = since(tV, 'camera:blind')[0];
if (!blind || blind.data.feed !== 'sprinklers') return fail('no camera:blind');
if ([...blind.data.cameras].sort().join() !== 'cam_hall,cam_office') return fail(`blinded ${blind.data.cameras}`);
const off = since(tV, 'ai:camera').filter((e) => e.data.phase === 'off');
if (off.length !== 2 || off.some((e) => e.data.reason !== 'fogged')) return fail(`ai:camera off: ${JSON.stringify(off.map((e) => e.data))}`);
const hallCam = cctv('cam_hall');
const dockCam = cctv('cam_dock');
if (hallCam.state !== 'off' || hallCam.mode !== 'off') return fail(`hall camera ${hallCam.state}`);
if (dockCam.state === 'off') return fail('the dock camera went off');
note(`cameras off ${off.map((e) => e.data.id)}; dock ${dockCam.state}; gem ${JSON.stringify(gem0)} both ways; masking ${mask0} to ${mask1}`);
D.respawn('hall_mid');
await S.waitSim(0.4);
await shot('facility_rain_rat', { pos: [0.5, 0.24, -2.2], target: [2.6, 0.5, 0.4] });
await shot('facility_rain_hall', { pos: [-0.2, 1.1, -2.3], target: [2.6, 0.4, 0.8] });
await shot('facility_blind_camera', { pos: [2.45, 1.82, 1.75], target: [2.6, 1.98, 2.15] });
await shot('facility_live_camera', { pos: [6.25, 1.82, 1.75], target: [6.4, 1.98, 2.15] });

// ---- S: the staff.
const tS = now();
const leaving = on.data.leaving;
const posted = on.data.posted;
if (leaving.length !== 2 || posted.length !== 2) return fail(`orders ${JSON.stringify(on.data)}`);
let outs = [];
while (now() - tS < 40) {
  outs = since(tV, 'facility:staff').filter((e) => e.data.phase === 'out');
  if (outs.length >= 2) break;
  await S.waitSim(0.25);
}
if (outs.length < 2) return fail(`staff out ${outs.length}: ${JSON.stringify(F('valve').sprinklers)} ${JSON.stringify(D.region('aiState'))}`);
await S.waitSim(4);
const men = D.region('aiState');
const here = (id) => men.find((g) => g.id === id);
for (const id of leaving) if (here(id)) return fail(`${id} is still on stage`);
const postAt = [[7.4, -1.4], [7.4, -0.2]];
for (const id of posted) {
  const g = here(id);
  if (!g) return fail(`${id} left the stage`);
  if (!postAt.some((p) => Math.hypot(g.pos[0] - p[0], g.pos[2] - p[1]) < 0.7)) return fail(`${id} stands at ${g.pos}`);
}
const staff = { leaving, posted, outAt: outs.map((e) => r2(e.t - vOpen.t)) };
note(`staff: ${leaving} out at ${staff.outAt} s, ${posted} posted`);
await shot('facility_rain_overview', { pos: [-0.3, 1.9, -2.3], target: [3.2, 0.3, 1.0] });
await shot('facility_wet_floor', { pos: [0.6, 0.5, -1.2], target: [2.4, 0.0, -0.3] });

// ---- C: the conveyor.
D.respawn('s_belt');
await S.waitSim(0.6);
let board = null;
const tC = now();
stick(1, 0);
for (let i = 0; i < 240 && !board; i++) {
  if (pos()[0] > 0.3 && i % 12 === 0) D.input('jump', true);
  await S.frames(1);
  D.input('jump', false);
  board = since(tC, 'belt:ride').find((e) => e.data.phase === 'board') ?? null;
}
if (!board) return fail(`never boarded: ${JSON.stringify(pos())} mode ${player().mode}`);
await S.waitSim(0.25);
stop();
await S.waitSim(0.5);
const x0 = pos()[0];
const t0 = now();
note(`boarded at x ${r2(board.data.pos[0])}, y ${r3(pos()[1])}`);
let rideShot = false;
let curtainShot = false;
let offE = null;
while (now() - t0 < 25) {
  offE = since(tC, 'belt:ride').find((e) => e.data.phase === 'off') ?? null;
  if (offE) break;
  if (!rideShot && pos()[0] > 2.4) {
    rideShot = true;
    await shot('facility_belt_ride');
  }
  if (!curtainShot && pos()[0] > 4.42) {
    curtainShot = true;
    await shot('facility_curtain', { pos: [3.7, 0.5, 0.5], target: [4.6, 0.3, 1.2] });
  }
  await S.frames(1);
}
if (!offE) return fail(`never came off: ${JSON.stringify(pos())}`);
const xOff = offE.data.pos[0];
const rideT = offE.t - t0;
const speed = (xOff - x0) / rideT;
const belt = F('conveyor').conveyor;
const ride = { fromX: r2(x0), toX: r2(xOff), seconds: r2(rideT), speed: r3(speed) };
if (Math.abs(speed - 0.4) > 0.016) return fail(`the belt carried at ${ride.speed} m/s: ${JSON.stringify(ride)}`);
if (!(xOff > belt.b[0] - 0.1)) return fail(`came off at x ${xOff}`);
note(`rode x ${ride.fromX} to ${ride.toX} in ${ride.seconds} s, ${ride.speed} m/s`);
await S.waitSim(0.8);
await shot('facility_belt_end', { pos: [5.6, 0.5, 0.2], target: [7.0, 0.1, 1.2] });
if (cctv('cam_dock').state === 'off') return fail('the dock camera is off at the end');
// The hum in the dry dock: masked by the belt's end, not at the far corner.
const humNear = D.region('masking').atRat;
if (humNear !== 0.5) return fail(`hum masking by the belt reads ${humNear} at ${pos()}`);
D.respawn('far_dock');
await S.waitSim(0.5);
const humFar = D.region('masking').atRat;
if (humFar !== 1) return fail(`masking in the far corner reads ${humFar}`);

// The can rides too.
D.region('propPlace', { id: 'belt_can', pos: [1.0, 0.25, 1.2] });
await S.waitSim(0.8);
const c0 = D.region('propPlace', { id: 'belt_can' });
const tc0 = now();
await S.waitSim(4);
const c1 = D.region('propPlace', { id: 'belt_can' });
const canSpeed = (c1.pos[0] - c0.pos[0]) / (now() - tc0);
if (!(Math.abs(canSpeed - 0.4) < 0.04)) return fail(`the can rode at ${r3(canSpeed)} m/s: ${JSON.stringify([c0, c1])}`);
note(`the can rode at ${r3(canSpeed)} m/s`);
stop();
// The rain's loop goes with the region.
const loopIds = () => ((D.audio('state') || {}).loops || []).map((l) => l.id ?? l.key);
await D.loadRegion('test_room', { time: 'night', weather: 'clear' });
await S.frames(4);
if (loopIds().includes('sfx_sprinkler_rain_loop')) return fail(`the rain's loop outlived the region: ${loopIds()}`);
const lgEnd = (D.audio('log') || {}).events || [];
if (!lgEnd.some((e) => e.type === 'loop:stop' && e.id === 'sfx_sprinkler_rain_loop')) return fail('no loop:stop for the rain');
return { ok: true, log, summary: { wires, valve, staff, ride, canSpeed: r3(canSpeed), gem: gem0, mask: [mask0, mask1], hum: [humNear, humFar] } };
