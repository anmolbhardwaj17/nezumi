// P7-171 skip offer (Anmol 2026-11-10): after three fails in a row at one checkpoint the caught flow's card offers "Skip this
// part" next to Retry. Page-side script (lockstep); `window.__skipCase` picks the case:
//   M02   (stealth, 1920x1080): from cp_shade, two staged fails ("Fell", no detection) show a plain card; the third shows
//         Retry and Skip this part (shot skip_offer_card_1920x1080). Picked with the keys (ArrowRight, Enter): Haru stands on
//         cp_scraps' anchor with the scraps done, the toast says "Part skipped". One fail there shows no offer (the streak
//         starts again at a new checkpoint). The real bot plays the rest (`resumeAt`), the results show "Skipped 1 part" and
//         grade B (the bot is unseen: an A without the skip) and the save's best grade is B (shot skip_offer_results).
//   card720 (1280x720): the same offer at 720p (shot skip_offer_card_1280x720), Retry picked with Enter: back at cp_shade.
//   M20   (the chase): with the setting off three fails at cp_chase never offer it; on again, a fresh start there, three fails
//         offer it; the skip goes to cp_alley in the back alley, the alley chase running.
//   M49   (the boss): three knock outs in phase 2 offer it; the skip starts phase 3 at cp_phase3 with the fight on. Three more
//         in phase 3 (the last part) offer it again; that skip forces phase 3 done, the finale plays and the mission completes.
//   M02end (P7-429): from cp_hid (the last part: the last scrap, then the drop to the den) three fails offer the skip to the
//         end; it forces the last scrap and the drop, lands Haru in the den by the pantry behind the loading screen, Miso's
//         outro plays and the mission completes (Skipped 1 part, grade capped, the cheese rind in the pantry).
//   M23end (P7-429): from cp_eaves (the last part starts with the cable to the rooftops, another region) the skip lands Haru
//         on the rooftops at the antenna, the outro plays and the mission completes.
// The autopilot never takes the skip: on an automated page the card retries at once unless `ui('retryOffer', {wait: true})`.
const D = window.__nezumi.debug;
const S = window.__sim;
const CASE = window.__skipCase || 'M02';
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(1)}s ${s}`);
const fail = (reason, extra = {}) => ({ ok: false, reason: `${CASE}: ${reason}`, log, ...extra });
const ui = () => D.ui('state');
const M = () => D.mission('state');
const wall = (ms) => ({ paused: true, wallMs: ms });
const until = async (label, fn, simSec, ms = 20000) => {
  await S.until(label, fn, simSec, wall(ms));
};
const fadeNow = () => {
  const el = document.getElementById('fade-overlay');
  return el ? Number(getComputedStyle(el).opacity) || 0 : 0;
};
// P2B-116 (catchlint): a still after a staged fail either waits for the black to clear (`clearShot`) or is the offer card on
// the black while the flow waits for the pick (`cardShot` checks the wait).
const clearShot = async (name) => {
  await S.until(`the black overlay clear for ${name}`, () => fadeNow() <= 0.01, 5, wall(10000));
  return S.shot(name);
};
const cardShot = async (name) => {
  const c = ui().retryCard;
  if (!c || !c.choosing || ui().retry.phase !== 'choice') throw new Error(`${name}: the flow is not waiting on the offer (${JSON.stringify(ui().retry)})`);
  return S.shot(name);
};
const key = async (code) => {
  window.dispatchEvent(new KeyboardEvent('keydown', { code, key: code, bubbles: true }));
  await new Promise((r) => setTimeout(r, 80));
  window.dispatchEvent(new KeyboardEvent('keyup', { code, key: code, bubbles: true }));
  await new Promise((r) => setTimeout(r, 80));
};
const events = (type, since) => D.events().filter((e) => e.type === 'mission:event' && e.data && e.data.type === type && e.t >= since).map((e) => e.data.data || e.data);
// P7-204: the runtime's own events (a mission script raises a `retry` of its own on a restart, tagged `script`).
const runtimeEvents = (type, since) => events(type, since).filter((d) => d.script !== true);
const near = (name, r = 0.6) => {
  const a = D.region('anchorPos', { name });
  const p = D.state().player && D.state().player.pos;
  if (!a || !p) return { ok: false, a, p };
  const d = Math.hypot(a[0] - p[0], a[2] - p[2]);
  return { ok: d <= r && Math.abs(a[1] - p[1]) < 0.5, d: Math.round(d * 100) / 100, a, p };
};

/** One staged fail; returns the card as it showed. A card with the offer is left waiting (the caller picks). */
async function failOnce(reason, expectOffer) {
  const t0 = S.clock().t;
  D.mission('fail', { reason });
  if (expectOffer) {
    await until('the offer waits on the black', () => ui().retryCard && ui().retryCard.choosing === true && fadeNow() > 0.98, 6, 20000);
    await S.until('the card faded in', () => Number(getComputedStyle(document.getElementById('retry-card')).opacity) > 0.98, 2, wall(4000));
    return ui().retryCard;
  }
  let card = null;
  await until('the card on the black', () => {
    const c = ui().retryCard;
    if (c) card = c;
    return !!c || (ui().retry.phase === 'idle' && M().status === 'running' && S.clock().t > t0 + 0.2);
  }, 6, 20000);
  await until('the flow done', () => ui().retry.phase === 'idle' && M().status === 'running', 6, 20000);
  const r = runtimeEvents('retry', t0).at(-1);
  note(`fail ${reason}: streak ${r && r.streak} offered ${r && r.skipOffered} card ${JSON.stringify(card && { offer: card.offer, back: card.back })}`);
  if (!r) throw new Error(`no retry event after the fail`);
  if (typeof r.streak !== 'number' || r.streak < 1 || typeof r.skipOffered !== 'boolean') throw new Error(`the retry event does not carry the streak and the offer (${JSON.stringify(r)})`);
  if (r.skipOffered || (card && card.offer)) throw new Error(`the skip was offered on fail ${r.streak} (${JSON.stringify(card)})`);
  return card;
}

/** Fails `n` times with no offer expected, then once more expecting it. */
async function toOffer(reason, plain) {
  for (let i = 0; i < plain; i++) await failOnce(reason, false);
  const card = await failOnce(reason, true);
  note(`offer card ${JSON.stringify(card)}`);
  if (!card.offer || card.focus !== 'retry') throw new Error(`the offer card is wrong: ${JSON.stringify(card)}`);
  const ev = events('skip_offer', 0).at(-1);
  note(`skip_offer event ${JSON.stringify(ev)}`);
  if (!ev || ev.streak < 3) throw new Error(`no skip_offer event with a streak of 3 (${JSON.stringify(ev)})`);
  return card;
}

/** The card's layout: both buttons on screen, side by side, clear of each other, the text above them. */
function cardLayout(card) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const b = card.buttons;
  const ok = (r) => r && r[0] >= 16 && r[2] <= vw - 16 && r[1] >= 0 && r[3] <= vh && r[2] - r[0] >= 140 && r[3] - r[1] >= 40;
  if (!ok(b.retry) || !ok(b.skip)) return `buttons off screen or small (${JSON.stringify(b)} in ${vw}x${vh})`;
  if (b.retry[2] > b.skip[0] && b.retry[3] > b.skip[1] && b.skip[3] > b.retry[1]) return `the buttons overlap (${JSON.stringify(b)})`;
  const step = document.querySelector('.retry-card-step').getBoundingClientRect();
  if (step.bottom > Math.min(b.retry[1], b.skip[1])) return `the step line runs into the buttons`;
  return null;
}

async function pickSkip() {
  await new Promise((r) => setTimeout(r, 400)); // past the card's arming time (a held jump must not pick)
  await key('ArrowRight');
  if (ui().retryCard.focus !== 'skip') throw new Error(`ArrowRight did not move the focus to Skip (${JSON.stringify(ui().retryCard)})`);
  const t0 = S.clock().t;
  await key('Enter');
  await until('the skip done', () => ui().retry.phase === 'idle' && M().status === 'running', 10, 40000);
  const sk = events('skipped', t0).at(-1);
  note(`skipped ${JSON.stringify(sk)}; flow ${JSON.stringify(ui().retry.last && ui().retry.last.offer)}; toast ${JSON.stringify([ui().hud.toast, ui().hud.toastSub])}`);
  if (!sk) throw new Error('no skipped event');
  if (!ui().retry.last.offer || ui().retry.last.offer.choice !== 'skip') throw new Error(`the flow did not record the skip (${JSON.stringify(ui().retry.last)})`);
  return sk;
}

try {
  D.ui('retryOffer', { wait: true });
  D.ui('setting', { path: 'gameplay.offerSkip', value: true });
  if (CASE === 'M02' || CASE === 'card720') {
    D.mission('resetSave');
    await D.startMission('M02', { checkpoint: 1 });
    await until('M02 running at cp_shade', () => M().status === 'running' && M().checkpoint === 'cp_shade' && D.state().player && D.state().player.grounded, 20, 60000);
    await S.waitSim(0.8);
    const card = await toOffer('fell_off', 2);
    const bad = cardLayout(card);
    if (bad) return fail(bad);
    const size = `${window.innerWidth}x${window.innerHeight}`;
    await cardShot(`skip_offer_card_${size}`);
    if (CASE === 'card720') {
      await new Promise((r) => setTimeout(r, 400));
      await key('Enter');
      await until('the retry done', () => ui().retry.phase === 'idle' && M().status === 'running', 10, 40000);
      if (M().checkpoint !== 'cp_shade' || M().skipped !== 0) return fail(`Retry did not go back to cp_shade (${M().checkpoint}, skipped ${M().skipped})`);
      note(`Retry picked: back at ${M().checkpoint}, streak ${JSON.stringify(M().failStreak)}`);
      return { ok: true, log };
    }
    await pickSkip();
    const at = near('floor_drain');
    const st = M();
    note(`after the skip: checkpoint ${st.checkpoint}, objective ${st.objective && st.objective.id}, done ${JSON.stringify(st.done)}, skipped ${st.skipped}, at floor_drain ${JSON.stringify(at)}, save resume ${JSON.stringify(D.mission('save').resume)}`);
    if (st.checkpoint !== 'cp_scraps' || !st.done.includes('m02_scraps') || st.skipped !== 1) return fail('the skip did not land at cp_scraps with the scraps done');
    if (!at.ok) return fail(`Haru is not on cp_scraps' anchor (${JSON.stringify(at)})`);
    // A new checkpoint: the streak starts again, one fail offers nothing.
    await S.waitSim(0.5);
    await failOnce('fell_off', false);
    if (!M().failStreak || M().failStreak.count !== 1 || M().failStreak.checkpoint !== 'cp_scraps') return fail(`the streak did not start again at cp_scraps (${JSON.stringify(M().failStreak)})`);
    D.ui('retryOffer', { wait: false });
    const res = await D.autopilot('M02', { timeScale: 2, timeoutMs: 400000, resumeAt: 'the lid objective' });
    note(`bot ${JSON.stringify(res)}`);
    if (!res.ok) return fail(`the bot did not finish from cp_scraps: ${res.reason}`);
    await until('the results', () => ui().results && ui().results.visible !== false && document.querySelector('.results-row[data-row="skipped"]'), 20, 60000);
    const r = M().results;
    const row = document.querySelector('.results-row[data-row="skipped"]');
    const saved = D.mission('save').missions.M02;
    note(`results: grade ${r.grade}, skipped ${r.skipped}, detections ${r.detections}, optional ${JSON.stringify(r.optional)}, row "${row && row.textContent}", save ${JSON.stringify(saved && { completed: saved.completed, bestGrade: saved.bestGrade })}`);
    if (r.skipped !== 1 || !row || !/Skipped 1 part/.test(row.textContent)) return fail('the results do not say Skipped 1 part');
    // P7-204: the term and the value read as separate words in the DOM text, and sit apart on screen.
    const rowText = row.textContent.replace(/\s+/g, ' ').trim();
    const dt = row.querySelector('dt').getBoundingClientRect();
    const dd = row.querySelector('dd').getBoundingClientRect();
    note(`skipped row text "${rowText}", term ${Math.round(dt.left)}..${Math.round(dt.right)}, value ${Math.round(dd.left)}..${Math.round(dd.right)}`);
    if (!/^Skipped 1 part Grade up to B$/.test(rowText)) return fail(`the skipped row reads "${rowText}"`);
    if (dd.left - dt.right < 12) return fail(`the skipped row's term and value run together on screen (${Math.round(dd.left - dt.right)} px apart)`);
    if (r.grade === 'S' || r.grade === 'A') return fail(`the grade ${r.grade} is not capped`);
    if (r.detections <= 2 && r.grade !== 'B') return fail(`with ${r.detections} detections the grade should be B, is ${r.grade}`);
    if (!saved || saved.completed !== true || saved.bestGrade !== r.grade) return fail(`the save does not hold the capped grade (${JSON.stringify(saved)})`);
    await new Promise((res2) => setTimeout(res2, 2500)); // the reveal
    await clearShot('skip_offer_results');
    return { ok: true, log };
  }
  if (CASE === 'M02end' || CASE === 'M23end') {
    const m = CASE === 'M02end'
      ? { id: 'M02', cp: 3, cpId: 'cp_hid', from: 'ramen_kitchen', to: 'den', steps: ['m02_last', 'm02_drop'], end: 'm02_end' }
      : { id: 'M23', cp: 4, cpId: 'cp_eaves', from: 'inari_shrine', to: 'rooftops', steps: ['m23_cable'], end: 'm23_end' };
    D.mission('resetSave');
    await D.startMission(m.id, { checkpoint: m.cp });
    await until(`${m.id} running at ${m.cpId}`, () => M().status === 'running' && M().checkpoint === m.cpId && D.state().player && D.state().player.grounded && !ui().loading.visible, 30, 90000);
    await S.waitSim(0.8);
    const card = await toOffer('fell_off', 2);
    const ev = events('skip_offer', 0).at(-1);
    if (ev.to !== 'end' || ev.region !== m.to || JSON.stringify(ev.steps) !== JSON.stringify(m.steps)) return fail(`the last part offer is wrong (${JSON.stringify(ev)})`);
    const bad = cardLayout(card);
    if (bad) return fail(bad);
    await cardShot(`skip_offer_end_card_${m.id}_${window.innerWidth}x${window.innerHeight}`);
    const logBefore = (ui().loadingLog || []).length;
    await pickSkip();
    const loads = (ui().loadingLog || []).slice(logBefore);
    note(`loads after the skip: ${JSON.stringify(loads.map((l) => ({ region: l.region, kind: l.kind, shown: l.shown, quiet: l.quiet })))}`);
    if (D.state().region !== m.to) return fail(`the skip did not land in ${m.to} (${D.state().region})`);
    const into = loads.find((l) => l.region === m.to);
    if (!into || !into.shown) return fail(`the change of place to ${m.to} had no loading screen (${JSON.stringify(loads)})`);
    const st = M();
    note(`after the skip: region ${D.state().region}, objective ${st.objective && st.objective.id}, done ${JSON.stringify(st.done)}, skipped ${st.skipped}, toast ${JSON.stringify([ui().hud.toast, ui().hud.toastSub])}`);
    if (!m.steps.every((id) => st.done.includes(id))) return fail(`the forced steps are not done (${JSON.stringify(st.done)})`);
    if (st.status === 'running' && (!st.objective || st.objective.id !== m.end)) return fail(`the closing story is not next (${st.objective && st.objective.id})`);
    await until('the outro playing', () => D.state().cutscene || M().status === 'complete', 30, 90000);
    note(`outro: ${JSON.stringify(ui().cutscene && ui().cutscene.id)}`);
    if (D.state().cutscene) {
      await S.waitSim(1.5);
      await clearShot(`skip_offer_end_land_${m.id}`);
    }
    await until('the mission complete', () => M().status === 'complete', 120, 240000);
    await until('the results', () => ui().results && ui().results.visible !== false && document.querySelector('.results-row[data-row="skipped"]'), 30, 90000);
    const r = M().results;
    const saved = D.mission('save');
    note(`results: grade ${r.grade}, skipped ${r.skipped}, optional ${JSON.stringify(r.optional)}, ingredients ${JSON.stringify(saved.ingredients || saved.pantry || null)}`);
    if (r.skipped !== 1 || r.grade === 'S' || r.grade === 'A') return fail(`results not capped (${JSON.stringify({ grade: r.grade, skipped: r.skipped })})`);
    if (!saved.missions[m.id] || saved.missions[m.id].completed !== true) return fail(`the save does not hold ${m.id} completed`);
    if (m.id === 'M02' && !JSON.stringify(saved).includes('cheese_rind')) return fail('the skip lost the cheese rind (not in the save)');
    return { ok: true, log };
  }
  if (CASE === 'M20') {
    D.ui('setting', { path: 'gameplay.offerSkip', value: false });
    await D.startMission('M20', { checkpoint: 2 });
    await until('M20 at cp_chase', () => M().status === 'running' && M().checkpoint === 'cp_chase', 20, 60000);
    await S.waitSim(0.8);
    for (let i = 0; i < 3; i++) await failOnce('thief_lost', false);
    note(`setting off: 3 fails, streak ${JSON.stringify(M().failStreak)}, no offer`);
    D.ui('setting', { path: 'gameplay.offerSkip', value: true });
    await D.startMission('M20', { checkpoint: 2 });
    await until('M20 at cp_chase again', () => M().status === 'running' && M().checkpoint === 'cp_chase' && M().failStreak === null, 20, 60000);
    await S.waitSim(0.8);
    await toOffer('thief_lost', 2);
    await pickSkip();
    await until('the back alley', () => D.state().region === 'back_alley' && D.state().player && D.state().player.grounded, 10, 40000);
    await S.waitSim(1);
    const st = M();
    const at = near('arcade_step'); // P7-204: M20's cp_alley lands clear of the arcade's back door (was arcade_back)
    note(`after the skip: region ${D.state().region}, checkpoint ${st.checkpoint}, objective ${st.objective && st.objective.id}, at arcade_step ${JSON.stringify(at)}`);
    if (st.checkpoint !== 'cp_alley' || !st.objective || st.objective.id !== 'm20_alley' || !at.ok) return fail('the skip did not start the alley chase at cp_alley');
    // P7-204: the landing's camera frames Haru clearly (on arcade_back the arcade's back door, ajar, stood between the lens and
    // him): no dither on him, nothing drawn on the line, the arm not cut short and no lift, the wall not filling the frame.
    const ci = D.region('cameraInfo');
    note(`landing camera: aim ${JSON.stringify(ci.respawnAim)}, length ${ci.length && ci.length.toFixed(2)}, lift ${ci.lift}, dither ${ci.ditherOn} (${ci.dither}), drawn ${JSON.stringify(ci.drawn && ci.drawn.blocked)}, shares ${JSON.stringify(ci.shares)}`);
    if (ci.lift > 0.05) return fail(`the landing's camera is lifted (${ci.lift})`);
    if (ci.ditherOn || (ci.drawn && ci.drawn.blocked)) return fail(`Haru is in the dither at the landing (dither ${ci.dither}, drawn ${JSON.stringify(ci.drawn)})`);
    if (ci.length < 0.4) return fail(`the landing's camera hugs Haru (arm ${ci.length})`);
    if (ci.shares && ci.shares.area > 0.6) return fail(`a wall fills the landing's frame (area share ${ci.shares.area})`);
    await clearShot('skip_offer_m20_alley');
    return { ok: true, log };
  }
  if (CASE === 'M49') {
    await D.startMission('M49', { checkpoint: 2 });
    await until('M49 phase 2', () => M().status === 'running' && M().objective && M().objective.id === 'm49_phase2' && !D.state().cutscene, 30, 90000);
    await until('the fight on', () => { const f = D.region('shiroFight'); return !!(f && f.brain); }, 20, 60000);
    await S.waitSim(0.8);
    await toOffer('knockout', 2);
    await pickSkip();
    await until('phase 3 and the fight on', () => M().objective && M().objective.id === 'm49_phase3' && (() => { const f = D.region('shiroFight'); return !!(f && f.brain); })(), 30, 90000);
    note(`after the skip: checkpoint ${M().checkpoint}, objective ${M().objective.id}, at phase3_start ${JSON.stringify(near('phase3_start', 1.5))}`);
    if (M().checkpoint !== 'cp_phase3') return fail(`not at cp_phase3 (${M().checkpoint})`);
    await S.waitSim(0.8);
    // The last part: no checkpoint after it, the skip forces phase 3 done and the finale plays.
    await toOffer('knockout', 2);
    if (events('skip_offer', 0).at(-1).to !== 'end') return fail('the last part offer does not go to the end');
    await pickSkip();
    await until('the finale', () => D.state().cutscene || M().status === 'complete', 30, 90000);
    note(`finale: objective ${M().objective && M().objective.id}, cutscene ${JSON.stringify(ui().cutscene && ui().cutscene.id)}`);
    await until('the mission complete', () => M().status === 'complete', 120, 240000);
    const r = M().results;
    note(`M49 results: grade ${r.grade}, skipped ${r.skipped}, optional ${JSON.stringify(r.optional)}`);
    if (r.skipped !== 2 || r.grade === 'S' || r.grade === 'A' || (r.optional && r.optional.done)) return fail(`M49 results not capped (${JSON.stringify(r)})`);
    return { ok: true, log };
  }
  return fail(`unknown case ${CASE}`);
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
} finally {
  D.ui('retryOffer', { wait: false });
}
