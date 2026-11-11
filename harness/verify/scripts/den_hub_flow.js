// P2-026 part 1: debug complete M01 on a fresh save, then input only from the results screen: "Back to den" is offered
// (Next: Kitchen After Close stays focused, P2-110) and Enter on it loads the den hub (night, clear) with Ginko, Obaa Miso
// and Tetsu at their spots, the rank corner and no mission running. The scenario then reloads the page (part 2 is
// den_hub_continue.js). Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const den = () => D.ui('den');
const ms = () => D.mission('state');
const OBJECTIVES = ['m01_move', 'm01_climb', 'm01_squeeze', 'm01_pipe', 'm01_pups'];
try {
  D.mission('resetSave');
  await D.startMission('M01');
  await S.until('M01 running', () => ms().status === 'running', 20);
  await S.waitSim(0.5);
  for (const id of OBJECTIVES) {
    D.mission('complete', { id });
    await S.frames(2);
  }
  await S.until('the finale', () => ms().objective && ms().objective.id === 'm01_end', 10);
  for (let i = 0; i < 60 && ms().status !== 'complete'; i++) {
    D.mission('skipDialogue');
    // P7-190: the end talk is the outro cutscene now: skipped the same way (debug, setup only).
    if (D.ui('state').cutscene?.playing) D.ui('cutscene', { skip: true });
    await S.frames(3);
  }
  if (ms().status !== 'complete') return fail(`M01 status ${ms().status}`);
  await S.until('the results screen', () => ui().screen === 'results', 6, { paused: true });
  await S.uiIdle('the results to draw in');
  const r = ui().results;
  const ids = r.items.map((it) => it.id);
  note(`results rows ${JSON.stringify(r.items.map((it) => it.label))}, focus ${r.focus}`);
  if (!ids.includes('den')) return fail(`no Back to den row: ${ids}`);
  if (r.items.find((it) => it.id === 'den').label !== 'Back to den') return fail('the den row is not labelled Back to den');
  if (r.focus !== 'next') return fail(`Next should stay focused after M01 (P2-110), got ${r.focus}`);
  // Input only from here: down to Back to den, Enter.
  for (let i = 0; i < 6 && ui().results.focus !== 'den'; i++) await S.key('ArrowDown');
  if (ui().results.focus !== 'den') return fail(`could not focus Back to den: ${ui().results.focus}`);
  await S.key('Enter');
  await S.until('the den hub', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  const h = den();
  const st = D.state();
  note(`hub: region ${st.region}, mission ${st.mission}, clan ${h.clan.map((c) => c.id)}, rank ${h.rank.title}, cheese ${h.cheese}, next ${h.next.id}`);
  if (st.region !== 'den') return fail(`region ${st.region}`);
  if (ms().status === 'running') return fail('a mission is still running in the hub');
  note(`variant ${JSON.stringify(h.variant)}`);
  if (!h.variant || h.variant.time !== 'night' || h.variant.weather !== 'clear') return fail(`the hub look is not night, clear: ${JSON.stringify(h.variant)}`);
  if (h.clan.map((c) => c.id).join() !== 'ginko,miso,tetsu') return fail(`clan ${JSON.stringify(h.clan)}`);
  if (h.rank.title !== 'Pup') return fail(`rank ${h.rank.title}`);
  if (h.next.id !== 'M02') return fail(`next job ${h.next.id}`);
  if (JSON.stringify(h.finished) !== '["M01"]') return fail(`finished ${JSON.stringify(h.finished)}`);
  await S.waitSim(0.3);
  const c = den().corner;
  note(`corner ${JSON.stringify(c)}`);
  if (!c.visible || c.rank !== 'Pup' || c.cheese !== h.cheese) return fail(`den corner ${JSON.stringify(c)}`);
  const spawn = D.region('anchorPos', { name: 'hub_spawn' });
  const p = D.state().player.pos;
  if (Math.hypot(p[0] - spawn[0], p[2] - spawn[2]) > 0.1) return fail(`Haru is not at hub_spawn: ${p}`);
  if (!ui().hud.marker) return fail('no marker toward Ginko');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
