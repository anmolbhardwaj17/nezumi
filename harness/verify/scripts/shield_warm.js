// P5-070: the shield's floor arc is compiled with a plain region load, not on the first guard-up. Page side, run right
// after a plain loadRegion (no connector swap). The warm up draws the scene and skips hidden meshes, so the hidden arc is
// compiled by mesh (`player.warmParts`). Checks:
//   1. before any guard-up the arc's materials already have a program (debug.region('programUsers') lists shield_arc);
//   2. the first guard-up makes no new program (three's program list, by id, before and after).
// With a post stack the arc shares the throw marker's program, so check 2 alone passes there anyway; on Low (scenario
// shield_warm_low) the arc has its own program (it is not tone mapped, the marker is) and check 2 is the real test.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const progs = () => D.region('programsRaw') || [];
const arcPrograms = () => progs().filter((q) => (D.region('programUsers', { id: q.id }) || []).some((u) => u.includes('shield_arc')));
const shield = () => (D.region('gadget', {}) || {}).shield || {};
try {
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  D.input('block', false);
  log.push(`quality ${JSON.stringify(D.ui('state').settings?.graphics?.quality ?? null)}`);
  const warmed = arcPrograms().map((q) => `#${q.id}`);
  log.push(`arc programs at load (before any guard-up): ${warmed.join(' ') || 'none'}`);
  if (warmed.length === 0) return fail('the hidden shield arc was not compiled with the region load (no program on its materials)');
  const slot = D.region('gadget', { owned: ['thread_line', 'bottlecap_shield'], equipped: 'bottlecap_shield' });
  if (!slot || !slot.shield || !slot.shield.equipped) return fail(`the shield is not in the slot: ${JSON.stringify(slot)}`);
  // The cap goes on the foreleg now: its first frames draw before the mark.
  await S.waitSim(0.5);
  const before = Math.max(0, ...progs().map((q) => q.id));
  const n0 = progs().length;
  D.input('block', true);
  await S.until('the guard up with its floor arc', () => shield().up === true && shield().gear && shield().gear.arc === true, 3);
  await S.waitSim(0.4);
  D.input('block', false);
  await S.until('the guard down', () => shield().up === false, 3);
  await S.waitSim(0.3);
  const fresh = progs().filter((q) => q.id > before);
  const users = fresh.map((q) => `#${q.id} ${q.name} used by ${(D.region('programUsers', { id: q.id }) || []).slice(0, 3).join(', ') || 'no scene object'}`);
  log.push(`programs ${n0} -> ${progs().length}; made at the first guard-up: ${fresh.length}${users.length ? ` (${users.join('; ')})` : ''}`);
  if (fresh.length > 0) return fail(`the first guard-up made ${fresh.length} programs: ${users.join('; ')}`);
  // A later script step (shield_lab.js) quotes these lines: the report keeps the last step's log.
  window.__shieldWarmLog = log.slice();
  return { ok: true, log, metrics: { arcPrograms: warmed.length, madeAtFirstGuard: fresh.length } };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
