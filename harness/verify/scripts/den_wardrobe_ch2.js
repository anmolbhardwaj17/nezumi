// P3-019 the Chapter 2 cosmetics in the wardrobe, keyboard. A debug save between missions owns the cigarette, the knit
// scarf, the red bandana, the hachimaki and the fedora. At the wardrobe (staged by respawn) E opens it: every one of the
// five is a wearable option on its slot (neck: scarf, mouth: cigarette, head: bandana, hachimaki, fedora; nothing is
// "Not ready yet"). The arrow keys put the scarf, the cigarette and the fedora on (save and rat; shot
// wardrobe_ch2_fedora), then the head row steps to the red bandana (shot wardrobe_ch2_bandana) and the hachimaki (shot
// wardrobe_ch2_hachimaki). Escape closes it; a TEST run starts with the hachimaki, scarf and cigarette on the rat
// (shot wardrobe_ch2_gameplay, the follow camera).
// Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const den = () => D.ui('den');
const prompt = () => (ui().hud.prompt || '').trim();
const rowOf = (page, id) => page.items.find((it) => it.id === id);
const focusRow = async (read, id) => {
  for (let i = 0; i < 12 && read().focus !== id; i++) await S.key('ArrowDown');
  if (read().focus !== id) throw new Error(`could not focus ${id} with the arrow keys (focus ${read().focus})`);
};
/** Steps a choice row right until it shows `value` (the save and the rat follow at once). */
const choose = async (slot, value) => {
  await focusRow(() => den().wardrobe.page, `slot_${slot}`);
  for (let i = 0; i < 6 && rowOf(den().wardrobe.page, `slot_${slot}`).value !== value; i++) await S.key('ArrowRight');
  await S.frames(2);
  const v = rowOf(den().wardrobe.page, `slot_${slot}`).value;
  if (v !== value) throw new Error(`the ${slot} row shows ${v}, wanted ${value}`);
};
const WEAR = { scarf_knit: ['neck', 'scarfKnit'], cigarette: ['mouth', 'cigarette'], bandana_red: ['head', 'bandanaRed'], hachimaki: ['head', 'hachimaki'], fedora: ['head', 'fedora'] };
const check = (item) => {
  const [slot, wear] = WEAR[item];
  const eq = D.mission('save').cosmetics.equipped[slot];
  const on = D.region('playerInfo').cosmetics[slot];
  if (eq !== wear || on !== wear) throw new Error(`${item}: save ${eq}, on the rat ${on} (want ${wear})`);
};
try {
  D.mission('resetSave');
  D.ui('den', { save: { cheese: 0, completed: ['M01', 'M02', 'M04', 'M05'], owned: Object.keys(WEAR), equipped: {}, cardsSeen: ['ch1_start'], eventsSeen: ['den_miso_runner'] } });
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  D.respawn('wardrobe');
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  await S.until('the Wardrobe prompt', () => prompt().endsWith('Wardrobe'), 3);
  await S.key('KeyE');
  await S.until('the wardrobe', () => den().wardrobe.page.visible, 3, { paused: true });
  await S.uiIdle('the wardrobe to draw in');
  const wd = den().wardrobe;
  note(`wardrobe rows ${JSON.stringify(wd.page.items.map((it) => `${it.id}${it.options ? `=${it.options.join('|')}` : ''}${it.tag ? ` [${it.tag}]` : ''}`))}`);
  const want = { neck: ['none', 'scarf_knit'], mouth: ['none', 'cigarette'], head: ['none', 'bandana_red', 'hachimaki', 'fedora'] };
  for (const [slot, opts] of Object.entries(want)) {
    const r = rowOf(wd.page, `slot_${slot}`);
    if (!r || r.kind !== 'choice') return fail(`${slot} row is not a choice: ${JSON.stringify(r)}`);
    if (JSON.stringify([...r.options].sort()) !== JSON.stringify([...opts].sort())) return fail(`${slot} options ${JSON.stringify(r.options)}, want ${JSON.stringify(opts)}`);
  }
  if (wd.page.items.some((it) => it.tag === 'Not ready yet')) return fail('a slot still says Not ready yet');

  await choose('neck', 'scarf_knit');
  check('scarf_knit');
  await choose('mouth', 'cigarette');
  check('cigarette');
  await choose('head', 'fedora');
  check('fedora');
  await S.uiIdle('the wardrobe to settle');
  await window.__shot('wardrobe_ch2_fedora');
  await choose('head', 'bandana_red');
  check('bandana_red');
  await S.uiIdle('the wardrobe to settle');
  await window.__shot('wardrobe_ch2_bandana');
  await choose('head', 'hachimaki');
  check('hachimaki');
  await S.uiIdle('the wardrobe to settle');
  await window.__shot('wardrobe_ch2_hachimaki');
  note(`equipped ${JSON.stringify(D.mission('save').cosmetics.equipped)}`);

  await S.key('Escape');
  await S.until('the wardrobe to close', () => !den().wardrobe.page.visible && !D.clock().paused, 3, { paused: true });
  await D.startMission('TEST');
  await S.until('TEST running', () => D.mission('state').status === 'running', 20, { wallMs: 60000 });
  await S.waitSim(0.3);
  const cos = D.region('playerInfo').cosmetics;
  note(`TEST run cosmetics ${JSON.stringify(cos)}`);
  if (cos.head !== 'hachimaki' || cos.neck !== 'scarfKnit' || cos.mouth !== 'cigarette') return fail(`the mission rat wears ${JSON.stringify(cos)}`);
  await S.uiIdle('the HUD to settle');
  await window.__shot('wardrobe_ch2_gameplay');
  D.mission('abandon');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
