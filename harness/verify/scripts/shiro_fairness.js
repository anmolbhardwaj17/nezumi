// P6-035 Shiro's fight fairness proof (the model is gonzo_fairness.js, P5-031). Page side: the body of an async function.
// window.__shiroFair = {profile, seeds?}. The boss bot (debug.shiroBot, input only) plays Shiro's fight on the Kurosawa roof
// once per seed (the seed varies Shiro's brain through region('shiroBoss', {op: 'brain', seed}); the bot's own reactions and
// fumbles take another). Profiles (BOT_PROFILES): skilled 0.2 s reaction, average 0.35 s, novice 0.6 s, exact none.
//   skilled  the whole fight from phase 1 (knock outs retry at the phase start): FAILS unless it wins every seed under 300 s.
//   exact    the same with the exact bot: wins 5 of 5 under 300 s.
//   average  the whole fight, stopped at a 4th knock out: FAILS unless it wins at least 3 of 5 seeds within 3 deaths.
//   novice   each phase from its checkpoint (stopped at a 2nd knock out in the phase): FAILS unless, for every phase, it
//            reaches the next checkpoint (phase 3: wins) with at most 1 death in at least 4 of 5 seeds.
// Every run: the fight's fairness rules hold (every strike telegraphed 0.8 s or more, never two inside 1.2 s), every pounce
// that was gust borne (the ring shows it) lands on its ring (the feet stop pawAhead from its centre), and the table (win
// rate, time, pips lost, deaths per phase, retries) is printed in the log and the summary.
const D = window.__nezumi.debug;
const S = window.__sim;
const F = window.__shiroFair || { profile: 'skilled' };
const PROFILE = F.profile;
const SEEDS = F.seeds || [1, 2, 3, 4, 5];
const log = [];
window.__scriptLog = log;
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const r2 = (v) => Math.round(v * 100) / 100;
const fight = () => D.region('shiroFight');
if (!['skilled', 'average', 'novice', 'exact'].includes(PROFILE)) throw new Error(`unknown profile ${PROFILE}`);

const clearInput = () => {
  D.input('move', [0, 0]);
  for (const k of ['sneak', 'sprint', 'jump', 'interact', 'gnaw', 'dodge', 'attack', 'gadget', 'squeak']) D.input(k, false);
};
D.ui('setting', { path: 'access.subtitles', value: false });

/** A fresh fight at phase `n`: no Shiro, a clean roof, Haru fresh, his brain on `seed`. */
async function startAt(n, seed) {
  clearInput();
  D.region('shiroBoss', { op: 'remove' });
  D.region('kurosawa', { op: 'reset' });
  await S.freshStart('start', 0.3);
  D.region('health', { refill: true });
  D.region('gusts', { debris: false });
  D.region('shiroBoss', { op: 'spawn', at: [13.9, 0, 13.0], yaw: -0.7, fight: true });
  const r = D.region('shiroBoss', { op: 'brain', phase: n, placeHaru: true, seed });
  if (!r) throw new Error('the brain did not start');
  await S.frames(2);
  return now();
}

/**
 * Runs the bot; once a frame it watches Shiro's pounces: the ring at the tell (`aim`), whether the tell was gust borne (the
 * `shiro:boss` tell event), and where his feet stood when the leap ended. Result gets `pounces`.
 */
async function play(opts) {
  let done = null;
  const pounces = [];
  let evMark = now() - 1e-6;
  let gustTells = [];
  let dbgAt = 0;
  let cur = null;
  const collect = () => {
    for (const e of D.events()) {
      if (e.t <= evMark) continue;
      if (e.type === 'shiro:boss' && e.data && e.data.type === 'tell' && e.data.data && e.data.data.move === 'pounce') gustTells.push(e.data.data.gust === true);
    }
    evMark = Math.max(evMark, ...D.events().map((e) => e.t));
  };
  const run = D.shiroBot({ logMax: 3000, ...opts }).then((r) => {
    done = r;
  });
  let mark = now();
  while (!done) {
    if (now() - mark > 10) {
      mark = now();
      S.progress(`${PROFILE} seed ${opts.seed} phase ${(fight() || {}).brain ? fight().brain.phase : '?'}`);
    }
    collect();
    const f = fight();
    const s = f && f.shiro;
    if (F.debug && now() - dbgAt > 4) {
      dbgAt = now();
      const pl = D.state().player;
      note(`where: haru ${JSON.stringify(pl.pos.map(r2))} ${pl.mode} shiro ${s ? `${JSON.stringify(s.pos.map(r2))} ${s.act} ${s.phase}` : '-'} brain ${f && f.brain ? `${f.brain.mode} p${f.brain.phase} slams ${f.brain.slams} duds ${f.brain.duds} closing ${f.brain.closing}` : '-'}`);
    }
    if (s) {
      if (s.act === 'pounce' && s.phase === 'tell' && s.aim) {
        if (!cur || cur.done) {
          collect();
          cur = { aim: s.aim.slice(), gust: gustTells.length ? gustTells[gustTells.length - 1] : false, done: false, k: pounces.length };
          pounces.push(cur);
        }
        cur.aim = s.aim.slice();
      }
      if (cur && !cur.done && s.act === 'pounce' && s.phase === 'recover') {
        cur.done = true;
        cur.feet = s.pos.slice();
        cur.off = Math.hypot(s.pos[0] - cur.aim[0], s.pos[2] - cur.aim[2]);
      }
      if (cur && !cur.done && s.act !== 'pounce' && s.act !== 'ambush') cur.done = true;
    }
    await S.frames(1);
  }
  await run;
  collect();
  // The tells arrive in the order of the pounces (the first tell events may predate the poll).
  done.gustTells = gustTells;
  done.pounces = pounces.filter((p) => p.feet);
  return done;
}

/** What led to each pip lost and knock out: the bot's last lines before it. */
const hitContext = (res) => res.log.flatMap((l, i) => (/hit:|knocked out/.test(l) ? [res.log.slice(Math.max(0, i - 4), i + 1).join(' | ')] : [])).slice(-8);

const rows = [];
const problems = [];

for (const seed of SEEDS) {
  if (PROFILE !== 'novice') {
    await startAt(1, seed);
    const res = await play({ phase: 1, profile: PROFILE, seed, toEnd: true, timeout: PROFILE === 'skilled' || PROFILE === 'exact' ? 330 : 600, ...(PROFILE === 'average' ? { maxKnockouts: 4 } : {}) });
    const phases = res.phases.map((p) => ({ n: p.n, sim: p.sim, pips: p.pipsLost, deaths: p.knockouts, cleared: p.cleared, minTell: p.minTell, minGap: p.minGap, strikes: p.strikes }));
    const row = { seed, won: res.outcome === 'won', sim: r2(res.sim), pipsLost: res.pipsLost, deaths: res.knockouts, retries: res.retries, phases, reason: res.reason || null, gustTells: res.gustTells.filter(Boolean).length, pounces: res.pounces.length };
    rows.push(row);
    note(`${PROFILE} seed ${seed}: ${JSON.stringify(row)}`);
    if (!res.ok) note(`${PROFILE} seed ${seed} log tail: ${res.log.slice(-14).join(' | ')}`);
    for (const h of hitContext(res)) note(`  hit context: ${h}`);
    if (seed === SEEDS[0]) await S.shot(`shiro_fair_${PROFILE}_end`);
    row.pounceOffs = res.pounces.map((p) => [p.gust, r2(p.off), r2(p.aim[1]), r2(p.aim[0]), r2(p.aim[2])]);
  } else {
    const row = { seed, phases: [] };
    for (const n of F.phases || [1, 2, 3]) {
      await startAt(n, seed);
      const res = await play({ phase: n, profile: 'novice', seed: seed * 10 + n, maxKnockouts: 2, timeout: n === 3 ? 90 : 240 });
      const ph = res.phases[0] || {};
      row.phases.push({ n, reached: res.ok, won: res.outcome === 'won', sim: r2(res.sim), pips: res.pipsLost, deaths: res.knockouts, minTell: ph.minTell ?? null, minGap: ph.minGap ?? null, strikes: ph.strikes ?? 0, reason: res.reason || null });
      note(`novice seed ${seed} phase ${n}: ${JSON.stringify(row.phases.at(-1))}`);
      if (!res.ok) note(`novice seed ${seed} phase ${n} log tail: ${res.log.slice(-14).join(' | ')}`);
      for (const h of hitContext(res)) note(`  hit context: ${h}`);
    }
    rows.push(row);
    if (seed === SEEDS[0]) await S.shot('shiro_fair_novice_end');
  }
}
D.region('shiroBoss', { op: 'brain', on: false });
clearInput();

// The table.
const table = [];
const mean = (xs) => (xs.length ? r2(xs.reduce((a, b) => a + b, 0) / xs.length) : null);
if (PROFILE !== 'novice') {
  const wins = rows.filter((r) => r.won && (PROFILE !== 'average' || r.deaths <= 3));
  const perPhase = [1, 2, 3].map((n) => rows.reduce((s, r) => s + r.phases.filter((p) => p.n === n).reduce((a, p) => a + p.deaths, 0), 0));
  table.push(`${PROFILE}: wins ${wins.length}/${rows.length}, time mean ${mean(rows.filter((r) => r.won).map((r) => r.sim))} s max ${Math.max(...rows.map((r) => r.sim))} s, pips lost ${rows.map((r) => r.pipsLost).join('/')}, deaths per phase p1 ${perPhase[0]} p2 ${perPhase[1]} p3 ${perPhase[2]}, retries ${rows.map((r) => r.retries).join('/')}`);
  for (const r of rows) table.push(`  seed ${r.seed}: ${r.won ? 'won' : 'LOST'} in ${r.sim} s, pips lost ${r.pipsLost}, deaths ${r.deaths} [${r.phases.map((p) => `p${p.n} ${p.sim}s ${p.deaths}d ${p.pips}pip`).join(', ')}], pounces ${r.pounces} (gust borne ${r.gustTells})${r.reason ? `, ${r.reason}` : ''}`);
  if (PROFILE === 'skilled' || PROFILE === 'exact') {
    if (wins.length !== rows.length) problems.push(`${PROFILE} won ${wins.length} of ${rows.length}`);
    for (const r of rows) if (r.sim >= 300) problems.push(`${PROFILE} seed ${r.seed} took ${r.sim} s (want under 300)`);
  } else if (wins.length < 3) problems.push(`average won ${wins.length} of ${rows.length} within 3 deaths (want 3 or more)`);
} else {
  const per = [1, 2, 3].map((n) => {
    const ps = rows.map((r) => r.phases.find((p) => p.n === n));
    return { n, ok: ps.filter((p) => p && p.reached && p.deaths <= 1).length, deaths: ps.map((p) => (p ? p.deaths : null)), sim: mean(ps.filter((p) => p && p.reached).map((p) => p.sim)), pips: ps.map((p) => (p ? p.pips : null)) };
  });
  const wins = rows.filter((r) => (r.phases.find((p) => p.n === 3) || {}).won).length;
  table.push(`novice: wins from the phase 3 checkpoint ${wins}/${rows.length}; next checkpoint within 1 death: ${per.map((p) => `p${p.n} ${p.ok}/${rows.length}`).join(', ')}`);
  for (const p of per) table.push(`  phase ${p.n}: deaths per seed ${p.deaths.join('/')}, pips lost ${p.pips.join('/')}, time mean ${p.sim} s`);
  for (const r of rows) table.push(`  seed ${r.seed}: ${r.phases.map((p) => `p${p.n} ${p.reached ? 'through' : 'STUCK'} ${p.sim}s ${p.deaths}d ${p.pips}pip`).join(', ')}`);
  for (const p of per) if (p.ok < 4) problems.push(`novice phase ${p.n}: the next checkpoint within 1 death in ${p.ok} of ${rows.length} seeds (want 4 or more)`);
}
// The fight's fairness rules.
const fairs = rows.flatMap((r) => r.phases.map((p) => ({ minTell: p.minTell, minGap: p.minGap, strikes: p.strikes || 0 })));
const minTell = Math.min(...fairs.map((f) => (f.minTell === null ? 9 : f.minTell)));
const minGap = Math.min(...fairs.map((f) => (f.minGap === null ? 9 : f.minGap)));
table.push(`fairness: shortest telegraph ${minTell} s, shortest gap between strikes ${minGap} s over ${fairs.reduce((s, f) => s + f.strikes, 0)} strikes (last attempt of each phase)`);
if (minTell < 0.8 - 1e-6) problems.push(`a strike telegraphed only ${minTell} s`);
if (minGap < 1.2 - 1e-6) problems.push(`two strikes ${minGap} s apart`);
// P6-035 a pounce lands on its ring: his feet stop pawAhead (0.2 m) short of the ring's centre, gust borne or not.
if (PROFILE !== 'novice') {
  const all = rows.flatMap((r) => r.pounceOffs || []);
  // The floor (aim under 0.2 m high) is exact; a landing on the catwalk's deck is quoted (the leap ends on a higher floor).
  const floor = all.filter((x) => x[2] < 0.2);
  const deck = all.filter((x) => x[2] >= 0.2);
  const gust = floor.filter((x) => x[0]).map((x) => x[1]);
  const flat = floor.filter((x) => !x[0]).map((x) => x[1]);
  const worst = (xs) => (xs.length ? r2(Math.max(...xs.map((o) => Math.abs(o - 0.2)))) : 0);
  table.push(`pounces ${all.length}: on the floor, gust borne ${gust.length} (feet to ring centre mean ${mean(gust)} m, worst miss of the 0.2 m stop ${worst(gust)} m), plain ${flat.length} (mean ${mean(flat)} m, worst ${worst(flat)} m); on the deck ${deck.length}${deck.length ? `: ${deck.map((x) => `${x[0] ? 'gust ' : ''}${x[1]} m at ${x[3]},${x[4]}`).join('; ')}` : ''}`);
  // In the fight a plain floor pounce sometimes stops short or runs on (up to 0.18 m measured, P6-035): never by more than the ring's 0.24 m radius, so the paws are still on the ring. The exact stop is `shiro_gust_ring`'s number.
  if (worst(gust) > 0.24) problems.push(`a gust borne pounce landed ${worst(gust)} m off its stop on the floor`);
  if (worst(flat) > 0.24) problems.push(`a pounce landed ${worst(flat)} m off its stop on the floor`);
}
for (const l of table) note(l);
if (problems.length) return { ok: false, log, reason: `${problems.join('; ')} | ${table.join(' | ')} | ${log.filter((l) => /log tail/.test(l)).slice(-3).join(' || ')} | ${log.filter((l) => /hit context/.test(l)).slice(-12).join(' || ')}` };

return { ok: true, log, summary: { profile: PROFILE, table, rows }, metrics: { profile: PROFILE, runs: rows.length } };
