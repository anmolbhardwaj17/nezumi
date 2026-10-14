// P2-153 the den hub's hint toward the wardrobe once a cosmetic is owned. A debug save between missions: 40 cheese, M01 to
// M05 core missions done (M04 unlocks the sunglasses), nothing owned. Before buying, the den corner names Ginko and the
// marker points at her. At the stall E opens the shop, arrow keys and Enter buy the sunglasses, Escape closes it: the corner
// hint now says to crawl through the drawer chest to Haru's room and the marker points at the drawer slot's east mouth
// (shot wardrobe_hint_route, the camera at the stall looking west at the chest). Past the chest (Haru staged in his room)
// the hint says the wardrobe and the marker sits on it (shot wardrobe_hint_room). Opening the wardrobe marks the sunglasses
// seen: the hint and marker go back to Ginko's job, also after a reload.
// Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const den = () => D.ui('den');
const prompt = () => (ui().hud.prompt || '').trim();
const ROUTE = 'Try on your new gear: crawl through the drawer chest to your room';
const ROOM = 'Try on your new gear at the wardrobe';
const near = (a, b, tol = 0.02) => !!a && !!b && Math.abs(a[0] - b[0]) < tol && Math.abs(a[2] - b[2]) < tol;
/** The den corner's hint line as drawn (DOM), and what the corner reports. */
const cornerHint = () => {
  const el = document.querySelector('.den-hud-hint');
  return el && !el.hidden ? el.textContent : null;
};
const focusRow = async (read, id) => {
  for (let i = 0; i < 12 && read().focus !== id; i++) await S.key('ArrowDown');
  if (read().focus !== id) throw new Error(`could not focus ${id} with the arrow keys (focus ${read().focus})`);
};
const stand = async (anchor, text) => {
  D.respawn(anchor);
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  if (text) await S.until(`the ${text} prompt`, () => prompt().endsWith(text), 3);
};
try {
  D.mission('resetSave');
  D.ui('den', { save: { cheese: 40, completed: ['M01', 'M02', 'M04', 'M05'], owned: [], equipped: {}, cardsSeen: ['ch1_start'], eventsSeen: ['den_miso_runner'] } });
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  await S.frames(8);

  // ---- Before buying: Ginko's job leads.
  let d = den();
  const ginkoHint = cornerHint();
  note(`before: hint "${ginkoHint}", nudge ${JSON.stringify(d.wardrobeNudge)}, marker ${JSON.stringify(d.marker)}, untried ${JSON.stringify(d.untried)}`);
  if (d.wardrobeNudge !== null || d.untried.length !== 0) return fail('a wardrobe nudge with nothing owned');
  if (!ginkoHint || !/Ginko|Next job/.test(ginkoHint)) return fail(`the corner hint before buying: ${ginkoHint}`);

  // ---- Buy the sunglasses at the stall (keyboard), then close the shop.
  await stand('shop_stall', 'Shop');
  await S.key('KeyE');
  await S.until('the shop', () => den().shop.page.visible, 3, { paused: true });
  await focusRow(() => den().shop.page, 'buy_sunglasses');
  await S.key('Enter');
  if (JSON.stringify(D.mission('save').cosmetics.owned) !== '["sunglasses"]') return fail(`owned after buying ${JSON.stringify(D.mission('save').cosmetics.owned)}`);
  await S.key('Escape');
  await S.until('the shop to close', () => !den().shop.page.visible && !D.clock().paused, 3, { paused: true });

  // ---- At the stall: the hint names the drawer chest, the marker is on the slot's east mouth.
  // Camera at Haru's spot by the stall, looking west along the south wall at the chest (yaw -PI/2 faces -x).
  D.region('cameraPlace', { feet: [-0.05, 0, 1.3], yaw: -Math.PI / 2, pitch: 0.3 });
  await S.frames(8);
  d = den();
  const h1 = ui().hud;
  note(`after buying: hint "${cornerHint()}", nudge ${JSON.stringify(d.wardrobeNudge)}, marker ${JSON.stringify(d.marker)}, hud marker ${h1.marker} faded ${h1.markerFaded} edge ${h1.markerEdge} at ${h1.markerAt}`);
  if (!d.wardrobeNudge || d.wardrobeNudge.leg !== 'route') return fail(`nudge at the stall ${JSON.stringify(d.wardrobeNudge)}`);
  if (cornerHint() !== ROUTE) return fail(`the corner hint at the stall: ${cornerHint()}`);
  if (!near(d.marker, [-0.66, 0, 1.285])) return fail(`the marker is not on the drawer slot: ${JSON.stringify(d.marker)}`);
  if (!h1.marker || h1.markerEdge) return fail(`the marker is not drawn on screen toward the chest (shown ${h1.marker}, edge ${h1.markerEdge})`);
  await S.uiIdle('the corner to settle');
  await window.__shot('wardrobe_hint_route');

  // ---- In Haru's room (past the chest): the hint and the marker name the wardrobe.
  D.region('cameraPlace', { feet: [-2.0, 0, 0.45], yaw: -2.5, pitch: 0.3 });
  await S.frames(8);
  d = den();
  const h2 = ui().hud;
  note(`in the room: hint "${cornerHint()}", nudge ${JSON.stringify(d.wardrobeNudge && d.wardrobeNudge.leg)}, marker ${JSON.stringify(d.marker)}, hud marker ${h2.marker} edge ${h2.markerEdge}`);
  if (!d.wardrobeNudge || d.wardrobeNudge.leg !== 'room') return fail(`nudge in the room ${JSON.stringify(d.wardrobeNudge)}`);
  if (cornerHint() !== ROOM) return fail(`the corner hint in the room: ${cornerHint()}`);
  if (!near(d.marker, [d.wardrobe.spot[0], 0, d.wardrobe.spot[2]])) return fail(`the marker is not at the wardrobe: ${JSON.stringify(d.marker)}`);
  if (!h2.marker || h2.markerEdge) return fail('the marker is not drawn on screen at the wardrobe');
  await S.uiIdle('the corner to settle');
  await window.__shot('wardrobe_hint_room');

  // ---- At the wardrobe the prompt takes over (no marker); opening it ends the nudge.
  await stand('wardrobe', 'Wardrobe');
  if (den().marker !== null) return fail(`a marker on the Wardrobe prompt: ${JSON.stringify(den().marker)}`);
  await S.key('KeyE');
  await S.until('the wardrobe', () => den().wardrobe.page.visible, 3, { paused: true });
  await S.key('Escape');
  await S.until('the wardrobe to close', () => !den().wardrobe.page.visible && !D.clock().paused, 3, { paused: true });
  await S.frames(8);
  d = den();
  const seen = D.mission('save').eventsSeen;
  note(`after the wardrobe: hint "${cornerHint()}", nudge ${JSON.stringify(d.wardrobeNudge)}, marker ${JSON.stringify(d.marker)}, untried ${JSON.stringify(d.untried)}, eventsSeen ${JSON.stringify(seen)}`);
  if (d.wardrobeNudge !== null || d.untried.length) return fail('the nudge stayed after the wardrobe was opened');
  if (!seen.includes('wardrobe:sunglasses')) return fail('the save does not remember the sunglasses as seen');
  if (cornerHint() !== ginkoHint) return fail(`the corner hint after the wardrobe: ${cornerHint()} (want "${ginkoHint}")`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
