// P5-106 a rival fight replays the same at two start times: the input only fight bot (`debug.fightBot`) fights the same
// grunt twice in one page (a mission running at its fight checkpoint), the second start `shift` s of sim later (so the page's
// sim clock, a float sum of 1/60 s steps, reads a different value at each start). Each run: the region's rivals removed,
// Haru respawned at `anchor` on exact holds (S.freshStart), full pips, the grunt spawned from the same spec, then the bot.
// Haru's place, stamina, pips and act, the camera yaw and the grunt's place, phase and health are compared on every frame.
// FAILS at the first frame that differs (the fight read the absolute sim clock or carried state from the last run), with
// both runs' rows and bot logs there. window.__rivalDet = {anchor, rats, sim, shift}.
const D = window.__nezumi.debug;
const S = window.__sim;
const F = window.__rivalDet || {};
const ANCHOR = F.anchor || 'start';
const RATS = F.rats || [];
const SIM = F.sim || 60;
const SHIFT = F.shift ?? 0.37;
const log = [];
window.__scriptLog = log;
const r3 = (v) => Math.round(v * 1000) / 1000;
D.input('move', [0, 0]);
D.region('movePreset', { name: 'weighty' });
D.ui('setting', { path: 'access.subtitles', value: false });

async function once(shift) {
  if (shift > 0) await S.waitSim(shift);
  D.region('rivals', { op: 'remove' });
  await S.freshStart(ANCHOR, 0.3);
  D.region('health', { refill: true });
  D.region('rivals', { op: 'spawn', rats: RATS });
  const c0 = S.clock();
  const tr = [];
  let done = null;
  const run = D.fightBot({ timeout: SIM }).then((r) => { done = r; });
  while (!done) {
    const p = D.state().player;
    const rv = D.region('rivals');
    tr.push({ f: S.clock().steps - c0.steps, h: p.pos.map(r3), st: r3(p.stamina ?? 1), hp: p.health ? p.health.pips : null, ca: p.combat ? p.combat.act : null, cy: r3(D.region('cameraYaw')), r: ((rv && rv.rats) || []).map((x) => `${x.id}:${x.pos.map(r3).join(',')}:${x.phase || ''}:${x.health ?? ''}:${x.alive}`).join(' ') });
    await S.frames(1);
  }
  await run;
  return { t0: r3(c0.t), tr, log: done.log, sim: done.sim, ok: done.ok, pips: done.pips, beaten: done.beaten, dodges: done.dodges, lunges: done.lunges, bites: done.bites, reason: done.reason || null };
}

// The bot's module is preloaded before ready (P5-107): no warm up call.
const a = await once(0);
const b = await once(SHIFT);
const n = Math.min(a.tr.length, b.tr.length);
let first = -1;
for (let i = 0; i < n; i++) {
  if (JSON.stringify(a.tr[i]) !== JSON.stringify(b.tr[i])) { first = i; break; }
}
const info = `page t0 ${a.t0} vs ${b.t0}; frames ${a.tr.length} vs ${b.tr.length}; won ${a.ok} vs ${b.ok}; sim ${a.sim} vs ${b.sim}; pips ${a.pips} vs ${b.pips}; dodges ${a.dodges}/${b.dodges} lunges ${a.lunges}/${b.lunges} bites ${a.bites}/${b.bites}${a.reason || b.reason ? `; reasons ${a.reason} | ${b.reason}` : ''}`;
log.push(`replay: ${info}`);
if (!a.ok) return { ok: false, log, reason: `run A did not win: ${a.reason}; ${a.log.slice(-6).join(' | ')}` };
if (first < 0 && a.tr.length === b.tr.length && a.sim === b.sim) return { ok: true, log, summary: { info, frames: a.tr.length, botLog: a.log.slice(0, 30) }, metrics: { frames: a.tr.length, sim: a.sim } };
const at = first >= 0 ? first : n;
const ctx = (tr, i) => tr.slice(Math.max(0, i - 2), i + 2).map((x) => JSON.stringify(x)).join(' / ');
const tFirst = at / 60;
const near = (l) => l.filter((s) => Math.abs(Number(s.split(' ')[0]) - tFirst) < 1.5).join(' | ');
return { ok: false, log, reason: `DIVERGE at frame ${at}; ${info} || A: ${ctx(a.tr, at)} || B: ${ctx(b.tr, at)} || botA: ${near(a.log)} || botB: ${near(b.log)}` };
