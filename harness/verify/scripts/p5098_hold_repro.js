// P5-098 attempt 2 scratch: does the length of a sim hold (a still) change the bot's fight? Same phase twice in one page,
// holds every 3 s of sim lasting HOLD_A then HOLD_B render frames; per step rows compared.
const S = window.__sim;
const D = S.D;
const now = () => D.clock().t;
const log = [];
D.input('move', [0, 0]);
D.region('movePreset', { name: 'weighty' });
D.ui('setting', { path: 'access.subtitles', value: false });
D.region('gadget', { owned: ['thread_line', 'bottlecap_shield'], equipped: 'bottlecap_shield' });
const q = new URLSearchParams(location.search);
const PH = Number(q.get('holdPhase') || 2);
const SIM = Number(q.get('holdSim') || 14);
const GAP = Number(q.get('holdGap') || 0);
const holds = (q.get('holdFrames') || '2,14').split(',').map(Number);
const botArena = () => { const a = D.region('arena'); return { center: a.center, walk: a.walk, lane: a.lane, ramps: a.ramps, junk: a.junk, valveB: D.region('anchorPos', { name: 'valve_b' }) }; };
async function startAt(n) {
  D.region('gonzo', { op: 'remove' });
  D.region('rivals', { op: 'remove' });
  D.region('arena', { op: 'reset' });
  D.region('water', { level: 0 });
  D.region('waterZone', { remove: 'arena_current' });
  await S.freshStart('arena', 0.3);
  D.region('gonzo', { op: 'spawn', at: 'arena_low', fight: true });
  D.region('gonzo', { op: 'brain', phase: n, placeHaru: true });
  await S.waitSim(0.2);
  return now();
}
const runs = [];
for (const H of holds) {
  if (GAP) await S.waitSim(GAP * runs.length);
  const t0 = await startAt(PH);
  let done = null;
  const bot = D.gonzoBot({ phase: PH, arena: botArena(), timeout: SIM, ...(PH === 3 ? { swimLeg: true } : {}) }).then((r) => { done = r; });
  const rows = [];
  let next = t0 + 3;
  while (!done) {
    const p = D.state().player;
    const bs = D.region('boss');
    const g = bs && bs.gonzo;
    const rv = D.region('rivals');
    const f3 = (a) => (a ? a.map((v) => Math.round(v * 1000) / 1000).join(',') : '-');
    rows.push([Math.round((now() - t0) * 60), f3(p.pos) + ' ' + p.mode + ' st ' + Math.round(p.stamina * 1000), D.region('cameraYaw'), 'g ' + f3(g && (g.feet || g.pos)) + ' ' + (g && g.act) + ' lvl ' + (bs && bs.arena && bs.arena.level) + ' r ' + ((rv && rv.rats) || []).map((r) => r.id + ':' + f3(r.pos) + ':' + r.mode).join(';')]);
    if (now() >= next) {
      next += 3;
      await S.frames(2);
      await S.holdNow();
      await S.frames(H);
      D.region('simHold', { release: true });
    }
    await S.frames(1);
  }
  await bot;
  runs.push({ H, rows, log: done.log.slice(-6) });
}
const cmp = (a, b) => {
  const mb = new Map(b.rows.map((r) => [r[0], r]));
  for (const r of a.rows) {
    const o = mb.get(r[0]);
    if (o && (o[1] !== r[1] || o[2] !== r[2] || o[3] !== r[3])) return { step: r[0], a: r, b: o };
  }
  return null;
};
const [a, b] = runs;
log.push(`holds ${holds} rows ${a.rows.length}/${b.rows.length} first diff ${JSON.stringify(cmp(a, b))}`);
if (runs[2]) log.push(`holds B vs C first diff ${JSON.stringify(cmp(runs[1], runs[2]))}`);
log.push(`A ${a.log.join(' | ')}`);
log.push(`B ${b.log.join(' | ')}`);
return { ok: true, log };
