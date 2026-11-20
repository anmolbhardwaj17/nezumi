// Quality preset switching at runtime (P1-008). Page-side script. Cycles low, high, medium through the settings store and
// checks that the preset is applied, the scene still draws, and nothing leaks (live geometries and programs stay put).
// Timing (P2-122): waits are sim time and game conditions (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const mem = () => {
  const m = D.region('memory');
  return { geo: m.liveGeometries, prog: m.programs };
};
await D.loadRegion('den', { time: 'night', weather: 'rain' });
await S.waitSim(1.2);
const set = async (q) => {
  D.ui('setting', { path: 'graphics.quality', value: q });
  await S.until(`quality ${q} applied`, () => D.ui('state').applied.quality === q, 2).catch(() => null);
  await S.waitSim(0.5); // frames drawn on the rebuilt post stack and rig (new programs compile on their first draw)
  return D.ui('state').applied.quality;
};
// P2B-003: every patched material has two programs (with and without the see-through dither's discard), and a material
// keeps the programs of each preset it was drawn in, so the count is about twice the old one. A leak is growth after the
// first round of the three presets: from the second round on, each preset must come back to its first round count.
const PROGRAM_CAP = 200;
const firstRound = {};
const firstGeo = {};
let i = 0;
for (const q of ['low', 'high', 'medium', 'low', 'high', 'medium', 'low', 'high', 'medium']) {
  const applied = await set(q);
  if (applied !== q) return fail(`quality ${q} not applied, got ${applied}`);
  const m = mem();
  log.push(`${q} ${JSON.stringify(m)}`);
  // P7-202: High adds one geometry per puddle set (its planar reflection child, built and freed live), so each preset
  // must come back to its own first round count.
  if (i < 3) firstGeo[q] = m.geo;
  else if (m.geo !== firstGeo[q]) return fail(`geometry count drifted: ${q} ${m.geo} vs ${JSON.stringify(firstGeo)}`);
  if (i === 2 && firstGeo.medium !== firstGeo.low) return fail(`Medium and Low hold different geometry counts: ${JSON.stringify(firstGeo)}`);
  if (m.prog > PROGRAM_CAP) return fail(`program count grew: ${m.prog} (cap ${PROGRAM_CAP})`);
  if (i < 3) firstRound[q] = m.prog;
  else if (m.prog > firstRound[q]) return fail(`program count grew after the first round: ${q} ${m.prog} vs ${JSON.stringify(firstRound)}`);
  i++;
  if (q === 'low') await S.shot('ui_quality_low');
}
return { ok: true, log };
