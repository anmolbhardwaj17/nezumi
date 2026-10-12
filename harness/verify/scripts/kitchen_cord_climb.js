// P2-117: the kitchen power strip cord (cord_counter) climbed up and back down with real input only. Page-side: the body of
// an async function. Rules (VERIFY.md autopilot): it drives the rat ONLY through window.__nezumi.debug.input and reads
// state; the cameras for the frames are set while the sim is held and handed back before the sim runs on.
//   1 walk from the drain to the foot of the cord (a_cord), face it, push in: the climb starts;
//   2 hold up: 6 frames (seq_cord_climb_up_<view>_<n>, side and three_quarter) while the rat climbs to about 0.75 m;
//   3 hold down: 6 frames (seq_cord_climb_down_<view>_<n>) while it climbs back down to the floor.
// Probes on every render frame while climbing up: the skull above the hips (min head - hips height, FAILS at or under 2 cm;
// the same on the way down while 15 cm or more up: the rat backs down head up, never hangs head down),
// the body centred on the cord (sideways offset of the feet, FAILS over 5 mm once settled) and the tail hanging down
// (the tail tip under the hips, FAILS above them).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const CORD_X = -1.1;
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const now = () => S.clock().t;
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
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const turnTo = async (target) => {
  if (lookSign === 0) {
    const y0 = camYaw();
    D.input('look', [1, 0]);
    await S.frames(8);
    D.input('look', [0, 0]);
    await S.frames(6);
    lookSign = Math.sign(wrap(camYaw() - y0)) || 1;
  }
  for (let i = 0; i < 400; i++) {
    const diff = wrap(target - camYaw());
    if (Math.abs(diff) < 0.06) break;
    D.input('look', [lookSign * Math.max(-2.5, Math.min(2.5, diff * 3)), 0]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(8);
};
const stop = () => D.input('move', [0, 0]);
const until = (what, fn, simSec = 24) => S.until(what, fn, simSec, { ctx: () => `pos ${JSON.stringify(pos().map((n) => +n.toFixed(3)))}, mode ${player().mode}` });
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  const t0 = now();
  for (;;) {
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    const d = Math.hypot(dx, dz);
    if (d <= tol) break;
    if (now() - t0 > (o.timeout ?? 40)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(p.map((n) => +n.toFixed(3)))} mode ${player().mode}`);
    D.input('sneak', d < 0.2);
    move(dx, dz);
    await S.frames(1);
  }
  stop();
  D.input('sneak', false);
  await S.waitSim(o.settle ?? 0.24);
};
const anchor = (name) => D.region('anchorPos', { name });

/** Both review views of the held step: side (from the east, square to the climb) and the rear three quarter. */
async function frameShots(prefix, n) {
  const paused = await S.holdNow();
  const cam = D.region('cameraInfo');
  try {
    const pts = D.region('ratPoints');
    const r3 = (v) => v.map((x) => +x.toFixed(3));
    note(`${prefix} ${n}: feet ${r3(pos())} head ${r3(pts.head)} hips ${r3(pts.hips)} back ${r3(pts.back)} tail tip ${r3(D.region('ratPose').tailTip)}`);
    // Aim at the middle of the body (between the skull and the hips).
    const tgt = [0, 1, 2].map((i) => (pts.head[i] + pts.hips[i]) / 2);
    const views = {
      side: { pos: [tgt[0] + 0.34, tgt[1] + 0.03, tgt[2] + 0.1], target: tgt },
      three_quarter: { pos: [tgt[0] + 0.22, tgt[1] + 0.1, tgt[2] + 0.3], target: tgt },
    };
    for (const [view, pose] of Object.entries(views)) {
      D.setCamera(pose);
      await S.frames(2);
      await window.__shot(`seq_${prefix}_${view}_${n}`);
    }
  } finally {
    // Hand the camera back to the follow rig where it was (the climb camera stands still).
    D.region('cameraPlace', { yaw: cam && typeof cam.yaw === 'number' ? cam.yaw : camYaw(), pitch: cam && typeof cam.pitch === 'number' ? cam.pitch : undefined });
    if (paused) D.region('simHold', { release: true });
  }
}

const probe = { frames: 0, minHeadOverHips: Infinity, maxSide: 0, maxTailOverHips: -Infinity, minHeadOverHipsDown: Infinity };
function sample(up) {
  const p = player();
  if (p.mode !== 'climb') return;
  const pts = D.region('ratPoints');
  const dh = pts.head[1] - pts.hips[1];
  if (up) {
    probe.frames++;
    probe.minHeadOverHips = Math.min(probe.minHeadOverHips, dh);
    if (p.pos[1] > 0.12) probe.maxSide = Math.max(probe.maxSide, Math.abs(p.pos[0] - CORD_X));
  } else if (p.pos[1] > 0.15) probe.minHeadOverHipsDown = Math.min(probe.minHeadOverHipsDown, dh);
  // The tail hangs: its tip stays under the hips (on a climb more than 15 cm up, so the floor does not hold it up).
  if (p.pos[1] > 0.15) {
    const tip = D.region('ratPose').tailTip;
    if (Array.isArray(tip)) probe.maxTailOverHips = Math.max(probe.maxTailOverHips, tip[1] - pts.hips[1]);
  }
}

try {
  D.timeScale(SCALE);
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'ramen_kitchen') return fail('region is not ramen_kitchen');
  D.hud(false);
  const cord = anchor('a_cord');
  await goto(cord[0], cord[2], { tol: 0.03, timeout: 60 });
  await turnTo(Math.PI); // face counter A (north)
  await goto(cord[0], cord[2], { tol: 0.015 });
  move(0, -1);
  await until('climb start (cord)', () => player().mode === 'climb', 10);
  const tStart = now();
  note(`climb start at ${pos().map((n) => +n.toFixed(3))}`);

  // ---- Up: frames at 0.2 s and every 0.22 s of sim after the start (heights about 0.1 to 0.75 m at 0.55 m/s, P2-062).
  const upTimes = Array.from({ length: 6 }, (_, i) => tStart + 0.2 + i * 0.22);
  let k = 0;
  while (k < upTimes.length) {
    move(0, -1);
    sample(true);
    if (now() >= upTimes[k] - 1e-6) {
      await frameShots('cord_climb_up', k + 1);
      k++;
      continue;
    }
    if (player().mode !== 'climb') return fail(`left the climb while going up (mode ${player().mode})`);
    await S.frames(1);
  }
  note(`up frames done at h ${pos()[1].toFixed(3)}`);
  if (pos()[1] < 0.5) return fail(`only ${pos()[1].toFixed(3)} m up the cord after the up frames`);

  // ---- Down: release, then hold down; frames every 0.17 s from 0.1 s (0.7 m/s down, P2-062).
  stop();
  await S.frames(2);
  const tDown = now();
  const downTimes = Array.from({ length: 6 }, (_, i) => tDown + 0.1 + i * 0.17);
  k = 0;
  while (k < downTimes.length) {
    move(0, 1);
    sample(false);
    if (player().mode !== 'climb') break;
    if (now() >= downTimes[k] - 1e-6) {
      await frameShots('cord_climb_down', k + 1);
      k++;
      continue;
    }
    await S.frames(1);
  }
  if (k < 6) return fail(`left the climb after ${k} down frames (mode ${player().mode}, h ${pos()[1].toFixed(3)})`);
  await until('back on the floor', () => player().mode === 'ground' && player().grounded, 8);
  stop();
  await S.waitSim(0.3);
  note(`back on the floor at ${pos().map((n) => +n.toFixed(3))}`);

  const out = {
    upFrames: probe.frames,
    minHeadOverHips: +probe.minHeadOverHips.toFixed(4),
    minHeadOverHipsDown: +probe.minHeadOverHipsDown.toFixed(4),
    maxSideOffCord: +probe.maxSide.toFixed(4),
    maxTailTipOverHips: +probe.maxTailOverHips.toFixed(4),
  };
  note(`probe ${JSON.stringify(out)}`);
  if (probe.frames < 20) return fail(`only ${probe.frames} climbing up frames sampled`, out);
  if (!(probe.minHeadOverHips > 0.02)) return fail(`head not above the hips on every climbing up frame: min ${out.minHeadOverHips} m`, out);
  if (!(probe.minHeadOverHipsDown > 0.02)) return fail(`climbing down the head went under the hips (head down): min ${out.minHeadOverHipsDown} m`, out);
  if (probe.maxSide > 0.005) return fail(`the body is ${out.maxSideOffCord} m to the side of the cord`, out);
  if (probe.maxTailOverHips > 0) return fail(`the tail tip rose ${out.maxTailTipOverHips} m over the hips: the tail must hang down`, out);
  return { ok: true, log, ...out };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
  D.input('sneak', false);
  D.timeScale(1);
}
