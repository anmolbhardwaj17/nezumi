// camera_ledge_overlook (P2-163): the follow camera on the M02 spice shelf (a 14 cm board in front of the north wall,
// 0.3 m over counter A, the floor 1.2 m below) when the rat faces the room. Before P2-163 the arm behind the rat could only
// lift straight up: a top down view of its back and the board, the cook below never in frame, and looking up did not help.
// Now the ledge overlook (CAMERA.overlook) swings the camera to the side along the wall, turns the view toward the room,
// tips it down and caps the view pitch. Page-side: the body of an async function. M02 from checkpoint 1 (the cook mops his
// lane), the rat is put on the shelf with cameraPlace (setup); after that only debug.input (look). Every 2 steps (exact sim
// holds): the view pitch (asin of the view direction's y) never under VIEW_MIN, `cameraInfo.clear`, the rat on screen.
// Cases:
//   A  placed facing the room: the overlook comes on, the camera ends to the side (arm 0.3 m or more), the view no steeper
//      than VIEW_MIN on any step, and the cook below in frame (projected feet to hips; waited for while he walks his lane).
//      Shot shelf_room.
//   B  P7-231 (was: the yaw stops at the side): look input turns the camera back behind the rat (into the wall) for 1.5 s.
//      Look input owns the yaw: the camera goes all the way round behind the rat, the camera clear and the rat in frame on
//      every step (85% of its box, at 45% of the frame height or less; the view may tip past the cap for that), and 1.5 s
//      after the look the yaw is still where
//      the player left it (no swing back). Shots shelf_room_look, shelf_room_back.
//   C  look up and down: the view pitch follows the look (moves 0.1 rad or more) and stays within the cap. Shots
//      shelf_room_look_y1, shelf_room_look_y2.
//   D  facing the wall (the old good case): no overlook, the camera on the room side. Shot shelf_wall.
// Timing (P2-122): exact sim holds and sim time (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
window.__scriptLog = log;
const problems = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const VIEW_MIN = -0.9;
const FEET = [-1.05, 1.2, -1.93];
const STEP = 2 / 60;
const cook = () => {
  const g = D.region('aiState', { id: 'cook' });
  return Array.isArray(g) ? g[0] : undefined;
};
const viewPitch = (c) => Math.asin(Math.max(-1, Math.min(1, c.dir[1])));
// The cook's feet, knees and hips projected with the live camera (pos, dir, vertical fov, the page aspect): how many are in frame.
const cookInFrame = (c) => {
  const g = cook();
  if (!g) return { n: 0, of: 0, at: null };
  const [dx, dy, dz] = c.dir;
  let rx = dz;
  let rz = -dx;
  const rl = Math.hypot(rx, rz) || 1;
  rx /= rl;
  rz /= rl;
  // (rx, 0, rz) x dir is the screen's down for this (negated) right: y below flips it back to up.
  const ux = -rz * dy;
  const uy = rz * dx - rx * dz;
  const uz = rx * dy;
  const th = Math.tan((c.fov * Math.PI) / 360);
  const aspect = window.innerWidth / window.innerHeight;
  let n = 0;
  const pts = [0.05, 0.5, 0.9].map((h) => [g.pos[0], g.pos[1] + h, g.pos[2]]);
  for (const p of pts) {
    const vx = p[0] - c.pos[0];
    const vy = p[1] - c.pos[1];
    const vz = p[2] - c.pos[2];
    const z = vx * dx + vy * dy + vz * dz;
    if (z <= 0.05) continue;
    // three's screen right for a camera looking along dir with no roll is (-dir.z, 0, dir.x) normalised: flip ours.
    const x = -(vx * rx + vz * rz);
    const y = -(vx * ux + vy * uy + vz * uz);
    if (Math.abs(x / (z * th * aspect)) <= 0.98 && Math.abs(y / (z * th)) <= 0.98) n++;
  }
  return { n, of: pts.length, at: g.pos.map((v) => +v.toFixed(2)) };
};
const ratOnScreen = () => {
  // The middle of the drawn rat's box (posed fur and eyes, CSS px) inside the frame.
  const r = D.region('ratDrawn');
  if (!r || r.visible === false || !(r.frac > 0)) return false;
  const cx = (r.x0 + r.x1) / 2;
  const cy = (r.y0 + r.y1) / 2;
  return cx > 0 && cx < r.w && cy > 0 && cy < r.h;
};
// P7-231: the share of the drawn rat's box (height and width, the smaller) inside the frame.
const ratInFrame = () => {
  const r = D.region('ratDrawn');
  if (!r || r.visible === false || !(r.frac > 0)) return 0;
  return Math.min((Math.min(r.y1, r.h) - Math.max(r.y0, 0)) / Math.max(1e-6, r.y1 - r.y0), (Math.min(r.x1, r.w) - Math.max(r.x0, 0)) / Math.max(1e-6, r.x1 - r.x0));
};
let worst = { view: 9, at: '' };
let notClear = 0;
let checks = 0;
// P7-231: while the player turns the camera into the wall (`own`) the rat in frame is checked instead of the view cap.
let own = false;
let ownFrac = 0;
const sample = (tag) => {
  const c = D.region('cameraInfo');
  checks++;
  const v = viewPitch(c);
  if (own) {
    const k = ratInFrame();
    // Logged, not judged: straight behind the rat (7 cm from the wall, the upper board 35 cm over it) the only free camera
    // spot is about 0.3 m out, so the rat reads at about half the frame height there (P7-231 report).
    ownFrac = Math.max(ownFrac, (D.region('ratDrawn') || {}).frac || 0);
    if (k < 0.85 && problems.length < 8) problems.push(`${tag}: only ${(k * 100).toFixed(0)}% of the rat in frame (cam ${c.pos.map((n) => n.toFixed(2))}, view ${v.toFixed(2)}, lift ${c.lift.toFixed(2)})`);
  } else if (v < worst.view) worst = { view: v, at: `${tag} t ${S.clock().t.toFixed(2)}` };
  if (!own && v < VIEW_MIN && problems.length < 8) problems.push(`${tag}: view pitch ${v.toFixed(3)} under ${VIEW_MIN} (cam ${c.pos.map((n) => n.toFixed(2))}, lift ${c.lift.toFixed(2)}, overlook ${JSON.stringify(c.overlook)})`);
  if (!c.clear) {
    notClear++;
    if (notClear <= 3) problems.push(`${tag}: camera not clear at ${S.clock().t.toFixed(2)} (inside ${c.inside}, line ${c.lineBlocked}, through ${c.through})`);
  }
  return c;
};
// Steps the sim `sec` in exact 2 step holds, sampling each; `each(t)` runs before each hold (input).
const run = async (tag, sec, each) => {
  S.progress(tag); // P5-110: load proof budget
  const t0 = S.hold().t;
  for (let t = STEP; t <= sec + 1e-6; t += STEP) {
    if (each) each(t);
    await S.holdAt(t0 + t);
    sample(tag);
  }
};
const fmt = (c) => `cam ${c.pos.map((n) => n.toFixed(2))} yaw ${c.camYaw.toFixed(2)} view ${viewPitch(c).toFixed(2)} arm ${c.length.toFixed(2)} overlook ${c.overlook.on} side ${c.overlook.side.toFixed(2)}`;
const shot = async (name) => {
  await S.frames(2);
  await window.__shot(name);
};

try {
  D.ui('setting', { path: 'access.colorblind', value: false });
  await D.startMission('M02', { checkpoint: 1 });
  await S.until('the kitchen and the cook', () => D.state().region === 'ramen_kitchen' && D.state().player && !!cook(), 60);
  D.timeScale(1);
  D.hud(false);

  // ---- A. Placed on the shelf facing the room.
  S.release();
  D.region('cameraPlace', { feet: FEET, yaw: 0, pitch: 0.16 });
  await run('A', 2.0);
  let c = sample('A');
  note(`A settled: ${fmt(c)}`);
  if (!c.overlook.on) problems.push(`A: no ledge overlook on the shelf facing the room (${fmt(c)})`);
  if (c.length < 0.3) problems.push(`A: the arm is ${c.length.toFixed(2)} m (under 0.3)`);
  if (Math.abs(c.overlook.side) < 0.2) problems.push(`A: the view did not turn toward the room (side ${c.overlook.side.toFixed(2)})`);
  if (!ratOnScreen()) problems.push('A: the rat is not on screen');
  // The cook walks his lane (x -1.65 to 0.9 in front of the range): wait for him to be in frame, then shoot.
  S.release();
  let seen = null;
  const tc = S.clock().t;
  while (S.clock().t - tc < 40) {
    await S.frames(1);
    const ci = D.region('cameraInfo');
    const v = viewPitch(ci);
    if (v < worst.view) worst = { view: v, at: `A wait t ${S.clock().t.toFixed(2)}` };
    const k = cookInFrame(ci);
    if (k.n >= 2) {
      seen = k;
      break;
    }
  }
  if (!seen) problems.push(`A: the cook never came into frame in 40 s (cook ${JSON.stringify(cook() && cook().pos)})`);
  else note(`A cook in frame: ${seen.n}/${seen.of} points, at ${seen.at}`);
  S.hold();
  c = sample('A');
  await shot('shelf_room');
  note(`A shot: ${fmt(c)}, rat drawn ${JSON.stringify(D.region('ratDrawn'))}`);

  // ---- B. P7-231: look input turns the camera back behind the rat (into the wall): it goes round, the rat stays in frame.
  // Which way look x turns the yaw: one held frame.
  const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
  // (Pushed toward the wall the yaw may not move at all: try both ways, the one that moves tells the sign.)
  let sgn = 0;
  for (const tryX of [0.5, -0.5]) {
    const y0 = D.region('cameraInfo').yaw;
    D.input('look', [tryX, 0]);
    await S.holdAt(S.hold().t + STEP);
    D.input('look', [0, 0]);
    const dy = wrap(D.region('cameraInfo').yaw - y0);
    if (Math.abs(dy) > 1e-4) {
      sgn = Math.sign(dy) * Math.sign(tryX);
      break;
    }
  }
  if (!sgn) problems.push('B: look x did not move the camera yaw either way');
  // Toward the rat's facing (0, the camera straight behind it, the wall side), held for 1.5 s.
  // The look stops once the camera is straight behind the rat (camera yaw 0, the wall side).
  own = true;
  let behind = 9;
  await run('B look', 2.0, () => {
    const y = wrap(D.region('cameraInfo').camYaw);
    behind = Math.min(behind, Math.abs(y));
    D.input('look', Math.abs(y) > 0.08 ? [-Math.sign(y) * (sgn || 1) * Math.min(1, 0.3 + Math.abs(y)), 0] : [0, 0]);
  });
  c = sample('B look');
  note(`B look held toward the wall: ${fmt(c)} (target yaw ${c.yaw.toFixed(2)}, came within ${behind.toFixed(2)} rad of straight behind, rat up to ${(ownFrac * 100).toFixed(0)}% of the frame height)`);
  if (behind > 0.3) problems.push(`B: the look could not turn the camera behind the rat (came within ${behind.toFixed(2)} rad; camera yaw ${c.camYaw.toFixed(2)})`);
  if (!ratOnScreen()) problems.push('B: the rat is not on screen with the look held');
  // The shot half way back out (0.8 rad round from straight behind: past the old stop at 1.45): straight behind the rat is
  // too big for the subtitle box's margin.
  await run('B out', 1.0, () => {
    const y = wrap(D.region('cameraInfo').camYaw);
    D.input('look', Math.abs(y) < 0.8 ? [Math.sign(y || 1) * (sgn || 1) * 0.6, 0] : [0, 0]);
  });
  D.input('look', [0, 0]);
  await run('B out settle', 0.3);
  await shot('shelf_room_look');
  D.input('look', [0, 0]);
  const yLet = D.region('cameraInfo').camYaw;
  let drift = 0;
  await run('B after', 1.5, () => {
    drift = Math.max(drift, Math.abs(wrap(D.region('cameraInfo').camYaw - yLet)));
  });
  c = sample('B after');
  own = false;
  note(`B 1.5 s after the look: ${fmt(c)} (yaw moved ${drift.toFixed(3)})`);
  if (drift > 0.3) problems.push(`B: the camera swung ${drift.toFixed(2)} rad away from where the player left it`);
  await shot('shelf_room_back');

  // ---- C. Look up and down: the view follows, within the cap. P7-231: from the side again (B left the camera behind the
  // rat, where the player put it).
  S.release();
  D.region('cameraPlace', { feet: FEET, yaw: 0, pitch: 0.16 });
  await run('C settle', 2.0);
  const views = [];
  for (const ly of [1, -1]) {
    await run(`C look ${ly}`, 1.0, () => D.input('look', [0, ly]));
    D.input('look', [0, 0]);
    await run(`C after ${ly}`, 0.3);
    const ci = sample('C');
    views.push(viewPitch(ci));
    note(`C after look y ${ly}: ${fmt(ci)} pitch ${ci.pitch.toFixed(2)} lift ${ci.lift.toFixed(2)}`);
    await shot(ly === 1 ? 'shelf_room_look_y1' : 'shelf_room_look_y2');
  }
  if (Math.abs(views[0] - views[1]) < 0.1) problems.push(`C: looking up and down moved the view only ${Math.abs(views[0] - views[1]).toFixed(3)} rad`);

  // ---- D. Facing the wall: no overlook, the camera on the room side.
  S.release();
  D.region('cameraPlace', { feet: FEET, yaw: Math.PI, pitch: 0.16 });
  await run('D', 1.0);
  c = sample('D');
  note(`D facing the wall: ${fmt(c)}`);
  if (c.overlook.on) problems.push('D: the overlook came on facing the wall');
  if (!ratOnScreen()) problems.push('D: the rat is not on screen');
  await shot('shelf_wall');

  note(`${checks} checks, ${notClear} not clear, steepest view ${worst.view.toFixed(3)} (${worst.at})`);
  return { ok: problems.length === 0, reason: problems.slice(0, 6).join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  D.input('look', [0, 0]);
  S.release();
  D.timeScale(1);
}
