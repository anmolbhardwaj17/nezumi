// P7-352 audio_away: the page leaves (tab hidden, phone app switch) and comes back, during a voiced line with the music on.
// A. hidden + pagehide (CDP-free: a visibility override plus the events the browser fires): within 0.6 s the master gain is 0
//    and the context is suspended, the meter is silent, the voice file is held where it was (its position does not move), the
//    game is on the pause screen. Back (pageshow + visible): the context runs and the master is back up within 0.5 s, the game
//    stays on the pause screen with the voice still held; Resume lets the voice go on from where it stopped (not restarted).
// B. a window blur: on a touch device (coarse pointer) it is the same as hidden; on a desktop it does nothing.
// Run at desktop size and, with touch, at phone size (landscape, a portrait phone shows the rotate prompt) (scenarios audio_away, audio_away_phone).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const st = () => D.audio('state');
const wallNow = () => performance.now() / 1000;
const waitWall = async (what, fn, sec) => {
  const t0 = wallNow();
  for (;;) {
    const v = fn();
    if (v) return { v, sec: wallNow() - t0 };
    if (wallNow() - t0 > sec) throw new Error(`timed out waiting for ${what}`);
    await S.frames(1);
  }
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const setHidden = (hidden) => {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => (hidden ? 'hidden' : 'visible') });
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => hidden });
  document.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event(hidden ? 'pagehide' : 'pageshow'));
};
const coarse = window.matchMedia('(pointer: coarse)').matches;
const paused = () => D.ui('state').pause;

const sayAndPlay = async () => {
  D.ui('say', { id: 'M18_open' });
  // the voice file is playing and has moved a little in (the first line, about 0.5 s in)
  const { v } = await waitWall('the voice file to play', () => (st().away.voicePos > 0.4 ? st().away.voicePos : null), 8);
  return v;
};

try {
  await waitWall('a running AudioContext', () => st().context.created && st().context.state === 'running', 10);
  for (const k of ['sfx', 'ambience']) D.ui('setting', { path: `audio.${k}`, value: 0 });
  await S.frames(3);
  note(`touch ${coarse}, music ${JSON.stringify(st().music.layers.map((l) => l.layer))}`);

  // A. hidden + pagehide during a voiced line.
  const p0 = await sayAndPlay();
  if (paused()) return fail('the pause menu was already up');
  if (st().away.master < 0.99) return fail(`master ${st().away.master} before the page left`);
  await waitWall('the music to be heard', () => st().meter.rmsDb > -70, 4);
  setHidden(true);
  const gone = await waitWall('the master at 0 and the context suspended', () => st().away.master === 0 && st().context.state === 'suspended', 0.8);
  note(`hidden: master 0 and suspended after ${gone.sec.toFixed(2)} s`);
  if (!paused()) return fail('the game did not open the pause screen when the page left');
  if (st().away.phase !== 'away' || !st().away.voiceHeld) return fail(`away state ${JSON.stringify(st().away)}`);
  if (st().meter.running !== false || st().meter.rmsDb > -100) return fail(`the meter hears something while hidden: ${JSON.stringify(st().meter)}`);
  const held = st().away.voicePos;
  await sleep(800);
  const heldLater = st().away.voicePos;
  if (Math.abs(heldLater - held) > 0.03) return fail(`the voice moved while hidden: ${held} to ${heldLater}`);
  if (st().context.state !== 'suspended' || st().away.master !== 0) return fail('sound came back while the page was still hidden');
  note(`voice held at ${held.toFixed(2)} s (was ${p0.toFixed(2)} s at the hide)`);

  setHidden(false);
  const back = await waitWall('the context running and the master up', () => st().context.state === 'running' && st().away.phase === 'active' && st().away.master >= 0.99, 0.5);
  note(`back: sound up after ${back.sec.toFixed(2)} s`);
  if (!paused()) return fail('the pause screen was gone after the page came back');
  if (!st().away.voiceHeld) return fail('the voice line went on under the pause screen');
  await waitWall('the music to be heard again', () => st().meter.running && st().meter.rmsDb > -70, 1.5);
  // Resume: the voice goes on from where it stopped.
  await S.key('Escape');
  await waitWall('the pause screen to close', () => !paused(), 2);
  const { v: moved } = await waitWall('the voice to go on', () => (!st().away.voiceHeld && st().away.voicePos > held + 0.15 ? st().away.voicePos : null), 3);
  if (moved > held + 2.5) return fail(`the voice jumped from ${held} to ${moved}`);
  note(`resumed: voice at ${moved.toFixed(2)} s`);
  D.ui('say', { stop: true });
  await S.frames(3);

  // B. a window blur.
  const q0 = await sayAndPlay();
  window.dispatchEvent(new Event('blur'));
  if (coarse) {
    await waitWall('the blur to silence it', () => st().away.master === 0 && st().context.state === 'suspended', 0.8);
    if (!paused()) return fail('a blur on a touch device did not open the pause screen');
    const h = st().away.voicePos;
    window.dispatchEvent(new Event('focus'));
    const b = await waitWall('the sound back after the focus', () => st().context.state === 'running' && st().away.phase === 'active' && st().away.master >= 0.99, 0.5);
    if (!paused() || !st().away.voiceHeld) return fail('after the focus the pause screen or the held voice was lost');
    note(`blur then focus: silent, then back after ${b.sec.toFixed(2)} s, voice held at ${h.toFixed(2)} s`);
    await S.key('Escape');
    await waitWall('the pause screen to close', () => !paused(), 2);
  } else {
    await sleep(500);
    if (st().away.phase !== 'active' || st().context.state !== 'running' || paused()) return fail('a blur on a desktop must not silence the game');
    window.dispatchEvent(new Event('focus'));
    note('a blur on a desktop leaves the sound alone');
  }
  D.ui('say', { stop: true });
  note(`done, voice of the second line was at ${q0.toFixed(2)} s at the blur`);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
