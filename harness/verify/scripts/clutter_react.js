// P2B-029 loose clutter reacts to the rat (tiny noise). Page-side script (the body of an async function). Parts by
// `?clutterpart=` (default `kitchen,shotengai,guard,cost`):
//   kitchen    (night, rain) the rat walks (debug.input, steered to a point every frame) through the coin cluster north of
//   shotengai  the drain and on through the receipt cluster (arcade: the two clusters in from the west entrance). From the
//              first push, 6 frames 0.1 s apart from a fixed low side camera (clutter_<k|sg>_1 to _6, sheet
//              sheet_clutter_<k|sg>): a cap or coin on its rim (rolling) and a receipt sliding. The probe shows the promoted
//              bodies moving, then all asleep within 4 s of the last push; the audio log has the tick and scuff sounds
//              (quiet); every clutter noise event is source `clutter` with a radius of at most 0.5 m; the rat is never
//              pushed (its path is the one it was steered on).
//   guard      the kitchen cook (sight off, ears on) stands 2 m from the coin cluster facing away while the rat brushes it:
//              his meter stays 0 and he stays calm; the clutter noises reached him at 2 m (none heard).
//   cost       a full pool (24 bodies, `region('clutter', {bench: 24})`, refilled) for 1.5 s: the clutter step's worst and
//              mean ms with a full pool (at most 0.3 ms), printed beside the frame probe's CPU numbers (debug.perf).
const D = window.__nezumi.debug;
const S = window.__sim;
const params = new URLSearchParams(location.search);
const parts = (params.get('clutterpart') || 'kitchen,shotengai,guard,cost').split(',');
const log = [];
const note = (s) => log.push(s);
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const r3 = (n) => Math.round(n * 1000) / 1000;
const C = (a) => D.region('clutter', a || {});
const player = () => D.state().player;
const pos = () => player().pos;
const grounded = () => player() && player().grounded;
const camYaw = () => D.region('cameraYaw');
const summary = { sheets: [] };

/** Steers the stick toward (x, z) for this frame (camera relative, as a player would). */
const steer = (x, z, sneak = false) => {
  const p = pos();
  const dx = x - p[0];
  const dz = z - p[2];
  const len = Math.hypot(dx, dz);
  if (len < 0.02) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('sneak', sneak);
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};

/** Steers to `to` every frame until `done()` (or `simSec` runs out: throws). */
async function drive(to, done, simSec, what) {
  await S.until(what, () => {
    if (done()) return true;
    steer(to[0], to[1]);
    return false;
  }, simSec);
}

async function load(region) {
  await D.loadRegion(region, { time: 'night', weather: 'rain' });
  await S.until(`${region} loaded`, () => D.state().region === region && grounded(), 20);
  D.hud(false);
}

/**
 * One region: walk from `from` through the coin cluster and on through the receipt cluster to `to`, a 6 frame sequence
 * from the first push, then wait for every body to sleep.
 */
async function pass(cfg) {
  await load(cfg.region);
  const yaw = Math.atan2(cfg.to[0] - cfg.from[0], cfg.to[1] - cfg.from[1]);
  D.region('cameraPlace', { feet: [cfg.from[0], 0, cfg.from[1]], yaw, pitch: 0.3 });
  await S.frames(10);
  const p0 = C();
  if (p0.none) return `${cfg.region}: no clutter`;
  const coins = C({ near: cfg.coins, r: 0.13 }).near.filter((i) => ['coin', 'bottle_cap'].includes(i.id));
  const receipts = C({ near: cfg.receipts, r: 0.16 }).near.filter((i) => ['paper_scrap', 'paper_ball', 'cigarette_butt'].includes(i.id));
  note(`${cfg.region}: ${p0.items} reacting items in ${p0.meshes} meshes; coin cluster ${coins.map((i) => i.id).join(',')}; receipt cluster ${receipts.map((i) => i.id).join(',')}`);
  if (coins.length < 4 || receipts.length < 3) return `${cfg.region}: the clusters are missing (${coins.length} coins, ${receipts.length} receipts)`;
  D.setCamera(cfg.cam);
  await S.frames(3);
  D.audio('log');
  const ev0 = D.events().length;
  const t0 = S.clock().t;
  const path = [];
  const seq = [];
  // Walk until the first push.
  await drive(cfg.to, () => {
    path.push(pos().slice());
    return C().live > 0;
  }, 6, `${cfg.region}: the first push`);
  const tPush = S.clock().t;
  for (let k = 1; k <= 6; k++) {
    await drive(cfg.to, () => {
      path.push(pos().slice());
      return S.clock().t >= tPush + k * 0.1 - 1e-6;
    }, 2, `${cfg.region}: frame ${k}`);
    const pr = C();
    seq.push({ k, t: r3(S.clock().t - tPush), live: pr.live, bodies: pr.bodies });
    await S.shot(`clutter_${cfg.tag}_${k}`);
  }
  // On to the end of the walk, then stand still.
  await drive(cfg.to, () => Math.hypot(pos()[0] - cfg.to[0], pos()[2] - cfg.to[1]) < 0.06, 6, `${cfg.region}: the end of the walk`);
  D.input('move', [0, 0]);
  let lastPush = S.clock().t;
  let promoted = C().stats.promoted;
  let asleepAt = null;
  await S.until(`${cfg.region}: every body asleep`, () => {
    const pr = C();
    if (pr.stats.promoted !== promoted) {
      promoted = pr.stats.promoted;
      lastPush = S.clock().t;
    }
    if (pr.live === 0) {
      asleepAt = S.clock().t;
      return true;
    }
    return false;
  }, 8);
  const pr = C();
  const audio = D.audio('log').events.filter((e) => e.type === 'sfx:play' && /^sfx_clutter_/.test(e.id || ''));
  const noises = D.events().slice(ev0).filter((e) => e.type === 'noise:emit' && e.data.source === 'clutter');
  const all = seq.flatMap((s) => s.bodies);
  const rolled = all.filter((b) => ['coin', 'bottle_cap'].includes(b.id) && b.tilt > 0.5 && b.speed > 0.05);
  const slid = all.filter((b) => ['paper_scrap', 'paper_ball', 'cigarette_butt'].includes(b.id) && b.speed > 0.03);
  const travel = Math.max(0, ...all.map((b) => b.travel));
  const out = {
    region: cfg.region,
    walk: r3(S.clock().t - t0),
    promoted: pr.stats.promoted,
    maxLive: pr.stats.maxLive,
    hits: pr.hits,
    rolledIds: [...new Set(rolled.map((b) => b.id))],
    slidIds: [...new Set(slid.map((b) => b.id))],
    maxTravel: r3(travel),
    asleepAfterLastPush: r3(asleepAt - lastPush),
    sounds: { metal: audio.filter((e) => e.id === 'sfx_clutter_tick_metal').length, paper: audio.filter((e) => e.id === 'sfx_clutter_scuff_paper').length, maxGain: Math.max(0, ...audio.map((e) => e.gain)) },
    noise: { count: noises.length, maxRadius: r3(Math.max(0, ...noises.map((e) => e.data.radius))), kinds: [...new Set(noises.map((e) => e.data.kind))] },
    seq: seq.map((s) => `${s.k}: live ${s.live} [${s.bodies.map((b) => `${b.id} v${b.speed} tilt${b.tilt} ${b.roll}`).join('; ')}]`),
  };
  note(`${cfg.region}: ${JSON.stringify({ ...out, seq: undefined })}`);
  for (const s of out.seq) note(`  ${cfg.tag} ${s}`);
  summary[cfg.tag] = out;
  summary.sheets.push({
    name: `sheet_clutter_${cfg.tag}`,
    title: `${cfg.region}: the rat walks through the coin and receipt clusters (night, rain)`,
    subtitle: `6 frames 0.1 s apart from the first push; rolled ${out.rolledIds.join(', ')}; slid ${out.slidIds.join(', ')}`,
    times: seq.map((s) => `+${s.t.toFixed(1)} s`),
    rows: [{ label: cfg.region, sub: `${out.promoted} promoted`, shots: seq.map((s) => `clutter_${cfg.tag}_${s.k}`) }],
  });
  // The rat is never pushed: every step of the walk moved toward the goal (no sideways shove off the path).
  let off = 0;
  const L = Math.hypot(cfg.to[0] - cfg.from[0], cfg.to[1] - cfg.from[1]);
  for (const p of path) off = Math.max(off, Math.abs(((p[0] - cfg.from[0]) * (cfg.to[1] - cfg.from[1]) - (p[2] - cfg.from[1]) * (cfg.to[0] - cfg.from[0])) / L));
  out.ratOffPath = r3(off);
  if (out.promoted < 4) return `${cfg.region}: only ${out.promoted} bodies promoted`;
  if (!rolled.length) return `${cfg.region}: no cap or coin rolled on its rim in the 6 frames`;
  if (!slid.length) return `${cfg.region}: no receipt slid in the 6 frames`;
  if (!(asleepAt !== null && asleepAt - lastPush <= 4)) return `${cfg.region}: bodies still awake ${asleepAt === null ? 'at the end' : r3(asleepAt - lastPush)} s after the last push`;
  if (out.maxLive > 24) return `${cfg.region}: ${out.maxLive} live bodies (pool 24)`;
  if (!out.sounds.metal || !out.sounds.paper) return `${cfg.region}: the audio log misses a tick (${JSON.stringify(out.sounds)})`;
  if (out.sounds.maxGain > 0.1) return `${cfg.region}: a clutter tick is not quiet (gain ${out.sounds.maxGain})`;
  if (!out.noise.count || out.noise.maxRadius > 0.5 || out.noise.kinds.some((k) => k !== 'clutter')) return `${cfg.region}: clutter noise ${JSON.stringify(out.noise)}`;
  if (off > 0.05) return `${cfg.region}: the rat left its line by ${r3(off)} m`;
  return null;
}

const KITCHEN = { region: 'ramen_kitchen', tag: 'k', coins: [-1.25, 0.32], receipts: [-1.3, -0.12], from: [-1.25, 0.78], to: [-1.31, -0.42], cam: { pos: [-1.82, 0.13, 0.06], target: [-1.27, 0.0, 0.06] } };
const ARCADE = { region: 'shotengai', tag: 'sg', coins: [2.4, 0.9], receipts: [2.85, 0.78], from: [1.85, 1.05], to: [3.35, 0.65], cam: { pos: [2.77, 0.13, 1.38], target: [2.62, 0.0, 0.84] } };

async function guard() {
  await load('ramen_kitchen');
  const c = KITCHEN.coins;
  D.region('aiRemove', { id: 'cook' });
  if (!D.region('aiSpawn', { spec: { id: 'cook', archetype: 'night_cook', at: 'cook_a', route: [], overrides: { fillRate: 0 } } })) return 'could not spawn the cook';
  // 2 m east of the coin cluster, facing away (east).
  const at = [c[0] + 2.0, 0, c[1]];
  if (!D.region('aiStage', { id: 'cook', at, yaw: Math.PI / 2 })) return 'could not stage the cook';
  D.region('cameraPlace', { feet: [c[0], 0, c[1] + 0.5], yaw: Math.PI, pitch: 0.3 });
  await S.waitSim(1);
  const ev0 = D.events().length;
  let meter = 0;
  const states = new Set();
  const cook = () => D.region('aiState', { id: 'cook' })[0];
  const p0 = C().stats.promoted;
  await drive([c[0], c[1] - 0.35], () => {
    const g = cook();
    meter = Math.max(meter, g.meter);
    states.add(g.state);
    return Math.hypot(pos()[0] - c[0], pos()[2] - (c[1] - 0.35)) < 0.06;
  }, 6, 'the brush past the coins');
  D.input('move', [0, 0]);
  for (let i = 0; i < 60; i++) {
    await S.frames(1);
    const g = cook();
    meter = Math.max(meter, g.meter);
    states.add(g.state);
  }
  const g = cook();
  const noises = D.events().slice(ev0).filter((e) => e.type === 'noise:emit' && e.data.source === 'clutter');
  const dists = noises.map((e) => Math.hypot(e.data.pos[0] - g.pos[0], e.data.pos[2] - g.pos[2]));
  const out = { cookAt: g.pos.map(r3), promoted: C().stats.promoted - p0, clutterNoises: noises.length, nearest: r3(Math.min(...dists)), maxRadius: r3(Math.max(0, ...noises.map((e) => e.data.radius))), meterMax: r3(meter), states: [...states] };
  note(`guard: ${JSON.stringify(out)}`);
  summary.guard = out;
  if (out.promoted < 2 || !noises.length) return `guard: the rat did not brush the clutter (${out.promoted} promoted, ${noises.length} noises)`;
  if (out.nearest < 1.8) return `guard: a clutter noise was only ${out.nearest} m from the cook`;
  if (meter > 0 || [...states].some((s) => /suspic|invest|alert|search|chase|attack|caught/.test(s))) return `guard: the cook noticed (meter ${meter}, states ${[...states]})`;
  D.region('aiRemove', { id: 'cook' });
  return null;
}

async function cost() {
  await load('ramen_kitchen');
  D.region('cameraPlace', { feet: [-1.27, 0, 0.1], yaw: Math.PI, pitch: 0.3 });
  await S.waitSim(0.5);
  C({ resetCost: true });
  const perf = D.perf(1500);
  const t0 = S.clock().t;
  let full = 0;
  await S.until('1.5 s of a full pool', () => {
    const pr = C({ bench: 24 });
    if (pr.live >= 24) full++;
    return S.clock().t - t0 >= 1.5;
  }, 4);
  const pf = await perf;
  const pr = C();
  const out = { fullSteps: pr.cost.fullSteps, fullMaxMs: pr.cost.fullMax, fullMeanMs: pr.cost.fullMean, maxMs: pr.cost.max, frames: pf.frames, cpu: pf.cpuMs, polledFull: full };
  note(`cost: clutter step with a full pool: worst ${out.fullMaxMs} ms, mean ${out.fullMeanMs} ms over ${out.fullSteps} steps; frame probe CPU ${JSON.stringify(pf.cpuMs)}`);
  summary.cost = out;
  if (out.fullSteps < 20) return `cost: the pool was full for only ${out.fullSteps} steps`;
  if (out.fullMeanMs > 0.3) return `cost: the clutter step with a full pool took ${out.fullMeanMs} ms on average (budget 0.3)`;
  return null;
}

try {
  const problems = [];
  if (parts.includes('kitchen')) {
    const r = await pass(KITCHEN);
    if (r) problems.push(r);
  }
  if (parts.includes('shotengai')) {
    const r = await pass(ARCADE);
    if (r) problems.push(r);
  }
  if (parts.includes('guard')) {
    const r = await guard();
    if (r) problems.push(r);
  }
  if (parts.includes('cost')) {
    const r = await cost();
    if (r) problems.push(r);
  }
  return { ok: problems.length === 0, reason: problems.join('; '), log, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e), { summary });
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
}
