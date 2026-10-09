// tuning_panel (P2-101, TECH.md "Movement presets"). Page side, after the scenario pressed F8 (a real key press). The ?debug=1
// movement tuning panel: closed until the key, then it shows the active preset and every value with a number field and a
// slider. The script picks Weighty in the panel, measures the walk's time to 90% (moveMetrics, input only), types a new
// ground ease value into the panel's number field, measures again without a reload, closes the panel with the key and puts
// the default preset back.
const D = window.__nezumi.debug;
const S = window.__sim;
const DT = 1 / 60;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const panel = () => document.getElementById('debug-tuning-panel');
const shown = () => !!panel() && getComputedStyle(panel()).display !== 'none';
const walkT90 = async () => {
  D.input('move', [0, 0]);
  D.respawn('s_run_lane');
  const t = D.region('simHold').t;
  await S.holdAt(t + 0.5);
  D.region('moveMetrics', { start: true });
  D.input('move', [0, 1]);
  await S.holdAt(D.region('simHold').t + 1.0);
  D.input('move', [0, 0]);
  const r = D.region('moveMetrics', { stop: true });
  S.release();
  return r.summary.timeTo90;
};
try {
  if (!panel()) return fail('no tuning panel element with ?debug=1');
  if (!shown()) return fail('F8 did not open the tuning panel');
  const def = D.region('movePreset').default;
  const btn = panel().querySelector('button[data-id="preset_weighty"]');
  if (!btn) return fail('no Weighty button in the panel');
  btn.click();
  await S.frames(2);
  if (D.state().player.movePreset !== 'weighty') return fail(`the panel button gave ${D.state().player.movePreset}`);
  const title = panel().textContent || '';
  if (!title.includes('Movement: Weighty')) return fail(`panel title does not name the preset: ${title.slice(0, 80)}`);
  const rows = panel().querySelectorAll('label[data-key]');
  const sliders = panel().querySelectorAll('input[type="range"]');
  const nums = panel().querySelectorAll('input[type="number"]');
  const n = D.region('movePreset', { get: true }).values;
  if (rows.length !== Object.keys(n).length || sliders.length !== rows.length || nums.length !== rows.length) return fail(`panel rows ${rows.length}, sliders ${sliders.length}, fields ${nums.length}, values ${Object.keys(n).length}`);
  await window.__shot('tuning_panel');
  const a = await walkT90();
  const field = panel().querySelector('input[type="number"][data-key="ground.t90Walk"]');
  if (!field) return fail('no ground.t90Walk field');
  field.value = '0.2';
  field.dispatchEvent(new Event('change', { bubbles: true }));
  if (D.region('movePreset', { get: true }).values['ground.t90Walk'] !== 0.2) return fail('typing into the field did not change the value');
  const b = await walkT90();
  log.push(`walk time to 90%: ${a} s on Weighty, ${b} s after ground.t90Walk 0.35 -> 0.2 in the panel`);
  if (!(typeof a === 'number' && typeof b === 'number' && a - b > 0.08)) return fail(`the edit did not change the walk time to 90%: ${a} -> ${b}`);
  const reset = panel().querySelector('button[data-id="reset"]');
  reset.click();
  if (D.region('movePreset', { get: true }).values['ground.t90Walk'] !== 0.35) return fail('Reset to preset did not put 0.35 back');
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'F8', bubbles: true }));
  window.dispatchEvent(new KeyboardEvent('keyup', { code: 'F8', bubbles: true }));
  if (shown()) return fail('F8 again did not close the panel');
  D.region('movePreset', { name: def });
  return { ok: true, log, a, b, DT };
} catch (e) {
  return fail(String(e && e.message ? e.message : e));
}
