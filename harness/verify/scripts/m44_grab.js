// P6-022 M44 "Cages": the line's count and its fail, the optional (page side: the body of an async function; lockstep).
//   1. From cp_line the squeak calls all eight. A real staff grab: a hazmat man staged in the aisle with his eyes on the line (staging:
//      aiSpawn, aiStage; Haru walks off) sees a rat, goes to it and takes it: escort:grabbed, the count 7 of 8 on the HUD, no fail.
//   2. Three more taken (`region('prisoners', {op: 'grab'})`, the same bus event): at 5 left Ginko's warning (`escort_low`), the run goes
//      on at 4 left. The fifth: `prisoners_lost`, the fail with reason prisoners_lost, the toast, back at cp_line with all eight.
//   3. The optional, two runs from cp_harbor with the real bot (the walk to the warehouse floor, the scene, the results): 7 out (one taken
//      on the way, the same staging), false; 8 out, true. Saves quoted.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const summary = {};
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log, summary });
const M = () => D.mission('state');
const ui = () => D.ui('state');
const line = () => D.region('prisoners');
const r2 = (p) => p.map((n) => +n.toFixed(2));
const ctx = () => `rat ${JSON.stringify(r2(pos()))} | line ${JSON.stringify(line()?.counts)} | ${M().status} ${M().objective?.id} | men ${JSON.stringify((D.region('aiState') || []).map((g) => [g.id, g.state, r2(g.pos)]))}`;
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const camYaw = () => D.region('cameraYaw');
const steer = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz) || 1;
  const yaw = camYaw();
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag]);
};
const walk = async (x, z, tol = 0.15) => {
  for (let i = 0; i < 6000; i++) {
    const p = pos();
    if (Math.hypot(x - p[0], z - p[2]) <= tol) break;
    steer(x - p[0], z - p[2]);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
};
const squeak = async () => {
  await until('the squeak ready', () => (player().squeakCooldown ?? 0) <= 0, 6);
  D.input('squeak', true);
  await S.frames(3);
  D.input('squeak', false);
};

try {
  D.timeScale(2);
  D.ui('setting', { path: 'access.subtitles', value: false });
  const m0 = M();
  if (m0.id !== 'M44' || m0.checkpoint !== 'cp_line') return fail(`not M44 at cp_line: ${m0.id} ${m0.checkpoint}`);
  await until('all eight in the aisle', () => line()?.pups?.length === 8, 6);
  await squeak();
  await until('all eight called', () => line().counts.line === 8, 10);
  await S.shot('m44_grab_line');
  const t0 = S.clock().t;
  const since = () => D.events().filter((e) => e.t >= t0 - 0.05);
  const missionEv = (type) => since().filter((e) => e.type === 'mission:event' && e.data?.type === type);

  // 1. A real grab. The rat first called sits with the line by the belt's head; the man stands 1.6 m from them, looking at them.
  await walk(17.0, 8.6);
  await S.waitSim(2.2);
  const rat = line().pups.reduce((a, b) => (b.pos[0] > a.pos[0] ? b : a));
  const g = { id: 'm44_grabber', archetype: 'kujo_staff', at: 'staff_north_m', route: [{ anchor: 'staff_north_m', wait: 9999, look: false }] };
  if (!D.region('aiSpawn', { spec: g })) return fail('no staged man');
  const yaw = Math.atan2(rat.pos[0] - (rat.pos[0] + 1.3), 0.0001);
  D.region('aiStage', { id: g.id, at: [rat.pos[0] + 1.3, 0, rat.pos[2]], yaw });
  // Haru out of his eyes, behind the rack's end.
  await walk(16.7, 6.0);
  const grab = await until('a staff grab', () => since().find((e) => e.type === 'escort:grabbed'), 60);
  note(`staff grab ${JSON.stringify(grab.data)}`);
  summary.staffGrab = grab.data;
  await until('the count', () => missionEv('line_count').length === 1, 3);
  await S.waitSim(0.3);
  const hud = ui().hud.prisoners;
  note(`after one: ${JSON.stringify(line().counts)} hud ${JSON.stringify(hud)}; line_count ${JSON.stringify(missionEv('line_count')[0].data)}`);
  if (line().counts.lost !== 1) return fail(`one grab: ${JSON.stringify(line().counts)}`);
  if (!hud || !/7 of 8/.test(String(hud.text ?? JSON.stringify(hud)))) note(`hud text ${JSON.stringify(hud)}`);
  await S.shot('m44_grab_seven');
  D.region('aiRemove', { id: g.id });

  // 2. Down to the fail.
  const left = () => line().pups.filter((p) => p.state !== 'lost').map((p) => p.id);
  for (let i = 2; i <= 4; i++) {
    D.region('prisoners', { op: 'grab', id: left()[0] });
    await until(`grab ${i} counted`, () => missionEv('line_count').length === i, 3);
  }
  await S.waitSim(0.4);
  if (M().status !== 'running' || since().some((e) => e.type === 'retry')) return fail(`four lost must not fail: ${M().status} ${JSON.stringify(since().filter((e) => e.type === 'retry' || (e.type === 'mission:event' && /fail|lost|count/.test(String(e.data?.type)))).map((e) => [e.t, e.data]))}`);
  if (missionEv('escort_low').length !== 1) return fail(`no escort_low at 5 left: ${JSON.stringify(missionEv('line_count').map((e) => e.data))}`);
  note(`four lost: ${JSON.stringify(line().counts)}; escort_low ${JSON.stringify(missionEv('escort_low')[0].data)}`);
  D.region('prisoners', { op: 'grab', id: left()[0] });
  const retry = await until('the run to fail', () => since().find((e) => e.type === 'retry'), 8);
  const lost = since().find((e) => e.type === 'prisoners_lost') ?? missionEv('prisoners_lost')[0];
  const toast = await until('the toast', () => since().find((e) => e.type === 'hud:toast' && /prisoners/i.test(String(e.data?.text))), 6);
  note(`retry ${JSON.stringify(retry.data)}; prisoners_lost ${JSON.stringify(lost?.data ?? null)}; toast ${JSON.stringify(toast.data)}`);
  summary.fail = { reason: retry.data.reason, text: toast.data?.text };
  if (retry.data.reason !== 'prisoners_lost') return fail(`the run failed with reason ${retry.data.reason}`);
  if (!lost) return fail('no prisoners_lost event before the retry');
  await until('back at cp_line', () => M().status === 'running' && M().checkpoint === 'cp_line' && line()?.pups?.length === 8 && line().counts.lost === 0, 30, { wallMs: 90000 });
  await S.waitSim(1.2);
  await S.shot('m44_grab_back');
  note(`back: ${ctx()}`);

  // 3. The optional, 8 out and 7 out.
  const toFloor = async (take) => {
    await D.startMission('M44', { checkpoint: 3 });
    await until('at the harbor gate', () => D.state().region === 'harbor' && player()?.grounded === true && M().objective?.id === 'm44_floor', 12, { wallMs: 60000 });
    const run = D.autopilot('M44', { timeScale: 2, timeoutMs: 200000, resumeAt: 'the yard' });
    if (take) {
      await until('the line out of the culvert', () => line()?.pups?.length === 8, 30, { wallMs: 60000 });
      D.region('prisoners', { op: 'grab', id: 'prisoner_2' });
    }
    const res = await run;
    const sv = D.mission('save').missions?.M44 ?? null;
    return { bot: { ok: res.ok, reason: res.reason }, results: ui().results ?? ui().screen?.results ?? null, optionalDone: sv?.optionalDone ?? null, completed: sv?.completed ?? null, status: M().status, left: line()?.counts ?? null };
  };
  // Seven first: the save keeps a best run's optional, so the true run goes second.
  const seven = await toFloor(true);
  note(`7 out: ${JSON.stringify(seven)}`);
  const eight = await toFloor(false);
  note(`8 out: ${JSON.stringify(eight)}`);
  summary.seven = seven;
  summary.eight = eight;
  if (!eight.bot.ok || !seven.bot.ok) return fail(`bot: ${JSON.stringify([eight.bot, seven.bot])}`);
  if (seven.optionalDone?.includes('all_out')) return fail(`7 out: the optional is done: ${JSON.stringify(seven)}`);
  if (!eight.optionalDone?.includes('all_out')) return fail(`8 out: the optional is not done: ${JSON.stringify(eight)}`);
  return { ok: true, log, summary };
} catch (e) {
  D.input('move', [0, 0]);
  return fail(String(e && e.message ? e.message : e));
}
