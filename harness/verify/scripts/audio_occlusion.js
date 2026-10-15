// P2B-014 audio_occlusion: sound behind walls is muffled and quieter (only what the player hears). Page-side script.
// 1. ramen_kitchen (night, rain): the dining room's cooler (sfx_amb_dining_cooler_hum, behind the noren wall). The rat
//    north of the doorway against the west wall: the loop's occlusion is above 0.7; the rat in line with the doorway:
//    below 0.1; the low-pass cutoff differs by at least 4 times.
// 2. shotengai (night, rain, west half): the ramen shop's interior (sfx_amb_ramen_shop_hum) behind its front and shutters:
//    the same three checks, from in front of the shutters west of it and in line with its doorway.
// 3. The other Chapter 1 cases: the back alley TV behind the apartment wall and the den's kitchen above the vault read
//    occluded; the night cook's footsteps (sfx_human_step_*) behind the island are filtered, in the open they are not.
// 4. The ray cost on shotengai (west) with all its loops: at most 8 rays a frame and at most 0.2 ms of CPU a frame (the
//    occlusion's own time, mean over 8 s of the rat walking the arcade past every point loop of the west half), printed
//    with the frame probe's CPU.
// The rat is placed with region('cameraPlace') (staging), the camera settles behind it; values are read after 0.6 s.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const st = () => D.audio('state');
const region = () => D.state().region;
const ground = (id) => () => region() === id && D.state().player && D.state().player.grounded;
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const PI = Math.PI;

const loopOf = (id) => st().loops.find((l) => l.id === id && !l.leaving) || null;

/** Places the rat (feet, facing yaw), waits for the loop to be tested and smoothed, returns it with the camera. */
async function at(id, feet, yaw, label) {
  const cam = D.region('cameraPlace', { feet, yaw, pitch: 0.12 });
  await S.waitSim(0.3);
  const w0 = performance.now();
  await S.until(`${label}: ${id} playing and tested`, () => loopOf(id) && performance.now() - w0 > 700, 10);
  const l = loopOf(id);
  const lis = st().ambience.listener.pos;
  note(`${label}: ${id} occlusion ${l.occlusion}, cutoff ${l.cutoff} Hz, gain ${l.gain} heard ${l.heard}, distance ${l.distance} m; camera ${JSON.stringify(lis.map(r2))}`);
  return { ...l, cam };
}

async function pair(id, behind, door, where) {
  const b = await at(id, behind.feet, behind.yaw, `${where} behind the wall`);
  const d = await at(id, door.feet, door.yaw, `${where} in the doorway line`);
  if (!(b.occlusion > 0.7)) return `${where}: behind the wall ${id} occlusion ${b.occlusion} (want above 0.7)`;
  if (!(d.occlusion < 0.1)) return `${where}: in the doorway line ${id} occlusion ${d.occlusion} (want below 0.1)`;
  const ratio = d.cutoff / b.cutoff;
  note(`${where}: cutoff ${d.cutoff} / ${b.cutoff} Hz = x${r2(ratio)}`);
  if (!(ratio >= 4)) return `${where}: the cutoff differs only x${r2(ratio)} (want at least 4)`;
  if (!(b.heard < b.gain * 0.6)) return `${where}: behind the wall heard ${b.heard} of gain ${b.gain} (want at least 4.4 dB down)`;
  return null;
}

try {
  await S.until('a running AudioContext', () => st().context.created && st().context.state === 'running', 10);

  // ---- 1. The kitchen and the dining room behind the noren wall.
  await D.loadRegion('ramen_kitchen', { time: 'night', weather: 'rain' });
  await S.until('the kitchen', ground('ramen_kitchen'), 20);
  let err = await pair('sfx_amb_dining_cooler_hum', { feet: [-2.35, 0, -1.28], yaw: -PI / 2 }, { feet: [-1.6, 0, 0.55], yaw: -PI / 2 }, 'ramen_kitchen');
  if (err) return fail(err);

  // ---- 3a. The night cook's footsteps behind the island (deaf and blind for the check), then in the open.
  const spawned = D.region('aiSpawn', { spec: { id: 'cook', archetype: 'night_cook', route: ['cook_a', 'cook_b'], overrides: { fillRate: 0, hearing: 0 } } });
  if (!spawned) return fail('could not spawn the night cook');
  const cookSteps = () => D.audio('log').events.filter((e) => e.type === 'sfx:play' && /^sfx_human_step_/.test(e.id) && !e.skipped);
  // In the open first (south of the island, the lane in view over the floor) until he walks.
  D.region('cameraPlace', { feet: [0.05, 0, -0.2], yaw: PI, pitch: 0.12 });
  D.audio('log');
  let open = [];
  for (let i = 0; i < 16 && open.length < 4; i++) {
    await S.waitSim(0.5);
    open = open.concat(cookSteps());
  }
  // Behind the island (0.9 m steel between the camera and his feet).
  D.region('cameraPlace', { feet: [0.05, 0, 1.25], yaw: PI, pitch: 0.12 });
  await S.waitSim(0.3);
  D.audio('log');
  let hidden = [];
  for (let i = 0; i < 16 && hidden.length < 4; i++) {
    await S.waitSim(0.5);
    hidden = hidden.concat(cookSteps());
  }
  D.region('aiRemove', { id: 'cook' });
  const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : NaN);
  note(`cook steps behind the island: ${hidden.length}, occlusion mean ${r2(mean(hidden.map((e) => e.occlusion)))}, cutoff ${hidden.map((e) => e.cutoff).join(', ')}; in the open: ${open.length}, occlusion mean ${r2(mean(open.map((e) => e.occlusion)))}, cutoff ${open.map((e) => e.cutoff).join(', ')}`);
  if (hidden.length === 0 || open.length === 0) return fail(`the cook's footsteps were not logged (${hidden.length} hidden, ${open.length} open)`);
  if (!(mean(hidden.map((e) => e.occlusion)) > 0.5)) return fail('the cook\'s footsteps behind the island are not occluded');
  if (!(mean(hidden.map((e) => e.cutoff)) < mean(open.map((e) => e.cutoff)) / 4)) return fail('the cook\'s footsteps behind the island are not filtered (cutoff not 4 times lower than in the open)');

  // ---- 2. The arcade and the ramen shop's interior behind its front.
  await D.loadRegion('shotengai', { time: 'night', weather: 'rain' });
  await S.until('the arcade', ground('shotengai'), 20);
  err = await pair('sfx_amb_ramen_shop_hum', { feet: [1.6, 0, -3.0], yaw: PI }, { feet: [6.0, 0, -2.6], yaw: PI }, 'shotengai');
  if (err) return fail(err);

  // ---- 4. The cost: the rat walks the west half from the ramen shop east past the drips and back (the vending hum, the
  // shop, both drips and the neon come in range on the way).
  D.region('cameraPlace', { feet: [6.0, 0, 0.0], yaw: PI / 2, pitch: 0.12 });
  await S.waitSim(0.5);
  D.audio('occlusion', { reset: true });
  const perf = D.perf(8000);
  let mostPoint = 0;
  const walk = async (dir, sec) => {
    D.input('move', [0, dir]);
    for (let t = 0; t < sec; t += 0.5) {
      await S.waitSim(0.5);
      mostPoint = Math.max(mostPoint, st().loops.filter((l) => l.channel === 'ambience' && !l.bed && !l.leaving).length);
    }
  };
  await walk(1, 4);
  await walk(-1, 4);
  D.input('move', [0, 0]);
  const fp = await perf;
  const oc = D.audio('occlusion');
  note(`shotengai west cost: ${oc.frames} frames, ${oc.rays} rays, at most ${oc.maxRaysFrame} a frame, up to ${mostPoint} point loops playing at once (${oc.oneShots} one-shots tested); occlusion CPU mean ${oc.msMean} ms, p95 ${oc.msP95} ms, max ${oc.msMax} ms a frame; frame probe CPU ${fp && fp.cpuMs ? `p50 ${r2(fp.cpuMs.p50)} p95 ${r2(fp.cpuMs.p95)} ms` : 'n/a'}`);
  if (oc.frames < 60) return fail(`only ${oc.frames} frames measured`);
  if (oc.maxRaysFrame > 8) return fail(`${oc.maxRaysFrame} rays in one frame (want at most 8)`);
  if (oc.rays === 0) return fail('no occlusion ray was cast on shotengai');
  if (!(oc.msMean <= 0.2)) return fail(`occlusion CPU ${oc.msMean} ms a frame (want at most 0.2)`);

  // ---- 3b. The back alley TV behind the apartment wall; the den's kitchen above the vault.
  await D.loadRegion('back_alley', { time: 'night', weather: 'rain' });
  await S.until('the alley', ground('back_alley'), 20);
  const tv = await at('sfx_amb_distant_tv', [16.0, 0, 0.3], PI / 2, 'back_alley');
  if (!(tv.occlusion > 0.7)) return fail(`back_alley: the TV behind the wall reads occlusion ${tv.occlusion} (want above 0.7)`);
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await S.until('the den', ground('den'), 20);
  const above = await at('sfx_amb_kitchen_above_hum', [0.2, 0, -0.6], PI, 'den');
  if (!(above.occlusion > 0.7)) return fail(`den: the kitchen above the vault reads occlusion ${above.occlusion} (want above 0.7)`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
