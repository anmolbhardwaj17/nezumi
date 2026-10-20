// human_lab_pest (P3-012): the Chapter 2 exterminator (Kujo Pest Control, M16) and the arcade roof maintenance worker (M18) on
// the human lab floor. Page-side script (async function body), window.__nezumi.debug only. Budget (at most 3 draw calls and
// 25000 triangles each, measured from the scene graph with the worn lamp's cone, printed in the log), height and shoes, what
// they hold, the worn lamp, and the review shots: each one front, side, sheet (three quarter like the portraits) and bust; the
// exterminator spraying and kneeling to lay a bait box (with a rat by it); the maintenance worker looking up at a lamp; both
// lamps' drawn beams in the dark (`humanLights` dims the lab's key and fill).
const D = window.__nezumi.debug;
const S = window.__sim;
const R = (cmd, args) => D.region(cmd, args);
const log = [];
const problems = [];
const need = (cond, msg) => { if (!cond) problems.push(msg); };
const shot = async (name, wait = 400) => { await S.waitSim(wait / 1000); await S.shot(name); };
const IDS = ['exterminator', 'maintenance_worker'];

try {
  // 1. Both in a row: budget, bounds, sockets, held items, the worn lamp.
  await R('humanLineup', { view: 'rat', pose: 'idle', variants: IDS, beam: true, spacing: 1.1 });
  const info = await R('humanInfo');
  need(info.humans.length === 2, `lineup has ${info.humans.length} humans, need 2`);
  for (const h of info.humans) {
    const id = h.variant;
    log.push(`${id}: ${h.measured.drawCalls} draw calls, ${h.measured.triangles} triangles (stats ${h.stats.triangles}), height ${h.stats.height.toFixed(3)}, shoe ${h.stats.shoeLength.toFixed(3)} x ${h.stats.shoeWidth.toFixed(3)}, holds [${h.held.join(', ')}], lamp ${JSON.stringify(h.lamp)}`);
    need(h.measured.drawCalls <= 3, `${id}: ${h.measured.drawCalls} draw calls (max 3)`);
    need(h.measured.triangles <= 25000, `${id}: ${h.measured.triangles} triangles (max 25000)`);
    need(Math.abs(h.stats.height - 1.7) < 0.012, `${id}: height ${h.stats.height}`);
    need(h.stats.shoeLength >= 0.25 && h.stats.shoeLength <= 0.3, `${id}: shoe length ${h.stats.shoeLength}`);
    need(h.lamp && h.lamp.on, `${id}: no worn lamp drawn`);
  }
  const byId = Object.fromEntries(info.humans.map((h) => [h.variant, h]));
  need(byId.exterminator && byId.exterminator.held.includes('spray_wand'), 'the exterminator carries the sprayer wand');
  need(byId.exterminator && byId.exterminator.lamp && byId.exterminator.lamp.bone === 'chest', 'the exterminator wears a chest torch');
  need(byId.maintenance_worker && byId.maintenance_worker.held.includes('lamp_tube'), 'the maintenance worker carries a fluorescent tube');
  need(byId.maintenance_worker && byId.maintenance_worker.lamp && byId.maintenance_worker.lamp.bone === 'head', 'the maintenance worker wears a headlamp');
  await shot('human_pest_lineup_rat', 500);
  await R('humanLineup', { view: 'high', pose: 'idle', variants: IDS, beam: true, spacing: 1.1 });
  await shot('human_pest_lineup_high', 500);

  // 2. Each one: front, side, sheet (three quarter like the portrait sheets), bust.
  for (const id of IDS) {
    for (const view of ['front', 'side', 'sheet', 'bust']) {
      await R('humanPose', { variant: id, pose: 'idle', view });
      await shot(`human_pest_${id}_${view}`, 300);
    }
  }
  // 3. The exterminator's work poses: spraying (the wand at the floor), and down on one knee laying a bait box.
  await R('humanPose', { variant: 'exterminator', pose: 'walk', view: 'high_34', phase: 0.25 });
  await shot('human_pest_exterminator_walk', 200);
  await R('humanPose', { variant: 'exterminator', pose: 'spray', view: 'sheet', t: 1 });
  await shot('human_pest_exterminator_spray', 300);
  await R('humanPose', { variant: 'exterminator', pose: 'spray', view: 'side' });
  await shot('human_pest_exterminator_spray_side', 300);
  const k = await R('humanPose', { variant: 'exterminator', pose: 'kneel', view: 'sheet', bait: true });
  need(k && k.pose === 'kneel', `kneel pose: ${JSON.stringify(k)}`);
  await shot('human_pest_exterminator_kneel', 300);
  await R('humanPose', { variant: 'exterminator', pose: 'kneel', view: 'side', bait: true });
  await shot('human_pest_exterminator_kneel_side', 300);
  await R('humanPose', { variant: 'exterminator', pose: 'kneel', view: 'rat_34', bait: true, rat: true });
  await shot('human_pest_exterminator_kneel_rat', 300);
  // 4. The maintenance worker looking up at a lamp, walking, and his headlamp in the dark.
  await R('humanPose', { variant: 'maintenance_worker', pose: 'lamp', view: 'sheet' });
  await shot('human_pest_maintenance_worker_lamp', 300);
  await R('humanPose', { variant: 'maintenance_worker', pose: 'walk', view: 'high_34', phase: 0.25 });
  await shot('human_pest_maintenance_worker_walk', 200);
  // 5. The worn lamps' beams in the dark (key and fill down): the headlamp and the chest torch from the side and from rat height.
  await R('humanLights', { key: 0.12, fill: 0.15, rim: 0.4 });
  await R('humanPose', { variant: 'maintenance_worker', pose: 'idle', view: 'side' });
  await shot('human_pest_headlamp_beam', 300);
  await R('humanPose', { variant: 'maintenance_worker', pose: 'idle', view: 'rat_34' });
  await shot('human_pest_headlamp_beam_rat', 300);
  await R('humanPose', { variant: 'exterminator', pose: 'idle', view: 'side' });
  await shot('human_pest_torch_beam', 300);
  await R('humanLights', { key: 1, fill: 1, rim: 1 });
  await R('humanLineup', { view: 'rat', pose: 'idle' });
} catch (e) {
  problems.push(`exception: ${e && e.message ? e.message : e}`);
}
return { ok: problems.length === 0, reason: problems.join('; ') || null, log };
