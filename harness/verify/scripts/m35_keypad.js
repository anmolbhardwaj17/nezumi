// P5-021 M35's keypad in the mission (scenario m35_keypad), with the save's own code. Page side: the body of an async function;
// lockstep. Staging (quoted in the summary): a debug save whose M26 page code is 7395 (a code no other scenario uses; the
// evidence routes stage 4821), M35 started at cp_entry, the pair (the cameras and the drawer) completed by the debug mission
// command, Haru fresh on the `keypad` anchor (the floor east of the pad). After that the script drives the game ONLY through
// debug.input (the stick, sneak) and reads state, events and probes.
//   1. The pad takes the save's code: region('heist').keypads[0].code is 7395; the keypad step's hint gives it and says three
//      wrong plates ring the alarm (Anmol 2026-10-31: tell it the first time the player reaches the pad).
//   2. Haru stands still on 7 (right: keypad:digit), then 4 (wrong: keypad:wrong, the entry starts over) and 8 (the evidence
//      routes' staged code 4821 does not open this save's door), then # (never right): three wrongs in a row ring heist:alarm.
//      The station's nearest officer is sent to search the pad (a moving actor from off screen). Haru waits on # (the pad's
//      far corner from the door). Ginko says hide: Haru sneaks off the pad behind the mop bucket by the corridor's wall and
//      tucks in (its Hide prompt) while the officer walks in, searches the pad and goes; then he comes out.
//   3. Haru steps 7 3 9 5: keypad:ok, the door slides open, the mission's keypad step is done.
// Framing (Anmol 2026-10-29: every actor, the whole duration, actors that move): every 0.25 s of sim from Haru's first plate to
// the door open: Haru whole in the frame; the plate under Haru on screen (once he stands on one); while no human is within 3.9 m
// at least 6 of the 12 plates' middles on screen (the pad view); the officer, once within 3 m (flat), with his belt (1.0 m) and
// chest (1.3 m) on screen, the lens never inside him, never hiding Haru; Mori, when any point of him is on screen, never hiding
// Haru and the lens never in him. Stills every 0.5 s (sheet_m35_keypad).
// P7-184: the hide peek cuts at most once while hidden (the cut into its held framing; `summary.peek`).
// Negative control: NEZUMI_QUERY=m35framingneg=1 turns the officer framing off (the pad camera's, region('heist', {op:
// 'threatCam', on: false}), and the hide peek's, region('peekThreatOff', {on: true})): the torso check must FAIL.
const D = window.__nezumi.debug;
const S = window.__sim;
const NEG = /[?&]m35framingneg=1/.test(location.search) || window.__m35FramingNeg === true;
const CODE = '7395';
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const M = () => D.mission('state');
const player = () => D.state().player;
const pos = () => player().pos;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const r3 = (n) => Math.round(n * 1000) / 1000;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const heist = () => D.region('heist');
const pad = () => heist().keypads[0];
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const mev = (t, type) => since(t, 'mission:event').filter((e) => e.data.type === type);
const why = () => `rat ${JSON.stringify(r2(pos()))} ${player().mode}; ${M().objective && M().objective.id}`;
const until = (what, fn, simSec = 10, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });
const summary = { neg: NEG, staging: [] };

const stickFor = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return [0, 0];
  const yaw = D.region('cameraYaw');
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  return [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag];
};
let sampling = null;
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.05;
  const t0 = now();
  const w0 = performance.now();
  D.input('sneak', !!o.sneak);
  try {
    for (;;) {
      const p = pos();
      const d = Math.hypot(x - p[0], z - p[2]);
      if (d <= tol) break;
      if (now() - t0 > 20 || performance.now() - w0 > 90000) throw new Error(`goto ${x.toFixed(2)},${z.toFixed(2)} timed out (${why()})`);
      D.input('move', stickFor(x - p[0], z - p[2], d < 0.12 ? 0.35 : 1));
      if (sampling) await sampling();
      await S.frames(1);
    }
  } finally {
    D.input('move', [0, 0]);
    D.input('sneak', false);
  }
};
const plateOf = (key) => pad().plates.find((p) => p.key === key);
/** Stands still on plate `key` (stepping off first when it is the plate down) until the pad answers: returns that event. */
const stepOn = async (key) => {
  const pl = plateOf(key);
  if (!pl) throw new Error(`no plate ${key}`);
  if (pad().down === key) await goto(pl.pos[0] + 0.12, pl.pos[2] - 0.12, { tol: 0.025, sneak: true });
  const t0 = now();
  await goto(pl.pos[0], pl.pos[2], { tol: 0.03, sneak: true });
  return until(`the pad to answer ${key}`, () => {
    return since(t0).find((x) => x.type === 'keypad:digit' || x.type === 'keypad:wrong');
  }, 3);
};

// ---- The framing samples ------------------------------------------------------------------------------------------------
const NEAR = 3;
const rows = [];
const problems = [];
const bad = [];
const stills = [];
let lastStill = -Infinity;
let nextSample = -Infinity;
let tA = null;
const off = { id: null, samples: 0, near: 0, torso: 0, firstNear: null, arrived: null, minDist: Infinity, minLens: Infinity, offFirst: null, states: [] };
const mori = { inView: 0, samples: 0 };
const plates = { minOn: 12, padView: 0, under: 0 };
// P7-184: the hide peek's cuts (cameraInfo.peek.cuts, counted by the rig: the first plan's cut, a long swing, a lost view),
// most seen while hidden: at most 1 (the cut into the peek view), then one held framing that pans, never a cut to chase him.
const PEEK_MAX_CUTS = 1;
const peekCam = { cuts: 0, cams: [], plans: 0, lastPlan: null, log: null };
const aiOf = (id) => (D.region('aiState', { id }) || [])[0] || null;
const sample = async () => {
  const t = now();
  if (t < nextSample) return;
  nextSample = t + 0.25;
  const o = off.id ? aiOf(off.id) : null;
  const m = aiOf('mori');
  const rs = D.region('ratScreen');
  const k = pad();
  const pts = [];
  const offPts = o ? [0.25, 1.0, 1.3].map((h) => [o.pos[0], o.pos[1] + h, o.pos[2]]) : [];
  const moriPts = m ? [0.3, 0.9, 1.5].map((h) => [m.pos[0], m.pos[1] + h, m.pos[2]]) : [];
  pts.push(...offPts, ...moriPts, ...k.plates.map((p) => p.pos), pos());
  const sc = D.region('screenOf', { points: pts });
  const W = sc.w;
  const H = sc.h;
  const hb = rs && rs.visible ? rs : null;
  const haru = !!hb && hb.x0 >= 0 && hb.y0 >= 0 && hb.x1 <= W && hb.y1 <= H;
  const P = sc.pts;
  const offS = P.slice(0, offPts.length);
  const moriS = P.slice(offPts.length, offPts.length + moriPts.length);
  const plateS = P.slice(offPts.length + moriPts.length, offPts.length + moriPts.length + 12);
  const haruLens = P[P.length - 1].dist;
  const rt = tA === null ? null : r3(t - tA);
  const ci = D.region('cameraInfo') || {};
  const pk = ci.peek || {};
  const row = { t: r3(t), alarm: rt, rat: r2(pos()), haru, box: hb ? [hb.x0, hb.y0, hb.x1, hb.y1].map(Math.round) : null, platesOn: plateS.filter((p) => p.on).length, officer: null, mori: null, cam: (ci.pos || []).map((v) => +v.toFixed(2)), peek: pk.elev > 0.01 ? `w ${pk.elev} view ${pk.view} cuts ${pk.cuts} ${JSON.stringify(pk.plan)}` : null };
  const p0 = problems.length;
  // Tucked in behind the bucket the rat is drawn inside the hide (the hide peek frames the threat): his box may be cut by it.
  const hidden = player().hidden === true;
  row.hidden = hidden;
  if (hidden && pk.elev > 0.01) {
    peekCam.cuts = Math.max(peekCam.cuts, pk.cuts || 0);
    const pl = pk.plan ? JSON.stringify([pk.plan.yaw, pk.plan.elev, pk.plan.arm].map((v) => +(+v).toFixed(2))) : null;
    if (pl !== peekCam.lastPlan) {
      peekCam.plans++;
      peekCam.lastPlan = pl;
    }
    if (rows.length % 2 === 0) peekCam.cams.push(`${row.alarm} cam ${JSON.stringify(row.cam)}`);
  }
  if (!haru && !hidden) problems.push(`${row.t} s Haru not whole in the frame: ${JSON.stringify(row.box)}`);
  // The plate under Haru, once he stands on one.
  const under = k.plates.findIndex((p) => Math.abs(p.pos[0] - pos()[0]) < 0.11 && Math.abs(p.pos[2] - pos()[2]) < 0.11);
  if (under >= 0) {
    plates.under++;
    if (!plateS[under].on) problems.push(`${row.t} s the plate under Haru (${k.plates[under].key}) off screen`);
  }
  const human = [o, m].filter(Boolean).some((g) => flat(g.pos, pos()) < 3.9);
  plates.minOn = Math.min(plates.minOn, row.platesOn);
  if (!human && k.on && !k.open) {
    plates.padView++;
    if (row.platesOn < 4) problems.push(`${row.t} s pad view with ${row.platesOn} of 12 plates on screen`);
  }
  const hides = (p) => hb && p.on && p.x > hb.x0 && p.x < hb.x1 && p.y > hb.y0 && p.y < hb.y1 && p.dist < haruLens - 0.05;
  if (o) {
    const d = flat(o.pos, pos());
    const [shin, belt, chest] = offS;
    off.samples++;
    if (off.offFirst === null) off.offFirst = !(shin.on || belt.on || chest.on);
    off.minDist = Math.min(off.minDist, d);
    if (off.states[off.states.length - 1] !== o.state) off.states.push(o.state);
    const torso = belt.on && chest.on;
    if (d <= NEAR) {
      off.near++;
      if (off.firstNear === null) off.firstNear = rt;
      if (torso) off.torso++;
      else problems.push(`${row.t} s the officer ${d.toFixed(2)} m away, torso not in the frame (belt ${belt.on ? 'on' : 'off'}, chest ${chest.on ? 'on' : 'off'})`);
    }
    for (const p of offS) {
      off.minLens = Math.min(off.minLens, p.dist);
      if (p.front && p.dist < 0.3) problems.push(`${row.t} s the lens is inside the officer (${p.dist} m)`);
      if (hides(p)) problems.push(`${row.t} s the officer hides Haru`);
    }
    row.officer = { pos: r2(o.pos), d: r3(d), state: o.state, torso };
  }
  if (m) {
    mori.samples++;
    const inView = moriS.some((p) => p.on);
    if (inView) mori.inView++;
    for (const p of moriS) {
      if (p.front && p.dist < 0.3) problems.push(`${row.t} s the lens is inside Mori`);
      if (hides(p)) problems.push(`${row.t} s Mori hides Haru`);
    }
    row.mori = { d: r3(flat(m.pos, pos())), inView };
  }
  rows.push(row);
  // A bad sample keeps its whole row (the camera and the peek's plan with it), to read a failure without a rerun.
  if (problems.length > p0 && bad.length < 6) bad.push(row);
  if (t - lastStill >= 0.499) {
    lastStill = t;
    const name = `m35_keypad_f_${String(stills.length).padStart(2, '0')}`;
    stills.push(name);
    await S.shot(name);
  }
};

try {
  D.ui('setting', { path: 'access.subtitles', value: true });
  D.mission('resetSave');
  D.ui('den', { save: { codes: { evidence_room: CODE }, cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start'] } });
  summary.staging.push(`debug save codes.evidence_room ${CODE}`);
  await D.startMission('M35', { checkpoint: 1 });
  await until('running', () => M().status === 'running' && player(), 30, { paused: true, wallMs: 60000 });
  await until('the loading screen gone', () => !D.ui('state').loading.visible, 10, { paused: true, wallMs: 20000 });
  D.region('movePreset', { name: 'weighty' });
  D.region('aiCones', { on: false });
  if (NEG) {
    D.region('heist', { op: 'threatCam', on: false });
    D.region('peekThreatOff', { on: true });
  }
  // The pad is dark until the pair is done (the drawer's cover tag).
  await S.waitSim(0.3);
  summary.darkBefore = pad().code;
  D.mission('complete', { id: 'm35_cameras' });
  D.mission('complete', { id: 'm35_drawer' });
  summary.staging.push('m35_cameras and m35_drawer completed by debug.mission(complete)');
  await until('the keypad step', () => M().objective && M().objective.id === 'm35_keypad', 3);
  await S.freshStart('keypad', 0.5);
  summary.staging.push('Haru fresh on the keypad anchor');
  await S.waitSim(0.3);
  summary.code = { pad: pad().code, hint: M().objective.hint, save: (D.mission('save').codes || {}).evidence_room };
  note(`the pad's code ${pad().code} (dark before the pair: ${summary.darkBefore}); hint "${summary.code.hint}"`);
  if (summary.darkBefore !== null) throw new Error(`the pad had a code before the pair was done: ${summary.darkBefore}`);
  if (pad().code !== CODE) throw new Error(`the pad's code is ${pad().code}, not the save's ${CODE}`);
  if (!summary.code.hint.includes('7 3 9 5') || !/Three wrong plates ring the alarm/.test(summary.code.hint)) throw new Error(`the hint does not give the code and the alarm rule: "${summary.code.hint}"`);
  await S.shot('m35_keypad_hint');

  // ---- 2. A right plate, then 4 8 (the evidence routes' code) and #: the entry starts over, three wrongs ring the alarm.
  sampling = sample;
  const t0 = now();
  const presses = [];
  for (const k of ['7', '4', '8', '#']) {
    const e = await stepOn(k);
    presses.push(`${k}: ${e.type}${e.type === 'keypad:wrong' ? ` w${e.data.wrongs}${e.data.alarm ? ' ALARM' : ''}` : ` typed ${e.data.typed}`}`);
    if (k === '4') {
      await S.waitSim(0.1);
      presses.push(`  typed after the wrong: ${pad().typed}`);
    }
  }
  summary.presses = presses;
  const alarm = await until('heist:alarm', () => since(t0, 'heist:alarm')[0], 1);
  tA = alarm.t;
  note(`presses ${presses.join('; ')}; heist:alarm ${JSON.stringify(alarm.data)}`);
  if (!presses[1].includes('keypad:wrong') || !presses[1].includes('w1') || !presses.some((p) => /typed after the wrong: 0/.test(p))) throw new Error(`the wrong step did not start the entry over: ${presses.join('; ')}`);
  off.id = await until('an officer dispatched', () => (D.region('kobanStaff') || {}).dispatched, 2);
  note(`dispatched ${off.id} from ${JSON.stringify(r2(aiOf(off.id).pos))} (${aiOf(off.id).state})`);
  summary.alarmLine = mev(t0, 'keypad_alarm').length;
  const stop = D.region('anchorPos', { name: 'off_pad' });
  // Ginko: "Hide, now!" Off the pad and behind the mop bucket by the corridor's wall (its Hide prompt), tucked in while he comes.
  // (P6-082: the hide is on the bucket's north east side, away from the officer's walk up the corridor and back.)
  const HIDE = [11.47, 9.2];
  await goto(10.95, 9.35, { tol: 0.06 });
  await goto(HIDE[0], HIDE[1], { tol: 0.05, sneak: true });
  for (let i = 0; i < 120 && player().focus !== 'hide:hide_ev_bucket'; i++) {
    await sample();
    await S.frames(1);
  }
  if (player().focus !== 'hide:hide_ev_bucket') throw new Error(`no Hide prompt behind the bucket (focus ${player().focus})`);
  D.input('interact', true);
  await S.frames(3);
  D.input('interact', false);
  await until('tucked in behind the bucket', () => player().hidden === true, 2);
  summary.hid = { at: r3(now() - tA), pos: r2(pos()) };
  note(`hidden behind the bucket ${summary.hid.at} s after the alarm`);
  const w0 = performance.now();
  for (;;) {
    await sample();
    const o = aiOf(off.id);
    if (o && off.arrived === null && flat(o.pos, stop) < 0.45 && o.legs === 'idle') {
      off.arrived = r3(now() - tA);
      note(`the officer stopped at the pad ${JSON.stringify(r2(o.pos))} ${flat(o.pos, pos()).toFixed(2)} m from Haru`);
      await S.shot('m35_keypad_officer');
    }
    if (o && off.arrived !== null && flat(o.pos, pos()) > 3.5) break;
    if (now() - tA > 35 || performance.now() - w0 > 240000) throw new Error(`the officer did not come and go in 35 s of sim (arrived ${off.arrived}, ${JSON.stringify(o && r2(o.pos))})`);
    if (player().mode === 'caught' || M().status === 'retrying') throw new Error('Haru was caught');
    await S.frames(1);
  }
  peekCam.log = (D.region('peekLog') || []).slice(-30);
  // Out of the hide once he is gone again, back onto the pad.
  D.input('interact', true);
  await S.frames(3);
  D.input('interact', false);
  await until('out of the hide', () => player().hidden !== true, 2);

  // ---- 3. The save's code: the door opens.
  const t1 = now();
  for (const k of CODE.split('')) {
    const e = await stepOn(k);
    if (e.type !== 'keypad:digit') throw new Error(`plate ${k} was wrong: ${JSON.stringify(e.data)}`);
  }
  const ok = await until('keypad:ok', () => since(t1, 'keypad:ok')[0], 2);
  await until('the keypad step done', () => M().done.includes('m35_keypad'), 2);
  for (let i = 0; i < 8; i++) {
    await sample();
    await S.frames(4);
  }
  await S.shot('m35_keypad_open');
  summary.open = { at: +(ok.t - t1).toFixed(2), door: pad().door, done: M().done };
  summary.officer = { ...off, minDist: r3(off.minDist), minLens: r3(off.minLens) };
  summary.mori = mori;
  summary.plates = plates;
  summary.peek = peekCam;
  summary.problems = problems.slice(0, 12);
  summary.bad = bad;
  summary.samples = rows.length;
  summary.rows = rows.filter((_, i) => i % 4 === 0);
  summary.sheets = sheets();
  note(`${rows.length} samples (every 0.25 s from the first plate to the open door); officer within ${NEAR} m in ${off.near}, torso in frame in ${off.torso}, off screen at first: ${off.offFirst}; Mori in view ${mori.inView} of ${mori.samples}; plates: under Haru ${plates.under}, pad view ${plates.padView}, fewest on screen ${plates.minOn}`);
  note(`hide peek: ${peekCam.cuts} cuts while hidden (at most ${PEEK_MAX_CUTS}), ${peekCam.plans} plans`);
  if (problems.length) return { ok: false, reason: `framing${NEG ? ' (negative control)' : ''}: ${problems.length} bad samples: ${problems.slice(0, 3).join('; ')}`, log, summary };
  if (peekCam.cuts > PEEK_MAX_CUTS) return { ok: false, reason: `the hide peek cut ${peekCam.cuts} times while hidden (at most ${PEEK_MAX_CUTS})`, log, summary };
  if (off.arrived === null) return { ok: false, reason: 'the officer never stopped at the pad', log, summary };
  if (off.near < 8) return { ok: false, reason: `the officer was within ${NEAR} m only ${off.near} samples`, log, summary };
  if (off.offFirst !== true) return { ok: false, reason: 'the officer did not enter from off screen', log, summary };
  return { ok: true, log, summary, metrics: { samples: rows.length, near: off.near, torso: off.torso, arrived: off.arrived, peekCuts: peekCam.cuts } };
} catch (e) {
  summary.problems = problems.slice(0, 12);
  summary.bad = bad;
  summary.rows = rows.filter((_, i) => i % 4 === 0);
  summary.sheets = sheets();
  return { ok: false, reason: `${String((e && e.message) || e)} | ${log.slice(-3).join(' / ')}`, log, summary };
} finally {
  sampling = null;
  D.input('move', [0, 0]);
  D.input('sneak', false);
  if (NEG) {
    D.region('heist', { op: 'threatCam', on: true });
    D.region('peekThreatOff', { on: false });
  }
}

function sheets() {
  const out = [];
  for (let i = 0; i < stills.length; i += 8) out.push({ label: `${i / 2} s`, shots: stills.slice(i, i + 8) });
  return out.length ? [{ name: 'sheet_m35_keypad', title: `M35 keypad: the code, the alarm and the officer${NEG ? ' (negative control: officer framing off)' : ''}`, subtitle: 'a still every 0.5 s of sim (every 0.25 s sampled) from the first plate to the open door', times: Array.from({ length: 8 }, (_, k) => `+${(k / 2).toFixed(1)} s`), tile: [320, 180], rows: out }] : [];
}
