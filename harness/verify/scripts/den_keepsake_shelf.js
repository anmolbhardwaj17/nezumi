// P6-005 Haru's keepsake shelf and the rank steps. Debug only to get there (the save, the hub entry, Haru put at the shelf's
// anchor); the walk, the prompt, Mission select and Back are input.
// - Chapter 1 done: the corner says Courier I, seven keepsakes stand on the shelf; walking up to one shows its name, its
//   mission and the best grade (shots keepsake_ch1, keepsake_ch1_close); an empty stretch shows no label but keeps the
//   Mission select prompt; the prompt opens Mission select on its own (no Ginko page) and Back and Escape close it.
// - Chapter 3 done: Made Rat I, 19 keepsakes, Mori's page corner by M26's grade (shot keepsake_ch3).
// - M17 done: Courier II in the corner.
// - M41 done: the raided den keeps the shelf (shot keepsake_raided).
// - Every core mission done: 30 keepsakes, Wakagashira (shots keepsake_all, keepsake_all_close, keepsake_all_far).
// drawStats is quoted: the shelf adds at most 3 draws in any pass it shows in.
// Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const den = () => D.ui('den');
const shelf = () => den().shelf;
const CH1 = ['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10'];
const CH2 = ['M11', 'M16', 'M17', 'M18', 'M20'];
const CH3 = ['M22', 'M23', 'M24', 'M26', 'M27', 'M28', 'M30'];
const CH4 = ['M31', 'M33', 'M35', 'M38', 'M40'];
const CH5 = ['M41', 'M43', 'M44', 'M46', 'M49', 'M50'];
const ALL = [...CH1, ...CH2, ...CH3, ...CH4, ...CH5];
const GRADES = ['S', 'A', 'B', 'C'];
const records = (ids) => Object.fromEntries(ids.map((id, i) => [id, { bestGrade: GRADES[i % 4] }]));
const CARDS = ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start', 'ch4_complete', 'ch5_start'];
const SEEN = ['ch1_intro', 'den_miso_runner', 'den_ch2_arcade', 'den_ch2_pest', 'den_ch2_tetsu', 'den_ch2_denki', 'ch3_intro', 'den_after_M22', 'den_after_M23', 'den_after_M24', 'den_after_M26', 'den_after_M27', 'den_after_M28', 'den_after_M30', 'ch3_outro', 'ch4_intro', 'ch4_outro', 'ch5_intro', 'ch5_ending'];
const prompt = () => (ui().hud.prompt || '').trim();
const subtitle = () => {
  const box = document.querySelector('.subtitle-box');
  return box && !box.hidden ? box.textContent || '' : null;
};
const enterHub = async (ids, what, eventsSeen = SEEN) => {
  D.mission('resetSave');
  D.ui('den', { save: { completed: ids, records: records(ids), eventsSeen, cardsSeen: CARDS } });
  await D.ui('den', { enter: true });
  await S.until(what, () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  await S.until('no line playing', () => !subtitle() && den().storyEvents.pending.length === 0, 14);
  // P7-208: a den to den enter dips over the held frame (`loading.dipping` keeps the HUD off), so the corner is stale until the dip ends.
  await S.until('the corner to draw', () => den().corner.visible && den().corner.rank === den().rank.title, 8);
};
const move = (dx, dz, m) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [m * ((dx / len) * right[0] + (dz / len) * right[1]), m * ((dx / len) * fwd[0] + (dz / len) * fwd[1])]);
};
/** Walks Haru (steered every frame, sneaking) to a floor point a few cm off the shelf's front, stops and lets him settle. */
const walkTo = async (x, z, what) => {
  const t0 = S.clock().t;
  D.input('sneak', true);
  try {
    while (S.clock().t - t0 < 10) {
      const p = D.state().player.pos;
      const d = Math.hypot(x - p[0], z - p[2]);
      // Slots are 3.7 cm apart along the shelf: ease in, so Haru stops at the one he came for.
      if (d < 0.012) break;
      move(x - p[0], z - p[2], Math.min(1, Math.max(0.3, d / 0.12)));
      await S.frames(1);
    }
  } finally {
    D.input('move', null);
    D.input('sneak', false);
  }
  await S.waitSim(0.5);
  const p = D.state().player.pos;
  if (Math.hypot(x - p[0], z - p[2]) > 0.08) throw new Error(`${what}: Haru stopped at ${p}`);
};
const stand = async () => {
  D.respawn('hub_at_shelf');
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
};
/** Walks up to a keepsake and checks the label against the design data. */
const visit = async (id, name, mission, grade) => {
  const k = shelf().keepsakes.find((x) => x.id === id);
  if (!k) throw new Error(`no ${id} on the shelf: ${JSON.stringify(shelf().keepsakes.map((x) => x.id))}`);
  await walkTo(-2.62, k.pos.z, id);
  await S.until(`the label of ${id}`, () => shelf().tag.name === name, 3);
  const tag = shelf().tag;
  note(`at ${id}: ${JSON.stringify(tag)}, prompt "${prompt()}"`);
  if (tag.mission !== mission || tag.grade !== grade) throw new Error(`label ${JSON.stringify(tag)}, expected ${mission} ${grade}`);
  if (!prompt().includes('Mission select')) throw new Error(`no Mission select prompt: "${prompt()}"`);
  return tag;
};
const camera = (pos, target) => D.setCamera({ pos, target });
const shelfDraws = async () => {
  const st = await D.region('drawStats');
  const rows = st.rows.filter((r) => /keepsake/.test(r.label));
  const total = Object.values(st.passes).reduce((a, p) => ({ calls: a.calls + p.calls, triangles: a.triangles + p.triangles }), { calls: 0, triangles: 0 });
  note(`drawStats all passes ${JSON.stringify(total)} by pass ${JSON.stringify(st.passes)}; shelf rows ${JSON.stringify(rows)}`);
  return { rows, total };
};

try {
  // ---- Chapter 1 done.
  await enterHub(CH1, 'the den hub with Chapter 1 done', SEEN.slice(0, 1).concat(['den_miso_runner', 'den_ch2_arcade']));
  if (den().corner.rank !== 'Courier I') return fail(`the corner says ${den().corner.rank}`);
  if (shelf().keepsakes.length !== 7) return fail(`${shelf().keepsakes.length} keepsakes after Chapter 1`);
  await stand();
  await visit('coat_button', 'Long coat button', 'The Watcher', 'A');
  await S.shot('keepsake_ch1');
  await visit('sakazuki_thimble', 'The sakazuki thimble', 'Sakazuki', 'B');
  await visit('fish_cake', 'Slice of fish cake', 'Kitchen After Close', 'A');
  // An empty stretch: no label, the prompt stays.
  await walkTo(-2.62, 0.5, 'the empty stretch');
  await S.until('the label to go', () => shelf().tag.visible === false, 2);
  if (shelf().at !== null) return fail(`a keepsake at the empty stretch: ${shelf().at}`);
  if (!prompt().includes('Mission select')) return fail(`no prompt at the empty stretch: "${prompt()}"`);
  // The shelf opens Mission select by itself; Back closes it, not Ginko's page.
  await S.press('interact');
  await S.until('Mission select', () => den().card.visible, 3, { paused: true });
  await S.uiIdle('the page to draw in');
  const c = den().card;
  note(`card ${c.page}: ${JSON.stringify(c.items.map((i) => `${i.id}${i.tag ? ` [${i.tag}]` : ''}`))}`);
  if (c.page !== 'mission_select') return fail(`the shelf opened ${c.page}`);
  if (!c.items.some((i) => i.id === 'replay_M01')) return fail('no M01 row');
  await window.__shot('keepsake_select');
  await S.key('Escape');
  await S.until('the card to close', () => !den().card.visible, 3, { paused: true });
  await S.frames(10);
  // Opened again, the Back row closes it too.
  await S.press('interact');
  await S.until('Mission select', () => den().card.visible, 3, { paused: true });
  await S.uiIdle('the page to draw in');
  for (let i = 0; i < 12 && den().card.focus !== 'select_back'; i++) await S.key('ArrowDown');
  await S.key('Enter');
  await S.until('the card to close by Back', () => !den().card.visible, 3, { paused: true });
  await stand();
  await visit('sakazuki_thimble', 'The sakazuki thimble', 'Sakazuki', 'B');
  await window.__shot('keepsake_ch1_rat');
  D.respawn('hub_spawn');
  D.hud(false);
  camera([-2.55, 0.17, 1.1], [-2.86, 0.09, 1.2]);
  await S.frames(3);
  await window.__shot('keepsake_ch1_close');
  D.hud(true);

  // ---- A step (the next region load gives the camera back). inside Courier.
  await enterHub(['M01', 'M02', 'M04', 'M05', 'M07', 'M09', 'M10', 'M11', 'M16', 'M17'], 'the den hub with M17 done', ['ch1_intro', 'den_miso_runner', 'den_ch2_arcade', 'den_ch2_pest', 'den_ch2_tetsu', 'den_ch2_denki']);
  if (den().corner.rank !== 'Courier II') return fail(`after M17 the corner says ${den().corner.rank}`);

  // ---- Chapter 3 done.
  await enterHub([...CH1, ...CH2, ...CH3], 'the den hub with Chapter 3 done');
  if (den().corner.rank !== 'Made Rat I') return fail(`the corner says ${den().corner.rank}`);
  if (shelf().keepsakes.length !== 19) return fail(`${shelf().keepsakes.length} keepsakes after Chapter 3`);
  await stand();
  await visit('page_corner', "Corner of Mori's page", 'Steam', 'C');
  await S.shot('keepsake_ch3');

  // ---- The raid: the shelf stands.
  await enterHub([...CH1, ...CH2, ...CH3, ...CH4, 'M41'], 'the raided den', SEEN.filter((e) => e !== 'ch5_ending').concat(['ch5_between_facility', 'den_after_M41']));
  if (!den().look.raided) return fail(`not raided: ${JSON.stringify(den().look)}`);
  if (shelf().keepsakes.length !== 25) return fail(`${shelf().keepsakes.length} keepsakes in the raided den`);
  await stand();
  await visit('siren_shard', 'Shard of siren glass', 'Sirens', 'S');
  await S.shot('keepsake_raided');

  // ---- Every core mission done.
  await enterHub(ALL, 'the den hub with everything done');
  if (den().corner.rank !== 'Wakagashira') return fail(`the corner says ${den().corner.rank}`);
  if (shelf().keepsakes.length !== 30) return fail(`${shelf().keepsakes.length} keepsakes at the end`);
  await stand();
  await visit('gonzo_foil', "Gonzo's foil", 'King of the Gutter', 'C');
  await S.shot('keepsake_all');
  const draws = await shelfDraws();
  note(`shelf mesh ${JSON.stringify(shelf().mesh)}`);
  if (shelf().mesh.meshes > 3) return fail(`shelf meshes ${shelf().mesh.meshes}`);
  const shelfCalls = draws.rows.filter((r) => r.pass === 'main' || r.pass === 'color').reduce((n, r) => n + r.calls, 0);
  if (draws.rows.reduce((n, r) => n + r.calls, 0) > 12 || shelfCalls > 3) return fail(`the shelf draws too much: ${JSON.stringify(draws.rows)}`);
  D.ui('setting', { path: 'access.subtitles', value: true });
  D.hud(false);
  const shots = [['keepsake_all_south', [-2.48, 0.2, 1.32], [-2.92, 0.08, 1.0]], ['keepsake_all_mid', [-2.48, 0.2, 0.86], [-2.92, 0.08, 0.86]], ['keepsake_all_north', [-2.48, 0.2, 0.42], [-2.92, 0.08, 0.7]], ['keepsake_all_far', [-1.75, 0.3, 0.95], [-2.8, 0.1, 0.9]]];
  for (const [name, pos, target] of shots) {
    camera(pos, target);
    await S.frames(3);
    await window.__shot(name);
  }
  D.hud(true);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.input('move', null);
  D.input('sneak', false);
}
