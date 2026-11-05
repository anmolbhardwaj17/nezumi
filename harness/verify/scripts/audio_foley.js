// P2B-015 audio_foley: the rat's claw foley, read from the audio probe (debug.audio('log')) and the foley probe
// (region('foley'): the gait's foot plants, cycles and the foley's CPU).
// 1. shotengai (night, clear: dry tile): 3 s each at sneak, walk and gallop on the arcade tile. Every step id matches the
//    surface table, the step count is within 1 of the gait's foot plants (4 a cycle: the rate follows the cadence), the
//    mean gains: walk at least 3 dB over sneak, gallop at least 2 dB under walk (P3-048: fast steps are quieter), no id
//    twice in a row.
// 2. A walk over the cardboard strip, the big puddle, drain grate A and the ramen shop's cloth mat: steps on tile, metal,
//    cloth, cardboard and water, each with its own id. 3. In rain the tile steps are wet tile.
// 4. move_course: landings from 0.2, 1.0 and 2.5 m and a skid stop log one event each, gain rising with the fall; a pole
//    climb logs one scuff a second; no step plays airborne, while the sim is held or in a cutscene.
// 5. back_alley in heavy rain (flooded): wading logs water ids. 6. The foley's CPU per sound (wall ms, printed).
// Rules (VERIFY.md autopilot): the rat moves only through debug.input; respawn and loadRegion are setup. Sim time waits.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const player = () => D.state().player;
const r2 = (n) => Math.round(n * 100) / 100;
const db = (a, b) => 20 * Math.log10(a / b);
const isStep = (e) => e.type === 'sfx:play' && /^sfx_rat_step_/.test(e.id);
const isFoley = (e) => e.type === 'sfx:play' && /^sfx_rat_(step|land|skid|climb|ledge|balance|wade|gnaw_bite|gnaw_tug|gnaw_grind|gnaw_rip|rustle)_/.test(e.id);
// Every sound event of the run, in order (each drain adds to it), for the "no id twice in a row" check over all of it.
const everything = [];
const drain = () => {
  const ev = D.audio('log').events;
  everything.push(...ev);
  return ev;
};
const foley = (a) => D.region('foley', a || {});
// The foley's CPU, summed over every player (a region load makes a new one): read before each load and at the end.
const cpu = { ms: 0, sounds: 0, maxMs: 0 };
const takeCpu = () => {
  const f = foley();
  if (!f) return;
  cpu.ms += f.ms;
  cpu.sounds += f.sounds;
  cpu.maxMs = Math.max(cpu.maxMs, f.maxMs);
  foley({ reset: true });
};

// Move input is camera relative: steer toward a world direction.
const move = (dx, dz, k = 1) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [k * ((dx / len) * right[0] + (dz / len) * right[1]), k * ((dx / len) * fwd[0] + (dz / len) * fwd[1])]);
};
const style = (s) => {
  D.input('sneak', s === 'sneak');
  D.input('sprint', s === 'gallop');
};
const stop = () => {
  D.input('move', [0, 0]);
  style('walk');
};
async function goto(x, z, what, r = 0.12, sec = 20, k = 1) {
  await S.until(what, () => {
    const p = player().pos;
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d < r) return true;
    move(x - p[0], z - p[2], k);
    return false;
  }, sec);
}
// Every step's id names its surface (`sfx_rat_step_<surface>_<a|b|c>`, wet tile `sfx_rat_step_tile_wet_*`), and no foley
// id plays twice in a row.
function checkIds(events, where) {
  for (const e of events.filter(isStep)) {
    if (typeof e.surface !== 'string') return `${where}: step without a surface: ${JSON.stringify(e)}`;
    if (!new RegExp(`^sfx_rat_step_${e.surface}_[abc]$`).test(e.id)) return `${where}: ${e.id} does not match its surface ${e.surface}`;
  }
  const f = events.filter(isFoley);
  for (let i = 1; i < f.length; i++) if (f[i].id === f[i - 1].id) return `${where}: ${f[i].id} twice in a row at ${f[i].t}`;
  return null;
}
async function waitContext() {
  for (let i = 0; i < 600; i++) {
    const st = D.audio('state');
    if (st.context.created && st.context.state === 'running') return null;
    await D.frames(1);
  }
  return 'no running AudioContext 600 frames after the key press';
}

try {
  const bad0 = await waitContext();
  if (bad0) return fail(bad0);

  // ---- 1. Speed classes on dry tile ------------------------------------------------------------------------------
  await D.loadRegion('shotengai', { time: 'night', weather: 'clear' });
  await S.waitSim(1.5);
  foley({ reset: true });
  const LANE_Z = -0.5;
  const cls = {};
  for (const [name, lead, x0] of [['sneak', 0.8, 3.0], ['walk', 0.8, 3.0], ['gallop', 1.0, 3.0]]) {
    stop();
    await goto(x0, LANE_Z, `the lane start for ${name}`);
    stop();
    await S.waitSim(0.6);
    style(name);
    const t0 = S.clock().t;
    await S.until(`${name} lead in`, () => {
      move(1, 0);
      return S.clock().t - t0 >= lead;
    }, lead + 1);
    drain();
    const f0 = foley();
    const w0 = S.clock().t;
    await S.until(`3 s at ${name}`, () => {
      const p = player().pos;
      move(1, (LANE_Z - p[2]) * 2);
      return S.clock().t - w0 >= 3.0;
    }, 4);
    const f1 = foley();
    const ev = drain();
    stop();
    const steps = ev.filter(isStep);
    const plants = f1.downs - f0.downs;
    // The gait phase wraps every 64 cycles (RatAnimator): a 3 s window is far shorter.
    const cycles = ((f1.cycles - f0.cycles) % 64 + 64) % 64;
    const gains = steps.map((e) => e.gain);
    const mean = gains.reduce((a, b) => a + b, 0) / Math.max(1, gains.length);
    cls[name] = { steps: steps.length, plants, cycles: r2(cycles), perSec: r2(steps.length / 3), cadence: r2((4 * cycles) / 3), mean: Math.round(mean * 10000) / 10000, gait: f1.gait, surfaces: [...new Set(steps.map((e) => e.surface))] };
    note(`${name}: ${steps.length} steps, ${plants} foot plants, ${r2(cycles)} gait cycles (${cls[name].perSec}/s against 4 x cadence ${cls[name].cadence}/s), mean gain ${cls[name].mean}, gait ${f1.gait}, on ${cls[name].surfaces.join(',')}`);
    if (steps.length < 6) return fail(`${name}: only ${steps.length} steps in 3 s`);
    if (Math.abs(steps.length - plants) > 1) return fail(`${name}: ${steps.length} step sounds against ${plants} foot plants`);
    if (Math.abs(steps.length - 4 * cycles) > Math.max(2, 0.12 * steps.length)) return fail(`${name}: ${steps.length} steps in ${r2(cycles)} gait cycles (want 4 a cycle)`);
    const bad = checkIds(ev, name);
    if (bad) return fail(bad);
    if (!steps.every((e) => e.surface === 'tile')) return fail(`${name}: the lane is dry tile, steps on ${cls[name].surfaces}`);
    if (!steps.every((e) => typeof e.rate === 'number' && Math.abs(e.rate - 1) <= 0.0701)) return fail(`${name}: pitch jitter out of 1 +- 0.07: ${JSON.stringify(steps.map((e) => e.rate).slice(0, 8))}`);
  }
  const dSW = db(cls.walk.mean, cls.sneak.mean);
  const dWG = db(cls.walk.mean, cls.gallop.mean);
  note(`gains: walk over sneak ${dSW.toFixed(2)} dB, gallop under walk ${dWG.toFixed(2)} dB`);
  if (!(dSW >= 3) || !(dWG >= 2)) return fail(`speed class gains: want walk 3 dB over sneak and gallop 2 dB under walk: sneak ${cls.sneak.mean}, walk ${cls.walk.mean}, gallop ${cls.gallop.mean}`);

  // ---- 2. Surfaces: cardboard strip, the big puddle, drain grate A, the ramen shop's cloth mat ----------------------
  stop();
  drain();
  const route = [[3.0, 2.0, 'tile'], [5.0, 2.6, 'the cardboard strip'], [6.6, 1.95, 'the big puddle'], [7.3, 1.6, 'past the puddle'], [10.5, 0.4, 'north of grate A'], [10.5, -0.3, 'over grate A'], [5.42, -2.4, 'toward the ramen mat'], [5.42, -3.3, 'the ramen mat']];
  for (const [x, z, what] of route) await goto(x, z, what, 0.1, 20);
  stop();
  await S.waitSim(0.5);
  const tour = drain();
  const surf = {};
  for (const e of tour.filter(isStep)) surf[e.surface] = (surf[e.surface] || 0) + 1;
  note(`surface walk: ${JSON.stringify(surf)}`);
  const badT = checkIds(tour, 'surface walk');
  if (badT) return fail(badT);
  for (const s of ['tile', 'metal', 'cloth', 'cardboard', 'water']) if (!surf[s]) return fail(`surface walk: no step on ${s}: ${JSON.stringify(surf)}`);

  // ---- 3. Rain: the arcade tile is wet --------------------------------------------------------------------------
  takeCpu();
  await D.loadRegion('shotengai', { time: 'night', weather: 'rain' });
  await S.waitSim(1.0);
  drain();
  {
    const p0 = player().pos;
    const t0 = S.clock().t;
    await S.until('1.5 s of walking in the rain', () => {
      move(1, (LANE_Z - player().pos[2]) * 2);
      return S.clock().t - t0 >= 1.5;
    }, 3);
    stop();
    const wet = drain().filter(isStep);
    const badW = checkIds(wet, 'rain');
    if (badW) return fail(badW);
    const ws = [...new Set(wet.map((e) => e.surface))];
    note(`rain: ${wet.length} steps from ${JSON.stringify(p0.map(r2))} on ${ws.join(',')}`);
    if (wet.length < 4 || !wet.every((e) => e.surface === 'tile_wet')) return fail(`rain: the arcade tile steps should be tile_wet: ${ws.join(',')}`);
  }

  // ---- 4. move_course: landings, a skid stop, a pole climb; nothing airborne, held or in a cutscene ----------------
  takeCpu();
  await D.loadRegion('move_course', { time: 'night', weather: 'clear' });
  await S.waitSim(0.5);
  const lands = {};
  for (const [anchor, key, k] of [['s_drop_020', '0.2', 1], ['s_drop_100', '1.0', 0.4], ['s_drop_250', '2.5', 0.4]]) {
    stop();
    if (!D.respawn(anchor)) return fail(`no anchor ${anchor}`);
    await S.waitSim(0.6);
    drain();
    const air = [];
    let inAir = null;
    const t0 = S.clock().t;
    // Off the deck and 1 s on the floor below (a 0.2 m walk off lands inside the coyote time: no air mode at all).
    await S.until(`the drop off ${anchor}`, () => {
      const pl = player();
      D.input('move', [0, k]);
      const t = S.clock().t;
      if (pl.mode === 'air' && inAir === null) inAir = t;
      if (pl.mode !== 'air' && inAir !== null) {
        air.push([inAir, t]);
        inAir = null;
      }
      return t - t0 >= 2.4;
    }, 4);
    stop();
    await S.waitSim(0.3);
    const ev = drain();
    const L = ev.filter((e) => e.type === 'sfx:play' && /^sfx_rat_land/.test(e.id));
    const last = player().lastLanding;
    lands[key] = { n: L.length, id: L[0]?.id, gain: L[0]?.gain, surface: L[0]?.surface, fall: last ? r2(last.height) : null, kind: last?.kind };
    note(`landing ${key} m: ${L.length} event(s) ${L.map((e) => `${e.id} gain ${e.gain} on ${e.surface}`).join('; ')}; fall ${lands[key].fall}, ${lands[key].kind}`);
    if (L.length !== 1) return fail(`landing from ${key} m logged ${L.length} landing events`);
    // No footstep while airborne (a step's sim time inside an air interval, its touch down frame excluded).
    for (const [a, b] of air) {
      const inside = ev.filter((e) => isStep(e) && e.t > a + 1e-6 && e.t < b - 1e-6);
      if (inside.length > 0) return fail(`landing ${key}: ${inside.length} footsteps while airborne (${a}..${b})`);
    }
  }
  if (!(lands['0.2'].gain < lands['1.0'].gain && lands['1.0'].gain < lands['2.5'].gain)) return fail(`landing gains do not rise with the fall: ${JSON.stringify(lands)}`);

  // Skid stop: a gallop down the run lane, the stick let go.
  stop();
  if (!D.respawn('s_run_lane')) return fail('no anchor s_run_lane');
  await S.waitSim(0.6);
  style('gallop');
  {
    const t0 = S.clock().t;
    await S.until('a gallop down the lane', () => {
      D.input('move', [0, 1]);
      return S.clock().t - t0 >= 1.6;
    }, 3);
    drain();
    D.input('move', [0, 0]);
    style('walk');
    await S.waitSim(0.8);
    const ev = drain();
    const sk = ev.filter((e) => e.type === 'sfx:play' && /^sfx_rat_skid_/.test(e.id));
    note(`skid stop: ${sk.length} event(s) ${sk.map((e) => `${e.id} gain ${e.gain} on ${e.surface}`).join('; ')}`);
    if (sk.length !== 1) return fail(`the skid stop logged ${sk.length} skid events`);
  }

  // Pole climb: up the pole for 2.6 s, one claw scuff on the grab and one each second after.
  stop();
  if (!D.respawn('s_pole')) return fail('no anchor s_pole');
  await S.waitSim(0.6);
  drain();
  {
    let start = null;
    await S.until('2.6 s up the pole', () => {
      D.input('move', [0, 1]);
      if (player().mode === 'climb' && start === null) start = S.clock().t;
      return start !== null && S.clock().t - start >= 2.6;
    }, 6);
    const ev = drain();
    stop();
    const sc = ev.filter((e) => e.type === 'sfx:play' && /^sfx_rat_climb_/.test(e.id));
    const gaps = sc.slice(1).map((e, i) => r2(e.t - sc[i].t));
    note(`pole climb: ${sc.length} scuffs (${[...new Set(sc.map((e) => e.id.replace(/_[abc]$/, '')))].join(',')}), gaps ${JSON.stringify(gaps)} s`);
    if (sc.length < 3 || gaps.some((g) => Math.abs(g - 1) > 0.05)) return fail(`pole climb: want one scuff a second, got ${sc.length} with gaps ${JSON.stringify(gaps)}`);
  }

  // Held by the sim: walking with the stick held, the hold pauses everything: no sound while held.
  stop();
  if (!D.respawn('s_run_lane')) return fail('no anchor s_run_lane');
  await S.waitSim(0.5);
  {
    const t0 = S.clock().t;
    await S.until('walking', () => {
      D.input('move', [0, 1]);
      return S.clock().t - t0 >= 0.8;
    }, 2);
    await S.holdNow();
    const h = S.hold();
    drain();
    const fh = foley();
    await D.frames(45);
    const held = drain().filter(isFoley);
    const fh2 = foley();
    S.release();
    await S.waitSim(0.5);
    stop();
    note(`sim held at ${JSON.stringify(h && h.t)}: ${held.length} foley sounds, ${fh2.downs - fh.downs} foot plants over 45 frames`);
    if (held.length > 0 || fh2.downs !== fh.downs) return fail(`footsteps while the sim is held: ${held.length} sounds, ${fh2.downs - fh.downs} plants`);
  }

  // Cutscene: the rat stops under it (input muted) and makes no footstep while it plays.
  // P3-047: the cutscene starts only after its lines load (async, several frames on a loaded machine). The rat must be
  // standing still first, or its last plants while it slows from the walk above land in that gap, before the mute, and
  // read as cutscene steps. Still: no new foot plant and under 2 mm of travel for 0.3 s of sim time.
  {
    let still = null;
    await S.until('the rat to stand still', () => {
      D.input('move', [0, 0]);
      const f = foley();
      const p = player().pos;
      if (!still || f.downs !== still.downs || Math.hypot(p[0] - still.p[0], p[2] - still.p[2]) > 0.002) still = { t: S.clock().t, downs: f.downs, p };
      return S.clock().t - still.t >= 0.3;
    }, 3);
    drain();
    if (D.ui('cutscene', { id: 'TEST_cut' }) !== true) return fail('ui(cutscene) refused TEST_cut');
    await S.until('the cutscene to start', () => D.state().cutscene !== undefined || foley().muted, 3);
    const c0 = foley();
    const t0 = S.clock().t;
    await S.until('1.5 s of the cutscene', () => {
      D.input('move', [0, 1]);
      return S.clock().t - t0 >= 1.5;
    }, 3);
    const c1 = foley();
    const ev = drain().filter(isStep);
    D.ui('cutscene', { skip: true });
    D.input('move', [0, 0]);
    await S.until('the cutscene to end', () => !foley().muted, 5);
    note(`cutscene: muted ${c0.muted}/${c1.muted}, ${ev.length} footsteps (gated plants ${c1.gated})`);
    if (!c0.muted || !c1.muted || ev.length > 0) return fail(`footsteps in a cutscene: muted ${c0.muted}/${c1.muted}, ${ev.length} steps`);
  }

  // ---- 5. back_alley flooded: wading -------------------------------------------------------------------------------
  takeCpu();
  await D.loadRegion('back_alley', { time: 'night', weather: 'heavy_rain' });
  await S.waitSim(1.0);
  {
    const p0 = player().pos;
    // Off the west landing (dry concrete) into the flood, then 1.5 s of wading.
    const tl = S.clock().t;
    await S.until('into the flood', () => {
      move(1, 0);
      return !!player().wading && S.clock().t - tl >= 0.6;
    }, 4);
    drain();
    const t0 = S.clock().t;
    let wading = true;
    await S.until('1.5 s of wading', () => {
      const pl = player();
      if (!pl.wading) wading = false;
      move(1, 0);
      return S.clock().t - t0 >= 1.5;
    }, 3);
    stop();
    const ev = drain();
    const st = ev.filter((e) => e.type === 'sfx:play' && /^sfx_rat_(step|wade)_/.test(e.id));
    const ids = [...new Set(st.map((e) => e.id.replace(/_[abc]$/, '')))];
    note(`flood from ${JSON.stringify(p0.map(r2))}: wading ${wading}, ${st.length} steps: ${ids.join(',')}`);
    if (st.length < 4 || !st.every((e) => /water/.test(e.id) && e.surface === 'water')) return fail(`flood: steps are not water ids: ${ids.join(',')}`);
  }

  // ---- 6. No id twice in a row over everything, and the CPU at each sound ------------------------------------------
  drain();
  const badAll = checkIds(everything, 'the whole run');
  if (badAll) return fail(badAll);
  takeCpu();
  const per = cpu.sounds > 0 ? cpu.ms / cpu.sounds : null;
  // The judged number: 4 blocks of 300 footsteps at the feet (the surface ray, then pick, jitter, emit and the sound's
  // start), each block timed as a whole. The in-play figure times each sound alone with performance.now, whose steps are
  // coarse (up to 0.1 ms in a page that is not cross-origin isolated), and includes each take's first synthesis: printed only.
  const benches = [];
  for (let i = 0; i < 4; i++) {
    benches.push(foley({ bench: 300 }));
    D.audio('log');
    await D.frames(20);
  }
  const best = benches.map((b) => b.perStepMs).sort((a, b) => a - b);
  const med = (best[1] + best[2]) / 2;
  note(`foley CPU a step (block bench, wall ms): ray ${benches.map((b) => b.rayMs).join('/')}, sound ${benches.map((b) => b.soundMs).join('/')}, step ${benches.map((b) => b.perStepMs).join('/')} (median ${med.toFixed(4)}); in play ${cpu.sounds} sounds timed one by one: mean ${per === null ? null : per.toFixed(4)}, max ${cpu.maxMs.toFixed(3)}`);
  if (!(med <= 0.1)) return fail(`foley CPU ${med} ms a step (budget 0.1)`);
  return { ok: true, log, data: { classes: cls, surfaces: surf, landings: lands, cpu: { perStepMs: med, benches, inPlayMean: per === null ? null : Math.round(per * 10000) / 10000, inPlayMax: cpu.maxMs, sounds: cpu.sounds } } };
} catch (e) {
  return fail(`threw: ${e && e.stack ? e.stack : e}`);
}
