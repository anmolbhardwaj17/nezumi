// P6-001 audio_chatter: the procedural chatter in the stealth lab (mission LAB), through the real dialogue path (ui('say')).
// Music, effects and ambience are at 0, so the master meter hears only the talk.
// 1. M18_open: Denki's line chatters (speaker, emotion, a high squeak, inside its subtitle), the meter hears it, then Haru's
//    line chatters lower. When the dialogue ends nothing is left playing.
// 2. A line stopped early stops its chatter at once (`chatter:stop`), and the meter falls silent.
// 3. The pause menu stops the chatter: the talk does not run on under it. P7-154: closing the menu resumes the rest of the line.
// 4. The Chatter slider at 0: the line still shows, nothing plays, the meter stays silent. Voice stays apart from it.
// 5. The render never costs a frame: the probe's worst line is under 12 ms.
// P7-351: the game now has voice files for every line, so the check starts with `voiceFiles {on: false}` (every file counts as
// not delivered): the chatter must still work when a voice file is missing. A delivered file silencing the chatter is a unit test (chatter.test.ts).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const fail = (reason) => ({ ok: false, reason, log });
const st = () => D.audio('state');
const set = (k, v) => D.ui('setting', { path: `audio.${k}`, value: v });
const seen = [];
const drain = () => {
  for (const e of D.audio('log').events) if (e.type.startsWith('chatter:')) seen.push(e);
};
const wallNow = () => performance.now() / 1000;
const waitWall = async (what, fn, sec) => {
  const t0 = wallNow();
  for (;;) {
    drain();
    const v = fn();
    if (v) return v;
    if (wallNow() - t0 > sec) throw new Error(`timed out waiting for ${what}`);
    await S.frames(1);
  }
};
const started = (speaker, n = 0) => seen.filter((e) => e.type === 'chatter:start' && e.speaker === speaker)[n];
const silent = () => waitWall('the meter to fall silent', () => st().meter.rmsDb < -70, 5);

try {
  await waitWall('a running AudioContext', () => st().context.created && st().context.state === 'running', 10);
  D.audio('voiceFiles', { on: false });
  for (const k of ['music', 'sfx', 'ambience']) set(k, 0);
  await S.frames(3);
  await silent();
  if (st().volumes.chatter !== 0.7) return fail(`Chatter volume ${st().volumes.chatter}, want the default 0.7`);

  // 1. Two speakers, one dialogue.
  D.ui('say', { id: 'M18_open' });
  const denki = await waitWall("Denki's chatter", () => started('denki'), 5);
  note(`denki ${JSON.stringify(denki)}`);
  if (denki.line !== 'M18_010' || denki.emotion !== 'excited' || denki.timbre !== 'squeak' || denki.pitch < 900) return fail(`Denki's chatter is wrong: ${JSON.stringify(denki)}`);
  if (denki.seconds > denki.limit - 0.1) return fail(`Denki's chatter runs ${denki.seconds} s of a ${denki.limit} s subtitle`);
  const heard = await waitWall('the meter to hear the talk', () => (st().meter.rmsDb > -55 ? st().meter : null), 4);
  note(`meter rms ${heard.rmsDb} dB peak ${heard.peakDb} dB, playing ${JSON.stringify(st().chatter.playing)}`);
  if (heard.peakDb > -3) return fail(`the talk peaks at ${heard.peakDb} dBFS`);
  const haru = await waitWall("Haru's chatter", () => started('haru'), 30);
  note(`haru ${JSON.stringify(haru)}`);
  if (haru.line !== 'M18_020' || haru.pitch >= denki.pitch * 0.7) return fail(`Haru's chatter is not lower than Denki's: ${haru.pitch} against ${denki.pitch}`);
  await waitWall('the dialogue to end', () => !st().music.voiceLine, 40);
  await waitWall('the chatter to end', () => st().chatter.playing === null, 1);
  await silent();
  note(`after the dialogue: ${JSON.stringify(st().chatter)}`);

  // 2. Stopped early.
  seen.length = 0;
  D.ui('say', { id: 'M18_open' });
  await waitWall('a line to play', () => st().chatter.playing, 5);
  D.ui('say', { stop: true });
  const stop = await waitWall('the stop', () => seen.find((e) => e.type === 'chatter:stop'), 1);
  if (st().chatter.playing !== null || !(stop.left > 0.3)) return fail(`stopped early: ${JSON.stringify(stop)} playing ${JSON.stringify(st().chatter.playing)}`);
  await silent();
  note(`stopped ${stop.left} s early, silent again`);

  // 3. The pause menu.
  seen.length = 0;
  D.ui('say', { id: 'M18_open' });
  await waitWall('a line to play', () => st().chatter.playing, 5);
  await S.key('Escape');
  await waitWall('the pause menu', () => D.ui('state').pause, 2);
  const paused = await waitWall('the stop under the pause menu', () => seen.find((e) => e.type === 'chatter:stop'), 1);
  await silent();
  note(`pause stopped it ${paused.left} s early`);
  await S.key('Escape');
  await waitWall('the pause menu to close', () => !D.ui('state').pause, 2);
  // P7-154: the subtitle goes on after the pause, so does the talk: the rest of the same line, from where it stopped.
  if (paused.left > 0.3) {
    const res = await waitWall('the chatter to resume after the pause', () => seen.find((e) => e.type === 'chatter:resume'), 1);
    if (res.offset < 0 || res.line !== 'M18_010' || !st().chatter.playing) return fail(`resume: ${JSON.stringify(res)} playing ${JSON.stringify(st().chatter.playing)}`);
    await waitWall('the meter to hear the rest', () => (st().meter.rmsDb > -55 ? st().meter : null), 2);
    note(`resumed at ${res.offset} s, the meter hears it`);
  } else note(`the line had ${paused.left} s left at the pause: no resume to see`);
  D.ui('say', { stop: true });
  await waitWall('the lines to stop', () => st().chatter.playing === null, 2);
  await silent(); // the resumed talk's reverb tail

  // 4. The slider. The volume reaches the bus on the next frame.
  seen.length = 0;
  set('chatter', 0);
  await S.frames(3);
  if (st().volumes.chatter !== 0 || st().volumes.voice !== 1) return fail(`slider: ${JSON.stringify(st().volumes)}`);
  D.ui('say', { id: 'M18_open' });
  const off = await waitWall('the skipped line', () => seen.find((e) => e.type === 'chatter:start'), 5);
  if (off.skipped !== true || st().chatter.playing !== null) return fail(`at 0: ${JSON.stringify(off)}`);
  if (st().meter.rmsDb > -70) return fail(`at 0 the meter reads ${st().meter.rmsDb} dB`);
  note(`at 0: ${JSON.stringify(off)}; meter ${st().meter.rmsDb} dB`);
  D.ui('say', { stop: true });
  set('chatter', 0.7);

  // 5. Cost.
  const c = st().chatter;
  note(`probe ${JSON.stringify(c)}`);
  if (!(c.lines >= 3) || !(c.msMax < 12)) return fail(`probe: ${JSON.stringify(c)}`);
  for (const [k, v] of [['music', 0.6], ['sfx', 0.9], ['ambience', 0.7]]) set(k, v);
  return { ok: true, log };
} catch (e) {
  return fail(String(e.message ?? e));
}
