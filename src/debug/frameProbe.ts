// Per frame CPU and GPU time for `debug.perf` (P2-118). The render loop calls `frameBegin` first thing in a frame and
// `frameEnd` after the render; only a recording window (debug.perf) collects samples or issues GPU timer queries, so
// normal play pays nothing. CPU time is the work inside the frame (input, fixed steps, pose, HUD, render submit), not
// the rAF interval, so it shows headroom under the 60 Hz display cap. GPU time is the GL work of the same frame.
import { GpuTimer } from './gpuTimer';
import { frameStats, type FrameStats } from './frameTiming';

export interface FrameProbeResult {
  cpuMs: FrameStats | null;
  /** Null when the GPU timer is unavailable (see gpuNote) or returned no result. */
  gpuMs: FrameStats | null;
  /** Why gpuMs is null, or a note on dropped results (disjoint events); null when all is well. */
  gpuNote: string | null;
  /** Frames recorded in the window. */
  frames: number;
  /** GPU results dropped for a disjoint event, frames not timed because queries were still in flight. */
  gpuDropped: number;
  gpuSkipped: number;
  /** Frames from a query's end to its result (the last one read). */
  gpuLatencyFrames: number;
}

let gl: WebGLRenderingContext | WebGL2RenderingContext | null = null;
let timer: GpuTimer | null = null;
let recording = false;
let draining = 0;
let began = false;
const cpu: number[] = [];
const gpu: number[] = [];
/** Debug busy loop per frame (ms), the slow frame negative control (`?slowframe=25`, `debug.slowFrame(ms)`). */
let slowMs = 0;

/** The render loop's context; the GPU timer is created lazily on the first recording. */
export function attachFrameProbe(context: WebGLRenderingContext | WebGL2RenderingContext): void {
  gl = context;
}

/** Max 1000 ms (P6-046: the connector hand over's negative control scales its block by the machine load). */
export function setSlowFrame(ms: number): number {
  slowMs = Number.isFinite(ms) && ms > 0 ? Math.min(1000, ms) : 0;
  return slowMs;
}

export function slowFrameMs(): number {
  return slowMs;
}

/** Burn CPU for the slow frame control (inside the frame's update, so CPU frame time includes it). */
export function slowFrameWork(): void {
  if (slowMs <= 0) return;
  const until = performance.now() + slowMs;
  while (performance.now() < until) {
    /* busy */
  }
}

export function frameBegin(): void {
  began = false;
  if (!timer || (!recording && draining <= 0)) return;
  for (const ms of timer.poll()) gpu.push(ms);
  if (!recording) {
    draining--;
    return;
  }
  timer.begin();
  began = true;
}

export function frameEnd(cpuMs: number, parts?: Record<string, number>): void {
  if (began && timer) timer.end();
  began = false;
  if (recording) cpu.push(cpuMs);
  // The CPU ms of the last 120 frames and where it went, always (P2-076: what a long frame at a region swap spends). A ring of
  // the frame's own parts object, rounded only when read (P7-346: no garbage per frame).
  recentMs[recentAt] = cpuMs;
  recentParts[recentAt] = parts ?? null;
  recentAt = (recentAt + 1) % RECENT;
  if (recentN < RECENT) recentN++;
}

/**
 * P7-305: a debug frame trace (`region('frameTrace', {on})`): per frame its end on the wall clock, CPU ms and parts, and
 * three's program, texture and geometry counts, so a long frame says whether a program link or an upload ran in it. Off
 * (and free) unless a probe turns it on; at most 3000 frames.
 */
export interface FrameTraceEntry {
  w: number;
  ms: number;
  parts: Record<string, number>;
  prog: number;
  tex: number;
  geo: number;
  /** Event handler ms by type in this frame (only types over 2 ms). */
  ev?: Record<string, number>;
}
let trace: FrameTraceEntry[] | null = null;
let frameEvents: Record<string, number> = {};
/** The frame trace's event timer (`EventBus.timer` while the trace is on). */
export function frameTraceEvent(type: string, ms: number): void {
  frameEvents[type] = (frameEvents[type] ?? 0) + ms;
}
/** This frame's event handler ms over 2 ms (and a fresh map for the next frame). */
export function frameTraceEvents(): Record<string, number> | undefined {
  const big = Object.entries(frameEvents).filter(([, v]) => v > 2);
  frameEvents = {};
  return big.length ? Object.fromEntries(big.map(([k, v]) => [k, Math.round(v * 10) / 10])) : undefined;
}
export function setFrameTrace(on: boolean): void {
  trace = on ? [] : null;
  frameEvents = {};
}
export function frameTraceOn(): boolean {
  return trace !== null;
}
export function frameTraceTake(): FrameTraceEntry[] {
  return trace ? [...trace] : [];
}
export function frameTracePush(e: FrameTraceEntry): void {
  if (!trace) return;
  trace.push(e);
  if (trace.length > 3000) trace.shift();
}

const RECENT = 120;
const recentMs = new Float64Array(RECENT);
const recentParts: Array<Record<string, number> | null> = new Array<Record<string, number> | null>(RECENT).fill(null);
let recentAt = 0;
let recentN = 0;
/** Debug: the CPU ms of the last 120 frames (total and parts), newest last. */
export const recentCpuMs = (): Array<Record<string, number>> => {
  const r = (v: number): number => Math.round(v * 10) / 10;
  const out: Array<Record<string, number>> = [];
  for (let k = recentN; k > 0; k--) {
    const i = (recentAt - k + RECENT) % RECENT;
    const parts = recentParts[i];
    out.push({ ms: r(recentMs[i] ?? 0), ...(parts ? Object.fromEntries(Object.entries(parts).map(([n, v]) => [n, r(v)])) : {}) });
  }
  return out;
};

/** Debug (P2B-003, `region('perfSamples')`): the GPU and CPU ms of every frame of the last `debug.perf` window, in order. */
export const lastPerfSamples = (): { gpu: number[]; cpu: number[] } => ({ gpu: gpu.map((v) => Math.round(v * 100) / 100), cpu: cpu.map((v) => Math.round(v * 100) / 100) });

export function startRecording(): void {
  if (!timer && gl) timer = GpuTimer.forContext(gl);
  cpu.length = 0;
  gpu.length = 0;
  if (timer) {
    timer.dropped = 0;
    timer.skipped = 0;
  }
  draining = 0;
  recording = true;
}

/** Stop issuing queries; the next `drainFrames` frames still read results that were in flight. */
export function stopRecording(drainFrames = 12): void {
  recording = false;
  draining = drainFrames;
}

/** True while results are still expected (call once per frame after `stopRecording`). */
export function stillDraining(): boolean {
  return !!timer && timer.available && draining > 0 && timer.inFlight > 0;
}

export function probeResult(): FrameProbeResult {
  const t = timer;
  const gpuMs = frameStats(gpu);
  let gpuNote: string | null = null;
  if (!t) gpuNote = 'gpu timer unavailable: no WebGL context attached';
  else if (!t.available) gpuNote = t.reason;
  else if (!gpuMs) gpuNote = `gpu timer returned no result (${t.dropped} dropped for disjoint events)`;
  else if (t.dropped) gpuNote = `${t.dropped} GPU results dropped for disjoint events`;
  return {
    cpuMs: frameStats(cpu),
    gpuMs,
    gpuNote,
    frames: cpu.length,
    gpuDropped: t?.dropped ?? 0,
    gpuSkipped: t?.skipped ?? 0,
    gpuLatencyFrames: t?.lastLatency ?? 0,
  };
}
