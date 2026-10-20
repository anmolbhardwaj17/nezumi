// P3-018, after den_denki_workshop.js and a page reload: the save kept the Long line (upgrade built, parts used, 10 cheese)
// and back in the den hub the player's Thread-Line reaches 4 m. Page-side: the body of an async function.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
try {
  const sv = D.mission('save');
  note(`after reload: cheese ${sv.cheese}, parts ${JSON.stringify(sv.parts)}, gadgets ${JSON.stringify(sv.gadgets)}`);
  if (sv.gadgets.upgrades.thread_line_long !== 1) return fail('the Long line is not built after a reload');
  if (JSON.stringify(sv.parts) !== '{}') return fail(`parts after reload ${JSON.stringify(sv.parts)}`);
  if (sv.cheese !== 10) return fail(`cheese after reload ${sv.cheese}`);
  await D.ui('den', { enter: true });
  await S.until('the den hub', () => D.ui('den').active && D.ui('state').screen === 'play' && !D.ui('state').loading.visible, 30, { paused: true, wallMs: 60000 });
  const g = D.region('gadget');
  note(`player gadget ${g.gadget}, range ${g.range}`);
  if (g.gadget !== 'thread_line' || g.range !== 4) return fail(`the player's Thread-Line range after a reload is ${g.range}`);
  return { ok: true, log, summary: { range: g.range } };
} catch (e) {
  return { ok: false, reason: String((e && e.message) || e), log };
}
