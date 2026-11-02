// P5-068: an old (version 1) key bindings file is upgraded at boot. The scenario stored, before a reload, the file the
// old game wrote for a player who put Interact on V while squeak was still Q: P5-012 gave Q to Block and moved squeak to V,
// so V is taken and squeak keeps no key. After the reload: the stored file is version 2, Interact keeps V, Block has Q,
// the Squeak row shows None (its pad B stays), no key is on two verbs, and the Key bindings page shows the notice (shot
// ui_bindings_migrate_notice), taken from storage so it never comes back after a reload; it stays up this visit until the
// player picks Squeak a key (K).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const key = S.key;
const ui = () => D.ui('state');
const focusId = () => (ui().pause || {}).focus;
const page = () => (ui().pause || {}).page;
const item = (id) => (ui().pause || { items: [] }).items.find((i) => i.id === id);
const moveTo = async (id) => {
  for (let i = 0; i < 14 && focusId() !== id; i++) await key('ArrowDown');
  return focusId() === id;
};
const openBindings = async () => {
  await key('Escape');
  if (ui().screen !== 'pause') throw new Error(`Escape did not open pause: ${ui().screen}`);
  for (const [row, want] of [['settings', 'settings'], ['controls', 'settings_controls'], ['bindings', 'settings_bindings']]) {
    if (!(await moveTo(row))) throw new Error(`could not focus ${row}`);
    await key('Enter');
    if (page() !== want) throw new Error(`expected ${want}, got ${page()}`);
  }
};
const closeAll = async () => {
  for (let i = 0; i < 6 && ui().screen === 'pause'; i++) await key('Escape');
};
try {
  const stored = JSON.parse(localStorage.getItem('nezumi.bindings') || '{}');
  log.push(`stored after boot: ${JSON.stringify(stored)}`);
  // P5-072: version 3 (the 2 to 3 step parts the gadget button from block); P5-023: version 4 (Ginko's commands); a version 1
  // file runs every step.
  if (stored.v !== 4) return fail(`the bindings file was not upgraded: ${JSON.stringify(stored)}`);
  if (!localStorage.getItem('nezumi.bindings.notice')) return fail('no notice waiting for the Key bindings page');
  await D.loadRegion('den', { time: 'night', weather: 'clear' });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  await S.waitSim(0.3);

  await openBindings();
  const note = String(ui().pause.footnote || '');
  const rows = Object.fromEntries((ui().pause.items || []).filter((i) => String(i.id).startsWith('bind_') && i.id !== 'bind_reset').map((i) => [i.id.slice(5), i.key]));
  log.push(`footnote: ${note}`);
  log.push(`keys: ${JSON.stringify(rows)}`);
  if (!/Squeak has no key/.test(note)) return fail(`the notice is not on the page: "${note}"`);
  if (rows.interact !== 'V' || rows.block !== 'Q' || rows.squeak !== 'None') return fail(`rows after the upgrade: ${JSON.stringify(rows)}`);
  if (item('bind_squeak').pad !== 'B') return fail(`squeak lost its pad button: ${JSON.stringify(item('bind_squeak'))}`);
  const pads = (ui().pause.items || []).filter((i) => String(i.id).startsWith('bind_') && i.id !== 'bind_reset' && i.pad && i.pad !== 'None').map((i) => [i.id.slice(5), i.pad]);
  const padTwice = pads.filter(([a, k]) => pads.some(([b, k2]) => b !== a && k2 === k));
  if (padTwice.length) return fail(`a pad button on two verbs: ${JSON.stringify(padTwice)}`);
  const keys = Object.entries(rows).filter(([, k]) => k !== 'None');
  const twice = keys.filter(([a, k]) => keys.some(([b, k2]) => b !== a && k2 === k));
  if (twice.length) return fail(`a key on two verbs: ${JSON.stringify(twice)}`);
  if (localStorage.getItem('nezumi.bindings.notice')) return fail('the notice was not used up');
  await S.uiIdle('the bindings page to settle');
  await window.__shot('ui_bindings_migrate_notice');
  await closeAll();

  // The notice stays on the page this visit until the player picks a key (it is gone from storage, so a reload never
  // shows it again). Squeak takes K: the row shows K, the footnote says so.
  await openBindings();
  if (!/Squeak has no key/.test(String(ui().pause.footnote || ''))) return fail('the notice left before a key was picked');
  if (!(await moveTo('bind_squeak'))) return fail('could not focus the Squeak row');
  await key('Enter');
  if (!ui().pause.capturing) return fail('the Squeak rebind did not start');
  await key('KeyK');
  await S.frames(2);
  const after = String(ui().pause.footnote || '');
  log.push(`after the rebind: squeak ${item('bind_squeak').key}, footnote ${after}`);
  if (item('bind_squeak').key !== 'K') return fail(`squeak key is ${item('bind_squeak').key}, expected K`);
  if (/Squeak has no key/.test(after)) return fail('the notice is still up after the rebind');
  await closeAll();
  return { ok: true, log, summary: { stored, rows, note } };
} catch (e) {
  return fail(String((e && e.stack) || e));
}
