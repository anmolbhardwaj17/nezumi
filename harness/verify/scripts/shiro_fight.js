// P6-031 Shiro's fight, driven with real input only (the script reads state, it stages nothing once a fight runs). window.__shiroFight.case:
//   p1        phase 1: a squeak draws him, the rat stands before the tank's legs and steps aside as the ring tightens. FAILS over 90 s, under 3 slams, a tell under 0.8 s, two strikes
//             inside 1.2 s, or no boss:phase 2. Quotes the time, the tells and the gaps.
//   p2        phase 2: the ladder, the feed pipe, the catwalk, the three bolts, dodging his strikes, out of the fall lane. FAILS over 120 s or no boss:phase 3.
//   p3        phase 3: the staged window shot, the press, the hold, steering the needle back: FAILS without shiro_pulled_up and boss:end. Shots of the window and the hold.
//   no_idle   Haru still at the 8 spots in phases 1 and 2. FAILS when a spot has no tell within 6 s or a state runs over 8 s without one; quotes the brain log.
//             `?shiroNoDud=1` (NEZUMI_QUERY) turns the dud rule off: the negative control, it must fail.
//   still     P6-035 Haru stands still at the start of phase 1 and of phase 2 for 60 s, health not refilled: a tell within 6 s of each start, a tell at least every 8 s after it, no brain state over 8 s
//             without one, and every knock out restarts the phase (the retry count follows, the phase stays, the brain's clocks start over). Proves no idle and no livelock.
//   gust_ring P6-035 staged pounces from one spot at 8 yaws and four ranges (1.2 and 1.7 m plain, 1.7 and 2.6 m with a gust: the 1.5x reach), Haru away: the ring at the tell is the spot cut to his reach,
//             and his feet stop pawAhead (0.2 m) short of its centre when the leap ends. FAILS when a landing is more than 3 cm off that, or a gust pounce does not reach past 1.8 m.
//   replay    one seed played twice in one page per phase, 0.37 s of sim apart, the first run cold (the page's first fight): every frame must match for 30 s.
//   replay_bot P6-034 the same with the input only bot (`debug.shiroBot`, exact profile): the first run cold, every frame and log line must match.
//   swipe     stills of the swipe's tell from the front at the play camera (the raised paw, the arc on the floor).
//   cam       P6-033 the boss camera, every phase on this driver (see caseCam).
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
const BOLT_X = 16.52;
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
      // Up the pole is the stick as it was at the grab (`climbStickLatch`), whatever the camera does since: a thumb holds still, and the boss camera swings all through a climb.
      if (/climb|pole/.test(mode())) D.input('move', st.grab ?? [0, 1]);
      else {
        st.grab = stickFor(13.7 - p[0], 3.775 - p[2], 0.7);
        D.input('move', st.grab);
      }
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
      // Anywhere in the teeth's reach, not one exact stand: his body on the deck (P6-060) can hold a rat off a point for 10 s.
      if (Math.hypot(BOLT_X - p[0], z - p[2]) < 0.12) {
        stop();
        st.leg = 'gnaw';
        break;
      }
      dr.toward(BOLT_X, z, { sprint: Math.abs(z - p[2]) > 0.8, mag: Math.hypot(BOLT_X - p[0], z - p[2]) < 0.2 ? 0.5 : 1 });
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
      if (p[1] < 0.7 || Math.hypot(16.74 - p[0], z - p[2]) > 0.33) {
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
/** Runs `D.shiroBot(opts)` while `each()` looks at the fight once a frame (stills); resolves with the bot's result. P6-034: the cases below are played by the exact profile of the input only bot. */
async function playBot(opts, each) {
  let done = null;
  const run = D.shiroBot({ profile: F.profile || 'exact', seed: F.botSeed ?? 0, logMax: 400, ...opts }).then((r) => {
    done = r;
  });
  while (!done) {
    if (each) await each();
    await S.frames(1);
  }
  await run;
  clearInput();
  for (const l of done.log.slice(-6)) note(`bot ${l}`);
  return done;
}

const quoteRow = (row) => ({ strikes: row.strikes, minTell: row.minTell, minGap: row.minGap, maxGap: row.maxGap, tells: row.tells });
const rulesRow = (row) => {
  const bad = [];
  if (row.minTell !== null && row.minTell < 0.8 - 1e-6) bad.push(`a tell of ${row.minTell} s`);
  if (row.minGap !== null && row.minGap < 1.2 - 1e-6) bad.push(`two strikes ${row.minGap} s apart`);
  return bad;
};

async function caseP1() {
  const t0 = await startAt(1, F.seed ?? 1);
  const done = await playBot({ phase: 1, timeout: 95 }, async () => {
    const f = fight();
    const d = Math.hypot(f.shiro.pos[0] - pos()[0], f.shiro.pos[2] - pos()[2]);
    for (const [key, when] of [['run', f.shiro.act === 'run' && d < 3.5], ['tell', f.shiro.act === 'pounce' && f.shiro.phase === 'tell' && f.shiro.t > 0.55], ['leap', f.shiro.act === 'pounce' && f.shiro.phase === 'strike'], ['stun', f.shiro.act === 'stun' && f.shiro.t > 0.5]]) {
      if (when && !seenShot[key]) {
        seenShot[key] = true;
        await S.shot(`shiro_fight_p1_${key}`);
      }
    }
  });
  const sec = r3(now() - t0);
  const row = done.phases[0] || {};
  const phases = D.events().filter((e) => e.type === 'boss:phase' && e.t >= t0).map((e) => e.data.n);
  note(`phase 1 in ${done.sim} s of bot clock (${sec} s of page sim): ${JSON.stringify(quoteRow(row))}, slams ${row.slams}, will ${fight().shiro.will.ticks}, phases ${phases}, dodges ${done.dodges}, squeaks ${done.squeaks}, pips lost ${done.pipsLost}`);
  if (!done.ok) return { ok: false, reason: `phase 1: ${done.reason}` };
  const bad = rulesRow(row);
  if (done.sim >= 90) bad.push(`${done.sim} s`);
  if (fight().shiro.will.ticks !== 6) bad.push(`will ${fight().shiro.will.ticks}`);
  if (!phases.includes(2)) bad.push('no boss:phase 2');
  await S.shot('shiro_fight_p1_end');
  return { ok: bad.length === 0, reason: bad.join('; ') || `phase 1 in ${r3(done.sim)} s (exact bot)`, summary: { sec: done.sim, ...quoteRow(row) } };
}

async function caseP2() {
  const t0 = await startAt(2, F.seed ?? 1);
  const shots = {};
  const done = await playBot({ phase: 2, timeout: 125 }, async () => {
    const p = pos();
    if (!shots.deck && mode() === 'gnaw') {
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
    void p;
  });
  const row = done.phases[0] || {};
  const events = D.events().filter((e) => e.t >= t0 && e.type === 'mission:event').map((e) => e.data.type);
  const want = ['bolt_1', 'bolt_2', 'bolt_3', 'letter_creak', 'letter_fallen'].filter((k) => !events.includes(k));
  note(`phase 2 in ${done.sim} s: ${JSON.stringify(quoteRow(row))}, retries ${done.retries}, ambushes ${events.filter((e) => e === 'shiro_ambush').length}, dodges ${done.dodges}, pips lost ${done.pipsLost}`);
  if (!done.ok) return { ok: false, reason: `phase 2: ${done.reason}` };
  const bad = rulesRow(row);
  if (done.sim >= 120) bad.push(`${done.sim} s`);
  if (want.length) bad.push(`no ${want.join(', ')}`);
  await S.waitSim(1.2);
  await S.shot('shiro_fight_p2_end');
  return { ok: bad.length === 0, reason: bad.join('; ') || `phase 2 in ${r3(done.sim)} s (exact bot)`, summary: { sec: done.sim, ...quoteRow(row), retries: done.retries } };
}

async function caseP3() {
  const tE = now();
  const t0 = await startAt(3, F.seed ?? 1);
  const shots = {};
  const done = await playBot({ phase: 3, timeout: 40 }, async () => {
    const th = D.region('tailHold');
    if (th && th.phase === 'window' && !shots.window) {
      shots.window = true;
      await S.shot('shiro_fight_p3_window');
    }
    if (th && th.phase === 'hold' && th.t > 1 && !shots.hold) {
      shots.hold = true;
      await S.shot('shiro_fight_p3_hold');
    }
  });
  const types = D.events().filter((e) => e.t >= tE && e.type === 'mission:event').map((e) => e.data.type);
  const sec = r3(now() - t0);
  const b = fight().brain;
  const will = fight().shiro.will.ticks;
  note(`phase 3 in ${done.sim} s of bot clock (${sec} s of page sim): will ${will}, outcome ${b.outcome}, pips lost ${done.pipsLost}, events ${types.filter((x) => /shiro_|boss/.test(x)).join(' ')}`);
  if (!done.ok) return { ok: false, reason: `phase 3: ${done.reason} (${JSON.stringify(D.region('tailHold'))})` };
  const bad = [];
  for (const k of ['shiro_slips', 'shiro_pulled_up']) if (!types.includes(k)) bad.push(`no ${k}`);
  if (!D.events().some((e) => e.type === 'boss:end' && e.t >= t0)) bad.push('no boss:end');
  if (will !== 0) bad.push(`will ${will}`);
  if (b.outcome !== 'won') bad.push(`outcome ${b.outcome}`);
  return { ok: bad.length === 0, reason: bad.join('; ') || `phase 3 in ${r3(done.sim)} s, shiro_pulled_up and boss:end (exact bot)`, summary: { sec: done.sim } };
}

async function caseStill() {
  const rows = [];
  const bad = [];
  for (const phase of [1, 2]) {
    const t0 = await startAt(phase, 1);
    D.input('sneak', true);
    let attemptAt = now();
    let attemptFirst = null;
    let lastTells = 0;
    let lastTellAt = now();
    let retries = fight().brain.retries;
    let knocks = 0;
    let wasOut = false;
    let maxSince = 0;
    let maxRun = 0;
    let maxFirst = 0;
    let strikes = 0;
    let restarts = 0;
    let stalePhase = false;
    for (let i = 0; i < 60 * 60; i++) {
      await S.frames(1);
      const b = fight().brain;
      const t = now();
      if (b.phase !== phase) stalePhase = true;
      if (b.retries !== retries) {
        // A knock out restarted the phase: the brain's clocks start over.
        retries = b.retries;
        restarts++;
        if (attemptFirst === null) bad.push(`phase ${phase}: a retry before any tell`);
        attemptAt = t;
        attemptFirst = null;
        lastTells = 0;
        lastTellAt = t;
      }
      if (b.tells > lastTells || (b.tells > 0 && attemptFirst === null)) {
        if (attemptFirst === null) {
          attemptFirst = t - attemptAt;
          maxFirst = Math.max(maxFirst, attemptFirst);
        }
        lastTells = b.tells;
        lastTellAt = t;
      }
      maxSince = Math.max(maxSince, t - lastTellAt, attemptFirst === null ? t - attemptAt : 0);
      maxRun = Math.max(maxRun, b.maxModeRun);
      strikes = Math.max(strikes, b.strikes.length);
      const out = player().knockedOut === true;
      if (out && !wasOut) knocks++;
      wasOut = out;
    }
    D.input('sneak', false);
    const b = fight().brain;
    const row = `phase ${phase}: first tell ${r3(maxFirst)} s (worst of ${restarts + 1} attempts), longest gap without a tell ${r3(maxSince)} s, longest state ${r3(maxRun)} s, knock outs ${knocks}, restarts ${restarts}, strikes in the last attempt ${b.strikes.length}, pips ${player().health ? player().health.pips : '?'}`;
    rows.push(row);
    note(row);
    if (maxFirst > 6) bad.push(`phase ${phase}: first tell ${r3(maxFirst)} s (want 6 or less)`);
    if (maxSince > 8) bad.push(`phase ${phase}: ${r3(maxSince)} s without a tell (want 8 or less)`);
    if (maxRun > 8) bad.push(`phase ${phase}: a state ran ${r3(maxRun)} s without a tell`);
    if (stalePhase) bad.push(`phase ${phase}: the brain left the phase (a knock out must restart it)`);
    if (Math.abs(restarts - knocks) > 1) bad.push(`phase ${phase}: ${knocks} knock outs but ${restarts} restarts`);
    if (phase === 2 && knocks < 1) bad.push('phase 2: a still Haru was never knocked out in 60 s');
    if (phase === 2 && restarts < 1) bad.push('phase 2: no restart seen');
    void t0;
  }
  return { ok: bad.length === 0, reason: bad.join('; ') || rows.join(' | '), summary: { rows } };
}

async function caseGustRing() {
  await startAt(2, 1);
  D.region('shiroBoss', { op: 'brain', on: false });
  D.region('shiroBoss', { op: 'fight', on: false });
  D.region('cameraPlace', { feet: [4.1, 0, 7.05], yaw: 0, pitch: 0.3 });
  const from = [12.5, 0, 8.2];
  const rows = [];
  const bad = [];
  for (const [d, gust] of [[1.2, false], [1.7, false], [1.7, true], [2.6, true]]) {
    for (let k = 0; k < 8; k++) {
      const yaw = (k * Math.PI) / 4 + 0.3;
      D.region('shiroBoss', { op: 'pose', pose: 'idle', at: from, yaw, t: 0.1 });
      await S.waitSim(0.2);
      D.region('shiroBoss', { op: 'thaw' });
      const to = [from[0] + Math.sin(yaw) * d, 0, from[2] + Math.cos(yaw) * d];
      D.region('shiroBoss', { op: 'pounce', to, gust });
      let aim = null;
      let rec = null;
      for (let i = 0; i < 60 * 4 && !rec; i++) {
        await S.frames(1);
        const sh = D.region('shiroBoss');
        if (sh && sh.act === 'pounce' && sh.aim) aim = sh.aim.slice();
        if (sh && sh.act === 'pounce' && sh.phase === 'recover') rec = sh.pos.slice();
      }
      if (!aim || !rec) {
        bad.push(`d ${d} gust ${gust} yaw ${k}: no landing (aim ${JSON.stringify(aim)})`);
        continue;
      }
      const want = Math.min(d, gust ? 2.7 : 1.8);
      const reached = Math.hypot(aim[0] - from[0], aim[2] - from[2]);
      const off = Math.hypot(rec[0] - aim[0], rec[2] - aim[2]);
      rows.push({ d, gust, reached: r3(reached), off: r3(off) });
      if (Math.abs(reached - want) > 0.03) bad.push(`d ${d} gust ${gust} yaw ${k}: ring ${r3(reached)} m out, want ${want}`);
      if (Math.abs(off - 0.2) > 0.03) bad.push(`d ${d} gust ${gust} yaw ${k}: feet ${r3(off)} m from the ring centre, want 0.2`);
      await S.waitSim(0.8);
    }
  }
  const worst = Math.max(...rows.map((r) => Math.abs(r.off - 0.2)));
  note(`${rows.length} pounces: ${[...new Set(rows.map((r) => `${r.d}${r.gust ? 'g' : ''}: ring ${r.reached} feet ${r.off}`))].join(' | ')}; worst miss of the 0.2 m stop ${r3(worst)} m`);
  return { ok: bad.length === 0, reason: bad.slice(0, 4).join('; ') || `${rows.length} pounces land 0.2 m short of the ring's centre (worst ${r3(worst)} m), a gust one reaches 2.7 m`, summary: { rows } };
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

/** P6-034 one run of the bot (`profile`, default exact) for `sec` s of its clock from a fresh phase start: a row per frame and the bot's log. */
async function traceBot(phase, seed, sec) {
  await startAt(phase, seed);
  const rows = [];
  let done = null;
  const run = D.shiroBot({ phase, profile: F.profile || 'exact', seed: F.botSeed ?? 0, timeout: sec, logMax: 5000 }).then((r) => {
    done = r;
  });
  while (!done) {
    const f = fight();
    const p = player();
    rows.push(JSON.stringify({ h: p.pos.map(r3), st: r3(p.stamina), hp: p.health ? p.health.pips : null, cy: r3(camYaw()), s: f.shiro.pos, y: f.shiro.yaw, a: `${f.shiro.act}:${f.shiro.phase}:${f.shiro.t}`, m: `${f.brain.phase}:${f.brain.mode}:${f.brain.steps}`, w: f.shiro.will.ticks }));
    await S.frames(1);
  }
  await run;
  clearInput();
  return { rows, log: done.log, sim: done.sim, ok: done.ok };
}

/** P6-034 the input only bot plays one seed twice in one page per phase, 0.37 s of sim apart (the first run cold: no warm up call, the page's first fight): every frame and every line of its log must match. */
async function caseReplayBot() {
  const out = [];
  for (const phase of F.phases || [1]) {
    const seed = F.seed ?? 2;
    const a = await traceBot(phase, seed, F.sec ?? 30);
    await S.waitSim(0.37);
    const b = await traceBot(phase, seed, F.sec ?? 30);
    const n = Math.min(a.rows.length, b.rows.length);
    let first = -1;
    for (let i = 0; i < n; i++) {
      if (a.rows[i] !== b.rows[i]) {
        first = i;
        break;
      }
    }
    if (first >= 0) return { ok: false, reason: `phase ${phase}: the runs part at frame ${first}: ${a.rows[first]} vs ${b.rows[first]}, before ${a.rows[Math.max(0, first - 1)]}; bot A ${a.log.slice(-4).join(' | ')}; bot B ${b.log.slice(-4).join(' | ')}` };
    if (a.rows.length !== b.rows.length) return { ok: false, reason: `phase ${phase}: ${a.rows.length} frames against ${b.rows.length}` };
    if (JSON.stringify(a.log) !== JSON.stringify(b.log)) return { ok: false, reason: `phase ${phase}: the frames match but the bot logs differ: ${a.log.slice(0, 3).join(' | ')} vs ${b.log.slice(0, 3).join(' | ')}` };
    out.push(`phase ${phase}: ${n} frames match (${r3(n / 60)} s), ${a.log.length} log lines, last ${a.rows[n - 1]}`);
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
  // P6-033: near him, under the boss camera a fight has (a staged shot has no brain: `frame`). His head was cut by the frame under the boss bar here.
  D.region('cameraPlace', { feet: [11.75, 0, 8.3], yaw: 1.2, pitch: 0.25 });
  D.region('shiroBoss', { op: 'frame' });
  D.region('shiroBoss', { op: 'pose', pose: 'swipe', at: [12.4, 0, 8.6], yaw: -Math.PI / 2, t: 0.6 });
  await S.waitSim(1);
  D.region('shiroBoss', { op: 'pose', pose: 'swipe', at: [12.4, 0, 8.6], yaw: -Math.PI / 2, t: 0.6 });
  await S.frames(2);
  await S.shot('shiro_swipe_front_near');
  {
    const b = D.region('bossCam').bodies;
    const bar = (D.ui('hudOverlap') || { items: [] }).items.filter((x) => /^boss(?!Pointer)/.test(x.name));
    const [W, H] = D.region('bossCam').viewport;
    note(`near: Shiro ${JSON.stringify(b.shiro)}`);
    if (b.shiro.out.length) bad.push(`near: ${b.shiro.out.join(',')} out of the frame`);
    for (const it of bar) if (hit(b.shiro.core, { x0: (it.rect[0] / W) * 2 - 1, y1: 1 - (it.rect[1] / H) * 2, x1: (it.rect[2] / W) * 2 - 1, y0: 1 - (it.rect[3] / H) * 2 })) bad.push(`near: ${it.name} over him ${JSON.stringify(b.shiro.core)}`);
  }
  D.region('shiroBoss', { op: 'frame', on: false });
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

// ---- P6-033 the boss camera. The driver plays all three phases, a phase's retries included, with the tracker and a subtitle's framing on all the time (M49 has neither yet, and a line's
// length runs on the wall clock). `region('bossCam').bodies` projects DRAWN points through the live camera (Shiro: head, ears, neck, back, hips, tail, four paws; Haru: skull, back, hips,
// tail tip, feet; Tetsu's body; the ring's and the arc's rims; the letter's top and the lane's corners; the taut line): one anchor cannot see a crop. Sampled every 0.25 s of sim from
// the first step to the last, and every frame for the tells and the snaps. FAILS on the rules at the end of caseCam.
// Negative controls: NEZUMI_QUERY=shiroCamOff=1 (the plain follow camera, P6-028's: Shiro is not framed) and shiroCamCrop=1 (a fixed camera with his feet in the frame and his head cropped).
const QS = new URLSearchParams(location.search);
const CAM_OFF = QS.get('shiroCamOff') === '1';
const CAM_CROP = QS.get('shiroCamCrop') === '1';
// P6-071: the occlusion row is measured every run; its rule (no hidden run over CAM.hiddenMax s) is on by default since attempt 2 (NEZUMI_QUERY=shiroCamOccl=0 turns it off)
// (attempt 1, a sight cost in the orbit plan, moved the input bots' paths and broke shiro_fight_p2; attempt 2 fades what blocks him instead: seeds 1 to 4 hide him 0.25 s at most).
const CAM_OCCL = QS.get('shiroCamOccl') !== '0';
// P6-071 attempt 2: what blocks the real camera's line to his core fades (the subject cone, occluderDither.ts), and the measure sees through a blocker faded to
// SUBJECT_OCC.seenThrough or more (`cameraSees {faded}`). Negative control NEZUMI_QUERY=shiroCamFadeOff=1 (no subject cone: must fail the hidden rule).
const CAM_FADE_OFF = QS.get('shiroCamFadeOff') === '1';
const CAM_PHASES = (QS.get('shiroCamPhases') || '1,2,3').split(',').map(Number);
// P6-036 mission mode (window.__shiroFight = {case: 'cam', mission: 'M49'}): each phase starts as the mission's checkpoint (M49's script starts the fight, real subtitles and the mission's own
// Tetsu), and phase 2 runs on into phase 3 live (the letter's fall into the slip's window is sampled too). The tracker and subtitle rects are still held up all fight.
const MISSION = F.mission || null;
// P6-061: another brain seed (another path for Haru and Shiro), so the camera is judged on more than one driver path.
const CAM_SEED = QS.get('shiroCamSeed') ? Number(QS.get('shiroCamSeed')) : null;
const CAM = { sample: 0.25, still: 2.5, stills: 24, tellStills: 6, range: 6, hiddenMax: 1, snap: { yaw: 0.15, pitch: 0.12, ndc: 0.25, cam: 0.25 } };
// P6-061 diagnosis only: NEZUMI_QUERY=shiroCamSnapCam=<m> fails (and so quotes the rig's trail for) any camera move over <m> a step, tighter than the limit.
if (QS.get('shiroCamSnapCam')) CAM.snap.cam = Math.min(CAM.snap.cam, Number(QS.get('shiroCamSnapCam')));
const pc = (ok, n) => (n ? Math.round((ok / n) * 10000) / 100 : 100);
const TRACKER = { x0: -0.975, y0: 0.411, x1: -0.297, y1: 0.956 };
const SUBTITLE = { x0: -0.61, y0: -0.97, x1: 0.61, y1: -0.7 };
const hit = (b, q) => Math.min(b[2], q.x1) > Math.max(b[0], q.x0) && Math.min(b[3], q.y1) > Math.max(b[1], q.y0);

async function caseCam() {
  const rows = { haru: { n: 0, ok: 0, out: {}, miss: [] }, shiro: { n: 0, ok: 0, out: {}, miss: [] }, tetsu: { n: 0, ok: 0, out: {}, miss: [] }, letter: { n: 0, ok: 0, out: {}, miss: [] }, line: { n: 0, ok: 0, out: {}, miss: [] } };
  const count = (key, b, t, why) => {
    const r = rows[key];
    r.n++;
    if (b.out.length === 0) r.ok++;
    else {
      for (const o of b.out) r.out[o] = (r.out[o] || 0) + 1;
      if (r.miss.length < 10) r.miss.push(`${t} ${b.out.join(',')} box ${JSON.stringify(b.box)} ${why}`);
    }
  };
  const tell = {};
  const tells = [];
  const fx = { ring: { n: 0, ok: 0, least: 1, miss: [] }, arc: { n: 0, ok: 0, least: 1, miss: [] } };
  const hud = { hits: [], n: 0, count: 0, names: {} };
  // His drawn points with a clear line from the lens (the physics' solids): in the frame is not the same as seen.
  const seenNow = (b, p) => {
    let n = 0;
    for (const q of b.sight || []) {
      const r = D.region('cameraSees', { point: q, faded: true });
      if (r && !r.blocked) n++;
    }
    return n;
  };
  const sight = { n: 0, ok: 0, by: {} };
  // P6-071 occlusion over the whole fight, not only the tells: each sample casts a line from the lens to each of his drawn body points (tail out) that is in the frame.
  // `hidden`: under half of them in the frame AND clear (off screen counts as hidden too). A hidden run over `CAM.hiddenMax` s of sim fails (a dithered deck slab hid
  // him 2 s while Haru climbed the ladder under the gallery, P6-061 verify). `share`: blocked points of the in-frame points, all fight.
  const occ = { n: 0, pts: 0, blocked: 0, through: 0, hidden: 0, run: null, worst: { s: 0, at: '' }, runs: [], by: {}, log: [] };
  const occlusion = (at, t, why) => {
    const sp = D.region('shiroBoss', { op: 'points' });
    if (!sp || !sp.drawn || !sp.points) return;
    const body = sp.points.filter(([k]) => !k.startsWith('tail'));
    let seen = 0;
    let coreSeen = 0;
    let coreN = 0;
    occ.n++;
    for (const [k0, q] of body) {
      const core = OCC_CORE.includes(k0);
      if (core) coreN++;
      const r = D.region('cameraSees', { point: q, faded: true });
      if (!r || !r.inView) continue;
      occ.pts++;
      if (r.through && r.through.length) occ.through++;
      if (r.blocked) {
        occ.blocked++;
        const k = (r.by || 'none').split('/')[0];
        occ.by[k] = (occ.by[k] || 0) + 1;
      } else {
        seen++;
        if (core) coreSeen++;
      }
    }
    // Hidden: under half of his body's core (head, ears, neck, chest, hips) clear. His paws count in the share, not here: a paw behind a deck's 6 cm lip does not hide him.
    const hiddenNow = coreSeen * 2 < coreN;
    if (hiddenNow) {
      occ.hidden++;
      if (occ.log.length < 60) occ.log.push(`${at} core ${coreSeen} all ${seen} ${why}`);
      if (!occ.run) occ.run = { from: t, at, why: `core ${coreSeen} of ${coreN}, all ${seen} of ${body.length} ${why}` };
      occ.run.to = t;
      const s = r3(occ.run.to - occ.run.from + CAM.sample);
      if (s > occ.worst.s) occ.worst = { s, at: occ.run.at, why: occ.run.why };
    } else if (occ.run) {
      if (occ.runs.length < 16) occ.runs.push(`${occ.run.at} ${r3(occ.run.to - occ.run.from + CAM.sample)}s ${occ.run.why.slice(0, 200)}`);
      occ.run = null;
    }
  };
  const OCC_CORE = ['head', 'ears', 'neck1', 'spine3', 'hips'];
  const clip = { n: 0, list: [], minHaru: 9 };
  const snap = { steps: 0, yaw: { v: 0, at: '' }, pitch: { v: 0, at: '' }, ndc: { v: 0, at: '' }, cam: { v: 0, at: '' }, over: [] };
  const gust = { frames: 0, off: 0 };
  const cuts = { held: 0, boss: 0 };
  const pointer = { n: 0, shown: 0, miss: [] };
  let haruRun = 0;
  let haruMax = 0;
  const phases = [];
  const sheets = [];
  const samples = [];
  let open = null;
  const closeTell = () => {
    if (open) tells.push(open);
    open = null;
  };

  const frame = (n, t0) => {
    const sn = D.region('bossCam', { snap: 'take' });
    const at = `p${n} ${r3(now() - t0)}s`;
    // The window's and the hold's shots own the camera, and cut on purpose: the rig under them is not on screen.
    const heldShot = D.region('tailHold')?.camera === true;
    if (heldShot) cuts.held++;
    if (sn && sn.steps && !heldShot) {
      snap.steps += sn.steps;
      for (const k of ['yaw', 'pitch', 'ndc', 'cam']) {
        if (sn[k] > snap[k].v) snap[k] = { v: sn[k], at };
        if (sn[k] > CAM.snap[k] && snap.over.length < 12) snap.over.push(`${at} ${k} ${sn[k]} why ${sn.why || ''}`);
      }
    }
    const p = D.region('bossCam');
    const f = fight();
    if (!p || !p.bodies) return null;
    const s = f.shiro;
    const b = p.bodies;
    // The tell: frame by frame, per tell.
    const inTell = s.phase === 'tell' && (s.act === 'pounce' || s.act === 'swipe');
    if (inTell) {
      if (!open || open.t !== undefined && s.t < open.last - 0.02 || open.move !== s.act) {
        closeTell();
        open = { n, move: s.act, at: r3(now() - t0), frames: 0, on: 0, head: 0, ring: 0, seen: 0, firstOn: null, startOff: null, lastOff: null, dist: 0 };
      }
      open.last = s.t;
      open.frames++;
      const headOn = !b.shiro.out.includes('head');
      const whole = b.shiro.out.length === 0;
      if (open.startOff === null) open.startOff = !whole;
      if (whole) {
        open.on++;
        if (open.firstOn === null) open.firstOn = s.t;
      } else open.lastOff = s.t;
      if (headOn) open.head++;
      if (b.shiro.sight) {
        const sn = seenNow(b.shiro);
        open.seen += sn >= 2 ? 1 : 0;
        sight.n++;
        if (sn >= 2) sight.ok++;
        else {
          const r = D.region('cameraSees', { point: b.shiro.sight[0] });
          const k = (r && r.by) || 'none';
          sight.by[k] = (sight.by[k] || 0) + 1;
        }
      }
      open.dist = r3(Math.hypot(s.pos[0] - pos()[0], s.pos[2] - pos()[2]));
      for (const [k, bb] of [['ring', b.ring], ['arc', b.arc]]) {
        if (!bb) continue;
        fx[k].n++;
        if (bb.out.length === 0) fx[k].ok++;
        else fx[k].least = Math.min(fx[k].least, bb.in / bb.n);
        if (bb.out.length && fx[k].miss.length < 8) fx[k].miss.push(`${at} ${bb.out.length} of ${bb.n} out, box ${JSON.stringify(bb.box)}`);
      }
      if (b.ring && b.ring.out.length === 0) open.ring++;
    } else closeTell();
    const hs = D.ui('state').hud || {};
    const shiroOff = b.shiro.in === 0;
    if (shiroOff) {
      pointer.n++;
      if (hs.bossPointer) pointer.shown++;
      else if (pointer.miss.length < 6) pointer.miss.push(at);
    }
    if (hs.gustArrow) {
      gust.frames++;
      const [W, H] = p.viewport;
      if (hs.gustArrow.x < 0 || hs.gustArrow.y < 0 || hs.gustArrow.x > W || hs.gustArrow.y > H) gust.off++;
    }
    return { p, f, at };
  };

  const sample = (n, t0, st) => {
    const fr = frame(n, t0);
    if (!fr) return null;
    const { p, f, at } = fr;
    const s = f.shiro;
    const b = p.bodies;
    const hold = D.region('tailHold');
    f.brain = f.brain || { mode: 'off', retries: 0 };
    const why = `${s.act}:${s.phase} ${f.brain.mode} cam ${JSON.stringify(p.cam.pos)} fov ${p.cam.fov} plan ${JSON.stringify(p.rig.plan)} arm ${p.rig.arm} on ${p.on}`;
    // The window's staged shot is on Shiro. A rat may be anywhere on the roof then (the press works from anywhere): his tail tip does not count there, his body does.
    const inShot = !!(hold && hold.camera);
    const haruB = inShot ? { ...b.haru, out: b.haru.out.filter((x) => x !== 'tail') } : b.haru;
    count('haru', haruB, at, why);
    if (haruB.out.length) {
      haruRun++;
      haruMax = Math.max(haruMax, haruRun);
    } else haruRun = 0;
    if (!st.shiroGone) {
      count('shiro', b.shiro, at, why);
      occlusion(at, now(), `shiro ${JSON.stringify(r2v(s.pos))} haru ${JSON.stringify(r2v(pos()))} box ${JSON.stringify(b.shiro.box)} ${why} rig ${JSON.stringify({ view: p.rig.view, turn: p.rig.turn, held: p.rig.held, sw: p.rig.swingHeld, lift: p.rig.lift })}`);
    }
    const dH = Math.hypot(s.pos[0] - pos()[0], s.pos[2] - pos()[2]);
    const tt = b.tetsu;
    if (tt) {
      const at0 = tt.feet;
      const near = !at0 || Math.min(Math.hypot(at0[0] - pos()[0], at0[2] - pos()[2]), Math.hypot(at0[0] - s.pos[0], at0[2] - s.pos[2])) <= CAM.range;
      // On the hold's line he runs in from out of view: he counts from his first sample in the frame.
      if (inShot && !st.tetsuIn) st.tetsuIn = tt.in > 0;
      if (near && (!inShot || st.tetsuIn)) count('tetsu', tt, at, why);
    }
    if (b.letter) count('letter', b.letter, at, why);
    if (hold && hold.phase === 'hold' && b.line) count('line', b.line, at, why);
    // The HUD: the boss bar, the tracker, the subtitle over Haru or Shiro.
    hud.n++;
    const items = (D.ui('hudOverlap') || { items: [] }).items.filter((it) => /^boss(?!Pointer)/.test(it.name));
    const [W, H] = p.viewport;
    const toNdc = (r) => ({ x0: (r[0] / W) * 2 - 1, y1: 1 - (r[1] / H) * 2, x1: (r[2] / W) * 2 - 1, y0: 1 - (r[3] / H) * 2 });
    // A start or a knock out's retry is a camera cut: the HUD rule starts 0.75 s after it (P5-108), the frame rules do not.
    if (f.brain.retries !== st.retries) {
      st.retries = f.brain.retries;
      st.settle = now();
    }
    const staged = !(hold && hold.camera) && now() - st.settle >= 0.75 - 1e-6;
    for (const [who, bb] of [['haru', b.haru], ['shiro', b.shiro]]) {
      if (!Number.isFinite(bb.core[0]) || !staged) continue;
      const q = (name, r) => {
        hud.count++;
        hud.names[`${name} on ${who}`] = (hud.names[`${name} on ${who}`] || 0) + 1;
        if (hud.hits.length < 12) hud.hits.push(`${at} ${name} on ${who} core ${JSON.stringify(bb.core)} ${s.act} ${why}`);
      };
      for (const it of items) if (hit(bb.core, toNdc(it.rect))) q(it.name);
      if (hit(bb.core, TRACKER)) q('tracker');
      if (hit(bb.core, SUBTITLE)) q('subtitle');
    }
    if (p.clip) {
      clip.n++;
      if (clip.list.length < 10) clip.list.push(`${at} ${p.clip} at ${JSON.stringify(p.cam.pos)}`);
    }
    samples.push({ t: r3(now() - st.t0), n, dH: r3(dH), act: `${s.act}:${s.phase}`, h: b.haru.out.length, s: b.shiro.out.length });
    return fr;
  };

  /** The sampling round one phase: `step` plays a frame, until it says stop. */
  const runPhase = async (n, t0, step) => {
    const st = { t0, shiroGone: false, retries: 0, settle: now(), tetsuIn: false };
    const stills = [];
    let nextS = now();
    let nextStill = now() + 0.5;
    let k = 0;
    let tk = 0;
    const lastTell = { at: -9 };
    let lk = 0;
    let nextLetter = 0;
    D.region('bossCam', { snap: 'take' });
    let done = false;
    while (!done) {
      done = await step(st);
      if (now() >= nextS - 1e-6) {
        sample(n, t0, st);
        nextS += CAM.sample;
        if (nextS < now()) nextS = now() + CAM.sample;
      } else frame(n, t0);
      const s = fight().shiro;
      const wantTell = s.phase === 'tell' && (s.act === 'pounce' || s.act === 'swipe') && s.t > 0.4 && now() - lastTell.at > 2 && tk < CAM.tellStills;
      if (now() >= nextStill && k < CAM.stills) {
        k++;
        nextStill += CAM.still;
        const name = `shiro_cam_p${n}_${String(k).padStart(2, '0')}`;
        const sm = samples[samples.length - 1];
        stills.push({ name, t: sm ? sm.t : 0, s: sm });
        if (!MISSION) D.ui('say', { id: LINES[k % LINES.length] });
        await S.shot(name);
      }
      const letterOn = D.region('bossCam')?.bodies?.letter ?? null;
      if (letterOn && now() >= nextLetter && lk < 6) {
        lk++;
        nextLetter = now() + 0.5;
        await S.shot(`shiro_cam_letter_${lk}`);
      }
      if (wantTell) {
        tk++;
        lastTell.at = now();
        await S.shot(`shiro_cam_p${n}_tell_${tk}`);
      }
      if (!done) await S.frames(1);
    }
    closeTell();
    if (occ.run) {
      if (occ.runs.length < 16) occ.runs.push(`${occ.run.at} ${r3(occ.run.to - occ.run.from + CAM.sample)}s ${occ.run.why.slice(0, 200)}`);
      occ.run = null;
    }
    phases.push({ n, sim: r3(now() - t0), samples: samples.filter((x) => x.n === n).length, stills: k });
    const rowsS = [];
    for (let i = 0; i < stills.length; i += 6) {
      const part = stills.slice(i, i + 6);
      rowsS.push({ label: `phase ${n}  ${part[0].t.toFixed(0)} s on`, sub: part.map((x) => (x.s ? `${x.t.toFixed(1)}: ${x.s.act} ${x.s.dH} m h${x.s.h} s${x.s.s}` : '')).join('  '), shots: part.map((x) => x.name) });
    }
    sheets.push({ name: `sheet_shiro_cam_p${n}`, title: `Shiro's boss camera, phase ${n}${CAM_OFF ? ' (negative control: the plain follow camera)' : ''}`, subtitle: `a still every ${CAM.still} s of sim (the probe samples every ${CAM.sample} s); sub line: his act, m from Haru, Haru's and Shiro's points off screen`, times: Array.from({ length: 6 }, (_, j) => `+${j * CAM.still} s`), tile: [320, 180], rows: rowsS });
  };

  const fightStart = async (n) => {
    let t0;
    if (MISSION) {
      clearInput();
      D.ui('setting', { path: 'access.subtitles', value: true });
      await D.startMission(MISSION, { checkpoint: n });
      await S.until(`${MISSION} running`, () => D.mission('state').status === 'running', 30, { paused: true, wallMs: 60000 });
      await S.until(`the brain on phase ${n}`, () => fight() && fight().brain && fight().brain.phase === n, 30, { wallMs: 60000 });
      D.region('health', { refill: true });
      await S.frames(2);
      t0 = now();
      note(`mission ${MISSION} phase ${n} from its checkpoint at ${r3(t0)}`);
    } else {
      t0 = await startAt(n, F.seed ?? CAM_SEED ?? 1);
      D.region('shiroBoss', { op: 'tetsu', at: [12.3, 0, 14.95], yaw: Math.PI });
    }
    D.region('bossCam', { tracker: true, subtitle: true });
    if (CAM_OFF) D.region('bossCam', { off: true });
    if (CAM_FADE_OFF) D.region('subjectFade', { on: false });
    await S.frames(1);
    return t0;
  };

  if (CAM_CROP) {
    // The negative control of the crop: he stands held, the lens low and close beside him, tipped down: his paws are in the frame, his head and back past its top edge. One anchor at his feet
    // reads this as framed. Fails for that reason: the drawn points name what is cut.
    const t0 = await fightStart(1);
    D.region('shiroBoss', { op: 'brain', on: false });
    D.region('shiroBoss', { op: 'frame' });
    D.region('shiroBoss', { op: 'pose', pose: 'idle', at: [12, 0, 10], yaw: Math.PI / 2 });
    D.region('bossCam', { fixed: { pos: [12, 0.1, 9.3], target: [12, 0.1 - Math.sin(0.356), 9.3 + Math.cos(0.356)], fov: 40 } });
    await S.frames(3);
    for (let i = 0; i < 12; i++) {
      sample(1, t0, { t0, shiroGone: false, retries: 0, settle: -9, tetsuIn: false });
      await S.frames(4);
    }
    await S.shot('shiro_cam_crop');
    const toes = ['LF', 'RF', 'LH', 'RH'].filter((k) => !rows.shiro.out[k]);
    D.region('bossCam', { fixed: false });
    D.region('shiroBoss', { op: 'frame', on: false });
    const r = rows.shiro;
    return { ok: r.ok === r.n, reason: `NEGATIVE CONTROL (crop): paws in the frame in every sample (${toes.join(', ')}: an anchor at his feet reads framed), yet ${r.ok} of ${r.n} samples whole: cut ${JSON.stringify(r.out)}; first ${r.miss[0]}` };
  }

  // Phase 1.
  if (CAM_PHASES.includes(1)) {
    const t0 = await fightStart(1);
    const dr = driver();
    const st = { slams: 0, k: 0, there: false, way: [[7.3, 5.5], [12.6, 4.6]] };
    await runPhase(1, t0, async () => {
      if (fight().brain.phase !== 1) return true;
      if (now() - t0 > 95) throw new Error(`phase 1 not over in 95 s (${JSON.stringify({ slams: fight().brain.slams, at: r2v(pos()), shiro: r2v(fight().shiro.pos) })})`);
      baitFrame(dr, st);
      return false;
    });
    clearInput();
  }
  // Phase 2 to the letter's landing and on, the driver's own legs.
  if (CAM_PHASES.includes(2)) {
    const t0 = await fightStart(2);
    const dr = driver();
    const st = { leg: 'ladder', retries: 0, t0, cutN: 0, cutT: t0 };
    await runPhase(2, t0, async () => {
      if (fight().brain.phase !== 2) return true;
      // This judges the camera, not the fight (P6-035 does). A cat camped on the deck can hold the driver off a bolt for ever, with the frames all fine: after 30 s with no bolt the
      // next one is staged free, so the run always gets to the creak and the fall with Haru on the catwalk. Noted when it happens.
      const cutNow = D.region('kurosawa').cut;
      if (cutNow !== st.cutN) {
        st.cutN = cutNow;
        st.cutT = now();
      }
      if (now() - st.cutT > 30 && cutNow < 3 && pos()[1] > 0.7) {
        const k = [0, 1, 2].map((i) => (i <= cutNow ? 1 : 0));
        note(`staged bolt ${cutNow + 1} at ${r3(now() - t0)} s (the driver was held off it 30 s; Shiro ${r2v(fight().shiro.pos)})`);
        D.region('kurosawa', { op: 'bolts', k });
        st.cutT = now();
      }
      if (now() - t0 > 170) throw new Error(`phase 2 not over in 170 s (${JSON.stringify({ leg: st.leg, cut: cutNow, retries: fight().brain.retries, at: r2v(pos()), m: mode(), shiro: r2v(fight().shiro.pos) })})`);
      await boltFrame(dr, st);
      return false;
    });
    clearInput();
  }
  // Phase 3: the slip, the window, the hold, Tetsu's run onto the line, the pull up.
  if (CAM_PHASES.includes(3)) {
    // Mission mode after phase 2: the brain is already in phase 3 (the letter fell, the slip comes), no restart: the fall's flow into the window is sampled.
    const live = !!MISSION && CAM_PHASES.includes(2) && fight().brain.phase === 3;
    const t0 = live ? now() : await fightStart(3);
    if (live) note(`phase 3 live from the letter's fall at ${r3(t0)}`);
    let pressed = false;
    await runPhase(3, t0, async () => {
      if (now() - t0 > 40) throw new Error(`no end in 40 s (${JSON.stringify(D.region('tailHold'))})`);
      if (D.events().some((e) => e.type === 'boss:end' && e.t >= t0)) return true;
      const th = D.region('tailHold');
      if (th && th.phase === 'window' && !pressed && now() - t0 > 2) {
        D.input('gadget', true);
        pressed = true;
      }
      if (th && th.phase === 'hold') steerFrame();
      return false;
    });
    clearInput();
  }
  D.region('bossCam', { tracker: false, subtitle: false, ...(CAM_OFF ? { off: false } : {}) });
  if (CAM_FADE_OFF) D.region('subjectFade', { on: true });
  D.region('shiroBoss', { op: 'tetsu', on: false });

  const perPhase = {};
  for (const n of [1, 2, 3]) {
    const list = tells.filter((t) => t.n === n);
    const fr = list.reduce((a, t) => a + t.frames, 0);
    perPhase[n] = { tells: list.length, onShare: pc(list.reduce((a, t) => a + t.on, 0), fr), seenShare: pc(list.reduce((a, t) => a + t.seen, 0), fr), headShare: pc(list.reduce((a, t) => a + t.head, 0), fr), startOff: list.filter((t) => t.startOff).length, latestIn: Math.max(0, ...list.map((t) => (t.firstOn === null ? 0.8 : t.firstOn))), never: list.filter((t) => t.firstOn === null).length };
  }
  const summary = {
    off: CAM_OFF, samples: samples.length, every: CAM.sample, phases,
    actors: Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, { n: r.n, ok: r.ok, share: pc(r.ok, r.n), out: r.out, miss: r.miss.slice(0, 6) }])),
    haruMaxRun: haruMax, tellByPhase: perPhase, tells: tells.map((t) => `p${t.n} ${t.at}s ${t.move} ${t.dist} m on ${t.on} seen ${t.seen} of ${t.frames} first ${t.firstOn}`),
    ring: { n: fx.ring.n, share: pc(fx.ring.ok, fx.ring.n), least: r3(fx.ring.least), miss: fx.ring.miss }, arc: { n: fx.arc.n, share: pc(fx.arc.ok, fx.arc.n), least: r3(fx.arc.least), miss: fx.arc.miss },
    hud: { n: hud.n, hits: hud.count, names: hud.names, first: hud.hits.slice(0, 8) }, sight,
    occlusion: { samples: occ.n, share: occ.pts ? r3(occ.blocked / occ.pts) : 0, seenThrough: occ.pts ? r3(occ.through / occ.pts) : 0, fadeOff: CAM_FADE_OFF, hiddenSamples: occ.hidden, worst: occ.worst, runs: occ.runs, by: occ.by, log: occ.log }, clip, cuts: { boss: D.region('bossCam')?.cuts ?? null, heldShotFrames: cuts.held }, snap: { ...snap, limits: CAM.snap }, gust, pointer, sheets,
  };
  note(`summary ${JSON.stringify({ ...summary, sheets: undefined })}`);
  const fails = [];
  const A = summary.actors;
  if (A.haru.share < 98) fails.push(`Haru whole in the frame in ${A.haru.share}% of ${A.haru.n}: ${JSON.stringify(A.haru.out)} ${A.haru.miss[0]}`);
  if (haruMax >= 2) fails.push(`Haru missed ${haruMax} samples in a row`);
  if (A.shiro.share < 98) fails.push(`Shiro whole in the frame in ${A.shiro.share}% of ${A.shiro.n}: ${JSON.stringify(A.shiro.out)} ${A.shiro.miss[0]}`);
  if (A.tetsu.n && A.tetsu.share < 95) fails.push(`Tetsu in the frame in ${A.tetsu.share}% of ${A.tetsu.n}: ${A.tetsu.miss[0]}`);
  if (A.letter.n === 0) fails.push('no letter samples');
  if (A.letter.share < 100) fails.push(`the letter lane in the frame in ${A.letter.share}% of ${A.letter.n}: ${JSON.stringify(A.letter.out)} ${A.letter.miss[0]}`);
  if (A.line.n === 0) fails.push('no hold samples');
  if (A.line.share < 100) fails.push(`the line in the frame in ${A.line.share}% of ${A.line.n}: ${A.line.miss[0]}`);
  for (const n of [1, 2]) if (perPhase[n].onShare < 98) fails.push(`phase ${n}: Shiro on screen for ${perPhase[n].onShare}% of his tell time (${perPhase[n].tells} tells, latest in at ${perPhase[n].latestIn} s, never ${perPhase[n].never})`);
  // The whole rim 90% of the tell's frames, and never under half of it on screen: what a player needs is where it lands.
  for (const k of ['ring', 'arc']) if (summary[k].share < 90 || summary[k].least < 0.5) fails.push(`the ${k} whole on screen ${summary[k].share}%, at worst ${summary[k].least} of its rim: ${fx[k].miss[0]}`);
  // The boss bar is up in play all fight: never. The tracker's and the subtitle's rects are held up every frame here, where play shows a line for a few seconds: at most 2% of samples.
  const barHits = Object.entries(hud.names).filter(([k]) => /^boss/.test(k)).reduce((a, [, v]) => a + v, 0);
  if (barHits) fails.push(`the boss bar over Haru or Shiro ${barHits} times: ${hud.hits.filter((x) => / boss/.test(x)).slice(0, 3).join(' | ')}`);
  if (hud.count - barHits > hud.n * 0.02) fails.push(`the tracker or subtitle over Haru or Shiro ${hud.count - barHits} times of ${hud.n} ${JSON.stringify(hud.names)}: ${hud.hits.slice(0, 4).join(' | ')}`);
  if (occ.n === 0) fails.push('no occlusion samples');
  if (CAM_OCCL && occ.worst.s > CAM.hiddenMax + 1e-6) fails.push(`Shiro hidden (under half his body's core clear in the frame) for ${occ.worst.s} s at ${occ.worst.at}: ${occ.worst.why}`);
  if (clip.n) fails.push(`the camera inside something in ${clip.n} samples: ${clip.list.slice(0, 4).join(' | ')}`);
  if (snap.over.length) fails.push(`snap: ${snap.over.slice(0, 4).join(' | ')}`);
  if (pointer.n !== pointer.shown) fails.push(`the pointer hidden in ${pointer.n - pointer.shown} of ${pointer.n} frames with Shiro off screen: ${pointer.miss.join(' ')}`);
  if (gust.off) fails.push(`the gust arrow off screen in ${gust.off} of ${gust.frames} frames`);
  const metrics = { samples: samples.length, haru: A.haru.share, shiro: A.shiro.share, tetsu: A.tetsu.share, letter: A.letter.share, line: A.line.share, tellP1: perPhase[1].onShare, tellP2: perPhase[2].onShare, ring: summary.ring.share, ringLeast: summary.ring.least, arc: summary.arc.share, arcLeast: summary.arc.least, hud: hud.count, snapYaw: snap.yaw.v, snapPitch: snap.pitch.v, snapNdc: snap.ndc.v, snapCam: snap.cam.v, occluded: summary.occlusion.share, seenThrough: summary.occlusion.seenThrough, hiddenMax: occ.worst.s, hiddenSamples: occ.hidden };
  const brief = JSON.stringify({ metrics, tellByPhase: perPhase, sight, phases, cuts: summary.cuts, snap: { yaw: snap.yaw, pitch: snap.pitch, ndc: snap.ndc, cam: snap.cam } });
  return { ok: fails.length === 0, reason: fails.length ? `${CAM_OFF ? 'NEGATIVE CONTROL (the plain follow camera): ' : ''}${fails.join(' || ')} || ${brief}` : `every actor framed: ${brief}`, summary, metrics };
}

const LINES = ['M49_p1', 'M49_tell', 'M49_miss', 'M49_s1', 'M49_gust', 'M49_b1', 'M49_creak'];
const CASES = { p1: caseP1, p2: caseP2, p3: caseP3, no_idle: caseNoIdle, still: caseStill, gust_ring: caseGustRing, replay: caseReplay, replay_bot: caseReplayBot, swipe: caseSwipe, cam: caseCam };
D.ui('setting', { path: 'access.subtitles', value: false });
D.region('movePreset', { name: 'weighty' });
D.region('aiCones', { on: false });
const r = await CASES[CASE]();
clearInput();
return { ...r, log };
