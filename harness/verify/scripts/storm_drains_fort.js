// P5-013: the storm drains' junk fortress, its three routes to Gonzo's ledger (regions.json storm_drains notes, fortLayout.ts),
// one per scenario (window.__sdFort = 'A' | 'B' | 'C'), driven end to end with real input only. Page side: the body of an
// async function; the scenario runs in lockstep. Staging: the fortress camp (the watch post's sentry, both patrol pairs) is
// spawned with `region('camp', {op: 'spawn', ids})` and Haru starts fresh at current_channel (the reach's north quay); after
// that the script drives the game ONLY through debug.input and reads state, events and probes (the camp's rats and lamps).
// Every route: current_channel, into the culvert, the route to ledger_room, the ledger picked up (bulky), then home by the
// wide way: off the room's floor into the current channel, the 0.7 m/s current south past the yard, the lip, the chute (a
// slide) down to the old floor, out onto the north quay at current_channel.
//   A "patrol lanes" (stealth): up the ramp, the squeeze beside the scrap door (fort_gate), across lane E's south end while
//     its pair is north, up the middle strip between the lanes behind the cover, under the shelf into the ledger pipe.
//   B "pipes and chain" (quiet, high): through the gate, up the crate steps onto the plank, a jump into the pull-tab chain,
//     pump, let go at the forward peak onto the landing shelf over the lanes, off its edge onto the cardboard, the pipe.
//   C "under the planks" (no bulky carry): the squeeze under the ramp and the deck into the pocket, the second squeeze up
//     into the ledger room. With the ledger the squeeze back is refused: player:blocked squeeze bulky (the squeeze_blocked
//     event, quoted), and the run goes home by the channel.
// FAILS when the route does not reach ledger_room or current_channel, a move of the route does not happen (squeeze, swing,
// pickup, swim, slide), the ledger is dropped or never picked up, (C) the carry enters a squeeze or no refusal is seen, or
// (A, B) a whistle blows on the way in. Quotes (summary): times in and home, the loudest noise in and home, the detections
// (rival:detect to suspicious or more), the whistles, the swing (B), the refusal (C). Shots: sd_fort_route_<r>_<n>, the carry
// home in the channel and on the chute (sd_fort_route_<r>_carry_channel, _carry_chute) and at current_channel (_home).
const D = window.__nezumi.debug;
const S = window.__sim;
const R = String(window.__sdFort || 'A').toUpperCase();
const pre = `sd_fort_route_${R.toLowerCase()}`;
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const r2 = (p) => p.map((n) => +n.toFixed(2));
const summary = { route: R };
const P = Math.PI;
const anchor = (name) => D.region('anchorPos', { name });
const FORT_IDS = ['fort_watch', 'fort_w_a', 'fort_w_b', 'fort_e_a', 'fort_e_b'];
const MID_X = -1.7;
const camp = () => D.region('camp') || { rats: [], whistles: [] };
const rat = (id) => camp().rats.find((r) => r.id === id) || null;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const fail = (reason) => {
  const odd = D.events().filter((e) => /^(rival:detect|dobu:whistle|player:mode|player:blocked|item:|squeeze|flow:enter|player:caught|slide)/.test(e.type)).slice(-30).map((e) => `${e.t.toFixed(2)} ${e.type} ${JSON.stringify(e.data ?? {}).slice(0, 110)}`);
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
  for (const k of ['sneak', 'sprint', 'jump', 'interact']) D.input(k, false);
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
const levelCamera = async (target = 0.2) => {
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

const watch = { meters: {} };
const sample = () => {
  for (const r of camp().rats) watch.meters[r.id] = Math.max(watch.meters[r.id] ?? 0, r.meter ?? 0);
};
/** Steers once per render frame toward (x, z). `o`: tol, timeout (sim s), sneak, sprint, minY (fail under it), keep. */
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
const onTop = (h, tol = 0.05) => mode() === 'ground' && player().grounded && Math.abs(pos()[1] - h) < tol;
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
/** Waits (still, in the dark) until a pair's lead and follower are both on the far half of their lane. */
const waitPair = async (lead, follow, ok, label, simSec = 60) => {
  await until(label, () => {
    sample();
    const a = rat(lead);
    const b = rat(follow);
    return (!a || ok(a.pos)) && (!b || ok(b.pos));
  }, simSec);
};

// ---- The way in, common to A and B: the culvert's walkway up the ramp to the junk gate, the squeeze beside the scrap door.
const throughGate = async () => {
  await path([[-0.2, -14.75], [-0.2, -15.25], [-0.2, -16.25], [-0.55, -16.33]], { passTol: 0.1, tol: 0.04, keep: true });
  await turnTo(P);
  await levelCamera(0.2);
  await S.shot(`${pre}_door`);
  await squeezeThrough('the junk gate (fort_gate)', 0, -1, (p) => p[2] < -16.7);
};
/** From the middle strip's north end: under the shelf into the ledger pipe, along it round the bend into the room. */
const throughPipe = async () => {
  const m = anchor('fort_pipe_mouth');
  await goto(MID_X, m[2] + 0.05, { tol: 0.05, sneak: true });
  await turnTo(P);
  await levelCamera(0.12);
  await S.shot(`${pre}_pipe_mouth`);
  // Into the pipe: a shot down it from the first straight.
  const tP = now();
  await path([[MID_X, -20.1], [MID_X, -20.45], [-1.6, -20.62], [-1.35, -20.74], [-1.0, -20.75], [-0.62, -20.75]], { passTol: 0.08, tol: 0.06, keep: true, timeout: 20, sneak: true });
  note(`through the ledger pipe in ${(now() - tP).toFixed(2)} s`);
};
const toLedger = async () => {
  const lr = anchor('ledger_room');
  // The room's iron plates ring under a walk: sneak.
  await goto(lr[0], lr[2], { tol: 0.06, timeout: 20, sneak: true });
  await turnTo(P);
  await levelCamera(0.22);
  await S.shot(`${pre}_ledger_room`);
  note(`in the ledger room at ${JSON.stringify(r2(pos()))}`);
  summary.inSec = +(now() - summary._t0).toFixed(2);
  // Up to the ledger (by the desk, on the floor), the pickup with interact.
  const tI = now();
  await goto(-0.12, -21.0, { tol: 0.03, timeout: 10, mag: 0.6, sneak: true });
  await turnTo(P);
  for (let i = 0; i < 6 && !player().carrying; i++) {
    await S.press('interact');
    await S.waitSim(0.3);
    if (!player().carrying) {
      move(0, -1, 0.4);
      await S.frames(4);
      stop();
    }
  }
  const pick = since(tI, 'item:pickup').find((e) => e.data.itemId === 'gonzo_ledger' || e.data.id === 'gonzo_ledger');
  if (!pick || player().carrying !== 'gonzo_ledger') throw new Error(`the ledger was not picked up (carrying ${player().carrying}, pickup ${JSON.stringify(pick?.data ?? null)})`);
  summary.pickup = { bulky: pick.data.bulky, t: +(now() - summary._t0).toFixed(2) };
  note(`ledger picked up ${JSON.stringify(pick.data)}`);
};
/** Home with the ledger: into the channel off the room's floor, the current south, the lip, the chute, the quay. */
const goHome = async () => {
  const t0 = now();
  const bank = anchor('fort_channel_bank');
  await goto(bank[0], bank[2], { tol: 0.06, timeout: 15, sneak: true });
  await turnTo(0);
  let swum = false;
  let slid = false;
  let shotChannel = false;
  let shotChute = false;
  for (let i = 0; i < 9000; i++) {
    sample();
    const p = pos();
    const md = mode();
    if (md === 'swim') swum = true;
    if (md === 'slide') slid = true;
    if (player().carrying !== 'gonzo_ledger') throw new Error(`the ledger was lost on the way home at ${JSON.stringify(r2(p))} ${md}`);
    if (slid && md === 'ground' && player().grounded && p[2] > -15.5) break;
    if (now() - t0 > 60) throw new Error(`the way home timed out at ${JSON.stringify(r2(p))} ${md}`);
    if (!shotChannel && swum && p[2] > -18.9) {
      shotChannel = true;
      await S.shot(`${pre}_carry_channel`);
    }
    if (!shotChute && md === 'slide') {
      shotChute = true;
      await S.shot(`${pre}_carry_chute`);
    }
    // Out over the channel's middle, then down it (the current carries; the stick helps it along).
    const tx = p[0] < 0.6 ? 1 : (0.85 - p[0]) * 3;
    move(tx, p[0] < 0.6 ? 0.2 : 1.0);
    await S.frames(1);
  }
  stop();
  if (!swum) throw new Error('never swam on the way home');
  if (!slid) throw new Error('never rode the chute (slide) on the way home');
  summary.channelSec = +(now() - t0).toFixed(2);
  note(`down the chute at ${JSON.stringify(r2(pos()))} after ${summary.channelSec} s`);
  const cc = anchor('current_channel');
  await path([[0.6, -15.1], [cc[0], cc[2]]], { passTol: 0.12, tol: 0.06, keep: false, timeout: 20 });
  if (player().carrying !== 'gonzo_ledger') throw new Error('the ledger was not carried home');
  await turnTo(P);
  await levelCamera(0.2);
  await S.shot(`${pre}_home`);
  summary.homeSec = +(now() - t0).toFixed(2);
};

try {
  if (D.state().region !== 'storm_drains') return fail('region is not storm_drains');
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.region('aiCones', { on: false });
  clear();
  await S.freshStart('current_channel', 0.5);
  D.region('health', { refill: true });
  D.region('rivals', { op: 'remove' });
  const spawned = D.region('camp', { op: 'spawn', ids: FORT_IDS });
  D.region('aiCones', { on: false });
  note(`camp spawned: ${JSON.stringify((spawned?.rats ?? []).map((r) => r.id))}`);
  const t0 = now();
  summary._t0 = t0;
  await turnTo(P);
  await levelCamera(0.2);
  await S.shot(`${pre}_1`);
  if (R === 'A') {
    await throughGate();
    // Lane E's south end is just north west of the gate: cross it while its pair is at the far (north) end.
    await waitPair('fort_e_a', 'fort_e_b', (p) => p[2] < -18.4, "lane E's pair at the north end", 60);
    await path([[-0.95, -17.3], [MID_X, -17.4]], { passTol: 0.1, tol: 0.06, sneak: true, keep: true });
    await turnTo(P);
    await levelCamera(0.15);
    await S.shot(`${pre}_2`);
    // Up the middle strip (cardboard: quiet) between the lanes, behind the crates and the bottle stacks.
    await goto(MID_X, -18.4, { tol: 0.08, sneak: true, keep: true });
    await S.shot(`${pre}_3`);
    await goto(MID_X, -19.3, { tol: 0.06, sneak: true });
    await throughPipe();
  } else if (R === 'B') {
    await throughGate();
    // West to the first crate step (the gate's landing is south of lane E's end; the steps are against the south wall).
    await goto(-0.95, -17.08, { tol: 0.05, sneak: true });
    await turnTo(-P / 2);
    await levelCamera(0.3);
    await S.shot(`${pre}_2`);
    // Three hops west up the steps: 0.75, 1.0, 1.25 (the plank's crates).
    const tops = [[-1.32, 0.75], [-1.72, 1.0], [-2.12, 1.25]];
    for (const [x, h] of tops) {
      const tJ = now();
      let jumped = -1;
      for (let i = 0; i < 600; i++) {
        sample();
        const p = pos();
        if (onTop(h, 0.03) && Math.abs(p[0] - x) < 0.18) break;
        move(x - p[0], (-17.08 - p[2]) * 3);
        if (jumped < 0 && x + 0.2 - p[0] > -0.16) {
          D.input('jump', true);
          jumped = now();
        } else if (jumped > 0 && now() - jumped > 0.3) D.input('jump', false);
        if (jumped > 0 && now() - jumped > 3) throw new Error(`B: the hop up onto the step at ${h} failed (${modesSince(tJ).join(' ')})`);
        await S.frames(1);
      }
      D.input('jump', false);
      await goto(x, -17.08, { tol: 0.05, minY: h - 0.05 });
      note(`B: up on the step at ${h} (${modesSince(tJ).join(' ')})`);
    }
    // Onto the plank and to its south end, then the run north and the jump into the chain.
    await goto(-2.0, -16.98, { tol: 0.04, minY: 1.2, sneak: true });
    await turnTo(P);
    await levelCamera(0.3);
    await S.shot(`${pre}_3`);
    const swingNow = () => (D.region('swing') || {}).swing || null;
    let jumped = false;
    const tG = now();
    for (;;) {
      sample();
      const p = pos();
      if (mode() === 'swing' || swingNow()) break;
      if (now() - tG > 6) return fail('B: the run off the plank into the chain timed out');
      if (jumped && mode() === 'ground' && player().grounded && now() - tG > 0.6 && p[1] < 1.2) return fail(`B: missed the chain, landed at ${JSON.stringify(r2(p))}`);
      D.input('sprint', true);
      move((-2.0 - p[0]) * 3, -1);
      if (!jumped && p[2] <= -17.38 && mode() === 'ground') {
        D.input('jump', true);
        jumped = true;
      }
      await S.frames(1);
    }
    D.input('sprint', false);
    D.input('jump', false);
    const grab = { at: r2(pos()), t: +(now() - t0).toFixed(2) };
    const tGrab = now();
    let lastW = 0;
    let shot = false;
    let release = null;
    let arcMax = 0;
    for (let i = 0; i < 900; i++) {
      const sw = swingNow();
      if (!sw) return fail(`B: fell off the chain: mode ${mode()} at ${JSON.stringify(r2(pos()))}`);
      arcMax = Math.max(arcMax, Math.abs(sw.theta));
      if (!shot && now() - tGrab > 1.2 && Math.abs(sw.theta) < 12) {
        shot = true;
        await S.shot(`${pre}_chain`);
      }
      const peak = lastW > 0 && sw.omega <= 0 && sw.theta > 0;
      if (now() - tGrab >= 2.0 && peak) {
        stop();
        D.input('jump', true);
        release = { theta: +sw.theta.toFixed(1), at: r2(pos()) };
        break;
      }
      const s = Math.abs(sw.omega) < 0.05 ? 1 : Math.sign(sw.omega);
      move(Math.sin(sw.yaw) * s, Math.cos(sw.yaw) * s);
      lastW = sw.omega;
      await S.frames(1);
    }
    if (!release) return fail('B: never reached a forward peak to let go from');
    await S.waitSim(0.15);
    D.input('jump', false);
    await until('B: landed', () => mode() === 'ground' && player().grounded, 4);
    await S.waitSim(0.3);
    const land = r2(pos());
    const landNoise = since(tGrab, 'noise:emit').filter((e) => e.data.kind === 'land' && (!e.data.source || e.data.source === 'player')).map((e) => ({ r: +e.data.radius.toFixed(2), surface: e.data.surface }));
    summary.swing = { grab, pumped: +(now() - tGrab).toFixed(2), arcMax: +arcMax.toFixed(1), release, land, landNoise };
    note(`B: swing ${JSON.stringify(summary.swing)}`);
    if (!onTop(0.95)) return fail(`B: the swing did not land on the shelf: ${JSON.stringify(land)}`);
    await turnTo(P / 2);
    await levelCamera(0.25);
    await S.shot(`${pre}_4`);
    // Along the shelf to above the pipe's mouth, off its front edge onto the cardboard strip, back under it into the pipe.
    await goto(MID_X, -19.62, { tol: 0.05, sneak: true, minY: 0.9 });
    const tD = now();
    await until('B: down off the shelf', () => {
      move(0, 1, 0.5);
      return onTop(0.5, 0.03) && pos()[2] > -19.45;
    }, 4);
    stop();
    note(`B: off the shelf (${modesSince(tD).join(' ')})`);
    await throughPipe();
  } else {
    // ================= C: under the planks.
    const a = [-0.55, -15.28];
    await goto(-0.2, -15.25, { tol: 0.05 });
    await goto(a[0] + 0.0, a[1] + 0.12, { tol: 0.03, sneak: true, mag: 0.6 });
    await turnTo(P);
    await levelCamera(0.15);
    await S.shot(`${pre}_2`);
    await squeezeThrough('the squeeze under the ramp (planks_south)', 0, -1, (p) => p[2] < -17.6);
    await goto(-0.55, -18.15, { tol: 0.05, sneak: true });
    await turnTo(P);
    await levelCamera(0.15);
    await S.shot(`${pre}_pocket`);
    await goto(-0.55, -18.68, { tol: 0.03, sneak: true, mag: 0.6 });
    const b = [-0.2, -20.3];
    await squeezeThrough('the squeeze up into the ledger room (planks_north)', b[0] + 0.55, b[1] + 18.74, (p) => p[2] < -20.25 && p[1] > 0.45);
  }
  await toLedger();
  if (R === 'C') {
    // The squeeze back with the ledger in the mouth: refused (bulky), the event quoted, then home by the channel.
    const tB = now();
    await goto(-0.2, -20.36, { tol: 0.04, mag: 0.6, sneak: true });
    for (let i = 0; i < 90; i++) {
      move(-0.35, 1.56, 0.6);
      if (mode() === 'squeeze') return fail('C: squeezed with the bulky ledger');
      await S.frames(1);
    }
    stop();
    const blocked = since(tB, 'player:blocked').filter((e) => e.data.verb === 'squeeze');
    summary.squeezeBlocked = blocked.map((e) => ({ t: +(e.t - t0).toFixed(2), ...e.data }));
    note(`C: squeeze_blocked ${JSON.stringify(summary.squeezeBlocked)}`);
    if (!blocked.some((e) => e.data.reason === 'bulky')) return fail('C: no squeeze refusal (player:blocked squeeze bulky) with the ledger');
    await S.shot(`${pre}_blocked`);
  }
  const tHome = now();
  summary.loudestIn = loudest(t0, tHome);
  const whistlesIn = since(t0, 'dobu:whistle').filter((e) => e.t <= tHome).length;
  await goHome();
  summary.loudestHome = loudest(tHome);
  summary.totalSec = +(now() - t0).toFixed(2);
  summary.modes = [...new Set(modesSince(t0).map((m) => m.split(':')[0]))];
  const det = since(t0, 'rival:detect').map((e) => `${(e.t - t0).toFixed(1)} ${e.data.id} ${e.data.from}>${e.data.to}`);
  summary.detections = det.length;
  summary.detect = det;
  summary.whistles = since(t0, 'dobu:whistle').length;
  summary.whistlesIn = whistlesIn;
  summary.meters = Object.fromEntries(Object.entries(watch.meters).map(([k, v]) => [k, +v.toFixed(3)]));
  delete summary._t0;
  for (const k of ['squeeze', 'swim', 'slide']) if (!summary.modes.includes(k)) return fail(`${R}: no ${k} (modes ${summary.modes.join(' ')})`);
  if (R === 'B' && !summary.modes.includes('swing')) return fail('B: no swing');
  if ((R === 'A' || R === 'B') && whistlesIn) return fail(`${R}: a whistle blew on the way in (${whistlesIn})`);
  note(`summary ${JSON.stringify(summary)}`);
  return { ok: true, reason: '', log, summary };
} catch (e) {
  clear();
  delete summary._t0;
  return fail(String(e && e.message ? e.message : e));
}
