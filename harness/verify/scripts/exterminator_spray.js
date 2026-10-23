// Exterminator lab (P3-012). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY
// through window.__nezumi.debug.input (move, sneak); the script reads state, events, region('aiState'), region('baitBoxes'),
// region('hazards') and region('lightInfo'). The camera is placed only for the stills (setCamera, then cameraPlace without
// feet hands it back to the follow camera, rat untouched).
// Region stealth_lab_pest: a Kujo exterminator at a post north of the table facing the dark west wall, his chest torch on.
//   A  at his post he kneels and lays a bait box (ai:work bait place, the box in region('baitBoxes')), gets up and sprays a
//      puff over it (ai:work bait puff with the gas id; the cloud in region('hazards') from his sprayer), then stands looking
//      round; the rat waits in the dark south west corner meanwhile.
//   B  the rat sneaks north along the west wall into the sweep of his chest torch: his beam lights it (the rat inside his own
//      beam, GuardInfo.beam over 0, the light over 0.5) and he turns suspicious with the rat in his beam.
//   C  the rat keeps still: not calm, he comes closer and sprays a puff at it (ai:work spray puff, target rat, a second cloud).
// Stills: pest_lab_kneel, pest_lab_spray (the puff over the box), pest_lab_beam, pest_lab_spray_rat, pest_lab_overview.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const r2 = (n) => Math.round(n * 100) / 100;
const pest = () => {
  const g = D.region('aiState', { id: 'exterminator' });
  return Array.isArray(g) ? g[0] : undefined;
};
// P4-052: the region is loaded by this script (below), so every event of this run has a wall stamp at or after `wLoad`.
let wLoad = Infinity;
const work = (t = 0) => D.events().filter((e) => e.t > t && e.w >= wLoad && e.type === 'ai:work').map((e) => ({ t: e.t, ...e.data }));
const quote = (e) => `@${e.t.toFixed(2)}s ai:work ${e.kind} ${e.phase}${e.at ? ` at ${JSON.stringify(e.at.map(r2))}` : ''}${e.gas !== undefined ? ` gas ${e.gas}` : ''}${e.target ? ` target ${e.target}` : ''}`;
const aiEvents = (t = 0) => D.events().filter((e) => e.t > t && e.type === 'ai:state').map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`);
const mark = () => D.events().at(-1)?.t ?? 0;
const now = () => S.clock().t;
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
const why = () => {
  const g = pest();
  return `rat ${JSON.stringify(pos().map(r2))} light ${player().light}, exterminator ${g ? `${g.state} meter ${g.meter} beam ${g.beam} work ${JSON.stringify(g.work)} spray ${JSON.stringify(g.spray)}` : 'none'}`;
};
const until = (what, fn, simSec = 30) => S.until(what, fn, simSec, { ctx: why });
const still = async (name, cam) => {
  const yaw0 = camYaw();
  D.setCamera(cam);
  await S.frames(2);
  await S.shot(name);
  D.region('cameraPlace', { yaw: yaw0 });
  await S.frames(1);
};
const LOW = { pos: [0.55, 0.8, 2.9], target: [0.0, 0.55, 1.25] };

try {
  // P4-052: the region loads here, not in a scenario step. He starts the bait job 0.75 s of sim after the region appears and
  // kneels for about a second; the scenario steps between a load and the script (a waitFor polled every 200 ms, a settle,
  // the script injection) run on the wall clock, and under a load of 40 the job was over before the script looked
  // (sweep 629d278a: work null). From here every wait is polled once a frame on the sim clock, so the kneel is never missed.
  D.timeScale(1);
  wLoad = performance.now();
  await D.loadRegion('stealth_lab_pest', { time: 'night', weather: 'clear' });
  note(`stealth_lab_pest loaded`);
  D.timeScale(SCALE);
  D.region('aiCones', { on: false });
  await until('player on the ground', () => D.state().region === 'stealth_lab_pest' && player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'stealth_lab_pest') return fail(`region is ${D.state().region}, not stealth_lab_pest`);
  const g0 = pest();
  if (!g0) return fail('no exterminator in the lab');
  if (!g0.flashlight || !g0.flashlight.on) return fail(`the exterminator has no torch on: ${JSON.stringify(g0.flashlight)}`);
  const src = D.region('lightInfo').sources.find((s) => s.id === 'flashlight:exterminator');
  if (!src || src.kind !== 'spot') return fail('the chest torch is not a registered spot light source');
  note(`exterminator ${g0.state} at ${JSON.stringify(g0.pos)}, torch ${JSON.stringify(g0.flashlight)}, source ${src.intensity} cd`);

  // ---- A: the bait job at his post.
  const e0 = 0;
  await until('the bait job starts', () => work(e0).some((e) => e.kind === 'bait' && e.phase === 'start'), 10);
  await until('kneeling with the box in his hand', () => pest().work && pest().work.pose === 'kneel' && pest().work.t > 0.9, 6);
  await still('pest_lab_kneel', LOW);
  await until('the box laid', () => work(e0).some((e) => e.kind === 'bait' && e.phase === 'place'), 6);
  await until('the puff over the box', () => work(e0).some((e) => e.kind === 'bait' && e.phase === 'puff'), 6);
  await S.waitSim(0.35);
  await still('pest_lab_spray', LOW);
  await until('the bait job ends', () => work(e0).some((e) => e.kind === 'bait' && e.phase === 'end'), 6);
  const bait = work(e0).filter((e) => e.kind === 'bait');
  for (const e of bait) note(quote(e));
  if (bait.map((e) => e.phase).join(',') !== 'start,place,puff,end') return fail(`bait job events ${bait.map((e) => e.phase)}`);
  const placed = bait.find((e) => e.phase === 'place');
  const puff = bait.find((e) => e.phase === 'puff');
  const boxes = D.region('baitBoxes');
  note(`bait boxes ${JSON.stringify(boxes)}`);
  if (!Array.isArray(boxes) || boxes.length !== 1 || boxes[0].by !== 'exterminator') return fail(`bait boxes ${JSON.stringify(boxes)}`);
  if (Math.hypot(boxes[0].pos[0] - placed.at[0], boxes[0].pos[2] - placed.at[2]) > 0.01) return fail('the box is not where it was laid');
  if (!puff.gas) return fail('the puff spawned no gas cloud');
  const clouds = D.region('hazards').gas;
  const cloud = clouds.find((c) => c.id === puff.gas);
  if (!cloud) return fail(`gas cloud ${puff.gas} not in region('hazards'): ${JSON.stringify(clouds.map((c) => c.id))}`);
  note(`gas cloud ${JSON.stringify(cloud)}`);
  if (cloud.source !== 'sprayer:exterminator') return fail(`cloud source ${cloud.source}`);
  if (Math.hypot(cloud.pos[0] - placed.at[0], cloud.pos[2] - placed.at[2]) > 0.2) return fail('the puff is not over the box');
  if (pest().state !== 'patrol') return fail(`he is not calm after the bait job: ${pest().state}`);

  // ---- B: sneak north along the dark west wall into his beam.
  const eB = mark();
  let firstLit = -1;
  let suspiciousAt = -1;
  let beamAtSusp = 0;
  let maxBeam = 0;
  let shotTaken = false;
  const wallX = -2.5;
  const t0 = now();
  for (;;) {
    const p = pos();
    const g = pest();
    const l = player().light;
    maxBeam = Math.max(maxBeam, g.beam);
    if (g.beam > 0 && firstLit < 0) {
      firstLit = now();
      note(`in his beam ${g.beam} at ${JSON.stringify(p.map(r2))}, light ${l}, ${g.state} meter ${g.meter}`);
    }
    if (g.state !== 'patrol' && suspiciousAt < 0) {
      suspiciousAt = now();
      beamAtSusp = g.beam;
      note(`exterminator ${g.state} (meter ${g.meter}, beam ${g.beam}, sees ${g.sees}) with the rat at ${JSON.stringify(p.map(r2))}, light ${l}`);
    }
    if (firstLit >= 0 && l > 0.5 && !shotTaken) {
      shotTaken = true;
      stop();
      await still('pest_lab_beam', { pos: [-1.0, 0.75, -1.4], target: [-1.15, 0.45, 1.3] });
    }
    if (suspiciousAt >= 0) break;
    if (now() - t0 > 60) return fail(`not suspicious after 60 s of sim (${why()})`);
    if (p[2] > 2.4) return fail(`reached the north wall unseen (${why()}, max beam ${maxBeam})`);
    D.input('sneak', true);
    move(wallX - p[0] + 0.0001, 1);
    await S.frames(1);
  }
  stop();
  D.input('sneak', false);
  note(`events ${aiEvents(eB)}`);
  if (firstLit < 0) return fail('his beam never reached the rat');
  if (!(beamAtSusp > 0)) return fail(`the rat was not in his beam when he turned ${pest().state}`);

  // ---- C: the rat keeps still; he comes closer and sprays at it.
  const eC = mark();
  await until('he sprays at the rat', () => work(eC).some((e) => e.kind === 'spray' && e.phase === 'puff'), 25);
  const spray = work(eC).filter((e) => e.kind === 'spray');
  for (const e of spray) note(quote(e));
  const sp = spray.find((e) => e.phase === 'puff');
  if (sp.target !== 'rat' || !sp.gas) return fail(`spray puff ${JSON.stringify(sp)}`);
  const c2 = D.region('hazards').gas.find((c) => c.id === sp.gas);
  if (!c2 || c2.source !== 'sprayer:exterminator') return fail(`the spray at the rat made no cloud: ${JSON.stringify(D.region('hazards').gas)}`);
  note(`spray cloud ${JSON.stringify(c2)}, rat at ${JSON.stringify(pos().map(r2))}`);
  await S.waitSim(0.4);
  await still('pest_lab_spray_rat', { pos: [-2.0, 0.45, -0.9], target: [-1.6, 0.4, 1.2] });
  await still('pest_lab_overview', { pos: [-1.0, 2.6, -2.2], target: [-0.8, 0.2, 1.1] });
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
  D.timeScale(1);
}
