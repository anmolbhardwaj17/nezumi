// P5-101 Gonzo always closes and attacks (GAME.md "Chapter 4 systems", Boss: Gonzo). Page side: the body of an async function.
// window.__gonzoAttack = {cases?, debug?}. Each case starts his brain at phase 3 (the flood rising to 0.3 m, valve B shut),
// then places Gonzo and Haru as the case says (polar round the arena's centre: angle in degrees, radius, height) and lets Haru
// stand (no input) while it times Gonzo's first move (a bite, a charge or a throw: the start of its telegraph).
//   walk_*   Haru on the outer walkway by valve B (the P5-031 stuck spot: Gonzo by the outer wall and never biting).
//   flood_*  Gonzo down on the low ring as phase 2 left him while the flood comes up (the P5-031 "walks forever at r 2.9"),
//            Haru up on the walkway or swimming in the flood (flood_full_swim: Gonzo on the walkway, Haru swimming under it).
// FAILS when in any case he has not started a move within 6 s of sim (each case's time, his move and path quoted).
const D = window.__nezumi.debug;
const S = window.__sim;
const O = window.__gonzoAttack || {};
const log = [];
const now = () => S.clock().t;
const note = (s) => log.push(`${now().toFixed(2)}s ${s}`);
const r2 = (v) => (Array.isArray(v) ? v.map((x) => Math.round(x * 100) / 100) : Math.round(v * 100) / 100);
const boss = () => D.region('boss');
const LIMIT = 6;

D.input('move', [0, 0]);
D.region('movePreset', { name: 'weighty' });
D.ui('setting', { path: 'access.subtitles', value: false });
D.region('gadget', { owned: ['thread_line', 'bottlecap_shield'], equipped: 'bottlecap_shield' });

const A = D.region('arena');
const C = A.center;
const DEG = Math.PI / 180;
const pt = (a, r, y) => [C[0] + Math.sin(a * DEG) * r, y, C[1] + Math.cos(a * DEG) * r];
const pol = (p) => [Math.round(((Math.atan2(p[0] - C[0], p[2] - C[1]) / DEG) + 360) % 360), r2(Math.hypot(p[0] - C[0], p[2] - C[1])), r2(p[1])];
const vb = D.region('anchorPos', { name: 'valve_b' });
const vbA = pol(vb)[0];

// Gonzo and Haru per case: [angle deg, radius m, height m]; `haru: 'valve_b'` is the valve's anchor (the turn spot).
const CASES = [
  { name: 'walk_outer', gonzo: [vbA - 25, 6.85, 0.6], haru: 'valve_b' },
  { name: 'walk_outer_far', gonzo: [vbA - 40, 6.85, 0.6], haru: [vbA + 3, 6.85, 0.6] },
  { name: 'walk_outer_past', gonzo: [vbA + 20, 6.85, 0.6], haru: [vbA, 6.8, 0.6] },
  { name: 'walk_close_west', gonzo: [vbA - 8, 6.85, 0.6], haru: 'valve_b' },
  { name: 'walk_close_east', gonzo: [vbA + 8, 6.85, 0.6], haru: 'valve_b' },
  { name: 'walk_close_inner', gonzo: [vbA - 8, 5.75, 0.6], haru: 'valve_b' },
  { name: 'walk_haru_wall', gonzo: [vbA - 12, 6.25, 0.6], haru: [vbA, 6.9, 0.6] },
  { name: 'flood_low_walk', gonzo: [vbA - 20, 2.9, 0], haru: 'valve_b', full: false },
  { name: 'flood_full_walk', gonzo: [vbA - 20, 2.9, 0], haru: [vbA - 5, 6.25, 0.6], full: true },
  { name: 'flood_swim', gonzo: [200, 2.9, 0], haru: [215, 4.2, 0], full: false },
  { name: 'flood_full_swim', gonzo: [vbA - 20, 6.25, 0.6], haru: [vbA - 35, 4.0, 0], full: true },
];
const want = O.cases ? CASES.filter((c) => O.cases.includes(c.name)) : CASES;

await D.gonzoBot({ phase: 1, arena: { center: C, walk: A.walk, lane: A.lane, ramps: A.ramps, junk: A.junk, valveB: vb }, timeout: 0 });

const rows = [];
for (const c of want) {
  D.region('gonzo', { op: 'remove' });
  D.region('rivals', { op: 'remove' });
  D.region('arena', { op: 'reset' });
  D.region('water', { level: 0 });
  D.region('waterZone', { remove: 'arena_current' });
  await S.freshStart('arena', 0.3);
  D.region('gonzo', { op: 'spawn', at: 'arena_low', fight: true });
  const r = D.region('gonzo', { op: 'brain', phase: 3, placeHaru: true, seed: 1 });
  if (!r || !r.brain) throw new Error(`the brain did not start: ${JSON.stringify(r)}`);
  // Phase 3's flood all the way up first (the full 0.3 m), Haru and Gonzo kept where the start put them meanwhile.
  if (c.full) {
    await S.until('the flood at 0.3 m', () => (boss().arena || {}).level >= 0.295, 30);
  }
  const gp = pt(c.gonzo[0], c.gonzo[1], c.gonzo[2]);
  D.region('gonzo', { op: 'place', at: gp, yaw: Math.atan2(C[0] - gp[0], C[1] - gp[2]) });
  // Placed mid move (a charge into a wall while the flood came up): standing, as phase 2 leaves him.
  D.region('gonzo', { op: 'idle' });
  if (c.haru === 'valve_b') {
    if (!D.respawn('valve_b')) throw new Error('no valve_b anchor');
  } else {
    const hp = pt(c.haru[0], c.haru[1], c.haru[2]);
    D.region('cameraPlace', { feet: hp, yaw: Math.atan2(gp[0] - hp[0], gp[2] - hp[2]) });
  }
  // A fresh brain clock for the case: what counts is a move started after the placing.
  const t0 = now();
  const b0 = boss().brain;
  const movesBefore = (b0.log || []).filter((x) => x.kind === 'move').length;
  const startT = b0.t;
  const path = [];
  let first = null;
  let lastPath = -1;
  while (now() - t0 < LIMIT + 0.5) {
    const b = boss();
    const mv = (b.brain.log || []).filter((x) => x.kind === 'move' && x.t > startT + 1e-6);
    if (mv.length > 0 && !first) first = { move: mv[0].data.move, t: r2(mv[0].t - startT), at: pol(mv[0].data.at) };
    if (now() - lastPath >= 0.5) {
      lastPath = now();
      path.push(`${r2(now() - t0)}:${pol(b.gonzo.pos).join('/')}:${b.gonzo.act}`);
    }
    if (first && !O.debug) break;
    await S.frames(2);
  }
  const b = boss();
  const p = D.state().player;
  const row = {
    name: c.name,
    first,
    haru: pol(p.pos),
    haruMode: p.mode,
    level: b.arena ? b.arena.level : null,
    gonzo: { at: pol(b.gonzo.pos), act: b.gonzo.act },
    stuck: (b.brain.log || []).filter((x) => x.kind === 'stuck' && x.t > startT).length,
    path: path.slice(0, 16),
    brainLog: O.debug ? (b.brain.log || []).filter((x) => x.t > startT).slice(-14) : undefined,
    movesBefore,
  };
  rows.push(row);
  note(`${c.name}: ${first ? `${first.move} at ${first.t} s from ${JSON.stringify(first.at)}` : `NO MOVE in ${LIMIT} s`}, haru ${JSON.stringify(row.haru)} ${row.haruMode}, level ${row.level}, stuck ${row.stuck}, path ${row.path.join(' ')}`);
  if (O.debug) note(`${c.name} brain ${JSON.stringify(row.brainLog)}`);
  D.region('gonzo', { op: 'brain', on: false });
}
D.region('gonzo', { op: 'remove' });

const bad = rows.filter((r) => !r.first || r.first.t > LIMIT);
const table = rows.map((r) => `${r.name} ${r.first ? `${r.first.move} ${r.first.t} s` : 'none'}`);
note(`table: ${table.join(', ')}`);
if (bad.length) return { ok: false, log, reason: `Gonzo made no move within ${LIMIT} s in ${bad.map((r) => `${r.name} (gonzo ${JSON.stringify(r.gonzo)}, stuck ${r.stuck}, path ${r.path.join(' ')})`).join('; ')} | ${table.join(', ')}` };
return { ok: true, log, summary: { rows: rows.map((r) => ({ name: r.name, first: r.first, haru: r.haru, level: r.level })) }, metrics: { cases: rows.length, worst: Math.max(...rows.map((r) => r.first.t)) } };
