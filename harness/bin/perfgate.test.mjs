import { describe, expect, it } from 'vitest';
import { frameTimeGate, perfSummary, perfTable } from './perfgate.mjs';

const block = (cpuP95, gpuP95, extra = {}) => ({
  cpuMs: { p50: cpuP95 / 2, p95: cpuP95, max: cpuP95 * 1.5, n: 300 },
  gpuMs: gpuP95 == null ? null : { p50: gpuP95 / 2, p95: gpuP95, max: gpuP95 * 1.2, n: 290 },
  gpuNote: gpuP95 == null ? 'gpu timer unavailable: EXT_disjoint_timer_query_webgl2 is not exposed by this browser' : null,
  avgFps: 60, drawCalls: 200, triangles: 500000, ...extra,
});

describe('frameTimeGate', () => {
  it('passes, warns over 16.6 ms and fails over 22 ms on the slower of CPU and GPU', () => {
    expect(frameTimeGate(block(6, 9)).level).toBe('ok');
    expect(frameTimeGate(block(6, 9)).bound).toBe('gpu');
    expect(frameTimeGate(block(17, 4)).level).toBe('warn');
    const f = frameTimeGate(block(5, 23.5));
    expect(f.level).toBe('fail');
    expect(f.bound).toBe('gpu');
    expect(f.message).toMatch(/p95 frame time 23\.5 ms \(gpu bound\) is over the 22 ms limit/);
  });
  it('judges the CPU alone when the GPU timer is unavailable, and says so', () => {
    const g = frameTimeGate(block(12, null));
    expect(g.level).toBe('ok');
    expect(g.bound).toBe('cpu');
    expect(g.message).toMatch(/gpu p95 n\/a \(gpu timer unavailable/);
  });
  it('a 25 ms slow frame control fails with a clear message', () => {
    const g = frameTimeGate(block(26.2, 7, { slowFrameMs: 25 }));
    expect(g.level).toBe('fail');
    expect(g.message).toMatch(/over the 22 ms limit \(45 fps\).*slow frame control on: 25 ms busy loop/);
  });
  it('fails a block with no CPU samples', () => {
    expect(frameTimeGate({ avgFps: 60 }).level).toBe('fail');
    expect(frameTimeGate(null).level).toBe('fail');
  });
});

describe('perf summary and table', () => {
  it('keeps ms first and fps as a secondary value', () => {
    const s = perfSummary(block(8, 10));
    expect(s.frameGate).toBe('ok');
    expect(s.frameP95).toBe(10);
    expect(s.fps).toBe(60);
    const lines = perfTable([{ name: 'den_high_dpr2', perf: block(8, null) }]);
    expect(lines[0]).toMatch(/cpu ms p50\/p95\/max.*gpu ms p50\/p95\/max.*fps/);
    expect(lines[1]).toMatch(/den_high_dpr2\s+4\.0 \/ 8\.0 \/ 12\.0\s+unavailable/);
    expect(lines[2]).toMatch(/gpu: gpu timer unavailable/);
  });
});
