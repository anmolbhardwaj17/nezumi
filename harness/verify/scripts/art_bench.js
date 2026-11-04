// Art bench (P1-018): shoots every delivered image the way the game uses it, under the game's own lighting looks.
// One page load for the whole run. Names: art_<id>_<view>.png (see VERIFY.md, "Art bench"). Page-side script: the body
// of an async function; it may call `await window.__shot(name)`. Options come from the URL: ?bench=<id prefix filter>.
const D = window.__nezumi.debug;
const S = window.__sim; // P5-113: S.progress per shot (900 s budget, no sim helpers to mark for it)
const t0 = performance.now();
const log = [];
const filter = new URLSearchParams(location.search).get('bench') || '';
const LOOK_ORDER = ['night', 'day', 'dawn', 'storm'];
try {
  await D.loadRegion('art_bench', { time: 'night', weather: 'rain' });
  S.progress('art_bench loaded');
  const plan = D.region('artBench', { cmd: 'plan' });
  const items = plan.items.filter((i) => i.delivered && i.id.startsWith(filter));
  const jobs = [];
  for (const it of items) for (const v of it.views) jobs.push({ id: it.id, kind: it.kind, view: v.view, look: v.look, shot: v.shot });
  // Group by look so the weather and time change as rarely as possible.
  jobs.sort((a, b) => LOOK_ORDER.indexOf(a.look) - LOOK_ORDER.indexOf(b.look));
  const shot = {};
  const byId = {}; // id -> the exact shot names its views produce, so verify.mjs can check id plus view, not a name prefix
  for (const j of jobs) {
    const r = await D.region('artBench', { id: j.id, view: j.view, look: j.look });
    if (!r || !r.ok) return { ok: false, reason: `artBench ${j.id} ${j.view}: ${r && r.error}`, log };
    await window.__shot(r.shot);
    S.progress(`${j.id} ${j.view}`);
    shot[j.id] = (shot[j.id] || 0) + 1;
    (byId[j.id] = byId[j.id] || []).push(r.shot);
  }
  if (!filter) {
    for (const o of plan.overview) {
      const r = await D.region('artBench', { cmd: 'decalSheet', look: o.look });
      if (!r || !r.ok) return { ok: false, reason: `decal sheet ${o.look}: ${r && r.error}`, log };
      await window.__shot(r.shot);
      S.progress(`decal sheet ${o.look}`);
    }
  }
  const missing = items.filter((i) => !shot[i.id]).map((i) => i.id);
  const byKind = {};
  for (const j of jobs) byKind[j.kind] = (byKind[j.kind] || 0) + 1;
  log.push(`art bench: ${jobs.length} shots for ${Object.keys(shot).length} of ${items.length} delivered ids in ${Math.round((performance.now() - t0) / 1000)} s`, `by kind: ${JSON.stringify(byKind)}`);
  if (missing.length) return { ok: false, reason: `no shot for: ${missing.join(', ')}`, log };
  return { ok: true, log, byId };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
