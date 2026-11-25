// P7-391: the player rat with the heaviest worn set on (eye patch, knit scarf, cigarette, red bandana, mini haori: the
// heaviest item of each wardrobe slot), in a region at a pinned view, for the scenario's own perf window (frame time,
// draws and triangles of the whole frame). The rat's own cost is counted per pass with `region('drawStats', {player:
// true})` and judged against GAME.md "Rat anatomy" Budget row (P7-391): body 60k triangles and 3 draws, the worn set at
// most 60k more and one draw per slot in the main pass, and the whole rat at most 25k triangles in the shadow pass (the
// shadow index, `RAT_SHADOW_LOD`). `?actorlod=0` (NEZUMI_QUERY) is the before: shadow LOD off; then only the main pass
// is judged. window.__wornSet = { region, variant, feet, yaw, pitch }. Page side: the body of an async function.
const D = window.__nezumi.debug;
const cfg = window.__wornSet || {};
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const SET = { eyes: 'eyePatch', neck: 'scarfKnit', mouth: 'cigarette', head: 'bandanaRed', body: 'haoriMini' };
const ITEMS = ['eye_patch', 'scarf_knit', 'cigarette', 'bandana_red', 'haori_mini'];
const BUDGET = { mainTris: 120000, mainDraws: 8, shadowTris: 25000 };
const lodOff = /(^|[?&])actorlod=0(&|$)/.test(location.search);
const until = async (fn, ms) => {
  const t0 = performance.now();
  while (!fn()) {
    if (performance.now() - t0 > ms) return false;
    await D.frames(1);
  }
  return true;
};

try {
  if (!cfg.region) return fail('no window.__wornSet.region');
  D.ui('den', { save: { cheese: 0, owned: ITEMS, equipped: SET } });
  await D.loadRegion(cfg.region, cfg.variant);
  if (!(await until(() => D.state().region === cfg.region && D.state().player && D.state().player.grounded, 20000))) return fail(`region ${cfg.region} or the rat on the ground never came`);
  const worn = D.region('playerInfo').cosmetics;
  note(`worn: ${JSON.stringify(worn)}`);
  for (const [slot, id] of Object.entries(SET)) if (worn[slot] !== id) return fail(`slot ${slot} wears ${worn[slot]}, not ${id}`);
  if (!D.region('cameraPlace', { feet: cfg.feet, yaw: cfg.yaw, pitch: cfg.pitch })) return fail('cameraPlace failed');
  D.hud(false);
  await D.frames(30);
  const st = await D.region('drawStats', { player: true });
  const main = st.passes.main || { calls: 0, triangles: 0 };
  const shadow = st.passes.shadow || { calls: 0, triangles: 0 };
  note(`the rat and its worn set: main ${main.calls} draws, ${main.triangles} triangles; shadow ${shadow.calls} draws, ${shadow.triangles} triangles${lodOff ? ' (actorlod=0)' : ''}`);
  for (const r of st.rows.slice().sort((a, b) => b.triangles - a.triangles).slice(0, 16)) note(`  ${r.pass} ${r.calls} ${r.triangles} ${r.label}`);
  if (main.triangles > BUDGET.mainTris || main.calls > BUDGET.mainDraws) return fail(`main pass ${main.calls} draws, ${main.triangles} triangles: over ${BUDGET.mainDraws} draws, ${BUDGET.mainTris} triangles`);
  if (!lodOff && shadow.triangles > BUDGET.shadowTris) return fail(`shadow pass ${shadow.triangles} triangles: over ${BUDGET.shadowTris}`);
  if (window.devicePixelRatio < 2) return fail(`devicePixelRatio ${window.devicePixelRatio}`);
  return { ok: true, log, worn: { main, shadow } };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
