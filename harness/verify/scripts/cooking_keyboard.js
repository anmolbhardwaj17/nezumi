// P2-016 cooking by keyboard: real KeyboardEvents (never debug.input) finish Cheese Rind Ramen at B or better. The script
// plays like a player who reads the screen: E on each chop beat, E held to keep the heat in the sweet band (let go early,
// the flame lags), Space as the season needle crosses the salt mark, Enter to close the final card. Timing comes from
// debug.ui('cooking') once per render frame (the page is in lockstep: a fixed 1/60 s of cooking per frame). A key goes
// down between two frames, so the press is judged at the time shown on the frame before it. Page-side: async body.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ck = () => D.ui('cooking');
const key = (type, code) => window.dispatchEvent(new KeyboardEvent(type, { code, key: code === 'Space' ? ' ' : code.replace('Key', '').toLowerCase(), bubbles: true }));
try {
  await D.loadRegion('den', { time: 'night', weather: 'clear' });
  await S.until('the rat on the ground', () => D.state().player && D.state().player.grounded, 10);
  const opened = D.ui('cookingDemo', { dish: 'cheese_rind_ramen', seed: 4 });
  if (!opened || !opened.open) return fail('cookingDemo did not open');
  note(`steps ${opened.steps.join(', ')}; chop beats ${opened.step.markers.length}`);
  if (!D.clock().paused) return fail('the game is not paused under the cooking');
  // Escape opens the pause menu over the cooking and stops its clock; Escape again goes back to it.
  key('keydown', 'Escape');
  await S.frames(2);
  key('keyup', 'Escape');
  await S.frames(2);
  if (D.ui('state').screen !== 'pause') return fail(`Escape over the cooking opened ${D.ui('state').screen}, not the pause menu`);
  const t0 = ck().t;
  await S.frames(20);
  if (ck().t !== t0) return fail(`the cooking clock ran under the pause menu (${t0} -> ${ck().t})`);
  key('keydown', 'Escape');
  await S.frames(2);
  key('keyup', 'Escape');
  await S.frames(2);
  if (D.ui('state').screen !== 'cooking' || !D.clock().paused) return fail(`after the pause menu: screen ${D.ui('state').screen}, paused ${D.clock().paused}`);
  if (!(ck().t > t0)) return fail('the cooking did not go on after the pause menu');
  note(`pause menu over the cooking: clock held at ${t0.toFixed(3)} s, then on`);
  const held = new Set();
  const down = (code) => {
    if (held.has(code)) return;
    key('keydown', code);
    held.add(code);
  };
  const up = (code) => {
    if (!held.has(code)) return;
    key('keyup', code);
    held.delete(code);
  };
  let tap = null;
  let seasonAim = null;
  let finalState = null;
  let heldFrames = 0;
  for (let f = 0; f < 60 * 120; f++) {
    const s = ck();
    if (!s.open) break;
    if (tap) {
      up(tap);
      tap = null;
    } else if (s.phase === 'done') {
      finalState = s;
      if (s.canClose) {
        down('Enter');
        tap = 'Enter';
      }
    } else if (s.phase === 'play') {
      const st = s.step;
      const half = s.dt / 2 + 1e-6;
      if (st.kind === 'chop') {
        const m = st.markers.find((x) => x.result === null);
        if (m && m.t - st.t <= half) {
          down('KeyE');
          tap = 'KeyE';
        }
      } else if (st.kind === 'heat') {
        const mid = (st.band.lo + st.band.hi) / 2;
        if (st.heat + st.rate * 0.22 < mid) down('KeyE');
        else up('KeyE');
        if (held.has('KeyE')) heldFrames++;
      } else if (st.kind === 'season') {
        if (st.current < st.shakes.length && st.t >= st.settleUntil) {
          if (!seasonAim || seasonAim.k !== st.current) seasonAim = { k: st.current, t: st.nextPass };
          if (seasonAim.t - st.t <= half) {
            down('Space');
            tap = 'Space';
          }
        }
      }
    } else up('KeyE');
    await S.frames(1);
  }
  for (const c of [...held]) up(c);
  if (ck().open) return fail(`still cooking after 120 s of frames (phase ${ck().phase}, step ${ck().index})`);
  if (!finalState) return fail('never saw the final card');
  const res = finalState.results.map((r) => `${r.kind} ${r.grade} ${r.score.toFixed(2)} ${JSON.stringify(r.counts)}`);
  note(`grade ${finalState.grade} score ${finalState.score.toFixed(3)}: ${res.join('; ')}; heat key held ${heldFrames} frames`);
  if (!['S', 'A', 'B'].includes(finalState.grade)) return fail(`Cheese Rind Ramen by keyboard got ${finalState.grade}`);
  if (finalState.results.length !== 3) return fail(`${finalState.results.length} step results`);
  if (!(heldFrames > 30)) return fail('the heat key was never held');
  if (D.clock().paused) return fail('the game stayed paused after closing');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
