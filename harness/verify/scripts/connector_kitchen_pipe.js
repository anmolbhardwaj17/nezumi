// P2-076: the den to kitchen connector, both ways, input only. Page-side: the body of an async function.
// Setup only: load the den, clear the save's "crossed" mark for this connector, and walk through the link with
// region('travel', {style: 'walk'}) (the same call the mission's link trigger makes when the rat steps onto the pipe mouth).
// From there it drives the rat through the connector ONLY with debug.input (move, look, jump), reads state and events:
//   up (first trip): the pipe north, the bend, the squeeze under the fallen slab, out into the cavity, jump and pull up onto
//   the footing, wait for the drip's burst to end, the conduit (balance line), the vent stack (pole climb) to the shelf,
//   the drain's light: the kitchen takes over at the grate.
//   back (a repeat trip, short): from the kitchen drain into the pipe past the squeeze, walk out to the den.
//   up again (short): from the den to the foot of the stack, climb, the grate.
// Measured: each trip's sim seconds (first trip 10 to 20 s, repeats shorter), that the kitchen was built before the rat
// reached the grate, and every render frame from the shelf to a second after the arrival (none over 100 ms). No loading
// screen may show. P2-169: both hand overs (to the kitchen and back to the den) make no shader program and link none on
// first use; each logs its frames with the background compile's phase, and a long frame's CPU parts. P2-169 attempt 2: a
// long frame also logs the main thread's longest gap, the page's own GPU ms around it, its wall clock time and the draws
// with a pipeline state never drawn before; the end logs every shot's wall clock span and every frame over 30 ms of the
// run, so a long frame can be told apart: this page's work, or another page or process on the same GPU. Shots at rat height: entering, the bend, the squeeze, the cavity, the footing, the line, the climb,
// the exit with the light ahead, and the arrivals.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
// `stage` is the last note: where on the route the rat was (P2-167: the worst walking frame names it).
let stage = 'start';
const note = (s) => {
  stage = s.length > 90 ? s.slice(0, 90) + '...' : s;
  log.push(`${S.clock().t.toFixed(2)}s ${s}`);
};
const ID = 'conn_den_kitchen';
const player = () => D.state().player;
const pos = () => player().pos;
const now = () => S.clock().t;
const region = () => D.state().region;
const fail = (reason) => ({ ok: false, reason, log });
const r3 = (v) => v.map((n) => +n.toFixed(3));

const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  const wx = dx / len;
  const wz = dz / len;
  D.input('move', [wx * right[0] + wz * right[1], wx * fwd[0] + wz * fwd[1]]);
};
let lookSign = 0;
let radPerFrame = 0;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const turnTo = async (target) => {
  if (lookSign === 0) {
    const y0 = camYaw();
    D.input('look', [1, 0]);
    await S.frames(8);
    D.input('look', [0, 0]);
    await S.frames(4);
    lookSign = Math.sign(wrap(camYaw() - y0)) || 1;
  }
  for (let i = 0; i < 400; i++) {
    const diff = wrap(target - camYaw());
    if (Math.abs(diff) < 0.06) break;
    D.input('look', [lookSign * Math.max(-2.5, Math.min(2.5, diff * 3)), 0]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(4);
};
const stop = () => D.input('move', [0, 0]);
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx: () => `region ${region()}, pos ${player() ? JSON.stringify(r3(pos())) : '-'}, mode ${player() ? player().mode : '-'}` });
/** Steers once per render frame toward (x, z) until within `tol`; sim second timeout. `keep` keeps walking (no stop). */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  const t0 = now();
  for (;;) {
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    if (Math.hypot(dx, dz) <= tol) break;
    if (o.done && o.done()) break;
    if (now() - t0 > (o.timeout ?? 20)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(r3(p))} mode ${player().mode}`);
    move(dx, dz);
    await S.frames(1);
  }
  if (!o.keep) {
    stop();
    await S.waitSim(o.settle ?? 0.15);
  }
};
// Each shot's wall clock span (ms since the epoch), to line up with other pages' long frames (P2-169 attempt 2).
const shotWalls = [];
const shot = async (name) => {
  const w0 = Date.now();
  try {
    return await S.shot(name);
  } finally {
    shotWalls.push(`${name} ${w0}+${Date.now() - w0}`);
  }
};
const anchor = (name) => D.region('anchorPos', { name });

// Render frame times (wall ms between animation frames) while `rec.on`.
const rec = { on: false, frames: [], last: 0, keys: null, nProg: 0, region: null, made: [], madeOther: [], long: [], links: [] };
// P2-169: a program linked by three on its first use (three reads its link log then, `getProgramInfoLog`, which waits for
// the driver to finish the link: 15 to 130 ms under a busy GPU). Only that one GL call is wrapped, and only while `rec.on`.
// A program compiled ahead but first drawn in the swap frame is caught here; a new program also shows in `rec.made`.
{
  const gl = document.querySelector('canvas').getContext('webgl2');
  const f = gl && gl.getProgramInfoLog;
  if (f) {
    gl.getProgramInfoLog = function (prog) {
      if (rec.on) {
        const q = D.region('programsRaw').find((x) => x.program === prog);
        rec.links.push({ region: D.state().region, what: q ? `${q.id} ${q.name}|${q.cacheKey.slice(0, 40)}` : 'unknown' });
      }
      return f.call(this, prog);
    };
  }
}
// P2-169 attempt 2: a long frame with an idle main thread waits on the GPU process. Its likely cause is a draw with a
// pipeline state (program, blend, target, color mask) the page never drew before: ANGLE on Metal builds that pipeline in
// the GPU process at the draw. `draws` counts such first draws per frame (from page start), `lag` the main thread's
// longest gap between 2 ms timers, both only logged for long frames.
const draws = { seen: new Set(), fresh: [], prog: null, blend: false, func: '', eq: '', fb: null, mask: '1111', lag: 0, lastTick: 0 };
{
  const gl = document.querySelector('canvas').getContext('webgl2');
  if (gl) {
    const ids = new WeakMap();
    let nid = 0;
    const idOf = (o) => {
      if (!o) return 0;
      if (!ids.has(o)) ids.set(o, ++nid);
      return ids.get(o);
    };
    const wrap = (name, fn) => {
      const f = gl[name];
      if (typeof f !== 'function') return;
      gl[name] = function (...a) {
        fn(a);
        return f.apply(this, a);
      };
    };
    wrap('useProgram', (a) => (draws.prog = a[0]));
    wrap('enable', (a) => a[0] === gl.BLEND && (draws.blend = true));
    wrap('disable', (a) => a[0] === gl.BLEND && (draws.blend = false));
    wrap('blendFunc', (a) => (draws.func = a.join(',')));
    wrap('blendFuncSeparate', (a) => (draws.func = a.join(',')));
    wrap('blendEquation', (a) => (draws.eq = a.join(',')));
    wrap('blendEquationSeparate', (a) => (draws.eq = a.join(',')));
    wrap('colorMask', (a) => (draws.mask = a.map((b) => (b ? 1 : 0)).join('')));
    wrap('bindFramebuffer', (a) => (a[0] === gl.FRAMEBUFFER || a[0] === gl.DRAW_FRAMEBUFFER) && (draws.fb = a[1]));
    const onDraw = () => {
      const key = `${idOf(draws.prog)}|${draws.blend ? `${draws.func}/${draws.eq}` : '-'}|${idOf(draws.fb)}|${draws.mask}`;
      if (draws.seen.has(key)) return;
      draws.seen.add(key);
      if (rec.on) draws.fresh.push({ prog: draws.prog, key });
    };
    for (const n of ['drawArrays', 'drawElements', 'drawArraysInstanced', 'drawElementsInstanced', 'drawRangeElements']) wrap(n, onDraw);
  }
  // The page's own GPU ms per frame (a timer query from one rAF to the next; the game's own timer is off here): a long
  // frame whose GPU work was short waited on something outside the page.
  const ext = gl && gl.getExtension('EXT_disjoint_timer_query_webgl2');
  draws.gpu = { active: null, pending: [], byFrame: new Map(), n: 0 };
  draws.gpuTick = () => {
    if (!ext) return;
    const g = draws.gpu;
    if (g.active) {
      gl.endQuery(ext.TIME_ELAPSED_EXT);
      g.pending.push({ q: g.active, n: g.n });
      g.active = null;
    }
    while (g.pending.length && gl.getQueryParameter(g.pending[0].q, gl.QUERY_RESULT_AVAILABLE)) {
      const p = g.pending.shift();
      if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) g.byFrame.set(p.n, +(gl.getQueryParameter(p.q, gl.QUERY_RESULT) / 1e6).toFixed(1));
      gl.deleteQuery(p.q);
    }
    g.n++;
    if (g.pending.length < 8 && !rec.done) {
      g.active = gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, g.active);
    }
  };
  let last = performance.now();
  const lagTick = () => {
    const t = performance.now();
    draws.lag = Math.max(draws.lag, t - last);
    last = t;
    if (!rec.done) setTimeout(lagTick, 2);
  };
  setTimeout(lagTick, 2);
}
const freshText = (list) => {
  if (!list.length) return 'none';
  const progs = D.region('programsRaw');
  return list.slice(0, 6).map((d) => {
    const q = progs.find((x) => x.program === d.prog);
    return `${q ? `${q.id} ${q.name}` : '?'}[${d.key.split('|').slice(1).join('|')}]`;
  }).join(' ') + (list.length > 6 ? ` +${list.length - 6}` : '');
};
const recStart = () => {
  rec.keys = null;
  rec.region = D.state().region;
  rec.t0 = performance.now();
  rec.on = true;
};
let lto = null;
try {
  lto = new PerformanceObserver((list) => list.getEntries().forEach((e) => rec.on && rec.long.push(`${Math.round(e.startTime - rec.t0)}+${Math.round(e.duration)}`)));
  lto.observe({ entryTypes: ['longtask'] });
} catch {
  lto = null;
}
// The page's GPU ms of the frames around frame `gi` (the one before it, its own, the one after), '?' while unknown.
const gpuAround = (gi) => [gi - 1, gi, gi + 1].map((i) => (draws.gpu && draws.gpu.byFrame.has(i) ? draws.gpu.byFrame.get(i) : '?')).join('/');
const longText = (fr) => fr.filter((f) => f.cpu).map((f) => `${f.ms} ms at sim ${f.sim} ${f.region} (wall ${f.wall}): cpu ${JSON.stringify(f.cpu)} render ${JSON.stringify(f.render)} gpu ${gpuAround(f.gi)} main thread gap ${f.lag} ms, first draws before ${f.freshPrev}, in ${f.freshNow}`).join('; ') || 'none';
const whyNew = (k, older) => {
  const a = k.split(',');
  let best = null;
  let bestD = 1e9;
  for (const o of older) {
    const b = o.split(',');
    if (b[0].split('|').pop() !== a[0].split('|').pop()) continue;
    let d = Math.abs(a.length - b.length);
    for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) d++;
    if (d < bestD) {
      bestD = d;
      best = b;
    }
  }
  return `[${a[0]} ${best ? a.map((v, i) => (v !== best[i] ? `${i}:${best[i]}->${v}` : null)).filter(Boolean).join(' ') : 'no relative'}]`;
};
/** Frames of a hand over window as text: ms, a region letter, the compile phase when not done, over 50 ms marked. */
const frameText = (fr) => fr.map((f) => `${f.ms}${f.region === ID ? 'c' : f.region === 'den' ? 'd' : 'k'}${f.ph !== 'done' && f.ph !== '-' ? `:${f.ph}` : ''}${f.fresh ? `+${f.fresh}` : ''}`).join(' ');
// Every frame of the first trip in the connector too (informative: the background load must not hitch the walk).
// `walk.worst` keeps where the slowest of them happened (P2-166/P2-167): sim time, the rat's position and mode, the route
// stage (last note), whether the kitchen was built yet and the background precompile state, read on the frame after it.
const walk = { frames: [], worst: null };
// Every frame over 30 ms of the run (wall clock, main thread gap, the page's GPU ms around it), logged at the end.
const allLong = [];
// P7-098: the frames of each trip's start (from the travel call until 10 frames after the rat stands in the connector):
// the main thread's longest gap and the slowest frame. The den start built the connector in one 138 ms task before.
const start = { on: false, lag: 0, worst: 0, frames: 0, prev: undefined };
// P2B-103: at every region change, the regions the swap left behind (their GPU frees wait two frames): each must be off the
// bus already (the den's pups and flood listeners went on hearing the next region's events for those frames).
const leftWatch = { region: undefined, list: [] };
const tick = (t) => {
  {
    const regNow = D.state().region;
    if (leftWatch.region !== undefined && regNow !== leftWatch.region) leftWatch.list.push({ from: leftWatch.region, to: regNow, left: D.region('connector').leftBehind ?? null });
    leftWatch.region = regNow;
  }
  if (start.on) {
    start.lag = Math.max(start.lag, draws.lag);
    if (start.prev !== undefined) start.worst = Math.max(start.worst, t - start.prev);
    start.prev = t;
    start.frames++;
  }
  if (walk.last !== undefined && D.state().region === ID && !walk.stop) {
    const ms = +(t - walk.last).toFixed(1);
    walk.frames.push(ms);
    if (!walk.worst || ms > walk.worst.ms) {
      const pl = player();
      const c = D.region('connector');
      walk.worst = {
        ms,
        frame: walk.frames.length,
        sim: +now().toFixed(2),
        pos: pl ? r3(pl.pos) : null,
        mode: pl ? pl.mode : null,
        stage,
        tripSec: c.active ? c.active.elapsed : null,
        kitchenReady: c.active ? c.active.ready : null,
        precompile: c.precompile ?? null,
        gi: draws.gpu ? draws.gpu.n : -1,
        lag: +draws.lag.toFixed(1),
      };
    }
  }
  if (walk.prevT !== undefined && t - walk.prevT > 30) allLong.push({ ms: +(t - walk.prevT).toFixed(1), wall: Math.round(performance.timeOrigin + t), lag: +draws.lag.toFixed(1), gi: draws.gpu ? draws.gpu.n : -1, reg: D.state().region });
  walk.prevT = t;
  walk.last = t;
  draws.gpuTick?.();
  if (rec.on) {
    // P2-169: each frame also says what the background compile was doing and, at a region change, which shader programs
    // that frame made (each against its closest older program: the fields that differ say why it is new).
    const reg = D.state().region;
    const c = D.region('connector');
    const ph = c.precompile ? c.precompile.phase : '-';
    // Programs are told apart by three's program id, not the cache key: a program freed with the old region's materials and
    // made again for the new one has the same key (that was the P2-169 swap frame: 2 programs linked again, 15 to 130 ms).
    const progs = D.region('programsRaw');
    const keyOf = (q) => `${q.name}|${q.cacheKey}`;
    if (!rec.keys) rec.maxId = Math.max(-1, ...progs.map((q) => q.id));
    const fresh = progs.filter((q) => q.id > rec.maxId);
    if (rec.keys && (fresh.length > 0 || reg !== rec.region)) {
      const made = fresh.map((q) => (rec.keys.has(keyOf(q)) ? `[again ${keyOf(q).slice(0, 60)}]` : whyNew(keyOf(q), rec.keys)));
      if (reg !== rec.region) rec.made.push({ to: reg, made, ids: fresh.map((q) => q.id) });
      else rec.madeOther.push(`${reg}/${ph}:+${fresh.length} ${made.join(' ')}`);
    }
    if (!rec.keys || fresh.length > 0 || progs.length !== rec.nProg) {
      rec.keys = new Set(progs.map(keyOf));
      rec.nProg = progs.length;
      rec.maxId = Math.max(rec.maxId, ...progs.map((q) => q.id));
    }
    rec.region = reg;
    if (rec.last > 0) {
      const ms = +(t - rec.last).toFixed(1);
      const f = { ms, region: reg, ph, sim: +now().toFixed(2), fresh: draws.fresh.length, gi: draws.gpu ? draws.gpu.n - 1 : -1, wall: Math.round(performance.timeOrigin + t) };
      // A long frame: where its CPU went (the game's frame parts), the render call's own wall ms, the main thread's longest
      // gap, and the draws with a state never drawn before in the frame before it (made in the GPU process at the draw).
      if (ms > 25) {
        f.cpu = D.region('renderTimes').cpu.slice(-2);
        f.render = D.region('renderTimes').render.slice(-2);
        f.lag = +draws.lag.toFixed(1);
        f.freshPrev = rec.prevFresh || 'none';
        f.freshNow = freshText(draws.fresh);
      }
      rec.prevFresh = draws.fresh.length ? freshText(draws.fresh) : null;
      rec.frames.push(f);
    }
    rec.last = t;
  } else rec.last = 0;
  draws.fresh = [];
  draws.lag = 0;
  if (!rec.done) requestAnimationFrame(tick);
};
requestAnimationFrame(tick);
let loadingSeen = null;
const watchLoading = () => {
  const l = D.ui('state').loading;
  if (l && l.visible && !loadingSeen) loadingSeen = { title: l.title, region: region(), t: now() };
};

/** Starts a trip through the link `via` (walk style) and waits for the rat to stand in the connector. */
const enter = async (via) => {
  Object.assign(start, { on: true, lag: 0, worst: 0, frames: 0, prev: undefined });
  const p = D.region('travel', { via, style: 'walk' });
  await until('the rat in the connector', () => {
    watchLoading();
    return region() === ID && player() && player().grounded;
  }, 10);
  await S.frames(10);
  start.on = false;
  const c = D.region('connector');
  const gap = Math.round(start.lag);
  note(`entered ${ID} via ${via}: mode ${c.active && c.active.mode}, at ${JSON.stringify(r3(pos()))}; trip start: ${start.frames} frames, longest main thread gap ${gap} ms, slowest frame ${Math.round(start.worst)} ms`);
  starts.push({ via, gap, worst: Math.round(start.worst) });
  return { p, t0: now() };
};
const starts = [];
/** Waits for the hand over to `to` and reads the trip record. */
const arrive = async (trip, to) => {
  await until(`arrival in ${to}`, () => {
    watchLoading();
    return region() === to && player() && player().grounded;
  }, 12);
  const r = await trip.p;
  const c = D.region('connector');
  return { result: r, last: c.last };
};

try {
  D.mission('resetSave');
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await until('the den', () => region() === 'den' && player() && player().grounded, 12);
  D.region('connectorSeen', { id: ID, seen: false });
  // The look rate: how far the camera turns per frame at look 1 (open floor in the den), for the look nudges in the pipe.
  {
    const y0 = camYaw();
    D.input('look', [1, 0]);
    await S.frames(8);
    D.input('look', [0, 0]);
    await S.frames(4);
    const turned = wrap(camYaw() - y0);
    lookSign = Math.sign(turned) || 1;
    radPerFrame = Math.abs(turned) / 8;
    note(`look rate ${radPerFrame.toFixed(4)} rad per frame at look 1`);
    if (!(radPerFrame > 0.002)) return fail(`look input did not turn the camera in the den (${turned})`);
  }
  const pipe = anchor('kitchen_pipe');
  D.region('cameraPlace', { feet: pipe, yaw: Math.PI, pitch: 0.3 });
  await S.waitSim(0.3);

  // ---- Up, the first trip.
  const up = await enter('kitchen_pipe');
  await S.waitSim(0.35);
  await shot('conn_up_enter');
  await goto(0, 1.55, { keep: true, tol: 0.08 });
  await goto(0.06, 1.95, { keep: true, tol: 0.06 });
  await shot('conn_up_bend');
  await goto(0.2, 2.3, { keep: true, tol: 0.06 });
  const slabW = anchor('a_slab_west');
  const slabE = anchor('a_slab_east');
  await goto(slabW[0] - 0.2, slabW[2], { keep: true, tol: 0.05 });
  await shot('conn_up_slab');
  // The squeeze under the fallen slab: keep pushing east; the crawl takes the rat through.
  let squeezed = false;
  {
    // Steered every frame; two shots in the crawl (0.25 s and 0.75 s in, no look: the tail must stay out of the lens).
    const t0 = now();
    let sqAt = null;
    let shots = 0;
    for (;;) {
      const p = pos();
      const dx = slabE[0] - p[0];
      const dz = slabE[2] - p[2];
      if (Math.hypot(dx, dz) <= 0.06) break;
      if (now() - t0 > 14) throw new Error(`goto the slab's east end timed out at ${JSON.stringify(r3(p))} mode ${player().mode}`);
      if (player().mode === 'squeeze') {
        squeezed = true;
        if (sqAt === null) sqAt = now();
        if (shots === 0 && now() - sqAt >= 0.25) {
          shots = 1;
          await shot('conn_up_squeeze');
          // The nearest tail point to the lens (the fur shader dithers the tail out from 0.2 m in, gone by 0.1 m).
          const cp = D.region('cameraInfo').pos;
          const near = Math.min(...D.region('ratPoints').tail.map((q) => Math.hypot(q[0] - cp[0], q[1] - cp[1], q[2] - cp[2])));
          note(`in the squeeze the tail comes to ${near.toFixed(3)} m from the camera`);
        } else if (shots === 1 && now() - sqAt >= 0.75) {
          shots = 2;
          await shot('conn_up_squeeze2');
        }
      }
      move(dx, dz);
      await S.frames(1);
    }
    stop();
    await S.waitSim(0.15);
  }
  note(`through the slab (squeeze seen ${squeezed}) at ${JSON.stringify(r3(pos()))}`);
  if (!squeezed) return fail('the rat never squeezed under the slab');
  await shot('conn_up_cavity');
  // The footing: line up 0.22 m from its face, jump and grab its edge, forward held pulls up.
  const foot = anchor('a_footing');
  await goto(foot[0], foot[2], { tol: 0.03 });
  await shot('conn_up_footing');
  move(1, 0);
  await S.frames(2);
  await S.simPress('jump', 0.3);
  await until('hanging or up on the footing', () => ['hang', 'mantle'].includes(player().mode) || (player().grounded && pos()[1] > 0.5), 3);
  const grabbed = ['hang', 'mantle'].includes(player().mode);
  await until('standing on the footing', () => player().mode === 'ground' && player().grounded && pos()[1] > 0.5, 4);
  stop();
  note(`up the footing (${grabbed ? 'ledge grab and pull up' : 'landed on top'}) at ${JSON.stringify(r3(pos()))}`);
  // The conduit: wait at its west end for a burst of the drip to end, then cross.
  const lineW = anchor('a_line_west');
  const lineE = anchor('a_line_east');
  const lz = lineW[2];
  await goto(lineW[0], lz, { tol: 0.02 });
  const seenStrikes = D.events().length;
  await until('the end of a drip burst', () => D.events().slice(seenStrikes).some((e) => e.type === 'hazard:strike' && e.data && e.data.last), 6);
  note('the drip burst ended: across the conduit');
  let onLine = false;
  const hitsBefore = D.events().filter((e) => e.type === 'hazard:strike' && e.data && e.data.hit).length;
  await shot('conn_up_line');
  await goto(lineE[0], lz, {
    tol: 0.04,
    timeout: 8,
    keep: true,
    done: () => {
      if (player().mode === 'balance') onLine = true;
      return false;
    },
  });
  stop();
  await S.waitSim(0.1);
  const hits = D.events().filter((e) => e.type === 'hazard:strike' && e.data && e.data.hit).length - hitsBefore;
  note(`across the conduit (balance mode seen ${onLine}, drip hits ${hits}) at ${JSON.stringify(r3(pos()))}`);
  if (!onLine) return fail('the rat never balanced on the conduit');
  if (pos()[1] < 0.5) return fail(`the rat fell off the conduit: ${JSON.stringify(r3(pos()))}`);
  // The stack: from its foot, face it and climb (forward is up); the top mantles onto the shelf.
  const stack = anchor('a_stack');
  await goto(stack[0], stack[2], { tol: 0.03 });
  await turnTo(0);
  move(0, 1);
  await until('climbing the stack', () => player().mode === 'climb', 3);
  await until('half way up', () => pos()[1] > 1.1, 4);
  await shot('conn_up_climb');
  await until('on the shelf', () => player().mode === 'ground' && player().grounded && pos()[1] > 1.7, 6);
  stop();
  note(`up the stack onto the shelf at ${JSON.stringify(r3(pos()))}`);
  // The drain's light: the kitchen should be built by now (it loaded in the background).
  const before = D.region('connector');
  note(`kitchen ready ${before.active && before.active.ready} (after ${before.last && before.last.readyAfter} s), resident ${before.resident}`);
  if (!before.active || !before.active.ready) return fail('the kitchen was not ready when the rat reached the shelf');
  // P7-098: the trip's stages on the wall clock (the same clock as "frames over 30 ms" at the end).
  note(`trip marks (wall): ${(before.marks || []).map(([m, at]) => `${Math.round(performance.timeOrigin + before.marksAt + at)} ${m}`).join(', ')}`);
  walk.stop = true;
  const slow = walk.frames.filter((ms) => ms > 50);
  note(`first trip walk frames: ${walk.frames.length}, worst ${Math.max(...walk.frames)} ms, over 50 ms: ${slow.length} (${slow.join(' ')})`);
  const w = walk.worst;
  if (w) note(`worst walk frame ${w.ms} ms: frame ${w.frame} of the trip, ${w.tripSec} s in (sim ${w.sim} s), rat at ${JSON.stringify(w.pos)} mode ${w.mode}, kitchen ready ${w.kitchenReady}, precompile ${JSON.stringify(w.precompile)}, gpu ${gpuAround(w.gi)}, main thread gap ${w.lag} ms, after "${w.stage}"`);
  const exitA = anchor('to_kitchen');
  // West along the shelf into the drain's light: the shot from behind the rat, the light ahead. P2-171: the exit zone is the
  // lit patch (0.35 m round the anchor), so the shot is taken just outside it (inside it the hand over's fade has begun).
  await goto(exitA[0] + 0.42, exitA[2], { tol: 0.04, keep: true });
  await shot('conn_up_exit');
  recStart();
  await goto(exitA[0], exitA[2], { tol: 0.06, keep: true, done: () => region() !== ID });
  stop();
  const upDone = await arrive(up, 'ramen_kitchen');
  // P2B-010: the kitchen's grade LUT was built in the background build (the build hook), the hand over only fades to it.
  const gradeUp = D.region('grade');
  note(`grade at the hand over: ${gradeUp.from} > ${gradeUp.to}, blend ${gradeUp.blend} over ${gradeUp.fadeSec} s, LUTs built late ${gradeUp.lateBuilds}`);
  if (gradeUp.built && gradeUp.lateBuilds > 0) return fail(`a grade LUT was built when it was first shown, not in the background build (${gradeUp.lateBuilds})`);
  await S.waitSim(1.0);
  rec.on = false;
  const upFrames = rec.frames.splice(0);
  await shot('conn_up_arrive');
  const upRec = upDone.last;
  note(`UP first trip: ${upRec.seconds} s (mode ${upRec.mode}), kitchen ready after ${upRec.readyAfter} s, swap ${upRec.swapMs} ms, drip hits ${upRec.hits}`);
  const upWorst = Math.max(...upFrames.map((f) => f.ms));
  note(`hand over frames: ${upFrames.length}, worst ${upWorst} ms (${frameText(upFrames)}); swap stages ${JSON.stringify(D.region('loadProfile'))}`);
  const upMade = rec.made.splice(0);
  const upLinks = rec.links.splice(0).filter((l) => l.region === 'ramen_kitchen');
  note(`hand over to the kitchen: long frames ${longText(upFrames)}; long tasks ${rec.long.splice(0).join(' ') || 'none'}`);
  note(`hand over to the kitchen: programs made at the swap ${upMade.map((m) => `${m.to} ${m.made.length} ${m.made.join(' ')}`).join('; ') || 'no region change seen'}; other programs made ${rec.madeOther.splice(0).join(' ') || 'none'}; programs linked on first use in the kitchen ${upLinks.map((l) => l.what).join(' ; ') || 'none'}`);
  if (!upRec || upRec.mode !== 'full') return fail(`the first trip was not a full one: ${JSON.stringify(upRec)}`);
  if (upRec.seconds < 10 || upRec.seconds > 20) return fail(`first trip ${upRec.seconds} s (want 10 to 20)`);
  if (upWorst > 100) return fail(`a frame of ${upWorst} ms during the hand over (limit 100)`);
  // P2-169: nothing compiled or first linked at the hand over (each waits on the driver, 15 to 130 ms under a busy GPU).
  const upNew = upMade.reduce((n, m) => n + m.made.length, 0);
  // P5-069: a program made at the swap is named by the objects that draw with it (debug.region('programUsers')).
  const usersOf = (list) => list.flatMap((m) => m.ids || []).map((id) => `#${id} used by ${(D.region('programUsers', { id }) || []).slice(0, 4).join(', ') || 'no scene object'}`).join('; ');
  if (upNew > 0 || upLinks.length > 0) return fail(`the hand over to the kitchen made ${upNew} programs and linked ${upLinks.length} on first use: ${upMade.map((m) => m.made.join(' ')).join(' ')} ${upLinks.map((l) => l.what).join(' ; ')} ${usersOf(upMade)}`);
  const drain = anchor('floor_drain');
  if (Math.hypot(pos()[0] - drain[0], pos()[2] - drain[2]) > 0.2) return fail(`not at the floor drain: ${JSON.stringify(r3(pos()))}`);

  // ---- Back down, a repeat trip (short): from the drain into the pipe past the squeeze, out to the den.
  const down = await enter('floor_drain');
  await S.waitSim(0.35);
  await shot('conn_down_enter');
  recStart();
  const exitD = anchor('to_den');
  await goto(exitD[0], exitD[2], { tol: 0.05, keep: true, done: () => region() !== ID });
  stop();
  const downDone = await arrive(down, 'den');
  await S.waitSim(1.0);
  rec.on = false;
  const downFrames = rec.frames.splice(0);
  await shot('conn_down_arrive');
  const downRec = downDone.last;
  const downWorst = Math.max(...downFrames.map((f) => f.ms));
  note(`DOWN repeat trip: ${downRec.seconds} s (mode ${downRec.mode}), den ready after ${downRec.readyAfter} s, swap ${downRec.swapMs} ms; worst frame ${downWorst} ms; swap stages ${JSON.stringify(D.region('loadProfile'))}`);
  note(`down frames (c connector, d den): ${frameText(downFrames)}; background compile ${JSON.stringify(D.region('connector').prewarm)}`);
  // P2B-111: the den's background build, its longest slice (a frame the player feels) and what was in it.
  {
    const pw = D.region('connector').prewarm || {};
    const lg = pw.longest || {};
    note(`den background build: longest slice ${lg.ms} ms (${lg.phase}, ${lg.draws} draws, ${lg.bytes} new buffer bytes, ${lg.made} programs made, slowest draw ${lg.slow} ms ${lg.slowName || '-'}); slices over 50 ms ${JSON.stringify(pw.overSlices || [])}; draws over 3 ms ${JSON.stringify(pw.slowDraws || [])}`);
  }
  const downMade = rec.made.splice(0);
  const downLinks = rec.links.splice(0).filter((l) => l.region === 'den');
  note(`hand over to the den: long frames ${longText(downFrames)}; long tasks ${rec.long.splice(0).join(' ') || 'none'}`);
  note(`hand over to the den: programs made at the swap ${downMade.map((m) => `${m.to} ${m.made.length} ${m.made.join(' ')}`).join('; ') || 'no region change seen'}; other programs made ${rec.madeOther.splice(0).join(' ') || 'none'}; programs linked on first use in the den ${downLinks.map((l) => l.what).join(' ; ') || 'none'}`);
  const downNew = downMade.reduce((n, m) => n + m.made.length, 0);
  if (downNew > 0 || downLinks.length > 0) return fail(`the hand over to the den made ${downNew} programs and linked ${downLinks.length} on first use: ${downMade.map((m) => m.made.join(' ')).join(' ')} ${downLinks.map((l) => l.what).join(' ; ')} ${usersOf(downMade)}`);
  if (downRec.mode !== 'short') return fail(`the repeat trip was not short: ${JSON.stringify(downRec)}`);
  if (!(downRec.seconds < upRec.seconds)) return fail(`repeat trip ${downRec.seconds} s is not shorter than the first ${upRec.seconds} s`);
  if (downWorst > 100) return fail(`a frame of ${downWorst} ms during the hand over to the den (limit 100)`);
  const den = anchor('a_pipe_out');
  if (Math.hypot(pos()[0] - den[0], pos()[2] - den[2]) > 0.2) return fail(`not out of the den pipe: ${JSON.stringify(r3(pos()))}`);
  if (Math.abs(wrap(player().yaw - 0)) > 0.3) return fail(`out of the pipe the rat should face the room (yaw ${player().yaw.toFixed(2)})`);

  // ---- Up again (short): the foot of the stack, climb, the grate.
  await S.waitSim(0.3);
  // Off the link and back onto it: the trip starts from the den pipe mouth as before.
  const again = await enter('kitchen_pipe');
  await S.waitSim(0.3);
  await shot('conn_again_enter');
  await turnTo(0);
  move(0, 1);
  await until('climbing the stack', () => player().mode === 'climb', 3);
  await until('on the shelf', () => player().mode === 'ground' && player().grounded && pos()[1] > 1.7, 6);
  await goto(exitA[0], exitA[2], { tol: 0.06, keep: true, done: () => region() !== ID });
  stop();
  const againDone = await arrive(again, 'ramen_kitchen');
  const againRec = againDone.last;
  note(`UP repeat trip: ${againRec.seconds} s (mode ${againRec.mode}), kitchen ready after ${againRec.readyAfter} s, swap ${againRec.swapMs} ms`);
  if (againRec.mode !== 'short' || !(againRec.seconds < upRec.seconds)) return fail(`the repeat trip up was not shorter: ${JSON.stringify(againRec)}`);
  if (loadingSeen) return fail(`the loading screen showed during a connector trip: ${JSON.stringify(loadingSeen)}`);
  note(`regions left behind at each swap: ${leftWatch.list.map((x) => `${x.from}>${x.to} ${JSON.stringify(x.left)}`).join('; ')}`);
  const denLeft = leftWatch.list.filter((x) => x.from === 'den');
  if (denLeft.length === 0 || denLeft.some((x) => !x.left || !x.left.some((l) => l.id === 'den'))) return fail(`leaving the den left no den behind to check: ${JSON.stringify(denLeft)}`);
  const liveLeft = leftWatch.list.flatMap((x) => x.left ?? []).filter((l) => l.listeners > 0 || !l.released);
  if (liveLeft.length > 0) return fail(`a region left behind still listens on the bus: ${JSON.stringify(liveLeft)}`);
  note('no loading screen on any trip');

  // ---- Look nudges in the pipe (P2-076 attempt 2, rubric 13): at the bend and in the squeeze under the slab, a look of
  // +-0.15 and +-0.5 rad keeps the camera behind the rat at its height: every frame the drawn rat under 40% of the frame
  // height, the arm over 0.25 m, the camera under the pipe's crown. The rat walks there with input from the trip's start.
  await D.loadRegion(ID, { time: 'night', weather: 'rain' });
  await until('the connector', () => region() === ID && player() && player().grounded, 10);
  await S.waitSim(0.4);
  const lay0 = D.region('connectorLayout');
  const nudgeLog = [];
  const nudges = async (tag) => {
    for (const a of [0.15, -0.15, 0.5, -0.5]) {
      const worst = { frac: 0, arm: 9, camUp: -9, off: false };
      const sample = () => {
        const d = D.region('ratDrawn');
        const c = D.region('cameraInfo') || {};
        const p = pos();
        if (!d || !d.visible) worst.off = true;
        else worst.frac = Math.max(worst.frac, d.frac);
        worst.arm = Math.min(worst.arm, c.length);
        worst.camUp = Math.max(worst.camUp, c.pos[1] - p[1]);
      };
      const n = Math.max(1, Math.round(Math.abs(a) / radPerFrame));
      D.input('look', [Math.sign(a) * lookSign, 0]);
      for (let i = 0; i < n; i++) {
        await S.frames(1);
        sample();
      }
      D.input('look', [0, 0]);
      for (let i = 0; i < 24; i++) {
        await S.frames(1);
        sample();
      }
      const name = `${tag} ${a > 0 ? '+' : ''}${a}`;
      const ring = D.ui('state').hud.noiseRingWorld;
      nudgeLog.push(`${name}: frac ${worst.frac.toFixed(3)}, arm ${worst.arm.toFixed(3)} m, camera up to ${worst.camUp.toFixed(3)} m over the feet, ring strip ${ring && ring.strip}`);
      if (Math.abs(a) > 0.3) await shot(`conn_look_${tag}_${a > 0 ? 'p' : 'm'}5`);
      if (worst.off) return `${name}: the rat went off screen`;
      if (worst.frac >= 0.4) return `${name}: the drawn rat filled ${(worst.frac * 100).toFixed(1)}% of the frame height (limit 40%)`;
      if (worst.arm <= 0.25) return `${name}: the arm closed to ${worst.arm.toFixed(3)} m (want over 0.25)`;
      if (worst.camUp > lay0.pipe.ceiling - 0.02) return `${name}: the camera rose ${worst.camUp.toFixed(3)} m over the feet, under the pipe's crown`;
      // The guide brings the camera back along the pipe before the next nudge.
      await S.waitSim(1.8);
    }
    return null;
  };
  await goto(0, 1.55, { keep: true, tol: 0.08 });
  await goto(0.06, 1.95, { tol: 0.06, settle: 0.4 });
  const bendBad = await nudges('bend');
  if (bendBad) return fail(`look at the bend: ${bendBad}; ${nudgeLog.join('; ')}`);
  await goto(0.2, 2.3, { keep: true, tol: 0.06 });
  const sW = anchor('a_slab_west');
  const sE = anchor('a_slab_east');
  await goto(sW[0] - 0.2, sW[2], { keep: true, tol: 0.05 });
  await goto(sE[0], sE[2], { tol: 0.05, timeout: 8, done: () => player().mode === 'squeeze' && pos()[0] > lay0.slab.x0 + 0.06 });
  stop();
  await S.waitSim(0.4);
  if (player().mode !== 'squeeze') return fail(`not in the squeeze for the look nudges: ${player().mode} at ${JSON.stringify(r3(pos()))}`);
  await shot('conn_look_squeeze_still');
  const sqBad = await nudges('squeeze');
  if (sqBad) return fail(`look in the squeeze: ${sqBad}; ${nudgeLog.join('; ')}`);
  for (const l of nudgeLog) note(l);

  // ---- The drip does what it shows (setup: the rat staged on the conduit under the joint): a drop knocks it off the line.
  await D.loadRegion('conn_den_kitchen', { time: 'night', weather: 'rain' });
  await until('the connector', () => region() === ID && player() && player().grounded, 10);
  const lay = D.region('connectorLayout');
  D.region('cameraPlace', { feet: [lay.drip.x, lay.line.y + lay.line.r, lay.line.z], yaw: Math.PI / 2, pitch: 0.45 });
  await S.waitSim(0.1);
  if (player().mode !== 'balance') return fail(`staged on the conduit but not balancing: ${player().mode}`);
  const hitFrom = D.events().length;
  await until('a drop to hit the rat', () => D.events().slice(hitFrom).some((e) => e.type === 'hazard:strike' && e.data && e.data.hit), 6);
  await until('off the line', () => player().mode !== 'balance', 2);
  await S.waitSim(0.12);
  await shot('conn_drip_hit');
  await until('down in the trough', () => player().grounded && pos()[1] < 0.2, 3);
  note(`a drop hit the rat on the conduit: it hopped off into the trough at ${JSON.stringify(r3(pos()))}`);
  rec.done = true;
  draws.gpuTick?.();
  lto?.disconnect();
  note(`shots (wall start+ms): ${shotWalls.join(', ')}`);
  note(`frames over 30 ms (ms@wall region gap gpu): ${allLong.map((f) => `${f.ms}@${f.wall} ${f.reg} ${f.lag} ${gpuAround(f.gi)}`).join(', ') || 'none'}`);
  return {
    ok: true,
    log,
    summary: { walkWorstFrameMs: Math.max(...walk.frames), walkWorstFrame: walk.worst, firstTripSec: upRec.seconds, repeatDownSec: downRec.seconds, repeatUpSec: againRec.seconds, kitchenReadyAfterSec: upRec.readyAfter, swapMs: upRec.swapMs, tripStarts: starts, tripStartGapMs: Math.max(...starts.map((x) => x.gap)), worstHandoverFrameMs: Math.max(upWorst, downWorst), kitchenHandoverWorstMs: upWorst, denHandoverWorstMs: downWorst, denSwapMs: downRec.swapMs, dripHits: upRec.hits },
  };
} catch (e) {
  rec.done = true;
  for (const a of ['move', 'jump', 'look']) D.input(a, a === 'move' || a === 'look' ? [0, 0] : false);
  return fail(String(e && e.message ? e.message : e));
}
