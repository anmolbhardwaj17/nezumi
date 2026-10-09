// rat_lab perf (P2-051): the lineup (5 rats idle) and Haru running, 5 s each with debug.perf. Returns the numbers.
// Timing (P2-122): the settles are sim time (window.__sim); debug.perf measures wall time on purpose (fps). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const out = {};
D.region('lineup', { steps: 60 });
await S.waitSim(0.5);
out.lineup = await D.perf(5000);
D.region('hero', { variant: 'haru', state: 'run', view: 'three_quarter', steps: 60 });
await S.waitSim(0.5);
out.run = await D.perf(5000);
return { ok: true, log: [JSON.stringify(out)] };
