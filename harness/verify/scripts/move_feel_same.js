// move_feel_same (P2-151). Page side: the body of an async function, after two move_feel steps in the same page
// (scenario move_feel_twice). Each move_feel run leaves its rows on window.__moveFeelRuns. Fails when any tail or camera
// row (every preset) reads differently in the second run: some animation or camera state survived a respawn. Other rows
// that differ are listed in the log (not a failure).
const runs = window.__moveFeelRuns || [];
if (runs.length < 2) return { ok: false, reason: `need two move_feel runs in this page, got ${runs.length}` };
const [a, b] = runs.slice(-2);
const log = [];
const watched = (id) => /tail|cam/.test(id);
const differ = [];
const other = [];
let compared = 0;
for (const id of Object.keys(a)) {
  if (!(id in b)) continue;
  const x = a[id].value;
  const y = b[id].value;
  if (watched(id)) compared++;
  if (JSON.stringify(x) === JSON.stringify(y)) continue;
  (watched(id) ? differ : other).push(`${id} ${JSON.stringify(x)} then ${JSON.stringify(y)}`);
}
log.push(`${compared} tail and camera rows compared, ${differ.length} differ; ${other.length} other rows differ`);
for (const o of other) log.push(`other: ${o}`);
// The first run (respawn) whose first sample differs between the two passes: where the leaked state shows first.
const st = window.__moveFeelStarts || [];
if (st.length >= 2) {
  const [sa, sb] = st.slice(-2);
  const i = sa.findIndex((x, k) => !sb[k] || x.s0 !== sb[k].s0);
  if (i >= 0) {
    const x = JSON.parse(sa[i].s0);
    const y = sb[i] ? JSON.parse(sb[i].s0) : {};
    const keys = Object.keys(x).filter((k) => JSON.stringify(x[k]) !== JSON.stringify(y[k]));
    log.push(`first run whose start differs: #${i} of ${sa.length} at ${sa[i].anchor}: ${keys.map((k) => `${k} ${JSON.stringify(x[k])} then ${JSON.stringify(y[k])}`).join('; ').slice(0, 1500)}`);
  } else log.push(`all ${sa.length} run starts identical`);
}
if (compared === 0) return { ok: false, reason: 'no tail or camera rows to compare', log };
if (differ.length > 0) return { ok: false, reason: `tail or camera rows differ between two move_feel runs in one page: ${differ.slice(0, 8).join('; ')}`, log };
return { ok: true, log };
