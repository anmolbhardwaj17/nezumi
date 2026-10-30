// P5-053 the optional goal and the records before play, in the den hub. Debug only to get there (reset the save, a debug
// save with M01, M02 and M04 done and their records, the hub entry); the walk, the talk and the card pages are input.
// - Ginko's card for the next job (M05) shows an "Extra" line with its optional goal under the first objective, word for
//   word as the HUD and the results say it (shot brief_extra).
// - Mission select rows show the best grade, best time and hidden cheese found, a green tick for an optional goal done
//   (M02 here), and the focused row's help spells the record out (shot select_records).
// Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const den = () => D.ui('den');
const move = (dx, dz) => {
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return D.input('move', [0, 0]);
  const yaw = D.region('cameraYaw');
  const fwd = [Math.sin(yaw), Math.cos(yaw)];
  const right = [-Math.cos(yaw), Math.sin(yaw)];
  D.input('move', [(dx / len) * right[0] + (dz / len) * right[1], (dx / len) * fwd[0] + (dz / len) * fwd[1]]);
};
try {
  D.mission('resetSave');
  D.ui('den', {
    save: {
      completed: ['M01', 'M02', 'M04'],
      cardsSeen: ['ch1_start'],
      records: {
        M01: { bestGrade: 'A', bestTimeSec: 192, cheeseFound: ['m01_c1'], optionalDone: [] },
        M02: { bestGrade: 'S', bestTimeSec: 318, cheeseFound: ['m02_c1', 'm02_c2', 'm02_c3'], optionalDone: ['ghost'] },
        M04: { bestGrade: 'B', bestTimeSec: 471, cheeseFound: [], optionalDone: [] },
      },
    },
  });
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => den().active && ui().screen === 'play' && !ui().loading.visible, 30, { paused: true, wallMs: 60000 });
  // Any den line for this visit first.
  const lineUp = () => {
    const box = document.querySelector('.subtitle-box');
    return !!box && !box.hidden;
  };
  await S.waitSim(0.5);
  await S.until('no line playing', () => !lineUp(), 15, { paused: true, wallMs: 20000 }).catch(() => null);
  const b = den().next;
  note(`next ${JSON.stringify(b)}`);
  if (b.id !== 'M05') return fail(`next job ${b.id}, expected M05`);
  const spot = den().clan.find((c) => c.id === 'ginko');
  const t0 = S.clock().t;
  let ok = false;
  try {
    while (S.clock().t - t0 < 12) {
      const p = D.state().player.pos;
      const d = Math.hypot(spot.pos[0] - p[0], spot.pos[2] - p[2]);
      if ((ui().hud.prompt || '').includes('Talk to Ginko') && d < spot.radius) {
        ok = true;
        break;
      }
      move(spot.pos[0] - p[0], spot.pos[2] + 0.15 - p[2]);
      await S.frames(1);
    }
  } finally {
    D.input('move', null);
  }
  if (!ok) return fail(`no Talk to Ginko prompt: prompt ${ui().hud.prompt}`);
  await S.press('interact');
  await S.until('the briefing card', () => den().card.visible, 3, { paused: true });
  await S.uiIdle('the card to draw in');
  const card = den().card;
  const extra = document.querySelector('.brief-extra');
  note(`card ${card.title}: text ${JSON.stringify(card.text)}`);
  if (!extra || extra.textContent !== 'ExtraThe cat never stirs') return fail(`no Extra line with M05's optional: ${extra && extra.textContent}`);
  await S.shot('brief_extra');
  for (let i = 0; i < 4 && den().card.focus !== 'select'; i++) await S.key('ArrowDown');
  await S.key('Enter');
  await S.until('the mission select page', () => den().card.page === 'mission_select', 2, { paused: true });
  // Focus M02's row: its help spells the record out.
  for (let i = 0; i < 6 && den().card.focus !== 'replay_M02'; i++) await S.key('ArrowDown');
  await S.uiIdle('the page to draw in');
  const items = den().card.items.filter((it) => it.id.startsWith('replay_'));
  note(`rows ${JSON.stringify(items)} footnote ${JSON.stringify(den().card.footnote)}`);
  const m02 = items.find((it) => it.id === 'replay_M02');
  const m04 = items.find((it) => it.id === 'replay_M04');
  if (!m02 || !/^Best S {2}· {2}5:18 {2}· {2}Cheese 3\/\d+$/.test(m02.tag) || m02.tagMark !== 'tick') return fail(`M02 row ${JSON.stringify(m02)}`);
  if (!m04 || !/^Best B {2}· {2}7:51/.test(m04.tag) || m04.tagMark) return fail(`M04 row ${JSON.stringify(m04)}`);
  if (!/Extra goal done/.test(m02.help || '')) return fail(`M02 help ${m02.help}`);
  const tick = document.querySelectorAll('.menu-row .tag-mark.tick').length;
  if (tick !== 1) return fail(`${tick} ticks drawn, expected 1 (M02)`);
  await S.shot('select_records');
  for (let i = 0; i < 3 && den().card.visible; i++) await S.key('Escape');
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
