// camera_tight (P4-055, Anmol 2026-10-27: "camera movement is trashy in small places ... when i hide behind umbrella i see
// nothing about whats happening ... sometimes i go behind the wall"). Page-side, lockstep. The follow camera in the tightest
// places of every main region and in every kind of hide spot.
//
// Stations (config `window.__camTight.stations`, default STATIONS below). Setup only: loadRegion, cameraPlace (the rat at a
// spot), aiSpawn and aiStage (a blind, deaf human staged as the threat, so the Hide prompt shows and the peek view has a man to
// frame). The rat moves only through debug.input.
//   walk station: the rat placed at `feet` facing `yaw`; a full look round (look input, 3 s), then the stick forward for
//     `walk` s (through the slot, along the crates, under the counter), then a half look round. Shot camtight_<name>.
//   hide station (`hide: <spot id>`): the way in is the longest clear level line out of the spot (sightRay at rat height); the
//     human stands `threat` m out along it. The rat is placed 0.4 m out, walks in on the stick until the Hide prompt, presses
//     interact and stays hidden 2.5 s. Shot camtight_<name> (the game's own hide camera). Then: the peek view is on, the man (or
//     with `threat: 0` the way out) is in frame and seen, and the rat is in frame.
// Every rendered frame (one sim step) the probe checks:
//   - the camera is never inside geometry (`cameraInfo.inside`: its 2 cm sphere touches a collider);
//   - the rat is never hidden from the camera (head and back both blocked, `cameraSees`) with the see-through dither off for
//     more than 0.3 s (18 steps);
//   - the camera never jumps: its move in one step, less the rat's own move, is at most 0.5 m (teleports are skipped).
// P4-075: at the still (and every 10 steps while a man walks by) the man the hide view frames (`peekThreatScreen`) is under no
// HUD element (the mission card, the item chip, the badges, the Leave prompt, a subtitle; his own eye marker excepted), and on
// `needThreat` stations his whole box is on screen. Negative control: `camhudoff=1` (the peek ignores the HUD) must fail.
// Stills are held with S.shot. Reports per station: worst jump, longest hidden run, inside frames, peek state.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
window.__scriptLog = log;
const problems = [];
const result = {};
const r3 = (v) => (typeof v === 'number' ? +v.toFixed(3) : Array.isArray(v) ? v.map(r3) : v);
const HIDDEN_MAX = 18;
const JUMP_MAX = 0.5;
/** The hidden rat's screen box keeps at least this share of the width from either side (P4-055 attempt 2: the outer 12%). */
const EDGE_MIN = 0.1;
/** P4-075: a man walking by may have at most this share of his on screen box under the HUD at a check (a step's crossing). */
const WALK_SHARE = 0.1;

const STATIONS = [
  // Shotengai, the M09 hides (night, heavy rain as M09).
  { name: 'sg_umbrella', region: 'shotengai', weather: 'heavy_rain', hide: 'hide_umbrella_stand', threat: 3.2, spawn: 'drop_tobacco_machine', needThreat: true },
  { name: 'sg_shutter_gap', region: 'shotengai', weather: 'heavy_rain', hide: 'hide_shutter_gap', threat: 3.6, spawn: 'drop_tobacco_machine' },
  // M09 as played: Mori searching round the tobacco machine while the rat hides in the gap or behind the umbrella stand.
  { name: 'sg_gap_mori', region: 'shotengai', weather: 'heavy_rain', hide: 'hide_shutter_gap', threat: 8, manAt: [9.4, 0, 2.9], spawn: 'drop_tobacco_machine', needThreat: true },
  { name: 'sg_umbrella_mori', region: 'shotengai', weather: 'heavy_rain', hide: 'hide_umbrella_stand', threat: 6, manAt: [8.6, 0, 2.9], spawn: 'drop_tobacco_machine', needThreat: true },
  { name: 'sg_vending', region: 'shotengai', weather: 'heavy_rain', hide: 'hide_vending_1', threat: 3.0, spawn: 'drop_tobacco_machine' },
  // M18 as played: under the roof vent on the walkway landing, the maintenance worker at his west lamp 1.5 m along the walkway.
  { name: 'sg_roof_vent', region: 'shotengai', weather: 'heavy_rain', hide: 'hide_roof_vent', threat: 1.6, manAt: [28.0, 4.9, -2.6], spawn: 'drop_tobacco_machine', needThreat: true },
  // M18's worker walks the walkway past the vent while the rat hides (his round from the west lamp east).
  { name: 'sg_roof_vent_walk', region: 'shotengai', weather: 'heavy_rain', hide: 'hide_roof_vent', threat: 1.6, manAt: [26.8, 4.9, -2.6], walkTo: [31.6, 4.9, -2.6], walkFor: 4.5, spawn: 'drop_tobacco_machine', needThreat: true },
  // Ramen kitchen: under the fridge (M02's hide), the dish rack cloth, the trash bin cans, the clog; a walk under the counter run.
  { name: 'rk_fridge', region: 'ramen_kitchen', weather: 'rain', hide: 'hide_fridge', threat: 2.2, spawn: 'cook_spawn', archetype: 'night_cook' },
  { name: 'rk_dish_rack', region: 'ramen_kitchen', weather: 'rain', hide: 'hide_dish_rack', threat: 2.2, spawn: 'cook_spawn', archetype: 'night_cook' },
  { name: 'rk_trash_bin', region: 'ramen_kitchen', weather: 'rain', hide: 'hide_trash_bin', threat: 2.2, spawn: 'cook_spawn', archetype: 'night_cook' },
  { name: 'rk_clog', region: 'ramen_kitchen', weather: 'rain', hide: 'hide_clog', threat: 2.2, spawn: 'cook_spawn', archetype: 'night_cook' },
  // P4-075 attempt 2, M02 as played: the cook walks off along the counters (and back toward the fridge) while the rat hides
  // under the fridge with a line up; from 0.5 s on, every 5 steps, he must be whole in frame, under no HUD and half seen
  // (`asPlayed`: the mission stills' own rule, browser.mjs peekStillCheck, not the walk's 10% share).
  { name: 'rk_fridge_m02', region: 'ramen_kitchen', weather: 'rain', hide: 'hide_fridge', threat: 2, manAt: [0.45, 0, -0.95], walkTo: [-0.8, 0, -0.2], walkFor: 3.5, say: 'M02_brief', asPlayed: true, spawn: 'cook_spawn', archetype: 'night_cook', needThreat: true },
  { name: 'rk_fridge_m02_back', region: 'ramen_kitchen', weather: 'rain', hide: 'hide_fridge', threat: 2, manAt: [-0.6, 0, -0.4], walkTo: [0.85, 0, -0.95], walkFor: 3.5, say: 'M02_brief', asPlayed: true, spawn: 'cook_spawn', archetype: 'night_cook', needThreat: true },
  // P4-076: from the corner of the range and counter B the rat heads for the fridge's kickplate vent (the slot M02 squeezes
  // into, front middle at x 1.85, z -1.05) along the counter run (`along`: the stick toward its facing, not the camera's
  // forward, which walked it into the counter front); the still frames the rat and the way to the vent, under 40% near wall.
  { name: 'rk_counter_run', region: 'ramen_kitchen', weather: 'rain', feet: [0.95, 0, -1.33], yaw: Math.atan2(0.9, 0.28), walk: 0.55, along: true, maxWall: 0.4 },
  // Den: no humans; the peek frames the way out (paper bag, nest, cans, bench); the drawer slot walk-through.
  { name: 'den_paper_bag', region: 'den', weather: 'rain', hide: 'hide_paper_bag', threat: 0, spawn: 'hatch' },
  { name: 'den_cans', region: 'den', weather: 'rain', hide: 'hide_cans', threat: 0, spawn: 'hatch' },
  { name: 'den_nest', region: 'den', weather: 'rain', hide: 'hide_nest', threat: 0, spawn: 'hatch' },
  { name: 'den_bench', region: 'den', weather: 'rain', hide: 'hide_bench', threat: 0, spawn: 'hatch' },
  { name: 'den_drawer_slot', region: 'den', weather: 'rain', feet: [-0.42, 0, 1.285], yaw: -Math.PI / 2, walk: 1.6, squeeze: true },
  // Back alley: under the stairs (M24's hide), along the crates and the vent sill.
  { name: 'ba_stairs', region: 'back_alley', weather: 'clear', hide: 'hide_under_stairs', threat: 3.0, spawn: 'kitchen_back_door' },
  // M24 as played: thirty years back, a rainy day, the old cook at his look out spot up the alley, the parked bicycle by the stairs.
  { name: 'ba_stairs_m24', region: 'back_alley', weather: 'rain', time: 'day', era: 'past', hide: 'hide_under_stairs', threat: 4, manAt: [7.75, 0, -0.45], spawn: 'kitchen_back_door', needThreat: true },
  { name: 'ba_crates', region: 'back_alley', weather: 'clear', feet: [6.2, 0, 0.88], yaw: Math.PI / 2, walk: 1.6 },
  // Sento: the bench, the massage chair, the basket.
  { name: 'se_bench', region: 'sento', weather: 'clear', hide: 'hide_bench', threat: 2.5, spawn: 'changing_room' },
  { name: 'se_basket', region: 'sento', weather: 'clear', hide: 'hide_basket', threat: 2.5, spawn: 'changing_room' },
  { name: 'se_massage', region: 'sento', weather: 'clear', hide: 'hide_massage_chair', threat: 2.5, spawn: 'changing_room' },
  // Rooftops: under the outdoor AC unit on its rails (a 14 cm duct), along it.
  { name: 'rt_ac_unit', region: 'rooftops', weather: 'clear', feet: [8.6, 0, 3.3], yaw: 0, walk: 1.6, squeeze: true },
];

const urlOnly = new URLSearchParams(location.search).get('camtight');
const camTrace = new URLSearchParams(location.search).get('camtrace');
// P4-075 negative control (`camhudoff=1`): the hide peek ignores the HUD and the mission card is drawn over the left half of
// the frame (where the peek's own HUD model does not put it); the HUD checks below must then fail.
const camHudOff = new URLSearchParams(location.search).get('camhudoff') === '1';
if (camHudOff && !document.getElementById('camhudoff-style')) {
  const st = document.createElement('style');
  st.id = 'camhudoff-style';
  st.textContent = '.hud-tracker { width: 48vw !important; max-width: none !important; height: 70vh !important; }';
  document.head.appendChild(st);
}
if (camTrace) window.__camTightTrace = camTrace;
const cfg = Object.assign({ stations: STATIONS, only: urlOnly ? urlOnly.split(',') : null }, window.__camTight || {});
const player = () => D.state().player;
const clearInput = () => {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
};
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};

/**
 * P4-075: the threat the hide view frames, as the mission stills judge it (browser.mjs peekStillCheck): its whole box on screen
 * (`inFrame`), the HUD elements over it (`under`: every HUD item but his own eye marker, and the subtitle box), how many of his
 * heights are seen. Null when the view frames no threat.
 */
function threatHud() {
  const t = D.region('peekThreatScreen');
  if (!t) return null;
  const hud = D.ui('hudOverlap') || { items: [] };
  // (The Leave prompt over the rat does not count for a man standing at the rat, within 1 m: PEEK.promptNear.)
  const items = (hud.items || []).filter((i) => !/^eye:/.test(i.name) && !(i.name === 'prompt' && t.near < 1)).map((i) => ({ name: i.name, r: i.rect }));
  const sub = document.querySelector('.subtitle-box');
  if (sub && !sub.hidden) {
    const q = sub.getBoundingClientRect();
    if (q.width > 0 && q.height > 0) items.push({ name: 'subtitle', r: [q.left, q.top, q.right, q.bottom] });
  }
  const [x0, y0, x1, y1] = t.box;
  const ov = (r) => Math.max(0, Math.min(r[2], x1) - Math.max(r[0], x0)) * Math.max(0, Math.min(r[3], y1) - Math.max(r[1], y0));
  const hit = items.filter((i) => ov(i.r) > 0);
  const under = hit.map((i) => `${i.name} ${i.r.map(Math.round).join(',')}`);
  // The share of his on screen box the HUD covers (a man walking by: a prompt crossing his shins for a step is not him hidden).
  const vis = Math.max(1, (Math.min(x1, window.innerWidth) - Math.max(x0, 0)) * (Math.min(y1, window.innerHeight) - Math.max(y0, 0)));
  const share = hit.reduce((n, i) => n + ov(i.r), 0) / vis;
  return { box: t.box, inFrame: t.inFrame, under, share: r3(share), seen: t.seen, of: t.of, near: t.near };
}

/** Per station probe state. */
let probe = null;
function probeReset(name) {
  probe = { name, frames: 0, inside: 0, hiddenRun: 0, worstHidden: 0, worstJump: 0, jumpAt: null, last: null, skip: 2, insideAt: null, hiddenAt: null };
}
/** Skip the jump test for the next steps (a placement teleports the rat and the camera). */
const teleported = () => {
  if (probe) {
    probe.last = null;
    probe.skip = 2;
  }
};
function sample(tag) {
  const c = D.region('cameraInfo') || {};
  const pts = D.region('ratPoints');
  const feet = player().pos;
  probe.frames++;
  if (window.__camTightTrace === '3' && probe.frames % 10 === 0) log.push(`${probe.name} ${tag}: len ${r3(c.length)} desired ${r3(c.desired)} lift ${r3(c.lift)} through ${c.through} pitch ${r3(c.pitch)} yaw ${r3(c.yaw)} peek ${c.peek && r3([c.peek.view, c.peek.elev])} plan ${c.peek && c.peek.plan && JSON.stringify(r3([c.peek.plan.yaw, c.peek.plan.elev, c.peek.plan.arm, c.peek.plan.fit]))} fit ${c.peek && c.peek.frame && r3(c.peek.frame.fit)} cam ${JSON.stringify(r3(c.pos))}`);
  if (c.inside) {
    probe.inside++;
    if (!probe.insideAt) probe.insideAt = `${tag} cam ${JSON.stringify(r3(c.pos))}`;
  }
  const head = D.region('cameraSees', { point: pts.head });
  const back = D.region('cameraSees', { point: pts.back });
  const hidden = head.blocked && back.blocked && !c.ditherOn;
  probe.hiddenRun = hidden ? probe.hiddenRun + 1 : 0;
  if (probe.hiddenRun > probe.worstHidden) {
    probe.worstHidden = probe.hiddenRun;
    probe.hiddenAt = `${tag} by ${head.by}`;
  }
  // A peek cut (cameraInfo.peek.cuts went up) is a deliberate cut, not a pop: counted, and the jump test skips it.
  const cuts = c.peek ? c.peek.cuts : 0;
  if (cuts > (probe.cuts || 0)) {
    probe.cutList = (probe.cutList || []).concat(tag);
    probe.last = null;
  }
  probe.cuts = cuts;
  if (probe.skip > 0) probe.skip--;
  else if (probe.last) {
    const dc = Math.hypot(c.pos[0] - probe.last.c[0], c.pos[1] - probe.last.c[1], c.pos[2] - probe.last.c[2]);
    const df = Math.hypot(feet[0] - probe.last.f[0], feet[1] - probe.last.f[1], feet[2] - probe.last.f[2]);
    const j = Math.max(0, dc - df);
    if (j > 0.3 && window.__camTightDebug !== false) log.push(`${probe.name} jump ${j.toFixed(3)} at ${tag}: before ${JSON.stringify(probe.last.info)} after ${JSON.stringify({ yaw: r3(c.camYaw), len: r3(c.length), desired: r3(c.desired), lift: r3(c.lift), through: c.through, peek: c.peek && c.peek.plan })}`);
    if (j > probe.worstJump) {
      probe.worstJump = j;
      probe.jumpAt = `${tag} (arm ${r3(probe.last.len)} to ${r3(c.length)}, through ${c.through}, lift ${r3(c.lift)}, tunnel ${r3(c.tunnel)}, cam ${JSON.stringify(r3(probe.last.c))} to ${JSON.stringify(r3(c.pos))})`;
    }
  }
  probe.last = { c: c.pos.slice(), f: feet.slice(), len: c.length, info: { yaw: r3(c.camYaw), len: r3(c.length), desired: r3(c.desired), lift: r3(c.lift), through: c.through, peek: c.peek && c.peek.plan } };
  return c;
}
async function run(sec, tag, each) {
  S.progress(tag); // P5-110: load proof budget
  const t0 = D.clock().t;
  while (D.clock().t < t0 + sec - 1e-6) {
    if (each) each(D.clock().t - t0);
    await S.frames(1);
    sample(`${tag} ${(D.clock().t - t0).toFixed(2)} s`);
  }
}
function probeEnd(st) {
  const out = { frames: probe.frames, inside: probe.inside, worstHidden: probe.worstHidden, worstJump: r3(probe.worstJump), jumpAt: probe.jumpAt, cuts: probe.cutList || [] };
  if (probe.inside > 0) problems.push(`${st.name}: the camera was inside geometry for ${probe.inside} frames (first ${probe.insideAt})`);
  if (probe.worstHidden > HIDDEN_MAX) problems.push(`${st.name}: the rat was hidden behind ${probe.hiddenAt} with the dither off for ${probe.worstHidden} steps (limit ${HIDDEN_MAX})`);
  if (probe.worstJump > JUMP_MAX) problems.push(`${st.name}: the camera jumped ${probe.worstJump.toFixed(3)} m in one step at ${probe.jumpAt} (limit ${JUMP_MAX})`);
  return out;
}

let loaded = null;
async function ensureRegion(st) {
  const key = `${st.region}/${st.weather}/${st.time || 'night'}/${st.era || ''}`;
  if (loaded === key) return;
  await D.loadRegion(st.region, { time: st.time || 'night', weather: st.weather || 'clear', ...(st.era ? { era: st.era } : {}) });
  await S.until(`${st.region} loaded`, () => D.state().region === st.region && player() && player().grounded, 30);
  await S.waitSim(0.5);
  loaded = key;
}

/** The longest clear level direction out of `pos` at rat height (16 directions, out to 1.6 m). */
function wayOut(pos) {
  let best = -1;
  let dir = [0, 1];
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    const d = [Math.sin(a), Math.cos(a)];
    const from = [pos[0], pos[1] + 0.05, pos[2]];
    const to = [pos[0] + d[0] * 1.6, pos[1] + 0.05, pos[2] + d[1] * 1.6];
    const r = D.region('sightRay', { from, to });
    const len = r && !r.clear ? r.toi : 1.6;
    if (len > best + 1e-3) {
      best = len;
      dir = d;
    }
  }
  return { dir, len: best };
}

async function walkStation(st) {
  probeReset(st.name);
  D.region('cameraPlace', { feet: st.feet, yaw: st.yaw });
  teleported();
  await S.frames(2);
  // A full look round, then the stick forward, then half a look round back.
  await run(3, 'look', () => D.input('look', [0.035, 0]));
  D.input('look', [0, 0]);
  await run(st.walk, 'walk', () => {
    D.input('sneak', !!st.squeeze);
    // P4-076 (`along`): the stick toward the station's own facing (along the counter run), whatever way the camera looks.
    if (st.along) move(Math.sin(st.yaw), Math.cos(st.yaw));
    else D.input('move', [0, 1]);
  });
  clearInput();
  await run(0.5, 'stop');
  await run(1.5, 'look back', () => D.input('look', [-0.035, 0.004]));
  D.input('look', [0, 0]);
  // P4-055 attempt 3: long enough for the follow camera's idle framing (CAMERA.faceSwing waits 1 s after look input).
  await run(2.0, 'settle');
  const c = D.region('cameraInfo');
  await S.shot(`camtight_${st.name}`);
  // P4-076: the share of the still that is near wall (faces within the rat's distance plus 0.35 m; `maxWall` stations).
  const wall = c.shares ? c.shares.area : null;
  if (window.__camTightTrace) log.push(`${st.name} idle swing: ${JSON.stringify(c.faceTrace)}`);
  if (st.maxWall !== undefined && !(wall !== null && wall < st.maxWall)) problems.push(`${st.name}: the still is ${wall === null ? '?' : Math.round(wall * 100)}% near wall (limit ${Math.round(st.maxWall * 100)}%, cam ${JSON.stringify(r3(c.pos))} yaw ${r3(c.yaw)})`);
  return { ...probeEnd(st), end: { yaw: r3(c.yaw), cam: r3(c.pos), arm: r3(c.length), face: r3(c.face), shares: c.shares && r3([c.shares.area, c.shares.wall, c.shares.face]), dir: r3(c.dir), feet: r3(player().pos), pivot: r3(c.pivot) } };
}

async function hideStation(st) {
  probeReset(st.name);
  const spots = D.region('hideSpots') || [];
  const spot = spots.find((h) => h.id === st.hide);
  if (!spot) {
    problems.push(`${st.name}: no hide spot ${st.hide} in ${st.region}`);
    return null;
  }
  const out = wayOut(spot.pos);
  // The threat: a blind, deaf human out along the way in (also what makes the Hide prompt show).
  const id = `camtight_${st.name}`;
  const spawned = D.region('aiSpawn', { spec: { id, archetype: st.archetype || 'officer', at: st.spawn, route: [], overrides: { fillRate: 0, hearing: 0 } } });
  if (!spawned) problems.push(`${st.name}: the staged human did not spawn at ${st.spawn}`);
  let man = null;
  if (spawned) {
    if (st.manAt) man = st.manAt.slice();
    else if (st.threat > 0) {
      let L = st.threat;
      const from = [spot.pos[0] + out.dir[0] * 0.5, spot.pos[1] + 1.0, spot.pos[2] + out.dir[1] * 0.5];
      const r = D.region('sightRay', { from, to: [spot.pos[0] + out.dir[0] * L, spot.pos[1] + 1.0, spot.pos[2] + out.dir[1] * L] });
      if (r && !r.clear) L = Math.max(1.2, 0.5 + r.toi - 0.5);
      man = [spot.pos[0] + out.dir[0] * L, spot.pos[1], spot.pos[2] + out.dir[1] * L];
    } else man = [spot.pos[0] + 40, spot.pos[1], spot.pos[2] + 40];
    D.region('aiStage', { id, at: man, yaw: Math.atan2(spot.pos[0] - man[0], spot.pos[2] - man[2]) });
  }
  // The mission card top left, as in a mission (the HUD check below must see it).
  D.ui('demoObjective', { title: 'Camera test', text: 'Hide until the man walks on', step: 2, total: 4, hint: 'Stay out of his sight' });
  // The rat 0.4 m out facing in, then in on the stick until the Hide prompt.
  const start = [spot.pos[0] + out.dir[0] * Math.min(0.4, out.len - 0.05), spot.pos[1], spot.pos[2] + out.dir[1] * Math.min(0.4, out.len - 0.05)];
  D.region('cameraPlace', { feet: start, yaw: Math.atan2(-out.dir[0], -out.dir[1]) });
  teleported();
  await S.frames(2);
  let prompt = false;
  const t0 = D.clock().t;
  while (D.clock().t < t0 + 4) {
    if (player().focus === `hide:${st.hide}`) {
      prompt = true;
      break;
    }
    const p = player().pos;
    D.input('sneak', true);
    move(spot.pos[0] - p[0], spot.pos[2] - p[2]);
    await S.frames(1);
    sample(`in ${(D.clock().t - t0).toFixed(2)} s`);
  }
  clearInput();
  if (!prompt) {
    problems.push(`${st.name}: no Hide prompt for ${st.hide} (rat at ${JSON.stringify(r3(player().pos))}, focus ${player().focus})`);
    if (spawned) D.region('aiRemove', { id });
    return probeEnd(st);
  }
  await S.frames(2);
  await S.press('interact');
  // P4-075 attempt 2: a line comes up as the rat hides (M02: the cook's bark; a line up before the press holds the Hide back).
  if (st.say) D.ui('say', { id: st.say });
  await S.until(`hidden in ${st.hide}`, () => player().mode === 'hide', 3);
  // `walkTo` (P4-055 attempt 2, M18's worker): the man walks from his spot to `walkTo` while the rat hides (`walkFor` s), and
  // from 1.5 s on the rat's screen box is checked every 10 steps (HUD over it, edge), not only at the still.
  let worstEdge = null;
  const walkHud = [];
  const walkThreat = [];
  if (st.walkTo && man) {
    const from = man.slice();
    const T = st.walkFor || 4;
    let n = 0;
    let m = 0;
    await run(T, 'hidden walk', (t) => {
      const k = Math.min(1, t / T);
      man = from.map((v, i) => v + (st.walkTo[i] - v) * k);
      D.region('aiStage', { id, at: man, yaw: Math.atan2(st.walkTo[0] - from[0], st.walkTo[2] - from[2]) });
      // P4-075 attempt 2 (`asPlayed`): from 0.5 s on, every 5 steps, the mission stills' rule: whole in frame, under no HUD, half seen.
      if (st.asPlayed && t >= 0.5 && m++ % 5 === 0) {
        const th = threatHud();
        const why = [];
        if (!th) why.push('no threat framed');
        else {
          if (!th.inFrame) why.push(`not whole in frame (box ${th.box.join(',')})`);
          if (th.under.length) why.push(`under ${th.under.join(',')} (box ${th.box.join(',')})`);
          if (th.seen * 2 < th.of) why.push(`${th.seen} of ${th.of} heights seen`);
        }
        const rb = D.region('ratScreen');
        if (!rb || !rb.visible || rb.x1 < 0 || rb.x0 > rb.w || rb.y1 < 0 || rb.y0 > rb.h) why.push('the rat off screen');
        if (why.length) walkThreat.push(`${t.toFixed(1)} s ${why.join(', ')}`);
      }
      if (t > 1.5 && n++ % 10 === 0) {
        const h = D.ui('hudOverlap');
        if (h && h.rat) {
          const e = Math.min(h.rat[0], window.innerWidth - h.rat[2]) / window.innerWidth;
          if (worstEdge === null || e < worstEdge) worstEdge = e;
          if (h.overlap && h.overlap.length) walkHud.push(`${t.toFixed(1)} s ${h.overlap.join(',')}`);
        }
        // P4-075: the man walking by never under the HUD either.
        const th = threatHud();
        if (th && th.share > WALK_SHARE) walkThreat.push(`${t.toFixed(1)} s ${th.under.join(',')} (box ${th.box.join(',')})`);
      }
    });
    await run(0.6, 'hidden');
    if (st.asPlayed) log.push(`${st.name} peek log: ${(D.region('peekLog') || []).join(' | ')}`);
  } else if (window.__camTightTrace === '4') {
    await run(0.1, 'hidden');
    const t0 = D.region('peekTrace');
    const ci = D.region('cameraInfo');
    if (t0) log.push(`${st.name} first solve: plan ${JSON.stringify(ci.peek && ci.peek.plan)} target ${JSON.stringify(ci.peek && ci.peek.target)} pivot ${JSON.stringify(r3([t0.pivot.x, t0.pivot.y, t0.pivot.z]))} best ${t0.spots.slice(0, 8).map((p) => `[yaw ${r3(p.yaw)} e ${p.elev} arm ${r3(p.arm)} score ${r3(p.score)} seen ${p.seen} rat ${p.rat} fit ${r3(p.fit)} wall ${r3(p.wall)} face ${r3(p.face)}]`).join(' ')}`);
    await run(2.4, 'hidden');
  } else await run(2.5, 'hidden');
  const c = D.region('cameraInfo');
  const peek = c.peek;
  // What the view shows: the rat (head or back in frame) and the man (chest, belt or shins in frame and seen) or the way out.
  const pts = D.region('ratPoints');
  const ratIn = [pts.head, pts.back].some((p) => D.region('cameraSees', { point: p }).inView);
  const seeOn = (pt) => {
    const s = D.region('cameraSees', { point: pt });
    if (!s || !s.inView) return false;
    const d = Math.hypot(pt[0] - c.pos[0], pt[1] - c.pos[1], pt[2] - c.pos[2]);
    return !s.blocked || s.dist > d - 0.35;
  };
  let threatSeen = null;
  if (st.threat > 0 && man) threatSeen = [0.06, 0.35, 0.95, 1.45].filter((h) => seeOn([man[0], man[1] + h, man[2]])).length;
  const exitIn = peek && peek.target && peek.target.kind === 'exit' ? seeOn([peek.target.x, peek.target.y + 0.05, peek.target.z]) : null;
  // The path ahead: the floor 1 m out along the way out of the spot.
  const pathIn = seeOn([spot.pos[0] + out.dir[0] * Math.min(1, out.len), spot.pos[1] + 0.05, spot.pos[2] + out.dir[1] * Math.min(1, out.len)]);
  // P4-055 attempt 2: the HUD (the mission card staged top left, the Leave prompt, the HIDING badge, the eye) never covers the
  // rat, and the rat's box stays out of the outer 12% left and right (`PEEK.safe`).
  const hud = D.ui('hudOverlap');
  const hudOver = hud && hud.overlap && hud.overlap.length ? hud.overlap : [];
  const box = hud && hud.rat;
  const W = window.innerWidth;
  const edge = box ? Math.min(box[0], W - box[2]) / W : null;
  // P4-075: the framed threat's whole box on screen and off the HUD (the rays above ignore the HUD and the frame's edge).
  const th = st.threat > 0 ? threatHud() : null;
  await S.shot(`camtight_${st.name}`);
  const tr = (st.threat > 0 && !(threatSeen >= 1)) || window.__camTightTrace ? D.region('peekTrace') : null;
  if (window.__camTightTrace === '2') {
    // Debug dump: every spot that sees the rat, with its own wall face share.
    const all = D.region('peekTrace', { all: true });
    if (all) log.push(`${st.name} all spots: ${all.spots.filter((p) => p.rat).slice(0, 60).map((p) => `[y ${r3(p.yaw)} e ${p.elev} a ${r3(p.arm)} s ${r3(p.score)} seen ${p.seen} fit ${r3(p.fit)} wall ${r3(p.wall)} face ${r3(p.face)} bias ${r3(p.bias || 0)} rx ${r3(p.ratX)} cam ${JSON.stringify(r3([p.cam.x, p.cam.y, p.cam.z]))}]`).join(' ')}`);
  }
  if (tr) log.push(`${st.name} peek trace: pivot ${JSON.stringify(r3([tr.pivot.x, tr.pivot.y, tr.pivot.z]))} mouth ${JSON.stringify(tr.mouth)} ${tr.spots.length} spots; best ${tr.spots.slice(0, 6).map((p) => `[yaw ${r3(p.yaw)} e ${p.elev} arm ${r3(p.arm)} score ${r3(p.score)} seen ${p.seen} rat ${p.rat} fit ${r3(p.fit)} wall ${r3(p.wall)} face ${r3(p.face)} bias ${r3(p.bias || 0)}]`).join(' ')}; best framed ${tr.spots.slice().sort((a, b) => b.seen * b.fit - a.seen * a.fit || b.fit - a.fit).slice(0, 6).map((p) => `[yaw ${r3(p.yaw)} e ${p.elev} arm ${r3(p.arm)} score ${r3(p.score)} seen ${p.seen} rat ${p.rat} fit ${r3(p.fit)} cam ${JSON.stringify(r3([p.cam.x, p.cam.y, p.cam.z]))}]`).join(' ')}`);
  const rec = { ...probeEnd(st), threatBox: th, spot: r3(spot.pos), out: r3(out.dir), man: r3(man), arm: r3(c.length), peek: peek && { on: peek.on, kind: peek.target && peek.target.kind, plan: peek.plan }, ratIn, threatSeen, exitIn, pathIn, ratBox: box, ratEdge: edge === null ? null : r3(edge), walkEdge: worstEdge === null ? null : r3(worstEdge), hudOver, rig: { yaw: r3(c.yaw), camYaw: r3(c.camYaw), pitch: r3(c.pitch), lift: r3(c.lift), desired: r3(c.desired), view: c.peek && c.peek.view, elev: c.peek && c.peek.elev, cam: r3(c.pos), pivot: r3(c.pivot), bias: c.peek && c.peek.plan && c.peek.plan.bias } };
  if (!peek || !peek.on) problems.push(`${st.name}: the peek view is not on while hidden (${JSON.stringify(peek)})`);
  if (!ratIn) problems.push(`${st.name}: the hidden rat is out of frame`);
  if (hudOver.length) problems.push(`${st.name}: the HUD covers the hidden rat (${hudOver.join(', ')}; rat ${JSON.stringify(box)})`);
  if (th && th.under.length) problems.push(`${st.name}: the man the hide view frames is under the HUD (${th.under.join(', ')}; box ${th.box.join(',')})`);
  if (st.needThreat && th && !th.inFrame) problems.push(`${st.name}: the man the hide view frames is not whole in frame (box ${th.box.join(',')})`);
  if (st.needThreat && !th) problems.push(`${st.name}: the hide view frames no threat`);
  if (walkThreat.length) problems.push(`${st.name}: the man walking by came under the HUD (${walkThreat.slice(0, 3).join('; ')})`);
  if (walkHud.length) problems.push(`${st.name}: the HUD covered the hidden rat while the man walked by (${walkHud.slice(0, 3).join('; ')})`);
  if (worstEdge !== null && worstEdge < EDGE_MIN) problems.push(`${st.name}: the hidden rat came to the frame's edge while the man walked by (${(worstEdge * 100).toFixed(1)}% from the side)`);
  if (edge !== null && edge < EDGE_MIN) problems.push(`${st.name}: the hidden rat sits at the frame's edge (box ${JSON.stringify(box)}, ${(edge * 100).toFixed(1)}% from the side, limit ${EDGE_MIN * 100}%)`);
  // Acceptance (P4-055): the rat and the threat or the path ahead. The man counts first; `needThreat` stations must show him.
  if (st.threat > 0 && !(threatSeen >= 1) && (st.needThreat || !pathIn)) problems.push(`${st.name}: neither the man ${st.threat} m out (${threatSeen} of 4 heights) nor the way out is seen from the hide view`);
  if (st.threat === 0 && exitIn === false && !pathIn) problems.push(`${st.name}: the way out is not in the hide view`);
  // Leave the spot again (the stick out), so the next station starts from the floor.
  await run(0.8, 'leave', () => move(out.dir[0], out.dir[1]));
  clearInput();
  if (st.say) D.ui('say', { stop: true });
  if (spawned) D.region('aiRemove', { id });
  return rec;
}

try {
  D.timeScale(1);
  D.region('peekHudOff', { on: camHudOff });
  for (const st of cfg.stations) {
    if (cfg.only && !cfg.only.includes(st.name)) continue;
    await ensureRegion(st);
    const rec = st.hide ? await hideStation(st) : await walkStation(st);
    result[st.name] = rec;
    log.push(`${st.name}: ${JSON.stringify(rec)}`);
  }
  return { ok: problems.length === 0, reason: problems.join('; '), log, result };
} catch (e) {
  return { ok: false, reason: `${String(e && e.message ? e.message : e)} | ${problems.join('; ')}`, log, result };
} finally {
  clearInput();
  D.region('peekHudOff', { on: false });
  document.getElementById('camhudoff-style')?.remove();
  D.ui('demoObjective', {});
}
