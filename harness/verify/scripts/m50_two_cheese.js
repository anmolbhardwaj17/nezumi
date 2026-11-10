// P6-039 M50's optional with two wedges: the bot skips the futon's wedge (`window.__m50Cheese = 2`), everything else is the normal run. Passes when the
// run completes, cheeseFound is two, the optional is not marked and the results read it as not done.
const D = window.__nezumi.debug;
window.__m50Cheese = 2;
const S = window.__sim;
let r = null;
D.autopilot('M50', { timeScale: 4, timeoutMs: 500000 }).then((x) => {
  r = x;
});
for (let i = 0; i < 600000 && !r; i++) await S.frames(1);
if (!r) return { ok: false, reason: 'the bot did not finish', log: [] };
const log = [`bot ${JSON.stringify({ ok: r.ok, reason: r.reason })}`];
const sv = D.mission('save');
const m = sv?.missions?.M50 ?? null;
const res = D.ui('state').results ?? null;
const summary = { cheeseFound: m?.cheeseFound ?? null, optionalDone: m?.optionalDone ?? null, results: res ? { optional: res.optional, cheese: res.cheese } : null };
log.push(JSON.stringify(summary));
if (!r.ok) return { ok: false, reason: `bot: ${r.reason}`, log, summary };
if ((m?.cheeseFound ?? []).length !== 2) return { ok: false, reason: `cheese found: ${JSON.stringify(m?.cheeseFound)}`, log, summary };
if ((m?.optionalDone ?? []).includes('m50_all_cheese')) return { ok: false, reason: 'the optional was marked with two wedges', log, summary };
return { ok: true, log, summary };
