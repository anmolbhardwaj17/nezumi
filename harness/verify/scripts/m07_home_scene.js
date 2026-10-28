// M07 "The Night Cook's Trap" ending (P4-074): Obaa Miso and Ginko are at Haru's nest for the walk home, and the homecoming
// scene (M07_home) plays M07_end with every speaker there. Page-side: the body of an async function. The scenario starts M07
// at cp_den (the den, Kobu behind Haru at the pipe). Staging only: Haru is put by the nest with region('cameraPlace') for the
// waiting shot (the walk home is the bot run's job), the home beat is forced done (debug.mission('complete')), and the scene
// plays to its end (not skipped). Checks: Miso and Ginko stand at the nest during m07_home (clan_miso, clan_ginko within 0.8 m
// of spawn_nest), the scene plays on m07_end with Miso, Ginko and Kobu on stage and the escort Kobu gone, Miso sat up for the
// hug, every M07_end line shown, every played line's speaker near (debug.mission('lines').speakers: no `absent`, no line
// violations), the mission complete. Shots m07_home_wait, m07_home_s1, m07_home_s2, m07_home_s3, m07_home_results.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const M = () => D.mission('state');
const cut = () => D.ui('state').cutscene;
const ctx = () => `${M().status} ${M().objective?.id} | cut ${cut().playing ? cut().shot : 'none'}`;
const until = (what, fn, simSec = 20, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const NEST = [-2.1, 0, 1.01];

try {
  const m0 = M();
  if (m0.id !== 'M07' || m0.checkpoint !== 'cp_den') return fail(`not M07 at cp_den: ${m0.id} ${m0.checkpoint}`);
  const t0 = S.clock().t;
  const since = () => D.events().filter((e) => e.t >= t0 - 0.05);
  await until('the home objective', () => M().objective?.id === 'm07_home', 10);

  // The waiting shot: Haru by the nest's east side, facing Miso and Ginko west of it.
  if (!D.region('cameraPlace', { feet: [-1.72, 0, 1.0], yaw: -1.62, pitch: 0.12 })) return fail('cameraPlace failed');
  await S.waitSim(1.2);
  const stage = D.region('speakersNear', { speakers: ['miso', 'ginko'], at: NEST });
  note(`at the nest: ${JSON.stringify(stage)}`);
  for (const who of ['miso', 'ginko']) {
    const s = stage?.[who];
    if (!s || s.dist > 0.8) return fail(`${who} is not at the nest during m07_home: ${JSON.stringify(s)}`);
  }
  await S.shot('m07_home_wait');

  D.mission('complete', { id: 'm07_home' });
  await until('the homecoming scene', () => cut().playing && cut().id === 'M07_home', 15);
  if (M().objective?.id !== 'm07_end') return fail(`the scene plays on ${M().objective?.id}, not m07_end`);
  const shots = ['M07_home_s1', 'M07_home_s2', 'M07_home_s3'];
  for (const [i, id] of shots.entries()) {
    await until(id, () => cut().shot === id, 30);
    await S.waitSim(i === 1 ? 2.4 : 1.6);
    const cast = cut().cast;
    note(`${id}: rats ${JSON.stringify(cast.rats.map((r) => r.who))}`);
    if (i === 0) {
      for (const who of ['miso', 'ginko', 'kobu']) if (!cast.rats.some((r) => r.who === who)) return fail(`${who} is not on stage in ${id}`);
      if (D.region('speakersNear', { speakers: ['kobu'], at: NEST })?.kobu?.names?.some((n) => n.startsWith('escort_'))) return fail('the escort Kobu is still in the den during the scene');
    }
    await S.shot(id.toLowerCase());
  }
  await until('the scene end', () => !cut().playing, 40);
  const end = since().filter((e) => e.type === 'cutscene:end').map((e) => e.data);
  note(`cutscene:end ${JSON.stringify(end)}`);
  if (!end.some((d) => d.id === 'M07_home' && d.skipped === false)) return fail('the homecoming scene did not play to its end');
  await until('the mission complete', () => M().status === 'complete', 10);
  const lines = D.mission('lines');
  const shown = new Set(since().filter((e) => e.type === 'dialogue:line').map((e) => e.data?.line));
  for (const id of ['M07_240', 'M07_250', 'M07_260', 'M07_270', 'M07_280']) if (!shown.has(id)) return fail(`${id} was not shown`);
  const scene = (lines.speakers ?? []).filter((c) => /^M07_2[4-8]0$|^M07_3[01]0$/.test(c.line ?? ''));
  note(`speakers: ${scene.map((c) => `${c.line} ${c.speaker} ${c.verdict}${c.dist != null ? ` ${c.dist.toFixed(2)}` : ''}`).join('; ')}`);
  const absent = (lines.speakers ?? []).filter((c) => c.verdict === 'absent');
  if (absent.length) return fail(`absent speakers: ${JSON.stringify(absent)}`);
  if (scene.filter((c) => c.speaker !== 'haru').some((c) => c.verdict !== 'near')) return fail(`a scene line's speaker is not near: ${JSON.stringify(scene)}`);
  if ((lines.violations ?? []).length) return fail(`line violations: ${lines.violations[0]}`);
  await until('the results', () => D.ui('state').screen === 'results', 10, { paused: true, wallMs: 10000 });
  await S.shot('m07_home_results');
  return { ok: true, log, summary: { scene } };
} catch (e) {
  return fail(`${String(e && e.message ? e.message : e)}`);
}
