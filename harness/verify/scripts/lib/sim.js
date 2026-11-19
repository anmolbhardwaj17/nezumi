// Sim timed helpers for page-side verify scripts (P2-093). browser.mjs evaluates this file before every script step and puts
// the result on window.__sim, so a script starts with `const S = window.__sim;`.
// Rules these helpers keep: a script never waits a fixed number of wall clock ms for the game to do something. It waits on a
// game condition, polled once per render frame (debug.frames), with a timeout in SIM seconds and a clear message. With the
// scenario option `lockstep: true` every frame runs a fixed slice of sim, so a script that steers between frames steers the
// same steps on every run, on a loaded page too. A wall clock cap only catches a sim that stopped (paused, hung page).
(() => {
  const D = window.__nezumi.debug;
  const clock = () => D.clock();
  // P5-113: automatic progress marks for long script steps. browser.mjs sets window.__scriptAutoProgress for a step whose
  // budget is AUTO_PROGRESS_MIN_MS (150 s) or more: every `until` that resolves (so every waitSim, holdAt, simPress and
  // shot) marks, and so does every second of sim that frames() sees pass (steering loops). A lockstep run under load is
  // just slower, so a script whose sim still moves runs on past its budget (up to slowCap x), while one whose sim stopped
  // (a hung page, a wait that never ends while paused) gets no marks and fails as stalled. A script that calls
  // S.progress itself (camera_*, region_leak, P5-110) keeps only its own marks: those say more than "the sim moved".
  let ownMarks = false;
  let autoSimT = null;
  function autoMark(label) {
    if (ownMarks || window.__scriptAutoProgress !== true) return;
    const prev = window.__scriptProgress;
    window.__scriptProgress = { n: (prev && prev.n ? prev.n : 0) + 1, at: Date.now(), label: `auto ${String(label).slice(0, 110)}`, auto: true };
  }
  /** Resolves after `n` render frames (their steps and render), before the next frame. */
  async function frames(n = 1) {
    const r = await D.frames(n);
    if (!ownMarks && window.__scriptAutoProgress === true) {
      const t = clock().t;
      if (autoSimT === null || t < autoSimT) autoSimT = t;
      else if (t - autoSimT >= 1) { autoSimT = t; autoMark(`sim ${t.toFixed(1)} s`); }
    }
    return r;
  }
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
      if (v) { autoMark(what); return v; }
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

  /** P5-086: 100 visual clock phases 0.037 s apart from 10 s: five of the candle flutter's slowest cycles (sin(9.1 t),
   * 0.69 s), finer than its fastest (sin(41.3 t), 0.15 s). `gemPhases(n, step, from)` for other lights. */
  const gemPhases = (n = 100, step = 0.037, from = 10) => Array.from({ length: n }, (_, i) => from + i * step);
  /**
   * P5-086: the light gem at stations near a light that moves with the region's visual clock (a candle's flutter, the
   * alley TV, the M16 van's scheduled pass). One free read (or `holdNow` then a read) lands on whatever phase the load
   * happened to end on (P5-084: storm_drains_look flaked), so this holds the visual clock at each of `o.phases` (default
   * `gemPhases()`), lets `o.settle` of sim run (0.04: the region's update sets the lights' gem intensity at the held phase)
   * and reads `region('lightAt', {pos})` at every station of `list` ([id, pos] pairs) on that phase. A phase where
   * `o.keep()` returns false is skipped (the van mid pass). Returns {id: {min, max, minAt, maxAt, n}}: judge a dark station
   * at its max and a lit one at its min, so the margin never depends on the phase. The visual clock's hold is put back.
   */
  async function gemRanges(list, o = {}) {
    const phases = o.phases ?? gemPhases();
    const settle = o.settle ?? 0.04;
    const prev = D.region('visualClock', {});
    const out = {};
    for (const [id] of list) out[id] = { min: null, max: null, minAt: null, maxAt: null, n: 0 };
    try {
      for (const at of phases) {
        D.region('visualClock', { at });
        await waitSim(settle);
        if (o.keep && !o.keep()) continue;
        for (const [id, p] of list) {
          const v = D.region('lightAt', { pos: p });
          if (typeof v !== 'number') continue;
          const r = out[id];
          if (r.min === null || v < r.min) { r.min = v; r.minAt = at; }
          if (r.max === null || v > r.max) { r.max = v; r.maxAt = at; }
          r.n++;
        }
      }
    } finally {
      D.region('visualClock', { at: prev && typeof prev.held === 'number' ? prev.held : null });
    }
    return out;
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
      // P7-363: a line can come up between the look above and the hold (a bark on the same step), and a held sim never moves the
      // camera: the shot would be taken under the unsettled frame. If the box now covers the rat, let the sim run until the
      // camera has framed clear of it, then hold again (the check stays: a framing that never clears still fails the shot).
      for (let i = 0; paused && i < 3 && subtitleCovers(); i++) {
        D.region('simHold', { release: true });
        await until('the camera to frame the rat clear of the subtitle', () => !subtitleCovers(), 1.5).catch(() => null);
        await holdNow();
        await frames(1);
      }
      await window.__shot(name);
    } finally {
      if (paused) D.region('simHold', { release: true });
    }
  }

  /**
   * P4-052: the caught flow's timeline (`ui('state').retry.last`, src/ui/retryFlow.ts) split into its wall parts: hold, fade
   * (wall and the overlay's own clock), the reload and the gap from the unmute to the first frame with control.
   */
  function retryParts(rec) {
    const d = (a, b) => (typeof a === 'number' && typeof b === 'number' ? Math.round((b - a) * 10) / 10 : null);
    return {
      toControlMs: rec.toControlMs,
      holdWallMs: d(rec.startAt, rec.fadeStartAt),
      fadeWallMs: d(rec.fadeStartAt, rec.fadeEndAt),
      fadeClockMs: rec.fadeClockMs,
      loadMs: rec.loadMs,
      unmuteToFrameMs: d(rec.unmutedAt, rec.controlFrameAt),
      heldMs: rec.heldMs,
    };
  }

  /**
   * P4-052: "control back within `budgetMs` of the catch", judged so a loaded machine does not fail it while a slow flow
   * still does. Returns {ok, how, reason, parts, host}.
   *   1. the measured catch to control time (`toControlMs`, wall) is within the budget: ok;
   *   2. else the same sum with the fade on the overlay's own clock (`fadeClockMs`, which a loaded page does not stretch):
   *      ok when that is within the budget;
   *   3. else, only when the harness says the machine is loaded (`window.__hostLoad`, the perf gate's rule: 1 minute load
   *      over 1.0 per core), the reload's wall time is not judged (it is real work, stretched by every other browser on the
   *      machine: sweep 629d278a read 2235 ms at a load of 40, 1200 ms alone): ok while that sum stays under twice the
   *      budget and the fade's own clock under 600 ms, with a "not judged" note. A slow fade (its own clock), a long hold or
   *      a reload that doubles the budget still fails on any machine, and anything over the budget fails on a quiet one.
   *   P5-043: on a loaded machine with a CPU reading of the reload (`rec.loadCpuMs`, the P5-040 rule m02_caught_flow uses:
   *      the page's own main thread CPU time from the fade's start to the control frame, CDP ThreadTime), the reload IS
   *      judged: hold (wall) + fade (its own clock) + reload CPU within the budget, and the paced sum under twice it. Only
   *      without a reading (no CDP, or it never came) is it "not judged" as before.
   */
  /** P5-043: the reload's CPU reading; it arrives a moment after the control frame, so a pending one (null) is read again from the live record for up to 3 s. */
  async function reloadCpu(rec) {
    if (typeof rec.loadCpuMs === 'number') return rec.loadCpuMs;
    if (rec.loadCpuMs !== null || typeof D.ui !== 'function') return null;
    const until = Date.now() + 3000;
    while (Date.now() < until) {
      const live = D.ui('state')?.retry?.last;
      if (!live || live.startAt !== rec.startAt) return null;
      if (typeof live.loadCpuMs === 'number') return live.loadCpuMs;
      await new Promise((r) => setTimeout(r, 50));
    }
    return null;
  }

  async function controlBack(rec, budgetMs = 2000) {
    const parts = retryParts(rec);
    const host = typeof window.__hostLoad === 'function' ? await window.__hostLoad().catch(() => null) : null;
    const hostText = host ? `load ${host.avg1.toFixed(1)} on ${host.cores} cores` : 'load unknown';
    const paced = [parts.holdWallMs, parts.fadeClockMs, parts.loadMs, parts.unmuteToFrameMs].every((v) => typeof v === 'number')
      ? Math.round((parts.holdWallMs + parts.fadeClockMs + parts.loadMs + parts.unmuteToFrameMs) * 10) / 10
      : null;
    const over = `control came back ${rec.toControlMs} ms after the catch (over ${budgetMs / 1000} s; with the fade on its own clock ${paced} ms; ${hostText}): ${JSON.stringify(parts)}`;
    if (typeof rec.toControlMs === 'number' && rec.toControlMs <= budgetMs) return { ok: true, how: 'measured', parts, host };
    if (paced !== null && paced <= budgetMs) return { ok: true, how: `fade wall stretched: ${paced} ms with the fade on its own clock`, parts, host };
    const fadeOk = typeof parts.fadeClockMs === 'number' && parts.fadeClockMs <= 600;
    if (host && host.loaded && fadeOk) {
      const cpu = await reloadCpu(rec);
      if (typeof cpu === 'number' && typeof parts.holdWallMs === 'number') {
        const own = Math.round((parts.holdWallMs + parts.fadeClockMs + cpu) * 10) / 10;
        const cpuParts = `hold ${parts.holdWallMs} ms + fade ${parts.fadeClockMs} ms on its own clock + reload CPU ${Math.round(cpu * 10) / 10} ms = ${own} ms`;
        if (own <= budgetMs && paced !== null && paced <= 2 * budgetMs) return { ok: true, how: `CPU rule: machine loaded (${hostText}); ${cpuParts}`, parts: { ...parts, loadCpuMs: cpu }, host };
        return { ok: false, reason: `${over}; on a loaded machine the flow's own work: ${cpuParts} (paced ${paced} ms)`, parts: { ...parts, loadCpuMs: cpu }, host };
      }
      if (paced !== null && paced <= 2 * budgetMs) {
        return { ok: true, how: `not judged: machine loaded (${hostText}, over 1.0 per core), no CPU reading of the reload; would fail: ${over}`, parts, host };
      }
    }
    return { ok: false, reason: over, parts, host };
  }

  /**
   * P5-050: Enter on the chapter card on screen (in its hold), judged as a player sees it: the card starts to leave on the
   * first drawn frame after the press (menus poll input once a frame, `maxFrames`) or within `limitMs` wall ms of it (the
   * card's own `leftAt` stamp, not this helper's frame waits). Frames carry the rule on a loaded machine, where one frame
   * can take over 200 ms (a 229 ms flake at load 79); a slow skip (negative control `cardskipslow=400`) fails both.
   * Hold the card (`D.ui('chapterCardHold', {on: true})`) through any shot before it, and release it before this call.
   * Returns `{ok, ms, frames, how, reason, entry}`; `entry` is the card's history row.
   */
  async function cardSkip(limitMs = 200, maxFrames = 1) {
    const cc = () => D.ui('state').chapterCard || {};
    const n0 = (cc().history || []).length;
    const f0 = cc().frame;
    const t0 = performance.now();
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Enter', bubbles: true }));
    try {
      await until('the chapter card to leave on Enter', () => cc().leftAt !== null || (cc().history || []).length > n0, 1, { paused: true, wallMs: 5000 });
    } finally {
      await frames(1);
      window.dispatchEvent(new KeyboardEvent('keyup', { code: 'Enter', bubbles: true }));
    }
    await until('the chapter card to be gone', () => (cc().history || []).length > n0, 1, { paused: true, wallMs: 5000 });
    const entry = cc().history[n0];
    const ms = Math.round(entry.leftAt - t0);
    const fr = typeof f0 === 'number' && typeof entry.leftFrame === 'number' ? entry.leftFrame - f0 : null;
    const said = `leaving ${ms} ms and ${fr} frames after the press`;
    if (!entry.skipped || ms < 0) return { ok: false, ms, frames: fr, entry, reason: `the card left on its own, not on Enter (${said})` };
    if (ms <= limitMs) return { ok: true, ms, frames: fr, entry, how: `${said}: within ${limitMs} ms` };
    if (fr !== null && fr <= maxFrames) return { ok: true, ms, frames: fr, entry, how: `${said}: on the first frame after the press (slow frames)` };
    return { ok: false, ms, frames: fr, entry, reason: `Enter took ${ms} ms and ${fr} frames to start the card leaving (limit ${limitMs} ms or ${maxFrames} frame)` };
  }

  /**
   * P5-042: marks that the script is making progress (a region loaded, a trip done). The harness reads the last mark when the
   * step's `timeout` budget runs out: a script still making progress runs on (up to `slowCap` times the budget), one with no
   * mark in `stallMs` fails as stalled (browser.mjs). Scripts that never mark keep the plain timeout, unless the
   * step's budget is 150 s or more (P5-113: then the helpers mark on their own, see autoMark).
   */
  function progress(label = '') {
    ownMarks = true;
    const prev = window.__scriptProgress;
    window.__scriptProgress = { n: (prev && prev.n ? prev.n : 0) + 1, at: Date.now(), label: String(label).slice(0, 120) };
  }

  return { D, clock, frames, until, waitSim, hold, holdAt, holdNow, gemPhases, gemRanges, release, freshStart, simPress, press, key, shot, subtitleCovers, uiBusy, uiIdle, where, retryParts, controlBack, cardSkip, progress };
})()
