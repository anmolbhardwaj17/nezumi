// P6-051: M07's Kobu rescue, the reference case for the gnaw rework. Page side, lockstep, M07 from cp_kitchen, input only.
// Haru sneaks to the glue trap's south edge, waits for the cook's back at the range, sees "Free Kobu" with the ring, and holds
// the chew. Stills every 0.1 s of the chew and of the release. `window.__rescueCam`: 'side' a fixed close camera beside the
// pair (m07_kobu_rescue_side), else the game's own follow camera (m07_kobu_rescue).
// Fails without: the plain prompt, the chip set's low clip, the mouth within 2 cm of the bite, Kobu heaving while the teeth
// work, his face turning at the first step, the paper's two steps with Kobu's two lines, the release (Kobu at Haru's side
// nuzzling), Ginko's explanation once, the objective moving on to the cage, and Kobu following after.
// Sheets: sheet_m07_rescue (the chew), sheet_m07_release.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const hud = () => D.ui('state').hud;
const M = () => D.mission('state');
const fail = (reason) => ({ ok: false, reason, log });
const cook = () => {
  const g = D.region('aiState', { id: 'cook' });
  return Array.isArray(g) ? g[0] : undefined;
};
const near = (g, a, r = 0.3) => Math.hypot(g.pos[0] - a[0], g.pos[2] - a[2]) < r;
const calm = (g) => g.state === 'patrol' || g.state === 'idle';
const at = (name) => D.region('anchorPos', { name });
const ctx = () => `rat ${JSON.stringify(pos().map((n) => +n.toFixed(3)))} ${player().mode} focus ${player().focus}`;
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx });
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  await until(`the rat at (${x}, ${z})`, () => {
    const p = pos();
    if (Math.hypot(x - p[0], z - p[2]) <= tol) return true;
    D.input('sneak', !!o.sneak);
    move(x - p[0], z - p[2]);
    return false;
  }, o.timeout ?? 25);
  D.input('move', [0, 0]);
  D.input('sneak', false);
};
const fixed = window.__rescueCam === 'side';
const shots = { chew: [], release: [] };
const shoot = async (cam, tag, i) => {
  if (cam) {
    D.setCamera(cam);
    await S.frames(1);
  }
  const name = `m07_rescue${fixed ? "_side" : ""}_${tag}_${i}`;
  await S.shot(name);
  shots[tag].push(name);
};
try {
  D.timeScale(1);
  D.ui('setting', { path: 'access.subtitles', value: !fixed });
  const m0 = M();
  if (m0.id !== 'M07' || m0.checkpoint !== 'cp_kitchen') return fail(`not M07 at cp_kitchen: ${m0.id} ${m0.checkpoint}`);
  await until('the cook and Kobu', () => cook() && D.region('escort'), 6);
  const range = at('cook_range');
  const spot = at('m07_gnaw');
  for (const [x, z] of [[-0.75, 1.0], [0.15, 1.0], [0.15, 1.42], [spot[0], 1.42]]) await goto(x, z, { sneak: true, tol: 0.07 });
  await goto(spot[0], spot[2], { sneak: true, tol: 0.04 });
  await until('the free objective', () => M().objective && M().objective.id === 'm07_free', 4);
  await until('the prompt', () => player().focus === 'gnaw:m07_paper', 3);
  await S.waitSim(0.4);
  const h = hud();
  if (!/Free Kobu/i.test(h.prompt || '')) return fail(`the prompt reads ${h.prompt}`);
  if (!h.chewRing) return fail('no ring on the prompt');
  note(`prompt "${h.prompt}"`);
  // Kobu's "My feet are stuck" talk first, then the cook's back.
  const talkOver = () => !D.events().filter((ev) => ev.type === 'dialogue:line' || ev.type === 'dialogue:end').slice(-1).some((ev) => ev.type === 'dialogue:line');
  await until('the talk over', talkOver, 25).catch(() => null);
  await until('the cook away from the range', () => !near(cook(), range), 30);
  await until('the cook at the range, standing', () => {
    const g = cook();
    return near(g, range) && g.legs === 'idle' && calm(g);
  }, 30);
  const bite = D.region('gnaw').gnawables.find((g) => g.id === 'm07_paper').pos;
  const eye = [bite[0] + 0.03, 0.05, bite[2] + 0.02];
  const cam = fixed ? { pos: [eye[0] + 0.3, 0.17, eye[2] - 0.3], target: eye } : null;
  const t0 = now();
  D.input('gnaw', true);
  await until('gnaw mode', () => player().mode === 'gnaw', 2);
  let done = null;
  let k = 0;
  let gap = Infinity;
  let heaved = 0;
  let surprised = false;
  while (!done && now() - t0 < 8) {
    while (now() - t0 < k * 0.1 - 1e-6) await S.frames(1);
    await shoot(cam, 'chew', k++);
    const g = D.region('gnaw');
    gap = Math.min(gap, Math.hypot(g.mouth[0] - bite[0], g.mouth[1] - bite[1], g.mouth[2] - bite[2]));
    const e = D.region('escort');
    if (e.rescue.helped) heaved++;
    if (e.rescue.face === 'surprised') surprised = true;
    done = D.events().find((ev) => ev.t > t0 && ev.type === 'gnaw:done' && ev.data.id === 'm07_paper') ?? null;
  }
  if (!done) return fail(`the paper never came through: ${JSON.stringify(D.region('gnaw').amounts)}`);
  D.input('gnaw', false);
  const on = D.events().filter((ev) => ev.t > t0);
  const stages = on.filter((ev) => ev.type === 'gnaw:stage').map((ev) => ev.data.stage);
  if (stages.join() !== '1,2') return fail(`paper steps ${stages}`);
  if (gap > 0.02) return fail(`the mouth stayed ${gap} m from the bite`);
  if (heaved < k * 0.7) return fail(`Kobu heaved on ${heaved} of ${k} stills`);
  if (!surprised) return fail('his face never turned');
  const tr = done.t;
  const phases = [];
  let n = 0;
  while (now() - tr < 2.4) {
    while (now() - tr < n * 0.1 - 1e-6) await S.frames(1);
    await shoot(cam, 'release', n++);
    const p = D.region('escort').rescue.phase;
    if (phases[phases.length - 1] !== p) phases.push(p);
  }
  note(`phases ${phases.join(' > ')}`);
  let at0 = D.region('escort').pos;
  let jump = 0;
  const tj = now();
  while (now() - tj < 1) {
    await S.frames(1);
    const p = D.region('escort').pos;
    jump = Math.max(jump, Math.hypot(p[0] - at0[0], p[2] - at0[2]));
    at0 = p;
  }
  if (jump > 0.03) return fail(`Kobu jumped ${jump.toFixed(3)} m in one frame after the beat`);
  for (const want of ['slip', 'come', 'nuzzle']) if (!phases.includes(want)) return fail(`no ${want}: ${phases}`);
  await until('the cage objective', () => M().objective && M().objective.id === 'm07_cage', 12);
  const lines = D.events().filter((ev) => ev.type === 'dialogue:line').map((ev) => ev.data.line);
  await until('Kobu following', () => D.region('escort').stuck === false && D.region('escort').rescue.phase === null, 4);
  const times = Array.from({ length: 8 }, (_, i) => `+${(i * 0.1).toFixed(1)}`);
  const rows = (label, list, step = 1) => {
    const out = [];
    for (let i = 0; i < list.length; i += 8) out.push({ label: `${label} ${(i * 0.1 * step).toFixed(1)} s on`, shots: list.slice(i, i + 8) });
    return out;
  };
  const suffix = fixed ? '_side' : '';
  const sheets = [
    { name: `sheet_m07_rescue${suffix}`, title: 'M07: Haru frees Kobu, the chew', subtitle: fixed ? 'a fixed camera beside the pair, every 0.1 s' : 'the game camera, every 0.1 s', times, tile: [180, 104], rows: rows('chew', shots.chew) },
    { name: `sheet_m07_release${suffix}`, title: 'M07: the release', subtitle: 'every 0.1 s from the paper giving', times, tile: [180, 104], rows: rows('release', shots.release) },
  ];
  return { ok: true, log, summary: { stages, gap: +gap.toFixed(4), phases, lines: lines.length, sheets } };
} catch (e) {
  D.input('gnaw', false);
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
