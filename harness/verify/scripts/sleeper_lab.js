// Sleeping bathers (P4-015, GAME.md "Chapter 3 systems": Sleeping humans). Page-side: the body of an async function. Rules
// (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input (move, sneak, sprint); the script reads state,
// events, region('aiState'), region('sleepers') (read only, its snore probe too), region('anchorPos') and region('cameraYaw'). The
// camera is placed only for the stills (setCamera, then cameraPlace hands it back to the follow camera).
// Region stealth_lab_sleeper: a bather asleep on the changing room bench (north west, facing south); the attendant scrubbing the east
// lane (route work sweep).
//   0  the snores: region('sleepers', {probe}) at 0.8 m and 1.2 m from him (x0.6 inside 1 m, x1 outside); he is snoring.
//   A  sneak to the walk lane; a walk passing 0.6 m from him stirs him (ai:sleeper stir) and does not wake him (max wake under 1).
//   B  a sprint passing 1.8 m from him wakes him (ai:sleeper wake by a step; the step's distance quoted).
//   C  he sits up and looks round (6 s, the 4 m seated cone); the rat walks into the lamp pool in front of him: he shouts (ai:sleeper
//      shout, ai:state bather alert, a 4 m shout noise) and calls the attendant, who walks to the spot.
//   D  he dozes off after the look (ai:sleeper doze), snoring again.
// Stills: sleeper_lab_doze, sleeper_lab_awake, sleeper_lab_attendant.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const SCALE = 2;
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason) => ({ ok: false, reason, log });
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const ai = (id) => {
  const g = D.region('aiState', { id });
  return Array.isArray(g) ? g[0] : undefined;
};
const bather = () => ai('bather');
const attendant = () => ai('attendant');
const anchor = (name) => D.region('anchorPos', { name });
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const sleepEv = (t) => since(t, 'ai:sleeper').filter((e) => e.data.id === 'bather');
const quote = (e) => `@${e.t.toFixed(2)}s ai:sleeper ${e.data.phase}${e.data.by ? ` by ${e.data.by}` : ''}${e.data.dist !== undefined ? ` ${e.data.dist} m` : ''} wake ${e.data.wake}${e.data.called ? ` called ${e.data.called}` : ''}${e.data.at ? ` at ${JSON.stringify(e.data.at.map(r2))}` : ''}`;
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
  const b = bather();
  const a = attendant();
  return `rat ${JSON.stringify(pos().map(r2))}, bather ${b ? `${JSON.stringify(b.sleep)} meter ${b.meter}` : 'none'}, attendant ${a ? `${a.state} at ${JSON.stringify(a.pos)}` : 'none'}`;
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
    D.input('sprint', !!o.sprint && d > 0.15);
    const pullX = o.laneX === undefined ? 0 : Math.max(-0.4, Math.min(0.4, (o.laneX - p[0]) * 6));
    move(x - p[0] + pullX * d, z - p[2]);
    await S.frames(1);
  }
  if (!o.keep) {
    stop();
    D.input('sneak', false);
    D.input('sprint', false);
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

try {
  D.timeScale(SCALE);
  D.region('aiCones', { on: false });
  D.ui('setting', { path: 'access.subtitles', value: false });
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== 'stealth_lab_sleeper') return fail(`region is ${D.state().region}, not stealth_lab_sleeper`);
  const b0 = bather();
  if (!b0 || !b0.sleep) return fail('no sleeping bather in the lab');
  if (b0.sleep.phase !== 'asleep' || !b0.sleep.snoring) return fail(`the bather starts ${JSON.stringify(b0.sleep)}`);
  const bp = b0.pos;
  await until('the attendant scrubs', () => attendant() && attendant().work && attendant().work.kind === 'sweep', 10);

  // ---- 0: the snores (probe).
  const pIn = D.region('sleepers', { probe: [bp[0] + 0.8, 0, bp[2] - 0.1] }).probe;
  const pOut = D.region('sleepers', { probe: [bp[0] + 1.2, 0, bp[2] - 0.1] }).probe;
  const snap = D.region('sleepers');
  note(`snore probe: ${r3(flat(pIn.at, bp))} m from him x${pIn.factor}, ${r3(flat(pOut.at, bp))} m x${pOut.factor}; snorers ${JSON.stringify(snap.snorers)}`);
  if (Math.abs(pIn.factor - 0.6) > 1e-6 || pOut.factor !== 1) return fail(`snore masking ${pIn.factor} / ${pOut.factor}, not 0.6 inside 1 m and 1 outside`);
  // A walk step there: 1.40 m on tile; next to him (inside 1 m) it carries 0.84 m to every ear.
  note(`a walking step (1.40 m on tile) made 0.8 m from him carries ${r3(1.4 * pIn.factor)} m; 1.2 m from him ${r3(1.4 * pOut.factor)} m`);

  // ---- A: sneak round to the walk lane's north end, then walk past him at 0.6 m.
  const sn = anchor('stir_n');
  const ss = anchor('stir_s');
  await goto(-2.45, 0.2, { tol: 0.15, timeout: 30, sneak: true });
  await goto(ss[0], ss[2], { tol: 0.12, timeout: 30, sneak: true });
  await goto(sn[0], sn[2], { tol: 0.1, timeout: 40, sneak: true, laneX: sn[0] });
  await S.waitSim(0.6);
  const sA = sleepEv(0);
  if (sA.length > 0) return fail(`A: sneaking to the lane disturbed him: ${sA.map(quote)}`);
  await still('sleeper_lab_doze', { pos: [bp[0] + 1.25, 0.55, bp[2] - 1.35], target: [bp[0] + 0.05, 0.55, bp[2] - 0.05] });
  const eA = mark();
  let maxWake = 0;
  let closeA = 9;
  await goto(ss[0], ss[2], { tol: 0.1, timeout: 30, laneX: sn[0], watch: () => { maxWake = Math.max(maxWake, bather().sleep.wake); closeA = Math.min(closeA, flat(pos(), bp)); } });
  await S.waitSim(0.3);
  maxWake = Math.max(maxWake, bather().sleep.wake);
  const evA = sleepEv(eA);
  const stepsA = since(eA, 'noise:emit').filter((e) => e.data.source === 'player' && e.data.kind === 'step');
  for (const e of evA) note(quote(e));
  note(`A walk: closest ${closeA.toFixed(2)} m, ${stepsA.length} steps of ${stepsA.length ? stepsA[0].data.radius.toFixed(2) : '-'} m, max wake ${r3(maxWake)} (stir 0.45, wake 1), now ${JSON.stringify(bather().sleep)}`);
  if (closeA < 0.5 || closeA > 0.7) return fail(`A: the walk passed ${closeA.toFixed(2)} m from him, not about 0.6`);
  if (!evA.some((e) => e.data.phase === 'stir')) return fail('A: the walk at 0.6 m did not stir him');
  if (evA.some((e) => e.data.phase === 'wake') || bather().sleep.phase === 'awake') return fail('A: the walk at 0.6 m woke him');
  if (maxWake >= 1) return fail(`A: max wake ${maxWake}`);

  // ---- B: let him settle, then sprint past 1.8 m east of him.
  await until('he settles', () => bather().sleep.wake < 0.2, 20);
  const pn = anchor('sprint_n');
  const ps = anchor('sprint_s');
  await goto(ps[0], ps[2], { tol: 0.15, timeout: 30, sneak: true });
  await goto(pn[0], pn[2], { tol: 0.12, timeout: 30, sneak: true, laneX: pn[0] });
  await S.waitSim(0.5);
  if (bather().sleep.phase === 'awake') return fail(`B: he woke before the sprint (${why()})`);
  const eB = mark();
  let closeB = 9;
  let wokeAt = null;
  await goto(ps[0], ps[2], {
    tol: 0.12,
    timeout: 20,
    sprint: true,
    laneX: pn[0],
    keep: true,
    watch: () => {
      closeB = Math.min(closeB, flat(pos(), bp));
      if (!wokeAt && sleepEv(eB).some((e) => e.data.phase === 'wake')) wokeAt = pos().slice();
      return undefined;
    },
  });
  D.input('sprint', false);
  const wake = sleepEv(eB).find((e) => e.data.phase === 'wake');
  if (!wake) return fail(`B: the sprint 1.8 m off did not wake him (closest ${closeB.toFixed(2)} m, ${why()})`);
  const stepsB = since(eB, 'noise:emit').filter((e) => e.data.source === 'player' && e.data.kind === 'step' && e.t <= wake.t);
  note(`${quote(wake)}; sprint closest ${closeB.toFixed(2)} m, ${stepsB.length} steps before it (radius ${stepsB.length ? stepsB.at(-1).data.radius.toFixed(2) : '-'} m), the rat at ${JSON.stringify((wokeAt ?? pos()).map(r2))}`);
  if (wake.data.by !== 'step') return fail(`B: woken by ${wake.data.by}, not a step`);
  if (closeB > 2.0) return fail(`B: the sprint passed ${closeB.toFixed(2)} m from him`);
  const woke = since(eB, 'ai:state').find((e) => e.data.id === 'bather');
  note(`@${woke ? woke.t.toFixed(2) : '-'}s ai:state bather ${woke ? `${woke.data.from}>${woke.data.to}:${woke.data.reason} (${woke.data.archetype})` : 'none'}; look left ${bather().sleep.look} s`);

  // ---- C: walk into the lamp pool in front of him and pace there while he looks round.
  const spot = anchor('seen_spot');
  let shout = null;
  for (let leg = 0; leg < 6 && !shout; leg++) {
    const tx = spot[0] + (leg % 2 === 0 ? 0 : 0.5);
    await goto(tx, spot[2], { tol: 0.12, timeout: 8, keep: true, watch: () => (sleepEv(eB).some((e) => e.data.phase === 'shout') ? 'stop' : undefined) });
    shout = sleepEv(eB).find((e) => e.data.phase === 'shout');
  }
  stop();
  if (!shout) return fail(`C: he never shouted (${why()}, light ${player().light})`);
  const alertEv = since(eB, 'ai:state').find((e) => e.data.id === 'bather' && e.data.to === 'alert');
  const shoutNoise = since(eB, 'noise:emit').find((e) => e.data.kind === 'shout');
  note(`${quote(shout)}; ai:state ${alertEv ? `${alertEv.data.from}>${alertEv.data.to}:${alertEv.data.reason} (${alertEv.data.archetype})` : 'none'}; shout noise ${shoutNoise ? `radius ${shoutNoise.data.radius} source ${shoutNoise.data.source}` : 'none'}; ${r2(shout.t - wake.t)} s after he woke; rat ${r2(flat(pos(), bp))} m from him, light ${player().light}`);
  if (shout.data.called !== 'attendant') return fail(`C: the shout called ${shout.data.called}, not the attendant`);
  if (!alertEv || !shoutNoise || shoutNoise.data.radius !== 4) return fail('C: no alert state or 4 m shout noise');
  await S.waitSim(0.2);
  await still('sleeper_lab_awake', { pos: [bp[0] + 1.1, 0.75, bp[2] - 1.6], target: [bp[0] + 0.05, 0.75, bp[2] - 0.05] });
  // Out of the way (sneak back west along the south), and watch the attendant walk to the spot.
  const at = shout.data.at;
  const a0 = attendant();
  const d0 = flat(a0.pos, at);
  const goAway = goto(-2.45, -1.2, { tol: 0.2, timeout: 20, sneak: true });
  await goAway;
  await until('the attendant reaches the spot', () => flat(attendant().pos, at) < 0.9, 20);
  const a1 = attendant();
  const aEv = since(shout.t - 0.01, 'ai:state').filter((e) => e.data.id === 'attendant').map((e) => `@${e.t.toFixed(2)}s ${e.data.from}>${e.data.to}:${e.data.reason}`);
  note(`attendant: ${d0.toFixed(2)} m from the spot at the shout -> ${flat(a1.pos, at).toFixed(2)} m, ${a1.state}; ai:state ${JSON.stringify(aEv)}`);
  await still('sleeper_lab_attendant', { pos: [1.3, 1.45, 2.7], target: [-0.9, 0.6, 1.2] });

  // ---- D: he dozes off after his look.
  await until('he dozes off again', () => sleepEv(eB).some((e) => e.data.phase === 'doze'), 12);
  const doze = sleepEv(eB).find((e) => e.data.phase === 'doze');
  note(`${quote(doze)}: ${r2(doze.t - wake.t)} s after he woke; ${JSON.stringify(bather().sleep)}`);
  if (doze.t - wake.t < 5.5 || doze.t - wake.t > 6.6) return fail(`D: he dozed ${r2(doze.t - wake.t)} s after waking, not 6`);
  if (!bather().sleep.snoring) return fail('D: not snoring after he dozed off');
  return { ok: true, reason: null, log };
} catch (e) {
  return fail(`exception: ${e && e.message ? e.message : e}`);
}
