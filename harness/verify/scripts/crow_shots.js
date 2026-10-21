// Crow review stills and the crow perf budget (P4-006), in crow_lab by day. SHOT script: the crows are staged with
// region('crows', {op: 'stage' | 'karasu' | 'spawn' | 'remove'}) and every still is taken from a debug camera on a held step.
//   crow_glide_rat       crow_a gliding on its circle seen from rat height on the roof
//   crow_glide           the same glide closer (the silhouette: splayed primaries, the tail fan, the heavy beak)
//   crow_dive_050/075/095  a dive 0.5, 0.25 and 0.05 s before impact from rat height: the crow coming down, its shadow
//                        growing on the spot and (from the aim) the dark hit circle
//   karasu_front, karasu_side, karasu_34   Karasu perched on the beer crate from rat height (the silver ring on his left
//                        leg, the bottle cap on his chest, his half closed eyes)
//   karasu_tilt, karasu_preen, karasu_hop  his idles; karasu_talk the dialogue framing (region('crows', {op: 'talk'}))
//                        with his M22 idle line in the subtitle box
// Perf: every crow removed, drawStats of a frame; three flying crows staged mid dive (bodies and shadows in view),
// drawStats again: FAILS when they add more than 6 draw calls or 15k triangles (all passes).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const crows = () => D.region('crows').crows || [];
const one = (id) => crows().find((c) => c.id === id);
const still = async (name, pose) => {
  D.setCamera(pose);
  await S.frames(2);
  await S.shot(name);
};
const sum = (st) => Object.values(st.passes).reduce((a, p) => ({ calls: a.calls + p.calls, triangles: a.triangles + p.triangles }), { calls: 0, triangles: 0 });
const crowRows = (st) => st.rows.filter((r) => /crow_body|crow_shadow|karasu/.test(r.label));

try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  D.hud(false);
  await S.until('player on the ground', () => D.state().player && D.state().player.grounded, 16);
  // The rat waits under the sheet (the crow stays on its circle while it is staged anyway).
  await S.freshStart('under_laundry', 0.3);
  const k = one('karasu');
  if (!k) return fail('no Karasu in crow_lab');
  note(`karasu ${JSON.stringify({ pos: k.pos, yaw: k.yaw, stats: k.stats })}`);

  // ---- Gliding.
  const g = D.region('crows', { op: 'stage', id: 'crow_a', mode: 'circle', theta: 4.4, center: [0.6, 0.6], alt: 7.6 }).crow;
  const p = g.pos;
  note(`glide at ${JSON.stringify(p)} alt ${g.alt}`);
  await still('crow_glide_rat', { pos: [p[0] + 1.4, 0.22, p[2] - 3.4], target: [p[0], p[1], p[2]] });
  await still('crow_glide', { pos: [p[0] - 0.6, p[1] - 1.5, p[2] - 1.3], target: [p[0], p[1], p[2]] });

  // ---- Diving onto the open spot from the south west.
  const spot = [0.6, 0, 1.0];
  const from = [-2.6, 6.8, -2.2];
  for (const t of [0.5, 0.75, 0.95]) {
    const d = D.region('crows', { op: 'stage', id: 'crow_a', mode: 'dive', t, from, spot }).crow;
    note(`dive t ${t}: crow ${JSON.stringify(d.pos)} shadow ${JSON.stringify(d.shadow)}`);
    if (!d.shadow || !d.shadow.visible) return fail(`no shadow in the staged dive at ${t}`);
    await still(`crow_dive_${String(Math.round(t * 100)).padStart(3, '0')}`, { pos: [2.4, 0.3, 3.3], target: [-0.1, 1.7, -0.1] });
  }
  D.region('crows', { op: 'release', id: 'crow_a' });

  // ---- Karasu from rat height: front, side, three quarter, idles, the talk framing.
  D.region('crows', { op: 'karasu', idle: 'still', t: 0.6 });
  // His left side (the silver ring's leg) faces the open roof: side +PI/2 is his left.
  await still('karasu_front', D.region('crows', { op: 'talk', side: 0.12, dist: 1.1 }));
  await still('karasu_side', D.region('crows', { op: 'talk', side: Math.PI / 2, dist: 1.1 }));
  await still('karasu_34', D.region('crows', { op: 'talk', side: 0.75, dist: 1.1 }));
  for (const [idle, t, side] of [['tilt', 0.55, 1], ['preen', 1.1, 1], ['hop', 0.35, 1]]) {
    D.region('crows', { op: 'karasu', idle, t, side });
    await still(`karasu_${idle}`, D.region('crows', { op: 'talk', side: 0.75, dist: 1.1 }));
  }
  // The dialogue framing with one of his lines up (the subtitle box with his portrait).
  D.region('crows', { op: 'karasu', idle: 'still', t: 0.6 });
  D.ui('setting', { path: 'access.subtitles', value: true });
  D.hud(true);
  D.setCamera(D.region('crows', { op: 'talk' }));
  D.ui('say', { id: 'M22_idle' });
  const box = () => document.querySelector('.subtitle-box');
  await S.until('his line on screen', () => box() && !box().hidden, 4).catch(() => null);
  if (!box() || box().hidden) return fail('no subtitle box for the Karasu line M22_idle');
  note(`talk line: ${box().textContent}`);
  await S.frames(10);
  await S.shot('karasu_talk');
  D.hud(false);
  D.region('crows', { op: 'karasu', idle: null });

  // ---- Perf: three crows.
  D.region('crows', { op: 'remove' });
  const view = { pos: [0.6, 3.2, -5.4], target: [0.6, 1.4, 1.0] };
  D.setCamera(view);
  await S.frames(3);
  const base = await D.region('drawStats');
  const spots = [
    [-1.2, 0, 0.4],
    [0.6, 0, 1.4],
    [2.4, 0, 0.2],
  ];
  for (let i = 0; i < 3; i++) {
    const id = `perf_${i}`;
    const r = D.region('crows', { op: 'spawn', spec: { kind: 'crow', id, circle: { at: [0.6, 0, 0.6], radius: 4, height: 7.6, phaseDeg: i * 120 } } });
    if (!r.ok) return fail(`spawn ${id}: ${JSON.stringify(r)}`);
    const sp = spots[i];
    D.region('crows', { op: 'stage', id, mode: 'dive', t: 0.7, from: [sp[0] - 1.5, 5, sp[2] - 2], spot: sp });
  }
  D.setCamera(view);
  await S.frames(3);
  const withCrows = await D.region('drawStats');
  await S.shot('crow_perf_three');
  const a = sum(base);
  const b = sum(withCrows);
  const dCalls = b.calls - a.calls;
  const dTris = b.triangles - a.triangles;
  note(`drawStats: no crows ${JSON.stringify(base.passes)}; three crows ${JSON.stringify(withCrows.passes)}; added ${dCalls} calls, ${dTris} triangles; crow rows ${JSON.stringify(crowRows(withCrows))}`);
  if (dCalls > 6) return fail(`three crows add ${dCalls} draw calls (budget 6)`);
  if (dTris > 15000) return fail(`three crows add ${dTris} triangles (budget 15k)`);
  if (dCalls < 6) return fail(`three crows (bodies and dive shadows in view) add only ${dCalls} draw calls: something is not drawn`);
  return { ok: true, log, summary: log.join(' | '), metrics: { crowCalls: dCalls, crowTriangles: dTris } };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
