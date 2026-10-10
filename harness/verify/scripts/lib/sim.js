// Sim timed helpers for page-side verify scripts (P2-093). browser.mjs evaluates this file before every script step and puts
// the result on window.__sim, so a script starts with `const S = window.__sim;`.
// Rules these helpers keep: a script never waits a fixed number of wall clock ms for the game to do something. It waits on a
// game condition, polled once per render frame (debug.frames), with a timeout in SIM seconds and a clear message. With the
// scenario option `lockstep: true` every frame runs a fixed slice of sim, so a script that steers between frames steers the
// same steps on every run, on a loaded page too. A wall clock cap only catches a sim that stopped (paused, hung page).
(() => {
  const D = window.__nezumi.debug;
  const clock = () => D.clock();
  /** Resolves after `n` render frames (their steps and render), before the next frame. */
  const frames = (n = 1) => D.frames(n);
  /** Wall ms a wait may take per sim second at the current time scale before it counts as a stopped sim (a page at an
   * eighth of real speed is broken, not slow). */
  const wallCap = (simSec) => 15000 + (simSec / Math.max(0.25, clock().scale)) * 1000 * 8;
  const r2 = (n) => (typeof n === 'number' ? Math.round(n * 100) / 100 : n);
  const where = () => {
    const p = D.state().player;
    return p ? `rat ${JSON.stringify(p.pos.map(r2))} mode ${p.mode}` : 'no rat';
  };

  /**
   * Polls `fn` once per render frame until it returns something truthy (returned). Fails after `simSec` of sim with
   * "timeout waiting for <what>" plus `ctx()` (or the rat's position and mode), or after the wall cap if the sim stopped.
   * `o.paused: true` is for waits while the sim is meant to stand still (a results screen): only the wall cap counts.
   */
  async function until(what, fn, simSec = 10, o = {}) {
    const c0 = clock();
    const w0 = performance.now();
    const cap = o.wallMs ?? wallCap(simSec);
    for (;;) {
      const v = fn();
      if (v) return v;
      const c = clock();
      const simUp = !o.paused && c.t - c0.t > simSec;
      const wallUp = performance.now() - w0 > cap;
      if (simUp || wallUp) {
        const why = simUp ? `${simSec} s of sim` : `${Math.round(cap / 1000)} s of wall time (sim moved ${r2(c.t - c0.t)} s, paused ${c.paused})`;
        throw new Error(`timeout waiting for ${what} after ${why} (${o.ctx ? o.ctx() : where()})`);
      }
      await frames(1);
    }
  }

  /** Lets `sec` of sim pass (whole frames, so up to one frame more in lockstep). */
  async function waitSim(sec) {
    const t = clock().t + sec - 1e-9;
    await until(`${sec} s of sim to pass`, () => clock().t >= t, sec + 1);
  }

  // ---- exact holds (region('simHold')): the loop pauses at the end of the first step at or after a sim time.
  const hold = () => D.region('simHold');
  /** Pauses the loop at the end of the first step at or after sim time t (no-op when already paused there). */
  async function holdAt(t) {
    const h = hold();
    if (h.paused && t <= h.t + 1e-6) return h.t;
    D.region('simHold', { at: t });
    D.region('simHold', { release: true });
    await until(`the sim hold at ${t.toFixed(3)}`, () => {
      const x = hold();
      return x.paused && x.t >= t - 1e-6;
    }, Math.max(1, t - h.t + 1));
    return hold().t;
  }
  /** Disarms any hold and lets the loop run. */
  const release = () => D.region('simHold', { cancel: true, release: true });
  /** Pauses on the next step (for shots and readings of one exact step); returns whether it paused (false: was paused). */
  async function holdNow() {
    const h = hold();
    if (h.paused) return false;
    await holdAt(h.t);
    return true;
  }
  /**
   * A fresh start for a lockstep script (P2-155). The steps a scenario runs before its script (a waitFor polled every 200
   * ms, the start shot) are wall clock, and an idle rat creeps 0.1 mm a step for seconds after a spawn, so a script that
   * starts where the scenario left the rat starts from a different state on every run, and a tumbling prop turns that
   * into a different course (test_course_run: knock radius 4.2 to 7.1 m, then a missed climb). This holds on a step,
   * respawns the rat on `anchor` (which resets the camera and every eased value, P2-151), lets `settle` s of sim pass on
   * exact holds and lets the sim run on: from here every run steps the same states. Clear the inputs before calling it.
   */
  async function freshStart(anchor = 'start', settle = 0.5) {
    const t = await holdAt(hold().t + 1 / 60);
    if (!D.respawn(anchor)) throw new Error(`freshStart: no anchor ${anchor}`);
    await holdAt(t + settle);
    release();
  }
  /** Holds `action` for exactly `sec` of sim (from the next step), after `lead` s of sim with the current inputs. */
  async function simPress(action, sec, lead = 0) {
    try {
      const t = await holdAt(hold().t + lead);
      D.input(action, true);
      await holdAt(t + sec);
    } finally {
      D.input(action, false);
      release();
    }
  }
  /** A press of `frameCount` render frames (each frame is polled once, so 2 frames is one clean press), then one frame up. */
  async function press(action, frameCount = 2) {
    D.input(action, false);
    await frames(1);
    D.input(action, true);
    await frames(frameCount);
    D.input(action, false);
    await frames(1);
  }
  /** A keyboard key like a player's (menus read it on a polled frame). */
  async function key(code) {
    window.dispatchEvent(new KeyboardEvent('keydown', { code, bubbles: true }));
    await frames(2);
    window.dispatchEvent(new KeyboardEvent('keyup', { code, bubbles: true }));
    await frames(2);
  }
  /** The finite CSS animations and transitions running now (menus, the fade overlay and HUD chips run on the wall clock;
   * infinite loops like the key art drift and the marker bob never count). */
  const uiBusy = () =>
    document.getAnimations().filter((a) => a.playState === 'running' && Number.isFinite(a.effect?.getComputedTiming?.().endTime ?? Infinity));
  /**
   * Waits until no finite CSS animation or transition runs (a menu has drawn in, a fade is done), then one more frame. For
   * screens that pause the sim (title, results, pause): only a wall cap counts. Use it before a UI shot, never a fixed sleep.
   */
  async function uiIdle(what = 'the UI animations to finish', wallMs = 8000) {
    await until(what, () => uiBusy().length === 0, 1, {
      paused: true,
      wallMs,
      ctx: () => `still running: ${uiBusy().map((a) => a.animationName || a.transitionProperty || 'animation').join(', ')}`,
    });
    await frames(1);
  }
  /** True while a subtitle box is up and covers the rat's screen box (the same test as the verify shot step). */
  function subtitleCovers() {
    const box = document.querySelector('.subtitle-box');
    if (!box || box.hidden) return false;
    const r = D.region('ratScreen');
    if (!r || !r.visible) return false;
    const q = box.getBoundingClientRect();
    const m = 2;
    return r.x0 < q.right - m && r.x1 > q.left + m && r.y0 < q.bottom - m && r.y1 > q.top + m;
  }
  /**
   * A screenshot of one exact step: the sim pauses, the shot is taken, the sim runs on (only if this paused it). A line
   * that just came up first gets up to 1 s of sim for the camera to ease into the subtitle framing (P1-023), since a held
   * sim never moves the camera.
   */
  async function shot(name) {
    if (typeof window.__shot !== 'function') return;
    if (!hold().paused) {
      // A line started on this step shows its box on the next frames: look for it before holding.
      await frames(2);
      if (subtitleCovers()) await until('the camera to frame the rat clear of the subtitle', () => !subtitleCovers(), 1).catch(() => null);
    }
    const paused = await holdNow();
    try {
      await frames(1);
      await window.__shot(name);
    } finally {
      if (paused) D.region('simHold', { release: true });
    }
  }

  return { D, clock, frames, until, waitSim, hold, holdAt, holdNow, release, freshStart, simPress, press, key, shot, subtitleCovers, uiBusy, uiIdle, where };
})()
