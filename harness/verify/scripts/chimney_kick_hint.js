// P5-078: a player who only hops on the floor of a chimney (no second press in the air) gets a one-time hint after about
// 3 s: "Press {jump} again while in the air" on the tracker's hint line (event `player:hint`, then `hud:hint` from main.ts,
// once per save: `eventsSeen` `hint:wall_kick_chain`). More hops never bring it back. Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const evs = (type, t0) => D.events().filter((e) => e.type === type && e.t >= t0 - 1e-6);
/** Hops straight up for `sec` of sim: one clean press per hop, on the floor only. */
async function hop(sec) {
  const end = D.clock().t + sec;
  while (D.clock().t < end) {
    await S.until('the rat on the floor', () => D.state().player.grounded === true && D.state().player.mode === 'ground', 3);
    await S.press('jump', 2);
    await S.until('the hop to leave the floor', () => D.state().player.mode === 'air', 1);
  }
}
try {
  const seen0 = D.mission('save').eventsSeen ?? [];
  if (seen0.includes('hint:wall_kick_chain')) return fail('the save already has hint:wall_kick_chain before the test');
  if (!D.respawn('s_chimney')) return fail('no anchor s_chimney');
  await S.waitSim(0.6);
  const t0 = D.clock().t;
  // Hops in the middle of the chimney, no stick: the hint is due about 3 s after the first one.
  await hop(4.2);
  await S.until('the hint on the HUD', () => (D.ui('state').hud.hint ?? '').includes('again while in the air'), 2);
  const hint = evs('player:hint', t0);
  const shown = evs('hud:hint', t0);
  const first = evs('player:mode', t0).find((e) => e.data.reason === 'jump');
  note(`player:hint ${JSON.stringify(hint.map((e) => ({ t: +(e.t - t0).toFixed(2), ...e.data })))}`);
  note(`hud:hint ${JSON.stringify(shown.map((e) => ({ t: +(e.t - t0).toFixed(2), ...e.data })))}`);
  note(`HUD hint line: ${JSON.stringify(D.ui('state').hud.hint)}`);
  if (hint.length !== 1 || hint[0].data.id !== 'wall_kick_chain') return fail(`player:hint events ${hint.length}`);
  if (shown.length !== 1 || shown[0].data.text !== 'Press {jump} again while in the air') return fail(`hud:hint events ${shown.length}`);
  const after = hint[0].t - (first ? first.t : t0);
  note(`hint ${after.toFixed(2)} s after the first jump`);
  if (after < 2.9 || after > 4.2) return fail(`hint came ${after.toFixed(2)} s after the first jump (want about 3 s)`);
  await S.shot('chimney_kick_hint');
  const seen = D.mission('save').eventsSeen ?? [];
  note(`save eventsSeen has hint:wall_kick_chain: ${seen.includes('hint:wall_kick_chain')}`);
  if (!seen.includes('hint:wall_kick_chain')) return fail('the save does not keep the hint as seen');
  // More hops (past the hint's 7 s on screen): no second hint, no kick.
  await hop(8);
  // Only events after the first hint count (the event log is a ring).
  const tH = hint[0].t + 1e-3;
  const hint2 = evs('player:hint', tH);
  const shown2 = evs('hud:hint', tH);
  const kicks = evs('player:mode', t0).filter((e) => e.data.reason === 'wall_kick');
  const hops = evs('player:mode', t0).filter((e) => e.data.reason === 'jump').length;
  note(`after ${hops} hops: player:hint ${hint2.length}, hud:hint ${shown2.length}, kicks ${kicks.length}, HUD hint ${JSON.stringify(D.ui('state').hud.hint)}`);
  if (hint2.length !== 0 || shown2.length !== 0) return fail(`the hint came again (${hint2.length} player:hint, ${shown2.length} hud:hint)`);
  if (kicks.length > 0) return fail('a hop kicked off a wall');
  if ((D.ui('state').hud.hint ?? '').includes('again while in the air')) return fail('the hint is still up after its 7 s');
  return { ok: true, log, summary: { hintAfter: +after.toFixed(2), hops, event: hint[0].data } };
} catch (e) {
  return { ok: false, reason: String((e && e.message) || e), log };
}
