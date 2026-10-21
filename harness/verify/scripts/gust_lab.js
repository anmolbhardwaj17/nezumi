// Wind gust lab (P4-005, GAME.md "Chapter 3 systems": Wind gusts). Page-side: the body of an async function. Rules (VERIFY.md
// autopilot): the rat is driven ONLY through window.__nezumi.debug.input (move, sprint, sneak); the script reads state, events,
// region('gusts') and region('masking'). Staging only: respawn at s_gust_deck / s_gust_wire, region('gusts', {seek}) moves the
// region clock to just before a gust (a seek, not a hold: the schedule runs on), debug cameras for stills.
// Region move_course: the gust station (a 0.5 m deck, a 3 m wire over the gap, one gust zone blowing north).
//   A  deck: a still rat (no sneak) through a whole gust: the warning starts 1.0 s (+-0.1) before the push (the region clock
//      at the gust:phase warning event and at the first step the rat is pushed); the push on the deck is 0.6 m/s (+-0.1)
//      north (positions quoted); noise masked to 0.5 at the rat in the push (region('masking').atRat, the noise ring's masked
//      factor), 1 in the warning.
//   B  wire, gallop: the rat gallops east along the wire into a push: thrown off (player:gust thrown, downwind, positions
//      quoted), lands on the hall floor north of the wire.
//   C  wire, sneak: the same run sneaking: holds the whole push (still on the wire, no throw), with a visible lean.
//   Stills: gust_lab_quiet, gust_lab_warning, gust_lab_gust (low over the gap from downwind: the laundry face on, the dust, the
//   rat on the deck), gust_lab_gust_rat (close on the rat in the push).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const REGION = 'move_course';
const r3 = (n) => Math.round(n * 1000) / 1000;
const fail = (reason, extra = {}) => ({ ok: false, reason: `${reason} | ${log.slice(-5).join(' / ')}`, log, ...extra });
const player = () => D.state().player;
const pos = () => player().pos;
const G = (a) => D.region('gusts', a || {});
const camYaw = () => D.region('cameraYaw');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = camYaw();
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
const stop = () => D.input('move', [0, 0]);
const clearInputs = () => {
  stop();
  D.input('sprint', false);
  D.input('sneak', false);
};
const why = () => {
  const g = G();
  return `rat ${JSON.stringify(pos().map(r3))} mode ${player().mode}, clock ${g.clock}, zone ${g.zones && g.zones[0] ? `${g.zones[0].phase} ${g.zones[0].level}` : 'none'}`;
};
const until = (what, fn, simSec = 20) => S.until(what, fn, simSec, { ctx: why });
const since = (t) => D.events().filter((e) => e.t > t);
const summary = {};
const shots = [];
const info = D.region('courseInfo');
const GS = info && info.numbers && info.numbers.GUST_STATION;

/** Steers along the wire (east) every frame for `sec` of sim, recording each step; stops early on `done`. */
async function wireRun(label, style) {
  clearInputs();
  await S.frames(2);
  D.respawn('s_gust_wire');
  await S.frames(12);
  if (player().mode !== 'balance') throw new Error(`${label}: not on the wire after the respawn (${player().mode})`);
  const t0 = S.clock().t;
  D.input(style, true);
  move(1, 0);
  // The push starts 0.6 s into the run (the gallop is up to speed by then; the warning is already running).
  G({ seek: 'gust', offset: -0.6 });
  const g0 = G();
  const pushAt = g0.zones[0].start;
  const rows = [];
  let thrownRow = null;
  let landed = null;
  for (let i = 0; i < 60 * 3.2; i++) {
    move(1, 0);
    await S.frames(1);
    const g = G();
    const p = player();
    const row = { clock: g.clock, rel: r3(g.clock - pushAt), pos: p.pos.map(r3), mode: p.mode, phase: g.zones[0].phase, level: g.zones[0].level, tip: g.atRat && g.atRat.balance ? g.atRat.balance.tip : null, lean: g.atRat && g.atRat.balance ? g.atRat.balance.lean : null, v: g.atRat && g.atRat.balance ? g.atRat.balance.v : null };
    rows.push(row);
    if (!thrownRow && p.mode !== 'balance') thrownRow = row;
    if (thrownRow && p.mode === 'ground' && p.grounded) {
      landed = row;
      break;
    }
    if (g.clock > pushAt + 2.2) break;
  }
  clearInputs();
  const ev = since(t0).filter((e) => e.type === 'player:gust').map((e) => ({ t: r3(e.t), ...e.data }));
  const leans = rows.filter((r) => r.phase === 'gust' && r.lean !== null).map((r) => r.lean);
  const res = { style, pushAt: r3(pushAt), steps: rows.length, thrown: ev[0] || null, thrownRow, landed, last: rows[rows.length - 1], maxLeanDeg: leans.length ? r3(Math.max(...leans.map(Math.abs))) : 0, maxTip: r3(Math.max(0, ...rows.map((r) => r.tip || 0))), vAtPush: (rows.find((r) => r.rel >= 0) || {}).v ?? null };
  note(`${label}: ${JSON.stringify(res)}`);
  return res;
}

const still = async (name, pose) => {
  D.setCamera(pose);
  await S.frames(6);
  await S.shot(name);
  shots.push(name);
};

try {
  if (D.state().region !== REGION) return fail(`region is ${D.state().region}, not ${REGION}`);
  if (!GS) return fail('no GUST_STATION numbers in courseInfo');
  await until('player on the ground', () => player() && player().grounded && player().mode === 'ground', 16);
  const g0 = G();
  if (!g0.zones || g0.zones.length !== 1 || g0.zones[0].id !== 'gust_station') return fail(`no gust_station zone: ${JSON.stringify(g0)}`);
  note(`zone ${JSON.stringify(g0.zones[0])}`);
  D.ui('setting', { path: 'access.subtitles', value: false });

  // ---- A. Deck: a still rat through a whole gust.
  clearInputs();
  D.respawn('s_gust_deck');
  await S.frames(20);
  // 1.5 s before the push: quiet, then the warning, then the push.
  const tA = S.clock().t;
  G({ seek: 'gust', offset: -1.5 });
  const pushStart = G().zones[0].start;
  const rows = [];
  let maskWarn = null;
  let maskGust = null;
  let ringGust = null;
  for (let i = 0; i < 60 * 4; i++) {
    await S.frames(1);
    const g = G();
    const p = player();
    rows.push({ t: S.clock().t, clock: g.clock, pos: p.pos.slice(), carry: g.atRat ? Math.hypot(g.atRat.carry[0], g.atRat.carry[1]) : 0, phase: g.zones[0].phase, level: g.zones[0].level, mask: g.atRat ? g.atRat.masking : null });
    if (g.zones[0].phase === 'warning' && g.clock > pushStart - 0.5 && maskWarn === null) maskWarn = D.region('masking').atRat;
    if (g.zones[0].phase === 'gust' && g.clock > pushStart + 1.0 && maskGust === null) {
      maskGust = D.region('masking').atRat;
      const ring = D.ui('state').hud.noiseRingWorld;
      ringGust = ring ? ring.masked ?? null : null;
    }
    if (g.clock > pushStart + 2.4) break;
  }
  const evA = since(tA).filter((e) => e.type === 'gust:phase' && e.data.zone === 'gust_station').map((e) => ({ t: r3(e.t), from: e.data.from, to: e.data.to, clock: e.data.clock }));
  const warnEv = evA.find((e) => e.to === 'warning');
  const gustEv = evA.find((e) => e.to === 'gust');
  const firstPushed = rows.find((r) => r.carry > 0.05);
  const lead = warnEv && firstPushed ? r3(firstPushed.clock - warnEv.clock) : null;
  // The push speed: the north drift from 0.3 s to 1.3 s into the push (past the ease in, before the deck's north edge).
  const at = (dt) => rows.find((r) => r.clock >= pushStart + dt);
  const a = at(0.3);
  const b = at(1.3);
  const push = a && b ? r3((b.pos[2] - a.pos[2]) / (b.clock - a.clock)) : null;
  const sideDrift = a && b ? r3(Math.abs(b.pos[0] - a.pos[0])) : null;
  const quietMove = rows.filter((r) => r.phase !== 'gust').reduce((m, r) => Math.max(m, r.carry), 0);
  summary.deck = { events: evA, warningClock: warnEv ? warnEv.clock : null, pushClock: r3(pushStart), firstPushedClock: firstPushed ? r3(firstPushed.clock) : null, warningLead: lead, push, sideDrift, from: a ? a.pos.map(r3) : null, to: b ? b.pos.map(r3) : null, maxCarryOutsidePush: r3(quietMove), maskWarn, maskGust, ringMaskedGust: ringGust, endY: r3(rows[rows.length - 1].pos[1]) };
  note(`deck ${JSON.stringify(summary.deck)}`);

  // ---- B and C. The wire: a gallop is thrown off, a sneak holds.
  summary.gallop = await wireRun('gallop', 'sprint');
  summary.sneak = await wireRun('sneak', 'sneak');

  // ---- Stills from rat height on the deck: quiet, the warning (0.5 s in), the push (1.0 s in). Held on one step each.
  clearInputs();
  D.respawn('s_gust_deck');
  await S.frames(20);
  D.hud(false);
  D.region('aiCones', { on: false });
  // Low over the gap from its north east (downwind), looking back south west: the laundry face on, the rat on the deck
  // (its drift north toward the lens), the dust running at the camera.
  const pose = { pos: [4.2, 0.62, 12.25], target: [3.3, 0.5, 10.9] };
  // Close on the rat on the deck in the push (the dust round it).
  const ratPose = { pos: [1.78, 0.62, 12.0], target: [2.25, 0.52, 11.45] };
  G({ seek: 'warning', offset: -0.6 });
  await S.frames(2);
  await still('gust_lab_quiet', pose);
  G({ seek: 'warning', offset: 0.5 });
  await S.frames(2);
  const viewWarn = G().view;
  await still('gust_lab_warning', pose);
  G({ seek: 'gust', offset: 1.0 });
  await S.frames(2);
  const viewGust = G().view;
  const boostGust = G().windBoost;
  await still('gust_lab_gust', pose);
  await still('gust_lab_gust_rat', ratPose);
  summary.views = { warning: viewWarn, gust: viewGust, windBoostGust: boostGust };
  D.hud(true);
  D.region('aiCones', { on: true });
  D.ui('setting', { path: 'access.subtitles', value: true });
  note(`views ${JSON.stringify(summary.views)}`);

  const problems = [];
  const d = summary.deck;
  if (!warnEv || !gustEv) problems.push(`gust:phase events missing: ${JSON.stringify(evA)}`);
  if (lead === null || Math.abs(lead - 1.0) > 0.1) problems.push(`the warning led the push by ${lead} s (want 1.0 +-0.1)`);
  if (push === null || Math.abs(push - 0.6) > 0.1) problems.push(`deck push ${push} m/s north (want 0.6 +-0.1)`);
  if (sideDrift === null || sideDrift > 0.05) problems.push(`deck drift sideways ${sideDrift} m`);
  if (d.maxCarryOutsidePush > 0.05) problems.push(`the rat was pushed outside the push (${d.maxCarryOutsidePush} m/s)`);
  if (d.maskGust !== 0.5) problems.push(`masking at the rat in the push ${d.maskGust} (want 0.5)`);
  if (d.maskWarn !== 1) problems.push(`masking at the rat in the warning ${d.maskWarn} (want 1)`);
  if (d.ringMaskedGust !== 0.5) problems.push(`the noise ring's masked factor in the push ${d.ringMaskedGust} (want 0.5)`);
  if (Math.abs(d.endY - 0.5) > 0.01) problems.push(`the rat left the deck top (y ${d.endY})`);
  const gl = summary.gallop;
  if (!gl.thrown) problems.push('the galloping rat was not thrown off the wire');
  else {
    if (gl.thrown.side !== -1) problems.push(`thrown to side ${gl.thrown.side}, not downwind (north, -1)`);
    if (!gl.thrownRow || gl.thrownRow.rel < 0 || gl.thrownRow.rel > 0.6) problems.push(`thrown ${gl.thrownRow ? gl.thrownRow.rel : '?'} s into the push (want within 0.6 s)`);
    if (!gl.landed || gl.landed.pos[1] > 0.05 || gl.landed.pos[2] <= GS.z) problems.push(`the thrown rat did not land on the floor north of the wire: ${JSON.stringify(gl.landed)}`);
  }
  const sn = summary.sneak;
  if (sn.thrown) problems.push(`the sneaking rat was thrown: ${JSON.stringify(sn.thrown)}`);
  if (sn.last.mode !== 'balance' || sn.last.rel < 2.0) problems.push(`the sneaking rat did not hold through the push: ${JSON.stringify(sn.last)}`);
  if (sn.maxLeanDeg < 10) problems.push(`no visible lean on the wire (${sn.maxLeanDeg} deg)`);
  if (!summary.views.warning || summary.views.warning.streaks < 5) problems.push(`few dust streaks in the warning: ${JSON.stringify(summary.views.warning)}`);
  if (!summary.views.gust || summary.views.gust.streaks < 20) problems.push(`few dust streaks in the push: ${JSON.stringify(summary.views.gust)}`);
  if (!(summary.views.windBoostGust > 0.8)) problems.push(`the laundry did not lean in the push (boost ${summary.views.windBoostGust})`);
  if (problems.length > 0) return fail(problems.join('; '), { summary, shots });
  return { ok: true, log, summary, shots };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e), { summary });
}
