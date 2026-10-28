// P4-031 M27 "The Inspector's Cat": the tail meter's two fails in the back alley. Page-side: the body of an async function; the
// scenario runs in lockstep. Rules (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input (move,
// sprint); the script reads state, events, region('tail') and region('aiState'); staging is only the mission start, the floor
// cones and subtitles off. The case comes from window.__m27Case.case:
//   lost  M27 from its start; the rat drops back: it stays at its start below the arcade's back step while Mori walks down the alley. The meter goes
//         amber (far), then red (lost, over 16 m); 5 s of red is tail:fail lost and the fail "Lost him" (tail_lost, the retry
//         toast). The run restarts at the last checkpoint (none yet: the mission start), the alley objective again, the rat
//         back at its start, Mori on his walk again. Stills m27_lost_red (the HUD meter red, the countdown),
//         m27_lost_restart.
//   seen  M27 from its start; the rat follows him (walking, 7 m or more back) until his look back turns him round, then
//         sprints straight at him across the open floor: his meter fills to alert (tail:fail seen) and the fail "Seen"
//         (tail_seen) comes before 5 s of red. Back at the start. Stills m27_seen_look (him looking back at the rat),
//         m27_seen_restart.
// FAILS when the fail does not come, comes with the other reason, the red stretch before "Lost him" is not about 5 s (4.8 to
// 5.6 s of sim), the run does not restart at the start, or Mori is not on his walk again.
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__m27Case || { case: 'lost' };
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const summary = { case: C.case };
const fail = (reason) => ({ ok: false, reason, log, summary });
const M = () => D.mission('state');
const player = () => D.state().player;
const pos = () => player().pos;
const r2 = (n) => Math.round(n * 100) / 100;
const now = () => S.clock().t;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const tail = () => D.region('tail');
const mori = () => tail()?.target ?? null;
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
  const t = tail();
  const m = t?.meter;
  const g = t?.target;
  return `${M().status} ${M().objective && M().objective.id} | rat ${JSON.stringify(pos().map(r2))} | meter ${m ? `${m.band} ${m.why} ${m.dist} m unseen ${m.unseen}` : 'none'} | mori ${g ? `${g.state} ${g.tail?.phase} at ${JSON.stringify(g.pos.map(r2))}` : 'none'}`;
};
const until = (what, fn, simSec = 30) => S.until(what, fn, simSec, { ctx: why });
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const mevents = (t, type) => since(t, 'mission:event').filter((e) => e.data.type === type).map((e) => ({ t: e.t, data: e.data.data || {} }));
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.mission('resetSave');
  await D.startMission('M27');
  await until('the alley objective', () => M().objective?.id === 'm27_alley' && player() && mori(), 20);
  D.region('aiCones', { on: false });
  const t0 = D.events().at(-1)?.t ?? 0;
  const start = [...pos()];
  note(`started at ${JSON.stringify(start.map(r2))}, ${why()}`);

  if (C.case === 'lost') {
    // Drop back: stand at the start while he walks away down the alley (P4-066: east, to the street end).
    stop();
    await until('the meter red', () => tail()?.meter?.band === 'red', 60);
    const red = since(t0, 'tail:band').filter((e) => e.data.to === 'red').at(-1);
    note(`red: ${JSON.stringify(red && red.data)} (${why()})`);
    summary.red = red && red.data;
    if (!red || red.data.why !== 'lost') return fail(`the meter went red for another reason: ${JSON.stringify(red && red.data)}`);
    await S.waitSim(1.2);
    if (C.shot) await S.shot('m27_lost_red');
    await until('the fail Lost him', () => mevents(t0, 'fail').length > 0, 12);
    const f = mevents(t0, 'fail')[0];
    const tf = since(t0, 'tail:fail')[0];
    const retry = mevents(t0, 'retry')[0];
    const redFor = tf ? tf.t - red.t : null;
    summary.fail = f.data.reason;
    summary.redFor = redFor !== null ? r2(redFor) : null;
    summary.toast = retry && retry.data.text;
    note(`fail ${f.data.reason}, tail:fail ${JSON.stringify(tf && tf.data)} ${redFor !== null ? r2(redFor) : '?'} s after red, retry ${JSON.stringify(retry && retry.data)}`);
    if (f.data.reason !== 'tail_lost') return fail(`the fail was ${f.data.reason}, not tail_lost`);
    if (!tf || tf.data.why !== 'lost') return fail(`no tail:fail lost (${JSON.stringify(tf && tf.data)})`);
    if (redFor === null || redFor < 4.8 || redFor > 5.6) return fail(`red for ${redFor} s before Lost him (want about 5)`);
    if (!retry || retry.data.text !== 'Lost him') return fail(`the toast was not "Lost him": ${JSON.stringify(retry && retry.data)}`);
  } else {
    // Follow him down the alley, walking, 7 m or more back, until his look back has turned him round toward the rat.
    let looking = false;
    const tf0 = now();
    for (;;) {
      const g = mori();
      if (!g) return fail(`no Mori (${why()})`);
      const p = pos();
      if (g.tail?.phase === 'look' && Math.abs(Math.atan2(Math.sin(g.yaw - Math.atan2(p[0] - g.pos[0], p[2] - g.pos[2])), Math.cos(g.yaw - Math.atan2(p[0] - g.pos[0], p[2] - g.pos[2])))) < 0.6) {
        looking = true;
        break;
      }
      if (now() - tf0 > 60) return fail(`no look back within 60 s (${why()})`);
      if (flat(p, g.pos) > 7.2 && !(g.tail?.phase === 'tell' || g.tail?.phase === 'look')) move(g.pos[0] - p[0], 0.25 - p[2]);
      else stop();
      // The street's curb: a hop up onto the alley's floor.
      if (p[1] < -0.06 && p[0] < 24.4) {
        D.input('jump', true);
        await S.frames(3);
        D.input('jump', false);
      }
      await S.frames(1);
    }
    note(`he looks back: ${why()}`);
    if (!looking) return fail('no look back');
    // Straight at him across the open floor, sprinting.
    const tr = now();
    for (;;) {
      const g = mori();
      const p = pos();
      if (mevents(t0, 'fail').length > 0) break;
      if (!g) break;
      if (now() - tr > 8) return fail(`no fail within 8 s of the sprint (${why()})`);
      D.input('sprint', true);
      if (flat(p, g.pos) > 1.2) move(g.pos[0] - p[0], g.pos[2] - p[2]);
      else stop();
      if (C.shot && !summary.shot && flat(p, g.pos) < 4.5) {
        summary.shot = true;
        D.input('sprint', false);
        stop();
        await S.shot('m27_seen_look');
      }
      await S.frames(1);
    }
    D.input('sprint', false);
    stop();
    await until('the fail Seen', () => mevents(t0, 'fail').length > 0, 6);
    const f = mevents(t0, 'fail')[0];
    const tfail = since(t0, 'tail:fail')[0];
    const retry = mevents(t0, 'retry')[0];
    const alert = since(t0, 'ai:state').find((e) => e.data.id === 'mori' && e.data.to === 'alert');
    summary.fail = f.data.reason;
    summary.toast = retry && retry.data.text;
    note(`fail ${f.data.reason}, tail:fail ${JSON.stringify(tfail && tfail.data)}, his alert ${alert ? `@${alert.t.toFixed(2)} ${alert.data.reason}` : 'none'}, retry ${JSON.stringify(retry && retry.data)}`);
    if (f.data.reason !== 'tail_seen') return fail(`the fail was ${f.data.reason}, not tail_seen`);
    if (!tfail || tfail.data.why !== 'seen') return fail(`no tail:fail seen (${JSON.stringify(tfail && tfail.data)})`);
    if (!retry || retry.data.text !== 'Seen') return fail(`the toast was not "Seen": ${JSON.stringify(retry && retry.data)}`);
  }

  // The restart: back at the mission start (no checkpoint yet), the alley objective, Mori on his walk again.
  await until('the restart', () => mevents(t0, 'restart').length > 0, 15);
  await until('playing again', () => M().status === 'running' && M().objective?.id === 'm27_alley' && player() && mori() && !tail()?.meter?.failed, 20);
  const back = pos();
  const g = mori();
  note(`restarted: ${why()}`);
  summary.restart = { checkpoint: mevents(t0, 'restart')[0].data.checkpoint ?? null, rat: back.map(r2), mori: g.pos.map(r2) };
  if (flat(back, start) > 0.4) return fail(`the rat restarted at ${JSON.stringify(back.map(r2))}, not the start ${JSON.stringify(start.map(r2))}`);
  if (flat(g.pos, [7.6, 0, 0.3]) > 2.5) return fail(`Mori is not on his walk's start again: ${JSON.stringify(g.pos.map(r2))}`);
  await S.waitSim(1.5);
  if (C.shot) await S.shot(`m27_${C.case}_restart`);
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', [0, 0]);
  D.input('sprint', false);
  D.input('jump', false);
}
