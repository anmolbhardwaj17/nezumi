// human_lab_ch2 (P3-011): the Chapter 2 humans of the Golden Dragon on the human lab floor. Page-side script (async function
// body), window.__nezumi.debug only. Budget (at most 3 draw calls and 25000 triangles each, measured from the scene graph,
// printed in the log), height and shoes, what they hold, and the review shots: each one front, side and sheet (three quarter
// like the portraits), a bust, the staff walking with his ball tray and sweeping, the bagman seated at his desk counting money
// (eyes on the cash, and a glance up) and from the desk top at rat height, the customer seated at a stool.
const D = window.__nezumi.debug;
const S = window.__sim;
const R = (cmd, args) => D.region(cmd, args);
const log = [];
const problems = [];
const need = (cond, msg) => { if (!cond) problems.push(msg); };
const shot = async (name, wait = 400) => { await S.waitSim(wait / 1000); await S.shot(name); };
const IDS = ['staff', 'bagman', 'customer'];

try {
  // 1. The three in a row: budget, bounds, sockets, held items.
  await R('humanLineup', { view: 'rat', pose: 'idle', variants: IDS });
  const info = await R('humanInfo');
  need(info.humans.length === 3, `lineup has ${info.humans.length} humans, need 3`);
  for (const h of info.humans) {
    const id = h.variant;
    log.push(`${id}: ${h.measured.drawCalls} draw calls, ${h.measured.triangles} triangles, height ${h.stats.height.toFixed(3)}, shoe ${h.stats.shoeLength.toFixed(3)} x ${h.stats.shoeWidth.toFixed(3)}, holds [${h.held.join(', ')}]`);
    need(h.measured.drawCalls <= 3, `${id}: ${h.measured.drawCalls} draw calls (max 3)`);
    need(h.measured.triangles <= 25000, `${id}: ${h.measured.triangles} triangles (max 25000)`);
    need(Math.abs(h.stats.height - 1.7) < 0.012, `${id}: height ${h.stats.height}`);
    need(h.stats.shoeLength >= 0.25 && h.stats.shoeLength <= 0.3, `${id}: shoe length ${h.stats.shoeLength}`);
    for (const s of ['handL', 'handR', 'head', 'footL', 'footR']) need(h.sockets.includes(s), `${id}: missing socket ${s}`);
  }
  const byId = Object.fromEntries(info.humans.map((h) => [h.variant, h]));
  need(byId.staff && byId.staff.held.includes('ball_tray'), 'the staff carries a ball tray');
  need(byId.bagman && byId.bagman.held.includes('cash'), 'the bagman holds a roll of notes');
  need(byId.customer && byId.customer.held.length === 0, 'the customer holds nothing');
  await shot('human_ch2_lineup_rat', 500);
  await R('humanLineup', { view: 'high', pose: 'idle', variants: IDS });
  await shot('human_ch2_lineup_high', 500);

  // 2. Each one: front, side, sheet (three quarter like the portrait sheets), bust.
  for (const id of IDS) {
    for (const view of ['front', 'side', 'sheet', 'bust']) {
      await R('humanPose', { variant: id, pose: 'idle', view });
      await shot(`human_ch2_${id}_${view}`, 300);
    }
  }

  // 3. The staff walking his round with the tray, and sweeping up a spill (the broom in his left hand, the tray in his right).
  await R('humanPose', { variant: 'staff', pose: 'walk', view: 'high_34', phase: 0.25 });
  await shot('human_ch2_staff_walk', 200);
  await R('humanIdle', { variant: 'staff', act: 'sweep', t: 2.2, view: 'sweep_34', look: false });
  await shot('human_ch2_staff_sweep', 200);

  // 4. The bagman at his desk: counting (head bowed over the cash), a glance up, and from the desk top beside the cigarette box.
  const sat = await R('humanPose', { variant: 'bagman', pose: 'sit', desk: true, count: 0, view: 'desk_34' });
  need(sat && sat.count === 0, `bagman desk pose: ${JSON.stringify(sat)}`);
  await shot('human_ch2_bagman_counting', 300);
  await R('humanView', { view: 'desk_side' });
  await shot('human_ch2_bagman_counting_side', 200);
  await R('humanView', { view: 'desk_rat' });
  await shot('human_ch2_bagman_counting_rat', 200);
  await R('humanPose', { variant: 'bagman', pose: 'sit', desk: true, count: 1, view: 'desk_34' });
  await shot('human_ch2_bagman_glance', 300);
  await R('humanView', { view: 'desk_rat' });
  await shot('human_ch2_bagman_glance_rat', 200);

  // 5. The customer seated at a stool (hands on the machine's ledge).
  await R('humanPose', { variant: 'customer', pose: 'sit', view: 'high_side' });
  await shot('human_ch2_customer_sit', 300);
  await R('humanLineup', { view: 'rat', pose: 'idle' });
} catch (e) {
  problems.push(`exception: ${e && e.message ? e.message : e}`);
}
return { ok: problems.length === 0, reason: problems.join('; ') || null, log };
