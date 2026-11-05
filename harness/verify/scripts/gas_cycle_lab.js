// Gas cycle chambers lab (P6-014, GAME.md "Chapter 5 systems": Gas cycle). Page-side: the body of an async function. Rules
// (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input (move, sprint); the script reads state,
// events, region('gasCycle'), region('lightAt') and ui('state'). Staging only: respawn at the lab's anchors and a health
// refill between runs, region('gasCycle', {seek, id, at}) moves the region clock to a phase of chamber_a before a run (a seek,
// not a hold: the cycle keeps running through the crossing), {hold} only for the stills, debug cameras for stills.
// Region gas_cycle_lab: chamber_a, a 4 m fumigation tunnel along x (x -2 to 2) with its red lamp on the west lintel; chamber_b
// north of it on its own seeded offset.
//   P  the probe: two chambers, offsets differ, the phase table safe 4, warning 1.5, fill 1, gas 4, clear 1.5 (12 s).
//   A  a sprint crossing from the west mouth started at the start of the safe phase: no gas hurt, out before the warning ends.
//   B  a walk crossing started 3 s into the safe phase: the gas comes while the rat is still inside: at least one player:hurt
//      source gas (the time into the cycle and the HP quoted), hazard:zone gas enter for chamber_a.
//   E  gas:phase events in order over a crossing (warning, fill, gas ...) and the chamber sounds in the audio log (the hiss at
//      the warning, the vents at the fill).
//   H  the HUD ring: shown at the west mouth (phase, words, count), hidden at `far` (more than 3 m from both chambers).
//   G  the light gem at the west mouth in the warning (the lamp at full) and in the safe phase: the same (the lamp is render
//      only).
//   Stills from rat height of chamber_a in each phase: gas_cycle_safe, gas_cycle_warning, gas_cycle_fill, gas_cycle_gas,
//   gas_cycle_clear (down the tunnel from the west mouth), gas_cycle_side_gas (through the south glass), gas_cycle_lamp (the
//   beacon close up in the warning), gas_cycle_hud (the follow camera with the HUD ring up).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const REGION = 'gas_cycle_lab';
const CH = 'chamber_a';
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const player = () => D.state().player;
const pos = () => player().pos;
const G = (a) => D.region('gasCycle', a || {});
const chamber = () => (G().chambers || []).find((c) => c.id === CH);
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
const stop = () => {
  D.input('move', [0, 0]);
  D.input('sprint', false);
};
const why = () => {
  const c = chamber();
  return `rat ${JSON.stringify(pos().map(r2))} mode ${player().mode} pips ${player().health ? player().health.pips : '?'} chamber ${c ? `${c.phase} u ${c.u} cycle ${c.cycleT}` : 'none'}`;
};
const until = (what, fn, simSec = 30) => S.until(what, fn, simSec, { ctx: why });
const shots = [];
const still = async (name, pose, hud = false) => {
  stop();
  const yaw0 = camYaw();
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.hud(hud);
  if (pose) D.setCamera(pose);
  await S.frames(6);
  await S.shot(name);
  shots.push(name);
  if (pose) D.region('cameraPlace', { yaw: yaw0 });
  D.hud(true);
  await S.frames(2);
};
const summary = {};

/** One crossing of chamber_a from its west mouth to past its east mouth: sprint or walk, started `at` (0 to 1) into the safe phase. */
async function cross(label, sprint, at) {
  D.region('health', { refill: true });
  D.respawn('a_west');
  await S.frames(12);
  await until(`${label}: on the ground`, () => player().grounded && player().mode === 'ground', 5);
  const box = chamber();
  const t0 = mark();
  G({ seek: 'safe', id: CH, at });
  const c0 = chamber();
  const pips0 = player().health.pips;
  const rows = [];
  const start = S.clock().t;
  let inside = { in: null, out: null };
  for (;;) {
    const p = pos();
    if (p[0] > box.max[0] + 0.25) break;
    if (S.clock().t - start > 12) throw new Error(`${label}: the crossing took over 12 s (${why()})`);
    D.input('sprint', sprint);
    move(1, (box.min[2] + box.max[2]) / 2 - p[2]);
    await S.frames(1);
    const c = chamber();
    const q = pos();
    const insideNow = q[0] >= box.min[0] && q[0] <= box.max[0];
    if (insideNow && inside.in === null) inside.in = { t: r3(S.clock().t - start), cycleT: c.cycleT, phase: c.phase };
    if (!insideNow && inside.in !== null && inside.out === null) inside.out = { t: r3(S.clock().t - start), cycleT: c.cycleT, phase: c.phase };
    rows.push({ t: r3(S.clock().t - start), x: r3(q[0]), phase: c.phase, cycleT: c.cycleT, thick: c.thick, pips: player().health.pips });
  }
  stop();
  await S.frames(4);
  const hurt = since(t0, 'player:hurt').filter((e) => e.data && e.data.source === 'gas');
  const zones = since(t0, 'hazard:zone').filter((e) => e.data.kind === 'gas' && e.data.id === CH);
  const phases = since(t0, 'gas:phase').filter((e) => e.data.id === CH).map((e) => ({ phase: e.data.phase, prev: e.data.prev, clock: e.data.clock }));
  const out = {
    label,
    sprint,
    startPhase: { phase: c0.phase, u: c0.u, cycleT: c0.cycleT },
    entered: inside.in,
    exited: inside.out,
    secs: r3(S.clock().t - start),
    pipsBefore: pips0,
    pipsAfter: player().health.pips,
    hurt: hurt.map((e) => ({ t: r3(e.t), data: e.data })),
    // The steps whose pips dropped: where the rat was and where the cycle was.
    hurtAtCycle: rows.filter((r, i) => r.pips < (i === 0 ? pips0 : rows[i - 1].pips)).map((r) => ({ t: r.t, cycleT: r.cycleT, phase: r.phase, x: r.x, pips: r.pips })),
    zones: zones.map((e) => e.data.phase),
    phases,
  };
  note(`${label}: ${JSON.stringify(out)}`);
  return out;
}

try {
  D.ui('setting', { path: 'access.colorblind', value: false });
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== REGION) return fail(`region is ${D.state().region}, not ${REGION}`);

  // ---- P. The probe.
  const g0 = G();
  if (g0.none || !Array.isArray(g0.chambers) || g0.chambers.length !== 2) return fail(`the lab should have two chambers: ${JSON.stringify(g0).slice(0, 300)}`);
  const [ca, cb] = g0.chambers;
  summary.probe = { clock: g0.clock, chambers: g0.chambers.map((c) => ({ id: c.id, offset: c.offset, period: c.period, phase: c.phase })), lamps: g0.lamps };
  note(`probe: ${JSON.stringify(summary.probe)}`);
  if (ca.period !== 12) return fail(`the cycle is ${ca.period} s, not 12`);
  if (Math.abs(ca.offset - cb.offset) < 0.5) return fail(`the chambers' offsets are too close: ${ca.offset} and ${cb.offset}`);
  if (!Array.isArray(g0.lamps) || g0.lamps.length !== 2) return fail(`no lamps drawn: ${JSON.stringify(g0.lamps)}`);
  // The phase table on the live clock: seek each phase start and read how long it lasts.
  const table = {};
  for (const ph of ['safe', 'warning', 'fill', 'gas', 'clear']) {
    G({ seek: ph, id: CH, at: 0 });
    const c = chamber();
    table[ph] = c.phase === ph ? c.left : `wrong phase ${c.phase}`;
  }
  summary.table = table;
  note(`table: ${JSON.stringify(table)}`);
  const want = { safe: 4, warning: 1.5, fill: 1, gas: 4, clear: 1.5 };
  for (const [k, v] of Object.entries(want)) if (typeof table[k] !== 'number' || Math.abs(table[k] - v) > 0.02) return fail(`phase ${k}: ${table[k]} s, not ${v}`, { summary });

  // ---- H. The HUD ring: hidden far off, shown at the mouth.
  D.respawn('far');
  await S.frames(10);
  const hudFar = D.ui('state').hud.gas;
  const probeFar = G().hud;
  D.respawn('a_west');
  await S.frames(10);
  const hudNear = D.ui('state').hud.gas;
  summary.hud = { far: hudFar, farProbe: probeFar, near: hudNear };
  note(`hud: ${JSON.stringify(summary.hud)}`);
  if (!hudFar || hudFar.shown) return fail(`the HUD ring shows at far (more than 3 m from both chambers): ${JSON.stringify(hudFar)}`, { summary });
  if (!hudNear || !hudNear.shown || hudNear.id !== CH || !hudNear.label || !hudNear.count) return fail(`no HUD ring at the west mouth: ${JSON.stringify(hudNear)}`, { summary });

  // ---- A. Sprint from the start of the safe phase: no gas.
  const A = await cross('A sprint at safe start', true, 0);
  summary.A = A;
  if (A.hurt.length > 0) return fail(`A: the sprint took gas: ${JSON.stringify(A.hurt)}`, { summary });
  if (A.pipsAfter !== A.pipsBefore) return fail(`A: pips ${A.pipsBefore} to ${A.pipsAfter}`, { summary });
  if (!A.exited || A.exited.cycleT > 5.5) return fail(`A: the sprint left the chamber at ${JSON.stringify(A.exited)}`, { summary });

  // ---- B. Walk from 3 s into the safe phase: the gas comes while the rat is inside.
  const B = await cross('B walk at safe + 3 s', false, 0.75);
  summary.B = B;
  if (Math.abs(B.startPhase.cycleT - 3) > 0.05) return fail(`B: started at cycle ${B.startPhase.cycleT}, not 3 s`, { summary });
  if (B.hurt.length < 1) return fail(`B: the walk took no gas (${JSON.stringify(B)})`, { summary });
  if (B.pipsAfter >= B.pipsBefore) return fail(`B: pips ${B.pipsBefore} to ${B.pipsAfter}`, { summary });
  if (!B.zones.includes('enter')) return fail('B: no hazard:zone gas enter for the chamber', { summary });
  if (B.hurtAtCycle.length < 1) return fail('B: no step lost a pip', { summary });
  if (B.hurtAtCycle.some((h) => h.cycleT < 6.0 - 0.05)) return fail(`B: a gas pip before the gas was thick: ${JSON.stringify(B.hurtAtCycle)}`, { summary });

  // ---- E. gas:phase in order over B, and the chamber sounds.
  const order = B.phases.map((p) => p.phase);
  if (order.slice(0, 3).join(',') !== 'warning,fill,gas') return fail(`E: gas:phase order ${order.join(',')}`, { summary });
  let sounds = null;
  try {
    const lg = D.audio('log');
    const ev = (lg && lg.events) || [];
    sounds = { hiss: ev.filter((e) => e.type === 'sfx:play' && e.id === 'sfx_gas_chamber_hiss_cycle').length, vent: ev.filter((e) => e.type === 'sfx:play' && e.id === 'sfx_gas_chamber_vent_open').length };
  } catch (_e) {
    sounds = null;
  }
  summary.sounds = sounds;
  note(`sounds: ${JSON.stringify(sounds)}`);
  if (sounds && (sounds.hiss < 1 || sounds.vent < 1)) return fail(`E: chamber sounds missing in the audio log: ${JSON.stringify(sounds)}`, { summary });

  // ---- G. The light gem in front of the west mouth (under the lamp): warning (lamp full) vs safe.
  const gemAt = [-2.35, 0, -0.5];
  G({ seek: 'warning', id: CH, at: 0.222, hold: true });
  await S.frames(3);
  const gemWarn = D.region('lightAt', { pos: gemAt });
  const lampWarn = (G().lamps || []).find((l) => l.id === CH);
  G({ seek: 'safe', id: CH, at: 0.5, hold: true });
  await S.frames(3);
  const gemSafe = D.region('lightAt', { pos: gemAt });
  const lampSafe = (G().lamps || []).find((l) => l.id === CH);
  summary.gem = { at: gemAt, warning: gemWarn, safe: gemSafe, lampWarning: lampWarn, lampSafe };
  note(`gem: ${JSON.stringify(summary.gem)}`);
  if (typeof gemWarn !== 'number' || typeof gemSafe !== 'number') return fail(`G: no gem reading: ${JSON.stringify(summary.gem)}`, { summary });
  if (Math.abs(gemWarn - gemSafe) > 1e-6) return fail(`G: the red lamp moved the gem: warning ${gemWarn}, safe ${gemSafe}`, { summary });
  if (!lampWarn || lampWarn.lamp < 0.9 || !lampSafe || lampSafe.lamp !== 0) return fail(`G: lamp levels ${JSON.stringify(lampWarn)} / ${JSON.stringify(lampSafe)}`, { summary });

  // ---- Stills, the clock held at each phase.
  D.respawn('a_west');
  await S.frames(10);
  const mouth = { pos: [-3.95, 0.24, -0.95], target: [-1.2, 0.42, -0.5] };
  const side = { pos: [-0.6, 0.18, -1.95], target: [0.2, 0.28, -0.45] };
  for (const [ph, at] of [['safe', 0.5], ['warning', 0.222], ['fill', 0.7], ['gas', 0.5], ['clear', 0.3]]) {
    G({ seek: ph, id: CH, at, hold: true });
    await S.frames(30);
    await still(`gas_cycle_${ph}`, mouth);
  }
  G({ seek: 'gas', id: CH, at: 0.5, hold: true });
  await S.frames(10);
  await still('gas_cycle_side_gas', side);
  // The red lamp close up in the warning (the beacon on the west lintel, its lens lit).
  G({ seek: 'warning', id: CH, at: 0.222, hold: true });
  await S.frames(10);
  await still('gas_cycle_lamp', { pos: [-2.75, 0.62, -0.95], target: [-2.03, 0.84, -0.5] });
  // The follow camera at the mouth with the HUD ring (the warning).
  D.respawn('a_west');
  G({ seek: 'warning', id: CH, at: 0.222, hold: true });
  await S.frames(30);
  await still('gas_cycle_hud', null, true);
  G({ hold: false });
  summary.shots = shots;
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e), { summary });
}
