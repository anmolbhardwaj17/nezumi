// human_lab_ch3 (P4-014, P4-015): the Chapter 3 humans on the human lab floor. Page-side script (async function body),
// window.__nezumi.debug only. Budget (at most 3 draw calls and 25000 triangles each, measured from the scene graph, printed in the
// log), shoes, what they hold, and the review shots: each one from rat height (rat_34) and full height (sheet), plus front, side
// and bust; the priest and the attendant at work (both hands on the tool); the dogcatcher with the basket; a walking bather from
// rat height; a bather dozing on the changing room bench and woken, looking round; Mori at the bath in his towel.
const D = window.__nezumi.debug;
const S = window.__sim;
const R = (cmd, args) => D.region(cmd, args);
const log = [];
const problems = [];
const need = (cond, msg) => { if (!cond) problems.push(msg); };
const shot = async (name, wait = 400) => { await S.waitSim(wait / 1000); await S.shot(name); };
const IDS = ['priest', 'old_cook', 'dogcatcher', 'attendant', 'bather', 'mori_bath'];
const HOLDS = { priest: 'bamboo_broom', old_cook: 'ladle', dogcatcher: 'catch_pole', attendant: 'deck_brush', bather: 'bath_pail' };

try {
  // 1. All six in a row: budget, heights, shoes, held items.
  await R('humanLineup', { view: 'rat', pose: 'idle', variants: IDS, spacing: 0.9 });
  const info = await R('humanInfo');
  need(info.humans.length === IDS.length, `lineup has ${info.humans.length} humans, need ${IDS.length}`);
  for (const h of info.humans) {
    const id = h.variant;
    log.push(`${id}: ${h.measured.drawCalls} draw calls, ${h.measured.triangles} triangles (stats ${h.stats.triangles}), height ${h.stats.height.toFixed(3)}, shoe ${h.stats.shoeLength.toFixed(3)} x ${h.stats.shoeWidth.toFixed(3)}, holds [${h.held.join(', ')}]`);
    need(h.measured.drawCalls <= 3, `${id}: ${h.measured.drawCalls} draw calls (max 3)`);
    need(h.measured.triangles <= 25000, `${id}: ${h.measured.triangles} triangles (max 25000)`);
    need(h.stats.shoeLength >= 0.24 && h.stats.shoeLength <= 0.31, `${id}: shoe length ${h.stats.shoeLength}`);
    if (HOLDS[id]) need(h.held.includes(HOLDS[id]), `${id} holds ${h.held}, not ${HOLDS[id]}`);
  }
  await shot('human_ch3_lineup_rat', 500);
  await R('humanLineup', { view: 'high', pose: 'idle', variants: IDS, spacing: 0.9 });
  await shot('human_ch3_lineup_high', 500);

  // 2. Each one from rat height and full height, and front, side, bust.
  for (const id of IDS) {
    for (const view of ['rat_34', 'sheet', 'front', 'side', 'bust']) {
      await R('humanPose', { variant: id, pose: 'idle', view });
      await shot(`human_ch3_${id}_${view}`, 300);
    }
  }
  // 3. At work: the priest sweeping, the attendant scrubbing (both hands on the tool), from full height and rat height.
  for (const id of ['priest', 'attendant']) {
    const r = await R('humanPose', { variant: id, pose: 'sweep', view: 'sheet', steps: 150 });
    need(r && r.pose === 'sweep', `${id} sweep pose: ${JSON.stringify(r)}`);
    await shot(`human_ch3_${id}_sweep`, 200);
    await R('humanPose', { variant: id, pose: 'sweep', view: 'front', steps: 170 });
    await shot(`human_ch3_${id}_sweep_front`, 200);
    await R('humanPose', { variant: id, pose: 'sweep', view: 'rat_34', steps: 130 });
    await shot(`human_ch3_${id}_sweep_rat`, 200);
  }
  // 4. The dogcatcher with the basket; the old cook and the priest walking.
  await R('humanPose', { variant: 'dogcatcher', pose: 'idle', view: 'sheet', carry: 'basket' });
  const dc = await R('humanInfo');
  need(dc.humans[0] && dc.humans[0].held.includes('basket'), `the dogcatcher's basket: ${JSON.stringify(dc.humans[0] && dc.humans[0].held)}`);
  log.push(`dogcatcher with the basket: ${dc.humans[0].measured.drawCalls} draw calls, ${dc.humans[0].measured.triangles} triangles`);
  need(dc.humans[0].measured.triangles <= 25000, `dogcatcher with the basket: ${dc.humans[0].measured.triangles} triangles`);
  await shot('human_ch3_dogcatcher_basket', 300);
  await R('humanPose', { variant: 'dogcatcher', pose: 'walk', view: 'rat_34', phase: 0.25, carry: 'basket' });
  await shot('human_ch3_dogcatcher_basket_walk_rat', 200);
  await R('humanPose', { variant: 'old_cook', pose: 'walk', view: 'high_34', phase: 0.25 });
  await shot('human_ch3_old_cook_walk', 200);
  await R('humanPose', { variant: 'priest', pose: 'walk', view: 'high_34', phase: 0.75 });
  await shot('human_ch3_priest_walk', 200);
  // 5. Bathers: walking (rat height and high), dozing on the bench (asleep, then woken and looking round), Mori walking.
  await R('humanPose', { variant: 'bather', pose: 'walk', view: 'rat_34', phase: 0.25 });
  await shot('human_ch3_bather_walk_rat', 200);
  await R('humanPose', { variant: 'bather', pose: 'walk', view: 'high_34', phase: 0.75 });
  await shot('human_ch3_bather_walk', 200);
  const dz = await R('humanPose', { variant: 'bather', pose: 'doze', view: 'sheet', amount: 1 });
  need(dz && dz.pose === 'doze', `doze pose: ${JSON.stringify(dz)}`);
  await shot('human_ch3_bather_doze', 300);
  await R('humanPose', { variant: 'bather', pose: 'doze', view: 'rat_34', amount: 1 });
  await shot('human_ch3_bather_doze_rat', 300);
  await R('humanPose', { variant: 'bather', pose: 'doze', view: 'sheet', amount: 0, look: 1, steps: 160 });
  await shot('human_ch3_bather_awake', 300);
  await R('humanPose', { variant: 'mori_bath', pose: 'walk', view: 'rat_34', phase: 0.25 });
  await shot('human_ch3_mori_bath_walk_rat', 200);
  await R('humanLineup', { view: 'rat', pose: 'idle' });
} catch (e) {
  problems.push(`exception: ${e && e.message ? e.message : e}`);
}
return { ok: problems.length === 0, reason: problems.join('; ') || null, log };
