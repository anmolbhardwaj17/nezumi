// In the browser: every region that exists must define every anchor listed for it in harness/data/regions.json
// (the vitest check covers regions that build without a DOM; this one covers the rest). Skips regions not built yet.
const D = window.__nezumi.debug;
const defs = D.region('regionDefs');
const checked = [];
const skipped = [];
for (const def of defs) {
  if (!def.exists) {
    skipped.push(def.id);
    continue;
  }
  await D.loadRegion(def.id, { time: 'night', weather: 'clear' });
  const have = new Set(D.region('anchors'));
  const missing = def.anchors.filter((a) => !have.has(a));
  checked.push(`${def.id}: ${def.anchors.length - missing.length}/${def.anchors.length}`);
  if (missing.length) return { ok: false, reason: `${def.id} is missing anchors: ${missing.join(', ')}`, log: checked };
}
return { ok: true, log: [`checked ${checked.length} regions (${checked.join('; ') || 'none yet'})`, `not built yet: ${skipped.join(', ')}`] };
