// move_presets (P2-101, TECH.md "Movement presets"). Page side. The scenario opens the page with `move=balanced` (option
// `query`): the page starts on Balanced. Then region('movePreset') switches presets, sets and reads values (setup for
// scripts, like a respawn), refuses unknown names and keys, and every switch shows in state().player.movePreset.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const preset = () => D.state().player && D.state().player.movePreset;
try {
  await S.until('the player on move_course', () => D.state().player && D.state().player.grounded, 10);
  const r0 = D.region('movePreset');
  log.push(`start ${JSON.stringify(r0)} state ${preset()}`);
  if (preset() !== 'balanced' || r0.name !== 'balanced') return fail(`URL move=balanced should start Balanced, got state ${preset()}, region ${r0.name}`);
  const def = r0.default;
  const w = D.region('movePreset', { name: 'weighty' });
  if (w.name !== 'weighty' || preset() !== 'weighty') return fail(`region movePreset weighty gave ${w.name}, state ${preset()}`);
  const got = D.region('movePreset', { get: true });
  if (!got.values || got.values['turn.sprint'] !== 180 || got.values['ground.facing'] !== 1) return fail(`Weighty values wrong: ${JSON.stringify(got.values)}`);
  const set = D.region('movePreset', { set: { 'ground.t90Walk': 0.3, 'ground.nope': 1 } });
  if (!set.edited || !(set.rejected || []).includes('ground.nope')) return fail(`set should edit and reject the unknown key: ${JSON.stringify(set)}`);
  if (D.region('movePreset', { get: true }).values['ground.t90Walk'] !== 0.3) return fail('the edit did not land');
  const bad = D.region('movePreset', { name: 'floaty' });
  if (!bad.error || preset() !== 'weighty') return fail(`an unknown preset should be refused: ${JSON.stringify(bad)}`);
  // Picking a preset again drops the edits.
  const again = D.region('movePreset', { name: 'weighty', get: true });
  if (again.edited || again.values['ground.t90Walk'] !== 0.35) return fail(`picking Weighty again should reset it: ${JSON.stringify(again)}`);
  D.region('movePreset', { name: 'snappy' });
  if (preset() !== 'snappy') return fail(`snappy: state ${preset()}`);
  D.region('movePreset', { name: def });
  log.push(`back on the default ${def}`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
