// P7-178 M22: the first crow dive is a taught one (Anmol 2026-11-10: "crows coming, I don't understand that, it can be
// cleaner"). Page-side: the body of an async function (lockstep). Rules (VERIFY.md autopilot): M22 starts fresh at the
// ladder; the rat is moved ONLY through window.__nezumi.debug.input (here: one dodge press); the script reads state, events,
// the HUD and region('crows').
// Steps:
//   1 the first crow to lock on is taught (mission:event crow_teach): its lock is held longer than CROW.lock, every other
//     crow drops its lock and waits, the camera looks up at it (the crow on screen, high in the frame; shot
//     m22_teach_look), the hint line says "A crow is diving: run under cover or press X just before it lands", the HUD shows
//     one crow eye and no two of the marker, the eye and the cover tags overlap
//   2 the look follows the crow into the start of its stoop, then lets go: by 0.5 of the dive the camera is back on the rat
//     and the grown shadow (one crow eye, alert, no stacked markers; shot m22_teach_shadow); no other crow locks or dives
//      P7-437: every frame of the stoop, from its start to the miss, the crow and the rat's drawn box are in the frame
//   3 a dodge pressed then (input only) makes it miss: ai:crow miss dodge,
//     mission:event crow_dodged, no pip lost (shot m22_teach_dodged)
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason: `${reason} | ${log.slice(-6).join(' / ')}`, log });
const player = () => D.state().player;
const r2 = (n) => Math.round(n * 100) / 100;
const crows = () => (D.region('crows').crows || []).filter((c) => !c.npc);
const why = () => `rat ${JSON.stringify(player().pos.map(r2))} pips ${player().health.pips}; ${crows().map((c) => `${c.id} ${c.mode} lock ${c.lockT}/${c.lockNeed} cd ${c.cooldown} u ${c.diveU}`).join(', ')}`;
const until = (what, fn, sec = 20) => S.until(what, fn, sec, { ctx: why });
const evAfter = (t, fn) => D.events().filter((e) => e.t > t && fn(e));
const mEvent = (type) => (e) => e.type === 'mission:event' && e.data && e.data.type === type;
const hud = () => D.ui('state').hud;
const crowEyes = () => (hud().eyes || []).filter((e) => e.source === 'crow' && e.shown);
/** Pairs of the marker, the eyes and the cover tags whose boxes overlap (the brief: no stacked markers). */
const stacked = () => {
  const items = (D.ui('hudOverlap').items || []).filter((i) => i.name === 'marker' || i.name.startsWith('eye:') || i.name.startsWith('cover:'));
  const out = [];
  for (let i = 0; i < items.length; i++)
    for (let j = i + 1; j < items.length; j++) {
      const a = items[i].rect;
      const b = items[j].rect;
      if (a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]) out.push(`${items[i].name} x ${items[j].name}`);
    }
  return out;
};
const onScreen = (p) => D.region('screenOf', { points: [p] }).pts[0];

try {
  await D.startMission('M22');
  await until('M22 running at the ladder', () => D.mission('state').status === 'running' && D.state().region === 'rooftops' && player() && player().grounded, 40);
  const t0 = S.clock().t;
  // One taught dive a run: every event of this page's run counts.
  const tEv = -1;

  // 1: the taught lock.
  await until('the taught dive (crow_teach), after Ginko\'s briefing (P7-207)', () => evAfter(tEv, mEvent('crow_teach')).length > 0, 45);
  const teachEv = evAfter(tEv, mEvent('crow_teach'))[0];
  const id = teachEv.data.data ? teachEv.data.data.by : null;
  note(`teach ${JSON.stringify(teachEv.data)} at ${(S.clock().t - t0).toFixed(2)}s`);
  const tutor = () => crows().find((c) => c.id === id);
  if (!tutor()) return fail(`no crow ${id} for the taught dive`);
  const tuning = D.region('crows').tuning;
  if (!(tutor().lockNeed > tuning.lock + 1)) return fail(`the taught lock is not held: lockNeed ${tutor().lockNeed}, CROW.lock ${tuning.lock}`);
  const others = () => crows().filter((c) => c.id !== id);
  for (const c of others()) if (c.mode === 'lock' || c.mode === 'dive' || (c.mode === 'circle' && c.cooldown < 4)) return fail(`crow ${c.id} not held off: ${c.mode} cd ${c.cooldown}`);
  await S.waitSim(1.2);
  const look = D.region('crows').teach;
  if (!look || look.id !== id) return fail(`no look up at the crow: ${JSON.stringify(look)}`);
  const cam = D.region('cameraInfo');
  const crowScr = onScreen(tutor().pos);
  note(`look ${JSON.stringify(look)} crow on screen ${JSON.stringify(crowScr)}`);
  if (!crowScr.on) return fail(`the crow is not on screen in the look up: ${JSON.stringify(crowScr)}`);
  if (crowScr.y > D.region('screenOf', { points: [[0, 0, 0]] }).h * 0.55) return fail(`the crow is low in the frame (not a look up): ${JSON.stringify(crowScr)}`);
  const tr = hud().tracker;
  note(`tracker ${JSON.stringify(tr)} cam ${JSON.stringify(cam && cam.pitch)}`);
  if (!tr || !tr.hint || !/A crow is diving: run under cover or press .+ just before it lands/.test(tr.hint)) return fail(`the hint line is not the taught line: ${JSON.stringify(tr)}`);
  if (crowEyes().length !== 1) return fail(`want one crow eye in the lock, got ${JSON.stringify(crowEyes())}`);
  const st1 = stacked();
  if (st1.length) return fail(`markers overlap in the look up: ${st1.join(', ')}`);
  await S.shot('m22_teach_look');

  // 2: the dive: the look follows the crow into the start of its stoop, then lets go: the view is back on the rat and the
  // growing shadow before the aim is fixed.
  await until('the taught dive starts', () => tutor() && tutor().mode === 'dive', 4);
  const lockLen = S.clock().t - t0;
  note(`dive at ${lockLen.toFixed(2)}s`);
  // P7-437: every frame of the stoop the crow (its centre) and the rat's drawn box are in the frame.
  const offFrames = [];
  let swoopFrames = 0;
  const swoopCheck = () => {
    const c = tutor();
    if (!c || c.mode !== 'dive') return;
    swoopFrames++;
    const sc = onScreen(c.pos);
    const box = D.region('ratBox');
    const ratOk = box && box.visible && box.x0 >= 0 && box.y0 >= 0 && box.x1 <= box.w && box.y1 <= box.h;
    if (!sc.on || !ratOk) offFrames.push(`u ${c.diveU} crow ${JSON.stringify(sc)} rat ${ratOk ? 'on' : JSON.stringify(box)}`);
  };
  {
    const t0d = S.clock().t;
    while (!(tutor() && tutor().mode === 'dive' && tutor().diveU >= 0.5)) {
      if (S.clock().t - t0d > 2) return fail('the shadow did not grow to 0.5 of the dive within 2 s');
      swoopCheck();
      await S.frames(1);
    }
  }
  if (D.region('crows').teach) return fail(`the look up still runs late in the dive: ${JSON.stringify(D.region('crows').teach)}`);
  const sh = tutor().shadow;
  const ratScr = onScreen(player().pos);
  const shScr = onScreen(sh.pos);
  note(`shadow ${JSON.stringify(sh)} rat ${JSON.stringify(ratScr)} shadow at ${JSON.stringify(shScr)}`);
  if (!sh.visible || !ratScr.on || !shScr.on) return fail(`rat or shadow off screen in the dive: rat ${JSON.stringify(ratScr)} shadow ${JSON.stringify(shScr)}`);
  const eyes = crowEyes();
  if (eyes.length !== 1 || eyes[0].kind !== 'alert') return fail(`want one alert crow eye in the dive, got ${JSON.stringify(eyes)}`);
  const st2 = stacked();
  if (st2.length) return fail(`markers overlap in the dive: ${st2.join(', ')}`);
  for (const c of others()) if (c.mode === 'lock' || c.mode === 'dive') return fail(`crow ${c.id} ${c.mode} in the taught dive`);
  // 3: a late dodge (input only) makes it miss.
  await S.shot('m22_teach_shadow');
  const pips0 = player().health.pips;
  await S.press('dodge');
  {
    const t0m = S.clock().t;
    while (evAfter(tEv, (e) => e.type === 'ai:crow' && e.data.id === id && (e.data.phase === 'miss' || e.data.phase === 'hit')).length === 0) {
      if (S.clock().t - t0m > 3) return fail('no miss or hit within 3 s of the dodge');
      swoopCheck();
      await S.frames(1);
    }
  }
  note(`swoop frames ${swoopFrames}, off ${offFrames.length}`);
  if (swoopFrames < 20) return fail(`too few stoop frames sampled: ${swoopFrames}`);
  if (offFrames.length) return fail(`${offFrames.length} of ${swoopFrames} stoop frames with the crow or the rat off the frame: ${offFrames.slice(0, 4).join(' | ')}`);
  const end = evAfter(tEv, (e) => e.type === 'ai:crow' && e.data.id === id && (e.data.phase === 'miss' || e.data.phase === 'hit'))[0];
  if (end.data.phase !== 'miss' || end.data.why !== 'dodge') return fail(`the taught dive did not miss on the dodge: ${JSON.stringify(end.data)}`);
  await until('crow_dodged', () => evAfter(tEv, mEvent('crow_dodged')).length > 0, 2);
  await S.waitSim(0.5);
  if (player().health.pips !== pips0) return fail(`a pip lost on a dodged dive: ${pips0} to ${player().health.pips}`);
  const after = onScreen(player().pos);
  if (!after.on) return fail(`the rat is off screen after the dodge: ${JSON.stringify(after)}`);
  await S.shot('m22_teach_dodged');
  return { ok: true, log, note: `taught by ${id}: dive ${lockLen.toFixed(2)} s after the lock, one eye, no stacked markers, dodged` };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
