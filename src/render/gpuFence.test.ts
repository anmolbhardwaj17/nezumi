import { describe, expect, it, vi } from 'vitest';
import { GpuPacer, hasFences, waitGpuIdle, type FenceGl } from './gpuFence';

/** A fake WebGL2 fence that signals after `after` status checks. */
function fakeGl(after: number): FenceGl & { checks: number; deleted: number; flushed: number } {
  const gl = {
    SYNC_GPU_COMMANDS_COMPLETE: 1,
    SYNC_STATUS: 2,
    SIGNALED: 3,
    checks: 0,
    deleted: 0,
    flushed: 0,
    fenceSync: () => ({}),
    getSyncParameter: () => (gl.checks++ >= after ? 3 : 4),
    deleteSync: () => void gl.deleted++,
    flush: () => void gl.flushed++,
  };
  return gl;
}

describe('waitGpuIdle (P2-164)', () => {
  it('waits a frame per unsignalled check, then resolves and frees the fence', async () => {
    const gl = fakeGl(3);
    const frame = vi.fn(async () => undefined);
    const r = await waitGpuIdle(gl, frame);
    expect(r.signalled).toBe(true);
    expect(r.frames).toBe(3);
    expect(frame).toHaveBeenCalledTimes(3);
    expect(gl.flushed).toBe(1);
    expect(gl.deleted).toBe(1);
  });

  it('is done at once when the GPU already passed the fence', async () => {
    const r = await waitGpuIdle(fakeGl(0), async () => undefined);
    expect(r).toMatchObject({ frames: 0, signalled: true });
  });

  it('gives up after maxFrames, or when the caller no longer wants it, and still frees the fence', async () => {
    const gl = fakeGl(1000);
    const r = await waitGpuIdle(gl, async () => undefined, 5);
    expect(r).toMatchObject({ frames: 5, signalled: false });
    expect(gl.deleted).toBe(1);
    let n = 0;
    const stopped = await waitGpuIdle(fakeGl(1000), async () => void n++, 50, () => n < 2);
    expect(stopped).toMatchObject({ frames: 2, signalled: false });
  });

  it('does nothing without fences (WebGL1)', async () => {
    const frame = vi.fn(async () => undefined);
    expect(hasFences({})).toBe(false);
    expect(await waitGpuIdle({}, frame)).toEqual({ frames: 0, ms: 0, signalled: false });
    expect(frame).not.toHaveBeenCalled();
  });
});

describe('GpuPacer (P2B-103)', () => {
  it('waits for the last mark a frame at a time, at most maxFrames, and frees each fence', async () => {
    const gl = fakeGl(2);
    const pacer = new GpuPacer(gl, 3);
    const frame = vi.fn(async () => undefined);
    expect(await pacer.settle(frame)).toBe(0);
    pacer.mark();
    expect(await pacer.settle(frame)).toBe(2);
    expect(gl.flushed).toBe(1);
    expect(gl.deleted).toBe(1);
    const slow = fakeGl(1000);
    const p2 = new GpuPacer(slow, 3);
    p2.mark();
    expect(await p2.settle(frame)).toBe(3);
    expect(slow.deleted).toBe(1);
    expect(p2.most).toBe(3);
  });

  it('a second mark replaces a fence not waited on; no fences, no waiting', async () => {
    const gl = fakeGl(0);
    const pacer = new GpuPacer(gl);
    pacer.mark();
    pacer.mark();
    expect(gl.deleted).toBe(1);
    pacer.drop();
    expect(gl.deleted).toBe(2);
    const none = new GpuPacer({});
    none.mark();
    expect(await none.settle(async () => undefined)).toBe(0);
  });
});
