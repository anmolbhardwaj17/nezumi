// P4-030 M26 "Steam": a sprint past the bather dozing on the changing room bench wakes him; he sits up, sees the rat in the
// lamp light in front of him and shouts, and the attendant comes to the spot. Page-side: the body of an async function; the
// scenario runs in lockstep. Rules (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input (move,
// sneak, sprint); the script reads state, events and region('aiState'); staging is only the mission start, the floor cones
// and subtitles off, and the camera for the stills (setCamera, then cameraPlace gives the follow camera back).
//   1 M26 from its start (entrance_shoes): the bench bather asleep and snoring; the bot waits until the attendant is in the
//     bath hall at the bath's front (far from the changing room), sneaking through the noren meanwhile.
//   2 A sprint past the bench a metre in front of him: ai:sleeper wake by a step (its distance quoted), ai:state bather.
//   3 The rat stops in the lit floor in front of him while he looks round: ai:sleeper shout (called attendant), his alert,
//     the 4 m shout noise. Still m26_sleeper_awake.
//   4 The rat sneaks off to the towel corner and up the towel onto the locker tops; the attendant walks to the shout's spot
//     (within 0.9 m; her ai:state quoted; still m26_sleeper_attendant as she gets there). Not caught: the mission runs on.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const summary = {};
const fail = (reason) => ({ ok: false, reason, log, summary });
const M = () => D.mission('state');
const player = () => D.state().player;
const pos = () => player().pos;
const r2 = (n) => Math.round(n * 100) / 100;
const ai = (id) => {
  const g = D.region('aiState', { id });
  return Array.isArray(g) ? g[0] : undefined;
};
const bather = () => ai('bather_bench');
const attendant = () => ai('attendant');
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const sleepEv = (t) => since(t, 'ai:sleeper').filter((e) => e.data.id === 'bather_bench');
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
  return `${M().status} ${M().objective && M().objective.id} | rat ${JSON.stringify(pos().map(r2))}, bather ${b ? `${JSON.stringify(b.sleep)} ${b.state}` : 'none'}, attendant ${a ? `${a.state} at ${JSON.stringify(a.pos.map(r2))}` : 'none'}`;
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
    move(x - p[0], z - p[2]);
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
  D.hud(false);
  D.setCamera(cam);
  await S.frames(2);
  await S.shot(name);
  D.hud(true);
  D.region('cameraPlace', { yaw: yaw0 });
  await S.frames(1);
};

try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  await D.startMission('M26');
  if (M().id !== 'M26') return fail(`not M26: ${M().id}`);
  await until('the rat on the entrance floor', () => player() && player().grounded && D.state().region === 'sento', 20);
  D.timeScale(2);
  D.region('aiCones', { on: false });
  const b0 = bather();
  if (!b0 || !b0.sleep) return fail('no sleeping bather on the bench');
  if (b0.sleep.phase !== 'asleep' || !b0.sleep.snoring) return fail(`the bench bather starts ${JSON.stringify(b0.sleep)}`);
  const bp = b0.pos;
  note(`bench bather asleep and snoring at ${JSON.stringify(bp.map(r2))}`);
  // 1 Through the noren, sneaking; then wait for the attendant at the bath's front (in the hall, far off).
  await goto(2.6, 2.2, { tol: 0.1, sneak: true });
  await goto(3.3, 2.2, { tol: 0.1, sneak: true });
  await until('the attendant at the bath front', () => {
    const a = attendant();
    return !!a && a.pos[2] > 8.6 && a.state === 'patrol';
  }, 120);
  note(`the attendant at ${JSON.stringify(attendant().pos.map(r2))} (${attendant().state})`);
  // 2 The sprint: north east round the bandai's south and east past the bench 0.9 m in front of him.
  await goto(4.3, 3.65, { tol: 0.15, sneak: true });
  await S.waitSim(0.4);
  if (bather().sleep.phase === 'awake') return fail(`he woke before the sprint (${why()})`);
  const eB = mark();
  let close = 9;
  let wokeAt = null;
  await goto(7.2, 3.65, {
    tol: 0.15,
    timeout: 12,
    sprint: true,
    keep: true,
    watch: () => {
      close = Math.min(close, flat(pos(), bp));
      if (!wokeAt && sleepEv(eB).some((e) => e.data.phase === 'wake')) wokeAt = pos().slice();
      return undefined;
    },
  });
  D.input('sprint', false);
  const wake = sleepEv(eB).find((e) => e.data.phase === 'wake');
  if (!wake) return fail(`the sprint did not wake him (closest ${close.toFixed(2)} m, ${why()})`);
  const steps = since(eB, 'noise:emit').filter((e) => e.data.source === 'player' && e.data.kind === 'step' && e.t <= wake.t);
  summary.wake = { event: quote(wake), closest: r2(close), steps: steps.length, radius: steps.length ? r2(steps.at(-1).data.radius) : null };
  note(`${quote(wake)}; sprint closest ${close.toFixed(2)} m, ${steps.length} steps before it (last radius ${summary.wake.radius} m), rat at ${JSON.stringify((wokeAt ?? pos()).map(r2))}`);
  if (wake.data.by !== 'step') return fail(`woken by ${wake.data.by}, not a step`);
  if (close > 2.0) return fail(`the sprint passed ${close.toFixed(2)} m from him`);
  const woke = since(eB, 'ai:state').find((e) => e.data.id === 'bather_bench');
  note(`ai:state bather_bench ${woke ? `${woke.data.from}>${woke.data.to}:${woke.data.reason} (${woke.data.archetype})` : 'none'}`);
  // 3 Into the lamp light in front of him while he looks round.
  let shout = null;
  const spots = [[6.2, 3.7], [5.6, 3.8]];
  for (let leg = 0; leg < 6 && !shout; leg++) {
    const sp = spots[leg % 2];
    await goto(sp[0], sp[1], { tol: 0.12, timeout: 8, keep: true, watch: () => (sleepEv(eB).some((e) => e.data.phase === 'shout') ? 'stop' : undefined) });
    shout = sleepEv(eB).find((e) => e.data.phase === 'shout');
  }
  stop();
  if (!shout) return fail(`he never shouted (${why()}, light ${player().light})`);
  const alertEv = since(eB, 'ai:state').find((e) => e.data.id === 'bather_bench' && e.data.to === 'alert');
  const shoutNoise = since(eB, 'noise:emit').find((e) => e.data.kind === 'shout');
  summary.shout = { event: quote(shout), alert: alertEv ? `${alertEv.data.from}>${alertEv.data.to}:${alertEv.data.reason}` : null, noise: shoutNoise ? shoutNoise.data.radius : null };
  note(`${quote(shout)}; ai:state ${summary.shout.alert}; shout noise radius ${summary.shout.noise}; ${r2(shout.t - wake.t)} s after he woke; rat ${r2(flat(pos(), bp))} m from him, light ${player().light}`);
  if (shout.data.called !== 'attendant') return fail(`the shout called ${shout.data.called}, not the attendant`);
  if (!alertEv || !shoutNoise || shoutNoise.data.radius !== 4) return fail('no alert state or 4 m shout noise');
  await S.waitSim(0.2);
  await still('m26_sleeper_awake', { pos: [bp[0] + 1.2, 0.7, bp[2] + 1.9], target: [bp[0], 0.6, bp[2] + 0.1] });
  // 4 Off to the towel corner (sneaking past the bench's west end) and up the towel onto the locker tops, out of sight; the
  // attendant comes to the spot.
  const at = shout.data.at;
  const a0 = attendant();
  const d0 = flat(a0.pos, at);
  let reached = null;
  let shotDone = false;
  /** Once she is at the spot: the still of her there (the rat stands still for it), once. */
  const watchAtt = async () => {
    if (!reached && flat(attendant().pos, at) < 0.9) reached = { t: now(), pos: attendant().pos.slice() };
    if (reached && !shotDone) {
      shotDone = true;
      stop();
      await S.frames(1);
      await still('m26_sleeper_attendant', { pos: [at[0] + 2.3, 1.45, at[2] + 1.15], target: [at[0] - 0.3, 0.7, at[2] - 0.3] });
    }
  };
  /** Walks to (x, z) (sneaking), watching for her arrival every frame. */
  const leg = async (x, z, tol, timeout) => {
    const t0 = now();
    D.input('sneak', true);
    for (;;) {
      await watchAtt();
      const p = pos();
      if (Math.hypot(x - p[0], z - p[2]) <= tol) return;
      if (now() - t0 > timeout) throw new Error(`leg (${x}, ${z}) timed out (${why()})`);
      move(x - p[0], z - p[2]);
      await S.frames(1);
    }
  };
  await leg(4.6, 2.3, 0.15, 20);
  await leg(3.86, 0.7, 0.1, 20);
  await leg(3.86, 0.25, 0.05, 10);
  // A sneak never starts a climb: let it go to push up the towel.
  D.input('sneak', false);
  const tUp = now();
  while (!(player().mode === 'ground' && pos()[1] > 1.7)) {
    if (now() - tUp > 15) throw new Error(`no climb up the towel (${why()})`);
    await watchAtt();
    move(1, 0);
    await S.frames(1);
  }
  stop();
  D.input('sneak', false);
  note(`up on the locker tops at ${JSON.stringify(pos().map(r2))}`);
  const tW = now();
  while (!reached) {
    if (now() - tW > 40) throw new Error(`the attendant never reached the spot (${why()})`);
    await watchAtt();
    await S.frames(1);
  }
  await watchAtt();
  const a1 = attendant();
  const aEv = since(shout.t - 0.01, 'ai:state').filter((e) => e.data.id === 'attendant').map((e) => `@${e.t.toFixed(2)}s ${e.data.from}>${e.data.to}:${e.data.reason}`);
  summary.attendant = { from: r2(d0), reached: { t: r2(reached.t), dist: r2(flat(reached.pos, at)), after: r2(reached.t - shout.t) }, now: r2(flat(a1.pos, at)), state: a1.state, events: aEv };
  note(`attendant: ${d0.toFixed(2)} m from the spot at the shout, at the spot (${flat(reached.pos, at).toFixed(2)} m) ${r2(reached.t - shout.t)} s later; now ${flat(a1.pos, at).toFixed(2)} m, ${a1.state}; ai:state ${JSON.stringify(aEv)}`);
  if (d0 < 3) return fail(`the attendant was already near the spot (${d0.toFixed(2)} m) at the shout`);
  await S.waitSim(4);
  if (M().status !== 'running' || M().timesCaught > 0) return fail(`the run did not go on uncaught: ${M().status}, caught ${M().timesCaught}`);
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
} finally {
  D.input('sprint', false);
  D.input('sneak', false);
  D.input('move', [0, 0]);
}
