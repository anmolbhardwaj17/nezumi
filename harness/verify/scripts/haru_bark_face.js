// A reaction bark in a mission (P6-003). Page-side. Waits for the story lines to clear, sends the near miss event, and checks
// the line goes through the bark path, Haru's face takes its emotion, and a second event inside the 20 s gap says nothing.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const idle = () => D.region('ratIdle');
const lines = () => D.events().filter((e) => e.type === 'dialogue:line');
const haru = () => lines().filter((e) => String(e.data.dialogue).startsWith('HARU_bark_haru_'));
const problems = [];
try {
  // The opening talk first: a bark is dropped under a story line.
  await S.waitSim(1);
  await S.until('a quiet moment', () => {
    const e = D.events().filter((x) => x.type === 'dialogue:line' || x.type === 'dialogue:end').at(-1);
    return !e || (e.type === 'dialogue:end' && S.clock().t - e.t > 1);
  }, 40, { ctx: () => JSON.stringify(D.events().filter((x) => x.type === 'dialogue:line').at(-1)?.data ?? null) });
  D.region('ratIdle', { nearMiss: true });
  await S.until('the bark line', () => haru().length > 0, 4);
  await S.frames(10);
  const l = haru().at(-1);
  log.push(`line ${l.data.dialogue}: ${l.data.text}, face ${idle().face}`);
  if (idle().face !== 'scared') problems.push(`face ${idle().face} on a nervous line`);
  await window.__shot('haru_bark_face');
  const n = haru().length;
  D.region('ratIdle', { nearMiss: true });
  await S.waitSim(4);
  if (haru().length !== n) problems.push('a second bark inside the gap');
  await S.until('the face back to neutral', () => idle().face === 'neutral', 6, { ctx: () => idle().face });
  return { ok: problems.length === 0, reason: problems.join('; '), log };
} catch (e) {
  return { ok: false, reason: String(e && e.message), log };
}
