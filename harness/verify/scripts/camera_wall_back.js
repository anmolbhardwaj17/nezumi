// camera_wall_back (P2-168): a rat standing still with its back to a wall on flat floor gets no straight-down view. Before
// P2-168 the ledge overlook (P2-163) only acted with a drop ahead and the wall hugging swing needed the rat to move, so a
// still rat facing away from a tall wall kept its camera behind it, pushed up the wall (arm cut, view -1.2 or steeper).
// Now the back to the wall state swings the camera to the side for a still rat too and caps the view pitch.
// Page-side: the body of an async function. Setup with loadRegion / startMission / cameraPlace; after that debug.input only.
// Every 2 steps (exact sim holds): the view pitch (asin of the view direction's y) never under VIEW_MIN, the rat on screen.
// Cases:
//   A  move_course, still, back to a wall: the west room wall, the 1.2 m jump wall, the 1.5 m single wall, the south west
//      corner. 3 s still (the side swing, the view within the cap), then look input turns the camera round behind the rat
//      (into the wall) and lets go. P7-231: look input owns the yaw: the camera turns all the way round behind the rat (no
//      stop), the rat stays in frame (85% of its box) on every step while looking and after (the view may tip past the cap
//      for that; its size is logged: a rat 4 to 7 cm from a tall wall seen from the wall side reads at about half the
//      frame height, the only free spots are 0.3 m up the wall), and
//      2.5 s later the camera is still where the player left it (no swing back), arm 0.3 m or more. Shots wallback_<name>.
//   B  M02 kitchen round the east end of the spice shelf: off the board's front and east under it into the corner by the
//      range's riser, east along counter A under the board, still in that nook with the back to the riser (a low ceiling
//      spot), still on the riser shelf facing west, and a hop from the board up onto the riser shelf. After LAND_GRACE s
//      the view is no steeper than VIEW_MIN and the arm 0.25 m or more at the end. Shot wallback_nook_back.
//   C  The spice shelf overlook (P2-163): look input raising the view lifts it 0.3 rad or more (the tilt yields first),
//      and holding the stick forward from the overlook turns the camera yaw at most YAW_RATE rad/s. Shot wallback_shelf_up.
//   D  The den to kitchen connector shelf (P2-171), west and east of the light, back to the north wall facing the cavity:
//      looking up raises the view 0.3 rad or more; from the west spot the grate overhead comes into frame. Shots
//      wallback_conn_up_west, wallback_conn_up_east.
// Timing (P2-122): exact sim holds and sim time (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
window.__scriptLog = log;
const problems = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const VIEW_MIN = -0.9;
const LAND_GRACE = 0.6;
const YAW_RATE = 2.6;
const STEP = 2 / 60;
const P = Math.PI;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const viewPitch = (c) => Math.asin(Math.max(-1, Math.min(1, c.dir[1])));
const player = () => D.state().player;
const fmt = (c) => `cam ${c.pos.map((n) => n.toFixed(2))} yaw ${c.camYaw.toFixed(2)} view ${viewPitch(c).toFixed(2)} arm ${c.length.toFixed(2)} lift ${c.lift.toFixed(2)} overlook ${JSON.stringify(c.overlook, (k, v) => (typeof v === 'number' ? +v.toFixed(2) : v))}`;
const ratOnScreen = () => {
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
// Steps the sim `sec` in exact 2 step holds; `each(t)` runs before each hold (input), `check(c, t)` after.
const run = async (sec, each, check) => {
  S.progress(`run ${sec} s`); // P5-110: load proof budget
  const t0 = S.hold().t;
  for (let t = STEP; t <= sec + 1e-6; t += STEP) {
    if (each) each(t);
    await S.holdAt(t0 + t);
    if (check) check(D.region('cameraInfo'), t);
  }
};
const shot = async (name) => {
  await S.frames(2);
  await window.__shot(name);
};
/** Stick for a world direction against the camera's move reference (what a player's stick does). */
const stickFor = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return [0, 0];
  const yaw = D.region('cameraYaw');
  return [(dx / len) * -Math.cos(yaw) + (dz / len) * Math.sin(yaw), (dx / len) * Math.sin(yaw) + (dz / len) * Math.cos(yaw)];
};
const grounded = () => S.until('the rat on the ground', () => player() && player().grounded, 10).catch(() => null);

try {
  D.ui('setting', { path: 'access.colorblind', value: false });

  // ---- A. Flat floor, still, back to a wall.
  await D.loadRegion('move_course', { time: 'night', weather: 'clear' });
  await grounded();
  D.timeScale(1);
  D.hud(false);
  // yaw = the rat's facing (the camera placed behind it, on the wall side).
  const POSES = [
    { name: 'west_wall', feet: [-8.36, 0, 4.0], yaw: P / 2 },
    { name: 'jump_wall', feet: [-5.2, 0, 0.87], yaw: P },
    { name: 'single_wall', feet: [0.6, 0, 4.32], yaw: P },
    { name: 'corner', feet: [-8.35, 0, -6.85], yaw: P / 4 },
  ];
  for (const pose of POSES) {
    S.release();
    D.region('cameraPlace', { feet: pose.feet, yaw: pose.yaw, pitch: 0.16 });
    let worst = 9;
    let worstAt = '';
    let first = null;
    await run(3.0, null, (c, t) => {
      const v = viewPitch(c);
      if (first === null) first = fmt(c);
      if (v < worst) {
        worst = v;
        worstAt = `t ${t.toFixed(2)} ${fmt(c)}`;
      }
    });
    const c = D.region('cameraInfo');
    const moved = Math.hypot(player().pos[0] - pose.feet[0], player().pos[2] - pose.feet[2]);
    note(`A ${pose.name}: first ${first}; end ${fmt(c)}; steepest ${worst.toFixed(3)} (${worstAt}); rat moved ${moved.toFixed(3)} m`);
    if (worst < VIEW_MIN) problems.push(`A ${pose.name}: view pitch ${worst.toFixed(3)} under ${VIEW_MIN} (${worstAt})`);
    if (c.length < 0.3) problems.push(`A ${pose.name}: the arm is ${c.length.toFixed(2)} m at the end (under 0.3)`);
    if (!ratOnScreen()) problems.push(`A ${pose.name}: the rat is not on screen`);
    await shot(`wallback_${pose.name}`);
    // The player turns the camera round behind the rat (into the wall), lets go: capped while looking, then back to the side.
    const wallYaw = () => wrap(D.region('cameraInfo').yaw - pose.yaw);
    let sgn = 0;
    for (const tryX of [0.5, -0.5]) {
      const y0 = wallYaw();
      D.input('look', [tryX, 0]);
      await S.holdAt(S.hold().t + STEP);
      D.input('look', [0, 0]);
      const dy = wrap(wallYaw() - y0);
      if (Math.abs(dy) > 1e-4) {
        sgn = Math.sign(dy) * Math.sign(tryX);
        break;
      }
    }
    let lookWorst = 9;
    let lookWorstAt = '';
    let reached = 9;
    let worstIn = 1;
    let worstInAt = '';
    let bigFrac = 0;
    let bigAt = '';
    const checkView = (c, t) => {
      const v = viewPitch(c);
      if (v < lookWorst) {
        lookWorst = v;
        lookWorstAt = `t ${t.toFixed(2)} ${fmt(c)}`;
      }
      const k = ratInFrame();
      if (k < worstIn) {
        worstIn = k;
        worstInAt = `t ${t.toFixed(2)} ${fmt(c)}`;
      }
      const f = (D.region('ratDrawn') || {}).frac || 0;
      if (f > bigFrac) {
        bigFrac = f;
        bigAt = `t ${t.toFixed(2)} ${fmt(c)}`;
      }
    };
    await run(
      3.0,
      () => {
        const d = wallYaw();
        reached = Math.min(reached, Math.abs(d));
        D.input('look', Math.abs(d) > 0.08 ? [-Math.sign(d) * sgn * Math.min(1, 0.3 + Math.abs(d)), 0] : [0, 0]);
      },
      checkView,
    );
    D.input('look', [0, 0]);
    const yLet = D.region('cameraInfo').camYaw;
    let drift = 0;
    await run(2.5, null, (c, t) => {
      checkView(c, t);
      drift = Math.max(drift, Math.abs(wrap(c.camYaw - yLet)));
    });
    const e = D.region('cameraInfo');
    note(`A ${pose.name} look into the wall: came within ${reached.toFixed(2)} rad of straight behind, steepest ${lookWorst.toFixed(3)} (${lookWorstAt}), least of the rat in frame ${worstIn.toFixed(2)} (${worstInAt}), largest ${bigFrac.toFixed(3)} (${bigAt}); 2.5 s after (yaw moved ${drift.toFixed(3)}): ${fmt(e)}`);
    if (reached > 0.3) problems.push(`A ${pose.name} look: the look could not turn the camera behind the rat (came within ${reached.toFixed(2)} rad)`);
    if (worstIn < 0.85) problems.push(`A ${pose.name} look: only ${(worstIn * 100).toFixed(0)}% of the rat in frame (${worstInAt})`);
    if (drift > 0.3) problems.push(`A ${pose.name} look: the camera swung ${drift.toFixed(2)} rad away from where the player left it (${fmt(e)})`);
    if (e.length < 0.3) problems.push(`A ${pose.name} look: the arm is ${e.length.toFixed(2)} m 2.5 s after the look`);
    if (!ratOnScreen()) problems.push(`A ${pose.name} look: the rat is not on screen 2.5 s after the look`);
  }

  // ---- B. M02: off the spice shelf's east end onto counter A, the corner nook.
  S.release();
  await D.startMission('M02', { checkpoint: 1 });
  await S.until('the kitchen', () => D.state().region === 'ramen_kitchen' && player() && player().grounded, 60);
  D.timeScale(1);
  D.hud(false);
  S.release();
  // Two ways in: (1) off the board's front onto counter A and east under the board into the corner by the range's riser;
  // (2) east along the board, a hop up onto the riser shelf (1.27 m) and on to x -0.15 under the hood.
  const WAYS = [
    { name: 'nook', feet: [-0.62, 1.2, -1.92], yaw: 1.0, goal: [-0.36, -1.95], first: [-0.5, -1.7], landed: (p) => p.pos[1] < 1.0 },
    { name: 'under', feet: [-0.95, 0.9, -1.93], yaw: P / 2, goal: [-0.34, -1.95], landed: () => true },
    { name: 'nook_back', feet: [-0.37, 0.9, -1.93], yaw: -P / 2, goal: [-0.37, -1.93], landed: () => true, shot: true },
    { name: 'riser_back', feet: [-0.2, 1.27, -1.93], yaw: -P / 2, goal: [-0.2, -1.93], landed: () => true },
    { name: 'riser', feet: [-0.75, 1.2, -1.93], yaw: P / 2, goal: [-0.15, -1.93], hop: -0.47, landed: (p) => p.pos[1] > 1.25 },
  ];
  for (const way of WAYS) {
    S.release();
    D.region('cameraPlace', { feet: way.feet, yaw: way.yaw, pitch: 0.16 });
    await run(0.4);
    let landedAt = null;
    let worst = 9;
    let worstAt = '';
    let minArm = 9;
    let hopped = !way.hop;
    let stopped = false;
    let stuck = 0;
    let lastP = null;
    const trace = [];
    await run(
      4.0,
      () => {
        const p = player().pos;
        const g = way.first && p[1] > 1.0 ? way.first : way.goal;
        const dx = g[0] - p[0];
        const dz = g[1] - p[2];
        if (lastP) stuck = Math.hypot(p[0] - lastP[0], p[2] - lastP[2]) < 0.002 ? stuck + 1 : 0;
        lastP = [p[0], p[2]];
        if (!stopped && g === way.goal && (Math.hypot(dx, dz) < 0.04 || stuck > 8)) stopped = true;
        const press = !hopped && p[0] > way.hop;
        if (press) hopped = true;
        D.input('jump', press);
        D.input('move', stopped ? [0, 0] : stickFor(dx, dz));
      },
      (c, t) => {
        const p = player();
        if (landedAt === null && hopped && p.grounded && way.landed(p)) landedAt = t;
        if (Math.round(t / STEP) % 3 === 0) trace.push(`${t.toFixed(2)} p ${p.pos.map((n) => n.toFixed(2))} view ${viewPitch(c).toFixed(2)} arm ${c.length.toFixed(2)} yaw ${c.camYaw.toFixed(2)} lift ${c.lift.toFixed(2)} ov ${c.overlook.on ? 1 : 0}${c.overlook.back ? 'b' : ''}`);
        if (landedAt !== null && t - landedAt >= LAND_GRACE) {
          const v = viewPitch(c);
          if (v < worst) {
            worst = v;
            worstAt = `t ${t.toFixed(2)} ${fmt(c)}`;
          }
          minArm = Math.min(minArm, c.length);
        }
      },
    );
    D.input('move', [0, 0]);
    D.input('jump', false);
    const c = D.region('cameraInfo');
    note(`B ${way.name} trace: ${trace.join(' | ')}`);
    note(`B ${way.name}: landed at ${landedAt}, feet ${player().pos.map((n) => n.toFixed(2))}, end ${fmt(c)}, steepest after the grace ${worst.toFixed(3)} (${worstAt}), min arm ${minArm.toFixed(2)}`);
    if (landedAt === null) problems.push(`B ${way.name}: the rat never got there (feet ${player().pos.map((n) => n.toFixed(2))})`);
    if (worst < VIEW_MIN) problems.push(`B ${way.name}: view pitch ${worst.toFixed(3)} under ${VIEW_MIN} (${worstAt})`);
    if (c.length < 0.25) problems.push(`B ${way.name}: the arm is ${c.length.toFixed(2)} m at the end`);
    if (!ratOnScreen()) problems.push(`B ${way.name}: the rat is not on screen`);
    if (way.shot) await shot(`wallback_${way.name}`);
  }

  // ---- C. The spice shelf overlook: look up raises the view; the stick forward turns the yaw smoothly.
  S.release();
  D.region('cameraPlace', { feet: [-1.05, 1.2, -1.93], yaw: 0, pitch: 0.16 });
  await run(2.0);
  {
    let c = D.region('cameraInfo');
    const v0 = viewPitch(c);
    note(`C overlook settled: ${fmt(c)}`);
    if (!c.overlook.on) problems.push(`C: no overlook on the spice shelf (${fmt(c)})`);
    // Look input y < 0 raises the view (mouse up).
    await run(1.0, () => D.input('look', [0, -1]));
    D.input('look', [0, 0]);
    await run(0.3);
    c = D.region('cameraInfo');
    const v1 = viewPitch(c);
    note(`C look up: ${fmt(c)} (view ${v0.toFixed(2)} -> ${v1.toFixed(2)})`);
    if (v1 - v0 < 0.3) problems.push(`C: looking up raised the view only ${(v1 - v0).toFixed(3)} rad in the overlook (${fmt(c)})`);
    await shot('wallback_shelf_up');
    // Stick forward (toward the room) from the overlook: the camera yaw must not whip round.
    S.release();
    D.region('cameraPlace', { feet: [-1.05, 1.2, -1.93], yaw: 0, pitch: 0.16 });
    await run(2.0);
    let last = D.region('cameraInfo').camYaw;
    let fastest = 0;
    let fastAt = '';
    const trace = [];
    await run(
      1.5,
      () => D.input('move', [0, 1]),
      (ci, t) => {
        const r = Math.abs(wrap(ci.camYaw - last)) / STEP;
        last = ci.camYaw;
        if (Math.round(t / STEP) % 3 === 0) trace.push(`${t.toFixed(2)} yaw ${ci.camYaw.toFixed(2)} y ${player().pos[1].toFixed(2)} view ${viewPitch(ci).toFixed(2)} on ${ci.overlook.on}`);
        if (r > fastest) {
          fastest = r;
          fastAt = `t ${t.toFixed(2)} ${fmt(ci)}`;
        }
      },
    );
    D.input('move', [0, 0]);
    note(`C stick forward trace: ${trace.join(' | ')}`);
    note(`C stick forward: fastest yaw turn ${fastest.toFixed(2)} rad/s (${fastAt})`);
    if (fastest > YAW_RATE) problems.push(`C: holding forward from the overlook turned the camera ${fastest.toFixed(2)} rad/s (over ${YAW_RATE}; ${fastAt})`);
  }

  // ---- D. The den to kitchen connector shelf: look up shows the grate.
  S.release();
  D.mission('resetSave');
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await S.until('the den', () => D.state().region === 'den' && player() && player().grounded, 12);
  D.region('connectorSeen', { id: 'conn_den_kitchen', seen: true });
  D.region('cameraPlace', { feet: D.region('anchorPos', { name: 'kitchen_pipe' }), yaw: P, pitch: 0.3 });
  await S.waitSim(0.3);
  D.region('travel', { via: 'kitchen_pipe', style: 'walk' });
  await S.until('the connector', () => D.state().region === 'conn_den_kitchen' && player() && player().grounded, 10);
  D.timeScale(1);
  D.hud(false);
  {
    // On the shelf west and east of the light (outside the exit zone), back to the north wall, facing the cavity (south).
    for (const [name, feet] of [['west', [2.45, 1.75, 2.98]], ['east', [3.25, 1.75, 2.98]]]) {
      S.release();
      D.region('cameraPlace', { feet, yaw: P, pitch: 0.16 });
      await run(2.0);
      let c = D.region('cameraInfo');
      const v0 = viewPitch(c);
      note(`D ${name} connector shelf settled: ${fmt(c)}, region ${D.state().region}`);
      await run(1.2, () => D.input('look', [0, -1]));
      D.input('look', [0, 0]);
      await run(0.3);
      c = D.region('cameraInfo');
      const v1 = viewPitch(c);
      // The grate: in the ceiling over the shelf (GRATE x 2.82, z 2.9, ceiling 2.15).
      const sees = D.region('cameraSees', { point: [2.82, 2.14, 2.9] });
      note(`D ${name} look up: ${fmt(c)} (view ${v0.toFixed(2)} -> ${v1.toFixed(2)}), grate ${JSON.stringify(sees)}`);
      if (v1 - v0 < 0.3) problems.push(`D ${name}: looking up raised the view only ${(v1 - v0).toFixed(3)} rad on the connector shelf (${fmt(c)})`);
      // West of the light the side camera looks back along the shelf past the grate: it must come into frame.
      if (name === 'west' && !(sees && sees.inView && !sees.blocked)) problems.push(`D west: the grate is not in frame after looking up (${JSON.stringify(sees)}, ${fmt(c)})`);
      await shot(`wallback_conn_up_${name}`);
    }
  }

  return { ok: problems.length === 0, reason: problems.slice(0, 6).join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
} finally {
  D.input('look', [0, 0]);
  D.input('move', [0, 0]);
  S.release();
  D.timeScale(1);
}
