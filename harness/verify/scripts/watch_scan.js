// P7-294 "human scanning": a watcher's scan reads in the world, not only on the HUD panel. Page-side: the body of an async
// function. `window.__watchScan = {scene: 'm11' | 'lab'}` (set by the scenario). Debug placement only (cameraPlace puts the
// rat and the camera: no look input, so the player does not own the view and the nudge may run); the rat stands still.
//   m11  M11 from cp_duct (the bagman counting at his desk). Two views of one full glance cycle each: from the steel cabinet
//        over his desk ("cab") and from the staff room floor by the door, the desk between ("floor", step 6's view: only his
//        shoes show under the desk). Frames at fixed offsets from his glance (counting, the stir, head up, the sweep, back down),
//        each with and without the HUD. Then the nudge: the rat on the floor, the camera turned away from him; his next look
//        turns the view toward him (cameraInfo.attend, his head on screen); after one look input (the player owns the yaw) his
//        next look does not.
//   lab  stealth_lab_staff (the lab's bagman at the table), the staff and the customer removed: one cycle from the floor.
// Checks (FAIL): ai:scan beat, look, release in order each cycle; the cues logged in the audio log (cough at the beat, the
// murmur and the rising swell at the look, the release); the HUD watch meter matches the world each frame (shut and green
// while he counts, amber "About to look up" with a slit eye at the stir, open amber "Looking up" while he looks, the ring
// draining); the look cone drawn only while he looks; the sweep visible (head yaw both ways); the nudge on, then off.
const D = window.__nezumi.debug;
const S = window.__sim;
const cfg = window.__watchScan || { scene: 'm11' };
const scene = cfg.scene === 'lab' ? 'lab' : 'm11';
// Negative control (`old: true`): the old read (region scanOld); the shots are named p7_294_old_*, and the run passes only when
// the checks below catch it.
const old = cfg.old === true;
const pre = old ? 'p7_294_old' : 'p7_294';
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const watch = () => D.ui('state').hud.watch;
const ID = 'bagman';
const man = () => {
  const g = D.region('aiState', { id: ID });
  return Array.isArray(g) ? g[0] : undefined;
};
const r2 = (n) => Math.round(n * 100) / 100;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const hudEl = () => document.querySelector('.hud');
const hud = (on) => {
  const h = hudEl();
  if (h) h.style.visibility = on ? '' : 'hidden';
};
const audioIds = [];
const drainAudio = () => {
  const a = D.audio('log');
  const evs = a && Array.isArray(a.events) ? a.events : [];
  for (const e of evs) {
    const id = e.id || (e.data && e.data.id);
    if (typeof id === 'string' && id.startsWith('sfx_watcher_')) audioIds.push({ t: r2(S.clock().t), id, gain: e.gain ?? null });
  }
};
const until = (what, fn, simSec = 40) => S.until(what, () => {
  drainAudio();
  return fn();
}, simSec, { ctx: () => JSON.stringify({ man: man() && { state: man().state, counting: man().counting, scan: man().scan } }) });

// Where he is and where the rat stands.
const SCENES = {
  m11: {
    head: [18.55, 1.2, 9.85],
    views: [
      { name: 'cab', feet: [19.32, 1.8, 8.45], pitch: 0.32 },
      { name: 'floor', feet: [16.6, 0, 9.0], pitch: 0.12 },
    ],
    nudgeFeet: [16.6, 0, 9.0],
  },
  lab: {
    head: [0, 1.24, 0.78],
    views: [{ name: 'floor', feet: [-2.2, 0, 1.0], pitch: 0.16 }],
    nudgeFeet: null,
  },
};
const SC = SCENES[scene];

/** His head's screen point is clear of the rat's drawn body box (by 30 px) and in the frame's middle band. */
const headClear = () => {
  const c = D.region('cameraSees', { point: SC.head });
  const sp = D.region('screenOf', { points: [SC.head] });
  const pt = sp && sp.pts ? sp.pts[0] : null;
  const r = D.region('ratBox');
  const h = sp ? sp.h : 720;
  const w = sp ? sp.w || 1280 : 1280;
  const clear = !r || !pt || pt.x < r.x0 - 30 || pt.x > r.x1 + 30 || pt.y < r.y0 - 30 || pt.y > r.y1 + 30;
  return !!c && !c.blocked && !!pt && pt.on && clear && pt.y > 0.2 * h && pt.y < 0.7 * h && pt.x > 0.15 * w && pt.x < 0.85 * w;
};
/** The rat at `feet`, the camera looking at his head (off the line a little so the rat does not cover him). */
const placeView = async (v) => {
  const yaw = Math.atan2(SC.head[0] - v.feet[0], SC.head[2] - v.feet[2]);
  for (const off of [0.3, -0.3, 0.45, -0.45, 0.6, -0.6]) {
    for (const pitch of [v.pitch, v.pitch + 0.15, v.pitch + 0.3, v.pitch - 0.12]) {
      D.region('cameraPlace', { feet: v.feet, yaw, camYaw: yaw + off, pitch });
      await S.frames(4);
      if (headClear()) {
        note(`${v.name}: camera off ${off} pitch ${pitch}`);
        return;
      }
    }
  }
  D.region('cameraPlace', { feet: v.feet, yaw, camYaw: yaw + 0.3, pitch: v.pitch });
  note(`${v.name}: no clear view of his head`);
};

/** Seconds from the start of his current or next glance (negative while he counts; NaN when he is not counting calm). */
const rel = () => {
  const b = man();
  const c = b && b.counting;
  if (!c) return NaN;
  return b.age - c.start;
};

const OFFSETS = [-1.6, -0.5, 0.35, 0.9, 1.5, 2.1];
const frames = [];

/** One glance cycle from view `v`: frames at OFFSETS from the glance start (with and without the HUD), then back down. */
const cycle = async (v) => {
  // A glance far enough ahead to catch the counting frame.
  await until(`${v.name}: counting with time to his glance`, () => {
    const c = man()?.counting;
    return !!c && c.why === null && c.eyesDown && c.left > 2.2 && c.left < 4.5;
  }, 30);
  const winStart = man().counting.start;
  const winEnd = man().counting.end;
  const span = winEnd - winStart;
  const tMark = S.clock().t;
  const offs = OFFSETS.map((o) => (o > span - 0.15 ? null : o)).filter((o) => o !== null);
  offs.push(span + 0.8);
  let i = 0;
  for (const o of offs) {
    await until(`${v.name}: ${o}s from his glance`, () => {
      const b = man();
      return !!b && b.age - winStart >= o;
    }, 12);
    const b = man();
    const w = watch();
    const f = { view: v.name, i, rel: r2(b.age - winStart), counting: b.counting, scan: b.scan, yaw: b.yaw, bodyYaw: b.bodyYaw, watch: w };
    frames.push(f);
    const name = `${pre}_${scene}_${v.name}_${i}`;
    hud(true);
    await S.shot(name);
    hud(false);
    await S.shot(`${name}_nohud`);
    hud(true);
    note(`${name}: rel ${f.rel} scan ${JSON.stringify(b.scan)} lift ${b.counting.lift} watch ${JSON.stringify({ phase: w.phase, band: w.band, label: w.label, open: w.open, ring: w.ring, stir: w.stir })}`);
    i++;
  }
  drainAudio();
  const evs = D.events().filter((e) => e.t >= tMark && e.type === 'ai:scan' && e.data && e.data.id === ID);
  return { evs, span, tMark };
};

try {
  D.timeScale(1);
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('scanOld', { on: old });
  if (scene === 'm11') {
    const m0 = D.mission('state');
    if (m0.id !== 'M11') return fail(`not M11: ${m0.id}`);
  } else {
    // Only the bagman: the staff and the customer out (they walk loops round the table).
    const all = D.region('aiState') || [];
    for (const g of all) if (g.id !== ID) D.region('aiRemove', { id: g.id });
  }
  await until('the bagman at his desk', () => man()?.seated === true && !!man()?.counting, 15);
  D.audio('log');
  const checks = [];
  for (const v of SC.views) {
    await placeView(v);
    await S.waitSim(0.5);
    const c = await cycle(v);
    const phases = c.evs.map((e) => e.data.phase);
    note(`${v.name}: ai:scan ${JSON.stringify(c.evs.map((e) => ({ t: r2(e.t), ...e.data })))}`);
    checks.push({ view: v.name, phases, near: c.evs.every((e) => e.data.near) });
  }

  // ---- The nudge (M11): the camera turned away from him on the floor; his next look turns it toward him.
  let nudge = null;
  if (SC.nudgeFeet && !old) {
    const feet = SC.nudgeFeet;
    const toward = Math.atan2(SC.head[0] - feet[0], SC.head[2] - feet[2]);
    const away = wrap(toward + 1.9);
    await until('counting, time to his glance', () => {
      const c = man()?.counting;
      return !!c && c.why === null && c.left > 2.0 && c.left < 6;
    }, 30);
    D.region('cameraPlace', { feet, yaw: away, camYaw: away, pitch: 0.15 });
    await S.frames(6);
    const before = D.region('screenOf', { points: [SC.head] }).pts[0];
    await until('his look', () => man()?.scan?.phase === 'look', 12);
    let turned = 0;
    let on = false;
    for (let k = 0; k < 120; k++) {
      await S.frames(1);
      const a = D.region('cameraInfo').attend;
      if (a && a.on) on = true;
      turned += Math.abs(a ? a.turn : 0);
    }
    const after = D.region('screenOf', { points: [SC.head] }).pts[0];
    await S.shot(`${pre}_m11_nudge`);
    // The player owns the yaw: one small look input, then the same setup.
    await until('counting again', () => {
      const c = man()?.counting;
      return !!c && c.why === null && c.left > 2.0 && c.left < 6;
    }, 30);
    D.region('cameraPlace', { feet, yaw: away, camYaw: away, pitch: 0.15 });
    D.input('look', [0.05, 0]);
    await S.frames(2);
    D.input('look', [0, 0]);
    await S.frames(4);
    const own = D.region('cameraInfo').wallPull.lookOwn;
    await until('his next look', () => man()?.scan?.phase === 'look', 12);
    let turnedOwn = 0;
    for (let k = 0; k < 120; k++) {
      await S.frames(1);
      const a = D.region('cameraInfo').attend;
      turnedOwn += Math.abs(a ? a.turn : 0);
    }
    nudge = { before, after, on, turned: r2(turned), own, turnedOwn: r2(turnedOwn) };
    note(`nudge ${JSON.stringify(nudge)}`);
  }
  drainAudio();
  note(`audio ${JSON.stringify(audioIds)}`);

  const verdict = check(checks, nudge);
  if (old) return verdict ? { ok: true, log, summary: { scene, negativeControl: 'caught', reason: verdict } } : fail('the negative control (old read) passed the checks');
  if (verdict) return fail(verdict);
  return { ok: true, log, summary: { scene, frames: frames.length, audio: [...new Set(audioIds.map((a) => a.id))], nudge, checks } };
} catch (e) {
  return fail(`${String(e && e.message ? e.message : e)}`);
} finally {
  D.region('scanOld', { on: false });
  hud(true);
  D.input('look', [0, 0]);
  D.input('move', [0, 0]);
  D.timeScale(1);
}

/** The checks: null when all hold, else the first problem. */
function check(checks, nudge) {
  for (const c of checks) {
    const want = ['beat', 'look', 'release'];
    const got = c.phases.filter((p, k) => p !== c.phases[k - 1]);
    if (want.some((p) => !got.includes(p)) || got.indexOf('beat') > got.indexOf('look') || got.indexOf('look') > got.indexOf('release')) return (`${c.view}: ai:scan phases ${JSON.stringify(c.phases)} (want beat, look, release)`);
    if (!c.near) return (`${c.view}: a scan edge with the rat not near him`);
  }
  const ids = new Set(audioIds.map((a) => a.id));
  for (const id of ['sfx_watcher_cough', 'sfx_watcher_hm_murmur', 'sfx_watcher_tension_rise', 'sfx_watcher_tension_release']) if (!ids.has(id)) return (`no ${id} in the audio log: ${JSON.stringify(audioIds)}`);
  for (const f of frames) {
    const w = f.watch;
    const s = f.scan;
    const c = f.counting;
    const tag = `${f.view} ${f.i} (rel ${f.rel})`;
    if (!w || !w.shown) return (`${tag}: no watch meter`);
    if (!s) return (`${tag}: no scan info`);
    if (s.phase === 'count') {
      if (w.phase !== 'down' || w.band !== 'green' || w.open > 0.05 || s.wash.drawn) return (`${tag}: counting, but ${JSON.stringify({ w, s })}`);
    } else if (s.phase === 'beat') {
      if (w.phase !== 'down' || !w.stir || w.band !== 'amber' || w.label !== 'About to look up' || w.open < 0.1 || w.open > 0.45 || s.wash.drawn) return (`${tag}: the stir, but ${JSON.stringify({ w, s })}`);
      if (s.beat < 0.3) return (`${tag}: the stir pose is not on: ${JSON.stringify(s)}`);
    } else if (s.phase === 'look') {
      if (w.phase !== 'up' || w.band !== 'amber' || w.label !== 'Looking up' || w.open < 0.35) return (`${tag}: looking, but ${JSON.stringify({ w, s })}`);
      if (c.lift > 0.5 && !s.wash.drawn) return (`${tag}: looking up with no look cone: ${JSON.stringify(s)}`);
    }
    if (w.ring < 0 || w.ring > 1) return (`${tag}: ring ${w.ring}`);
  }
  // The sweep goes both ways in a look (its drawn yaw), and never shows in the gaze the senses use.
  const sweeps = frames.filter((f) => f.scan.phase === 'look').map((f) => f.scan.sweep);
  if (!(Math.max(...sweeps) > 0.12 && Math.min(...sweeps) < -0.12)) return (`the sweep does not go both ways: ${JSON.stringify(sweeps)}`);
  if (nudge) {
    if (!nudge.on || nudge.turned < 0.3) return (`the nudge did not turn the view toward him: ${JSON.stringify(nudge)}`);
    if (!nudge.after || !nudge.after.on) return (`his head is not on screen after the nudge: ${JSON.stringify(nudge)}`);
    if (!nudge.own || nudge.turnedOwn > 0.001) return (`the nudge ran while the player owned the view: ${JSON.stringify(nudge)}`);
  }
  return null;
}
