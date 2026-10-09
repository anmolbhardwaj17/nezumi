// Opening prefabs in the gallery (P2-048, VERIFY.md rubric 9): every opening prefab on its own cut wall or floor, at rat
// height, night and day. Page-side script (async function body). Shots gallery_open_<id>_<time>.png and the bay overview.
// Timing (P2-122): waits are sim time (window.__sim); shots hold the sim. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const problems = [];
try {
  for (const time of ['night', 'day']) {
    await D.loadRegion('prefab_gallery', { time, weather: 'clear' });
    await S.waitSim(0.3);
    const ov = await D.region('openings');
    if (!ov || !ov.ok) { problems.push(`openings overview (${time}) failed`); continue; }
    await S.waitSim(0.35);
    await S.shot(`gallery_openings_${time}`);
    for (const id of ov.ids) {
      const r = await D.region('frame', { id });
      if (!r || !r.ok) { problems.push(`frame ${id}: ${r && r.error}`); continue; }
      await S.waitSim(0.3);
      await S.shot(`gallery_open_${id}_${time}`);
      if (time === 'night') { await D.region('frame', { id, view: 'close' }); await S.waitSim(0.25); await S.shot(`gallery_open_${id}_close`); }
    }
    log.push(`${time}: ${ov.ids.length} openings`);
  }
  return { ok: problems.length === 0, reason: problems.join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
