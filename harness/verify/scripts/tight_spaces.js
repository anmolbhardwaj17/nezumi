// Tight spaces proof (P2-071, VERIFY.md rubric 13 to 15). Page-side: the body of an async function.
// For each tight space of the loaded region the rat is put on its approach line with `cameraPlace` (a shot script, not a
// proof run), then walks through it with debug.input only. Shots: <prefix>_<space>_entering, _inside, _leaving, plus
// <prefix>_open (the same rat on open floor, the proportions reference). Every shot records the measured camera arm
// (camera to orbit pivot), the fov, the near plane, the rat's world scale and whether something between camera and rat
// is dithered. Fails when an arm is under the 0.3 m floor (0.29 with rounding), the fov is outside 56 to 68, the rat
// scale is not uniform, or the camera ends inside geometry. Spaces with `across` also shoot <prefix>_<space>_across: the
// camera turned 90 degrees inside the space, so its wall is between camera and rat and must be dithered.
// Config: window.__tight = { prefix: 'tight', spaces: ['den_drawers'] | ['pipe', 'floor_gap'], open: true }.
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// The log is kept on the page across the region loads of one scenario, so the report shows every space.
const log = (window.__tightLog = window.__tightLog || []);
const note = (s) => log.push(s);
const cfg = Object.assign({ prefix: 'tight', spaces: null, open: true, strict: true }, window.__tight || {});
const player = () => D.state().player;
const pos = () => player().pos;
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
const stop = () => D.input('move', [0, 0]);
const until = async (what, fn, timeoutMs = 10000, every = 20) => {
  const t0 = performance.now();
  while (performance.now() - t0 < timeoutMs) {
    const v = fn();
    if (v) return v;
    await sleep(every);
  }
  throw new Error(`timeout waiting for ${what} (pos ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}, mode ${player().mode})`);
};

// The spaces, per region. `from` is where the rat starts (feet), `dir` the world direction it walks (x, z), `enter`,
// `inside` and `leave` are distances along `dir` from `from` at which the shots are taken.
const P = Math.PI;
const SPACES = {
  // The matchbox drawer slot (M01): mouth at x -1.04, through 0.3 m of chest, out at x -0.66. Anmol's screenshot spot.
  den_drawers: { region: 'den', from: [-1.42, 0, 1.285], dir: [1, 0], enter: 0.4, inside: 0.57, leave: 0.88, pitch: 0.16 },
  // move_course tight station: a 0.16 m drain pipe 1.2 m long, and a 0.12 m crawl gap under a floor board 0.9 m deep.
  pipe: { region: 'move_course', anchor: 'tight_pipe', dir: null, enter: 0.33, inside: 0.85, leave: 1.62, pitch: 0.16, across: true },
  floor_gap: { region: 'move_course', anchor: 'tight_gap', dir: null, enter: 0.33, inside: 0.7, leave: 1.35, pitch: 0.16 },
};
const OPEN = { den: { feet: [-1.6, 0, 0.2], yaw: P / 2 }, move_course: { feet: [-3.2, 0, 2.6], yaw: Math.PI / 2 } };

const results = {};
const record = (name) => {
  const c = D.region('cameraInfo') || {};
  const r = D.region('ratScreen');
  const scale = D.region('ratScale');
  const rec = {
    arm: c.length !== undefined ? +c.length.toFixed(3) : null,
    toRat: c.toRat !== undefined ? +c.toRat.toFixed(3) : null,
    fov: c.fov !== undefined ? +c.fov.toFixed(1) : null,
    near: c.near ?? null,
    inside: c.inside ?? null,
    lineBlocked: c.lineBlocked ?? null,
    dither: c.dither ?? null,
    mode: player().mode,
    scale: scale ?? null,
    ratScreenH: r ? Math.round(r.y1 - r.y0) : null,
  };
  results[name] = rec;
  note(`${name}: arm ${rec.arm} m, rat ${rec.toRat} m, fov ${rec.fov}, near ${rec.near}, mode ${rec.mode}, dither ${rec.dither}, line blocked ${rec.lineBlocked}, scale ${JSON.stringify(rec.scale)}`);
  return rec;
};
const problems = [];
const check = (name, rec) => {
  if (!cfg.strict) return;
  if (rec.arm === null || rec.arm < 0.29) problems.push(`${name}: camera arm ${rec.arm} m is under 0.3 m`);
  if (rec.fov === null || rec.fov < 56 || rec.fov > 68.5) problems.push(`${name}: fov ${rec.fov} outside 56 to 68`);
  if (rec.inside) problems.push(`${name}: camera inside geometry`);
  const s = rec.scale;
  if (s && (Math.abs(s.x - s.y) > 1e-3 || Math.abs(s.y - s.z) > 1e-3)) problems.push(`${name}: rat scale not uniform ${JSON.stringify(s)}`);
};
const shoot = async (name) => {
  stop();
  await sleep(700);
  const rec = record(name);
  check(name, rec);
  if (typeof window.__shot === 'function') await window.__shot(name);
};

try {
  await until('player on the ground', () => player() && player().grounded, 8000);
  const region = D.state().region;
  const names = cfg.spaces ?? Object.keys(SPACES).filter((k) => SPACES[k].region === region);
  for (const key of names) {
    const s = SPACES[key];
    if (!s || s.region !== region) continue;
    let from = s.from;
    let dir = s.dir;
    if (s.anchor) {
      const a = D.region('anchorPos', { name: s.anchor });
      const y = D.region('anchorYaw', { name: s.anchor });
      if (!a) throw new Error(`no anchor ${s.anchor}`);
      from = a;
      dir = [Math.sin(y), Math.cos(y)];
    }
    const yaw = Math.atan2(dir[0], dir[1]);
    D.region('cameraPlace', { feet: from, yaw, pitch: s.pitch });
    await sleep(600);
    const along = () => (pos()[0] - from[0]) * dir[0] + (pos()[2] - from[2]) * dir[1];
    for (const [stage, at] of [['entering', s.enter], ['inside', s.inside], ['leaving', s.leave]]) {
      D.input('sneak', false);
      for (let i = 0; i < 600 && along() < at; i++) {
        move(dir[0], dir[1]);
        await sleep(16);
      }
      await shoot(`${cfg.prefix}_${key}_${stage}`);
      if (stage === 'inside' && s.across) {
        // The player turns the camera across the space: the arm points into the wall right beside the rat. The camera must stay out at
        // the arm beyond that wall and dither it (rubric 13), not collapse onto the rat.
        const y0 = D.region('cameraYaw');
        D.region('cameraAim', { yaw: y0 + Math.PI / 2 });
        await sleep(300);
        const name = `${cfg.prefix}_${key}_across`;
        await shoot(name);
        const rec = results[name];
        if (cfg.strict && !(rec && rec.dither > 0.3)) problems.push(`${name}: nothing dithered between the camera and the rat (dither ${rec && rec.dither})`);
        D.region('cameraAim', { yaw: y0 });
        await sleep(400);
      }
    }
    stop();
  }
  if (cfg.open && OPEN[region]) {
    const o = OPEN[region];
    D.region('cameraPlace', { feet: o.feet, yaw: o.yaw, pitch: 0.16 });
    await sleep(800);
    await shoot(`${cfg.prefix}_${region}_open`);
  }
  if (problems.length) return { ok: false, reason: problems.join('; '), log, results };
  return { ok: true, log, results };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log, results };
}
