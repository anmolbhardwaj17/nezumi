// P2B-028 small creatures: moths at the lamps, scattering cockroaches. Page-side script (the body of an async function).
// Parts by `?critpart=` (default `kitchen,moths,caps,frames`):
//   kitchen  (night, rain) a cockroach staged 0.22 m from the idle rat on the open tile scatters: a 6 frame sequence 0.07 s
//            apart on the region's visual clock (`crit_scatter_1` to `_6`), each frame farther from the rat than the last,
//            one mid scatter frame with the rat about 0.3 m away (`crit_kitchen_scatter`); the scatter's skitter is in
//            the audio log and no noise event fires; the creature draws are at most 3 (drawStats with the creatures on
//            and off on the same page).
//   moths    the moths round an arcade sodium pendant (`crit_sg_lamp`, close, and `crit_sg_lamp_far` from the lane),
//            the alley's door lamp (`crit_alley_lamp`) and Denki's bench lamp (`crit_den_lamp`), held clock; the
//            moths near a bulb are brighter than the ones away from it; the alley floor's cockroaches.
//   caps     the drawn counts follow the preset share (High 1, Medium 0.6, Low 0.2, forced on one page), the page's own
//            preset share matches; reduced motion slows the moths and the scatter.
//   frames   20 s in the kitchen with a cockroach staged by the rat every 0.5 s (a scatter each time): no frame's own work
//            (less its render call, P2B-112) over 40 ms; the creature update's worst under 2 ms.
const D = window.__nezumi.debug;
const S = window.__sim;
const params = new URLSearchParams(location.search);
const parts = (params.get('critpart') || 'kitchen,moths,caps,frames').split(',');
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const r3 = (n) => Math.round(n * 1000) / 1000;
const C = (a) => D.region('creatures', a || {});
const grounded = () => D.state().player && D.state().player.grounded;
const summary = {};
const T0 = 31.7;

async function load(region, variant) {
  await D.loadRegion(region, variant);
  await S.until(`${region} loaded`, () => D.state().region === region && grounded(), 20);
  D.hud(false);
}

const shareOf = (q) => ({ low: 0.2, medium: 0.6, high: 1 })[q];
const count = (n, share) => (n <= 0 || share <= 0 ? 0 : Math.min(n, Math.max(1, Math.round(n * share))));

/** Main pass draw calls of creature meshes, and the frame's total. */
async function creatureCalls() {
  const st = await D.region('drawStats');
  const mine = st.rows.filter((r) => /creatures:/.test(r.label || ''));
  const total = Object.values(st.passes).reduce((a, p) => a + p.calls, 0);
  return { calls: mine.reduce((a, r) => a + r.calls, 0), passes: [...new Set(mine.map((r) => r.pass))], total };
}

async function kitchen() {
  await load('ramen_kitchen', { time: 'night', weather: 'rain' });
  const rat = [-1.5, 0, 0.0];
  D.region('cameraPlace', { feet: rat, yaw: Math.PI / 2, pitch: 0.2 });
  await S.frames(10);
  D.region('visualClock', { at: T0 });
  await S.frames(3);
  const feet = D.state().player.pos;
  // Every other roach away from the stage (their homes are along the walls), this one 0.22 m from the rat, resting.
  const p0 = C();
  const id = p0.roaches.list.find((r) => r.drawn).id;
  if (!C({ place: { id, at: [feet[0] + 0.22, feet[2] + 0.03], heading: 0.4 } }).placed) return fail(`could not place ${id}`);
  D.setCamera({ pos: [-1.3, 0.12, 0.4], target: [-1.25, 0.02, 0.02] });
  await S.frames(3);
  const at = () => C().roaches.list.find((r) => r.id === id);
  const d = (r) => Math.hypot(r.pos[0] - feet[0], r.pos[2] - feet[2]);
  const r0 = at();
  note(`kitchen: rat at ${feet.map(r3)}, ${id} staged ${r3(d(r0))} m away (${r0.state})`);
  if (d(r0) > 0.3) return fail(`staged roach ${d(r0)} m from the rat`);
  await S.shot('crit_scatter_0');
  const mark = D.clock().t;
  D.audio('log');
  const evMark = D.events().length;
  const seq = [];
  let mid = null;
  for (let k = 1; k <= 6; k++) {
    D.region('visualClock', { at: T0 + k * 0.07 });
    await S.frames(2);
    const r = at();
    seq.push({ k, d: r3(d(r)), state: r.state, speed: r.speed, run: r.run, pos: r.pos });
    await S.shot(`crit_scatter_${k}`);
    if (!mid && d(r) >= 0.28) {
      mid = { k, d: r3(d(r)), speed: r.speed };
      await S.shot('crit_kitchen_scatter');
    }
  }
  note(`scatter sequence (distance from the rat, state, speed): ${seq.map((s) => `${s.d}/${s.state}/${s.speed}`).join(' ')}`);
  for (let k = 1; k < seq.length; k++) if (!(seq[k].d > seq[k - 1].d)) return fail(`frame ${k + 1} is not farther from the rat (${seq[k].d} after ${seq[k - 1].d})`);
  if (!(seq[0].d > d(r0))) return fail('the first frame did not move away');
  if (!mid) return fail('no mid scatter frame at about 0.3 m');
  if (Math.max(...seq.map((s) => s.speed)) > 1.0) return fail('scatter faster than its 1.0 m/s cap');
  // The sound: one skitter in the audio log, quiet; no noise event from anything but the player in the window.
  const audio = D.audio('log').events.filter((e) => e.type === 'sfx:play' && /^sfx_creature_/.test(e.id || ''));
  const noise = D.events().slice(evMark).filter((e) => e.type === 'noise:emit');
  note(`audio: ${audio.map((e) => `${e.id} gain ${e.gain}`).join(', ') || 'none'}; noise events in the window: ${noise.length} (${noise.map((e) => e.data && e.data.source).join(',')})`);
  if (!audio.some((e) => e.id === 'sfx_creature_roach_skitter')) return fail('no skitter in the audio log');
  if (audio.some((e) => e.gain > 0.1)) return fail('a creature sound is not quiet');
  if (noise.length > 0) return fail(`noise events fired during the scatter: ${JSON.stringify(noise.map((e) => e.data))}`);
  // Draw calls: creature meshes at most 3 in all passes (shadow and reflections excluded by design).
  D.region('visualClock', { at: null });
  const on = await creatureCalls();
  C({ on: false });
  await S.frames(2);
  const off = await creatureCalls();
  C({ on: true });
  note(`draws: creatures ${on.calls} (${on.passes.join(',')}), frame ${on.total} with them, ${off.total} without`);
  if (on.calls > 3) return fail(`creatures draw ${on.calls} calls`);
  if (on.total !== null && off.total !== null && on.total - off.total > 3) return fail(`the frame has ${on.total - off.total} more calls with creatures`);
  summary.kitchen = { seq, mid, sounds: audio.length, calls: on, mark };
  return null;
}

async function moths() {
  const shots = [
    { region: 'shotengai', variant: { time: 'night', weather: 'rain' }, feet: [16.2, 0, 1.6], name: 'crit_sg_lamp', cam: { pos: [15.45, 4.5, 1.15], target: [14.9, 4.3, 0.5] } },
    { region: 'shotengai', variant: { time: 'night', weather: 'rain' }, feet: [16.2, 0, 1.6], name: 'crit_sg_lamp_far', cam: { pos: [15.65, 4.7, 1.35], target: [15.0, 4.25, 0.6] } },
    { region: 'back_alley', variant: { time: 'night', weather: 'rain' }, feet: [5.6, 0, 0.2], name: 'crit_alley_lamp', cam: { pos: [5.45, 2.12, -0.55], target: [5.05, 2.32, -1.15] } },
    { region: 'den', variant: { time: 'night', weather: 'clear' }, feet: [3.9, 0, -1.2], name: 'crit_den_lamp', cam: { pos: [3.92, 0.6, -1.5], target: [4.13, 0.5, -1.94] } },
  ];
  summary.moths = {};
  let loaded = null;
  for (const s of shots) {
    if (loaded !== s.region) {
      await load(s.region, s.variant);
      loaded = s.region;
    }
    D.region('cameraPlace', { feet: s.feet, yaw: 0, pitch: 0.2 });
    await S.frames(5);
    D.region('visualClock', { at: T0 });
    await S.frames(3);
    D.setCamera(s.cam);
    await S.frames(3);
    const p = C();
    note(`${s.name}: ${p.moths.drawn} of ${p.moths.authored} moths in ${p.moths.swarms.length} swarms, ${p.roaches.drawn} roaches, draws ${p.draws}`);
    if (!(p.moths.drawn > 0)) return fail(`${s.region} has no moths`);
    await S.shot(s.name);
    summary.moths[s.name] = { drawn: p.moths.drawn, swarms: p.moths.swarms.length, roaches: p.roaches.drawn };
  }
  D.region('visualClock', { at: null });
  return null;
}

async function caps() {
  await load('back_alley', { time: 'night', weather: 'rain' });
  const q = new URLSearchParams(location.search).get('quality') || 'medium';
  await S.frames(3);
  const own = C();
  note(`preset ${q}: share ${own.share}, moths ${own.moths.drawn}/${own.moths.authored}, roaches ${own.roaches.drawn}/${own.roaches.authored}`);
  if (own.share !== shareOf(q)) return fail(`share ${own.share} on ${q}`);
  const out = {};
  for (const share of [1, 0.6, 0.2]) {
    C({ share });
    await S.frames(2);
    const p = C();
    const wantM = p.moths.swarms.reduce((a, s) => a + count(s.authored, share), 0);
    const wantR = count(p.roaches.authored, share);
    out[share] = { moths: p.moths.drawn, roaches: p.roaches.drawn };
    if (p.moths.drawn !== wantM) return fail(`share ${share}: ${p.moths.drawn} moths, want ${wantM}`);
    if (p.roaches.drawn !== wantR) return fail(`share ${share}: ${p.roaches.drawn} roaches, want ${wantR}`);
  }
  C({ share: null });
  note(`caps by share: ${JSON.stringify(out)}`);
  // Reduced motion: a staged scatter runs slower (no burst).
  const speedOf = async (reduced) => {
    const feet = D.state().player.pos;
    C({ reduced });
    D.region('visualClock', { at: T0 });
    await S.frames(2);
    const id = C().roaches.list.find((r) => r.drawn).id;
    let placed = false;
    for (let k = 0; k < 12 && !placed; k++) placed = C({ place: { id, at: [feet[0] + 0.2 * Math.cos(k * 0.52), feet[2] + 0.2 * Math.sin(k * 0.52)], heading: k * 0.52 } }).placed;
    if (!placed) throw new Error('no free spot by the rat for a roach');
    let top = 0;
    for (let k = 1; k <= 8; k++) {
      D.region('visualClock', { at: T0 + k * 0.05 });
      await S.frames(1);
      top = Math.max(top, C().roaches.list.find((r) => r.id === id).speed);
    }
    D.region('visualClock', { at: null });
    return top;
  };
  D.region('cameraPlace', { feet: [3.4, 0, 0.0], yaw: Math.PI / 2, pitch: 0.2 });
  await S.frames(5);
  const fast = await speedOf(false);
  const slow = await speedOf(true);
  C({ reduced: null });
  note(`scatter top speed ${fast} m/s, reduced motion ${slow} m/s`);
  if (!(slow < 0.3 && fast > 0.5)) return fail(`reduced motion scatter ${slow} vs ${fast}`);
  summary.caps = { share: own.share, byShare: out, fast, slow };
  return null;
}

async function frames() {
  await load('ramen_kitchen', { time: 'night', weather: 'rain' });
  D.region('cameraPlace', { feet: [-1.5, 0, 0.0], yaw: Math.PI / 2, pitch: 0.2 });
  await S.frames(10);
  C({ resetMax: true });
  const feet = D.state().player.pos;
  const ids = C().roaches.list.filter((r) => r.drawn).map((r) => r.id);
  const out = [];
  let seen = D.clock().frame;
  const t0 = D.clock().t;
  let n = 0;
  let next = t0;
  let scatters = 0;
  let staged = 0;
  while (D.clock().t - t0 < 20) {
    if (D.clock().t >= next) {
      const id = ids[n++ % ids.length];
      const a = (n * 2.4) % (2 * Math.PI);
      if (C({ place: { id, at: [feet[0] + Math.cos(a) * 0.25, feet[2] + Math.sin(a) * 0.25], heading: a } }).placed) staged++;
      next += 0.5;
    }
    await S.frames(6);
    scatters = Math.max(scatters, C().roaches.list.filter((r) => r.state === 'scatter').length);
    const ring = D.region('renderTimes').cpu || [];
    const now = D.clock().frame;
    const fresh = Math.min(ring.length, now - seen);
    seen = now;
    for (const f of ring.slice(ring.length - fresh)) out.push(f);
  }
  const p = C();
  const own = out.map((f) => (f.ms || 0) - (f.render || 0));
  const worstOwn = Math.max(...own);
  note(`frames: ${out.length} over 20 s with ${staged} staged scatters (up to ${scatters} at once), worst own work ${r3(worstOwn)} ms, creature update worst ${p.maxMs} ms`);
  if (out.length < 100) return fail(`only ${out.length} frames recorded`);
  if (staged < 20) return fail(`only ${staged} scatters staged`);
  if (worstOwn > 40) return fail(`a frame's own work took ${r3(worstOwn)} ms (limit 40)`);
  if (p.maxMs > 2) return fail(`the creature update took ${p.maxMs} ms`);
  summary.frames = { frames: out.length, worstOwn: r3(worstOwn), updateMs: p.maxMs, staged };
  return null;
}

try {
  for (const [name, fn] of [['kitchen', kitchen], ['moths', moths], ['caps', caps], ['frames', frames]]) {
    if (!parts.includes(name)) continue;
    const r = await fn();
    if (r) return r;
  }
  return { ok: true, log, summary };
} catch (e) {
  D.region('visualClock', { at: null });
  C({ on: true, share: null, reduced: null });
  return fail(String((e && e.stack) || e));
}
