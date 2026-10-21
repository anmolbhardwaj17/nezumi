// M17 "Gutter Society" (P3-033) checks. Page-side: the body of an async function; the case comes from window.__m17.case (a
// scenario eval step). Rules (VERIFY.md autopilot): the rat is driven ONLY through window.__nezumi.debug.input; the script
// reads state and events. No staging.
//   tail  the run from the start: the two Dobu-kai grunts tail Haru from the ramen noren. He walks loops on the open arcade
//         floor (the middle, clear of the vending machines, the drainpipe, the bike rail and the pawn shop's shutter) for
//         60 s of sim: no rival:lost, both still in tail mode at the end, never an attack or a hurt; their trail gaps and
//         straight distances are quoted every 2 s (summary.quote); the lose objective is still open. Shot m17_tail_kept.
//   ko    the run at cp_fight: the ambusher cuts Haru off and Haru stands still (no input): after the stare down the grunt's
//         bites and lunges knock him out (player:knockout cause health; every player:hurt source bite: or lunge:dobu_ambush),
//         the caught flow ("Knocked out"), back at cp_fight on the fight objective with full pips and the ambusher in front of
//         him again. Shots m17_fight_ko_hit, m17_fight_ko_back.
const D = window.__nezumi.debug;
const S = window.__sim;
const C = window.__m17 || { case: 'tail' };
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const player = () => D.state().player;
const pos = () => player().pos;
const M = () => D.mission('state');
const flat = (a, b) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const r2 = (p) => p.map((n) => +n.toFixed(2));
const rivals = () => D.region('rivals') || { rats: [] };
const rat = (id) => rivals().rats.find((r) => r.id === id) || null;
const ctx = () => `rat ${JSON.stringify(r2(pos()))} | ${M().status} ${M().objective?.id} | ${rivals().rats.map((r) => `${r.id} ${r.mode} ${r2(r.pos)}`).join('; ')}`;
const until = (what, fn, simSec = 40, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const fail = (reason, summary = {}) => ({ ok: false, reason, log, summary });
const mark = () => D.events().at(-1)?.t ?? 0;
const since = (t, type) => D.events().filter((e) => e.t > t && (!type || e.type === type));
const fadeNow = () => {
  const el = document.getElementById('fade-overlay');
  return el ? Number(getComputedStyle(el).opacity) || 0 : 0;
};

/** Stick toward a world direction (dx, dz) at `mag`, relative to the camera's move yaw. */
const stick = (dx, dz, mag = 1) => {
  const l = Math.hypot(dx, dz);
  if (l < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const f = [Math.sin(yaw), Math.cos(yaw)];
  const r = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [((dx * r[0] + dz * r[1]) / l) * mag, ((dx * f[0] + dz * f[1]) / l) * mag]);
};
const goto = async (pt, o = {}) => {
  const tol = o.tol ?? 0.15;
  const t0 = S.clock().t;
  for (;;) {
    const p = pos();
    if (flat(p, pt) <= tol) break;
    if (S.clock().t - t0 > (o.timeout ?? 20)) throw new Error(`goto ${r2(pt)} timed out at ${r2(p)}`);
    stick(pt[0] - p[0], pt[2] - p[2], o.mag ?? 1);
    if (o.each) o.each();
    await S.frames(1);
  }
};

const tailCase = async () => {
  if (M().id !== 'M17') return fail(`not M17: ${M().id}`);
  await until('the two grunts tailing', () => ['dobu_tail_1', 'dobu_tail_2'].every((id) => rat(id)?.mode === 'tail'), 10);
  const t0 = mark();
  const s0 = S.clock().t;
  const quote = [];
  let last = -9;
  let minGap = Infinity;
  let minDist = Infinity;
  const each = () => {
    const t = S.clock().t;
    const p = pos();
    for (const id of ['dobu_tail_1', 'dobu_tail_2']) {
      const r = rat(id);
      if (!r) continue;
      minDist = Math.min(minDist, flat(p, r.pos));
      if (r.tail && t - s0 > 6) minGap = Math.min(minGap, r.tail.gap);
    }
    if (t - last >= 2 - 1e-6) {
      last = t;
      quote.push({ t: +(t - s0).toFixed(1), haru: r2(p), ...Object.fromEntries(['dobu_tail_1', 'dobu_tail_2'].map((id) => [id, rat(id) ? { mode: rat(id).mode, gap: rat(id).tail?.gap ?? null, dist: +flat(p, rat(id).pos).toFixed(2), sees: rat(id).sees } : null])) });
    }
  };
  // Loops on the open floor in the arcade's middle (west half), out of every gap, pole and line, for 60 s of sim.
  const loop = [[6.0, 0, -0.6], [9.6, 0, -0.4], [10.2, 0, 1.2], [6.6, 0, 1.4], [5.0, 0, 0.4]];
  let i = 0;
  while (S.clock().t - s0 < 60) {
    await goto(loop[i % loop.length], { each, timeout: 20 });
    i++;
  }
  D.input('move', [0, 0]);
  await S.waitSim(1.0);
  each();
  const lost = since(t0, 'rival:lost');
  const attacks = since(t0, 'rival:attack').length;
  const hurt = since(t0, 'player:hurt').length;
  const modes = ['dobu_tail_1', 'dobu_tail_2'].map((id) => rat(id)?.mode ?? 'none');
  note(`60 s on the open floor: ${i} legs; lost ${lost.length}; attacks ${attacks}; hurt ${hurt}; modes ${modes.join(',')}; min trail gap ${minGap.toFixed(2)} m; min distance ${minDist.toFixed(2)} m`);
  const summary = { legs: i, lost: lost.map((e) => e.data), attacks, hurt, modes, minGap: +minGap.toFixed(2), minDist: +minDist.toFixed(2), quote, objective: M().objective?.id, done: M().done };
  if (lost.length) return fail(`the tail was lost on open floor: ${JSON.stringify(lost[0].data)}`, summary);
  if (modes.some((m) => m !== 'tail')) return fail(`a grunt stopped tailing: ${modes.join(',')}`, summary);
  if (attacks || hurt) return fail(`a tailing grunt attacked (${attacks} attacks, ${hurt} hurt)`, summary);
  if (M().done.includes('m17_lose') || M().objective?.id !== 'm17_lose') return fail(`the lose objective is not still open: ${M().objective?.id}`, summary);
  // A look back at them: Haru turns and takes a few steps toward the nearer one (they never back off, they just stop), so
  // the follow camera behind him frames the two of them.
  const near = ['dobu_tail_1', 'dobu_tail_2'].map((id) => rat(id)).filter(Boolean).sort((a, b) => flat(pos(), a.pos) - flat(pos(), b.pos))[0];
  if (near) {
    const t1 = S.clock().t;
    while (flat(pos(), near.pos) > 1.1 && S.clock().t - t1 < 4) {
      stick(near.pos[0] - pos()[0], near.pos[2] - pos()[2], 0.6);
      await S.frames(1);
    }
    D.input('move', [0, 0]);
    await S.waitSim(1.2);
  }
  await S.shot('m17_tail_kept');
  return { ok: true, log, summary, metrics: { minGap: summary.minGap, minDist: summary.minDist } };
};

const koCase = async () => {
  const m0 = M();
  if (m0.id !== 'M17' || m0.checkpoint !== 'cp_fight') return fail(`not M17 at cp_fight: ${m0.id} ${m0.checkpoint}`);
  if (m0.objective?.id !== 'm17_fight') return fail(`not on the fight objective: ${m0.objective?.id}`);
  const anchor = D.region('anchorPos', { name: 'm17_fight' });
  await until('the ambusher in front of Haru', () => rat('dobu_ambush')?.alive === true, 5);
  D.input('move', [0, 0]);
  const t0 = mark();
  const ts = S.clock().t;
  let hitShot = false;
  const ko = await until('the knock out', () => {
    if (!hitShot && since(t0, 'player:hurt').length >= 1) hitShot = true;
    return since(t0, 'player:knockout')[0];
  }, 40);
  const hurt = since(t0, 'player:hurt').map((e) => e.data.source);
  const windups = since(t0, 'rival:attack').filter((e) => e.data.phase === 'windup').length;
  note(`knocked out after ${(ko.t - ts).toFixed(2)} s (cause ${ko.data.cause}); hurt by ${hurt.join(', ')}; windups ${windups}`);
  if (ko.data.cause !== 'health') return fail(`knock out cause ${ko.data.cause}, not health`);
  if (!hurt.length || hurt.some((s) => !/^(bite|lunge):dobu_ambush$/.test(s))) return fail(`a hurt not from the ambusher: ${hurt.join(', ')}`);
  await S.shot('m17_fight_ko_hit');
  const retry = await until('the caught flow', () => since(t0, 'retry')[0], 8);
  const toast = since(t0, 'hud:toast')[0];
  await until('back at the checkpoint', () => D.ui('state').retry.phase === 'idle' && M().status === 'running', 12);
  await S.waitSim(0.6);
  const m1 = M();
  const p = pos();
  const h = D.state().player.health;
  const back = { checkpoint: m1.checkpoint, objective: m1.objective?.id, at: r2(p), fromAnchor: +flat(p, anchor).toFixed(2), health: h, ambush: rat('dobu_ambush'), retry: retry.data, toast: toast?.data ?? null };
  note(`after the restart: ${JSON.stringify({ ...back, ambush: back.ambush ? { mode: back.ambush.mode, alive: back.ambush.alive, pos: back.ambush.pos } : null })}`);
  if (m1.checkpoint !== 'cp_fight' || m1.objective?.id !== 'm17_fight') return fail(`not back at cp_fight on the fight: ${m1.checkpoint} ${m1.objective?.id}`, back);
  if (back.fromAnchor > 0.3) return fail(`not at the checkpoint anchor: ${back.fromAnchor} m off`, back);
  if (!h || h.pips !== h.max) return fail(`pips not full after the restart: ${JSON.stringify(h)}`, back);
  if (!back.ambush || !back.ambush.alive) return fail('the ambusher is not there again after the restart', back);
  await until('the black overlay clear', () => fadeNow() <= 0.01, 5, { paused: true, wallMs: 8000 });
  await S.shot('m17_fight_ko_back');
  return { ok: true, log, summary: back, metrics: { koAfter: +(ko.t - ts).toFixed(2), windups } };
};

try {
  D.ui('setting', { path: 'access.subtitles', value: C.case === 'ko' ? false : true });
  return C.case === 'ko' ? await koCase() : await tailCase();
} catch (e) {
  return fail(`${String(e && e.message ? e.message : e)} | ${ctx()}`);
} finally {
  D.input('move', [0, 0]);
  D.input('look', [0, 0]);
}
