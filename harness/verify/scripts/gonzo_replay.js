// P5-100 the boss fight replays: the skilled bot plays the same seed's phase 2 twice in one page, the second start shifted by
// `shift` s of sim (window.__gonzoDet = {phase, seed, sim, shift, profile}). Haru's, Gonzo's and every grunt's place, the
// stamina, the camera yaw and the acts are compared on every frame. FAILS at the first frame that differs (the fight carried
// state from the last run, or read the wall clock or the absolute sim time), with both runs' rows and bot logs there.
// Quotes the phase time, pips, knock outs and valve opens of the run. P5-107: {swimLeg: true} passes the bot's swim leg
// (phase 3), {cold: true} skips the warm up bot call.
const D = window.__nezumi.debug;
const S = window.__sim;
const F = window.__gonzoDet || {};
const PHASE = F.phase || 2;
const SEED = F.seed || 2;
const SIM = F.sim || 40;
const SHIFT = F.shift ?? 0.37;
const log = [];
window.__scriptLog = log;
const r3 = (v) => Math.round(v * 1000) / 1000;
D.input('move', [0, 0]);
D.region('movePreset', { name: 'weighty' });
D.ui('setting', { path: 'access.subtitles', value: false });
D.region('gadget', { owned: ['thread_line', 'bottlecap_shield'], equipped: 'bottlecap_shield' });
const botArena = () => { const a = D.region('arena'); return { center: a.center, walk: a.walk, lane: a.lane, ramps: a.ramps, junk: a.junk, valveB: D.region('anchorPos', { name: 'valve_b' }), valveA: D.region('anchorPos', { name: 'valve_a' }) }; };
async function startAt(n, seed) {
  D.region('gonzo', { op: 'remove' });
  D.region('rivals', { op: 'remove' });
  D.region('arena', { op: 'reset' });
  D.region('water', { level: 0 });
  D.region('waterZone', { remove: 'arena_current' });
  await S.freshStart('arena', 0.3);
  D.region('gonzo', { op: 'spawn', at: 'arena_low', fight: true });
  D.region('gonzo', { op: 'brain', phase: n, placeHaru: true, seed });
  await S.waitSim(0.2);
  return S.clock().t;
}
async function once(shift, seed = SEED, opts = {}) {
  if (shift > 0) await S.waitSim(shift);
  const t0 = await startAt(PHASE, seed);
  const tr = [];
  let done = null;
  const trace = opts.trace !== false;
  const run = D.gonzoBot({ phase: PHASE, profile: F.profile || 'skilled', arena: botArena(), seed: F.order ? seed : seed * 10 + PHASE, timeout: opts.timeout ?? SIM, logMax: 3000, ...(F.toEnd ? { toEnd: true } : {}), ...(F.swimLeg ? { swimLeg: true } : {}) }).then((r) => { done = r; });
  while (!done) {
    if (trace) {
      const p = D.state().player;
      const b = D.region('boss');
      const rv = D.region('rivals');
      const g = b && b.gonzo;
      tr.push({ t: r3(S.clock().t - t0), h: p.pos.map(r3), st: r3(p.stamina), hp: p.health ? p.health.pips : null, ca: p.combat ? p.combat.act : null, cy: r3(D.region('cameraYaw')), g: g ? g.pos.map(r3) : null, ga: g ? `${g.act}:${g.move || ''}:${g.phase}` : null, bm: b && b.brain ? `${b.brain.phase}:${b.brain.mode}` : null, lv: b && b.arena ? b.arena.level : null, r: (rv && rv.rats || []).map((x) => `${x.id}:${x.pos.map(r3).join(',')}:${x.phase || ''}`).join(' ') });
    } else if (S.clock().t - t0 > (tr.length + 1) * 10) {
      tr.push(null);
      S.progress(`fill seed ${seed} ${r3(S.clock().t - t0)} s`);
    }
    await S.frames(1);
  }
  await run;
  return { seed, t0, tr: trace ? tr : [], log: done.log, sim: done.sim, pips: done.pipsLost, ok: done.ok, ko: done.knockouts, phases: (done.phases || []).map((ph) => `p${ph.n} ${ph.sim}s`).join(' '), holds: done.holds.map((h) => `${h.id}@${h.t}`).join(','), valve: D.events().filter((e) => e.type === 'valve:open' && e.t > t0).map((e) => `${e.data.id}@${r3(e.t - t0)}`).join(',') };
}
// P5-107 `cold`: no warm up call, so run A is the page's first bot call (it used to start steps late under load).
if (!F.cold) await D.gonzoBot({ phase: 1, arena: botArena(), timeout: 0 });
let a;
let b;
if (F.order) {
  // P5-104 the seed order: the first and the last seed of `order` are traced (the same seed), the ones between play their
  // whole fight untraced (`fill` s of sim at most), as gonzo_fairness plays its seeds one after another in one page.
  const order = F.order;
  a = await once(0, order[0]);
  for (const s of order.slice(1, -1)) {
    const f = await once(0, s, { trace: false, timeout: F.fill || 330 });
    log.push(`fill seed ${s}: ok ${f.ok} ${r3(f.sim)} s, ${f.phases}, ko ${f.ko}, opens ${f.valve}`);
  }
  b = await once(0, order[order.length - 1]);
} else {
  a = await once(0);
  b = await once(SHIFT);
}
const n = Math.min(a.tr.length, b.tr.length);
let first = -1;
for (let i = 0; i < n; i++) {
  const x = a.tr[i], y = b.tr[i];
  if (JSON.stringify({ ...x, t: 0 }) !== JSON.stringify({ ...y, t: 0 })) { first = i; break; }
}
const info = `${F.order ? `order ${F.order.join(',')}; phases ${a.phases} | ${b.phases}; ` : ''}t0 ${a.t0} vs ${b.t0}; frames ${a.tr.length} vs ${b.tr.length}; pips ${a.pips} vs ${b.pips}; cleared ${a.ok} ${r3(a.sim)}s vs ${b.ok} ${r3(b.sim)}s; ko ${a.ko} vs ${b.ko}; holds ${a.holds} | ${b.holds}; opens ${a.valve} | ${b.valve}`;
log.push(`replay: ${info}`);
if (first < 0 && a.tr.length === b.tr.length) return { ok: true, log, summary: { info, frames: a.tr.length }, metrics: { frames: a.tr.length } };
const ctx = (tr, i) => tr.slice(Math.max(0, i - 2), i + 2).map((x) => JSON.stringify(x)).join(' / ');
const tFirst = first >= 0 ? a.tr[first].t : n;
const near = (l) => l.filter((s) => Math.abs(Number(s.split(' ')[0]) - tFirst) < 1.5).join(' | ');
return { ok: false, log, reason: `DIVERGE at frame ${first} (t ${tFirst}); ${info} || A: ${ctx(a.tr, first)} || B: ${ctx(b.tr, first)} || botA: ${near(a.log)} || botB: ${near(b.log)}` };
