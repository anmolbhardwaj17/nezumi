// Opening prefabs in the gallery (P2-048, VERIFY.md rubric 9): every opening prefab on its own cut wall or floor, at rat
// height, night and day. Page-side script (async function body). Shots gallery_open_<id>_<time>.png and the bay overview.
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = [];
const problems = [];
try {
  for (const time of ['night', 'day']) {
    await D.loadRegion('prefab_gallery', { time, weather: 'clear' });
    await sleep(300);
    const ov = await D.region('openings');
    if (!ov || !ov.ok) { problems.push(`openings overview (${time}) failed`); continue; }
    await sleep(350);
    await window.__shot(`gallery_openings_${time}`);
    for (const id of ov.ids) {
      const r = await D.region('frame', { id });
      if (!r || !r.ok) { problems.push(`frame ${id}: ${r && r.error}`); continue; }
      await sleep(300);
      await window.__shot(`gallery_open_${id}_${time}`);
      if (time === 'night') { await D.region('frame', { id, view: 'close' }); await sleep(250); await window.__shot(`gallery_open_${id}_close`); }
    }
    log.push(`${time}: ${ov.ids.length} openings`);
  }
  return { ok: problems.length === 0, reason: problems.join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
