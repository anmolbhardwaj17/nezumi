// P5-006 Dobu-kai camp stealth in camp_lab (GAME.md "Chapter 4 systems", Dobu-kai camp stealth). Page side: the body of an
// async function. The case comes from window.__campLab.case (a scenario eval step):
//   stealth  the camp (two sentries on their towers, a patrol pair round the block) is spawned (staging `region('camp',
//            {op: 'spawn'})`). Haru, input only, sneaks to the dark spot before each lamp pool, waits still for the lamp's
//            flicker gap and crosses the pool at a run while the lamp is out, sneaks behind the hide crate, waits for the
//            pair to walk away round the block, sneaks along the south strip (standing still whenever a grunt has him in view
//            close by) and crawls through the squeeze slot to the goal. No rival reaches investigating, none hunts, no
//            whistle: the events are quoted (rival:detect, rival:state, dobu:lamp gaps crossed in, the pair's gap).
//            Then the shots: the lamp's pool on the floor and the wall (a sentry tracking a spot by the south wall), a
//            sentry on its tower, the patrol pair, the HUD eyes of a sentry and both grunts (staged meters).
//   whistle  the same route at a sprint (no waiting for gaps): sentry_a's lamp catches him, the sentry goes alert and blows
//            its whistle (dobu:whistle quoted with the rivals it called: every one within 12 m), the pair hunts him and
//            fights (fight:start, a windup). He runs for the slot and crawls through: the grunts are too big and wait at its
//            mouth (rival:blocked too_big camp_gap, the existing rule), then lose him.
// Haru is driven ONLY through debug.input; staging is the respawn, the camp spawn, and the staged meters of the shots.
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__campLab || { case: 'stealth' };
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const camp = () => D.region('camp') || { rats: [], whistles: [] };
const rat = (id) => camp().rats.find((r) => r.id === id) || null;
const player = () => D.state().player;
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r2 = (p) => p.map((n) => +n.toFixed(2));
const anchor = (name) => D.region('anchorPos', { name });
const fail = (reason, extra = {}) => {
  // The odd events of the run (not the camp's own chatter), to tell a respawn or a catch from a bot mistake.
  const odd = D.events().filter((e) => !/^(rival:bark|rival:attack|dobu:lamp|noise:|sfx:|player:step|player:mode|camera:|ui:|audio:|music:|dialogue:|subtitle:|mission:|combat_|fight:feel)/.test(e.type)).slice(C.oddFirst ? 0 : -40, C.oddFirst ? 40 : undefined).map((e) => `${e.t.toFixed(2)} ${e.type} ${JSON.stringify(e.data ?? {}).slice(0, 120)}`);
  return { ok: false, reason, log: [...log, ...odd], summary: { camp: camp(), ...extra }, ...(extra.metrics ? { metrics: extra.metrics } : {}) };
};

/** Back to the follow camera behind Haru (after a fixed shot camera). */
const freeCamera = () => D.region('cameraPlace', {});
const clear = () => {
  D.input('move', [0, 0]);
  D.input('sneak', false);
  D.input('sprint', false);
};
clear();
D.region('movePreset', { name: 'weighty' });

/** Stick toward a world direction (dx, dz) at `mag`, relative to the camera's move yaw. */
const stick = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag]);
};

// ---- What the bot watches (the snapshot a player reads off the screen: where the rats are, where they look, the lamps).
const samples = { meters: {}, pairGap: [], pairPaused: 0, pairWalking: 0 };
let spawnedAt = 0;
const sample = () => {
  const c = camp();
  for (const r of c.rats) samples.meters[r.id] = Math.max(samples.meters[r.id] ?? 0, r.meter);
  const a = c.rats.find((r) => r.id === 'patrol_a');
  const b = c.rats.find((r) => r.id === 'patrol_b');
  if (a && b && a.act === 'patrol' && b.act === 'patrol' && a.route && now() - spawnedAt > 1) {
    samples.pairGap.push(b.partnerGap);
    if (a.route.pause > 0) samples.pairPaused++;
    else samples.pairWalking++;
  }
};
/** A rat's meter is up (its HUD eye shows): stand still until every one has calmed (a hysteresis: up 0.15, calm 0.08). */
let calming = false;
const eyesFilling = () => {
  const rats = camp().rats.filter((r) => r.act !== 'down');
  if (calming) calming = rats.some((r) => r.meter >= 0.08);
  else calming = rats.some((r) => r.meter >= 0.15 && r.rate >= 0.03);
  return calming;
};
/** The grunts that have Haru in view (in a cone, nothing in between) within `near` m. */
const watching = (near = 4) => {
  const me = player().pos;
  return camp().rats.filter((r) => r.role === 'grunt' && r.act !== 'down' && (r.reason === 'seen' || r.reason === 'smoke') && flat(r.pos, me) < near);
};

/** Walks to `pt` (steering every frame). `o.freeze`: stands still (no input) while a grunt has him in view close by. */
const goto = async (pt, o = {}) => {
  const tol = o.tol ?? 0.12;
  const t0 = now();
  let frozen = 0;
  let lastTrace = now();
  for (;;) {
    sample();
    const p = player().pos;
    if (C.trace && now() - lastTrace >= 1) {
      lastTrace = now();
      note(`goto ${r2(pt)}: at ${r2(p)} mode ${player().mode} camYaw ${(+D.region('cameraYaw')).toFixed(2)} frozen ${frozen}`);
    }
    const d = flat(p, pt);
    if (d <= tol) break;
    if (now() - t0 > (o.timeout ?? 40)) throw new Error(`goto ${r2(pt)} timed out at ${r2(p)}`);
    if (o.freeze && (eyesFilling() || watching().length > 0)) {
      D.input('move', [0, 0]);
      frozen++;
    } else stick(pt[0] - p[0], pt[2] - p[2], o.mag ?? (d < 0.3 ? 0.6 : 1));
    if (o.each) o.each();
    await S.frames(1);
  }
  if (o.stop !== false) D.input('move', [0, 0]);
  return frozen;
};
/** Stands still until `fn` holds (sampling every frame). */
const waitFor = async (what, fn, sec) =>
  S.until(
    what,
    () => {
      sample();
      return fn();
    },
    sec,
  );

/** Crawls through the camp slot (east) and on into the pocket. */
const throughSlot = async () => {
  const mouth = anchor('gap_mouth');
  await goto([mouth[0] - 0.25, 0, mouth[2]], { tol: 0.06, mag: 0.6 });
  for (let i = 0; i < 600 && player().mode !== 'squeeze'; i++) {
    const p = player().pos;
    stick(1, (mouth[2] - p[2]) * 4, 0.6);
    sample();
    await S.frames(1);
  }
  if (player().mode !== 'squeeze') throw new Error(`never squeezed into the slot (${r2(player().pos)})`);
  for (let i = 0; i < 900 && !(player().mode === 'ground' && player().pos[0] > mouth[0] + 0.4); i++) {
    stick(1, 0, 0.6);
    sample();
    await S.frames(1);
  }
  D.input('move', [0, 0]);
};

const spawnCamp = () => {
  spawnedAt = now();
  D.region('rivals', { op: 'remove' });
  return D.region('camp', { op: 'spawn' });
};
const quoteEvents = (t0) => ({
  detect: since(t0, 'rival:detect').map((e) => `${(e.t - t0).toFixed(2)} ${e.data.id} ${e.data.from}>${e.data.to} (${e.data.act}, ${e.data.meter})`),
  states: since(t0, 'rival:state').map((e) => `${(e.t - t0).toFixed(2)} ${e.data.id} ${e.data.from}>${e.data.to} (${e.data.reason})`),
  whistles: since(t0, 'dobu:whistle').map((e) => e.data),
  lamps: since(t0, 'dobu:lamp').map((e) => `${(e.t - t0).toFixed(2)} ${e.data.id} ${e.data.phase}`),
  barks: since(t0, 'rival:bark').map((e) => `${e.data.id}:${e.data.state}`),
});

// ---- Crossing a lamp pool in its flicker gap: still in the dark spot until the lamp goes out, then across at a run while
// it is out (a 2.2 m run takes about 1.3 s of the 1.5 s gap). `ready` gates the start on the others too.
const crossInGap = async (sentry, to, ready = () => true) => {
  await waitFor(`${sentry}'s lamp to go out (and the way clear)`, () => {
    const l = rat(sentry)?.lamp;
    // Off as the sputter ends (the first steps are still in the dark), or just after the flame went out.
    return l && ((l.phase === 'sputter' && l.nextGapIn <= 0.12) || (l.phase === 'gap' && l.gapLeft >= CROSS_LEFT)) && ready();
  }, 60);
  const g0 = rat(sentry).lamp;
  const m0 = rat(sentry).meter;
  const tGap = now();
  D.input('sneak', false);
  D.input('sprint', true);
  await goto(to, { tol: 0.12, stop: false, mag: 1 });
  D.input('sprint', false);
  D.input('move', [0, 0]);
  const g1 = rat(sentry).lamp;
  const row = { sentry, gapLeftAtStart: g0.gapLeft, crossed: +(now() - tGap).toFixed(2), lampAfter: g1.phase, meterBefore: m0, meterAfter: rat(sentry).meter };
  note(`crossed ${sentry}'s pool in its gap: ${JSON.stringify(row)}`);
  return row;
};
/** The gap must have this much left when he sets off (s). */
const CROSS_LEFT = 1.4;
/** The pair is out of the way (the lead from half way along the south leg, round the east side, to the middle of the north leg). */
const pairAway = () => {
  const a = rat('patrol_a');
  return !!a && a.act === 'patrol' && !!a.route && a.route.s >= 1.6 && a.route.s <= 6.6;
};

const stealthCase = async () => {
  await S.freshStart('start', 0.5);
  D.region('health', { refill: true });
  const t0 = mark();
  spawnCamp();
  note('camp spawned: sentry_a (tower_a), sentry_b (tower_b), patrol_a and patrol_b round the block');
  D.input('sneak', true);
  await goto(anchor('wait_a'), { tol: 0.08 });
  note(`in the dark before sentry_a's pool at ${r2(player().pos)} (light ${player().light})`);
  // Shot: the lamp's pool on the lane and the sentry on its tower, from just behind Haru.
  await waitFor("sentry_a's lamp lit", () => rat('sentry_a')?.lamp?.phase === 'on', 12);
  D.hud(false);
  D.setCamera({ pos: [-5.4, 0.22, -1.05], target: [-3.6, 0.75, 0.4] });
  await S.frames(3);
  await S.shot('camp_lamp_pool');
  freeCamera();
  D.hud(true);
  await S.frames(2);
  const crossA = await crossInGap('sentry_a', anchor('past_a'));
  D.input('sneak', true);
  const crossB = await crossInGap('sentry_b', anchor('past_b'), pairAway);
  D.input('sneak', true);
  // Round the west side of the hide crate, then in behind it.
  const hide = anchor('hide');
  await goto([hide[0] - 0.55, 0, hide[2] + 0.45], { tol: 0.1, freeze: true, stop: false });
  const frozenHide = await goto(hide, { tol: 0.08, freeze: true });
  note(`behind the hide crate at ${r2(player().pos)} (froze ${frozenHide} frames on the way)`);
  // Wait for the pair to walk away: the lead past the south east corner, on the east leg or the north leg.
  await waitFor('the pair walking away round the block', () => {
    const a = rat('patrol_a');
    return a && a.act === 'patrol' && a.route && a.route.s >= 2.35 && a.route.s <= 4.6;
  }, 30);
  note(`the pair walks away: patrol_a at ${rat('patrol_a').pos} s ${rat('patrol_a').route.s}, patrol_b at ${rat('patrol_b').pos}`);
  // Shot: the pair round the block, from rat height behind the hide crate.
  D.hud(false);
  const pa = rat('patrol_a').pos;
  const pb = rat('patrol_b').pos;
  // From the strip, 1.3 m off the pair's middle, low.
  const mid = [(pa[0] + pb[0]) / 2, 0, (pa[2] + pb[2]) / 2];
  D.setCamera({ pos: [mid[0] - 0.95, 0.2, mid[2] - 1.05], target: [mid[0], 0.07, mid[2]] });
  await S.frames(3);
  await S.shot('camp_patrol_pair');
  freeCamera();
  D.hud(true);
  await S.frames(2);
  const mouth = anchor('gap_mouth');
  const frozenStrip = await goto([mouth[0] - 0.25, 0, mouth[2]], { tol: 0.08, freeze: true, timeout: 60 });
  note(`at the slot at ${r2(player().pos)} (froze ${frozenStrip} frames on the strip)`);
  await throughSlot();
  await goto(anchor('goal'), { tol: 0.15, mag: 0.6 });
  note(`at the goal at ${r2(player().pos)}`);
  const ev = quoteEvents(t0);
  const bad = since(t0, 'rival:detect').filter((e) => e.data.to === 'investigating' || e.data.to === 'alert');
  const hunts = since(t0, 'rival:state').filter((e) => e.data.to === 'hunt');
  const gaps = samples.pairGap.filter((g) => typeof g === 'number');
  const metrics = {
    crossA,
    crossB,
    maxMeters: samples.meters,
    suspicious: since(t0, 'rival:detect').filter((e) => e.data.to === 'suspicious').length,
    whistles: ev.whistles.length,
    hunts: hunts.length,
    pairGap: gaps.length ? [Math.min(...gaps), Math.max(...gaps)] : null,
    pairPausedFrames: samples.pairPaused,
    pairWalkingFrames: samples.pairWalking,
    frozen: { hide: frozenHide, strip: frozenStrip },
    events: ev,
  };
  note(`events ${JSON.stringify(ev)}`);
  if (crossA.lampAfter === 'on' && crossA.meterAfter >= 0.3) return fail(`sentry_a saw him crossing (${JSON.stringify(crossA)})`, { metrics });
  if (bad.length > 0) return fail(`detected: ${bad.map((e) => `${e.data.id} ${e.data.to}`).join(', ')}`, { metrics });
  if (hunts.length > 0 || ev.whistles.length > 0) return fail(`a rival hunted or whistled (${hunts.length} hunts, ${ev.whistles.length} whistles)`, { metrics });
  if (!metrics.pairGap || metrics.pairGap[0] < 0.4 || metrics.pairGap[1] > 0.62) return fail(`the pair did not keep its gap (${JSON.stringify(metrics.pairGap)})`, { metrics });
  if (samples.pairPaused < 60) return fail(`the pair never stopped at a corner (${samples.pairPaused} frames)`, { metrics });

  // ---- The shots (staged: fresh starts and staged meters).
  // The lamp on the floor and the wall: Haru by the south wall in sentry_a's view, the sentry tracking the spot.
  await S.freshStart('start', 0.3);
  D.input('sneak', true);
  await goto([-3.7, 0, -3.25], { tol: 0.08, mag: 0.8 });
  D.input('sneak', false);
  D.region('camp', { op: 'meter', id: 'sentry_a', value: 0.45 });
  await waitFor('sentry_a tracking the spot by the wall', () => {
    const s = rat('sentry_a');
    return s && s.act === 'track' && s.lamp && flat(s.lamp.aim, player().pos) < 0.3 && s.lamp.phase === 'on';
  }, 6);
  D.hud(false);
  D.region('aiCones', { on: false });
  D.setCamera({ pos: [-2.55, 0.26, -1.9], target: [-3.75, 0.32, -3.45] });
  await S.frames(3);
  await S.shot('camp_lamp_wall');
  // The sentry on its tower from rat height on the lane, its lamp on.
  D.setCamera({ pos: [-2.7, 0.2, 0.1], target: [-3.6, 1.25, 2.5] });
  await S.frames(2);
  await S.shot('camp_sentry_tower');
  D.region('aiCones', { on: true });
  freeCamera();
  D.hud(true);
  // HUD eyes: a sentry and both grunts on to him (staged meters), Haru behind the hide crate, the play camera.
  await S.freshStart('hide', 0.3);
  D.region('camp', { op: 'meter', id: 'sentry_b', value: 0.4 });
  D.region('camp', { op: 'meter', id: 'patrol_a', value: 0.45 });
  D.region('camp', { op: 'meter', id: 'patrol_b', value: 0.35 });
  await S.frames(4);
  const eyes = (D.ui('state').hud.eyes ?? []).map((e) => ({ id: e.id, kind: e.kind, shown: e.shown }));
  await S.shot('camp_hud_eyes');
  note(`hud eyes ${JSON.stringify(eyes)}`);
  metrics.hudEyes = eyes;
  return { ok: true, metrics, summary: metrics, log };
};

const whistleCase = async () => {
  await S.freshStart('start', 0.5);
  D.region('health', { refill: true });
  const t0 = mark();
  spawnCamp();
  // The same route at a sprint, set off while sentry_a's lamp has 3 s or more before its next gap.
  await waitFor("sentry_a's lamp lit for 3 s more", () => {
    const l = rat('sentry_a')?.lamp;
    return l && l.phase === 'on' && l.nextGapIn >= 3;
  }, 14);
  D.input('sprint', true);
  let whistle = null;
  const route = [anchor('past_a'), anchor('past_b')];
  for (const pt of route) {
    await goto(pt, {
      tol: 0.2,
      stop: false,
      each: () => {
        whistle = whistle || since(t0, 'dobu:whistle')[0] || null;
      },
    });
  }
  D.input('sprint', false);
  D.input('move', [0, 0]);
  whistle = whistle || (await waitFor('a whistle', () => since(t0, 'dobu:whistle')[0], 6).catch(() => null));
  if (!whistle) return fail('no sentry whistled at the sprint', { metrics: { events: quoteEvents(t0), maxMeters: samples.meters } });
  note(`dobu:whistle ${JSON.stringify(whistle.data)}`);
  const called = whistle.data.called;
  // Who was within 12 m of the whistle when it blew (the call rule).
  // The pair hunts and fights him: stand, let them come (the fight AI).
  const fight = await waitFor('the grunts to fight him', () => since(t0, 'fight:start')[0], 10).catch(() => null);
  if (!fight) return fail('the grunts never fought after the whistle', { metrics: { whistle: whistle.data, events: quoteEvents(t0) } });
  note(`fight:start ${JSON.stringify(fight.data)}`);
  await waitFor('a windup', () => since(t0, 'rival:attack').some((e) => e.data.phase === 'windup'), 6).catch(() => null);
  await S.shot('camp_whistle_fight');
  // Run for the slot and crawl through: they wait at its mouth (too_big), then lose him.
  const tRun = mark();
  D.input('sprint', true);
  await goto([anchor('gap_mouth')[0] - 0.6, 0, anchor('gap_mouth')[2]], { tol: 0.2, stop: false, timeout: 20 });
  D.input('sprint', false);
  await throughSlot();
  await goto(anchor('goal'), { tol: 0.15, mag: 0.6 });
  const blocked = await waitFor('a grunt waiting at the slot (too_big)', () => since(tRun, 'rival:blocked').find((e) => e.data.why === 'too_big'), 8).catch(() => null);
  if (!blocked) return fail('no grunt was blocked at the slot', { metrics: { whistle: whistle.data, events: quoteEvents(t0) } });
  note(`rival:blocked ${JSON.stringify(blocked.data)}`);
  D.hud(false);
  D.region('aiCones', { on: false });
  const m = anchor('gap_mouth');
  D.setCamera({ pos: [m[0] - 1.1, 0.3, m[2] + 0.75], target: [m[0] - 0.1, 0.06, m[2]] });
  await S.frames(3);
  await S.shot('camp_gap_wait');
  D.region('aiCones', { on: true });
  freeCamera();
  D.hud(true);
  const lost = await waitFor('the grunts to lose him', () => since(tRun, 'rival:lost').length >= 1, 12).catch(() => null);
  const ev = quoteEvents(t0);
  const metrics = {
    whistle: whistle.data,
    called,
    fight: fight.data,
    attacks: since(t0, 'rival:attack').filter((e) => e.data.phase === 'windup').length,
    blocked: since(tRun, 'rival:blocked').map((e) => e.data),
    lost: since(tRun, 'rival:lost').map((e) => e.data),
    pips: player().health,
    events: ev,
  };
  note(`events ${JSON.stringify(ev)}`);
  if (!called.includes('patrol_a') || !called.includes('patrol_b')) return fail(`the whistle did not call the pair (${called})`, { metrics });
  if (!lost) return fail('the grunts never gave him up at the slot', { metrics });
  return { ok: true, metrics, summary: metrics, log };
};

try {
  if (C.case === 'whistle') return await whistleCase();
  return await stealthCase();
} catch (e) {
  clear();
  return fail(String(e && e.message ? e.message : e));
}
