// P7-150: reads a CDP CPU profile (Profiler.stop's `profile`) by frame. The samples whose stack holds the animation frame
// function (three's `onAnimationFrame`, named only in an unminified build: `npx vite build --minify false`) are cut into
// frames (a run of such samples; any other sample ends it), and the slowest frames come back with their top self and
// inclusive functions. A page script asks for it with `await window.__cpuProfile('start')` and `('stop', {top})`.

/** Function label of a CDP call frame: `name file:line` (1 based line), `(anonymous)` for no name. */
const label = (cf) => `${cf.functionName || '(anonymous)'} ${String(cf.url || '').split('/').pop()}:${(cf.lineNumber ?? -1) + 1}`;

/**
 * Frames of `profile` (CDP Profiler.Profile) with `frameFn` in their stack, slowest first: `{ms, samples, self, incl}`
 * where `self` and `incl` are the top `top` functions by ms. `frameFn` matches a call frame's function name exactly.
 */
export function profileFrames(profile, { frameFn = 'onAnimationFrame', frames = 3, top = 20 } = {}) {
  const nodes = new Map();
  for (const n of profile.nodes || []) nodes.set(n.id, n);
  const parent = new Map();
  for (const n of profile.nodes || []) for (const c of n.children || []) parent.set(c, n.id);
  const stackOf = (id) => {
    const out = [];
    for (let k = id; k !== undefined; k = parent.get(k)) {
      const n = nodes.get(k);
      if (n) out.push(n.callFrame);
    }
    return out; // leaf first
  };
  const samples = profile.samples || [];
  const deltas = profile.timeDeltas || [];
  const runs = [];
  let cur = null;
  for (let i = 0; i < samples.length; i++) {
    // The time a sample stands for: the gap to the next one (the last one: the previous gap).
    const us = deltas[i + 1] ?? deltas[i] ?? 0;
    const stack = stackOf(samples[i]);
    // `frameFn: '*'` (P7-407): any busy sample (not idle, not the browser's own program time) is a frame: a timer or event task
    // shows up as well as an animation frame.
    const inFrame = frameFn === '*' ? !!stack[0] && stack[0].functionName !== '(idle)' && stack[0].functionName !== '(program)' : stack.some((cf) => cf.functionName === frameFn);
    if (!inFrame) {
      cur = null;
      continue;
    }
    if (!cur) {
      cur = { us: 0, samples: 0, self: new Map(), incl: new Map() };
      runs.push(cur);
    }
    cur.us += us;
    cur.samples++;
    const leaf = stack[0];
    if (leaf) cur.self.set(label(leaf), (cur.self.get(label(leaf)) ?? 0) + us);
    const seen = new Set();
    for (const cf of stack) {
      const l = label(cf);
      if (seen.has(l)) continue;
      seen.add(l);
      cur.incl.set(l, (cur.incl.get(l) ?? 0) + us);
    }
  }
  const topOf = (m) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, top).map(([name, us]) => ({ name, ms: Math.round(us / 100) / 10 }));
  return runs
    .map((r, i) => ({ index: i, ms: Math.round(r.us / 100) / 10, samples: r.samples, self: topOf(r.self), incl: topOf(r.incl) }))
    .sort((a, b) => b.ms - a.ms)
    .slice(0, frames);
}
