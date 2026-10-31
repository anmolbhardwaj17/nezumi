// P5-067: the HUD gadget chip shows the gadget in the player's slot, not only the save's. The save owns the Thread-Line
// and the bottle-cap shield with the Thread-Line equipped; the debug mission SHIELDLAB (combat_lab) lends the shield the
// way M33, M38 and M40 force it. While it runs: the player's slot holds the shield, the save still the Thread-Line, and
// the chip reads "Bottle-cap Shield" with block's key (Q), not the gadget button (shot hud_lent_gadget_shield). After the
// mission (abandon, then a plain combat_lab load) the chip is the save's Thread-Line again with the gadget key G (shot
// hud_lent_gadget_after).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const ms = () => D.mission('state');
const chipNow = () => ({ text: ui().hud.gadget, chip: ui().hud.gadgetChip, els: document.querySelectorAll('.hud-gadget-chip').length });
try {
  D.ui('den', { save: { gadgets: { owned: ['thread_line', 'bottlecap_shield'], equipped: 'thread_line' } } });
  await D.startMission('SHIELDLAB');
  await S.until('SHIELDLAB running in combat_lab', () => ms().status === 'running' && D.state().region === 'combat_lab' && !ui().loading.visible, 20, { paused: true, wallMs: 40000 });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  await S.waitSim(0.6);
  const lo = D.region('playerLoadout');
  const c = chipNow();
  note(`in the mission: loadout ${JSON.stringify(lo)}; chip ${JSON.stringify(c)}`);
  if (lo.gadget !== 'bottlecap_shield') return fail(`the mission did not lend the shield: slot ${lo.gadget}`);
  if (!lo.save || lo.save.gadget !== 'thread_line') return fail(`the save slot changed: ${JSON.stringify(lo.save)}`);
  if (!c.chip || c.chip.id !== 'bottlecap_shield' || !/Bottle-cap Shield/.test(c.text || '') || c.els !== 1) return fail(`the chip is not the lent shield: ${JSON.stringify(c)}`);
  if (c.chip.glyph !== 'Q') return fail(`the shield chip shows ${c.chip.glyph}, not block's Q`);
  const shield = D.state().player.shield;
  if (!shield || !shield.equipped) return fail(`the player has no shield: ${JSON.stringify(shield)}`);
  await S.frames(3);
  await window.__shot('hud_lent_gadget_shield');

  D.mission('abandon');
  await D.loadRegion('combat_lab', { time: 'night', weather: 'clear' });
  await S.until('combat_lab with no mission', () => D.state().region === 'combat_lab' && !D.state().mission && D.state().player && D.state().player.grounded, 10, { paused: true, wallMs: 30000 });
  await S.waitSim(0.6);
  const after = { loadout: D.region('playerLoadout'), ...chipNow() };
  note(`after: ${JSON.stringify(after)}`);
  if (after.loadout.gadget !== 'thread_line') return fail(`the slot did not go back to the save's Thread-Line: ${after.loadout.gadget}`);
  if (!after.chip || after.chip.id !== 'thread_line' || !/Thread-Line/.test(after.text || '') || after.els !== 1) return fail(`the chip did not go back to the Thread-Line: ${JSON.stringify(after)}`);
  if (after.chip.glyph !== 'G') return fail(`the Thread-Line chip shows ${after.chip.glyph}, not the gadget key G`);
  await S.frames(3);
  await window.__shot('hud_lent_gadget_after');
  return { ok: true, log, summary: { lent: { loadout: lo, chip: c }, after } };
} catch (e) {
  return fail(String((e && e.stack) || e));
}
