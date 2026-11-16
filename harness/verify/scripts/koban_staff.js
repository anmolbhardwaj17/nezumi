// P5-019: the koban's staff react to a blind (scenario koban_staff, and its negative koban_staff_open with window.__kobanStaffOpen
// = 1). Page side: the body of an async function; lockstep. Staging: Haru starts fresh at station_vent with the cameras and the
// staff live (koban/staff.ts: three officers on foot, Mori at his desk); after that the script drives the game ONLY through
// debug.input and reads state, events and probes (region('cctv'), region('aiState'), region('kobanStaff')).
//   Route C's way in (vent B, the transfer grille, a hop onto the recorder rack), the feed cable gnawed: camera:blind, every camera
//   off with reason feed, the monitors show static. Down off the rack, then:
//   koban_staff: under the monitor desk (the hide spot) and the Hide press. 20 s after the blind one of the hall pair leaves
//     the counter for the camera room (ai:patrol check), walks in (checked), looks round 8 s and goes back (back). PASSES when
//     the check leaves 20 s (+-0.2) after the blind, he arrives in the room, Haru stays hidden while he is there and no staff
//     member goes suspicious or more or catches him. Shots koban_staff_static (the monitor bank's snow), koban_staff_check.
//   koban_staff_open (the negative): the same, but Haru waits in the open on the floor in front of the rack (on the checking
//     officer's way in to his spot) instead of hiding.
//     PASSES only when the checking officer notices him (suspicious or more) while he is in the room: the hide is what keeps
//     Haru safe, not the officer's route. Shot koban_staff_open.
// Quotes (summary): the blind, the check's events and times, the checker's state changes and peak meter, the hide.
const D = window.__nezumi.debug;
const S = window.__sim;
const OPEN = window.__kobanStaffOpen === 1 || window.__kobanStaffOpen === true;
const R = 'C';
const pre = OPEN ? 'koban_staff_open' : 'koban_staff';
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const summary = { open: OPEN };
const P = Math.PI;
const anchor = (name) => D.region('anchorPos', { name });
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const cams = () => {
  const c = D.region('cctv') || [];
  return Array.isArray(c) ? c : [c];
};
const fail = (reason) => {
  try {
    summary.staff = staffSummary(0);
  } catch {
    /* before the staff helpers */
  }
  const odd = D.events().filter((e) => /^(ai:camera|ai:state|ai:patrol|player:mode|player:blocked|gnaw|squeeze)/.test(e.type)).slice(-30).map((e) => `${e.t.toFixed(2)} ${e.type} ${JSON.stringify(e.data ?? {}).slice(0, 110)}`);
  return { ok: false, reason: `${reason} | at ${r2(pos())} ${mode()}`, log: [...log, ...odd], summary };
};

const camYaw = () => D.region('cameraYaw');
const stickFor = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return [0, 0];
  const yaw = camYaw();
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  return [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag];
};
const move = (dx, dz, mag = 1) => D.input('move', stickFor(dx, dz, mag));
const stop = () => D.input('move', [0, 0]);
const clear = () => {
  stop();
  for (const k of ['sneak', 'sprint', 'jump', 'interact', 'gnaw']) D.input(k, false);
};
let lookSign = 0;
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const turnTo = async (target) => {
  if (lookSign === 0) {
    const y0 = camYaw();
    D.input('look', [1, 0]);
    await S.frames(8);
    D.input('look', [0, 0]);
    await S.frames(6);
    lookSign = Math.sign(wrap(camYaw() - y0)) || 1;
  }
  for (let i = 0; i < 400; i++) {
    const diff = wrap(target - camYaw());
    if (Math.abs(diff) < 0.06) break;
    D.input('look', [lookSign * Math.max(-2.5, Math.min(2.5, diff * 3)), 0]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(8);
};
const levelCamera = async (target = 0.15) => {
  for (let i = 0; i < 240; i++) {
    const p = D.region('cameraInfo')?.pitch;
    if (typeof p !== 'number' || Math.abs(p - target) < 0.05) break;
    D.input('look', [0, Math.max(-1, Math.min(1, (target - p) * 2))]);
    await S.frames(1);
  }
  D.input('look', [0, 0]);
  await S.frames(6);
};
const until = (what, fn, simSec = 24) => S.until(what, fn, simSec, { ctx: () => `pos ${JSON.stringify(r2(pos()))}, mode ${mode()}` });

// P5-019: the station's staff (three officers on foot and Mori, koban/staff.ts) are live: their state changes to suspicious or
// more, their peak meters and any catch are quoted; an officer or Mori going alert (or a catch) fails the route.
const STAFF_IDS = ['off_desk', 'off_hall_a', 'off_hall_b', 'off_door', 'mori'];
const staffMeters = {};
const sampleStaff = () => {
  for (const g of D.region('aiState') || []) if (STAFF_IDS.includes(g.id)) staffMeters[g.id] = Math.max(staffMeters[g.id] ?? 0, g.meter ?? 0);
};
const staffDetections = (t0) => since(t0, 'ai:state').filter((e) => STAFF_IDS.includes(e.data.id) && ['suspicious', 'investigate', 'alert'].includes(e.data.to)).map((e) => `${(e.t - t0).toFixed(1)} ${e.data.id} ${e.data.from}>${e.data.to} (${e.data.reason})`);
const staffSeen = (t0) => since(t0).filter((e) => (e.type === 'ai:state' && STAFF_IDS.includes(e.data.id) && e.data.to === 'alert') || e.type === 'ai:caught').map((e) => `${(e.t - t0).toFixed(1)} ${e.type} ${e.data.id} ${e.data.to ?? e.data.how ?? ''}`);
const staffSummary = (t0) => ({
  detect: staffDetections(t0),
  meters: Object.fromEntries(Object.entries(staffMeters).map(([k, v]) => [k, +v.toFixed(3)])),
  patrol: since(t0, 'ai:patrol').map((e) => `${(e.t - t0).toFixed(1)} ${e.data.id} ${e.data.phase}`),
  clock: (D.region('kobanStaff') || {}).clock,
});
const meters = {};
const sample = () => {
  for (const c of cams()) meters[c.id] = Math.max(meters[c.id] ?? 0, c.meter ?? 0);
  sampleStaff();
};
/** Steers once per render frame toward (x, z). `o`: tol, timeout (sim s), sneak, sprint, minY (fail under it), keep, mag. */
const goto = async (x, z, o = {}) => {
  const tol = o.tol ?? 0.06;
  const t0 = now();
  for (;;) {
    sample();
    const p = pos();
    const dx = x - p[0];
    const dz = z - p[2];
    const d = Math.hypot(dx, dz);
    if (d <= tol) break;
    if (o.minY !== undefined && p[1] < o.minY) throw new Error(`fell at ${JSON.stringify(r2(p))} mode ${mode()} (going to ${x}, ${z})`);
    if (now() - t0 > (o.timeout ?? 30)) throw new Error(`goto (${x}, ${z}) timed out at ${JSON.stringify(r2(p))} mode ${mode()}`);
    D.input('sneak', !!o.sneak || (!!o.slow && d < 0.2));
    D.input('sprint', !!o.sprint && d > 0.3);
    move(dx, dz, o.mag ?? (d < 0.15 ? 0.6 : 1));
    await S.frames(1);
  }
  if (!o.keep) stop();
  D.input('sneak', false);
  D.input('sprint', false);
  if (!o.keep) await S.waitSim(o.settle ?? 0.15);
};
const path = async (pts, o = {}) => {
  for (const [i, [x, z]] of pts.entries()) await goto(x, z, { ...o, tol: i === pts.length - 1 ? (o.tol ?? 0.06) : (o.passTol ?? 0.12), keep: i < pts.length - 1 || o.keep });
};
const onTop = (h, tol = 0.04) => mode() === 'ground' && player().grounded && Math.abs(pos()[1] - h) < tol;
const loudest = (t0, t1 = Infinity) => {
  let best = { radius: 0, surface: '-', kind: '-' };
  for (const e of D.events()) {
    if (e.t <= t0 || e.t > t1 || e.type !== 'noise:emit' || (e.data.source && e.data.source !== 'player')) continue;
    if (e.data.kind === 'squeak') continue;
    if (e.data.radius > best.radius) best = { radius: +e.data.radius.toFixed(3), surface: e.data.surface || '-', kind: e.data.kind, at: r2(e.data.pos) };
  }
  return best;
};
const modesSince = (t0) => since(t0, 'player:mode').map((e) => `${e.data.to}:${e.data.reason}`);
/** Pushes into a squeeze mouth along (dx, dz) until the crawl, then on until `done` (standing past the far mouth). */
const squeezeThrough = async (label, dx, dz, done) => {
  const t0 = now();
  for (let i = 0; i < 600 && mode() !== 'squeeze'; i++) {
    move(dx, dz, 0.6);
    await S.frames(1);
  }
  if (mode() !== 'squeeze') throw new Error(`never squeezed into ${label} (${JSON.stringify(r2(pos()))} ${mode()})`);
  for (let i = 0; i < 4000 && !(mode() === 'ground' && done(pos())); i++) {
    move(dx, dz, 0.6);
    await S.frames(1);
  }
  stop();
  if (!done(pos())) throw new Error(`stuck in ${label} (${JSON.stringify(r2(pos()))} ${mode()})`);
  note(`through ${label} in ${(now() - t0).toFixed(2)} s at ${JSON.stringify(r2(pos()))}`);
  await S.waitSim(0.2);
};
/** A hop onto a top `h` high at (tx, tz) from where the rat stands (a running jump along the line to it). */
const hop = async (label, tx, tz, h) => {
  const t0 = now();
  let jumped = -1;
  for (let i = 0; i < 600; i++) {
    sample();
    const p = pos();
    if (onTop(h, 0.03) && Math.hypot(p[0] - tx, p[2] - tz) < 0.2) break;
    move(tx - p[0], tz - p[2]);
    if (jumped < 0 && Math.hypot(p[0] - tx, p[2] - tz) < 0.38) {
      D.input('jump', true);
      jumped = now();
    } else if (jumped > 0 && now() - jumped > 0.3) D.input('jump', false);
    if (jumped > 0 && now() - jumped > 3) throw new Error(`${label}: the hop failed (${modesSince(t0).join(' ')})`);
    await S.frames(1);
  }
  D.input('jump', false);
  if (!onTop(h, 0.03)) throw new Error(`${label}: not on the top at ${h} (${JSON.stringify(r2(pos()))} ${mode()})`);
  note(`${label}: up at ${JSON.stringify(r2(pos()))} (${modesSince(t0).join(' ')})`);
};
const toHallEnd = async () => {
  const he = anchor('hall_end');
  const door = [11.15, 5.25];
  await path([door, [11.15, 5.85], [he[0], he[2]]], { passTol: 0.1, tol: 0.06, sneak: R !== 'C' });
  await turnTo(0.4);
  await levelCamera(0.12);
  await S.shot(`${pre}_end`);
};
const detections = (t0) => since(t0, 'ai:camera').filter((e) => e.data.phase === 'state' && ['suspicious', 'investigating', 'alert'].includes(e.data.to)).map((e) => `${(e.t - t0).toFixed(1)} ${e.data.id} ${e.data.from}>${e.data.to}`);


try {
  if (D.state().region !== 'koban') return fail('region is not koban');
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  clear();
  await S.freshStart('station_vent', 0.5);
  D.region('aiCones', { on: false });
  const t0 = now();
  if (cams().length !== 4) return fail(`expected 4 cameras, got ${cams().length}`);
  const st0 = D.region('kobanStaff');
  if (!st0) return fail('no staff schedule (region kobanStaff)');
  summary.staffAtStart = Object.keys(st0.jobs);
  // ---- Route C's way in: vent B, the transfer grille, the camera room, the rack.
  const vb = anchor('vent_b');
  await path([[-0.6, 8.1], [-0.55, 9.0], [vb[0], vb[2]]], { passTol: 0.1, tol: 0.04 });
  await turnTo(P / 2);
  await squeezeThrough('vent B (the radiator pipe)', 1, 0, (p) => p[0] > 0.1);
  await goto(0.4, 9.0, { tol: 0.06, sneak: true });
  await path([[0.6, 10.3], [3.3, 10.3], [3.5, 10.3]], { passTol: 0.1, tol: 0.04, sneak: true });
  await squeezeThrough('the transfer grille', 1, 0, (p) => p[0] > 3.8);
  await path([[4.4, 9.2], [5.6, 8.83]], { passTol: 0.1, tol: 0.04, sneak: true });
  await turnTo(P / 2);
  await levelCamera(0.2);
  await hop('the recorder rack', 6.15, 8.83, 0.36);
  await goto(6.2, 8.83, { tol: 0.04, minY: 0.3, mag: 0.5 });
  const tG = now();
  D.input('gnaw', true);
  const blind = await until('camera:blind', () => since(tG, 'camera:blind')[0], 10);
  D.input('gnaw', false);
  const tBlind = blind.t;
  summary.gnawSec = +(tBlind - tG).toFixed(2);
  summary.blind = { at: +(tBlind - t0).toFixed(2), cameras: blind.data.cameras, feed: blind.data.feed };
  await until('every camera off', () => cams().every((c) => c.state === 'off'), 2);
  summary.offs = since(tG, 'ai:camera').filter((e) => e.data.phase === 'off').map((e) => `${e.data.id}:${e.data.reason}`);
  note(`the feed cut after ${summary.gnawSec} s: camera:blind ${JSON.stringify(blind.data)}; ${summary.offs.join(', ')}`);
  if (summary.offs.length !== 4 || !summary.offs.every((s) => s.endsWith(':feed'))) return fail(`the feed did not blind all four (${summary.offs.join(', ')})`);
  // ---- Down off the rack, a look at the monitor bank (static).
  const tD = now();
  await until('down off the rack', () => {
    move(-1, 0, 0.7);
    return mode() === 'ground' && player().grounded && pos()[1] < 0.05;
  }, 4);
  stop();
  note(`off the rack (${modesSince(tD).join(' ')})`);
  await goto(5.65, 9.35, { tol: 0.06, sneak: true });
  await turnTo(-0.35);
  await levelCamera(0.3);
  const stat = D.region('kobanStaff');
  summary.static = stat ? stat.static : null;
  if (!OPEN) await S.shot('koban_staff_static');
  if (!(stat && stat.feedCut && stat.static >= 0)) return fail(`the monitors show no static (${JSON.stringify(stat && { feedCut: stat.feedCut, static: stat.static })})`);
  if (!OPEN) {
    // ---- Under the monitor desk and tucked in (the Hide press), east of the chair.
    await path([[5.75, 10.0], [5.45, 10.6], [5.0, 10.62]], { passTol: 0.08, tol: 0.08, sneak: true });
    await until('tucked in under the monitor desk', () => {
      if (player().hidden) return true;
      if (Math.round(now() * 4) % 3 === 0) D.input('interact', true);
      else D.input('interact', false);
      return false;
    }, 8);
    D.input('interact', false);
    summary.hide = { spot: player().hideSpot, at: +(now() - t0).toFixed(2) };
    note(`hidden in ${player().hideSpot} at ${JSON.stringify(r2(pos()))}`);
  } else {
    // ---- The negative: wait in the open on the floor in front of the rack, still: on the officer's way in to his spot.
    await goto(5.55, 9.25, { tol: 0.05, sneak: true });
    await turnTo(P);
    await levelCamera(0.15);
    summary.open = { at: r2(pos()), mode: mode(), hidden: player().hidden };
  }
  // ---- The check: one of the pair leaves 20 s after the blind, walks in, looks round, goes back.
  const check = await until('the check (ai:patrol check)', () => since(tBlind, 'ai:patrol').find((e) => e.data.phase === 'check'), 26);
  const who = check.data.id;
  summary.check = { id: who, after: +(check.t - tBlind).toFixed(2) };
  note(`ai:patrol check ${JSON.stringify(check.data)} ${summary.check.after} s after the blind`);
  if (Math.abs(summary.check.after - 20) > 0.2) return fail(`the check left ${summary.check.after} s after the blind (want 20)`);
  let hiddenAll = true;
  let peak = 0;
  let near = Infinity;
  let shot = false;
  const checker = () => (D.region('aiState') || []).find((g) => g.id === who);
  const sees = (t) => since(t, 'ai:state').filter((e) => STAFF_IDS.includes(e.data.id) && ['suspicious', 'investigate', 'alert'].includes(e.data.to));
  const tC = check.t;
  // Wait for him in the room (checked) and through his look round (or, open, until he notices).
  let checked = null;
  for (let i = 0; i < 60 * 40; i++) {
    sampleStaff();
    const g = checker();
    if (g) {
      peak = Math.max(peak, g.meter ?? 0);
      near = Math.min(near, Math.hypot(g.pos[0] - pos()[0], g.pos[2] - pos()[2]));
    }
    if (!OPEN && !player().hidden) hiddenAll = false;
    if (!checked) checked = since(tC, 'ai:patrol').find((e) => e.data.id === who && e.data.phase === 'checked') || null;
    if (!OPEN && checked && !shot && now() - checked.t > 1.5) {
      shot = true;
      await S.shot(OPEN ? 'koban_staff_open' : 'koban_staff_check');
    }
    if (OPEN && sees(tC).length > 0) break;
    if (since(tC, 'ai:patrol').find((e) => e.data.id === who && e.data.phase === 'back')) break;
    if (checked && now() - checked.t > 14) break;
    await S.frames(1);
  }
  if (OPEN && sees(tC).length > 0) {
    // The camera turned (look input only) to the officer who noticed him, for the shot.
    const g = checker();
    if (g) {
      await turnTo(Math.atan2(g.pos[0] - pos()[0], g.pos[2] - pos()[2]));
      await levelCamera(-0.1);
    }
    await S.shot('koban_staff_open');
  }
  // P7-320: any walk into Haru (he feels the rat on his shoe), quoted.
  summary.bumps = since(tC, 'ai:bump').map((e) => `${(e.t - tBlind).toFixed(1)} ${e.data.id} meter ${e.data.meter.toFixed(2)}`);
  summary.checked = checked ? { at: +(checked.t - tBlind).toFixed(2), pos: checked.data.at } : null;
  summary.checker = { peak: +peak.toFixed(3), nearest: +near.toFixed(2), states: since(tC, 'ai:state').filter((e) => e.data.id === who).map((e) => `${(e.t - tBlind).toFixed(1)} ${e.data.from}>${e.data.to} (${e.data.reason})`) };
  summary.staff = staffSummary(t0);
  const det = sees(tC).map((e) => `${(e.t - tBlind).toFixed(1)} ${e.data.id} ${e.data.from}>${e.data.to} (${e.data.reason})`);
  summary.detected = det;
  note(`checker ${who}: ${JSON.stringify(summary.checker)}; detections ${JSON.stringify(det)}`);
  if (!OPEN) {
    if (!checked) return fail(`${who} never reached the camera room`);
    if (!hiddenAll) return fail('Haru was not hidden the whole time the checker was coming and in the room');
    if (det.length > 0) return fail(`seen while hidden: ${det.join('; ')}`);
    if (staffSeen(t0).length > 0) return fail(`seen by the staff: ${staffSeen(t0).join('; ')}`);
    const back = since(tC, 'ai:patrol').find((e) => e.data.id === who && e.data.phase === 'back');
    if (!back) {
      // He is on his way back: wait for it (still hidden).
      const b = await until('the checker back at the counter', () => since(tC, 'ai:patrol').find((e) => e.data.id === who && e.data.phase === 'back'), 30);
      summary.back = +(b.t - tBlind).toFixed(2);
    } else summary.back = +(back.t - tBlind).toFixed(2);
    if (since(tC, 'ai:state').some((e) => STAFF_IDS.includes(e.data.id) && ['suspicious', 'investigate', 'alert'].includes(e.data.to))) return fail(`seen while hidden: ${staffDetections(tC).join('; ')}`);
    note(`back at ${summary.back} s after the blind`);
  } else if (det.length === 0) return fail(`NEGATIVE: Haru stood in the open in front of the rack and ${who} never noticed (peak ${peak.toFixed(3)}, nearest ${near.toFixed(2)} m)`);
  summary.totalSec = +(now() - t0).toFixed(2);
  note(`summary ${JSON.stringify(summary)}`);
  clear();
  return { ok: true, reason: '', log, summary };
} catch (e) {
  clear();
  return fail(String(e && e.message ? e.message : e));
}
