// P7-190 Enter skips each Chapter 1 and 2 outro to the results, page side. For each of M01, M02, M04, M05, M11, M17 and M18:
// the mission starts at a late checkpoint, the steps before the outro are forced done (as outro_framing.js), the outro plays
// as the last objective, and 1.5 s into it Enter is held on the real keyboard (Playwright, `__realInput`) as a player would:
// the sequencer skips after its one second hold. Checks: the outro ends skipped within 3 s of the press, the mission is
// complete, the results screen comes up within 12 s (wall) with no loading screen or card between (the P7-175 rule: the
// outro is part of the mission), and the save holds the mission done. Shot outro_skip_<mxx>_results for each.
// P7-180: the page query `outroset=ch35` (scenario outro_ch35_skip) runs the Chapter 3 to 5 outros instead: M22, M23, M26,
// M27, M31, M33, M35, M43 (the cases of outro_framing.js).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const M = () => D.mission('state');
const cut = () => D.ui('state').cutscene;
const ctx = () => `${M().id} ${M().status} ${M().objective?.id} | ${D.state().region} | cut ${cut().playing ? `${cut().shot} ${cut().shotT}` : 'none'} | ${D.ui('state').screen}`;
const until = (what, fn, simSec = 20, o = {}) => S.until(what, fn, simSec, { ctx, ...o });
const phase = () => {
  const t = D.ui('transition');
  return t && typeof t.phase === 'string' ? t.phase : 'play';
};
const SET = (location.search.match(/[?&]outroset=(\w+)/) || [])[1] || 'ch12';
const CH35 = [
  { m: 'M22', checkpoint: 3 },
  { m: 'M23', checkpoint: 4, via: 'roof_eaves' },
  { m: 'M26', checkpoint: 2 },
  { m: 'M27', checkpoint: 4 },
  { m: 'M31', checkpoint: 2 },
  { m: 'M33', checkpoint: 3 },
  { m: 'M35', checkpoint: 3 },
  { m: 'M43', checkpoint: 2 },
];
const CH12 = [
  { m: 'M01', checkpoint: 3 },
  { m: 'M02', checkpoint: 3, via: 'floor_drain' },
  { m: 'M04', checkpoint: 3 },
  { m: 'M05', checkpoint: 2 },
  { m: 'M11', checkpoint: 3 },
  { m: 'M17', checkpoint: 2 },
  { m: 'M18', checkpoint: 4 },
];
const CASES = SET === 'ch35' ? CH35 : CH12;
const problems = [];
const rows = {};
const shots = [];

async function stage(c) {
  await D.startMission(c.m, { checkpoint: c.checkpoint });
  await until(`${c.m} running`, () => M().id === c.m && M().status === 'running' && D.state().player, 30, { wallMs: 90000 });
  await S.waitSim(0.5);
  for (let k = 0; k < 20; k++) {
    const o = M().objective;
    if (!o || M().status !== 'running' || o.type === 'cutscene') break;
    if (c.via && o.region && o.region !== D.state().region) {
      // A forced deliver leaves the scrap in the rat's teeth (a real run drops it in the drain): put it down first.
      if (D.state().player?.carrying) {
        await S.press('interact');
        await S.waitSim(0.5);
      }
      await D.region('travel', { via: c.via });
      await until(`${c.m} in ${o.region}`, () => D.state().region === o.region && phase() !== 'loading', 30, { wallMs: 90000 });
      await S.waitSim(0.5);
      continue;
    }
    D.mission('complete', { id: o.id });
    await until(`${c.m} past ${o.id}`, () => M().objective?.id !== o.id || M().status !== 'running', 30, { wallMs: 90000 });
  }
  await until(`${c.m}_outro to play`, () => cut().playing && cut().id === `${c.m}_outro`, 40, { wallMs: 120000 });
}

try {
  for (const c of CASES) {
    S.progress?.(`${c.m} skip`);
    await stage(c);
    const outro = `${c.m}_outro`;
    await until(`${outro} 1.5 s in`, () => (cut().t ?? 0) >= 1.5 || !cut().playing, 10);
    const t0 = S.clock().t;
    const w0 = performance.now();
    await window.__realInput('keyDown', 'Enter');
    try {
      await until(`${outro} to skip on Enter`, () => !cut().playing, 4, { wallMs: 10000 });
    } finally {
      await window.__realInput('keyUp', 'Enter');
    }
    const skipMs = Math.round(performance.now() - w0);
    const ends = D.events().filter((e) => e.type === 'cutscene:end' && e.t >= t0 - 0.05 && e.data.id === outro);
    if (ends.length !== 1 || ends[0].data.skipped !== true) problems.push(`${c.m}: the outro did not end skipped on Enter (${JSON.stringify(ends.map((e) => e.data))})`);
    if (skipMs > 3000) problems.push(`${c.m}: the skip took ${skipMs} ms`);
    await until(`${c.m} complete`, () => M().status === 'complete', 10);
    const seen = [];
    await until(`${c.m} results`, () => {
      const p = phase();
      if (seen[seen.length - 1] !== p) seen.push(p);
      return D.ui('state').screen === 'results';
    }, 15, { paused: true, wallMs: 12000 });
    const resultsMs = Math.round(performance.now() - w0);
    if (seen.some((p) => p === 'loading' || p === 'card')) problems.push(`${c.m}: a screen between the skip and the results: ${seen.join(' > ')}`);
    const sv = D.mission('save');
    if (sv?.missions?.[c.m]?.completed !== true) problems.push(`${c.m}: the save has no completion: ${JSON.stringify(sv?.missions?.[c.m] ?? null)}`);
    rows[c.m] = { skipMs, resultsMs, phases: seen };
    note(`${c.m}: skipped in ${skipMs} ms, results at ${resultsMs} ms, phases ${seen.join(' > ')}`);
    const name = `outro_skip_${c.m.toLowerCase()}_results`;
    await S.shot(name);
    shots.push(name);
  }
} catch (e) {
  problems.push(`stopped: ${String(e && e.message ? e.message : e)}`);
}
for (const p of problems) note(p);
const summary = { set: SET, rows, problems: problems.length, sheets: [{ name: SET === 'ch35' ? 'sheet_outro_ch35_skip' : 'sheet_outro_skip', title: 'Enter skips each outro to the results', rows: [{ label: 'results', shots }] }] };
if (problems.length) return { ok: false, reason: `outro skip: ${problems.slice(0, 4).join('; ')}`, log, summary };
return { ok: true, log, summary };
