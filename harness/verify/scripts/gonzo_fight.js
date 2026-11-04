// P5-028 Gonzo's fight in the storm drains arena (GAME.md "Chapter 4 systems", Boss: Gonzo). Page side: the body of an
// async function. The case comes from window.__gonzoFight.case (a scenario eval step). Gonzo is spawned and his brain started
// at the phase with region('gonzo', {op: 'brain', phase, placeHaru: true}) (staging: Haru on the phase's start with full pips);
// the bottle-cap shield is in the slot. Haru is then played by the scripted boss bot (debug.gonzoBot, input only).
//   p1      phase 1 (the charge, the slam, 3 wall stuns): FAILS when it does not clear in under 90 s of sim, Haru loses more
//           than 1 pip, a strike of his is telegraphed under 0.8 s or two strikes land inside 1.2 s.
//   p2      phase 2 (the roar, 2 grunts on the shared token (P5-100: was 3), the junk): FAILS over 120 s, no grunts, no junk, the same
//           telegraph and gap rules (his strikes and the grunts').
//   p3      phase 3 (the flood, the parry, valve B, the drain, the current slam): FAILS without a perfect block, valve B,
//           gonzo:slam and boss:end, over 150 s, or the telegraph and gap rules.
//   p3swim  phase 3 with the bot's swim leg (P5-031): the p3 rules, and FAILS when it swam under 1 s.
//   p2valve phase 2, the skilled profile going to valve A first (P5-103): FAILS unless the turn finishes, the grunts are sent
//           off, every hold is under 0.6 m from the wheel and phase 2 clears in 150 s without a knock out; quotes the holds.
//   novice  the helpless profile (P5-028's novice: never blocks, rolls late; P5-031 renamed it) in each phase until it is knocked out: FAILS when it is knocked out
//           more than once in a phase, the retry does not fire boss:phase {n, retry: true}, or does not put Gonzo, his
//           health and Haru (full pips) back at the phase's start; quotes the strikes that knocked it out (each telegraphed).
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__gonzoFight || { case: 'p1' };
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const since = (t, type) => D.events().filter((e) => e.t > t - 1e-6 && e.type === type);
const missionSince = (t, kind) => since(t, 'mission:event').filter((e) => e.data && e.data.type === kind);
const r2 = (v) => (Array.isArray(v) ? v.map((x) => Math.round(x * 100) / 100) : Math.round(v * 100) / 100);
const r3 = (v) => Math.round(v * 1000) / 1000;
const boss = () => D.region('boss');
const flatD = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const player = () => D.state().player;

D.input('move', [0, 0]);
D.region('movePreset', { name: 'weighty' });
D.ui('setting', { path: 'access.subtitles', value: false });
D.region('gadget', { owned: ['thread_line', 'bottlecap_shield'], equipped: 'bottlecap_shield' });

/** The arena as the bot reads it (the walkway, the lane, the ramps, valve B's anchor). */
function botArena() {
  const a = D.region('arena');
  return { center: a.center, walk: a.walk, lane: a.lane, ramps: a.ramps, junk: a.junk, valveB: D.region('anchorPos', { name: 'valve_b' }) };
}

/** A clean arena: valves shut, dry, Gonzo spawned and his brain started at phase `n` with Haru on its start. */
async function startAt(n) {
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

/** The fairness rules over the brain's strike log: the shortest telegraph, the shortest gap (his strikes and the grunts'). */
function fairness(t0) {
  const b = boss().brain;
  const strikes = (b.strikes || []).filter((s) => s.at >= 0);
  return { strikes: strikes.length, minTell: b.minTell, minGap: b.minGap, tells: [...new Set(strikes.map((s) => `${s.by.startsWith('gonzo_grunt') ? 'grunt' : 'gonzo'}:${s.move} ${s.tell}`))].slice(0, 12), t0: r2(t0) };
}

function checkFair(f, where) {
  if (f.minTell !== null && f.minTell < 0.8 - 1e-6) throw new Error(`${where}: a strike telegraphed only ${f.minTell} s (${JSON.stringify(f.tells)})`);
  if (f.minGap !== null && f.minGap < 1.2 - 1e-6) throw new Error(`${where}: two strikes ${f.minGap} s apart (want 1.2 or more)`);
}

/** Runs the bot while taking a few stills (every `every` s of sim, at most `max`; and one halfway through a valve's hold). */
async function play(opts, shots, each) {
  let done = null;
  const bot = D.gonzoBot(opts).then((r) => {
    done = r;
  });
  let next = now() + (shots ? shots.first : 1e9);
  let n = 0;
  let holdShot = false;
  while (!done) {
    if (each) each();
    if (shots && now() >= next && n < shots.max) {
      n++;
      next = now() + shots.every;
      await S.shot(`${shots.name}_${n}`);
    }
    // The hold meter on the valve's prompt (P5-028): halfway through the 3 s turn.
    const hud = shots && !holdShot && (player() || {}).focus ? D.ui('state').hud || {} : null;
    if (hud && typeof hud.holdMeter === 'number' && hud.holdMeter >= 0.45) {
      holdShot = true;
      summary.holdAt = { focus: player().focus, meter: hud.holdMeter, strip: ((hud.fight || {}).strip || { rows: [] }).rows.map((r) => r.label) };
      note(`valve hold: ${JSON.stringify(summary.holdAt)}`);
      await S.shot(`${shots.name}_valve_hold`);
    }
    await S.frames(2);
  }
  await bot;
  if (each) each();
  return done;
}

const summary = { case: C.case };

if (C.case === 'p1' || C.case === 'p2' || C.case === 'p3' || C.case === 'p3swim') {
  // P5-031: p3swim is phase 3 with the bot's swim leg (down into the flood after valve B, about 2 s swimming, back out).
  const swim = C.case === 'p3swim';
  const n = swim ? 3 : Number(C.case.slice(1));
  const tag = swim ? 'p3swim' : `p${n}`;
  const limit = n === 1 ? 90 : n === 2 ? 120 : 150;
  await D.gonzoBot({ phase: 1, arena: botArena(), timeout: 0 });
  const t0 = await startAt(n);
  const hp0 = player().health.pips;
  const res = await play({ phase: n, arena: botArena(), timeout: limit + 10, ...(swim ? { swimLeg: true } : {}) }, { name: `gonzo_fight_${tag}`, first: 4, every: n === 3 ? 12 : 9, max: 6 });
  const b = boss();
  const f = fairness(t0);
  summary.bot = { ok: res.ok, reason: res.reason, sim: r2(res.sim), pipsLost: res.pipsLost, knockouts: res.knockouts, retries: res.retries, dodges: res.dodges, bites: res.bites, blocks: res.blocks, phaseEnd: res.phaseEnd, outcome: res.outcome, swim: res.swim };
  summary.fair = f;
  summary.events = {
    phase: since(t0, 'boss:phase').map((e) => e.data),
    stuns: since(t0, 'gonzo:stun').length,
    charges: missionSince(t0, 'gonzo_charge_tell').length,
    slams: missionSince(t0, 'gonzo_slam_tell').length,
    junk: missionSince(t0, 'junk_throw').length,
    bites: missionSince(t0, 'gonzo_parry_cue').length,
    parries: missionSince(t0, 'gonzo_staggered').length,
    roar: missionSince(t0, 'gonzo_roar').length,
    summoned: missionSince(t0, 'grunts_summoned').map((e) => e.data.data && e.data.data.ids),
    valveB: since(t0, 'valve:open').map((e) => e.data.id),
    flood: since(t0, 'arena:flood').map((e) => `${e.data.why}:${e.data.level}`),
    slam: since(t0, 'gonzo:slam').map((e) => ({ carried: e.data.carried, pos: r2(e.data.pos) })),
    end: since(t0, 'boss:end').map((e) => e.data),
    hits: since(t0, 'player:hurt').map((e) => e.data.source),
  };
  summary.hp = { start: hp0, end: player().health.pips };
  note(`bot ${JSON.stringify(summary.bot)}`);
  note(`fair ${JSON.stringify(f)}`);
  note(`events ${JSON.stringify(summary.events)}`);
  summary.log = res.log.slice(-40);
  // What led to each pip lost (the bot's last presses before it).
  summary.hitContext = res.log.flatMap((l, i) => (l.includes('hit:') ? [res.log.slice(Math.max(0, i - 6), i + 1).join(' | ')] : []));
  note(`hit context ${JSON.stringify(summary.hitContext)}`);
  summary.strikeLog = { brain: (b.brain.strikes || []).map((x) => `${x.move}@${x.at}/${x.tell}`), acts: since(t0, 'gonzo:act').filter((e) => e.data.move).map((e) => `${r2(e.t - t0)}:${e.data.move}:${e.data.phase}`).slice(0, 40), moves: (b.brain.log || []).filter((x) => x.kind === 'move').map((x) => `${x.t}:${x.data.move}`) };
  note(`strike log ${JSON.stringify(summary.strikeLog)}`);
  summary.stunLog = res.log.filter((l) => /stunned|stirs|bite/.test(l)).slice(0, 30);
  note(`stun log ${JSON.stringify(summary.stunLog)}`);
  if (!res.ok) {
    const bb = boss();
    throw new Error(`phase ${n}: ${res.reason} | ${res.log.slice(-12).join(' | ')} | shield ${JSON.stringify(since(t0, 'player:shield').slice(0, 8).map((e) => e.data.phase + ':' + (e.data.miss || '')))} slot ${JSON.stringify((D.region('gadget') || {}).equipped || null)} | bites seen ${res.log.filter((l) => /bite|block|hit:|lane/.test(l)).slice(0, 24).join(' | ')} | brain ${JSON.stringify({ mode: bb.brain.mode, phase: bb.brain.phase, holding: bb.brain.holding, token: bb.brain.token, rest: bb.brain.rest, route: bb.brain.route, log: bb.brain.log.slice(-30) })} | gonzo ${JSON.stringify({ pos: r2(bb.gonzo.pos), act: bb.gonzo.act, health: bb.gonzo.health })} | haru ${JSON.stringify(r2(player().pos))} | events ${JSON.stringify(summary.events)}`);
  }
  if (res.sim > limit) throw new Error(`phase ${n} took ${r2(res.sim)} s (want under ${limit})`);
  if (n === 1 && res.pipsLost > 1) throw new Error(`phase 1 cost ${res.pipsLost} pips (want at most 1): ${summary.events.hits.join(', ')}`);
  if (res.knockouts > 0) throw new Error(`the skilled bot was knocked out ${res.knockouts} times`);
  checkFair(f, `phase ${n}`);
  if (n === 1 && summary.events.stuns < 3) throw new Error(`phase 1 cleared with ${summary.events.stuns} wall stuns`);
  if (n === 2 && (summary.events.summoned.length !== 1 || (summary.events.summoned[0] || []).length !== 2)) throw new Error(`phase 2: grunts summoned ${JSON.stringify(summary.events.summoned)}`);
  if (n === 2 && summary.events.junk < 1) throw new Error('phase 2: no junk thrown');
  if (n === 3) {
    if (summary.events.parries < 1) throw new Error('phase 3: no perfect block staggered him');
    if (!summary.events.valveB.includes('valve_b')) throw new Error('phase 3: valve B never opened');
    if (summary.events.slam.length !== 1) throw new Error(`phase 3: slams ${JSON.stringify(summary.events.slam)}`);
    if (summary.events.end.length !== 1) throw new Error('phase 3: no boss:end');
    if (!b.gonzo || b.gonzo.alive) throw new Error('phase 3: Gonzo still up');
  }
  // The end: framed on him at once (the slam's ring at the wall in phase 3: his size, 1 to 2 m off, from the room's side),
  // then from a step back (the follow camera).
  const frameGonzo = async (name) => {
    const g = boss().gonzo;
    const c = D.region('arena').center;
    const dx = c[0] - g.pos[0];
    const dz = c[1] - g.pos[2];
    const l = Math.hypot(dx, dz) || 1;
    const sx = -dz / l;
    const sz = dx / l;
    await S.holdNow();
    try {
      D.setCamera({ pos: [g.pos[0] + (dx / l) * 1.1 + sx * 0.5, g.pos[1] + 0.5, g.pos[2] + (dz / l) * 1.1 + sz * 0.5], target: [g.pos[0], g.pos[1] + 0.08, g.pos[2]] });
      await S.frames(1);
      await S.shot(name);
    } finally {
      S.release();
    }
  };
  if (swim && !(res.swim >= 1)) throw new Error(`p3swim: the bot swam ${res.swim} s (want 1 or more)`);
  await frameGonzo(`gonzo_fight_${tag}_gonzo`);
  await S.waitSim(0.6);
  await S.shot(`gonzo_fight_${tag}_end`);
  const hud = (D.ui('state').hud || {}).fight || null;
  summary.strip = hud && hud.strip ? hud.strip.rows.map((r) => `${r.id}: ${r.label} / ${r.sub}`) : null;
}

if (C.case === 'p2valve') {
  // P5-103: phase 2 with the bot going to valve A first (the skilled profile, `valveFirst`: no bites on a stunned Gonzo until
  // it is open). FAILS unless the turn finishes (valve:open valve_a), the flood sends the grunts off (grunts_flushed), every
  // hold starts under 0.6 m from the wheel's prompt, and phase 2 clears within 150 s with no knock out; quotes the holds
  // (each try's start, reach and how far it got), the time to the open and the phase's length.
  await D.gonzoBot({ phase: 1, arena: botArena(), timeout: 0 });
  const t0 = await startAt(2);
  const arena = { ...botArena(), valveA: D.region('anchorPos', { name: 'valve_a' }) };
  // The debug event ring holds 600: a long phase drops its start, so the events are collected as they come.
  const seen = [];
  let mark = t0 - 1e-6;
  const collect = () => {
    const evs = D.events();
    for (const e of evs) if (e.t > mark && (e.type.startsWith('valve:') || (e.type === 'mission:event' && e.data && e.data.type === 'grunts_flushed'))) seen.push(e);
    for (const e of evs) mark = Math.max(mark, e.t);
  };
  const res = await play({ phase: 2, profile: 'skilled', seed: C.seed || 1, arena, valveFirst: true, timeout: 160, logMax: 3000 }, { name: 'gonzo_fight_p2valve', first: 4, every: 8, max: 5 }, collect);
  const turns = seen.filter((e) => e.type === 'valve:turn' && e.data.id === 'valve_a');
  const cancels = seen.filter((e) => e.type === 'valve:cancel' && e.data.id === 'valve_a');
  const open = seen.filter((e) => e.type === 'valve:open' && e.data.id === 'valve_a');
  const flushed = seen.filter((e) => e.type === 'mission:event');
  const holds = res.holds.filter((h) => h.id === 'valve_a').map((h) => {
    const ev = turns.slice().sort((a, b) => Math.abs(a.t - t0 - h.t) - Math.abs(b.t - t0 - h.t))[0];
    return { t: h.t, reach: ev ? r3(Math.hypot(h.feet[0] - ev.data.pos[0], h.feet[1] - ev.data.pos[1], h.feet[2] - ev.data.pos[2])) : null };
  });
  const f = fairness(t0);
  summary.valveA = {
    opened: open.length === 1,
    openAt: open.length ? r2(open[0].t - t0) : null,
    tries: turns.length,
    cancelledAt: cancels.map((e) => e.data.k),
    holds,
    maxReach: holds.length ? Math.max(...holds.map((h) => (h.reach === null ? 9 : h.reach))) : null,
    flushedAt: flushed.length ? r2(flushed[0].t - t0) : null,
    phase2: r2(res.sim),
    cleared: res.ok,
    pipsLost: res.pipsLost,
    knockouts: res.knockouts,
  };
  summary.fair = f;
  note(`valve A ${JSON.stringify(summary.valveA)}`);
  note(`fair ${JSON.stringify(f)}`);
  summary.log = res.log.filter((l) => /valve|hold|hit:|roll|knocked/.test(l)).slice(0, 40);
  if (open.length !== 1) throw new Error(`p2valve: valve A never opened (${turns.length} holds, cancelled at ${JSON.stringify(summary.valveA.cancelledAt)}; bot ${res.ok} ${res.reason || ''} ${r2(res.sim)} s) | ${summary.log.join(' | ')} | head ${res.log.filter((l, i, a) => i === 0 || l.slice(l.indexOf(' ')) !== a[i - 1].slice(a[i - 1].indexOf(' '))).slice(0, 60).join(' | ')} | anchor ${JSON.stringify(arena.valveA)}`);
  if (holds.length === 0 || summary.valveA.maxReach === null || summary.valveA.maxReach >= 0.6) throw new Error(`p2valve: a valve A hold ${summary.valveA.maxReach} m from the wheel (want under 0.6): ${JSON.stringify(holds)}`);
  if (flushed.length !== 1) throw new Error('p2valve: valve A opened but no grunts_flushed');
  if (!res.ok) throw new Error(`p2valve: phase 2 not cleared: ${res.reason} | ${res.log.slice(-10).join(' | ')}`);
  if (res.knockouts > 0) throw new Error(`p2valve: knocked out ${res.knockouts} times`);
  checkFair(f, 'p2valve');
  await S.shot('gonzo_fight_p2valve_end');
}

if (C.case === 'novice') {
  await D.gonzoBot({ phase: 1, arena: botArena(), timeout: 0 });
  summary.phases = [];
  for (const n of [1, 2, 3]) {
    const t0 = await startAt(n);
    const pose0 = boss().gonzo.pos;
    const ticks0 = boss().gonzo.health.ticks;
    const res = await play({ phase: n, profile: 'helpless', arena: botArena(), timeout: 120, untilRetry: true }, null);
    await S.waitSim(0.3);
    const b = boss();
    const retryEv = since(t0, 'boss:phase').filter((e) => e.data.retry);
    const kos = since(t0, 'player:knockout').length;
    const hurt = since(t0, 'player:hurt').map((e) => ({ t: r2(e.t - t0), source: e.data.source }));
    const strikes = (b.brain.strikes || []).filter((s) => s.at > 0).map((s) => `${s.by === 'gonzo' ? 'gonzo' : 'grunt'}:${s.move} tell ${s.tell}`);
    const p = player();
    const row = {
      n,
      ok: res.ok,
      reason: res.reason,
      sim: r2(res.sim),
      kos,
      knockouts: res.knockouts,
      retry: retryEv.map((e) => e.data),
      retryMission: missionSince(t0, `retry_phase${n}`).length,
      hurt,
      strikes: strikes.slice(-6),
      gonzoBack: { pos: r2(b.gonzo.pos), start: r2(pose0), ticks: b.gonzo.health.ticks, ticks0 },
      haru: { pips: p.health.pips, max: p.health.max, pos: r2(p.pos) },
      fair: fairness(t0),
    };
    summary.phases.push(row);
    note(`novice phase ${n}: ${JSON.stringify(row)}`);
    if (!res.ok) throw new Error(`novice phase ${n}: ${res.reason} | ${res.log.slice(-10).join(' | ')}`);
    // At most one knock out in the phase, and each one sends the fight back to the start of the phase it happened in.
    if (kos > 1) throw new Error(`novice phase ${n}: knocked out ${kos} times in one phase`);
    if (kos !== retryEv.length) throw new Error(`novice phase ${n}: ${kos} knock outs but ${retryEv.length} retries`);
    if (kos === 1) {
      const koPhase = row.retry[0].n;
      row.koPhase = koPhase;
      if (koPhase === n && b.gonzo.health.ticks !== ticks0) throw new Error(`novice phase ${n}: Gonzo's ticks ${b.gonzo.health.ticks} after the retry (want ${ticks0})`);
      if (koPhase === n && flatD(b.gonzo.pos, pose0) > 0.3) throw new Error(`novice phase ${n}: Gonzo not back at the phase start (${JSON.stringify(r2(b.gonzo.pos))} vs ${JSON.stringify(r2(pose0))})`);
      if (p.health.pips !== p.health.max) throw new Error(`novice phase ${n}: Haru on ${p.health.pips} of ${p.health.max} pips after the retry`);
      if (row.retryMission + missionSince(t0, `retry_phase${koPhase}`).length < 1) throw new Error(`novice phase ${n}: no retry_phase${koPhase} mission event`);
    }
    checkFair(row.fair, `novice phase ${n}`);
    D.region('gonzo', { op: 'brain', on: false });
  }
  await S.shot('gonzo_fight_novice_retry');
  const kos = summary.phases.reduce((n, r) => n + r.kos, 0);
  note(`novice knock outs ${kos} over the three phases`);
  if (kos < 1) throw new Error('the novice was never knocked out (it should lose)');
  if (since(0, 'boss:end').length > 0) throw new Error('the novice won the fight');
}

return { ok: true, log, summary, metrics: summary.bot ? { sim: summary.bot.sim, pipsLost: summary.bot.pipsLost, minTell: summary.fair.minTell, minGap: summary.fair.minGap } : summary.valveA ? { openAt: summary.valveA.openAt, tries: summary.valveA.tries, maxReach: summary.valveA.maxReach, phase2: summary.valveA.phase2 } : { phases: summary.phases.length } };
