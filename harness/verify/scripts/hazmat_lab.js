// Kujo hazmat staff senses (P6-013, GAME.md "Chapter 5 systems": Hazmat staff). Page-side: the body of an async function. Rules
// (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input (move, sneak); the script reads state, events,
// region('aiState') and region('anchorPos') and region('cameraYaw'), and audio('log') (read only). Staging: between A and B the
// staff is taken out and spawned again at the same post facing the far corner (region('aiRemove'), region('aiSpawn')). The camera
// is placed only for the stills.
// Region stealth_lab_hazmat: the staff 'kujo' in the north east corner facing the east wall; the far corner lit by a cool lamp.
//   A  the rat walks round behind him, then sneaks north along the lane 0.6 m behind his back: no ai:state, his meter stays near 0
//      (the steps quoted: a sneak step is 0.35 m, he hears x0.4). His filter breath: ai:breath every 3 s (intervals quoted), the
//      sound (audio log) each time the rat is within 5 m.
//   B  the rat waits in the lit far corner; he is spawned again facing it (7 m off on the diagonal); the rat walks to and fro there:
//      he turns suspicious from sight (ai:state quoted, the rat's distance, his sight rate).
// Stills: hazmat_lab_behind, hazmat_lab_far, hazmat_lab_overview.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const r2 = (n) => Math.round(n * 100) / 100;
const ai = (id) => {
  const g = D.region('aiState', { id });
  return Array.isArray(g) ? g[0] : undefined;
};
const anchor = (name) => D.region('anchorPos', { name });
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const now = () => S.clock().t;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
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
  const k = ai('kujo') ?? ai('kujo_far');
  return `rat ${JSON.stringify(pos().map(r2))}, staff ${k ? `${k.id} ${k.state} meter ${k.meter} at ${JSON.stringify(k.pos)}` : 'none'}`;
};
const until = (what, fn, simSec = 30) => S.until(what, fn, simSec, { ctx: why });
/** Steers once per render frame toward (x, z); `o.watch()` runs every frame ('stop' ends the walk). */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.1;
  const t0 = now();
  for (;;) {
    const p = pos();
    const d = Math.hypot(x - p[0], z - p[2]);
    if (d <= tol) break;
    if (now() - t0 > (o.timeout ?? 40)) throw new Error(`goto (${x}, ${z}) timed out (${why()})`);
    if (o.watch && o.watch() === 'stop') break;
    D.input('sneak', !!o.sneak);
    const pullX = o.laneX === undefined ? 0 : Math.max(-0.4, Math.min(0.4, (o.laneX - p[0]) * 6));
    move(x - p[0] + pullX * d, z - p[2]);
    await S.frames(1);
  }
  if (!o.keep) {
    stop();
    D.input('sneak', false);
    await S.waitSim(o.settle ?? 0.2);
  }
};
const still = async (name, cam) => {
  const yaw0 = camYaw();
  D.setCamera(cam);
  await S.frames(2);
  await S.shot(name);
  D.region('cameraPlace', { yaw: yaw0 });
  await S.frames(1);
};
const stateEv = (t, id) => since(t, 'ai:state').filter((e) => e.data.id === id);
const qState = (e) => `@${e.t.toFixed(2)}s ai:state ${e.data.id} ${e.data.from}>${e.data.to}:${e.data.reason} (${e.data.archetype}, bark CH${e.data.barkChapter ?? 1})`;

try {
  D.timeScale(SCALE);
  D.region('aiCones', { on: false });
  D.ui('setting', { path: 'access.subtitles', value: false });
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'stealth_lab_hazmat') return fail(`region is ${D.state().region}, not stealth_lab_hazmat`);
  const k0 = ai('kujo');
  if (!k0) return fail('no hazmat staff in the lab');
  const kp = k0.pos;
  note(`staff ${k0.id} (${k0.archetype ?? 'kujo_staff'}) ${k0.state} at ${JSON.stringify(kp)}, cone ${JSON.stringify(k0.cone)}`);
  if (Math.abs(k0.cone.range - 8) > 0.01) return fail(`his sight range is ${k0.cone.range}, not 8 m`);
  try { D.audio('log'); } catch (_e) { /* no audio probe: the sound check below says so */ }

  // ---- A: round behind him (walking, far off), then sneak north along the lane 0.6 m behind his back.
  const tA = mark();
  const ls = anchor('hazmat_lane_s');
  const ln = anchor('hazmat_lane_n');
  await goto(-2.2, -0.9, { tol: 0.15, timeout: 30 });
  await goto(1.2, -0.9, { tol: 0.15, timeout: 30 });
  await goto(ls[0], ls[2], { tol: 0.12, timeout: 30, sneak: true });
  const tLane = mark();
  let close = 9;
  let maxMeter = 0;
  let at = null;
  const watch = () => {
    const k = ai('kujo');
    maxMeter = Math.max(maxMeter, k.meter);
    const d = flat(pos(), k.pos);
    if (d < close) {
      close = d;
      at = pos().slice();
    }
    return undefined;
  };
  await goto(ln[0], ln[2], { tol: 0.1, timeout: 40, sneak: true, laneX: ls[0], watch });
  await S.waitSim(0.4);
  watch();
  await still('hazmat_lab_behind', { pos: [0.6, 0.9, 1.0], target: [2.1, 0.5, 2.45] });
  await goto(ls[0], ls[2], { tol: 0.12, timeout: 40, sneak: true, laneX: ls[0], watch });
  const stepsA = since(tLane, 'noise:emit').filter((e) => e.data.source === 'player' && e.data.kind === 'step');
  const evA = stateEv(tA, 'kujo');
  note(`A: the sneak passed ${close.toFixed(2)} m from him at ${JSON.stringify((at ?? [0, 0, 0]).map(r2))}; ${stepsA.length} steps of ${stepsA.length ? stepsA[0].data.radius.toFixed(2) : '-'} m (heard within ${stepsA.length ? (stepsA[0].data.radius * 0.4).toFixed(2) : '-'} m); max meter ${maxMeter}; ai:state ${evA.length ? evA.map(qState).join('; ') : 'none'}`);
  if (close < 0.5 || close > 0.7) return fail(`A: the sneak passed ${close.toFixed(2)} m from him, not about 0.6`);
  if (stepsA.length < 5) return fail(`A: only ${stepsA.length} sneak steps on the lane`);
  if (evA.length > 0) return fail(`A: he noticed the rat: ${evA.map(qState).join('; ')}`);
  if (maxMeter > 0.1) return fail(`A: his meter rose to ${maxMeter}`);
  // The filter breath.
  const breaths = since(tA, 'ai:breath').filter((e) => e.data.id === 'kujo');
  const gaps = breaths.slice(1).map((e, i) => r2(e.data.age - breaths[i].data.age));
  const heard = breaths.filter((e) => e.data.heard);
  note(`A breath: ${breaths.length} ai:breath, age gaps ${JSON.stringify(gaps)} s; ${breaths.map((e) => `@${e.t.toFixed(2)}s ${e.data.dist} m ${e.data.heard ? 'heard' : 'not heard'}`).join(', ')}`);
  if (breaths.length < 5) return fail(`A: ${breaths.length} breaths`);
  if (gaps.some((g) => Math.abs(g - 3) > 0.05)) return fail(`A: breath gaps ${JSON.stringify(gaps)}, not 3 s`);
  if (breaths.some((e) => e.data.heard !== (e.data.dist <= 5))) return fail('A: a breath heard flag does not match its 5 m range');
  if (heard.length < 2) return fail(`A: only ${heard.length} breaths within 5 m`);
  let sounds = null;
  try {
    const lg = D.audio('log');
    sounds = ((lg && lg.events) || []).filter((e) => e.type === 'sfx:play' && e.id === 'sfx_hazmat_breath_filter');
  } catch (_e) {
    sounds = null;
  }
  if (sounds) {
    note(`A breath sound: ${sounds.length} sfx_hazmat_breath_filter plays (${sounds.slice(0, 4).map((e) => `gain ${e.gain}${e.synth ? ` ${e.synth}` : ''}`).join(', ')}), ${heard.length} heard breaths`);
    if (sounds.length !== heard.length) return fail(`A: ${sounds.length} breath sounds for ${heard.length} heard breaths`);
  } else note('A breath sound: no audio probe on this page');

  // ---- B: the lit far corner. Wait there still, then he is spawned again facing it; walk to and fro until he sees the rat.
  const far = anchor('hazmat_far');
  await goto(1.2, -0.9, { tol: 0.15, timeout: 30 });
  await goto(-2.2, -0.9, { tol: 0.15, timeout: 30 });
  await goto(far[0], far[2], { tol: 0.1, timeout: 30 });
  await S.waitSim(0.3);
  const lightFar = player().light;
  if (!D.region('aiRemove', { id: 'kujo' })) return fail('B: could not take the staff out');
  const spawned = D.region('aiSpawn', { spec: { id: 'kujo_far', archetype: 'kujo_staff', at: 'hazmat_post', route: [{ anchor: 'hazmat_post', wait: 9999, look: false, yaw: (-3 * Math.PI) / 4 }] } });
  if (!spawned) return fail('B: could not spawn the staff facing the far corner');
  await S.waitSim(0.3);
  const tB = mark();
  let seenEv = null;
  let seenAt = null;
  let best = null;
  for (let leg = 0; leg < 14 && !seenEv; leg++) {
    const tx = leg % 2 === 0 ? -2.3 : -2.66;
    const tz = leg % 2 === 0 ? -2.66 : -2.3;
    await goto(tx, tz, {
      tol: 0.08,
      timeout: 6,
      keep: true,
      watch: () => {
        const k = ai('kujo_far');
        if (k && k.sees && (!best || k.rate > best.rate)) best = { rate: k.rate, zone: k.zone, dist: flat(pos(), k.pos) };
        const e = stateEv(tB, 'kujo_far').find((x) => x.data.to !== 'idle' && x.data.to !== 'patrol');
        if (e && !seenEv) {
          seenEv = e;
          seenAt = pos().slice();
          return 'stop';
        }
        return undefined;
      },
    });
  }
  stop();
  if (!seenEv) return fail(`B: he never noticed the walking rat in the lit corner (${why()}, light ${player().light}, best sight ${JSON.stringify(best)})`);
  const kf = ai('kujo_far');
  const dSeen = flat(seenAt, kf.pos);
  const d3 = Math.hypot(seenAt[0] - kf.pos[0], seenAt[1] - kf.pos[1], seenAt[2] - kf.pos[2]);
  note(`B: ${qState(seenEv)} ${r2(seenEv.t - tB)} s after the walk began; the rat ${dSeen.toFixed(2)} m from him (${d3.toFixed(2)} m from his feet), light ${lightFar}; his best sight rate ${best ? `${best.rate.toFixed(3)}/s (${best.zone}) at ${best.dist.toFixed(2)} m` : '-'}`);
  if (seenEv.data.reason !== 'seen' && seenEv.data.reason !== 'sight') note(`B: reason ${seenEv.data.reason}`);
  if (dSeen < 6.5) return fail(`B: he saw the rat at ${dSeen.toFixed(2)} m, not about 7`);
  if (!best || best.rate <= 0) return fail('B: he never had the rat in sight');
  await S.waitSim(0.2);
  // Over his shoulder from the corner behind him, high: his hood at the bottom of the frame, the rat in the lit corner ahead.
  await still('hazmat_lab_far', { pos: [2.88, 2.45, 2.88], target: [-1.3, 0.35, -1.3] });
  await still('hazmat_lab_overview', { pos: [-2.6, 3.4, -2.8], target: [0.6, 0.4, 0.8] });
  return { ok: true, reason: null, log };
} catch (e) {
  return { ok: false, reason: `exception: ${e && e.message ? e.message : e}`, log };
}
