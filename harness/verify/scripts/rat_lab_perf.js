// rat_lab perf (P2-051): the lineup (5 rats idle) and Haru running, 5 s each with debug.perf. Returns the numbers.
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const out = {};
D.region('lineup', { steps: 60 });
await sleep(500);
out.lineup = await D.perf(5000);
D.region('hero', { variant: 'haru', state: 'run', view: 'three_quarter', steps: 60 });
await sleep(500);
out.run = await D.perf(5000);
return { ok: true, log: [JSON.stringify(out)] };
