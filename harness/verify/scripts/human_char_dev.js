// Dev helper (P2-041): character shots for the six humans, not part of verify. usage:
// node harness/bin/shoot.mjs --region human_lab --script harness/verify/scripts/human_char_dev.js
// Options come from the page URL: --url "index.html?debug=1&views=sheet,front&ids=officer,mori&pose=walk&phase=0.3".
const D = window.__nezumi.debug;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const q = new URLSearchParams(location.search);
const views = (q.get('views') || 'sheet,bust,face,shoulders').split(',');
const ids = (q.get('ids') || 'night_cook,officer,mori,sweeper,shopkeeper,jogger').split(',');
const pose = q.get('pose') || 'idle';
const phase = q.get('phase') === null ? undefined : Number(q.get('phase'));
await D.region('humanLights', { key: 0.8 });
for (const v of ids) {
  for (const view of views) {
    await D.region('humanPose', { variant: v, pose, view, hold: true, phase, radius: pose === 'walk' ? 0 : undefined });
    await sleep(300);
    await window.__shot(`dev_${view}_${v}`);
  }
}
return { ok: true, log: [] };
