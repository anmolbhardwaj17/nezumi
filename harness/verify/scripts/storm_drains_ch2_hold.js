// Storm drains: the CH2_end chamber stills held stable (P5-007). Page-side script (async function body). The scenario loads
// storm_drains at night in rain (the cutscene's variant). Plays CH2_end and takes one still per chamber shot at a fixed sim
// time into it (subtitles off), so a later build of the region can be compared pixel by pixel against these stills
// (`harness/bin/shotdiff.mjs`). The Drowned Quarter built past the junk wall (P5) must leave every one of them unchanged.
// Checks: every shot CH2_end_s1 to _s7 plays in the storm drains and is shot.
const D = window.__nezumi.debug;
const S = window.__sim;
const cfg = Object.assign({ prefix: 'ch2hold', at: 1.2 }, window.__ch2Hold || {});
const log = [];
const ui = () => D.ui('state');
const cut = () => ui().cutscene;
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10).catch(() => null);
  if (!D.ui('cutscene', { id: 'CH2_end' })) return { ok: false, reason: 'no CH2_end cutscene', log };
  for (let i = 1; i <= 7; i++) {
    const id = `CH2_end_s${i}`;
    await S.until(id, () => cut().playing && cut().shot === id, 30, { wallMs: 60000 });
    await S.waitSim(cfg.at);
    if (D.state().region !== 'storm_drains') return { ok: false, reason: `${id} not in the storm drains`, log };
    await S.shot(`${cfg.prefix}_s${i}`);
    log.push(`${id} shot at +${cfg.at}s`);
  }
  D.ui('cutscene', { skip: true });
  return { ok: true, reason: '', log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
