// HUD off the rat (P2-115). For 120 frames in each of four situations no HUD element (stamina gauge and icon, chips, prompt,
// marker, detection eyes, toast, panels) may overlap the rat's screen box, measured from its skinned body with the tail left
// out (debug.ui('hudOverlap'), the same check verify runs on every shot). The noise ring is a depth tested ring on the floor
// now, so it is not a HUD element; the script checks it is drawn around the paws while the rat makes noise.
//   1 M01: trotting from the nest (noise ring up)
//   2 M01: sprinting on with the stamina draining (gauge beside the rat; shot hud_stamina_sprint)
//   3 M01: sneaking between the sleeping pups (shot hud_off_rat_pups)
//   4 M02: standing by the night cook on the sink counter checkpoint (his eye up; shot hud_off_rat_cook)
// Placement for a phase uses respawn and checkpoints (a HUD check, not a mission proof); the rat moves by debug.input only.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const release = () => {
  D.input('move', [0, 0]);
  D.input('sprint', false);
  D.input('sneak', false);
};
let total = 0;
let bad = 0;
const examples = [];
/** Counts 120 frames; `each(i)` steers before every frame. Returns this phase's overlapping frame count and box sizes. */
async function count(name, each, opts = {}) {
  let over = 0;
  let boxes = 0;
  let hMin = Infinity;
  let hMax = 0;
  let ring = 0;
  let gauge = 0;
  for (let i = 0; i < 120; i++) {
    if (each) each(i);
    await S.frames(1);
    if (opts.shotAt === i) await S.shot(opts.shot);
    const r = D.ui('hudOverlap');
    const hud = D.ui('state').hud;
    if (hud.noiseRing) ring++;
    if (hud.staminaArc) gauge++;
    if (r && r.rat) {
      boxes++;
      const h = r.rat[3] - r.rat[1];
      hMin = Math.min(hMin, h);
      hMax = Math.max(hMax, h);
    }
    if (r && r.overlap && r.overlap.length) {
      over++;
      if (examples.length < 6) examples.push(`${name} frame ${i}: rat ${r.rat.join(',')} under ${r.items.filter((x) => r.overlap.includes(x.name)).map((x) => `${x.name} ${x.rect.join(',')}`).join('; ')}`);
    }
  }
  total += 120;
  bad += over;
  if (over) note(`examples: ${examples.join(' | ')}`);
  note(`${name}: 120 frames, overlapping ${over}, rat box on ${boxes} frames (height ${Math.round(hMin)} to ${Math.round(hMax)} px), noise ring ${ring} frames, stamina gauge ${gauge} frames`);
  return { over, boxes, ring, gauge };
}

try {
  D.ui('setting', { path: 'access.colorblind', value: false });
  // ---- 1. M01, trot east from the nest.
  await D.startMission('M01');
  await S.until('the M01 rat', () => D.state().player && D.state().missionStatus === 'running', 30);
  await S.waitSim(1.0);
  // Toward the chopstick ladder, then on toward the matchbox chest across the open floor (the M01 route).
  const steer = (to) => {
    const p = D.state().player.pos;
    move(to[0] - p[0], to[2] - p[2]);
  };
  const ladder = D.region('anchorPos', { name: 'a_ladder' });
  let leg = 0;
  const trot = await count('trot', () => {
    const p = D.state().player.pos;
    if (leg === 0 && Math.hypot(ladder[0] - p[0], ladder[2] - p[2]) < 0.25) leg = 1;
    steer(leg === 0 ? ladder : [-1.95, 0, -0.9]);
  });
  if (trot.boxes < 100) return fail(`the rat box was measured on only ${trot.boxes} of 120 trot frames`);
  if (trot.ring < 60) return fail(`the noise ring showed on only ${trot.ring} of 120 trot frames`);
  const ringInfo = D.ui('state').hud.noiseRingWorld;
  note(`noise ring in the world: ${JSON.stringify(ringInfo)}`);
  if (!ringInfo || !ringInfo.visible || !(ringInfo.radius > 0.1)) return fail(`the floor noise ring is not drawn: ${JSON.stringify(ringInfo)}`);

  // ---- 2. Sprint on: stamina drains, the gauge shows beside the rat.
  // In the open middle room, up and down between the stall and the stove.
  release();
  if (!D.respawn('a_chest_east')) return fail('no a_chest_east anchor');
  await S.waitSim(0.5);
  D.input('sprint', true);
  let lap = 0;
  const ends = [[0.15, 0, -1.25], [0.15, 0, 1.25]];
  const sprint = await count('sprint', () => {
    const p = D.state().player.pos;
    const to = ends[lap % 2];
    if (Math.hypot(to[0] - p[0], to[2] - p[2]) < 0.3) lap++;
    steer(ends[lap % 2]);
  }, { shotAt: 100, shot: 'hud_stamina_sprint' });
  const st = D.state().player;
  note(`after the sprint: stamina ${st.stamina}, exhausted ${st.exhausted}, gauge ${JSON.stringify(D.ui('state').hud.staminaAt)}`);
  if (sprint.gauge < 30) return fail(`the stamina gauge showed on only ${sprint.gauge} of 120 sprint frames`);
  release();
  await S.frames(2);

  // ---- 3. Sneak between the sleeping pups.
  if (!D.respawn('a_pups')) return fail('no a_pups anchor');
  await S.waitSim(0.6);
  D.input('sneak', true);
  await count('sneak by the pups', () => move(1, 0), { shotAt: 80, shot: 'hud_off_rat_pups' });
  release();
  const pups = D.region('pups');
  note(`pups: ${JSON.stringify(pups)}`);

  // ---- 4. M02 from the sink counter checkpoint: stand by the night cook.
  await D.startMission('M02', { checkpoint: 1 });
  await S.until('the M02 rat in the kitchen', () => D.state().player && D.state().region === 'ramen_kitchen' && D.state().missionStatus === 'running', 40);
  const cook = () => {
    const g = D.region('aiState', { id: 'cook' });
    return Array.isArray(g) ? g[0] : undefined;
  };
  D.timeScale(2);
  await S.until('the cook within 1.4 m', () => {
    const g = cook();
    const p = D.state().player.pos;
    return !!g && Math.hypot(g.pos[0] - p[0], g.pos[2] - p[2]) < 1.4;
  }, 30).catch(() => note('the cook did not come within 1.4 m; counting anyway'));
  D.timeScale(1);
  const g = cook();
  if (g) {
    const p = D.state().player.pos;
    note(`cook ${g.state} meter ${g.meter} at ${JSON.stringify(g.pos.map((n) => +n.toFixed(2)))}, rat ${JSON.stringify(p.map((n) => +n.toFixed(2)))}`);
  }
  // Step out of the shade toward him for a second (so he notices: his eye comes up), then stand still.
  await count('by the cook', (i) => {
    const c = cook();
    if (i < 22 && c) steer(c.pos);
    else D.input('move', [0, 0]);
  }, { shotAt: 100, shot: 'hud_off_rat_cook' });
  note(`eyes: ${JSON.stringify(D.ui('state').hud.eyes.map((e) => `${e.id} ${e.kind} ${e.x},${e.y}`))}`);
  release();

  note(`TOTAL: ${total} frames, overlapping frames ${bad}`);
  if (bad > 0) return fail(`HUD over the rat on ${bad} of ${total} frames: ${examples.join(' | ')}`);
  return { ok: true, log };
} catch (e) {
  release();
  return fail(String(e && e.message ? e.message : e));
}
