// P2-160 Core 30: the story skips held back side jobs. Debug only to get there (reset the save, start M02, force its
// objectives done, skip Miso's talk); from the results screen on, the keyboard like a player.
// - The results after M02 on a fresh save offer "Next: Paper in a Capsule" (M04, not M03 Obaa Miso's Stove), enabled and
//   focused since M04 is built (P2-021); Back to den is one row down (shot core_next_results).
// - Back to den goes to the den hub; Ginko's card (staged open) names M04 too, Start is enabled (shot core_next_briefing).
// - A debug save adds M01 and the held back M03 as done: Mission select shows a Chapter 1 heading with "2 of 7" and only
//   the core rows M01 and M02, never M03 (shot core_next_select).
// - With M04 done (debug save), the next hub visit plays Obaa Miso's runner invite (den:event den_miso_runner, CH1_260)
//   once (shot core_next_miso_runner); the visit after that does not play it again.
// Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const den = () => D.ui('den');
const ms = () => D.mission('state');
const OBJECTIVES = ['m02_pipe', 'm02_shadow', 'm02_scraps', 'm02_lid', 'm02_hide', 'm02_last', 'm02_drop'];
const enterHub = async (what) => {
  await D.ui('den', { enter: true });
  await S.until(what, () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
};
try {
  D.mission('resetSave');
  await D.startMission('M02');
  await S.until('M02 running', () => ms().status === 'running', 20);
  await S.waitSim(0.5);
  for (const id of OBJECTIVES) {
    D.mission('complete', { id });
    await S.frames(2);
  }
  await S.until('the closing talk', () => ms().objective && ms().objective.id === 'm02_end', 10);
  for (let i = 0; i < 60 && ms().status !== 'complete'; i++) {
    D.mission('skipDialogue');
    // P7-190: the end talk is the outro cutscene now: skipped the same way (debug, setup only).
    if (D.ui('state').cutscene?.playing) D.ui('cutscene', { skip: true });
    await S.frames(3);
  }
  if (ms().status !== 'complete') return fail(`mission status ${ms().status}, objective ${ms().objective && ms().objective.id}`);
  const save0 = D.mission('save');
  if (save0.missions.M01 && save0.missions.M01.completed) return fail('the save was not fresh: M01 is done');
  if (!(save0.dishes || []).includes('cheese_rind_ramen')) return fail(`M02 did not teach Cheese Rind Ramen (moved from M03): dishes ${JSON.stringify(save0.dishes)}`);
  note(`save after M02: dishes ${JSON.stringify(save0.dishes)}, rank ${save0.rank}`);

  // ---- Results: Next names M04 (built, enabled), never M03.
  await S.until('the results screen', () => ui().screen === 'results', 6, { paused: true });
  await S.uiIdle('the results to draw in');
  const r = ui().results;
  note(`results rows ${JSON.stringify(r.items.map((it) => `${it.id} ${it.label}${it.tag ? ` [${it.tag}]` : ''}${it.disabled ? ' disabled' : ''}`))}, focus ${r.focus}`);
  const next = r.items.find((it) => it.id === 'next');
  if (!next || next.label !== 'Next: Paper in a Capsule') return fail(`results Next is not M04: ${JSON.stringify(next)}`);
  if (next.disabled || next.tag) return fail(`results Next on the built M04 should be enabled: ${JSON.stringify(next)}`);
  if (r.items.some((it) => /Stove|Fifty Yen|Two Drops/.test(it.label))) return fail('the results name a held back mission');
  if (r.focus !== 'next') return fail(`Next is not focused: ${r.focus}`);
  await window.__shot('core_next_results');

  // ---- Back to den (rows by id): the den hub; Ginko's card names M04 as well.
  for (let i = 0; i < 6 && ui().results.focus !== 'den'; i++) await S.key('ArrowDown');
  if (ui().results.focus !== 'den') return fail(`could not focus Back to den: ${ui().results.focus}`);
  await S.key('Enter');
  await S.until('the den hub', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  const b = den().next;
  note(`den next ${b.id} "${b.title}" built ${b.built}`);
  if (b.id !== 'M04') return fail(`Ginko's next job is ${b.id}, expected M04`);
  D.ui('den', { card: true });
  await S.until('the briefing card', () => den().card.visible, 3, { paused: true });
  await S.uiIdle('the card to draw in');
  const card = den().card;
  note(`card ${card.title}: ${JSON.stringify(card.items)}`);
  if (card.title !== 'Paper in a Capsule') return fail(`card title ${card.title}`);
  const start = card.items.find((it) => it.id === 'start');
  if (!start || start.tag === 'Coming soon' || start.disabled) return fail(`Start on the built M04 should be enabled: ${JSON.stringify(start)}`);
  await window.__shot('core_next_briefing');

  // ---- Mission select: core rows per chapter only (a debug save adds M01 and the held back M03).
  await S.key('Escape');
  await S.until('the card to close', () => !den().card.visible, 3, { paused: true });
  D.ui('den', { save: { completed: ['M01', 'M03'] } });
  D.ui('den', { card: true });
  await S.until('the briefing card again', () => den().card.visible, 3, { paused: true });
  await S.uiIdle('the card to draw in');
  if (den().card.focus !== 'select') await S.key('ArrowDown');
  if (den().card.focus !== 'select') return fail(`focus ${den().card.focus}, expected select`);
  const selTag = den().card.items.find((it) => it.id === 'select').tag;
  if (selTag !== '2 done') return fail(`Mission select tag ${selTag}, expected 2 done (M03 is a side job)`);
  await S.key('Enter');
  await S.until('the mission select page', () => den().card.page === 'mission_select', 2, { paused: true });
  await S.uiIdle('the page to draw in');
  const items = den().card.items;
  note(`mission select: ${JSON.stringify(items)}`);
  const heading = items.find((it) => it.kind === 'heading');
  if (!heading || heading.id !== 'chapter_1' || !/Chapter 1/.test(heading.label) || !/2 of 7/.test(heading.label)) return fail(`chapter heading ${JSON.stringify(heading)}`);
  const rows = items.filter((it) => it.id.startsWith('replay_')).map((it) => it.id);
  if (JSON.stringify(rows) !== '["replay_M01","replay_M02"]') return fail(`mission select rows ${JSON.stringify(rows)}`);
  if (den().select.length !== 1 || den().select[0].total !== 7) return fail(`select chapters ${JSON.stringify(den().select)}`);
  await window.__shot('core_next_select');
  await S.key('Escape');
  await S.key('Escape');
  await S.until('the card to close', () => !den().card.visible, 3, { paused: true });

  // ---- M04 done: the next hub visit plays Obaa Miso's runner invite once.
  D.ui('den', { save: { completed: ['M04'] } });
  if (den().storyEvents.seen.length) return fail(`events already seen: ${JSON.stringify(den().storyEvents)}`);
  const t0 = S.clock().t;
  await enterHub('the den hub after M04');
  await S.until("Obaa Miso's runner line", () => D.events().some((e) => e.type === 'dialogue:line' && e.t >= t0 && e.data && e.data.line === 'CH1_260'), 6);
  const ev = D.events().filter((e) => e.t >= t0 && e.type === 'den:event').map((e) => e.data.type);
  note(`den events ${JSON.stringify(ev)}, story ${JSON.stringify(den().storyEvents)}`);
  if (JSON.stringify(ev) !== '["den_miso_runner"]') return fail(`den:event ${JSON.stringify(ev)}`);
  if (!D.mission('save').eventsSeen.includes('den_miso_runner')) return fail('the save does not mark den_miso_runner seen');
  await S.waitSim(0.8);
  if (!document.querySelector('.subtitle-box') || document.querySelector('.subtitle-box').hidden) return fail('no subtitle for the runner line');
  await S.shot('core_next_miso_runner');
  await S.until('the line to end', () => D.events().some((e) => e.type === 'dialogue:end' && e.t >= t0 && e.data && e.data.id === 'CH1_den_miso_runner'), 10);
  const t1 = S.clock().t;
  await enterHub('the den hub again');
  await S.waitSim(3);
  const again = D.events().filter((e) => e.t >= t1 && (e.type === 'den:event' || (e.type === 'dialogue:line' && e.data && e.data.line === 'CH1_260')));
  if (again.length) return fail(`the runner line played again: ${JSON.stringify(again)}`);
  note('second visit: no runner line');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
