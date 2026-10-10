// P2-026 shots of the den hub at 1280 x 720 (staging by debug: the save, the hub entry, Haru put a step in front of each
// clan member; the talks themselves are input). den_hub_miso: Obaa Miso's stove line; den_hub_rank: Tetsu's rank line with
// the rank and cheese corner. Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const den = () => D.ui('den');

/** Talk to a clan member from a spot in front of them; waits until their line is on screen. */
const talk = async (spot, who, name, line) => {
  D.respawn(spot);
  await S.until('Haru on the ground', () => D.state().player && D.state().player.grounded, 5);
  await S.until(`the Talk to ${name} prompt`, () => (ui().hud.prompt || '').includes(`Talk to ${name}`), 3);
  const t0 = S.clock().t;
  await S.press('interact');
  await S.until(`${name}'s line`, () => D.events().some((e) => e.type === 'dialogue:line' && e.t >= t0 && e.data && e.data.line === line), 4);
  const talks = den().talks.filter((t) => t.who === who);
  note(`${who}: ${JSON.stringify(talks[talks.length - 1])}`);
  // Let the camera ease into the subtitle framing and the box fade in.
  await S.waitSim(0.8);
};

try {
  D.mission('resetSave');
  // A save between missions: M01 done (Pup rank, 10 cheese from it).
  await D.startMission('M01');
  await S.until('M01 running', () => D.mission('state').status === 'running', 20);
  for (const id of ['m01_move', 'm01_climb', 'm01_squeeze', 'm01_pipe', 'm01_pups']) {
    D.mission('complete', { id });
    await S.frames(2);
  }
  await S.until('the finale', () => D.mission('state').objective && D.mission('state').objective.id === 'm01_end', 10);
  for (let i = 0; i < 60 && D.mission('state').status !== 'complete'; i++) {
    D.mission('skipDialogue');
    await S.frames(3);
  }
  await S.until('the results screen', () => ui().screen === 'results', 6, { paused: true });
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  if (ui().screen !== 'play') return fail(`screen ${ui().screen}`);

  await talk('hub_at_miso', 'miso', 'Obaa Miso', 'CH1_240');
  if (!document.querySelector('.subtitle-box') || document.querySelector('.subtitle-box').hidden) return fail('no subtitle for Miso');
  if (!den().talkCamera) return fail('no talk two-shot while Miso speaks');
  await S.shot('den_hub_miso');
  // Her line ends before Tetsu is asked (a talk never cuts a line on screen).
  await S.until('Miso to finish', () => D.events().some((e) => e.type === 'dialogue:end' && e.data && e.data.id === 'CH1_den_miso_stove'), 10);
  await S.waitSim(0.3);

  await talk('hub_at_tetsu', 'tetsu', 'Tetsu', 'CH1_210');
  const c = den().corner;
  note(`corner ${JSON.stringify(c)}`);
  if (!c.visible || c.rank !== 'Pup') return fail(`corner ${JSON.stringify(c)}`);
  await S.shot('den_hub_rank');
  if (!den().talkCamera) return fail('no talk two-shot while Tetsu speaks');
  // His line ends and the follow camera comes back before the phone part opens Ginko's card.
  await S.until('Tetsu to finish', () => D.events().some((e) => e.type === 'dialogue:end' && e.data && e.data.id === 'CH1_den_tetsu_pup'), 10);
  await S.until('the follow camera back', () => den().talkCamera === null, 2);
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack.split('\n').slice(0, 3).join(' | ') : e));
}
