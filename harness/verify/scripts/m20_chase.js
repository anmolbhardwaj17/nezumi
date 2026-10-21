// M20 "The Ambush" (P3-035) checks. Page-side: the body of an async function; the case comes from window.__m20.case (a
// scenario eval step). Rules (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input; the script
// reads state and events. No staging.
//   flee  the run at cp_ambush (by the staff door, the capsule in the mouth): into the staff corridor (the three grunts step
//         out, the capsule falls from his mouth), then straight back out through the staff door into the hall at a sprint,
//         never a dodge or an attack. The grab still comes (thief_grab, why fled): the thief darts to the capsule, takes it
//         and runs; the chase objective starts. Shots m20_flee_ambush, m20_flee_chase.
//   lost  the run at cp_chase (the thief ahead by the staff door): Haru stands still. The thief runs his loop and gets away
//         (thief:lost), Haru's "Where did he go?", the caught flow with the toast "Lost him", back at cp_chase on the chase
//         objective by its anchor, the thief there again. Shots m20_lost_far, m20_lost_back.
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__m20 || { case: 'flee' };
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const M = () => D.mission('state');
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r2 = (p) => p.map((n) => +n.toFixed(2));
const rivals = () => D.region('rivals') || { rats: [] };
const rat = (id) => rivals().rats.find((r) => r.id === id) || null;
const ctx = () => `rat ${JSON.stringify(r2(pos()))} | ${M().status} ${M().objective?.id} | ${rivals().rats.map((r) => `${r.id} ${r.mode} ${r2(r.pos)}`).join('; ')}`;
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const fail = (reason, summary = {}) => ({ ok: false, reason, log, summary });
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const missionEvents = (t, type) => since(t, 'mission:event').filter((e) => e.data?.type === type);
const fadeNow = () => {
  const el = document.getElementById('fade-overlay');
  return el ? Number(getComputedStyle(el).opacity) || 0 : 0;
};

/** Stick toward a world direction (dx, dz) at `mag`, relative to the camera's move yaw. */
const stick = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag]);
};
const goto = async (pt, o = {}) => {
  const tol = o.tol ?? 0.15;
  const t0 = S.clock().t;
  for (;;) {
    const p = pos();
    if (flat(p, pt) <= tol) break;
    if (o.stop && o.stop()) break;
    if (S.clock().t - t0 > (o.timeout ?? 20)) throw new Error(`goto ${r2(pt)} timed out at ${r2(p)}`);
    stick(pt[0] - p[0], pt[2] - p[2], o.mag ?? 1);
    await S.frames(1);
  }
};

const fleeCase = async () => {
  const m0 = M();
  if (m0.id !== 'M20' || m0.checkpoint !== 'cp_ambush') return fail(`not M20 at cp_ambush: ${m0.id} ${m0.checkpoint}`);
  if (player().carrying !== 'm04_capsule_prop') return fail(`no capsule in the mouth at the start: ${player().carrying}`);
  const t0 = mark();
  // Every press of the run (there must be no dodge and no attack).
  const pressed = [];
  // Into the corridor: the ambush.
  await goto([14.9, 0, 5.65], { tol: 0.12, timeout: 12, stop: () => rivals().rats.some((r) => r.id.startsWith('dobu_grunt')) });
  D.input('move', [0, 0]);
  await until('the three grunts', () => rivals().rats.filter((r) => r.id.startsWith('dobu_grunt')).length === 3, 5);
  await S.waitSim(1.2);
  const dropped = player().carrying === null;
  note(`ambush: grunts ${rivals().rats.map((r) => `${r.id} ${r2(r.pos)}`).join(', ')}; capsule dropped ${dropped}`);
  if (!dropped) return fail('the capsule did not fall from his mouth at the ambush');
  await S.shot('m20_flee_ambush');
  // Run: back out the staff door into the hall, west along the middle aisle (a sprint; no dodge, no attack).
  D.input('sprint', true);
  await goto([13.4, 0, 5.5], { tol: 0.2, timeout: 10 });
  await goto([11.6, 0, 6.0], { tol: 0.25, timeout: 10 });
  D.input('sprint', false);
  D.input('move', [0, 0]);
  const grab = await until('the grab', () => missionEvents(t0, 'thief_grab')[0], 12);
  const why = grab.data.data?.why;
  note(`grab ${JSON.stringify(grab.data)}`);
  if (why !== 'fled') return fail(`the grab came for ${why}, not fled`);
  await until('the chase objective', () => M().objective?.id === 'm20_chase', 12);
  const th = rat('dobu_thief');
  for (const e of since(t0, 'player:combat')) pressed.push(e.data.act);
  note(`chase on: thief ${th?.mode} at ${th ? r2(th.pos) : '-'} (s ${th?.run?.s}); presses ${pressed.join(',') || 'none'}; grunts ${rivals().rats.filter((r) => r.id.startsWith('dobu_grunt')).map((r) => r.mode).join(',')}`);
  if (pressed.length) return fail(`a dodge or an attack was pressed: ${pressed.join(',')}`);
  if (!th || th.mode !== 'run') return fail('no thief on his run');
  // A look at him: face where he is and shoot.
  for (let k = 0; k < 40; k++) {
    const t = rat('dobu_thief');
    if (!t) break;
    const p = pos();
    if (flat(p, t.pos) < 0.25) break;
    stick(t.pos[0] - p[0], t.pos[2] - p[2], 0.25);
    await S.frames(1);
  }
  D.input('move', [0, 0]);
  await S.shot('m20_flee_chase');
  return { ok: true, log, summary: { grab: grab.data.data, thief: th ? { mode: th.mode, pos: th.pos } : null, objective: M().objective?.id } };
};

const lostCase = async () => {
  const m0 = M();
  if (m0.id !== 'M20' || m0.checkpoint !== 'cp_chase') return fail(`not M20 at cp_chase: ${m0.id} ${m0.checkpoint}`);
  if (m0.objective?.id !== 'm20_chase') return fail(`not on the chase objective: ${m0.objective?.id}`);
  const anchor = D.region('anchorPos', { name: 'm20_chase' });
  await until('the thief ahead', () => rat('dobu_thief')?.mode === 'run', 5);
  D.input('move', [0, 0]);
  const t0 = mark();
  const ts = S.clock().t;
  const lost = await until('thief:lost', () => since(t0, 'thief:lost')[0], 40);
  note(`thief:lost after ${(lost.t - ts).toFixed(2)} s standing still: ${JSON.stringify(lost.data)}`);
  await S.shot('m20_lost_far');
  const retry = await until('the caught flow', () => since(t0, 'retry')[0], 12);
  await until('back at the checkpoint', () => D.ui('state').retry.phase === 'idle' && M().status === 'running', 12);
  await S.waitSim(0.6);
  const toast = since(t0, 'hud:toast').map((e) => e.data);
  const lines = since(t0, 'dialogue:line').map((e) => e.data.line);
  const m1 = M();
  const p = pos();
  const back = { checkpoint: m1.checkpoint, objective: m1.objective?.id, at: r2(p), fromAnchor: +flat(p, anchor).toFixed(2), thief: rat('dobu_thief'), retry: retry.data, toast, lines };
  note(`after the restart: ${JSON.stringify({ ...back, thief: back.thief ? { mode: back.thief.mode, pos: back.thief.pos } : null })}`);
  if (!toast.some((t) => /Lost him/.test(JSON.stringify(t)))) return fail(`no "Lost him" toast: ${JSON.stringify(toast)}`, back);
  if (!lines.includes('M20_152')) return fail(`no "Where did he go?" line: ${lines.join(',')}`, back);
  if (m1.checkpoint !== 'cp_chase' || m1.objective?.id !== 'm20_chase') return fail(`not back at cp_chase on the chase: ${m1.checkpoint} ${m1.objective?.id}`, back);
  if (back.fromAnchor > 0.3) return fail(`not at the checkpoint anchor: ${back.fromAnchor} m off`, back);
  if (!back.thief || back.thief.mode !== 'run') return fail('the thief is not there again after the restart', back);
  await until('the black overlay clear', () => fadeNow() <= 0.01, 5, { paused: true, wallMs: 8000 });
  await S.shot('m20_lost_back');
  return { ok: true, log, summary: { ...back, thief: { mode: back.thief.mode, pos: back.thief.pos } }, metrics: { lostAfter: +(lost.t - ts).toFixed(2) } };
};

try {
  return C.case === 'lost' ? await lostCase() : await fleeCase();
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
