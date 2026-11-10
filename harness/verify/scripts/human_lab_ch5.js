// human_lab_ch5 (P6-013): the Chapter 5 humans on the human lab floor. Page-side script (async function body),
// window.__nezumi.debug only. Budget (at most 3 draw calls and 25000 triangles each, measured from the scene graph, printed in the
// log), shoes, and the review shots: the Kujo hazmat staff (white suit with yellow tape, hood, clear shield over a half mask) and the dock
// worker (yellow slicker over navy waders, hood over a hard hat; both matched to their portraits in P6-050) each from rat height (rat_34, rat_front, rat_side), full height (sheet, the three quarter view), front, side
// and bust; both walking from rat height; a lineup at rat height and high.
const D = window.__nezumi.debug;
const S = window.__sim;
const R = (cmd, args) => D.region(cmd, args);
const log = [];
const problems = [];
const need = (cond, msg) => { if (!cond) problems.push(msg); };
const shot = async (name, wait = 400) => { await S.waitSim(wait / 1000); await S.shot(name); };
const IDS = ['kujo_staff', 'dock_worker'];

try {
  // 1. Both in a row with the exterminator they are built from: budget, heights, shoes.
  await R('humanLineup', { view: 'rat', pose: 'idle', variants: ['exterminator', ...IDS], spacing: 0.9 });
  const info = await R('humanInfo');
  need(info.humans.length === 3, `lineup has ${info.humans.length} humans, need 3`);
  for (const h of info.humans) {
    const id = h.variant;
    log.push(`${id}: ${h.measured.drawCalls} draw calls, ${h.measured.triangles} triangles (stats ${h.stats.triangles}), height ${h.stats.height.toFixed(3)}, shoe ${h.stats.shoeLength.toFixed(3)} x ${h.stats.shoeWidth.toFixed(3)}, holds [${h.held.join(', ')}]`);
    need(h.measured.drawCalls <= 3, `${id}: ${h.measured.drawCalls} draw calls (max 3)`);
    need(h.measured.triangles <= 25000, `${id}: ${h.measured.triangles} triangles (max 25000)`);
    need(h.stats.shoeLength >= 0.24 && h.stats.shoeLength <= 0.31, `${id}: shoe length ${h.stats.shoeLength}`);
  }
  await shot('human_ch5_lineup_rat', 500);
  await R('humanLineup', { view: 'high', pose: 'idle', variants: ['exterminator', ...IDS], spacing: 0.9 });
  await shot('human_ch5_lineup_high', 500);

  // 2. Each one from rat height and full height: front, side, three quarter (sheet), bust.
  for (const id of IDS) {
    for (const view of ['rat_34', 'rat_front', 'rat_side', 'sheet', 'front', 'side', 'bust', 'face']) {
      await R('humanPose', { variant: id, pose: 'idle', view });
      await shot(`human_ch5_${id}_${view}`, 300);
    }
    // Walking, from rat height and high.
    await R('humanPose', { variant: id, pose: 'walk', view: 'rat_34', phase: 0.25 });
    await shot(`human_ch5_${id}_walk_rat`, 200);
    await R('humanPose', { variant: id, pose: 'walk', view: 'high_34', phase: 0.75 });
    await shot(`human_ch5_${id}_walk`, 200);
  }
  await R('humanLineup', { view: 'rat', pose: 'idle' });
} catch (e) {
  problems.push(`exception: ${e && e.message ? e.message : e}`);
}
return { ok: problems.length === 0, reason: problems.join('; ') || null, log };
