// P6-012 M41 "Sirens" from a checkpoint (page side: the body of an async function; lockstep). The scenario starts M41 at the
// checkpoint in window.__m41From.cp (1 cp_kitchen, 2 cp_arcade, 3 cp_walkway) and the real bot (M41.solution.ts, input only)
// plays on from the step labelled window.__m41From.label to the end of the run: the kitchen's counter leg and the arcade
// (m41_from_kitchen), the arcade's route E (m41_from_arcade). It checks the run completes, the scroll and Kobu came back with
// the checkpoint's load (the scroll in the mouth, Kobu behind), and quotes the bot's detections, Kobu's sightings and the
// mission timeline. The full run from the den is `verify --mission M41`.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const M = () => D.mission('state');
const from = window.__m41From || { cp: 2, label: 'the walkway objective' };
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const m0 = M();
note(`start: ${m0.id} checkpoint ${m0.checkpoint} objective ${m0.objective?.id} region ${D.state().region}`);
await S.until('the scroll in the mouth and Kobu behind', () => D.state().player?.carrying === 'oath_scroll' && !!D.region('escort'), 10, { wallMs: 30000 });
const k = D.region('escort');
note(`scroll ${D.state().player.carrying}, Kobu ${k ? `${k.state} gap ${k.gap}` : 'none'}`);
const res = await D.autopilot('M41', { timeScale: 2, timeoutMs: 600000, resumeAt: from.label });
note(`bot: ${JSON.stringify({ ok: res.ok, reason: res.reason, detections: res.detections })}`);
if (!res.ok) {
  note(`bot steps: ${(res.steps || []).slice(-30).join(' | ')}`);
  return fail(`the bot did not finish from ${m0.checkpoint}: ${res.reason}`);
}
const tl = D.events().filter((e) => ['objective_complete', 'checkpoint', 'escort_spotted', 'detected'].includes(e.type) || (e.type === 'mission:event' && ['escort_spotted', 'detected'].includes(e.data?.type)));
note(`timeline: ${tl.map((e) => `${e.t.toFixed(1)} ${e.type} ${e.data?.id ?? e.data?.type ?? ''}`).join(', ')}`);
return { ok: M().status === 'complete', reason: M().status === 'complete' ? undefined : `mission ${M().status}`, log, summary: { checkpoint: m0.checkpoint, detections: res.detections } };
