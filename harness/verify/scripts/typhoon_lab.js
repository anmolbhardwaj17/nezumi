// Typhoon gusts and flying debris (P6-023, GAME.md "Chapter 5 systems"). Page-side: the body of an async function. The rat is driven
// ONLY through debug.input; staging: respawn at anchors, region('gusts', {seek}) moves the region clock, {debris: false} stops new
// pieces so a push is measured alone, cameraPlace puts the rat on a lane read from the plan (read only, {plan: n}).
// Region typhoon_lab: one typhoon zone blowing east (+x), a container with a shelter box east of it, a 0.5 m deck.
//   A open, walking across the wind: pushed 1.6 to 2.0 m by one gust; the warning leads the push by 1.2 s (gust:phase on the clock).
//   B open, sneaking: pushed 0.4 to 0.7 m.
//   C in the shelter box, not sneaking: 0 (under 1 cm), the probe names the shelter.
//   D ledge: walking along the deck's east rim: player:blown_off, lands on the yard floor; sneaking the same way: no event, on the deck.
//   E debris hit: a low piece on an open lane: telegraph 0.8 s before launch, the line drawn before it arrives, one pip, knocked
//     0.5 m along the wind, stunned 0.6 s.
//   F debris blocked: a piece on the container's lane with the rat in the shelter on the same lane: a crash at the container, no pip.
//   G perf: drawStats with debris in the air: the debris rows add at most 4 draw calls.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const r3 = (n) => Math.round(n * 1000) / 1000;
const fail = (reason, extra = {}) => ({ ok: false, reason: `${reason} | ${log.slice(-4).join(' / ')}`, log, ...extra });
const player = () => D.state().player;
const pos = () => player().pos;
const G = (a) => D.region('gusts', a || {});
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const clearInputs = () => {
  D.input('move', [0, 0]);
  D.input('sprint', false);
  D.input('sneak', false);
};
const since = (t) => D.events().filter((e) => e.t > t);
const untilClock = (c, sim = 14) => S.until(`clock ${c}`, () => G().clock >= c, sim);
const pips = () => D.region('health').pips;
const summary = {};

/** One whole gust from `lead` s before its push, the stick steered each frame by `steer`; the rat's move along the wind (x). */
async function throughGust(anchor, o = {}) {
  clearInputs();
  await S.frames(2);
  D.respawn(anchor);
  await S.frames(16);
  if (o.sneak) D.input('sneak', true);
  await S.frames(10);
  const t0 = S.clock().t;
  G({ seek: 'gust', offset: -1.5 });
  const g0 = G();
  const z = g0.zones[0];
  await untilClock(z.start - 0.05);
  const a = pos().slice();
  const rows = [];
  while (G().clock < z.end + 0.5) {
    if (o.steer) o.steer();
    await S.frames(1);
    const g = G();
    rows.push({ c: g.clock, x: r3(pos()[0]), y: r3(pos()[1]), z: r3(pos()[2]), mode: player().mode, push: g.atRat.push[0], shelter: g.atRat.shelter });
  }
  const b = pos().slice();
  clearInputs();
  const ev = since(t0);
  return { a: a.map(r3), b: b.map(r3), dx: r3(b[0] - a[0]), dz: r3(b[2] - a[2]), rows, z, ev, peakPush: Math.max(...rows.map((r) => r.push)), shelter: rows[Math.floor(rows.length / 2)].shelter };
}

try {
  await S.until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  const g0 = G();
  if (!g0.zones || g0.zones.length !== 1 || !g0.zones[0].typhoon) return fail(`no typhoon zone: ${JSON.stringify(g0.zones)}`);
  D.ui('setting', { path: 'access.subtitles', value: false });
  G({ debris: false });

  // ---- A. Open, walking north across the wind.
  const A = await throughGust('open_walk', { steer: () => move(0, 1) });
  const phases = A.ev.filter((e) => e.type === 'gust:phase').map((e) => ({ to: e.data.to, clock: e.data.clock, start: e.data.start }));
  const warn = phases.find((p) => p.to === 'warning');
  const blow = phases.find((p) => p.to === 'gust');
  summary.A = { dx: A.dx, dz: A.dz, peakPush: A.peakPush, lead: warn && blow ? r3(blow.clock - warn.clock) : null, from: A.a, to: A.b };
  note(`A open walking ${JSON.stringify(summary.A)}`);
  if (!(A.dx >= 1.6 && A.dx <= 2.0)) return fail(`A: a walking rat was pushed ${A.dx} m, want 1.6 to 2.0`, { summary });
  if (A.dz < 0.5) return fail(`A: the rat did not walk (dz ${A.dz})`, { summary });
  if (!summary.A.lead || Math.abs(summary.A.lead - 1.2) > 0.1) return fail(`A: the warning leads the push by ${summary.A.lead} s, want 1.2`, { summary });

  // ---- B. Open, sneaking, still.
  const B = await throughGust('open', { sneak: true });
  summary.B = { dx: B.dx, peakPush: B.peakPush, from: B.a, to: B.b };
  note(`B open sneaking ${JSON.stringify(summary.B)}`);
  if (!(B.dx >= 0.4 && B.dx <= 0.7)) return fail(`B: a sneaking rat was pushed ${B.dx} m, want 0.4 to 0.7`, { summary });

  // ---- C. In the shelter box, not sneaking.
  const C = await throughGust('shelter');
  summary.C = { dx: C.dx, dz: C.dz, peakPush: C.peakPush, shelter: C.shelter, from: C.a, to: C.b };
  note(`C shelter ${JSON.stringify(summary.C)}`);
  if (Math.hypot(C.dx, C.dz) > 0.01) return fail(`C: a rat in the shelter moved ${C.dx} m`, { summary });
  if (C.shelter !== 'container') return fail(`C: not in the shelter box (${C.shelter})`, { summary });

  // ---- D. On the ledge: walking north along the east rim, then the same sneaking.
  const D1 = await throughGust('ledge', { steer: () => move(0, 1) });
  const off1 = D1.ev.filter((e) => e.type === 'player:blown_off').map((e) => e.data);
  summary.Dwalk = { events: off1, to: D1.b, modes: [...new Set(D1.rows.map((r) => r.mode))] };
  note(`D walk ${JSON.stringify(summary.Dwalk)}`);
  if (off1.length !== 1 || off1[0].what !== 'ledge') return fail(`D: a walking rat on the ledge: events ${JSON.stringify(off1)}`, { summary });
  if (!(D1.b[1] < 0.05 && D1.b[0] > 4)) return fail(`D: the blown rat is not on the yard floor east of the deck: ${D1.b}`, { summary });
  const D2 = await throughGust('ledge', { sneak: true, steer: () => move(0, 1) });
  const off2 = D2.ev.filter((e) => e.type === 'player:blown_off').map((e) => e.data);
  summary.Dsneak = { events: off2, to: D2.b, lowest: Math.min(...D2.rows.map((r) => r.y)), moved: D2.dz };
  note(`D sneak ${JSON.stringify(summary.Dsneak)}`);
  if (off2.length !== 0) return fail(`D: a sneaking rat on the ledge was blown off: ${JSON.stringify(off2)}`, { summary });
  if (summary.Dsneak.lowest < 0.49) return fail(`D: the sneaking rat left the deck (${summary.Dsneak.lowest})`, { summary });
  if (D2.dz < 0.1) return fail(`D: the sneaking rat did not walk the rim (dz ${D2.dz})`, { summary });

  // ---- E. A low piece on an open lane hits. Read from the plan, the rat placed so the piece arrives after the push.
  G({ debris: true });
  G({ seek: 'quiet' });
  await S.frames(2);
  const plan = G({ plan: 40 }).debris.plan;
  const nextStart = (p) => p.launch;
  const groups = new Map();
  for (const p of plan) groups.set(p.gust, [...(groups.get(p.gust) || []), p]);
  const openLow = plan.find((p) => !p.blockedBy && p.from[1] <= 0.2 && p.reach >= 0.1 && p.from[2] < 1.0 && (groups.get(p.gust) || []).every((q) => q === p || Math.abs(q.from[2] - p.from[2]) > 0.6));
  if (!openLow) return fail(`no low open piece in the plan: ${JSON.stringify(plan.slice(0, 8))}`, { summary });
  note(`E piece ${JSON.stringify(openLow)}`);
  const hitT0 = S.clock().t;
  const zone = G().zones[0];
  // Seek to just before this gust's warning, one gust at a time so the field drops nothing that matters.
  for (let i = 0; i < 60 && G().zones[0].index < openLow.gust - 1; i++) G({ seek: 'gust' });
  G({ seek: 'quiet' });
  if (G().zones[0].index > openLow.gust) return fail(`E: seek ran past gust ${openLow.gust} (at ${G().zones[0].index})`, { summary, zone });
  G({ seek: 'warning', offset: -0.3 });
  const startAt = G().zones[0].start;
  if (Math.abs(openLow.launch - startAt) > 1.6) return fail(`E: seek missed the gust (start ${startAt}, launch ${openLow.launch})`, { summary });
  D.region('cameraPlace', { feet: [3.0, 0, openLow.from[2]], yaw: Math.PI / 2, pitch: 0.3 });
  await S.frames(2);
  const before = pips();
  let lineBeforeLaunch = 0;
  let hit = null;
  while (G().clock < openLow.launch + 2.6) {
    await S.frames(1);
    const g = G();
    if (g.clock < openLow.launch && g.view && g.view.lines > 0) lineBeforeLaunch = Math.max(lineBeforeLaunch, g.view.lines);
    hit = since(hitT0).find((e) => e.type === 'debris:event' && e.data.what === 'hit');
    if (hit) break;
  }
  if (!hit) return fail(`E: no hit from ${openLow.id}, rat ${pos().map(r3)}; events ${JSON.stringify(since(hitT0).filter((e) => e.type === 'debris:event').map((e) => e.data).slice(-6))}`, { summary });
  const hitAt = pos().slice();
  const stunAt = G().atRat.stun;
  await S.shot('typhoon_lab_hit');
  const evs = since(hitT0).filter((e) => e.type === 'debris:event' && e.data.id === hit.data.id).map((e) => e.data);
  const tele = evs.find((e) => e.what === 'telegraph');
  const launch = evs.find((e) => e.what === 'launch');
  await S.waitSim(0.5);
  const knocked = r3(pos()[0] - hitAt[0]);
  await S.waitSim(0.3);
  const after = pips();
  const hurt = since(hitT0).filter((e) => e.type === 'player:hurt').map((e) => e.data.source);
  summary.E = { id: hit.data.id, kind: hit.data.kind, pipsBefore: before, pipsAfter: after, hurt, knocked, stunAt, lead: tele && launch ? r3(launch.clock - tele.clock) : null, lineBeforeLaunch, hitAt: hitAt.map(r3) };
  note(`E hit ${JSON.stringify(summary.E)}`);
  if (before - after !== 1) return fail(`E: the hit cost ${before - after} pips`, { summary });
  if (!(knocked >= 0.4 && knocked <= 0.6)) return fail(`E: knocked ${knocked} m, want 0.5`, { summary });
  if (!(stunAt >= 0.5 && stunAt <= 0.6)) return fail(`E: stun ${stunAt}, want 0.6`, { summary });
  if (!summary.E.lead || Math.abs(summary.E.lead - 0.8) > 0.05) return fail(`E: the tell led by ${summary.E.lead} s, want 0.8`, { summary });
  if (lineBeforeLaunch < 1) return fail('E: no streak line drawn before the launch', { summary });

  // ---- F. A piece on the container's lane with the rat in the shelter on that lane.
  D.region('health', { refill: true });
  const plan2 = G({ plan: 60 }).debris.plan;
  const blockedLow = plan2.find((p) => p.blockedBy === 'container' && p.from[1] <= 0.3 && G().clock < p.telegraph - 1);
  if (!blockedLow) return fail(`no blocked piece in the plan: ${JSON.stringify(plan2.slice(0, 8))}`, { summary });
  note(`F piece ${JSON.stringify(blockedLow)}`);
  for (let i = 0; i < 80 && G().zones[0].index < blockedLow.gust - 1; i++) G({ seek: 'gust' });
  G({ seek: 'quiet' });
  G({ seek: 'warning', offset: -0.3 });
  D.region('cameraPlace', { feet: [0.5, 0, blockedLow.from[2]], yaw: Math.PI / 2, pitch: 0.3 });
  await S.frames(2);
  const fT0 = S.clock().t;
  const fBefore = pips();
  const fAt = pos().slice();
  await S.until('the blocked piece', () => since(fT0).some((e) => e.type === 'debris:event' && e.data.id === blockedLow.id && (e.data.what === 'crash' || e.data.what === 'hit' || e.data.what === 'gone')), 8);
  await S.waitSim(0.3);
  const fEv = since(fT0).filter((e) => e.type === 'debris:event' && e.data.id === blockedLow.id).map((e) => ({ what: e.data.what, pos: e.data.pos, by: e.data.blockedBy }));
  summary.F = { id: blockedLow.id, events: fEv, pipsBefore: fBefore, pipsAfter: pips(), rat: pos().map(r3), moved: r3(Math.hypot(pos()[0] - fAt[0], pos()[2] - fAt[2])), inShelter: G().atRat.shelter };
  note(`F blocked ${JSON.stringify(summary.F)}`);
  const crash = fEv.find((e) => e.what === 'crash');
  if (!crash || crash.by !== 'container') return fail(`F: no crash at the container: ${JSON.stringify(fEv)}`, { summary });
  if (crash.pos[0] > -1.0) return fail(`F: the crash is not at the container's upwind face: ${crash.pos}`, { summary });
  if (pips() !== fBefore) return fail('F: a blocked piece cost a pip', { summary });
  if (summary.F.moved > 0.01) return fail('F: the rat moved in the shelter', { summary });

  // ---- G. Draw calls with pieces in the air.
  D.region('health', { refill: true });
  D.respawn('shelter');
  await S.frames(6);
  D.hud(false);
  D.setCamera({ pos: [-7.4, 2.6, -5.4], target: [1, 0.2, 0.6] });
  G({ seek: 'quiet' });
  await S.frames(4);
  const quiet = await D.region('drawStats');
  G({ seek: 'gust', offset: 0.9 });
  await S.frames(2);
  G({ seek: 'gust', offset: -1.0 });
  let peak = null;
  const startG = G().zones[0].start;
  const sum = (s) => ({ calls: Object.values(s.passes).reduce((x, p) => x + p.calls, 0), triangles: Object.values(s.passes).reduce((x, p) => x + p.triangles, 0) });
  while (G().clock < startG + 2.4) {
    await S.frames(2);
    const live = G().debris;
    const flying = live.live.filter((l) => l.flying).length;
    if (flying > (peak ? peak.flying : 0)) {
      const ds = await D.region('drawStats');
      const rows = ds.rows.filter((r) => /debris/.test(r.label)).map((r) => `${r.pass} ${r.label} ${r.calls}/${r.triangles}`);
      peak = { flying, view: live.view, rows, calls: ds.rows.filter((r) => /debris/.test(r.label)).reduce((x, r) => x + r.calls, 0), total: sum(ds), quiet: sum(quiet) };
      await S.shot('typhoon_lab_debris_wide');
    }
  }
  // Close looks at each kind in flight, held for the shot.
  const closeKinds = {};
  for (let i = 0; i < 14 && Object.keys(closeKinds).length < 4; i++) {
    G({ seek: 'warning', offset: -0.1 });
    const done = G().zones[0].end + 1.2;
    while (G().clock < done) {
      await S.frames(3);
      for (const l of G().debris.live) {
        if (!l.flying || closeKinds[l.kind] || l.pos[0] < -5 || l.pos[0] > 5) continue;
        closeKinds[l.kind] = l.pos;
        D.setCamera({ pos: [l.pos[0] - 0.7, l.pos[1] + 0.35, l.pos[2] + 1.0], target: l.pos });
        await S.frames(1);
        await S.shot(`typhoon_lab_close_${l.kind}`);
      }
    }
  }
  const stats = G().debris.stats;
  summary.G = { peak, stats, closeKinds };
  note(`G perf ${JSON.stringify(summary.G)}`);
  D.hud(true);
  if (!peak) return fail('G: no piece flew', { summary });
  if (peak.calls > 4) return fail(`G: debris adds ${peak.calls} draw calls`, { summary });
  if (peak.calls < 1) return fail(`G: no debris draw found in drawStats: ${JSON.stringify(peak)}`, { summary });
  if (stats.peak > 6) return fail(`G: ${stats.peak} pieces in the pool`, { summary });
  clearInputs();
  return { ok: true, summary, log };
} catch (e) {
  return fail(String(e?.stack ?? e), { summary });
}
