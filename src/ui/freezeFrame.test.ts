import { describe, expect, it } from 'vitest';
import { FreezeFrame, HOLD_WAIT_MS, RELEASE_WAIT_MS, type FreezeSurface } from './freezeFrame';

/** A fake render loop, timers and surface: `frame()` draws one frame, `tick(ms)` runs the timers due. */
function rig() {
  let hooks: Array<(c: HTMLCanvasElement) => void> = [];
  let timers: Array<{ at: number; cb: () => void; live: boolean }> = [];
  let clock = 0;
  const log: string[] = [];
  let opacity = 0;
  const canvas = { width: 8, height: 4 } as HTMLCanvasElement;
  const surface: FreezeSurface = {
    capture: () => {
      opacity = 1;
      log.push('capture');
    },
    fadeTo: async (o, ms) => {
      opacity = o;
      log.push(`fade ${o} ${ms}`);
    },
    clear: () => {
      opacity = 0;
      log.push('clear');
    },
    opacity: () => opacity,
  };
  const f = new FreezeFrame(
    {
      surface,
      afterNextRender: (cb) => {
        hooks.push(cb);
        return () => (hooks = hooks.filter((x) => x !== cb));
      },
      timer: (ms, cb) => {
        const t = { at: clock + ms, cb, live: true };
        timers.push(t);
        return () => void (t.live = false);
      },
    },
    () => clock,
  );
  const flush = () => new Promise<void>((r) => setTimeout(r, 0));
  return {
    f,
    log,
    opacity: () => opacity,
    async frame() {
      clock += 16;
      const list = hooks;
      hooks = [];
      for (const cb of list) cb(canvas);
      await flush();
    },
    async tick(ms: number) {
      clock += ms;
      const due = timers.filter((t) => t.live && t.at <= clock);
      timers = timers.filter((t) => !due.includes(t));
      for (const t of due) t.cb();
      await flush();
    },
  };
}

describe('freeze frame (P2-182)', () => {
  it('holds the next drawn frame and dissolves only after the next region drew a frame', async () => {
    const r = rig();
    const held = r.f.hold();
    expect(r.f.active).toBe(false);
    await r.frame();
    expect(await held).toBe(true);
    expect(r.f.active).toBe(true);
    expect(r.opacity()).toBe(1);
    const gone = r.f.release(240);
    // No frame of the new region yet: the picture stays fully on.
    await r.tick(100);
    expect(r.opacity()).toBe(1);
    expect(r.log).toEqual(['capture']);
    await r.frame();
    await gone;
    expect(r.log).toEqual(['capture', 'fade 0 240', 'clear']);
    expect(r.f.active).toBe(false);
    expect(r.f.runs.at(-1)?.result).toBe('released');
  });

  it('gives up when no frame is drawn (the caller falls back to the black fade)', async () => {
    const r = rig();
    const held = r.f.hold();
    await r.tick(HOLD_WAIT_MS + 1);
    expect(await held).toBe(false);
    expect(r.f.active).toBe(false);
    // A late frame does not capture anything.
    await r.frame();
    expect(r.log).toEqual([]);
    expect(r.f.runs.at(-1)?.result).toBe('no frame');
  });

  it('dissolves anyway when the new region draws nothing for a while', async () => {
    const r = rig();
    const held = r.f.hold();
    await r.frame();
    await held;
    const gone = r.f.release(240);
    await r.tick(RELEASE_WAIT_MS + 1);
    await gone;
    expect(r.log).toEqual(['capture', 'fade 0 240', 'clear']);
  });

  it('a release without a hold does nothing, and a second hold while held keeps the picture', async () => {
    const r = rig();
    await r.f.release(240);
    expect(r.log).toEqual([]);
    const held = r.f.hold();
    await r.frame();
    await held;
    expect(await r.f.hold()).toBe(true);
    expect(r.log).toEqual(['capture']);
  });

  it('a new hold during a dissolve takes a fresh picture and the old dissolve does not clear it', async () => {
    const r = rig();
    const h1 = r.f.hold();
    await r.frame();
    await h1;
    const gone = r.f.release(240);
    const h2 = r.f.hold();
    await r.frame();
    expect(await h2).toBe(true);
    await gone;
    expect(r.f.active).toBe(true);
    expect(r.log.filter((l) => l === 'clear')).toEqual([]);
  });
});
