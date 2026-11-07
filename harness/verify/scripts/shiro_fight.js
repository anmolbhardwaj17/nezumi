// P6-031 Shiro's fight, driven with real input only (the script reads state, it stages nothing once a fight runs). window.__shiroFight.case:
//   p1        phase 1: a squeak draws him, the rat stands before the tank's legs and steps aside as the ring tightens. FAILS over 90 s, under 3 slams, a tell under 0.8 s, two strikes
//             inside 1.2 s, or no boss:phase 2. Quotes the time, the tells and the gaps.
//   p2        phase 2: the ladder, the feed pipe, the catwalk, the three bolts, dodging his strikes, out of the fall lane. FAILS over 120 s or no boss:phase 3.
//   p3        phase 3: the staged window shot, the press, the hold, steering the needle back: FAILS without shiro_pulled_up and boss:end. Shots of the window and the hold.
//   no_idle   Haru still at the 8 spots in phases 1 and 2. FAILS when a spot has no tell within 6 s or a state runs over 8 s without one; quotes the brain log.
//             `?shiroNoDud=1` (NEZUMI_QUERY) turns the dud rule off: the negative control, it must fail.
//   replay    one seed played twice in one page per phase, 0.37 s of sim apart, the first run cold (the page's first fight): every frame must match for 30 s.
//   swipe     stills of the swipe's tell from the front at the play camera (the raised paw, the arc on the floor).
const D = window.__nezumi.debug;
const S = window.__sim;
const F = window.__shiroFight || {};
const CASE = F.case || 'p1';
const log = [];
window.__scriptLog = log;
const now = () => S.clock().t;
const note = (s) => log.push(s);
const r3 = (v) => Math.round(v * 1000) / 1000;
const r2v = (p) => p.map((n) => +n.toFixed(2));
const NO_DUD = new URLSearchParams(location.search).get('shiroNoDud') === '1';
const fight = () => D.region('shiroFight');
const player = () => D.state().player;
const pos = () => player().pos;
const mode = () => player().mode;
const camYaw = () => D.region('cameraYaw');
const stickFor = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return [0, 0];
  const yaw = camYaw();
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  return [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag];
};
const stop = () => D.input('move', [0, 0]);
const clearInput = () => {
  stop();
  for (const k of ['sneak', 'sprint', 'jump', 'interact', 'gnaw', 'dodge', 'attack', 'gadget', 'squeak']) D.input(k, false);
};

/** A fresh fight at phase `n`: no Shiro, a clean roof, Haru fresh, his brain on `seed`. Returns the sim time of its start. */
async function startAt(n, seed, o = {}) {
  clearInput();
  D.region('shiroBoss', { op: 'remove' });
  D.region('kurosawa', { op: 'reset' });
  await S.freshStart('start', 0.3);
  D.region('health', { refill: true });
  D.region('gusts', { debris: false });
  D.region('shiroBoss', { op: 'spawn', at: [13.9, 0, 13.0], yaw: -0.7, fight: true });
  D.region('shiroBoss', { op: 'brain', phase: n, placeHaru: true, seed, ...(o.noDud ? { noDud: true } : {}) });
  await S.frames(2);
  return now();
}

// ---- The driver: one step of input per frame, reading what a player reads: his tell, the ring, the gust.
function driver() {
  const self = { frame: 0, side: null, sideN: 0, pips: 3, press: null };
  const toward = (x, z, o = {}) => {
    const p = pos();
    D.input('sneak', !!o.sneak);
    D.input('sprint', !!o.sprint && Math.hypot(x - p[0], z - p[2]) > 0.4);
    D.input('move', stickFor(x - p[0], z - p[2], o.mag ?? 1));
  };
  /** A roll along (dx, dz). */
  const roll = (dx, dz, keep = 22) => {
    self.side = [dx, dz];
    self.sideN = keep;
    D.input('gnaw', false);
    D.input('sneak', false);
    D.input('sprint', false);
    D.input('move', stickFor(dx, dz));
    D.input('dodge', true);
  };
  /** What a danger calls for. True: the frame is spent on it. `lane`: rolls along this axis only (the catwalk). */
  const react = (f, lane = null) => {
    const s = f.shiro;
    const p = pos();
    D.input('dodge', false);
    D.input('attack', false);
    if (self.sideN > 0) {
      self.sideN--;
      if (self.side) D.input('move', stickFor(self.side[0], self.side[1]));
      if (self.sideN === 0) stop();
      return true;
    }
    if (s.pin) {
      stop();
      if (self.frame % 8 === 0) D.input('attack', true);
      return true;
    }
    if (s.act === 'pounce' && s.aim) {
      const d = Math.hypot(s.aim[0] - p[0], s.aim[2] - p[2]);
      if (d < 0.5 && Math.abs(s.aim[1] - p[1]) < 0.5) {
        stop();
        if (s.phase === 'tell' && s.t >= 0.5) {
          if (lane) roll(lane[0], lane[1]);
          else {
            const ax = p[0] - s.pos[0];
            const az = p[2] - s.pos[2];
            const l = Math.hypot(ax, az) || 1;
            roll(-az / l, ax / l);
          }
        }
        return true;
      }
    }
    if (s.act === 'swipe' && s.phase === 'tell') {
      const ax = p[0] - s.pos[0];
      const az = p[2] - s.pos[2];
      const dist = Math.hypot(ax, az);
      if (dist < 1.0) {
        if (s.t >= 0.3) {
          if (lane) roll(lane[0], lane[1]);
          else roll(ax / (dist || 1), az / (dist || 1));
        } else stop();
        return true;
      }
    }
    return false;
  };
  self.toward = toward;
  self.react = react;
  self.roll = roll;
  return self;
}

// The tank's legs in the order the rat baits them.
const POSTS = [[13.6, 3.2], [15.6, 3.2], [15.6, 1.2], [13.6, 1.2]];

/** One frame of phase 1's bait. */
function baitFrame(dr, st) {
  dr.frame++;
  const f = fight();
  const b = f.brain;
  const s = f.shiro;
  D.input('squeak', false);
  if (dr.react(f)) return;
  if (b.slams !== st.slams) {
    st.slams = b.slams;
    st.k++;
  }
  const p = pos();
  if (!st.there) {
    // Round the skylight, to the first leg.
    const way = st.way[0];
    if (way) {
      if (Math.hypot(way[0] - p[0], way[1] - p[2]) < 0.25) st.way.shift();
      else dr.toward(way[0], way[1], { sprint: true });
      return;
    }
    st.there = true;
  }
  const post = POSTS[st.k % POSTS.length];
  const dx = s.pos[0] - post[0];
  const dz = s.pos[2] - post[1];
  const l = Math.hypot(dx, dz) || 1;
  const bait = [post[0] + (dx / l) * 0.42, post[1] + (dz / l) * 0.42];
  const d = Math.hypot(bait[0] - p[0], bait[1] - p[2]);
  if (d > 0.07) dr.toward(bait[0], bait[1], { sprint: d > 1, mag: d < 0.2 ? 0.5 : 1 });
  else stop();
  if (b.drawn < 60 && dr.frame % 40 === 0) D.input('squeak', true);
}

/** Along the deck, away from him, not off its ends. */
const deckRoll = (z, sz) => {
  const away = z >= sz ? 1 : -1;
  if (z + away * 0.7 > 14.2 || z + away * 0.7 < 4.8) return -away;
  return away;
};
const BOLT_Z = [5.6, 7.1, 8.6];
const BOLT_IDS = ['bolt_a', 'bolt_b', 'bolt_c'];

/** One frame of phase 2. */
async function boltFrame(dr, st) {
  dr.frame++;
  const f = fight();
  const b = f.brain;
  const H = D.region('kurosawa');
  const p = pos();
  if (b.retries !== st.retries) {
    st.retries = b.retries;
    st.leg = 'ladder';
    st.turned = false;
    D.input('gnaw', false);
    note(`retry at ${r3(now() - st.t0)} s`);
  }
  if (st.leg !== st.noted) {
    st.noted = st.leg;
    note(`${r3(now() - st.t0)} s: ${st.leg} at ${r2v(p)} ${mode()}, Shiro ${f.shiro.act} ${r2v(f.shiro.pos)}, ${b.mode}`);
  }
  if (st.leg !== 'pipe' && !(st.leg === 'pole' && p[1] > 0.15) && dr.react(f, st.leg === 'gnaw' || st.leg === 'deck' ? [0, deckRoll(p[2], f.shiro.pos[2])] : null)) return;
  const onDeck = p[1] > 0.7 && p[1] < 1.1 && p[0] > 15.9;
  switch (st.leg) {
    case 'ladder': {
      if (p[1] > 1.1) {
        st.leg = 'gallery';
        break;
      }
      if (onDeck) {
        st.leg = 'deck';
        break;
      }
      if (Math.hypot(13.7 - p[0], 4.0 - p[2]) < 0.1) {
        st.leg = 'pole';
        stop();
        break;
      }
      dr.toward(13.7, 4.0, { sprint: true, mag: Math.hypot(13.7 - p[0], 4.0 - p[2]) < 0.3 ? 0.6 : 1 });
      break;
    }
    case 'pole': {
      if (mode() === 'ground' && player().grounded && p[1] > 1.2) {
        stop();
        st.leg = 'gallery';
        break;
      }
      D.input('sneak', false);
      D.input('sprint', false);
      // Up the pole is the stick toward it, whatever the camera does.
      D.input('move', stickFor(/climb|pole/.test(mode()) ? 0 : 13.7 - p[0], /climb|pole/.test(mode()) ? -1 : 3.775 - p[2], /climb|pole/.test(mode()) ? 1 : 0.7));
      break;
    }
    case 'gallery':
      if (p[1] < 1) {
        st.leg = 'ladder';
        break;
      }
      if (Math.hypot(15.92 - p[0], 3.46 - p[2]) < 0.04) {
        st.leg = 'pipe';
        break;
      }
      dr.toward(15.92, 3.46, { sneak: true, mag: Math.hypot(15.92 - p[0], 3.46 - p[2]) < 0.15 ? 0.5 : 1 });
      break;
    case 'pipe':
      if (mode() === 'ground' && player().grounded && p[1] < 1.0 && st.onLine) {
        stop();
        st.leg = p[1] > 0.7 ? 'deck' : 'ladder';
        st.onLine = false;
        D.input('sneak', false);
        break;
      }
      if (mode() === 'balance') st.onLine = true;
      else if (!st.onLine && p[1] < 1) {
        st.leg = 'ladder';
        break;
      }
      D.input('sneak', true);
      // Onto the pipe's line first: the wind blows a rat east along the gallery.
      if (!st.onLine && p[0] > 15.92 + (p[2] - 3.46) * 0.25 + 0.03) D.input('move', stickFor(-1, 0.1, 0.8));
      else D.input('move', stickFor(16.27 - p[0], 4.85 - p[2], 0.95));
      break;
    case 'deck': {
      if (p[1] < 0.7) {
        st.leg = 'ladder';
        break;
      }
      const n = H.cut;
      const z = BOLT_Z[Math.min(n, 2)];
      if (Math.hypot(16.44 - p[0], z - p[2]) < 0.1) {
        stop();
        st.leg = 'gnaw';
        break;
      }
      dr.toward(16.44, z, { sprint: Math.abs(z - p[2]) > 0.8, mag: Math.hypot(16.44 - p[0], z - p[2]) < 0.2 ? 0.5 : 1 });
      break;
    }
    case 'gnaw': {
      const n = H.cut;
      if (n >= 3) {
        D.input('gnaw', false);
        st.leg = 'exit';
        note(`third bolt at ${r3(now() - st.t0)} s`);
        break;
      }
      const z = BOLT_Z[n];
      if (p[1] < 0.7 || Math.hypot(16.44 - p[0], z - p[2]) > 0.16) {
        D.input('gnaw', false);
        st.leg = 'deck';
        break;
      }
      D.input('gnaw', true);
      st.bolt = BOLT_IDS[n];
      break;
    }
    case 'exit':
      if (p[2] > 9.7) {
        stop();
        D.input('sprint', false);
        break;
      }
      dr.toward(16.44, 9.9, { sprint: true });
      break;
    default:
      break;
  }
}

/** Steers the needle back to the band's middle. */
function steerFrame() {
  const t = D.region('tailHold');
  if (!t) return;
  const off = t.needle - 0.5;
  D.input('move', [Math.abs(off) < 0.04 ? 0 : Math.max(-1, Math.min(1, -off * 8)), 0]);
}

/** Collects a phase's numbers and the rule checks every case shares. */
function rules(b) {
  const bad = [];
  if (b.minTell !== null && b.minTell < 0.8 - 1e-6) bad.push(`a tell of ${b.minTell} s`);
  if (b.minGap !== null && b.minGap < 1.2 - 1e-6) bad.push(`two strikes ${b.minGap} s apart`);
  return bad;
}

const quote = (b) => ({ strikes: b.strikes.length, minTell: b.minTell, minGap: b.minGap, maxGap: b.maxGap, tells: b.strikes.slice(0, 6).map((x) => `${x.move} ${x.tell}`) });

const seenShot = {};
async function caseP1() {
  const t0 = await startAt(1, F.seed ?? 1);
  const dr = driver();
  const st = { slams: 0, k: 0, there: false, way: [[7.3, 5.5], [12.6, 4.6]] };
  let last = null;
  while (fight().brain.phase === 1) {
    if (now() - t0 > 95) return { ok: false, reason: `phase 1 not over in 95 s (${JSON.stringify({ slams: fight().brain.slams, mode: fight().brain.mode, at: r2v(pos()), shiro: r2v(fight().shiro.pos) })})` };
    baitFrame(dr, st);
    last = fight().brain;
    const f = fight();
    const d = Math.hypot(f.shiro.pos[0] - pos()[0], f.shiro.pos[2] - pos()[2]);
    for (const [key, when] of [['run', f.shiro.act === 'run' && d < 3.5], ['tell', f.shiro.act === 'pounce' && f.shiro.phase === 'tell' && f.shiro.t > 0.55], ['leap', f.shiro.act === 'pounce' && f.shiro.phase === 'strike'], ['stun', f.shiro.act === 'stun' && f.shiro.t > 1]]) {
      if (when && !seenShot[key]) {
        seenShot[key] = true;
        await S.shot(`shiro_fight_p1_${key}`);
      }
    }
    await S.frames(1);
  }
  clearInput();
  const sec = r3(now() - t0);
  const b = last;
  const phases = D.events().filter((e) => e.type === 'boss:phase' && e.t >= t0).map((e) => e.data.n);
  note(`phase 1 in ${sec} s: ${JSON.stringify(quote(b))}, slams ${b.slams}, will ${fight().shiro.will.ticks}, phases ${phases}, log ${JSON.stringify(b.log.slice(-8))}`);
  const bad = rules(b);
  if (sec >= 90) bad.push(`${sec} s`);
  if (fight().shiro.will.ticks !== 6) bad.push(`will ${fight().shiro.will.ticks}`);
  if (!phases.includes(2)) bad.push('no boss:phase 2');
  await S.shot('shiro_fight_p1_end');
  return { ok: bad.length === 0, reason: bad.join('; ') || `phase 1 in ${sec} s`, summary: { sec, ...quote(b) } };
}

async function caseP2() {
  const t0 = await startAt(2, F.seed ?? 1);
  const dr = driver();
  const st = { leg: 'ladder', retries: 0, t0 };
  let last = null;
  const shots = { deck: false };
  while (fight().brain.phase === 2) {
    if (now() - t0 > 125) return { ok: false, reason: `phase 2 not over in 125 s (${JSON.stringify({ leg: st.leg, cut: D.region('kurosawa').cut, mode: fight().brain.mode, retries: fight().brain.retries, at: r2v(pos()), m: mode(), shiro: r2v(fight().shiro.pos) })})` };
    await boltFrame(dr, st);
    last = fight().brain;
    if (st.leg === 'gnaw' && !shots.deck) {
      shots.deck = true;
      await S.shot('shiro_fight_p2_bolt');
    }
    const sh = fight().shiro;
    if (sh.act === 'pounce' && sh.phase === 'strike' && sh.aim && sh.aim[1] > 0.5 && !shots.up) {
      shots.up = true;
      await S.shot('shiro_fight_p2_up');
    }
    if (sh.act === 'ambush' && !shots.ambush) {
      shots.ambush = true;
      await S.shot('shiro_fight_p2_ambush');
    }
    await S.frames(1);
  }
  clearInput();
  const sec = r3(now() - t0);
  const b = last;
  const events = D.events().filter((e) => e.t >= t0 && e.type === 'mission:event').map((e) => e.data.type);
  const want = ['bolt_1', 'bolt_2', 'bolt_3', 'letter_creak', 'letter_fallen'].filter((k) => !events.includes(k));
  note(`phase 2 in ${sec} s: ${JSON.stringify(quote(b))}, retries ${b.retries}, ambushes ${events.filter((e) => e === 'shiro_ambush').length}, log ${JSON.stringify(b.log.slice(-8))}`);
  const bad = rules(b);
  if (sec >= 120) bad.push(`${sec} s`);
  if (want.length) bad.push(`no ${want.join(', ')}`);
  await S.waitSim(1.2);
  await S.shot('shiro_fight_p2_end');
  return { ok: bad.length === 0, reason: bad.join('; ') || `phase 2 in ${sec} s`, summary: { sec, ...quote(b), retries: b.retries } };
}

async function caseP3() {
  const tE = now();
  const t0 = await startAt(3, F.seed ?? 1);
  await S.until('the window', () => D.region('tailHold')?.phase === 'window', 5);
  await S.shot('shiro_fight_p3_window');
  await S.waitSim(0.4);
  D.input('gadget', true);
  await S.until('the hold', () => D.region('tailHold')?.phase === 'hold', 3);
  await S.waitSim(1);
  await S.shot('shiro_fight_p3_hold');
  let ended = false;
  while (!ended) {
    if (now() - t0 > 40) return { ok: false, reason: `no end in 40 s (${JSON.stringify(D.region('tailHold'))})` };
    steerFrame();
    ended = D.events().some((e) => e.type === 'boss:end' && e.t >= t0);
    await S.frames(1);
  }
  clearInput();
  const types = D.events().filter((e) => e.t >= tE && e.type === 'mission:event').map((e) => e.data.type);
  const sec = r3(now() - t0);
  const b = fight().brain;
  const will = fight().shiro.will.ticks;
  note(`phase 3 in ${sec} s: will ${will}, outcome ${b.outcome}, events ${types.filter((x) => /shiro_|boss/.test(x)).join(' ')}`);
  const bad = [];
  for (const k of ['shiro_slips', 'shiro_pulled_up']) if (!types.includes(k)) bad.push(`no ${k}`);
  if (will !== 0) bad.push(`will ${will}`);
  if (b.outcome !== 'won') bad.push(`outcome ${b.outcome}`);
  return { ok: bad.length === 0, reason: bad.join('; ') || `phase 3 in ${sec} s, shiro_pulled_up and boss:end`, summary: { sec } };
}

const SPOTS = {
  open_roof: [12.5, 0, 8.2],
  under_tank: [14.6, 0, 2.2],
  catwalk: [16.44, 0.9, 7.1],
  antenna: [15.58, 0, 14.03],
  tetsu_corner: [11.2, 0, 15.3],
  roof_door: [4.1, 0, 7.05],
  edge: [19.8, 0, 2.2],
  behind_frame: [18.1, 0, 9.2],
};

async function caseNoIdle() {
  const rows = [];
  const bad = [];
  for (const phase of [1, 2]) {
    for (const [name, at] of Object.entries(SPOTS)) {
      await startAt(phase, 1, { noDud: NO_DUD });
      D.region('cameraPlace', { feet: at, yaw: 0, pitch: 0.3 });
      // Braced: a gust carries a rat that is not sneaking, and this one must stay on its spot.
      D.input('sneak', true);
      const steps0 = fight().brain.steps;
      for (let i = 0; i < 16 * 60; i++) {
        if (i % 6 === 0) D.region('health', { refill: true });
        await S.frames(1);
      }
      const b = fight().brain;
      const row = `${phase} ${name}: first ${b.firstTell} max gap ${b.maxGap} max state ${b.maxModeRun} tells ${b.tells}`;
      rows.push(row);
      const quiet = b.firstTell === null || b.firstTell > 6 || b.maxGap > 6 || b.maxModeRun > 8;
      if (quiet) bad.push(`${row}; log ${JSON.stringify(b.log.slice(-6))}`);
      if (!Number.isFinite(steps0)) bad.push('no brain');
      if (name === 'behind_frame' || name === 'catwalk') note(`log ${phase} ${name}: ${JSON.stringify(b.log.slice(-14))}`);
    }
  }
  note(rows.join(' | '));
  return { ok: bad.length === 0, reason: bad.length ? `${NO_DUD ? 'dud rule off: ' : ''}${bad.length} of 16 stalled: ${bad[0]}` : `16 of 16: a tell within 6 s, no state over 8 s (${NO_DUD ? 'the dud rule off' : 'the dud rule on'})`, summary: { rows } };
}

async function trace(phase, seed, sec) {
  const t0 = await startAt(phase, seed);
  const dr = driver();
  const st1 = { slams: 0, k: 0, there: false, way: [[7.3, 5.5], [12.6, 4.6]] };
  const st2 = { leg: 'ladder', retries: 0, t0 };
  const rows = [];
  for (let n = 0; n < sec * 60; n++) {
    const f = fight();
    const p = player();
    rows.push(JSON.stringify({ h: p.pos.map(r3), st: r3(p.stamina), hp: p.health ? p.health.pips : null, cy: r3(camYaw()), s: f.shiro.pos, y: f.shiro.yaw, a: `${f.shiro.act}:${f.shiro.phase}:${f.shiro.t}`, m: `${f.brain.phase}:${f.brain.mode}:${f.brain.steps}`, w: f.shiro.will.ticks }));
    if (f.brain.phase === 1) baitFrame(dr, st1);
    else if (f.brain.phase === 2) await boltFrame(dr, st2);
    else if (D.region('tailHold')?.phase === 'window') D.input('gadget', true);
    else steerFrame();
    await S.frames(1);
    if (f.brain.mode === 'over' || f.brain.phase !== phase) break;
  }
  clearInput();
  return rows;
}

async function caseReplay() {
  const out = [];
  for (const phase of F.phases || [1, 2, 3]) {
    const seed = F.seed ?? 2;
    const a = await trace(phase, seed, F.sec ?? 30);
    await S.waitSim(0.37);
    const b = await trace(phase, seed, F.sec ?? 30);
    const n = Math.min(a.length, b.length);
    let first = -1;
    for (let i = 0; i < n; i++) {
      if (a[i] !== b[i]) {
        first = i;
        break;
      }
    }
    if (first >= 0) return { ok: false, reason: `phase ${phase}: the runs part at frame ${first}: ${a[first]} vs ${b[first]}, before ${a[Math.max(0, first - 1)]}` };
    if (a.length !== b.length) return { ok: false, reason: `phase ${phase}: ${a.length} frames against ${b.length}` };
    out.push(`phase ${phase}: ${n} frames match (${r3(n / 60)} s), last ${a[n - 1]}`);
    note(out[out.length - 1]);
  }
  return { ok: true, reason: out.join('; '), summary: { out } };
}

async function caseSwipe() {
  // Haru in the open with Shiro before him: the play camera looks over the rat at his front. Each frame is held on the staged tell.
  D.region('cameraPlace', { feet: [11, 0, 8.6], yaw: Math.PI / 2, pitch: 0.2 });
  await S.waitSim(0.3);
  D.region('shiroBoss', { op: 'spawn', at: [12.4, 0, 8.6], yaw: -Math.PI / 2, fight: true });
  const bad = [];
  for (const [i, t] of [0.2, 0.5, 0.78].entries()) {
    const r = D.region('shiroBoss', { op: 'pose', pose: 'swipe', at: [12.4, 0, 8.6], yaw: -Math.PI / 2, t });
    if (!(r.fx.arc > 0)) bad.push(`no arc at ${t}: ${JSON.stringify(r.fx)}`);
    await S.frames(2);
    await S.shot(`shiro_swipe_front_${i + 1}`);
  }
  D.region('cameraPlace', { feet: [10.6, 0, 8.0], yaw: 1.2, pitch: 0.25 });
  await S.waitSim(0.2);
  D.region('shiroBoss', { op: 'pose', pose: 'swipe', at: [12.4, 0, 8.6], yaw: -Math.PI / 2, t: 0.6 });
  await S.frames(2);
  await S.shot('shiro_swipe_front_near');
  D.region('shiroBoss', { op: 'thaw' });
  // The new moves from the side: the run, the pounce up onto the deck, the hop back down.
  D.region('cameraPlace', { feet: [12.6, 0, 7.1], yaw: Math.PI / 2, pitch: 0.12 });
  await S.waitSim(0.3);
  D.region('shiroBoss', { op: 'pose', pose: 'idle', at: [14.8, 0, 4.2], yaw: 0 });
  D.region('shiroBoss', { op: 'thaw' });
  D.region('shiroBoss', { op: 'move', act: 'run', to: [14.8, 0, 12] });
  await S.waitSim(0.95);
  await S.shot('shiro_move_run');
  D.region('shiroBoss', { op: 'pose', pose: 'idle', at: [15.45, 0, 7.1], yaw: Math.PI / 2 });
  D.region('shiroBoss', { op: 'thaw' });
  D.region('shiroBoss', { op: 'pounce', to: [16.3, 0.9, 7.1] });
  await S.waitSim(0.86);
  await S.shot('shiro_move_up');
  await S.until('the landing', () => { const a = fight().shiro.act; return a !== 'pounce' || fight().shiro.phase === 'recover'; }, 3);
  const deck = fight().shiro.pos[1];
  await S.waitSim(0.5);
  await S.shot('shiro_move_deck');
  if (Math.abs(deck - 0.9) > 0.03) bad.push(`the pounce up landed at ${deck}`);
  D.region('shiroBoss', { op: 'remove' });
  return { ok: bad.length === 0, reason: bad.join('; ') || 'the arc shows through the tell, from the front' };
}

const CASES = { p1: caseP1, p2: caseP2, p3: caseP3, no_idle: caseNoIdle, replay: caseReplay, swipe: caseSwipe };
D.ui('setting', { path: 'access.subtitles', value: false });
D.region('movePreset', { name: 'weighty' });
D.region('aiCones', { on: false });
const r = await CASES[CASE]();
clearInput();
return { ...r, log };
