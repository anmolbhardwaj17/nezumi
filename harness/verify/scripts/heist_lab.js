// P5-015 heist toolkit in heist_lab (GAME.md "Chapter 4 systems", Heist toolkit), the debug mission HEISTLAB. Page side: the
// body of an async function; the scenario runs in lockstep. Haru is driven ONLY through debug.input (the stick, interact);
// staging is the mission start, the save reset (a fresh code drawn into the save) and the still camera poses.
//   Run A: in through vent_a (heist:entry vent_a), the either-order pair drawer FIRST: interact at the desk's bottom drawer
//          (drawer:pull, drawer:open 1 s later, the key showing), then the code on the pad by standing still on each plate in
//          turn (keypad:digit x4, keypad:ok, the door slides), then into the evidence room (the mission completes).
//   Run B: a restart, in through vent_b (heist:entry vent_b), the pair keypad FIRST: the code's first digit, then # (a wrong
//          step: keypad:wrong, the entry reset to 0 typed), then * and a wrong digit (three wrongs in a row: heist:alarm),
//          the nearest officer walks in from the guard room to look at the pad (Haru waits on the pad), then the code
//          (keypad:ok), then the drawer (drawer:open), then the evidence room.
// The bot reads the code from region('heist') (a player has it from Mori's page in M26) and plate spots from it.
// Framing (the camera rule, Anmol 2026-10-29): every 0.25 s of sim from the first press of interact at the drawer and the
// first step onto the pad to 0.5 s after each opens: Haru whole in the frame; at the pad the plate under him and the next
// one he goes to on screen; at the drawer its handle and the item on screen; the officer (moving, from off screen into the
// lens) sampled from the alarm to his stop: the lens never inside him, he never hides Haru, and he is in the frame by his
// stop. Stills every 0.5 s (sheet_heist_frames).
// Negative control: NEZUMI_QUERY=heistcamneg=1 turns the camera away from the pad for 1 s of sim in the middle of run A's
// code entry (a still camera pose at the west wall): the framing check must FAIL.
const D = window.__nezumi.debug;
const S = window.__sim;
const NEG = /[?&]heistcamneg=1/.test(location.search) || window.__heistNeg === true;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const M = () => D.mission('state');
const player = () => D.state().player;
const pos = () => player().pos;
const heist = () => D.region('heist');
const pad = () => heist().keypads[0];
const drawer = () => heist().drawers[0];
const anchor = (name) => D.region('anchorPos', { name });
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r2 = (p) => p.map((n) => +n.toFixed(2));
const r3 = (n) => Math.round(n * 1000) / 1000;
const evs = (t0, type) => D.events().filter((e) => e.t > t0 && (!type || e.type === type));
const HEIST_EVENTS = /^(keypad:|heist:|drawer:)/;
const quote = (t0) => evs(t0).filter((e) => HEIST_EVENTS.test(e.type) || (e.type === 'mission:event' && e.data && e.data.type === 'officer_sent')).map((e) => `${(e.t - t0).toFixed(2)} ${e.type} ${JSON.stringify(e.data)}`);
const summary = { runs: {} };
const why = () => `${M().status} ${M().objective && M().objective.id} | rat ${JSON.stringify(r2(pos()))} ${player().mode}`;
const until = (what, fn, simSec = 20, o = {}) => S.until(what, fn, simSec, { ctx: why, ...o });

const stick = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag]);
};

// ---- The framing samples ------------------------------------------------------------------------------------------------
const rows = [];
const problems = [];
const stills = [];
let win = null;
let nextAt = 0;
let lastStill = -Infinity;
let stillN = 0;
/** Plates (of 12) that must be in the frame on every sample at the pad. */
const PLATES_MIN = 5;
const officer = { sentAt: null, samples: 0, on: 0, firstOn: null, offAtSend: null, stopped: null, minLens: Infinity };
const officerInfo = () => (D.region('aiState', { id: 'officer' }) || [])[0] || null;
/** Opens a sampling window: `focus()` gives the world points that must be on screen this sample (labelled). */
const openWindow = (label, focus) => {
  win = { label, focus, n: 0 };
  nextAt = now();
};
const closeWindow = () => {
  win = null;
};
const sample = async () => {
  const t = now();
  const rs = D.region('ratScreen');
  const focus = win.focus();
  const off = officerInfo();
  // The officer (a 1.7 m man next to a 0.2 m rat): his shins and his belt; he is in the frame when either is.
  const offPts = off && officer.sentAt !== null ? [[off.pos[0], off.pos[1] + 0.25, off.pos[2]], [off.pos[0], off.pos[1] + 0.95, off.pos[2]]] : [];
  const sc = D.region('screenOf', { points: [...focus.map((f) => f.pos), ...offPts, pos()] });
  const W = sc.w;
  const H = sc.h;
  const hb = rs && rs.visible ? rs : null;
  const haru = !!hb && hb.x0 >= 0 && hb.y0 >= 0 && hb.x1 <= W && hb.y1 <= H;
  const ci = D.region('cameraInfo') || {};
  const row = { win: win.label, t: r3(t), rat: r2(pos()), haru, seen: {}, officer: null, cam: { yaw: r3(ci.camYaw ?? 0), arm: r3(ci.length ?? 0), face: ci.face, follow: ci.follow } };
  if (!haru) problems.push(`${t.toFixed(2)} s (${win.label}) Haru not whole in the frame: ${JSON.stringify(hb)}`);
  const haruLens = sc.pts[sc.pts.length - 1].dist;
  focus.forEach((f, i) => {
    const p = sc.pts[i];
    row.seen[f.name] = p.on;
    // The plate he goes to must be in the frame when it lies beyond him; one between him and the lens (he walks toward the
    // camera) may pass under the frame's bottom until he is on it.
    if (f.beyond && p.dist < haruLens - 0.05) {
      row.seen[f.name] = `${p.on} (near side)`;
      return;
    }
    if (!p.on) problems.push(`${t.toFixed(2)} s (${win.label}) ${f.name} off screen (${p.x}, ${p.y})`);
  });
  // At the pad: most of the plates in the frame (a player reads where to step next).
  if (win.pad) {
    const ps = D.region('screenOf', { points: pad().plates.map((p) => p.pos) }).pts;
    row.plates = ps.filter((p) => p.on).length;
    if (row.plates < PLATES_MIN) problems.push(`${t.toFixed(2)} s (${win.label}) only ${row.plates} of 12 plates in the frame`);
  }
  if (offPts.length) {
    const ps = [sc.pts[focus.length], sc.pts[focus.length + 1]];
    const p = ps[0].on || !ps[1].on ? ps[0] : ps[1];
    const haruDist = sc.pts[sc.pts.length - 1].dist;
    officer.samples++;
    if (p.on) {
      officer.on++;
      if (officer.firstOn === null) officer.firstOn = r3(t - officer.sentAt);
    }
    if (officer.offAtSend === null) officer.offAtSend = !p.on;
    officer.minLens = Math.min(officer.minLens, p.dist);
    if (p.front && p.dist < 0.3) problems.push(`${t.toFixed(2)} s the lens is inside the officer (${p.dist} m)`);
    for (const q of ps) if (hb && q.on && q.x > hb.x0 && q.x < hb.x1 && q.y > hb.y0 && q.y < hb.y1 && q.dist < haruDist - 0.05) problems.push(`${t.toFixed(2)} s the officer hides Haru`);
    row.officer = { pos: r2(off.pos), on: p.on, dist: p.dist, state: off.state };
  }
  rows.push(row);
  win.n++;
  if (t - lastStill >= 0.499) {
    lastStill = t;
    const name = `heist_f_${String(stillN++).padStart(2, '0')}`;
    stills.push([win.label, name]);
    await S.shot(name);
  }
};
/** One frame: steps the sample clock (every 0.25 s of sim while a window is open). */
const tick = async () => {
  if (win && now() >= nextAt) {
    nextAt += 0.25;
    await sample();
  }
  await S.frames(1);
};
const waitTicks = async (what, fn, sec) => {
  const t0 = now();
  for (;;) {
    const v = fn();
    if (v) return v;
    if (now() - t0 > sec) throw new Error(`timeout waiting for ${what} after ${sec} s of sim (${why()})`);
    await tick();
  }
};

/** Walks to `pt` steering every frame (sampling while a window is open). */
const goto = async (pt, o = {}) => {
  const tol = o.tol ?? 0.08;
  const t0 = now();
  const w0 = performance.now();
  for (;;) {
    const p = pos();
    const d = flat(p, pt);
    if (d <= tol || (o.until && o.until())) break;
    // A sim that stopped (the results screen pauses it) must not hang the walk: a wall cap too.
    if (now() - t0 > (o.timeout ?? 30) || performance.now() - w0 > 90000) throw new Error(`goto ${r2(pt)} timed out at ${r2(p)} (${why()})`);
    stick(pt[0] - p[0], pt[2] - p[2], o.mag ?? (d < (o.slowAt ?? 0.25) ? (o.slow ?? 0.45) : 1));
    await tick();
  }
  if (o.stop !== false) D.input('move', [0, 0]);
};
const still = async (sec) => {
  D.input('move', [0, 0]);
  const t0 = now();
  while (now() - t0 < sec) await tick();
};

// ---- The verbs ---------------------------------------------------------------------------------------------------------
const plateOf = (key) => pad().plates.find((p) => p.key === key);
/** Stands still on plate `key` until the pad answers (a digit, a wrong press or the open): returns that event. */
const stepOn = async (key) => {
  const pl = plateOf(key);
  if (!pl) throw new Error(`no plate ${key}`);
  // A plate still down under the feet presses again only once they left it: off to its corner seam (no plate there), back.
  if (pad().down === key) {
    const c = [pl.pos[0] + 0.116, 0, pl.pos[2] - 0.116];
    await goto(c, { tol: 0.025, slowAt: 0.12, slow: 0.3 });
    await waitTicks('the plate up', () => pad().down === null, 2);
  }
  const t0 = now();
  await goto(pl.pos, { tol: 0.03, slowAt: 0.12, slow: 0.3 });
  const e = await waitTicks(`the pad to answer ${key}`, () => evs(t0).find((x) => x.type === 'keypad:digit' || x.type === 'keypad:wrong'), 3);
  note(`stood on ${key}: ${e.type} ${JSON.stringify(e.data)} (typed ${pad().typed}, wrongs ${pad().wrongs})`);
  return e;
};
const throughVent = async (id) => {
  const t0 = now();
  const mouth = anchor(id);
  await goto([mouth[0], 0, mouth[2] - 0.3], { tol: 0.06 });
  await goto(anchor(`${id}_in`), { tol: 0.08, mag: 0.8 });
  const e = await until(`heist:entry ${id}`, () => evs(t0, 'heist:entry')[0], 3);
  if (e.data.id !== id) throw new Error(`entered by ${e.data.id}, not ${id}`);
  await until('the entry step done', () => M().done.includes('entry'), 2);
  note(`heist:entry ${JSON.stringify(e.data)}`);
  return e;
};
const pullDrawer = async () => {
  const t0 = now();
  // Lined up in front of the drawer first (as a player walks up to it), then up to its handle.
  const desk = anchor('desk');
  await goto([desk[0], 0, desk[2] - 0.4], { tol: 0.08, stop: false });
  await goto(desk, { tol: 0.04, slowAt: 0.3, slow: 0.4 });
  await waitTicks('the Pull prompt', () => player().focus === 'drawer:desk', 2).catch(() => null);
  if (player().focus !== 'drawer:desk') throw new Error(`no drawer prompt at ${r2(pos())} (focus ${player().focus})`);
  const d = drawer();
  const item = () => d.itemPos || drawer().itemPos;
  openWindow('drawer', () => [{ name: 'handle', pos: drawer().handle }, { name: 'item', pos: drawer().itemPos || item() }]);
  D.input('interact', true);
  await tick();
  await tick();
  D.input('interact', false);
  const pull = await waitTicks('drawer:pull', () => evs(t0, 'drawer:pull')[0], 1);
  const open = await waitTicks('drawer:open', () => evs(t0, 'drawer:open')[0], 2.5);
  const took = r3(open.t - pull.t);
  note(`drawer:pull at ${r3(pull.t)}, drawer:open ${JSON.stringify(open.data)} ${took} s later; rat now ${r2(pos())}`);
  await still(0.5);
  closeWindow();
  return { took, item: open.data.item };
};
const enterCode = async (keys, o = {}) => {
  const out = [];
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i];
    const next = keys[i + 1];
    // The plate under him and the one he is going to, and (win.pad) most of the pad.
    win.focus = () => {
      const pts = [];
      const under = pad().plates.find((p) => flat(p.pos, pos()) < 0.12);
      if (under) pts.push({ name: `plate ${under.key}`, pos: under.pos });
      const nx = plateOf(k);
      if (nx && (!under || under.key !== k)) pts.push({ name: `next ${k}`, pos: nx.pos, beyond: true });
      return pts;
    };
    win.pad = true;
    out.push(await stepOn(k));
    if (o.after) await o.after(i, k, next);
  }
  return out;
};

// ---- A run -------------------------------------------------------------------------------------------------------------
const startRun = async () => {
  D.input('move', [0, 0]);
  await D.startMission('HEISTLAB');
  await until('HEISTLAB running in heist_lab', () => M().status === 'running' && D.state().region === 'heist_lab' && player(), 30, { paused: true, wallMs: 60000 });
  await until('the loading screen gone', () => !D.ui('state').loading.visible, 10, { paused: true, wallMs: 20000 });
  await until('the pad staged with the save code', () => pad().code !== null && !pad().open && !drawer().open, 5);
  await S.freshStart('start', 0.4);
};
const freeCamera = () => D.region('cameraPlace', {});

try {
  D.region('movePreset', { name: 'weighty' });
  D.mission('resetSave');
  await startRun();
  const code = pad().code;
  summary.code = code;
  note(`HEISTLAB running; the save's code ${code} (drawn into the save: ${JSON.stringify((D.mission('save') || {}).codes || null)})`);

  // ===== Run A: vent_a, drawer then keypad.
  let t0 = now();
  await until('the two entry markers', () => (D.ui('state').hud.markers || []).length >= 1 && D.ui('state').hud.marker, 3);
  const hudStart = D.ui('state').hud;
  summary.entryMarkers = { main: hudStart.markerAt, extra: hudStart.markers, tracker: hudStart.tracker };
  await S.shot('heist_entry_markers');
  await throughVent('vent_a');
  await until('the either-order pair on the tracker', () => {
    const tr = D.ui('state').hud.tracker;
    return tr && tr.alt && /Steps 2 and 3 of 4/.test(tr.kicker) && (D.ui('state').hud.markers || []).length >= 1;
  }, 3);
  const hudPair = D.ui('state').hud;
  summary.pair = { tracker: hudPair.tracker, markers: hudPair.markers, anyOf: M().anyOf || null };
  if (!/Do either first/.test(hudPair.tracker.hint || '')) throw new Error(`the pair's hint is "${hudPair.tracker.hint}"`);
  await goto([pos()[0] + 0.2, 0, pos()[2] + 0.35], { tol: 0.06 });
  await still(0.3);
  await S.shot('heist_either_hint');
  const drawerA = await pullDrawer();
  if (!M().done.includes('drawer') || M().done.includes('keypad')) throw new Error(`after the drawer: done ${JSON.stringify(M().done)}`);
  // The drawer open with its key, from the follow camera, then a still pose.
  await S.shot('heist_drawer_open');
  D.hud(false);
  D.setCamera('heist_lab.drawer_open');
  await S.frames(3);
  await S.shot('heist_drawer_open_still');
  freeCamera();
  D.hud(true);
  await S.frames(2);
  // The pad: to its south edge, then the code.
  await goto(anchor('pad_edge'), { tol: 0.06 });
  await still(0.3);
  openWindow('pad A', () => []);
  let negShown = false;
  const keysA = await enterCode(code.split(''), {
    after: async (i) => {
      if (i === 0) {
        // The plate under him pressed and lit (the follow camera).
        await S.shot('heist_plate_pressed');
      }
      if (NEG && i === 1 && !negShown) {
        negShown = true;
        D.setCamera({ pos: [-2.6, 1.4, -0.4], target: [-2.95, 1.0, 2.2] });
        await still(1.0);
        freeCamera();
      }
    },
  });
  const okA = await waitTicks('keypad:ok', () => evs(t0, 'keypad:ok')[0], 2);
  await still(0.5);
  closeWindow();
  note(`keypad:ok ${JSON.stringify(okA.data)}; done ${JSON.stringify(M().done)}`);
  await until('the door open', () => pad().door && pad().door.open && pad().door.t >= 1.1, 3);
  await S.shot('heist_door_open');
  // The pad from rat height with its digits (a still pose, no HUD).
  D.hud(false);
  D.setCamera('heist_lab.pad_rat');
  await S.frames(3);
  await S.shot('heist_pad_rat');
  D.setCamera('heist_lab.pad_top');
  await S.frames(3);
  await S.shot('heist_pad_top');
  freeCamera();
  D.hud(true);
  await S.frames(2);
  const ended = () => M().status !== 'running';
  await goto(anchor('door_gap'), { tol: 0.1, until: ended });
  await goto(anchor('evidence_in'), { tol: 0.15, until: ended });
  await until('run A complete', () => M().status === 'complete' || (M().results && M().results.outcome), 6, { paused: true, wallMs: 20000 });
  summary.runs.A = { entry: 'vent_a', order: ['drawer', 'keypad'], drawer: drawerA, keys: keysA.map((e) => `${e.type} ${e.data.key}`), events: quote(t0), status: M().status };
  note(`run A: ${M().status}`);

  // ===== Run B: vent_b, keypad then drawer, a wrong step and three wrongs.
  await startRun();
  t0 = now();
  if (pad().code !== code) throw new Error(`run B has another code ${pad().code} (the save's was ${code})`);
  await throughVent('vent_b');
  await goto(anchor('pad_edge'), { tol: 0.06 });
  await still(0.3);
  openWindow('pad B', () => []);
  const first = code[0];
  const wrongDigit = ['1', '2', '3', '4', '5', '6', '7', '8', '9'].find((k) => k !== first && k !== '#');
  const b1 = await enterCode([first]);
  if (b1[0].type !== 'keypad:digit' || pad().typed !== 1) throw new Error(`the first digit was not taken: ${JSON.stringify(b1[0].data)} typed ${pad().typed}`);
  const wrong1 = (await enterCode(['#']))[0];
  if (wrong1.type !== 'keypad:wrong' || wrong1.data.wrongs !== 1 || wrong1.data.alarm || pad().typed !== 0) throw new Error(`# was not a wrong step that reset: ${JSON.stringify(wrong1.data)} typed ${pad().typed}`);
  note(`a wrong step buzzed and reset the entry: ${JSON.stringify(wrong1.data)}, typed ${pad().typed}`);
  const wrongs = await enterCode(['*', wrongDigit]);
  const alarm = await waitTicks('heist:alarm', () => evs(t0, 'heist:alarm')[0], 1);
  if (!wrongs[1] || !wrongs[1].data.alarm || wrongs[1].data.wrongs !== 3) throw new Error(`the third wrong did not ring the alarm: ${JSON.stringify(wrongs.map((e) => e.data))}`);
  officer.sentAt = now();
  const sent = await waitTicks('the officer sent', () => evs(t0, 'mission:event').find((e) => e.data && e.data.type === 'officer_sent'), 1);
  note(`heist:alarm ${JSON.stringify(alarm.data)}; ${JSON.stringify(sent.data)}`);
  // Haru waits on the pad while the officer walks in and stops by it.
  const watch = anchor('guard_watch');
  await waitTicks('the officer at the pad', () => {
    const o = officerInfo();
    return o && flat(o.pos, watch) < 0.4 && o.legs === 'idle';
  }, 14);
  await still(0.75);
  officer.stopped = r2(officerInfo().pos);
  note(`the officer stopped at ${JSON.stringify(officer.stopped)} (${officer.samples} samples, on screen ${officer.on})`);
  await S.shot('heist_alarm_officer');
  const keysB = await enterCode(code.split(''));
  const okB = await waitTicks('keypad:ok', () => evs(t0, 'keypad:ok')[0], 2);
  await still(0.5);
  closeWindow();
  if (M().done.includes('drawer') || !M().done.includes('keypad')) throw new Error(`after the keypad: done ${JSON.stringify(M().done)}`);
  const drawerB = await pullDrawer();
  await goto(anchor('door_gap'), { tol: 0.1, timeout: 40, until: ended });
  await goto(anchor('evidence_in'), { tol: 0.15, until: ended });
  await until('run B complete', () => M().status === 'complete' || (M().results && M().results.outcome), 6, { paused: true, wallMs: 20000 });
  summary.runs.B = { entry: 'vent_b', order: ['keypad', 'drawer'], ok: okB.data, keys: [...b1, wrong1, ...wrongs, ...keysB].map((e) => `${e.type} ${e.data.key}${e.type === 'keypad:wrong' ? ` w${e.data.wrongs}${e.data.alarm ? ' ALARM' : ''}` : ''}`), drawer: drawerB, events: quote(t0), status: M().status };

  // ---- The verdict.
  summary.samples = { all: rows.length, byWindow: rows.reduce((m, r) => ((m[r.win] = (m[r.win] || 0) + 1), m), {}) };
  summary.officer = { ...officer, minLens: r3(officer.minLens) };
  summary.problems = problems.slice(0, 12);
  summary.rows = rows;
  summary.sheets = sheets();
  if (problems.length) return { ok: false, reason: `framing${NEG ? ' (negative control)' : ''}: ${problems.length} bad samples: ${problems.slice(0, 3).join('; ')}`, log, summary };
  if (officer.samples < 4) return { ok: false, reason: `the officer was sampled only ${officer.samples} times on his walk`, log, summary };
  if (officer.on === 0) return { ok: false, reason: 'the officer never came into the frame', log, summary };
  if (Math.abs(drawerA.took - 1) > 0.05) return { ok: false, reason: `the drawer opened ${drawerA.took} s after the pull (want 1 s)`, log, summary };
  return { ok: true, log, summary, metrics: { code, runs: Object.keys(summary.runs), samples: rows.length, officer: summary.officer } };
} catch (e) {
  summary.problems = problems.slice(0, 12);
  summary.sheets = sheets();
  return { ok: false, reason: `${String((e && e.message) || e)} | ${log.slice(-4).join(' / ')}`, log, summary };
} finally {
  D.input('move', [0, 0]);
  D.input('interact', false);
}

function sheets() {
  const out = [];
  for (let i = 0; i < stills.length; i += 8) {
    const part = stills.slice(i, i + 8);
    out.push({ label: [...new Set(part.map(([w]) => w))].join(', '), shots: part.map(([, n]) => n) });
  }
  return out.length ? [{ name: 'sheet_heist_frames', title: `Heist lab framing${NEG ? ' (negative control: camera turned away)' : ''}`, subtitle: 'a still every 0.5 s of sim (every 0.25 s sampled): drawer, pad A, pad B with the officer', times: Array.from({ length: 8 }, (_, k) => `+${(k / 2).toFixed(1)} s`), tile: [320, 180], rows: out }] : [];
}
