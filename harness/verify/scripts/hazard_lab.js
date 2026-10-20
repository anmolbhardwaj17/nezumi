// Hazard volumes lab (P3-007). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY
// through window.__nezumi.debug.input (move, sneak); the script reads state, events, region('hazards'), region('aiState').
// Staging only: respawn at the lab's anchors between parts, region('hazards', {smoke}) for the open sight run,
// region('aiRemove') once the smoke part is done, region('hazards', {spawn}) for a sprayed cloud, debug cameras for stills.
// Region stealth_lab_hazard: a charcoal grill in lamp A's pool (heat zone round it, a column of grill smoke over it), the cook
// standing still east of it facing west across the smoke, a standing gas cloud over a spray can west of the table.
//   C  smoke cover: the rat walks the lit strip west of the lamp (smoke_run_n, south for RUN_STEPS steps) while the cook
//      looks at it through the smoke (perception reason smoke), then the same walk with the smoke switched off. Every step's
//      sight rate through smoke is 0.25 of the open one at the same place, and the meter fills at a quarter of the open rate.
//   A  gas: walk into the cloud and stand: the breath is held (stamina drains 0.25 a second and never refills), at 0 a cough
//      (noise:emit kind cough, 2.0 m, from the player) and a pip (player:hurt source gas), the next 1.5 s later; out of it the
//      bar refills and the coughing stops.
//   B  heat: walk up to the grill: hazard:zone heat enter, the first pip (source heat) 0.6 s later, the next 1.2 s after it.
//   D  a sprayed cloud (the spawn API through region('hazards', {spawn})): drifts at its speed and ends at its life.
//   Stills at rat height: hazard_smoke_rat, hazard_gas_rat, hazard_heat_rat, hazard_overview_rat (+ hazard_gas_follow, the
//   follow camera inside the cloud).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const REGION = 'stealth_lab_hazard';
const DT = 1 / 60;
const RUN_STEPS = 24;
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const r4 = (n) => Math.round(n * 10000) / 10000;
const H = (a) => D.region('hazards', a || {});
const cook = () => {
  const g = D.region('aiState', { id: 'cook' });
  return Array.isArray(g) ? g[0] : undefined;
};
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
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
  const g = cook();
  const h = H().rat;
  return `rat ${JSON.stringify(pos().map(r2))} mode ${player().mode} stamina ${r3(player().stamina)} hazards ${JSON.stringify(h)}${g ? `, cook ${g.state} meter ${g.meter} rate ${g.rate} ${g.blind}` : ''}`;
};
const until = (what, fn, simSec = 30) => S.until(what, fn, simSec, { ctx: why });
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.08;
  const t0 = S.clock().t;
  for (;;) {
    const p = pos();
    if (Math.hypot(x - p[0], z - p[2]) <= tol) break;
    if (o.stopIf && o.stopIf()) break;
    if (S.clock().t - t0 > (o.timeout ?? 20)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(p.map(r2))} (${player().mode})`);
    D.input('sneak', !!o.sneak);
    move(x - p[0], z - p[2]);
    await S.frames(1);
  }
  stop();
  D.input('sneak', false);
};
const clean = (on) => {
  D.ui('setting', { path: 'access.subtitles', value: !on });
  D.region('aiCones', { on: !on });
};
const shots = [];
const still = async (name, pose) => {
  stop();
  const yaw0 = camYaw();
  clean(true);
  D.setCamera(pose);
  await S.frames(2);
  await S.shot(name);
  shots.push(name);
  clean(false);
  D.region('cameraPlace', { yaw: yaw0 });
  await S.frames(2);
};
const summary = {};

/** One smoke cover run: respawn at the north end of the strip, walk south RUN_STEPS steps, log the cook's sight each step. */
async function sightRun(label) {
  D.respawn('smoke_run_n');
  // Stand still a moment: the light at the rat is sampled at 10 Hz, and the first sample after the respawn still held the
  // dark wall's light (its phase differs run to run).
  await S.frames(10);
  const rows = [];
  for (let k = 0; k < RUN_STEPS; k++) {
    move(0, -1);
    await S.frames(1);
    const g = cook();
    rows.push({ k, pos: pos().map(r3), rate: g.rate, blind: g.blind, meter: g.meter, state: g.state });
  }
  stop();
  const g = cook();
  note(`${label}: rates ${rows.map((r) => r.rate).join(',')} meter ${g.meter} ${g.state}`);
  // Out of his sight (the dark west wall), and wait for his meter to run back to 0.
  await goto(-2.65, 2.4, { sneak: true, timeout: 20 });
  await until(`${label}: the cook's meter back to 0`, () => cook().meter === 0 && cook().state !== 'investigate' && cook().state !== 'alert', 30);
  return rows;
}

try {
  D.ui('setting', { path: 'access.colorblind', value: false });
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== REGION) return fail(`region is ${D.state().region}, not ${REGION}`);
  const h0 = H();
  if (h0.none || h0.gas.length !== 1 || h0.heat.length !== 1 || h0.smoke.length !== 1) return fail(`the lab should have one of each hazard: ${JSON.stringify(h0).slice(0, 300)}`);
  if (!cook()) return fail('no cook in the lab');
  note(`hazards: gas ${JSON.stringify(h0.gas[0])}, heat ${JSON.stringify(h0.heat[0])}, smoke ${JSON.stringify(h0.smoke[0])}; view ${JSON.stringify(h0.view)}`);
  D.hud(false);

  // ---- C. Smoke cover.
  await until('the cook calm at the start', () => cook().meter === 0, 10);
  // Rat height still: the strip west of the lamp, looking east through the smoke at the cook.
  D.respawn('smoke_run_n');
  await S.frames(4);
  await still('hazard_smoke_rat', { pos: [-1.15, 0.15, 2.3], target: [1.8, 0.5, 1.55] });
  await goto(-2.65, 2.4, { sneak: true, timeout: 20 });
  await until("the cook's meter back to 0", () => cook().meter === 0, 30);
  const smoky = await sightRun('smoke');
  H({ smoke: false });
  const open = await sightRun('open');
  H({ smoke: true });
  const pairs = smoky.map((s, i) => ({ s, o: open[i] })).filter((p) => p.o && p.s.rate > 0 && p.o.rate > 0);
  const samePlace = pairs.every((p) => Math.hypot(p.s.pos[0] - p.o.pos[0], p.s.pos[2] - p.o.pos[2]) < 1e-3);
  const ratios = pairs.map((p) => p.s.rate / p.o.rate);
  const blindSmoke = smoky.filter((r) => r.rate > 0).every((r) => r.blind === 'smoke');
  const blindOpen = open.filter((r) => r.rate > 0).every((r) => r.blind === 'seen');
  // Meter fill per second over the steps both runs fill from (rate over the notice floor 0.03 in both).
  const fillSteps = pairs.filter((p) => p.s.rate >= 0.03 && p.o.rate >= 0.03);
  const k0 = fillSteps[0]?.s.k ?? 0;
  const k1 = fillSteps.at(-1)?.s.k ?? 0;
  const fill = (rows) => ((rows[k1]?.meter ?? 0) - (rows[Math.max(0, k0 - 1)]?.meter ?? 0)) / Math.max(DT, (k1 - k0 + 1) * DT);
  const fillSmoke = fill(smoky);
  const fillOpen = fill(open);
  summary.smoke = {
    steps: RUN_STEPS,
    paired: pairs.length,
    samePlace,
    rateSmoke: r4(smoky.reduce((a, r) => a + r.rate, 0) / smoky.length),
    rateOpen: r4(open.reduce((a, r) => a + r.rate, 0) / open.length),
    ratioMin: r4(Math.min(...ratios)),
    ratioMax: r4(Math.max(...ratios)),
    fillSmokePerS: r4(fillSmoke),
    fillOpenPerS: r4(fillOpen),
    fillRatio: r4(fillSmoke / fillOpen),
    openPeak: Math.max(...open.map((r) => r.meter)),
    blindSmoke,
    blindOpen,
    sample: { smoke: smoky[12], open: open[12] },
  };
  note(`smoke: ${JSON.stringify(summary.smoke)}`);
  if (pairs.length < RUN_STEPS * 0.8) return fail(`smoke: only ${pairs.length} of ${RUN_STEPS} steps seen in both runs`, { summary });
  if (!samePlace) return fail('smoke: the two runs did not walk the same places', { summary });
  if (!blindSmoke || !blindOpen) return fail(`smoke: perception reasons wrong (smoke run all 'smoke': ${blindSmoke}, open run all 'seen': ${blindOpen})`, { summary });
  if (summary.smoke.ratioMin < 0.245 || summary.smoke.ratioMax > 0.255) return fail(`smoke: sight rate through smoke is ${summary.smoke.ratioMin} to ${summary.smoke.ratioMax} of the open rate, not 0.25`, { summary });
  if (!(summary.smoke.fillRatio > 0.22 && summary.smoke.fillRatio < 0.28)) return fail(`smoke: the meter filled at ${summary.smoke.fillRatio} of the open rate, not about 0.25`, { summary });
  if (summary.smoke.openPeak >= 0.3) return fail(`smoke: the open run took the meter to ${summary.smoke.openPeak} (past suspicious, the escalation slows it)`, { summary });
  // The cook has done his part: out of the room, so the gas and heat checks run unwatched.
  D.region('aiRemove', { id: 'cook' });

  // ---- A. Gas: in, hold the breath, cough at 0, cough again 1.5 s later, out.
  D.respawn('gas_out');
  await S.frames(4);
  const eA = mark();
  const gin = D.state().player;
  note(`gas: at ${JSON.stringify(gin.pos.map(r2))} stamina ${gin.stamina}`);
  const target = H().gas[0].pos;
  await goto(target[0] + 0.15, target[2] + 0.1, { tol: 0.06, timeout: 12 });
  const enter = since(eA, 'hazard:zone').find((e) => e.data.kind === 'gas' && e.data.phase === 'enter');
  if (!enter) return fail('gas: no hazard:zone gas enter while walking into the cloud', { summary });
  const tIn = enter.t;
  const samples = [];
  let rose = false;
  let prevStamina = null;
  while (S.clock().t - tIn < 4.6) {
    await S.frames(1);
    const p = player();
    if (prevStamina !== null && p.stamina > prevStamina + 1e-9) rose = true;
    prevStamina = p.stamina;
    if (samples.length === 0 || S.clock().t - tIn - samples.at(-1).t >= 0.5 - 1e-6) samples.push({ t: r3(S.clock().t - tIn), stamina: r4(p.stamina), holding: H().rat.holding });
    if (since(eA, 'noise:emit').some((e) => e.data.kind === 'cough')) break;
  }
  const gasRate = samples.length >= 3 ? (samples[1].stamina - samples.at(-1).stamina) / (samples.at(-1).t - samples[1].t) : null;
  await until('the first cough', () => since(eA, 'noise:emit').some((e) => e.data.kind === 'cough'), 3);
  // Rat height still: the rat in the cloud (from outside it), then the follow camera's own view from inside it.
  await still('hazard_gas_rat', { pos: [-0.75, 0.14, -0.55], target: [target[0], 0.12, target[2] + 0.05] });
  D.hud(true);
  await S.frames(2);
  await S.shot('hazard_gas_follow');
  shots.push('hazard_gas_follow');
  D.hud(false);
  await until('the second cough', () => since(eA, 'noise:emit').filter((e) => e.data.kind === 'cough').length >= 2, 3);
  const coughs = since(eA, 'noise:emit').filter((e) => e.data.kind === 'cough');
  const gasHurt = since(eA, 'player:hurt').filter((e) => e.data.source === 'gas');
  summary.gas = {
    enteredAt: r3(tIn),
    staminaSamples: samples,
    drainPerS: gasRate === null ? null : r4(gasRate),
    refilledInside: rose,
    firstCoughAfter: r3(coughs[0].t - tIn),
    coughGap: r3(coughs[1].t - coughs[0].t),
    cough: { radius: coughs[0].data.radius, source: coughs[0].data.source, kind: coughs[0].data.kind },
    pips: gasHurt.map((e) => ({ t: r3(e.t - tIn), pips: e.data.pips })),
  };
  // Out of the cloud (east): the breath goes, the bar refills, no more coughs.
  const eOut = mark();
  await goto(target[0] + 1.1, target[2], { tol: 0.1, timeout: 10 });
  await S.waitSim(2);
  summary.gas.afterLeaving = { stamina: r3(player().stamina), holding: H().rat.holding, coughs: since(eOut, 'noise:emit').filter((e) => e.data.kind === 'cough').length };
  note(`gas: ${JSON.stringify(summary.gas)}`);
  if (gasRate === null || Math.abs(gasRate - 0.25) > 0.02) return fail(`gas: stamina drained ${gasRate} a second in the cloud, not 0.25`, { summary });
  if (rose) return fail('gas: stamina rose while holding the breath', { summary });
  if (!samples.slice(1).every((s) => s.holding)) return fail('gas: the breath was not held in the cloud', { summary });
  if (summary.gas.firstCoughAfter < 3.9 || summary.gas.firstCoughAfter > 4.3) return fail(`gas: the first cough came ${summary.gas.firstCoughAfter} s after going in (a full bar is 4 s)`, { summary });
  if (summary.gas.cough.radius !== 2 || summary.gas.cough.source !== 'player') return fail(`gas: the cough noise is ${JSON.stringify(summary.gas.cough)}, not 2.0 m from the player`, { summary });
  if (Math.abs(summary.gas.coughGap - 1.5) > 0.03) return fail(`gas: the coughs came ${summary.gas.coughGap} s apart, not 1.5`, { summary });
  if (gasHurt.length < 2) return fail(`gas: ${gasHurt.length} gas pips, want one per cough`, { summary });
  if (summary.gas.afterLeaving.coughs > 0 || summary.gas.afterLeaving.holding || summary.gas.afterLeaving.stamina <= samples.at(-1).stamina) return fail(`gas: out of the cloud ${JSON.stringify(summary.gas.afterLeaving)}`, { summary });

  // ---- B. Heat: walk up to the grill.
  D.respawn('heat_out');
  await S.frames(4);
  const eB = mark();
  const grill = H().heat[0];
  const gx = (grill.min[0] + grill.max[0]) / 2;
  await goto(gx - 0.05, grill.min[2] + 0.07, { tol: 0.03, timeout: 8, stopIf: () => since(eB, 'hazard:zone').some((e) => e.data.kind === 'heat' && e.data.phase === 'enter') });
  // A few cm further in so the feet stay inside while the clock runs.
  for (let k = 0; k < 6; k++) {
    move(0, 1);
    await S.frames(1);
  }
  stop();
  const hin = since(eB, 'hazard:zone').find((e) => e.data.kind === 'heat' && e.data.phase === 'enter');
  if (!hin) return fail(`heat: never entered the zone (${why()})`, { summary });
  await until('two heat pips', () => since(eB, 'player:hurt').filter((e) => e.data.source === 'heat').length >= 2, 4);
  const heatHurt = since(eB, 'player:hurt').filter((e) => e.data.source === 'heat');
  const left = since(eB, 'hazard:zone').filter((e) => e.data.kind === 'heat' && e.data.phase === 'leave' && e.t < heatHurt[1].t);
  summary.heat = { enteredAt: r3(hin.t), firstPipAfter: r3(heatHurt[0].t - hin.t), pipGap: r3(heatHurt[1].t - heatHurt[0].t), pips: heatHurt.map((e) => e.data.pips), leftBetween: left.length };
  await still('hazard_heat_rat', { pos: [gx - 0.55, 0.13, grill.min[2] - 0.2], target: [gx, 0.12, (grill.min[2] + grill.max[2]) / 2] });
  note(`heat: ${JSON.stringify(summary.heat)}`);
  if (left.length > 0) return fail('heat: the rat left the zone before the second pip', { summary });
  if (Math.abs(summary.heat.firstPipAfter - 0.6) > 1.5 * DT) return fail(`heat: the first pip came ${summary.heat.firstPipAfter} s after stepping in, not 0.6`, { summary });
  if (Math.abs(summary.heat.pipGap - 1.2) > 1.5 * DT) return fail(`heat: the pips came ${summary.heat.pipGap} s apart, not 1.2`, { summary });
  await goto(gx - 0.05, grill.min[2] - 0.45, { tol: 0.1, timeout: 6 });

  // Overview from rat height (the gas over the spray can, the grill, its glow and smoke column).
  D.respawn('start');
  await S.frames(4);
  await still('hazard_overview_rat', { pos: [-1.0, 0.18, -1.6], target: [-0.9, 0.3, 1.0] });

  // ---- D. A sprayed cloud: the spawn API (drift 0.2 m/s east, life 12 s) moves and ends on time.
  const eD = mark();
  const sp = H({ spawn: { pos: [1.6, 0.25, -0.9], radius: 0.8, drift: [0.2, 0, 0], life: 12 } });
  const spawned = since(eD, 'hazard:gas').find((e) => e.data.phase === 'spawn' && e.data.id === sp.spawned);
  const p0 = H().gas.find((g) => g.id === sp.spawned).pos;
  await S.waitSim(2);
  const p1 = H().gas.find((g) => g.id === sp.spawned).pos;
  await until('the sprayed cloud thins away', () => since(eD, 'hazard:gas').some((e) => e.data.phase === 'end' && e.data.id === sp.spawned), 12);
  const ended = since(eD, 'hazard:gas').find((e) => e.data.phase === 'end' && e.data.id === sp.spawned);
  summary.spray = { id: sp.spawned, spawn: spawned ? spawned.data : null, speed: r3((p1[0] - p0[0]) / 2), life: r3(ended.t - spawned.t) };
  note(`spray: ${JSON.stringify(summary.spray)}`);
  if (!spawned) return fail('spray: no hazard:gas spawn event', { summary });
  if (Math.abs(summary.spray.speed - 0.2) > 0.01) return fail(`spray: the cloud drifted ${summary.spray.speed} m/s, not 0.2`, { summary });
  if (Math.abs(summary.spray.life - 12) > 0.05) return fail(`spray: the cloud lived ${summary.spray.life} s, not 12`, { summary });

  summary.shots = shots;
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e), { summary });
}
