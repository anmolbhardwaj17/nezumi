// Steel balls lab (P3-009). Page-side: the body of an async function. Rules (VERIFY.md autopilot): the rat is driven ONLY
// through window.__nezumi.debug.input (move, sneak, jump); the script reads state, events, region('balls'),
// region('aiState') and region('playerInfo'). Debug cameras are placed only for stills, then handed back to the follow camera.
// Region stealth_lab_balls: the pachinko roar masks the whole room (factor 0.35). A 16 cm step in the west with a ball box
// (40 steel balls) at its south edge; the rat starts north of the step; the staff stand-in (the cook) stands still at his
// post 2.6 m east of the spill, facing east.
//   A  hop onto the step and push the box off its south edge: it spills (world:balls, a 3 m knock noise); a 6 frame
//      sequence of the spill (ball_lab_spill_1 to _6, sheet sheet_ball_lab_spill). The roar hides the noise from the cook
//      (his meter does not rise from it) but the spill brings him anyway: ai:state investigate (reason spill), ai:sweep
//      called (heard, masking ignored), sweep, done about 8 s later, then he walks back to his post. The rat waits in the
//      dark north west meanwhile. A rat height still of him sweeping (ball_lab_sweep_rat).
//   B  sneak across the densest line of the spill: 3 or more balls under the feet, no slip. Then a plain run (no sneak)
//      across it: player:slip (0.5 s stun, a skid noise of 1.2 m). A rat height still of the slip (ball_lab_slip_rat).
//   C  the balls are one InstancedMesh (one draw), none inside a solid, and a full spill steps in under 0.2 ms
//      (region('balls', {bench})).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const REGION = 'stealth_lab_balls';
/** Where the rat waits while the cook sweeps (dark, behind him), and the cook's post (stealth_lab.ts LAB.ballHide, ballPost). */
const LAB_HIDE = [-2.6, 2.1];
const POST = [-0.3, 0.85];
const player = () => D.state().player;
const pos = () => player().pos;
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const r2 = (n) => Math.round(n * 100) / 100;
const r3 = (n) => Math.round(n * 1000) / 1000;
const B = (a) => D.region('balls', a || {});
const cook = () => {
  const g = D.region('aiState', { id: 'cook' });
  return Array.isArray(g) ? g[0] : undefined;
};
const box = () => (D.region('playerInfo').props || []).find((p) => p.id === 'ball_box');
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t) => D.events().filter((e) => e.t > t);
const aiLine = (t) => since(t).filter((e) => e.type === 'ai:state' && e.data.id === 'cook').map((e) => `${e.data.from}>${e.data.to}:${e.data.reason}`);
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
  const g = cook();
  return `rat ${JSON.stringify(pos().map(r2))} mode ${player().mode}, cook ${g ? `${g.state} meter ${g.meter} at ${JSON.stringify(g.pos.map(r2))}` : 'none'}`;
};
const until = (what, fn, simSec = 30) => S.until(what, fn, simSec, { ctx: why });
let cookMax = 0;
const watchCook = () => {
  const g = cook();
  if (g) cookMax = Math.max(cookMax, g.meter);
};
/** Steers to (x, z) every frame (camera relative, as a player would). */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.1;
  const t0 = S.clock().t;
  for (;;) {
    const p = pos();
    if (Math.hypot(x - p[0], z - p[2]) <= tol) break;
    if (S.clock().t - t0 > (o.timeout ?? 30)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(p.map(r2))} (${player().mode})`);
    if (o.watch) o.watch();
    D.input('sneak', !!o.sneak);
    move(x - p[0], z - p[2]);
    await S.frames(1);
  }
  if (!o.keepMoving) stop();
  D.input('sneak', false);
};
/** Stills and the sequence: no subtitle box (the cook's bark) and no floor cones in the frame. */
const clean = (on) => {
  D.ui('setting', { path: 'access.subtitles', value: !on });
  D.region('aiCones', { on: !on });
};
const still = async (name, pose) => {
  stop();
  const yaw0 = camYaw();
  clean(true);
  D.setCamera(pose);
  await S.frames(2);
  await S.shot(name);
  clean(false);
  D.region('cameraPlace', { yaw: yaw0 });
  await S.frames(2);
};
const summary = { sheets: [] };

/** The line through the spill with the most balls within `band` of it, along x (the spill pours south), clear of the step and crate A. */
function bestLine() {
  const balls = B({ balls: true }).balls.filter((b) => b[1] < 0.03);
  let best = null;
  for (let z = -1.6; z <= -0.75; z += 0.02) {
    const xs = balls.filter((b) => Math.abs(b[2] - z) < 0.028).map((b) => b[0]).filter((x) => x > -2.9 && x < (z < -1.25 ? -1.6 : -1.0));
    if (!best || xs.length > best.n) best = { z: r3(z), n: xs.length, x0: Math.min(...xs), x1: Math.max(...xs) };
  }
  return best;
}

try {
  D.ui('setting', { path: 'access.colorblind', value: false });
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  if (D.state().region !== REGION) return fail(`region is ${D.state().region}, not ${REGION}`);
  if (!cook()) return fail('no cook in the lab');
  const b0 = B();
  if (b0.none || b0.capacity < 40 || b0.spilled !== 0) return fail(`the lab's ball field is not ready: ${JSON.stringify(b0)}`);
  const masking = D.region('masking');
  note(`balls ${b0.capacity}, box ${JSON.stringify(box()?.pos.map(r3))}, cook at ${JSON.stringify(cook().pos.map(r2))}; masking ${JSON.stringify(masking).slice(0, 200)}`);
  D.hud(false);
  await still('ball_lab_setup', { pos: [-1.45, 0.36, -0.95], target: [-2.25, 0.08, 0.0] });

  // ---- A. Hop onto the step and push the box off its south edge.
  D.audio('log');
  const eA = mark();
  const tA = S.clock().t;
  move(0, -1);
  await until('the rat at the step', () => pos()[2] < 0.2, 6);
  await S.simPress('jump', 0.2);
  let spill = null;
  let seqStarted = false;
  const seq = [];
  const SEQ_CAM = { pos: [-1.62, 0.2, -1.2], target: [-2.22, 0.06, -0.78] };
  const t0 = S.clock().t;
  const trace = [];
  while (S.clock().t - t0 < 8) {
    spill = since(eA).find((e) => e.type === 'world:balls' && e.data.phase === 'spill') || null;
    const bx = box();
    if (trace.length < 40) trace.push(`${r2(pos()[2])}/${r3(pos()[1])}/${player().mode} box ${bx ? bx.pos.map(r2).join(',') : '-'}`);
    // Once the box's middle is past the edge it goes over by itself: stop pushing and film it.
    if (bx && bx.pos[2] < -0.655 && !seqStarted) {
      stop();
      seqStarted = true;
      clean(true);
      D.setCamera(SEQ_CAM);
      await S.frames(2);
      const tS = S.clock().t;
      for (let k = 1; k <= 6; k++) {
        await until(`spill frame ${k}`, () => S.clock().t >= tS + (k - 1) * 0.1 - 1e-6, 2);
        const info = B();
        seq.push({ k, t: r3(S.clock().t - tS), spilled: info.spilled, awake: info.awake });
        await S.shot(`ball_lab_spill_${k}`);
      }
      continue;
    }
    if (spill && seqStarted) {
      clean(false);
      break;
    }
    if (!seqStarted) move(0, -1);
    await S.frames(1);
  }
  stop();
  if (!spill) {
    note(trace.join(' | '));
    return fail(`the box did not spill (box ${JSON.stringify(box())}, rat ${JSON.stringify(pos().map(r3))})`);
  }
  const knock = since(eA).find((e) => e.type === 'noise:emit' && e.data.source === 'ball_box:ball_box' && e.data.radius >= 2.99);
  note(`spill ${JSON.stringify(spill.data)} at +${r2(spill.t - tA)} s; spill noise ${knock ? `${knock.data.kind} r ${knock.data.radius}` : 'none'}; sequence ${JSON.stringify(seq)}`);
  if (!knock) return fail('no 3 m spill noise');
  if (spill.data.count < 35) return fail(`only ${spill.data.count} balls spilled`);
  summary.spill = { ...spill.data, seq };
  summary.sheets.push({
    name: 'sheet_ball_lab_spill',
    title: 'stealth_lab_balls: the rat pushes the ball box off the step (night, the pachinko roar)',
    subtitle: `6 frames 0.1 s apart from the box going over the edge; ${spill.data.count} balls, ${spill.data.how}`,
    times: seq.map((s) => `+${s.t.toFixed(1)} s`),
    rows: [{ label: 'spill', sub: `${spill.data.count} balls`, shots: seq.map((s) => `ball_lab_spill_${s.k}`) }],
  });
  D.region('cameraPlace', { yaw: 0 });
  await S.frames(2);

  // The cook: called by the spill (heard, masking ignored), not by the noise through the roar.
  await until('the cook called to the spill', () => since(eA).some((e) => e.type === 'ai:sweep' && e.data.phase === 'called'), 2);
  const called = since(eA).find((e) => e.type === 'ai:sweep' && e.data.phase === 'called');
  note(`called: ${JSON.stringify(called.data)}; cook ${why()}`);
  if (called.data.how !== 'heard') return fail(`the cook noticed the spill by ${called.data.how}, expected heard (2.6 m, masking ignored)`);
  // Back off the step to the north and wait in the dark north west.
  await goto(-2.22, 0.15, { tol: 0.1, watch: watchCook });
  await goto(-2.6, 1.0, { tol: 0.12, watch: watchCook });
  await goto(LAB_HIDE[0], LAB_HIDE[1], { tol: 0.1, watch: watchCook });
  D.input('look', [0, 0]);
  await until('the cook sweeping', () => since(eA).some((e) => e.type === 'ai:sweep' && e.data.phase === 'sweep'), 12);
  const sweepEv = since(eA).find((e) => e.type === 'ai:sweep' && e.data.phase === 'sweep');
  const g1 = cook();
  note(`sweeping at ${JSON.stringify(g1.pos.map(r2))} chore ${JSON.stringify(g1.chore)} after ${r2(sweepEv.t - spill.t)} s`);
  if (!g1.chore || g1.chore.idle !== 'sweep') {
    await S.waitSim(1);
  }
  const g2 = cook();
  if (!g2.chore || !g2.chore.sweeping || g2.chore.idle !== 'sweep') return fail(`the cook is not sweeping with the broom: ${JSON.stringify(g2.chore)}`);
  // A rat height still of him sweeping: the camera low on the floor south of the spill, looking north over the balls at him.
  const at = g2.chore.at;
  await still('ball_lab_sweep_rat', { pos: [at[0] + 0.25, 0.07, at[2] - 0.65], target: [g2.pos[0] - 0.1, 0.4, g2.pos[2]] });
  await until('the sweep done', () => since(eA).some((e) => e.type === 'ai:sweep' && (e.data.phase === 'done' || e.data.phase === 'abort')), 14);
  const doneEv = since(eA).find((e) => e.type === 'ai:sweep' && (e.data.phase === 'done' || e.data.phase === 'abort'));
  const swept = r2(doneEv.t - sweepEv.t);
  note(`sweep ${doneEv.data.phase} after ${swept} s`);
  if (doneEv.data.phase !== 'done') return fail(`the sweep was cut short (${JSON.stringify(doneEv.data)}): ${aiLine(eA).join(' | ')}`);
  if (swept < 7.5 || swept > 8.6) return fail(`the sweep lasted ${swept} s (about 8 expected)`);
  await until('the cook back at his post, calm', () => {
    watchCook();
    const g = cook();
    return g.state === 'patrol' && Math.hypot(g.pos[0] - POST[0], g.pos[2] - POST[1]) < 0.3;
  }, 20);
  const lineA = aiLine(eA);
  const sweeps = since(eA).filter((e) => e.type === 'ai:sweep').map((e) => `${e.data.phase}${e.data.how ? `:${e.data.how}` : ''}@${r2(e.t - spill.t)}`);
  note(`ai:state ${lineA.join(' | ')}; ai:sweep ${sweeps.join(' | ')}; cook meter max ${r3(cookMax)}`);
  summary.ai = { state: lineA, sweep: sweeps, swept, meterMax: r3(cookMax) };
  if (lineA[0] !== 'patrol>investigate:spill') return fail(`the first reaction should be investigate (spill): ${lineA}`);
  if (!lineA.includes('investigate>return:swept')) return fail(`no swept return: ${lineA}`);
  if (lineA.some((s) => /alert|search|suspicious/.test(s))) return fail(`the cook noticed the rat: ${lineA}`);
  // The roar: the spill's own noise did not reach his ears (3 m x 0.35 < 2.6 m), so his meter came only from the call.
  const heardEv = since(eA).some((e) => e.type === 'ai:state' && e.data.reason === 'heard');
  if (heardEv) return fail('the cook heard something through the roar');

  // ---- B. Sneak across the densest line of the spill, then run across it.
  await S.waitSim(0.5);
  const lineS = bestLine();
  note(`sneak line ${JSON.stringify(lineS)}`);
  if (!lineS || lineS.n < 4) return fail(`the spill has no line with 4 or more balls (${JSON.stringify(lineS)})`);
  const xa = Math.max(-2.85, lineS.x0 - 0.3);
  const xb = Math.min(lineS.z < -1.25 ? -1.6 : -1.05, lineS.x1 + 0.3);
  await goto(-2.75, 0.5, { tol: 0.12, sneak: true });
  await goto(-2.85, lineS.z + 0.25, { tol: 0.1, sneak: true });
  await goto(xa, lineS.z, { tol: 0.04, sneak: true });
  const eS = mark();
  B({ resetFeet: true });
  await goto(xb, lineS.z, {
    tol: 0.06,
    sneak: true,
    timeout: 20,
    watch: () => {
      watchCook();
    },
  });
  const feetS = B().feet;
  const fS = feetS.distinct;
  const slipS = since(eS).filter((e) => e.type === 'player:slip');
  note(`sneak: ${fS} different balls under the feet (${feetS.maxWindow} in one slip window), ${slipS.length} slips`);
  summary.sneak = { balls: fS, maxWindow: feetS.maxWindow, slips: slipS.length };
  if (feetS.maxWindow < 3) return fail(`the sneak never had 3 balls under its feet in one slip window (${JSON.stringify(feetS)})`);
  if (fS < 3) return fail(`the sneak stepped on only ${fS} balls (the line was ${JSON.stringify(lineS)})`);
  if (slipS.length) return fail(`a sneak slipped: ${JSON.stringify(slipS[0].data)}`);

  // Back round to the west end of a fresh dense line and run (no sneak) across.
  const lineR = bestLine();
  note(`run line ${JSON.stringify(lineR)}`);
  const xr0 = Math.max(-2.85, lineR.x0 - 0.45);
  const xr1 = Math.min(lineR.z < -1.25 ? -1.6 : -1.05, lineR.x1 + 0.3);
  await goto(xb, lineS.z + 0.35, { tol: 0.1, sneak: true });
  await goto(-2.85, lineS.z + 0.35, { tol: 0.1, sneak: true });
  await goto(xr0, lineR.z, { tol: 0.04, sneak: true });
  // Face along the line first (a still turn), then run.
  move(1, 0);
  await S.frames(2);
  stop();
  await S.waitSim(0.4);
  const eR = mark();
  B({ resetFeet: true });
  let slipEv = null;
  let slipShot = false;
  const tR = S.clock().t;
  while (S.clock().t - tR < 4) {
    slipEv = since(eR).find((e) => e.type === 'player:slip') || null;
    if (slipEv && !slipShot) {
      slipShot = true;
      stop();
      const p = pos();
      const pi = D.region('playerInfo');
      note(`slipping: stun ${pi.stun} slip ${pi.slip} mode ${pi.mode}`);
      summary.slip = { ...slipEv.data, stun: pi.stun, slipLeft: pi.slip };
      // The legs are out from under it about 0.12 s in.
      await S.waitSim(0.12);
      // Beside the run on the side away from the tipped box, a little ahead of the rat.
      const bx = box();
      const side = bx && bx.pos[2] > p[2] ? -1 : 1;
      await still('ball_lab_slip_rat', { pos: [p[0] + 0.2, 0.06, p[2] + side * 0.4], target: [p[0], 0.035, p[2]] });
      break;
    }
    if (pos()[0] >= xr1) break;
    move(1, 0);
    await S.frames(1);
  }
  stop();
  const fR = B().feet.distinct;
  const skid = since(eR).find((e) => e.type === 'noise:emit' && e.data.kind === 'skid' && e.data.source === 'player');
  note(`run: ${fR} balls under the feet, slip ${slipEv ? JSON.stringify(slipEv.data) : 'none'}, skid noise ${skid ? skid.data.radius : 'none'}`);
  if (!slipEv) return fail(`a run across the balls did not slip (${fR} balls under the feet, line ${JSON.stringify(lineR)})`);
  if (slipEv.data.balls < 3) return fail(`slipped over ${slipEv.data.balls} balls`);
  if (!skid || Math.abs(skid.data.radius - 1.2) > 1e-6) return fail(`the slip noise is ${skid ? skid.data.radius : 'missing'} (1.2 m expected)`);
  if (!(summary.slip.stun > 0.3 && summary.slip.slipLeft > 0.3)) return fail(`the slip did not stun the rat: ${JSON.stringify(summary.slip)}`);
  await S.waitSim(0.8);
  if (player().slip > 0 || player().stun > 0) return fail(`still slipping 0.8 s later: ${player().slip}`);

  // ---- C. One draw, no ball in a solid, the step cost of a full spill.
  const info = B({ bench: 120 });
  note(`balls: ${JSON.stringify({ spilled: info.spilled, awake: info.awake, inside: info.inside, drawCount: info.drawCount, meshes: info.meshes, cost: info.cost, hits: info.hits, log: info.log })}`);
  note(`bench: ${JSON.stringify(info.bench)}`);
  summary.cost = { bench: info.bench, live: info.cost };
  if (info.inside !== 0) return fail(`${info.inside} balls inside a solid`);
  if (info.meshes !== 1 || info.drawCount !== info.spilled) return fail(`the balls are not one instanced draw: ${info.meshes} meshes, count ${info.drawCount}`);
  if (info.bench.fullSteps < 20) return fail(`the bench kept every ball awake for only ${info.bench.fullSteps} steps`);
  if (info.bench.meanMs > 0.2) return fail(`a full spill steps in ${info.bench.meanMs} ms on average (budget 0.2)`);
  const audio = D.audio('log').events.filter((e) => e.type === 'sfx:play' && /steel_ball|ball_box/.test(e.id || ''));
  const ids = [...new Set(audio.map((e) => e.id))];
  note(`sounds: ${ids.join(', ')}`);
  summary.sounds = ids;
  if (!ids.includes('sfx_steel_ball_spill') || !ids.includes('sfx_steel_ball_roll_single')) return fail(`missing ball sounds: ${ids}`);
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e), { summary });
} finally {
  D.input('move', [0, 0]);
  D.input('sneak', false);
  D.hud(true);
}
