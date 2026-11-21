// P5-029 the boss camera (src/actors/player/bossCam.ts): Haru, Gonzo and the grunts share the frame through the whole fight.
// Page side: the body of an async function. The skilled boss bot (debug.gonzoBot, input only) fights phases 1, 2 and 3 in
// the storm drains arena (each started with region('gonzo', {op: 'brain', phase, placeHaru: true}), as gonzo_fight.js does).
// From the first step of a phase to its last, region('bossCam') is sampled every 0.25 s of sim (the live camera: every
// actor's NDC centre and box, its distance from Haru) with the HUD's panels (ui('hudOverlap')). FAILS when
//   - Haru is out of the safe box (centre inside 0.9 NDC, all of him in front of the lens) in any sample,
//   - any other actor within 6 m of Haru (Gonzo, each grunt) is in the safe box in under 98% of its samples in range,
//   - a HUD panel (the boss bar, the pips, the fight strip, the chips) covers Haru's or Gonzo's screen box in any sample,
//     or (P5-098) a rival's pips or the off screen pointer cover a status chip or the boss bar,
//   - the valve Haru turns is out of the safe box in more than 2% of the samples of its turn, or the water line at a
//     swimming Haru is off screen in any,
//   - a charge that starts with Gonzo off screen is not framed before he reaches Haru (his run's end, or 0.6 m from Haru).
//   - P5-097: the light gem shows in a fight sample (it is off in a boss fight), or does not show "Dark" in the dark arena
//     before the fight (still gonzo_cam_gem_nofight).
//   - P5-098: phase 3 plays the bot's swim leg: FAILS with no swim frames, or the water line at Haru off screen in any frame;
//     a staged charge (Gonzo put off screen to the left, the right and behind the camera) not framed before he reaches
//     Haru; the off screen pointer hidden in a frame or sample with Gonzo out of frame; a snap in any sim step (SNAP).
//   - P5-098 attempt 2: a snap in the staged drop leg (Haru off the walkway's edge into phase 3's flood by the NW ramp).
// Stills every 3 s of sim go on the contact sheets (sheet_gonzo_cam_p<n>).
// P5-033 mission mode (scenario m40_framing: window.__gonzoCam = {mission: 'M40'}): each phase is M40 started at that
// phase's checkpoint (the mission script starts the fight, BossHost.startFight; Haru on the phase start), subtitles ON (the
// mission's lines play: the HUD check then covers the subtitle box too), the same sampling every 0.25 s from the phase's
// first step to its last (phase 3 to the win), the same checks. The staged parts (the gem before the fight, the staged
// charges, the drop leg) need a free arena and are skipped: gonzo_cam keeps them. P5-108: samples in the first 0.75 s
// after each checkpoint start or knock out respawn (a camera cut) are left out; the 98% rule holds outside that window.
// Negative control: NEZUMI_QUERY=gonzoCamFixed=1 holds a fixed arena camera (south of the centre, up on the wall) instead:
// the same check must fail, quoting the failing samples.
const D = window.__nezumi.debug;
const S = window.__sim;
const FIXED = new URLSearchParams(location.search).get('gonzoCamFixed') === '1';
const MISSION = (window.__gonzoCam && window.__gonzoCam.mission) || null;
const SAMPLE = 0.25;
const STILL = 3;
const RANGE = 6;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const r2 = (v) => (Array.isArray(v) ? v.map((x) => Math.round(x * 100) / 100) : Math.round(v * 100) / 100);
const player = () => D.state().player;

D.input('move', [0, 0]);
D.region('movePreset', { name: 'weighty' });
D.ui('setting', { path: 'access.subtitles', value: !!MISSION });
D.region('gadget', { owned: ['thread_line', 'bottlecap_shield'], equipped: 'bottlecap_shield' });
if (MISSION) {
  D.mission('resetSave');
  D.ui('den', { save: { cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start'] } });
}

function botArena() {
  const a = D.region('arena');
  return { center: a.center, walk: a.walk, lane: a.lane, ramps: a.ramps, junk: a.junk, valveB: D.region('anchorPos', { name: 'valve_b' }) };
}

async function startAt(n) {
  if (MISSION) {
    // The mission at the phase's checkpoint: its script starts the fight at that phase (Haru put on the phase start).
    await D.startMission(MISSION, { checkpoint: n });
    await S.until(`${MISSION}'s fight at phase ${n}`, () => {
      const b = D.region('boss');
      return D.mission('state').status === 'running' && b && b.brain && b.brain.phase === n && D.state().player && D.state().player.grounded !== undefined;
    }, 60, { wallMs: 120000 });
    // P5-108: the checkpoint start (Haru put on the phase start) is a camera cut: the settle window starts here.
    cut.at = now();
    cut.retries = bossRetries();
    await S.waitSim(0.2);
    return now();
  }
  D.region('gonzo', { op: 'remove' });
  D.region('rivals', { op: 'remove' });
  D.region('arena', { op: 'reset' });
  D.region('water', { level: 0 });
  D.region('waterZone', { remove: 'arena_current' });
  await S.freshStart('arena', 0.3);
  D.region('gonzo', { op: 'spawn', at: 'arena_low', fight: true });
  const r = D.region('gonzo', { op: 'brain', phase: n, placeHaru: true });
  if (!r || !r.brain) throw new Error(`the brain did not start: ${JSON.stringify(r)}`);
  await S.waitSim(0.2);
  return now();
}

// P5-108 (P5-033 amendment): in mission mode a checkpoint start or a knock out's respawn is a camera cut. Samples in the
// first CUT_SETTLE s after one are left out of every check (the camera settles from a cut, as P5-029's fresh cut rule);
// outside that window every rule stands. The staged runs (gonzo_cam) keep every sample.
const CUT_SETTLE = 0.75;
const cut = { at: -1e9, retries: 0, skipped: 0 };
function bossRetries() {
  const b = D.region('boss');
  return (b && b.brain && b.brain.retries) || 0;
}
/** Mission mode: a new knock out retry since the last frame starts the settle window again. */
function cutFrame() {
  if (!MISSION) return;
  const r = bossRetries();
  if (r !== cut.retries) {
    cut.retries = r;
    cut.at = now();
    note(`cut: knock out retry ${r}`);
  }
}
const inCut = () => !!MISSION && now() - cut.at < CUT_SETTLE - 1e-6;

/** Intersection (CSS px, more than 2 px each way) of two [x0, y0, x1, y1] boxes. */
const covers = (a, b) => Math.min(a[2], b[2]) - Math.max(a[0], b[0]) > 2 && Math.min(a[3], b[3]) - Math.max(a[1], b[1]) > 2;

const samples = [];
const sheets = [];
const charges = [];
const pointerS = { n: 0, shown: 0, miss: [] };

/** One sample: the probe, the HUD panels on Haru and Gonzo, Gonzo's move. */
function sample(n, t0) {
  const p = D.region('bossCam');
  if (!p) return null;
  if (inCut()) {
    cut.skipped++;
    return null;
  }
  const hud = D.ui('hudOverlap') || { items: [] };
  const hs = D.ui('state').hud || {};
  if (hs.boss) {
    gem.fight.n++;
    if (!hs.gemHidden) gem.fight.shown++;
  }
  const g = D.region('gonzo') || null;
  const pl = p.rig && p.rig.plan;
  const s = { t: r2(now() - t0), n, on: p.on, actors: [], hudOn: [], valve: p.valve, water: p.water, move: g ? `${g.act}:${g.phase}` : null, rig: pl ? `plan ${r2(pl.yaw)}/${pl.elev}/${pl.arm} loss ${pl.loss} turn ${JSON.stringify(p.rig.turn)} cam ${JSON.stringify(p.cam.pos)} rig ${JSON.stringify(p.rig.cam)} view ${JSON.stringify(p.rig.view)} arm ${p.rig.arm} lift ${p.rig.lift} wide ${p.rig.wide} sq ${p.rig.sq} fov ${p.cam.fov} haru ${JSON.stringify((p.actors[0] || {}).pos)} last ${JSON.stringify(p.rig.last)}` : 'no plan' };
  for (const a of p.actors) {
    s.actors.push({ id: a.id, kind: a.kind, dist: a.dist, ndc: a.ndc, safe: a.safe, front: a.front, whole: a.whole, px: a.px, pos: a.pos });
    // Haru: the HUD's own rule (P2-115: its drawn body box and every HUD element on it). Gonzo: his box from the probe.
    if (a.kind === 'haru') for (const o of hud.overlap || []) s.hudOn.push(`${typeof o === 'string' ? o : o.name || JSON.stringify(o)} on haru`);
    if (a.kind === 'gonzo') for (const it of hud.items || []) if (a.front && covers(a.px, it.rect)) s.hudOn.push(`${it.name} on ${a.id}`);
  }
  // P5-098: no rival's pips (and not the off screen pointer) over a status chip or the boss bar (the P5-099 verifier saw a
  // grunt's pips over the BOTTLE-CAP SHIELD chip's text).
  {
    const items = hud.items || [];
    const panels = items.filter((it) => /^chip:|^boss/.test(it.name));
    for (const it of items) if (/^foe:|^bossPointer$/.test(it.name)) for (const q of panels) if (covers(it.rect, q.rect)) s.hudOn.push(`${it.name} on ${q.name}`);
  }
  // P5-098: Gonzo out of the frame (behind the lens or his centre off screen): the HUD's pointer shows toward him.
  const gzo = s.actors.find((a) => a.kind === 'gonzo');
  if (gzo && (!gzo.front || Math.abs(gzo.ndc[0]) > 1 || Math.abs(gzo.ndc[1]) > 1)) {
    pointerS.n++;
    if (hs.bossPointer) pointerS.shown++;
    else if (pointerS.miss.length < 8) pointerS.miss.push(`p${n} ${s.t}s ndc ${JSON.stringify(gzo.ndc)} front ${gzo.front}`);
  }
  samples.push(s);
  // Charges: off screen at the telegraph's start, framed before he reaches Haru?
  const gz = s.actors.find((a) => a.kind === 'gonzo');
  const open = charges.length ? charges[charges.length - 1] : null;
  if (g && g.act === 'charge') {
    if (!open || open.done) charges.push({ n, at: s.t, offAtTell: gz ? !gz.safe : true, framedAt: gz && gz.safe ? s.t : null, done: false, reach: null });
    else if (open.framedAt === null && gz && gz.safe) open.framedAt = s.t;
    const c = charges[charges.length - 1];
    if (c.reach === null && gz && gz.dist <= 0.6) c.reach = s.t;
  } else if (open && !open.done) {
    open.done = true;
    if (open.reach === null) open.reach = s.t;
  }
  return s;
}

// P5-097: the light gem. Outside the fight (no brain) it shows, and at the darkest of a few arena spots it reads "Dark"
// (well under the 0.25 step, clear of its hysteresis); in the fight (every sample below) it is off: stealth plays no part
// in a boss fight.
const gem = { before: null, spots: [], fight: { n: 0, shown: 0 } };
if (!MISSION) {
  D.region('gonzo', { op: 'remove' });
  D.region('rivals', { op: 'remove' });
  let best = null;
  for (const anchor of ['arena_gap', 'arena_tunnel', 'arena_low', 'arena']) {
    if (!D.region('anchorPos', { name: anchor })) continue;
    await S.freshStart(anchor, 0.3);
    await S.waitSim(1.2);
    const h = D.ui('state').hud || {};
    const row = { anchor, gemHidden: h.gemHidden, label: h.lightLabel, light: Number(h.light), boss: !!h.boss };
    gem.spots.push(row);
    if (!best || row.light < best.light) best = row;
  }
  if (best) await S.freshStart(best.anchor, 0.3);
  await S.waitSim(1.2);
  const h = D.ui('state').hud || {};
  gem.before = { anchor: best && best.anchor, gemHidden: h.gemHidden, label: h.lightLabel, light: h.light, boss: !!h.boss };
  note(`gem before the fight: ${JSON.stringify(gem)}`);
  await S.shot('gonzo_cam_gem_nofight');
  if (gem.before.gemHidden !== false) throw new Error(`outside the fight the light gem should show: ${JSON.stringify(gem)}`);
  if (Number(gem.before.light) < 0.22 && gem.before.label !== 'Dark') throw new Error(`outside the fight, dark, the gem should read "Dark": ${JSON.stringify(gem)}`);
}

// P5-098 no snap: every sim step of every phase (and of the staged charges) the rig records the view's turn and pitch, the
// camera's move and the jump of Haru's NDC centre from the step before (`region('bossCam', {snap: 'take'})`, the most
// since the last take; a settle, Haru placed at a phase start or a knock out's retry, starts it again). Taken every frame.
// A cut (a snap) is a jump in one 1/60 s step: FAILS when the view turns more than SNAP.yaw rad, pitches more than
// SNAP.pitch, Haru's centre jumps more than SNAP.ndc NDC or the camera more than SNAP.cam m in one step.
// Iteration only: NEZUMI_QUERY=gonzoCamTrace=<phase or c>&gonzoCamTraceAt=<s> lists every take 1.2 s from that time.
const TRACE = new URLSearchParams(location.search).get('gonzoCamTrace');
const TRACE_AT = Number(new URLSearchParams(location.search).get('gonzoCamTraceAt') || 0);
// The limits sit over the eased moves by design (the orbit swing 3.4 rad/s plus the view turn's 3.0 rad/s cap: 0.107 rad a
// step) and well under any cut: the pops P5-098 fixed were 0.56 m and 0.2 rad of pitch in one step.
const SNAP = { yaw: 0.15, pitch: 0.12, ndc: 0.25, cam: 0.25 };
const waterF = { n: 0, max: 0, out: 0 };
const snap = { steps: 0, yaw: { v: 0, at: '' }, pitch: { v: 0, at: '' }, ndc: { v: 0, at: '' }, cam: { v: 0, at: '' }, over: [] };
const track = {
  reset() {
    D.region('bossCam', { snap: 'take' });
  },
  frame(n, t0) {
    const sn = D.region('bossCam', { snap: 'take' });
    const p = D.region('bossCam');
    if (TRACE && String(n) === TRACE && now() - t0 >= TRACE_AT && now() - t0 < TRACE_AT + 1.2) (snap.trace || (snap.trace = [])).push(`trace ${r2(now() - t0)} ${JSON.stringify(sn)} plan ${JSON.stringify(p && p.rig.plan)} turn ${JSON.stringify(p && p.rig.turn)} on ${p && p.rig.on} view ${JSON.stringify(p && p.rig.view)} arm ${p && p.rig.arm} lift ${p && p.rig.lift} sq ${p && p.rig.sq} haru ${JSON.stringify(p && p.actors[0].ndc)} feet ${JSON.stringify(p && p.actors[0].pos)} cam ${JSON.stringify(p && p.cam)} rig ${JSON.stringify(p && p.rig.cam)} g ${JSON.stringify(D.region('gonzo') && [D.region('gonzo').act, D.region('gonzo').phase])} valve ${JSON.stringify(p && p.valve)} wide ${p && p.rig.wide}`);
    if (sn && sn.steps) {
      snap.steps += sn.steps;
      const at = `p${n} ${r2(now() - t0)}s`;
      for (const k of ['yaw', 'pitch', 'ndc', 'cam']) {
        if (sn[k] > snap[k].v) snap[k] = { v: sn[k], at };
        if (sn[k] > SNAP[k] && snap.over.length < 12) snap.over.push(`${at} ${k} ${sn[k]} (plan ${JSON.stringify(p && p.rig.plan)} turn ${JSON.stringify(p && p.rig.turn)} wide ${p && p.rig.wide} arm ${p && p.rig.arm} ids ${p && p.rig.last ? p.rig.last.ids.join(';') : ''} out ${p && p.rig.last ? JSON.stringify(p.rig.last.out) : ''} why ${sn.why || ''})`);
      }
    }
    if (p && p.water && p.water.swim) {
      waterF.n++;
      const m = p.water.front ? Math.max(Math.abs(p.water.ndc[0]), Math.abs(p.water.ndc[1])) : 9;
      if (m > waterF.max) waterF.max = Math.round(m * 1000) / 1000;
      if (m > 1) waterF.out++;
    }
    return p;
  },
};

// P5-098 attempt 2, the staged drop leg: phase 3's flood, Gonzo on the walkway north, Haru sprinting off the walkway's inner
// edge by the NW ramp into the water (the loaded run's pop: the ledge drop framing cut the arm 1.6 to 1.15 m and lifted the
// view 0.3 rad in one step), and beside the ramp's side (a lean cut as he dropped moved the camera 0.42 m). Each run's every
// sim step goes through the no snap check. Iteration and negative control: NEZUMI_QUERY=gonzoCamOnly=drop runs only this
// leg; with gonzoCamRaw=1 (the boss rules of attempt 2 off: the drop framing, no elevation or move rate cap) it must fail.
const RAW = new URLSearchParams(location.search).get('gonzoCamRaw') === '1';
const ONLY = new URLSearchParams(location.search).get('gonzoCamOnly');
const drops = [];
async function dropLeg() {
  if (RAW) D.region('bossCam', { raw: true });
  const A = D.region('arena');
  for (const deg of [214, 216, 224, 228]) {
    const t0 = await startAt(3);
    const a = (deg * Math.PI) / 180;
    const feet = [A.center[0] + 6.3 * Math.sin(a), 0.6, A.center[1] + 6.3 * Math.cos(a)];
    const tgt = [A.center[0] + 3.6 * Math.sin(a), A.center[1] + 3.6 * Math.cos(a)];
    const yaw = Math.atan2(A.center[0] - feet[0], A.center[1] - feet[2]);
    D.region('gonzo', { op: 'place', at: [-12.5, 0.6, -25.6], yaw: 0 });
    D.region('cameraPlace', { feet, yaw, camYaw: yaw });
    await S.waitSim(1.2);
    track.reset();
    const over0 = snap.over.length;
    const k0 = { cam: snap.cam, pitch: snap.pitch };
    snap.cam = { v: 0, at: '' };
    snap.pitch = { v: 0, at: '' };
    D.input('sprint', true);
    let swam = false;
    for (let i = 0; i < 150; i++) {
      const pp = player().pos;
      const cy = D.region('cameraYaw') || 0;
      const dx = tgt[0] - pp[0];
      const dz = tgt[1] - pp[2];
      const L = Math.hypot(dx, dz);
      D.input('move', L < 0.2 ? [0, 0] : [(dx / L) * -Math.cos(cy) + (dz / L) * Math.sin(cy), (dx / L) * Math.sin(cy) + (dz / L) * Math.cos(cy)]);
      await S.frames(1);
      track.frame('d', t0);
      if (player().mode === 'swim') swam = true;
    }
    D.input('move', [0, 0]);
    D.input('sprint', false);
    drops.push({ deg, swam, cam: snap.cam.v, pitch: snap.pitch.v, over: snap.over.length - over0, end: r2(player().pos) });
    if (k0.cam.v > snap.cam.v) snap.cam = k0.cam;
    if (k0.pitch.v > snap.pitch.v) snap.pitch = k0.pitch;
    D.region('gonzo', { op: 'brain', on: false });
  }
  if (RAW) D.region('bossCam', { raw: false });
  note(`drop leg ${JSON.stringify(drops)}`);
}
if (ONLY === 'drop') {
  await dropLeg();
  const bad = drops.filter((d) => !d.swam);
  if (snap.over.length || bad.length) throw new Error(`${RAW ? 'NEGATIVE CONTROL (gonzoCamRaw): ' : ''}drop leg: ${snap.over.length} snaps over ${JSON.stringify(SNAP)}${bad.length ? `, ${bad.length} runs never swam` : ''}: ${snap.over.slice(0, 6).join(' | ')} || ${JSON.stringify(drops)}`);
  return { ok: true, log, summary: { drops, snap, sheets: [] }, metrics: { snapCam: snap.cam.v, snapPitch: snap.pitch.v } };
}

const phases = [];
await D.gonzoBot({ phase: 1, arena: botArena(), timeout: 0 });
// Iteration only: NEZUMI_QUERY=gonzoCamPhases=2 (or 1,3) runs only those phases (the check needs all three).
const PHASES = (new URLSearchParams(location.search).get('gonzoCamPhases') || '1,2,3').split(',').map(Number).filter((x) => x >= 1 && x <= 3);
for (const n of PHASES) {
  const t0 = await startAt(n);
  if (FIXED) {
    const c = D.region('arena').center;
    D.region('bossCam', { fixed: { pos: [c[0], 2.4, c[1] - 6.4], target: [c[0], 0, c[1] + 0.6] } });
  }
  const limit = n === 1 ? 100 : n === 2 ? 130 : 160;
  let done = null;
  // P5-098: phase 3 plays the bot's swim leg (down a ramp into the flood after valve B, about 2 s swimming, back out),
  // so the water line check has swim samples.
  const bot = D.gonzoBot({ phase: n, arena: botArena(), timeout: limit, ...(n === 3 ? { swimLeg: true } : {}) }).then((r) => {
    done = r;
  });
  let nextSample = now();
  let nextStill = now() + 1;
  let k = 0;
  const stills = [];
  const first = samples.length;
  track.reset();
  while (!done) {
    cutFrame();
    track.frame(n, t0);
    if (now() >= nextSample - 1e-6) {
      sample(n, t0);
      nextSample += SAMPLE;
      if (nextSample < now()) nextSample = now() + SAMPLE;
    }
    if (now() >= nextStill && k < 60) {
      k++;
      nextStill += STILL;
      const name = `${MISSION ? MISSION.toLowerCase() + '_framing' : 'gonzo_cam'}_p${n}_${String(k).padStart(2, '0')}`;
      const s = samples[samples.length - 1];
      stills.push({ name, t: s ? s.t : r2(now() - t0), s });
      await S.shot(name);
    }
    await S.frames(1);
  }
  await bot;
  sample(n, t0);
  if (!done.ok) throw new Error(`phase ${n}: the bot did not clear it (${done.reason}) | ${done.log.slice(-10).join(' | ')}`);
  phases.push({ n, sim: r2(done.sim), samples: samples.length - first, from: samples[first] ? samples[first].t : null, to: samples[samples.length - 1].t });
  note(`phase ${n}: ${JSON.stringify(phases[phases.length - 1])}`);
  // The sheet: 6 stills a row (18 s), each tile's label the time and who is in the safe box.
  const rows = [];
  for (let i = 0; i < stills.length; i += 6) {
    const part = stills.slice(i, i + 6);
    rows.push({
      label: `phase ${n}  ${part[0].t.toFixed(0)}-${(part[part.length - 1].t + STILL).toFixed(0)} s`,
      sub: part.map((x) => (x.s ? `${x.t.toFixed(1)}: ${x.s.actors.filter((a) => a.kind === 'haru' || a.dist <= RANGE).map((a) => `${a.kind[0]}${a.safe ? '' : '!'}`).join('')}` : '')).join('  '),
      shots: part.map((x) => x.name),
    });
  }
  sheets.push({
    name: `sheet_${MISSION ? MISSION.toLowerCase() + '_framing' : 'gonzo_cam'}_p${n}`,
    title: `Boss camera${MISSION ? ` in ${MISSION}` : ''}, phase ${n}${FIXED ? ' (negative control: fixed arena camera)' : ''}`,
    subtitle: `a still every ${STILL} s of sim (the probe samples every ${SAMPLE} s); sub line: h Haru, g Gonzo, g grunts within ${RANGE} m, ! out of the safe box`,
    times: Array.from({ length: 6 }, (_, j) => `+${j * STILL} s`),
    tile: [320, 180],
    rows,
  });
  if (!MISSION) D.region('gonzo', { op: 'brain', on: false });
}
// P5-098 the staged charges from beyond the screen's edge: phase 1 just started (Haru placed, the camera settled on the
// fight), Gonzo is put 3 to 4.5 m from Haru off screen (to the left, to the right, behind the camera) and sent on a charge
// at once. Every frame: when he is first in the safe box (framed), when he reaches Haru (0.6 m) or his run ends. FAILS
// when he is not off screen at the tell (staging), or not framed before he reaches Haru. The no snap check runs on these
// frames too (the hardest swing). Stills: the tell (the off screen pointer), framed, the reach.
const staged = [];
for (const [label, bearing] of MISSION ? [] : [['left', -1.9], ['right', 1.9], ['behind', 2.75]]) {
  const t0 = await startAt(1);
  track.reset();
  // 0.8 s of the camera on the fight (12 frames of 4 steps), inside his 1.2 s rest at a phase start.
  for (let i = 0; i < 12; i++) {
    track.frame('c', t0);
    await S.frames(1);
  }
  const A = D.region('arena');
  const p0 = D.region('bossCam');
  const h = p0.actors[0].pos;
  const cam = p0.cam.pos;
  const g0 = D.region('gonzo');
  const fwd = Math.atan2(h[0] - cam[0], h[2] - cam[2]);
  let at = null;
  for (const d of [4.5, 4, 3.5, 3]) {
    for (const k of [0, 1, -1, 2, -2]) {
      const a = fwd + bearing + k * 0.15;
      const q = [h[0] + Math.sin(a) * d, g0.feet ? g0.feet[1] : h[1], h[2] + Math.cos(a) * d];
      if (Math.hypot(q[0] - A.center[0], q[2] - A.center[1]) < A.walk.r0 - 0.6) {
        at = q;
        break;
      }
    }
    if (at) break;
  }
  if (!at) throw new Error(`staged charge ${label}: no spot on the low ring (haru ${JSON.stringify(h)}, cam ${JSON.stringify(cam)})`);
  D.region('gonzo', { op: 'place', at, yaw: Math.atan2(h[0] - at[0], h[2] - at[2]) });
  const pa = D.region('bossCam');
  const gz0 = pa.actors.find((a) => a.kind === 'gonzo');
  const mv = D.region('gonzo', { op: 'move', move: 'charge' });
  if (mv && mv.error) throw new Error(`staged charge ${label}: ${JSON.stringify(mv)}`);
  const c = { label, at: at.map(r2), dist: gz0 ? gz0.dist : null, ndc0: gz0 ? gz0.ndc : null, off: gz0 ? !gz0.safe : null, behind: gz0 ? !gz0.front : null, framedAt: null, reach: null, pointer0: null, pointerOff: 0, offFrames: 0 };
  const c0 = now();
  let shotK = 0;
  for (let i = 0; i < 300; i++) {
    await S.frames(1);
    const p = track.frame('c', t0);
    const g = D.region('gonzo');
    const gz = p && p.actors.find((a) => a.kind === 'gonzo');
    const hs = D.ui('state').hud || {};
    const pt = hs.bossPointer || null;
    if (i === 0) c.pointer0 = pt;
    const offNow = gz && (!gz.front || Math.abs(gz.ndc[0]) > 1 || Math.abs(gz.ndc[1]) > 1);
    if (offNow) {
      c.offFrames++;
      if (!pt) c.pointerOff++;
    }
    const t = r2(now() - c0);
    if (c.framedAt === null && gz && gz.safe) c.framedAt = t;
    if (i === 0 || (shotK === 1 && c.framedAt !== null)) {
      shotK++;
      await S.shot(`gonzo_cam_charge_${label}_${shotK}`);
    }
    if (c.reach === null && ((gz && gz.dist <= 0.6) || !g || g.act !== 'charge' || g.phase === 'recover')) {
      c.reach = t;
      c.reachDist = gz ? gz.dist : null;
      await S.shot(`gonzo_cam_charge_${label}_3`);
      break;
    }
  }
  staged.push(c);
  note(`staged charge ${JSON.stringify(c)}`);
  D.region('gonzo', { op: 'brain', on: false });
}
if (FIXED) D.region('bossCam', { fixed: false });
if (!MISSION) await dropLeg();

// ---- The checks over every sample.
const per = {};
let haruOut = [];
const hudHits = [];
const valveS = { n: 0, out: [] };
const waterS = { n: 0, out: [] };
for (const s of samples) {
  for (const a of s.actors) {
    if (a.kind === 'haru') {
      if (!a.safe || !a.front) haruOut.push(`p${s.n} ${s.t}s ndc ${JSON.stringify(a.ndc)} front ${a.front} ${s.rig}`);
      continue;
    }
    if (a.dist > RANGE) continue;
    const e = per[a.id] || (per[a.id] = { kind: a.kind, n: 0, ok: 0, miss: [] });
    e.n++;
    if (a.safe) e.ok++;
    else e.miss.push(`p${s.n} ${s.t}s ${a.dist}m ndc ${JSON.stringify(a.ndc)} at ${JSON.stringify(a.pos)} ${s.move} ${s.rig}`);
  }
  if (s.hudOn.length) hudHits.push(`p${s.n} ${s.t}s ${s.hudOn.join(', ')} haru ${JSON.stringify((s.actors[0] || {}).ndc)} box ${JSON.stringify((s.actors[0] || {}).px)} ${s.move} ${s.rig}`);
  if (s.valve) {
    valveS.n++;
    if (!s.valve.safe) valveS.out.push(`p${s.n} ${s.t}s ${JSON.stringify(s.valve.ndc)}`);
  }
  if (s.water && s.water.swim) {
    waterS.n++;
    if (!s.water.front || Math.abs(s.water.ndc[0]) > 1 || Math.abs(s.water.ndc[1]) > 1) waterS.out.push(`p${s.n} ${s.t}s ${JSON.stringify(s.water.ndc)}`);
  }
}
const rows = Object.entries(per).map(([id, e]) => ({ id, kind: e.kind, n: e.n, ok: e.ok, share: e.n ? Math.round((e.ok / e.n) * 10000) / 100 : 100, miss: e.miss.slice(0, 8) }));
const all = rows.reduce((a, r) => ({ n: a.n + r.n, ok: a.ok + r.ok }), { n: 0, ok: 0 });
const haruN = samples.length;
const offCharges = charges.filter((c) => c.offAtTell);
const lateCharges = offCharges.filter((c) => c.framedAt === null || (c.reach !== null && c.framedAt > c.reach));
const lateStaged = staged.filter((c) => !c.off || c.framedAt === null || c.framedAt > c.reach);
const pointerMiss = staged.reduce((a, c) => a + c.pointerOff, 0) + (pointerS.n - pointerS.shown);
const summary = {
  fixed: FIXED,
  samples: haruN,
  every: SAMPLE,
  phases,
  haru: { n: haruN, ok: haruN - haruOut.length, share: Math.round(((haruN - haruOut.length) / Math.max(1, haruN)) * 10000) / 100, out: haruOut.slice(0, 10) },
  actors: rows,
  others: { n: all.n, ok: all.ok, share: all.n ? Math.round((all.ok / all.n) * 10000) / 100 : 100 },
  hud: { hits: hudHits.length, first: hudHits.slice(0, 10) },
  valve: { n: valveS.n, out: valveS.out.length, first: valveS.out.slice(0, 6) },
  water: { n: waterS.n, out: waterS.out.length, first: waterS.out.slice(0, 6) },
  waterFrames: waterF,
  snap: { ...snap, limits: SNAP },
  drops,
  staged,
  pointer: pointerS,
  gem,
  cut: { settle: MISSION ? CUT_SETTLE : 0, skipped: cut.skipped },
  charges: { n: charges.length, offAtTell: offCharges.length, late: lateCharges.length, list: charges.slice(0, 12).map((c) => `p${c.n} ${c.at}s off ${c.offAtTell} framed ${c.framedAt} reach ${c.reach}`) },
  sheets,
};
note(`summary ${JSON.stringify({ ...summary, sheets: undefined })}`);
const fails = [];
if (haruOut.length) fails.push(`Haru out of the safe box in ${haruOut.length} of ${haruN} samples: ${haruOut.slice(0, 6).join(' | ')}`);
for (const r of rows) if (r.share < 98) fails.push(`${r.id} in the safe box in ${r.share}% of ${r.n} samples within ${RANGE} m (want 98%): ${r.miss.slice(0, 6).join(' | ')}`);
if (hudHits.length) fails.push(`the HUD covers Haru or Gonzo in ${hudHits.length} samples: ${hudHits.slice(0, 6).join(' | ')}`);
if (valveS.n && valveS.out.length / valveS.n > 0.02) fails.push(`the valve out of the safe box in ${valveS.out.length} of ${valveS.n} turn samples: ${valveS.out.slice(0, 4).join(' | ')}`);
if (waterS.out.length) fails.push(`the water line off screen in ${waterS.out.length} of ${waterS.n} swim samples: ${waterS.out.slice(0, 4).join(' | ')}`);
if (gem.fight.shown > 0) fails.push(`the light gem shows in ${gem.fight.shown} of ${gem.fight.n} fight samples (P5-097: off in a boss fight)`);
if (lateCharges.length) fails.push(`${lateCharges.length} of ${offCharges.length} charges from off screen not framed before he reached Haru: ${lateCharges.slice(0, 4).map((c) => `p${c.n} ${c.at}s framed ${c.framedAt} reach ${c.reach}`).join(' | ')}`);
if (!waterF.n) fails.push('P5-098: the swim leg never swam in phase 3 (no swim frames)');
if (waterF.out) fails.push(`the water line off screen in ${waterF.out} of ${waterF.n} swim frames (max ${waterF.max} NDC)`);
if (snap.over.length) fails.push(`snap: ${snap.over.length}+ frames over the limits ${JSON.stringify(SNAP)}: ${snap.over.slice(0, 6).join(' | ')}`);
if (lateStaged.length) fails.push(`${lateStaged.length} of ${staged.length} staged charges from off screen not framed before he reached Haru: ${lateStaged.map((c) => `${c.label} off ${c.off} ndc0 ${JSON.stringify(c.ndc0)} framed ${c.framedAt} reach ${c.reach}`).join(' | ')}`);
if (pointerMiss) fails.push(`the off screen pointer hidden in ${pointerMiss} frames or samples with Gonzo out of frame: ${pointerS.miss.join(' | ')}`);
if (fails.length) throw new Error(`${FIXED ? 'NEGATIVE CONTROL (fixed arena camera): ' : ''}${fails.join(' || ')} || summary ${JSON.stringify({ samples: haruN, haru: summary.haru.share, actors: rows.map((r) => `${r.id} ${r.share}%/${r.n}`), others: summary.others, hud: hudHits.length, valve: summary.valve, water: summary.water, waterFrames: waterF, snap: summary.snap, staged, pointer: pointerS, charges: summary.charges })}`);
return { ok: true, log, summary, metrics: { gemFightShown: gem.fight.shown, samples: haruN, haru: summary.haru.share, others: summary.others.share, hud: hudHits.length, valveOut: valveS.out.length, chargesLate: lateCharges.length, swimFrames: waterF.n, waterMax: waterF.max, snapYaw: snap.yaw.v, snapPitch: snap.pitch.v, snapNdc: snap.ndc.v, snapCam: snap.cam.v, stagedLate: lateStaged.length, pointerMiss } };
