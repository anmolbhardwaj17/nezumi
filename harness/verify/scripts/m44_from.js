// P6-022 M44 "Cages" from a checkpoint (page side: the body of an async function; lockstep). The scenario starts M44 at the checkpoint in
// window.__m44From.cp (1 cp_rain, 2 cp_line) and the real bot (M44.solution.ts, input only) plays on from the step labelled
// window.__m44From.label to the end of the run. It checks what the load staged (wires cut, cages open, the rain, the line, the box blown)
// and that the run completes. The full run from the office is `verify --mission M44`.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(`${S.clock().t.toFixed(2)}s ${s}`);
const M = () => D.mission('state');
const from = window.__m44From || { cp: 2, label: 'by the prisoners' };
const fail = (reason, extra = {}) => ({ ok: false, reason, log, ...extra });
const m0 = M();
note(`start: ${m0.id} checkpoint ${m0.checkpoint} objective ${m0.objective?.id} region ${D.state().region}`);
await S.until('the line in the aisle', () => D.region('prisoners')?.pups?.length === 8, 10, { wallMs: 30000 });
const f = D.region('facility', {});
note(`staged: cages ${f.cagesOpen} doors ${f.cageDoorsOpen} sprinklers ${f.sprinklers?.on} blinded ${JSON.stringify(f.sprinklers?.blinded)} posted ${JSON.stringify(f.sprinklers?.posted)} leaving ${JSON.stringify(f.sprinklers?.leaving)}`);
if (!f.cagesOpen || !f.sprinklers?.on) return fail(`the load did not stage the wires and the rain: ${JSON.stringify(f).slice(0, 300)}`);
await S.shot(`m44_from_cp${from.cp}`);
const res = await D.autopilot('M44', { timeScale: 2, timeoutMs: 400000, resumeAt: from.label });
note(`bot: ${JSON.stringify({ ok: res.ok, reason: res.reason, detections: res.detections })}`);
if (!res.ok) {
  note(`bot steps: ${(res.steps || []).slice(-30).join(' | ')}`);
  return fail(`the bot did not finish from ${m0.checkpoint}: ${res.reason}`);
}
return { ok: M().status === 'complete', reason: M().status === 'complete' ? undefined : `mission ${M().status}`, log, summary: { checkpoint: m0.checkpoint, detections: res.detections } };
