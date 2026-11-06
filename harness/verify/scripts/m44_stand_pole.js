// P6-054 the monitor stand's post under its shelf, step by step (page side: the body of an async function; lockstep).
// Staging: the staff are taken out, the rat is placed on the bundle where route C comes through the wall; from there the same input as
// the bot (sneak along, sneak held, the stick west to take the post, the opposite stick down it). Five passes: the bot's own camera,
// straight behind and high, from the south and from the north (a player who looked round first), and down on the stick alone.
// Every frame (a sim slice, in lockstep) from the grab to the floor:
//   - the lens is 0.25 m or more from Haru's feet point and from each of his head, back and hips (`ratPoints`), all four inside the
//     frame (a cut's own first frame is judged like any other);
//   - the camera is not inside anything; it moves at most 0.5 m in a step, but for the swing's cut (`cameraInfo.poleCuts`).
// Stills: m44_pole_<pass>_<n> every 4 frames of the first pass and at the worst frame of each.
// FAILS on any bad frame, or when the rat never reaches the floor.
// Negative control NEZUMI_QUERY=poleneg=1: `region('poleCutOff')`, the swing orbits into the shelf: the check must FAIL.
const D = window.__nezumi.debug;
const S = window.__sim;
const NEG = /[?&]poleneg=1/.test(location.search);
const P = Math.PI;
const log = [];
window.__scriptLog = log;
const HUG = 0.25;
const r3 = (n) => +n.toFixed(3);
const problems = [];
const M = () => D.mission('state');
await S.until('the mission to run', () => M()?.status === 'running' && D.state().player, 30);
for (const g of D.region('aiState') || []) if (g && g.id) D.region('aiRemove', { id: g.id });
D.region('aiCones', { on: false });
if (NEG) D.region('poleCutOff', { on: true });
const PASSES = [
  { name: 'bot', camYaw: -1.04, pitch: 0.12, sneak: true, stills: true },
  { name: 'behind', camYaw: -P / 2, pitch: 0.35, sneak: true },
  { name: 'south', camYaw: 0.5, pitch: 0.2, sneak: true },
  { name: 'north', camYaw: 2.6, pitch: 0.2, sneak: true },
  { name: 'stick', camYaw: -1.04, pitch: 0.12, sneak: false },
];
const stickFor = (dx, dz) => {
  // A world direction to the camera relative stick (as `moveAxis`): forward is the view direction (sin y, cos y).
  const y = D.region('cameraYaw');
  const fx = Math.sin(y);
  const fz = Math.cos(y);
  const l = Math.hypot(dx, dz) || 1;
  return [(dx * -fz + dz * fx) / l, (dx * fx + dz * fz) / l];
};
const results = {};
const stills = [];
for (const pass of PASSES) {
  D.mission('skipDialogue');
  D.region('cameraPlace', { feet: [15.1, 1.58, 10.55], yaw: -P / 2, camYaw: pass.camYaw, pitch: pass.pitch });
  await S.frames(10);
  D.input('sneak', true);
  // Sneak along the bundle onto the shelf, to the bot's stand at its west lip.
  await S.until(`the shelf's lip (${pass.name})`, () => {
    const p = D.state().player.pos;
    D.input('move', stickFor(14.56 - p[0], 10.55 - p[2]));
    return p[0] < 14.58;
  }, 15);
  D.input('move', [0, 0]);
  D.input('sneak', pass.sneak);
  await S.frames(4);
  let grab = [0, 1];
  let on = false;
  let frame = 0;
  let worst = { dist: 9 };
  let last = null;
  let cuts = D.region('cameraInfo').poleCuts;
  const cuts0 = cuts;
  let shot = 0;
  for (let i = 0; i < 2400; i++) {
    if (D.state().player.mode === 'climb') on = true;
    if (on) D.input('move', [-grab[0], -grab[1]]);
    else {
      grab = stickFor(-1, 0);
      D.input('move', grab);
    }
    await S.frames(1);
    const st = D.state().player;
    if (on && st.mode === 'ground' && st.grounded) break;
    if (!on) continue;
    const pts = D.region('ratPoints');
    const all = [[st.pos[0], st.pos[1] + 0.06, st.pos[2]], pts.head, pts.back, pts.hips];
    const sc = D.region('screenOf', { points: all });
    const H = sc.h;
    const near = Math.min(...sc.pts.map((q) => q.dist));
    const out = sc.pts.findIndex((q) => !q.on || q.y < H * 0.02 || q.y > H * 0.98);
    const ci = D.region('cameraInfo');
    frame++;
    if (near < worst.dist) worst = { dist: near, at: st.pos.map(r3), cam: ci.pos.map(r3), frame };
    const tag = `${pass.name} f${frame} y ${r3(st.pos[1])}`;
    if (near < HUG) problems.push(`${tag}: the lens ${near} m from him (cam ${ci.pos.map(r3)}, arm ${r3(ci.length)})`);
    if (out >= 0) problems.push(`${tag}: ${['feet', 'head', 'back', 'hips'][out]} out of the lens`);
    if (ci.inside) problems.push(`${tag}: the camera is inside something at ${ci.pos.map(r3)}`);
    if (last) {
      const jump = Math.hypot(ci.pos[0] - last[0], ci.pos[1] - last[1], ci.pos[2] - last[2]);
      if (jump > 0.5 && ci.poleCuts === cuts) problems.push(`${tag}: the camera jumped ${r3(jump)} m`);
    }
    last = ci.pos;
    if (ci.poleCuts !== cuts) log.push(`${tag}: a cut, cam ${ci.pos.map(r3)} yaw ${r3(ci.yaw)} arm ${r3(ci.length)}`);
    cuts = ci.poleCuts;
    if (pass.stills && frame % 4 === 1 && shot < 24) {
      const name = `m44_pole_${String(shot).padStart(2, '0')}`;
      shot++;
      stills.push(name);
      await S.shot(name);
    }
  }
  D.input('move', [0, 0]);
  D.input('sneak', false);
  const end = D.state().player;
  results[pass.name] = { frames: frame, nearest: worst.dist, at: worst.at, cuts: cuts - cuts0 };
  log.push(`${pass.name}: ${frame} frames, end ${JSON.stringify(end.pos.map(r3))} ${end.mode}, nearest ${worst.dist} m at ${worst.at}, ${cuts - cuts0} cuts`);
  if (!on || end.pos[1] > 0.1) problems.push(`${pass.name}: the rat did not reach the floor (${JSON.stringify(end.pos.map(r3))} ${end.mode})`);
  if (frame < 30) problems.push(`${pass.name}: only ${frame} frames on the post`);
}
if (NEG) D.region('poleCutOff', { on: false });
for (const p of problems.slice(0, 12)) log.push(p);
const summary = { results, problems: problems.length, sheets: [{ name: 'sheet_m44_pole', title: 'The monitor stand post, every 4th frame of the bot\'s climb down', subtitle: `${JSON.stringify(results.bot)}`, rows: Array.from({ length: Math.ceil(stills.length / 6) }, (_, k) => ({ label: '', shots: stills.slice(k * 6, k * 6 + 6) })) }] };
if (problems.length) return { ok: false, reason: `${NEG ? '(negative control) ' : ''}${problems.length} bad frames: ${problems.slice(0, 3).join('; ')}`, log, summary };
if (NEG) return { ok: false, reason: 'negative control: the swing into the shelf was not caught', log, summary };
return { ok: true, log, summary };
