// P2B-031 frame sequences of the human idle layers (arms only): the cook wiping a counter with his towel and scratching his
// neck, the shopkeeper sweeping, the officer adjusting his cap (standing, and riding his bicycle).
// node harness/bin/shoot.mjs --region human_lab --script harness/verify/scripts/human_idles.js
// URL options (--url "index.html?debug=1&acts=wipe,cap&views=rat_34,high_34&times=0.6,1.0"): acts, views, times, look=0 (the
// plain idle stance instead of the look around a patrol wait uses).
// Timing (P2-122): the lab stages each act at an exact sim time and holds it; shots wait whole render frames. No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const q = new URLSearchParams(location.search);
const TIMES = {
  wipe: [0.3, 0.6, 1.0, 1.6, 2.0, 2.4, 2.9, 3.4, 4.3, 4.7, 5.1],
  scratch: [0.4, 0.8, 1.0, 1.3, 1.6, 2.2, 2.6],
  sweep: [0.35, 0.6, 1.0, 1.4, 1.8, 2.2, 2.6, 3.4, 4.5],
  cap: [0.3, 0.6, 0.85, 1.1, 1.35, 1.8, 2.2],
  bike_cap: [0.4, 0.85, 1.2, 1.6, 2.2],
};
const VIEWS = {
  wipe: ['wipe_34', 'wipe_side', 'rat_34'],
  scratch: ['shoulders_34', 'sheet', 'rat_34'],
  sweep: ['sweep_34', 'sweep_side', 'rat_34'],
  cap: ['shoulders_34', 'sheet', 'rat_34'],
  bike_cap: ['bike_side', 'bike_rat'],
};
const acts = (q.get('acts') || 'wipe,scratch,sweep,cap,bike_cap').split(',');
const look = q.get('look') !== '0';
const log = [];
const problems = [];
await D.region('humanLights', { key: 0.8 });
for (const act of acts) {
  const times = q.get('times') ? q.get('times').split(',').map(Number) : TIMES[act];
  const views = q.get('views') ? q.get('views').split(',') : VIEWS[act];
  for (const view of views) {
    for (const t of times) {
      const r = act === 'bike_cap' ? await D.region('humanIdle', { bike: true, act: 'cap', t, view }) : await D.region('humanIdle', { act, t, view, look });
      log.push(`${act} ${view} t${t}: ${JSON.stringify(r && r.idle)}`);
      // Every staged frame shows its act at full weight (a staged act never fades out early).
      const want = act === 'bike_cap' ? 'cap' : act;
      if (!r || !r.idle || r.idle.act !== want || r.idle.weight !== 1) problems.push(`${act} ${view} t${t}: got ${JSON.stringify(r && r.idle)}`);
      await S.frames(3);
      await window.__shot(`idle_${act}${look ? '' : '_still'}_${view}_${String(t).replace('.', 'p')}`);
    }
  }
}
return { ok: problems.length === 0, reason: problems[0], log };
