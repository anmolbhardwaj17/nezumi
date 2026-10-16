// P2B-020 ramen kitchen look pass checks. Page-side script (the body of an async function). Region ramen_kitchen, night, rain.
// Timing (P2-122): sim holds at fixed absolute sim times only, so two builds (HEAD and the look pass) log the same steps.
// 1. Light gem at the kitchen's stealth stations: `region('lightAt', {pos})` at 13 places on two held steps (a plain step and
//    one inside the failing tube's stutter), logged as `gem <station> <normal>/<stutter>` and returned in summary.gems, so a
//    HEAD run and a look pass run compare row by row (a look pass changes colours and render numbers only: within 0.02).
// 2. The M02 and M07 beats at rat height (rk_look_m02_stove_back, rk_look_m02_lid, rk_look_m07_trap, rk_look_m07_cage), plus
//    the exit sign and the range's pilot (rk_look_exit_sign, rk_look_range_pilot).
// 3. The night cook's silhouette: the cook (aiSpawn, senses off) staged in the noren doorway facing the room, the rat 1.5 m
//    away looking at him with the lit dining alcove behind him (rk_look_cook_silhouette); his probe sample is logged.
// 4. The failing tube flickers in play: the visual clock is released (P2B-105 holds it for the openings shots) and two held
//    frames 0.3 s apart inside the stutter, one with the tube on and one dipped, are shot at the tube (rk_look_tube_a,
//    rk_look_tube_b); the frame difference is measured from the PNGs by the caller (harness side).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const P = Math.PI;
const r3 = (n) => Math.round(n * 1000) / 1000;
try {
  D.region('visualClock', { at: null });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);

  // ---- 1. Light gem at the stealth stations.
  const STATIONS = [
    ['drain_spawn', [-1.2, 0, 0.85]],
    ['under_counter_a', [-1.4, 0, -1.15]],
    ['shade_a', [-1.15, 0, -1.15]],
    ['under_fridge', [1.75, 0, -1.05]],
    ['fridge_front', [1.25, 0, -1.05]],
    ['mop_bucket', [-1.65, 0, 1.42]],
    ['back_door_gap', [0.1, 0, 1.82]],
    ['m07_gnaw', [0.4, 0, 1.22]],
    ['m07_string', [-1.5, 0, 0.85]],
    ['island_north', [0.0, 0, -0.2]],
    ['counter_edge', [-1.1, 0.9, -1.5]],
    ['stove_back', [0.25, 1.27, -1.935]],
    ['noren_doorway', [-2.45, 0, 0.55]],
  ];
  // The failing tube: phase = (t x 0.17) mod 1, stutter above 0.88 (t mod 5.882 in 5.18 to 5.88).
  const CYCLE = 1 / 0.17;
  const T_PLAIN = 2 * CYCLE + 2.0;
  const T_STUTTER = 2 * CYCLE + 5.3;
  if (S.hold().t > T_PLAIN - 0.5) return fail(`sim time ${S.hold().t.toFixed(2)} is past the first fixed hold (${T_PLAIN.toFixed(2)} s)`);
  const gems = {};
  for (const [label, t] of [['plain', T_PLAIN], ['stutter', T_STUTTER]]) {
    S.release();
    await S.holdAt(t);
    await S.frames(1);
    for (const [id, p] of STATIONS) {
      const v = D.region('lightAt', { pos: p });
      gems[id] = gems[id] || {};
      gems[id][label] = v;
    }
  }
  S.release();
  for (const [id] of STATIONS) note(`gem ${id} ${gems[id].plain}/${gems[id].stutter}`);
  const li = D.region('lightInfo');
  if (li) note(`ambient ${li.ambient}; sources ${li.sources.length}`);

  // ---- 2. Beats at rat height.
  const BEATS = [
    ['m02_stove_back', { feet: [0.25, 1.27, -1.935], yaw: 0.35, pitch: 0.3 }],
    ['m02_lid', { feet: [0.27, 0.95, -1.45], yaw: 0, pitch: 0.2 }],
    ['m07_trap', { feet: [0.4, 0, 1.22], yaw: P, pitch: 0.2 }],
    ['m07_cage', { feet: [-1.5, 0, 0.85], yaw: P / 2, pitch: 0.2 }],
    // The practicals the look pass lights: the red exit sign over the back door, the pilot's blue behind the stock pots.
    ['exit_sign', { feet: [1.0, 0, 0.6], yaw: -0.57, pitch: -0.1 }],
    ['range_pilot', { feet: [0.25, 0.95, -1.4], yaw: P, pitch: 0.22 }],
  ];
  for (const [id, args] of BEATS) {
    if (!D.region('cameraPlace', args)) return fail(`${id}: cameraPlace failed`);
    await S.waitSim(0.6);
    D.hud(false);
    const ci = D.region('cameraInfo') || {};
    if (ci.clear === false) note(`${id}: camera not clear`);
    await S.shot(`rk_look_${id}`);
  }

  // ---- 3. The night cook against the lit alcove, from rat height.
  D.region('aiRemove', { id: 'cook' });
  if (!D.region('aiSpawn', { spec: { id: 'cook', archetype: 'night_cook', at: 'noren_doorway', route: [], overrides: { fillRate: 0, hearing: 0 } } })) return fail('could not spawn the cook');
  const COOK = [-2.2, 0, 0.55];
  D.region('aiStage', { id: 'cook', at: COOK, yaw: P / 2 });
  const RAT = [-1.15, 0, 0.95];
  const yawToCook = Math.atan2(COOK[0] - RAT[0], COOK[2] - RAT[2]);
  if (!D.region('cameraPlace', { feet: RAT, yaw: yawToCook, pitch: -0.05 })) return fail('cook shot: cameraPlace failed');
  await S.waitSim(0.8);
  D.region('aiStage', { id: 'cook', at: COOK, yaw: P / 2 });
  await S.waitSim(0.2);
  const pr = D.region('probes');
  if (pr) note(`probes ${pr.status || pr.state || ''} ${JSON.stringify(pr.actors || pr.samples || pr.player || '').slice(0, 300)}`);
  await S.shot('rk_look_cook_silhouette');
  D.region('aiRemove', { id: 'cook' });

  // ---- 4. The failing tube flickers (visual clock released): two held frames 0.3 s apart inside one stutter.
  const f = (t) => (Math.sin(t * 61) > -0.2 ? 1 : 0.28);
  // Sim steps are 1/60 s, so search whole steps: 0.3 s is 18 steps; one frame with the tube on, the other dipped.
  const inStutter = (t) => ((t * 0.17) % 1) > 0.885;
  let tA = null;
  for (let n = Math.ceil(4 * CYCLE * 60); n < 7 * CYCLE * 60 && tA === null; n++) {
    const t = n / 60;
    const t2 = (n + 18) / 60;
    if (inStutter(t) && inStutter(t2) && f(t) !== f(t2)) tA = t;
  }
  if (tA === null) return fail('no tube on / tube dipped pair found in the stutter windows');
  if (!D.region('cameraPlace', { feet: [-0.2, 0, 1.45], yaw: 2.2, pitch: 0.1 })) return fail('tube shot: cameraPlace failed');
  await S.waitSim(0.3);
  D.setCamera({ pos: [-0.3, 0.35, 1.6], target: [1.0, 2.85, 0.95] });
  const vc = D.region('visualClock');
  note(`visual clock ${vc && vc.held === null ? 'released' : JSON.stringify(vc)}`);
  if (S.hold().t > tA - 0.2) return fail(`sim ${S.hold().t.toFixed(2)} is past the tube hold ${tA.toFixed(2)}`);
  const shots = [];
  for (const [name, t] of [['rk_look_tube_a', tA], ['rk_look_tube_b', tA + 18 / 60]]) {
    S.release();
    await S.holdAt(t);
    await S.frames(2);
    await window.__shot(name);
    shots.push({ name, t: r3(t), f: f(t), level: (D.region('lightInfo') || { sources: [] }).sources.filter((s) => s.kind !== 'fill').map((s) => s.intensity).slice(0, 2) });
  }
  S.release();
  note(`tube shots ${JSON.stringify(shots)}`);
  return { ok: true, log, summary: { gems, tube: shots } };
} catch (e) {
  S.release();
  return fail(String(e && e.message ? e.message : e));
}
