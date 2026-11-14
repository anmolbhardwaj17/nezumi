// P7-253 den cutscene warmth (page-side script for shoot.mjs --script, async function body). The P7-254 builder saw the
// den night cast shots read warm and washed out; hue_all judges gameplay poses only. For each den cutscene shot, starts the
// cutscene at that shot in its own variant (default den night rain), waits 1.8 s and shoots p7253cut_<shot id> on a held
// step. Judge with: node harness/bin/huecheck.mjs --glob p7253cut  (the base look rule: cast and warm share).
// `?cuts=M01_outro,CH1_end` limits the list.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const CUTS = {
  M01_outro: ['M01_outro_s1', 'M01_outro_s2', 'M01_outro_s3'],
  M02_outro: ['M02_outro_s1', 'M02_outro_s2', 'M02_outro_s3'],
  M07_home: ['M07_home_s1', 'M07_home_s2', 'M07_home_s3'],
  M24_broth: ['M24_broth_s1', 'M24_broth_s2', 'M24_broth_s3', 'M24_broth_s4', 'M24_broth_s5'],
  CH1_end: ['CH1_end_s1', 'CH1_end_s2', 'CH1_end_s3', 'CH1_end_s4', 'CH1_end_s5', 'CH1_end_s6', 'CH1_end_s7', 'CH1_end_s8'],
};
const only = (new URLSearchParams(location.search).get('cuts') || '').split(',').filter(Boolean);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  await D.loadRegion('den', { time: 'night', weather: 'rain' });
  await wait(1500);
  for (const [id, shots] of Object.entries(CUTS)) {
    if (only.length && !only.includes(id)) continue;
    for (const shot of shots) {
      if (!D.ui('cutscene', { id, from: shot })) {
        log.push(`${id}: no such cutscene`);
        break;
      }
      await wait(2600);
      D.hud(false);
      const held = S && S.holdNow ? await S.holdNow() : false;
      try {
        await window.__shot(`p7253cut_${shot}`);
      } finally {
        if (held) D.region('simHold', { release: true });
      }
      const st = D.ui('state').cutscene;
      log.push(`${shot}: shot ${st && st.shot ? st.shot : '?'} region ${D.state().region}`);
      D.ui('cutscene', { skip: true });
      await wait(1500);
    }
  }
  return { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
