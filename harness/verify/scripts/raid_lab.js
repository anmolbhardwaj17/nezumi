// Raid lab (P6-011). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY through
// window.__nezumi.debug.input (move, sneak, interact); the script reads state, events, region('raid'), region('aiState'),
// region('hazards'), region('bake'). Staging only: region('raid', {on}) lays the raid over the den, respawn at the den's (and
// the raid's) anchors, region('aiRemove') takes the two raid men out for the torch part and region('aiSpawn') posts one raid
// exterminator (the raid's own spec, its chest torch, at the raid's lab post in Haru's room) so the sweep is the same every run.
// Region den, night, heavy rain (the raid's look).
//   0  the raid: two exterminators with chest torches (raid_ext_a, raid_ext_b) in the den, the Kujo trap over the drain exit
//      (its collider stops the rat short of drain_exit), the siren cards on, the den's bake still applied with the same hash.
//   B  a sneaking rat under the nest rim: the rat sneaks onto Haru's nest and tucks in under its rim (the hide verb); the posted
//      man's torch sweeps across Haru's room (look around at the lab post by the pier, the beam on the rat at times) for 9 s: never found
//      (reason hidden, the meter stays under the notice line).
//   A  a walking rat in the cone: out of the nest and walking across the west room floor in his sweep: found (the beam on him,
//      sees, ai:state to suspicious or alert by sight), events quoted.
//   C  gas from a sprayer: the rat stands in his view; he sprays at it (ai:work spray puff); the cloud is a raid cloud (hides);
//      a sight line through it reads `smoke` (x0.25); the rat walks into it and stands: breath held, then a gas pip
//      (player:hurt source gas), events quoted.
// Stills: raid_lab_sweep (the torch over the nest, rat height), raid_lab_found, raid_lab_gas.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const LAB_ID = 'raid_lab_ext';
const man = (id = LAB_ID) => {
  const g = D.region('aiState', { id });
  return Array.isArray(g) ? g[0] : undefined;
};
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const mark = () => D.events().at(-1)?.t ?? 0;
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
  const g = man();
  const p = player();
  return `rat ${JSON.stringify(pos().map(r2))} ${p.mode} hidden ${p.hidden} stamina ${r3(p.stamina)}${g ? `, man ${g.state} meter ${g.meter} sees ${g.sees} blind ${g.blind} beam ${g.beam} rate ${g.rate}` : ''}`;
};
const until = (what, fn, simSec = 30) => S.until(what, fn, simSec, { ctx: why });
const press = async (a) => {
  D.input(a, true);
  await S.frames(2);
  D.input(a, false);
  await S.frames(2);
};
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.08;
  const t0 = S.clock().t;
  for (;;) {
    const p = pos();
    if (Math.hypot(x - p[0], z - p[2]) <= tol) break;
    if (o.stopIf && o.stopIf()) break;
    if (S.clock().t - t0 > (o.timeout ?? 15)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(p.map(r2))} (${player().mode})`);
    D.input('sneak', !!o.sneak);
    move(x - p[0], z - p[2]);
    await S.frames(1);
  }
  stop();
  D.input('sneak', false);
};
const shots = [];
const still = async (name, cam) => {
  stop();
  const yaw0 = camYaw();
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  D.setCamera(cam);
  await S.frames(2);
  await S.shot(name);
  shots.push(name);
  D.region('cameraPlace', { yaw: yaw0 });
  D.region('aiCones', { on: true });
  await S.frames(1);
};
// The posted exterminator: a raid exterminator (the raid's spec: chest torch, tank) on one long look round at the raid's lab
// post in Haru's room, facing the nest (the drawer chest under the arch hides that floor from the raid's own arch post).
const LAB_MAN = {
  id: LAB_ID,
  archetype: 'exterminator',
  at: 'raid_den_west_post',
  flashlight: true,
  walkway: [[-1.35, 0, -0.55], [-1.35, 0, -1.15]],
  route: [{ anchor: 'raid_den_west_post', wait: 300, look: true, yaw: -0.44 }],
};

try {
  if (D.state().region !== 'den') return fail(`region is ${D.state().region}`);
  const bake0 = D.region('bake');
  // ---- 0: the raid over the den.
  const r = D.region('raid', { on: true });
  if (!r || !r.on) return fail(`raid did not start: ${JSON.stringify(r)}`);
  const raidEv = D.events().filter((e) => e.type === 'raid:state').at(-1);
  note(`raid:state ${JSON.stringify(raidEv?.data)}`);
  await S.frames(10);
  const men = ['raid_ext_a', 'raid_ext_b'].map((id) => man(id));
  if (men.some((g) => !g)) return fail(`raid men missing: ${JSON.stringify(D.region('aiState').map((g) => g.id))}`);
  for (const g of men) {
    if (g.archetype !== 'exterminator' || !g.flashlight || !g.flashlight.on) return fail(`${g.id}: ${g.archetype} torch ${JSON.stringify(g.flashlight)}`);
    note(`${g.id} ${g.archetype} ${g.state} at ${JSON.stringify(g.pos)}, chest torch on`);
  }
  if (!r.trap || r.sirens.length !== 2) return fail(`trap ${r.trap}, sirens ${r.sirens.length}`);
  const bake1 = D.region('bake');
  note(`bake before ${bake0.state} ${bake0.hash}, with the raid ${bake1.state} ${bake1.hash}`);
  if (bake1.state !== 'applied' || bake1.hash !== bake0.hash) return fail('the raid changed the den bake');
  // The trap: walking the basin south from the wet pipe toward drain_exit stops at the trap's face (z 0.98), short of the exit (z 1.2).
  D.respawn('a_bridge_east');
  await until('rat down', () => player().grounded, 5);
  await goto(1.55, 0.3, { timeout: 10 });
  const t0 = S.clock().t;
  while (S.clock().t - t0 < 2.5) {
    move(0, 1);
    await S.frames(1);
  }
  stop();
  const stopZ = pos()[2];
  note(`walking south in the basin the rat stops at z ${r2(stopZ)} (trap face 0.98, drain_exit 1.2)`);
  if (stopZ > 1.0) return fail(`the rat got past the trap's face: z ${stopZ}`);

  // ---- B: a sneaking rat under the nest rim (the hide verb), the torch sweeps over it.
  // The hide prompt needs a human in the region (P2-043): the east room man stays (the pier hides the west room from him)
  // until the rat is tucked in.
  D.region('aiRemove', { id: 'raid_ext_b' });
  D.respawn('raid_den_west_floor');
  await until('rat down', () => player().grounded, 5);
  await goto(-2.1, 1.02, { sneak: true, tol: 0.1 });
  const foci = [];
  for (let i = 0; i < 60 && player().focus !== 'hide:hide_nest'; i++) {
    await S.frames(1);
    if (!foci.includes(String(player().focus))) foci.push(String(player().focus));
  }
  if (player().focus !== 'hide:hide_nest') return fail(`no hide prompt at the nest: focus ${JSON.stringify(foci)}, ${why()}`);
  await press('interact');
  await until('tucked in the nest', () => player().hidden === true, 4);
  note(`rat sneaked onto the nest and hid under its rim at ${JSON.stringify(pos().map(r2))}`);
  D.region('aiRemove', { id: 'raid_ext_a' });
  if (!D.region('aiSpawn', { spec: LAB_MAN })) return fail('the lab man did not spawn');
  const tB = mark();
  let beamB = 0;
  let meterB = 0;
  const reasons = new Set();
  const sB = S.clock().t;
  while (S.clock().t - sB < 9) {
    await S.frames(1);
    const g = man();
    if (!g) continue;
    beamB = Math.max(beamB, g.beam);
    meterB = Math.max(meterB, g.meter);
    if (!g.sees) reasons.add(g.blind);
  }
  const statesB = since(tB, 'ai:state').filter((e) => e.data.id === LAB_ID).map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`);
  note(`B 9 s of sweep over the nest: beam on the rat up to ${r3(beamB)}, meter max ${r3(meterB)}, not seen because ${[...reasons].join(', ')}, states ${JSON.stringify(statesB)}`);
  if (beamB <= 0) return fail('B: the torch never swept over the nest');
  if (meterB >= 0.15) return fail(`B: the hidden rat filled the meter to ${meterB}`);
  if (statesB.some((s) => /alert|suspicious/.test(s))) return fail(`B: he noticed the hidden rat: ${statesB}`);
  // A still at the sweep's middle, the torch over the nest.
  await still('raid_lab_sweep', { pos: [-2.6, 0.16, 0.2], target: [-1.6, 0.6, 0.2] });

  // ---- A: a walking rat in his cone.
  const tA = mark();
  D.input('move', [1, 0]);
  await until('out of the nest', () => player().hidden === false, 3);
  stop();
  let found = null;
  let beamA = 0;
  const pts = [[-1.6, 1.4], [-2.5, 1.2], [-1.7, 0.8], [-2.5, 0.7]];
  for (let i = 0; i < 12 && !found; i++) {
    const [x, z] = pts[i % pts.length];
    await goto(x, z, {
      timeout: 8,
      stopIf: () => {
        const g = man();
        if (g) beamA = Math.max(beamA, g.beam);
        return !!g && (g.state === 'suspicious' || g.state === 'alert' || g.state === 'investigate');
      },
    });
    const ev = since(tA, 'ai:state').find((e) => e.data.id === LAB_ID && /suspicious|alert|investigate/.test(e.data.to));
    if (ev) found = ev;
  }
  if (!found) return fail(`A: the walking rat was never found (beam max ${beamA})`);
  const gA = man();
  note(`A walking rat found: @${found.t.toFixed(2)}s ai:state ${found.data.from}>${found.data.to}:${found.data.reason}, beam max ${r3(beamA)}, meter ${gA.meter}, sees ${gA.sees}`);
  if (beamA <= 0) return fail('A: he found the rat but never with his torch on it');
  await still('raid_lab_found', { pos: [-2.3, 0.17, 1.6], target: [-1.5, 0.8, -0.4] });

  // ---- C: gas from his sprayer hides and hurts the rat.
  const tC = mark();
  await goto(-1.9, 0.75, { timeout: 8 });
  await until('he sprays at the rat', () => since(tC, 'ai:work').some((e) => e.data.id === LAB_ID && e.data.kind === 'spray' && e.data.phase === 'puff'), 25);
  const puff = since(tC, 'ai:work').find((e) => e.data.kind === 'spray' && e.data.phase === 'puff');
  note(`@${puff.t.toFixed(2)}s ai:work spray puff by ${puff.data.id} gas ${puff.data.gas}`);
  const gasEv = since(tC, 'hazard:gas').find((e) => e.data.phase === 'spawn' && e.data.source === `sprayer:${LAB_ID}`);
  if (!gasEv) return fail('no gas spawn from his sprayer');
  note(`@${gasEv.t.toFixed(2)}s hazard:gas spawn ${gasEv.data.id} at ${JSON.stringify(gasEv.data.pos.map(r2))} r ${gasEv.data.radius} source ${gasEv.data.source}`);
  const cloud = () => D.region('hazards').gas.find((c) => c.id === gasEv.data.id);
  if (!cloud()?.hides) return fail(`the raid cloud does not hide: ${JSON.stringify(cloud())}`);
  // Hides: while the cloud is on his line to the rat he sees through smoke (reason smoke, rate x0.25).
  let smoke = null;
  const sC = S.clock().t;
  while (S.clock().t - sC < 6 && !smoke) {
    await S.frames(1);
    const g = man();
    if (g && g.blind === 'smoke') smoke = { t: S.clock().t, rate: g.rate, meter: g.meter };
  }
  if (!smoke) return fail('C: no sight line through the cloud read smoke');
  note(`C the cloud hides the rat: his sight reason smoke at ${smoke.t.toFixed(2)}s, rate ${smoke.rate}`);
  // Hurts: into the cloud and stand there.
  const c = cloud();
  await goto(c.pos[0], c.pos[2], { tol: 0.15, timeout: 6 });
  const tH = mark();
  await until('a gas pip', () => since(tH, 'player:hurt').some((e) => e.data.source === 'gas'), 14);
  const hurt = since(tH, 'player:hurt').find((e) => e.data.source === 'gas');
  const cough = since(tH, 'noise:emit').find((e) => e.data.kind === 'cough');
  note(`@${hurt.t.toFixed(2)}s player:hurt source gas pips ${hurt.data.pips}/${hurt.data.max}${cough ? `, @${cough.t.toFixed(2)}s noise:emit cough ${cough.data.radius} m` : ''}`);
  await still('raid_lab_gas', { pos: [-2.55, 0.17, 1.4], target: [-1.6, 0.35, 0.1] });
  return { ok: true, log, shots };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
