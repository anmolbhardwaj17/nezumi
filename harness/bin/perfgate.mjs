// Frame time gate and perf table (P2-118), shared by verify.mjs, sweep.mjs and the dashboard.
// The judged number is the p95 frame time in ms: the larger of the CPU p95 (work inside the frame) and the GPU p95
// (EXT_disjoint_timer_query_webgl2), since the CPU and the GPU work in parallel and the slower one sets the frame.
// TECH.md "Performance budgets": over 16.6 ms (60 fps) warns, over 22 ms (the 45 fps floor) fails. fps is secondary.

export const FRAME_MS_WARN = 16.6;
export const FRAME_MS_FAIL = 22;

const f1 = (v) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(1) : '-');

/**
 * Judge one perf block. Returns {level: 'ok' | 'warn' | 'fail', p95, bound: 'cpu' | 'gpu' | null, message}.
 * A block without CPU samples fails (nothing was measured). The GPU side counts only when it has a number.
 */
export function frameTimeGate(perf, { warnMs = FRAME_MS_WARN, failMs = FRAME_MS_FAIL } = {}) {
  const cpu = perf?.cpuMs?.p95;
  const gpu = perf?.gpuMs?.p95;
  if (typeof cpu !== 'number' || !Number.isFinite(cpu)) return { level: 'fail', p95: null, bound: null, message: 'no frame time measured (cpuMs missing: an old build or zero frames)' };
  const gpuOk = typeof gpu === 'number' && Number.isFinite(gpu);
  const bound = gpuOk && gpu > cpu ? 'gpu' : 'cpu';
  const p95 = bound === 'gpu' ? gpu : cpu;
  const both = `cpu p95 ${f1(cpu)} ms, gpu p95 ${gpuOk ? `${f1(gpu)} ms` : `n/a (${perf?.gpuNote || 'gpu timer unavailable'})`}`;
  const slow = perf?.slowFrameMs ? `; slow frame control on: ${perf.slowFrameMs} ms busy loop per frame` : '';
  if (p95 > failMs) return { level: 'fail', p95, bound, message: `p95 frame time ${f1(p95)} ms (${bound} bound) is over the ${failMs} ms limit (45 fps): ${both}${slow}` };
  if (p95 > warnMs) return { level: 'warn', p95, bound, message: `p95 frame time ${f1(p95)} ms (${bound} bound) is over the ${warnMs} ms budget (60 fps): ${both}${slow}` };
  return { level: 'ok', p95, bound, message: `p95 frame time ${f1(p95)} ms (${bound} bound): ${both}` };
}

/** "p50 / p95 / max" of a stats block, or the reason it is missing. */
export function msTriple(s, missing = 'n/a') {
  return s && typeof s.p95 === 'number' ? `${f1(s.p50)} / ${f1(s.p95)} / ${f1(s.max)}` : missing;
}

/** The compact per scenario perf summary stored in sweep reports and served to the dashboard. */
export function perfSummary(perf) {
  if (!perf) return null;
  const g = frameTimeGate(perf);
  return {
    cpuMs: perf.cpuMs || null,
    gpuMs: perf.gpuMs || null,
    gpuNote: perf.gpuNote || null,
    fps: typeof perf.avgFps === 'number' ? Math.round(perf.avgFps * 10) / 10 : null,
    drawCalls: perf.drawCalls ?? null,
    triangles: perf.triangles ?? null,
    gpuMB: perf.gpuMB ?? null,
    frameGate: g.level,
    frameP95: g.p95,
    bound: g.bound,
    judged: perf.judged !== false,
  };
}

/** Text table of perf rows ({name, perf}) for the verify and sweep console summaries. */
export function perfTable(rows) {
  const head = `    ${'scenario'.padEnd(28)} ${'cpu ms p50/p95/max'.padEnd(22)} ${'gpu ms p50/p95/max'.padEnd(22)} ${'fps'.padStart(5)}  ${'calls'.padStart(5)}  gate`;
  const lines = rows.map(({ name, perf }) => {
    const g = frameTimeGate(perf);
    const gpu = msTriple(perf?.gpuMs, 'unavailable');
    return `    ${name.padEnd(28)} ${msTriple(perf?.cpuMs).padEnd(22)} ${gpu.padEnd(22)} ${f1(perf?.avgFps).padStart(5)}  ${String(perf?.drawCalls ?? '-').padStart(5)}  ${perf?.judged === false ? 'not judged' : g.level}`;
  });
  const notes = [...new Set(rows.map(({ perf }) => (perf && !perf.gpuMs && perf.gpuNote) || null).filter(Boolean))].map((n) => `    gpu: ${n}`);
  return [head, ...lines, ...notes];
}
