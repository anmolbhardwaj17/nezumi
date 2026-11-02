// P5-021 M35's either-order pair (scenario m35_anyof): the cameras step and Mori's drawer finish the step group in both orders.
// Page side: the body of an async function; lockstep. Staging (quoted): M35 started at cp_entry (the vent taken) twice; Haru put
// by the region's camera placement (no walk: the walks are m35_entry_a and m35_entry_b's); the drawer opened by the heist kit's
// own staging op (`region('heist', {op: 'open', drawer: 'mori'})`, which raises the real `drawer:open`).
//   Order 1 (the drawer first): the drawer opens; the tracker still shows the cameras step open and the drawer done; then Haru
//   stands on hall_end (the cameras timed): the pair is done and the keypad step is current, the pad live with the save's code.
//   Order 2 (the cameras first): Haru stands on hall_end; the drawer step still open; the drawer opens; the keypad step current.
// While both are open the tracker shows them as one pair with "Do either first" (`mission('state').anyOf`).
// FAILS when either order does not end with m35_keypad current, a member finishes the other, or the pad stays dark.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const M = () => D.mission('state');
const summary = { staging: [], orders: [] };
const until = (what, fn, simSec = 6, o = {}) => S.until(what, fn, simSec, { ctx: () => `${M().objective && M().objective.id} done ${M().done.join(' ')}`, ...o });
const fail = (reason) => ({ ok: false, reason, log, summary });
const standOn = async (name) => {
  const a = D.region('anchorPos', { name });
  D.region('cameraPlace', { feet: a, yaw: 0, pitch: 0.2, camYaw: 0 });
  await S.waitSim(0.4);
};
const openDrawer = async () => {
  D.region('heist', { op: 'open', drawer: 'mori' });
  await S.waitSim(0.3);
};
const state = () => {
  const f = M();
  return { current: f.objective && f.objective.id, done: [...f.done], anyOf: f.anyOf ? { hint: f.anyOf.hint, members: f.anyOf.members.map((m) => `${m.id}${m.done ? ' done' : ''}`) } : null };
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  for (const order of ['drawer first', 'cameras first']) {
    D.mission('resetSave');
    D.ui('den', { save: { codes: { evidence_room: '2580' }, cardsSeen: ['ch1_start', 'ch1_complete', 'ch2_start', 'ch2_complete', 'ch3_start', 'ch3_complete', 'ch4_start'] } });
    await D.startMission('M35', { checkpoint: 1 });
    await until('running', () => M().status === 'running' && D.state().player, 30, { paused: true, wallMs: 60000 });
    await until('the loading screen gone', () => !D.ui('state').loading.visible, 10, { paused: true, wallMs: 20000 });
    D.region('aiCones', { on: false });
    await S.waitSim(0.5);
    const row = { order, open: state(), padBefore: D.region('heist').keypads[0].code };
    if (!row.open.anyOf || row.open.anyOf.members.length !== 2) return fail(`${order}: the pair is not shown as one step pair: ${JSON.stringify(row.open)}`);
    if (order === 'drawer first') {
      await openDrawer();
      row.afterFirst = state();
      if (!row.afterFirst.done.includes('m35_drawer') || row.afterFirst.done.includes('m35_cameras')) return fail(`${order}: after the drawer ${JSON.stringify(row.afterFirst)}`);
      await standOn('hall_end');
    } else {
      await standOn('hall_end');
      row.afterFirst = state();
      if (!row.afterFirst.done.includes('m35_cameras') || row.afterFirst.done.includes('m35_drawer')) return fail(`${order}: after hall_end ${JSON.stringify(row.afterFirst)}`);
      await openDrawer();
    }
    await until(`${order}: the keypad step`, () => M().objective && M().objective.id === 'm35_keypad', 3);
    await S.waitSim(0.2);
    row.end = state();
    row.padAfter = D.region('heist').keypads[0].code;
    row.events = D.events().filter((e) => e.type === 'mission:event' && /objective_complete/.test(e.data.type)).slice(-3).map((e) => (e.data.data && e.data.data.id) || e.data.id);
    summary.orders.push(row);
    note(`${order}: ${JSON.stringify(row)}`);
    if (row.padBefore !== null) return fail(`${order}: the pad had a code before the pair (${row.padBefore})`);
    if (row.padAfter !== '2580') return fail(`${order}: the pad did not take the save's code (${row.padAfter})`);
    await S.shot(`m35_anyof_${order.split(' ')[0]}`);
    D.mission('abandon');
  }
  summary.staging.push('M35 at cp_entry twice; Haru placed on hall_end by region(cameraPlace); the drawer opened by region(heist, {op: open})');
  return { ok: true, log, summary };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
