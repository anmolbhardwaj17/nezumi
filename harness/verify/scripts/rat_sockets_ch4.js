// Gonzo's foil tooth on Haru (P5-032). Page-side, run in rat_lab: the tooth alone on Haru standing still from the front,
// close on the face from the front, low on the teeth (mouth_front), three quarters and side on, close on the head from both sides
// (`rat_ch4_foilTooth_<view>.png`), then through the bite clip (jaw open at 0.06 s, shut on the snap at 0.12 s; shots
// rat_ch4_bite_open_<view>, rat_ch4_bite_snap_<view>, close on the face) and running (rat_ch4_run, rat_ch4_run_head).
// FAILS when the lab refuses a pose.
// Timing (P2-122): the lab holds the pose (hold: true); a shot waits whole render frames for it (window.__sim). No sleeps.
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const problems = [];
const ON = { mouth: 'foilTooth' };
const shot = async (name) => {
  await S.frames(3);
  if (typeof window.__shot === 'function') await window.__shot(name);
};
try {
  D.ui('setting', { path: 'access.subtitles', value: false });
  for (const view of ['front', 'face_front', 'mouth_front', 'face_close', 'face_three_quarter', 'head', 'head_right', 'side']) {
    const r = D.region('hero', { variant: 'haru', state: 'idle', view, cosmetics: ON, steps: 120, hold: true, phase: 0 });
    if (!r || r.error) problems.push(`hero ${view}: ${JSON.stringify(r)}`);
    await shot(`rat_ch4_foilTooth_${view}`);
  }
  // Bite (P3-013): the jaw open at 0.06 s, shut on the snap at 0.12 s with the head thrown down to the floor.
  for (const [t, name, views] of [[0.06, 'open', ['mouth_front', 'face_three_quarter']], [0.12, 'snap', ['mouth_low', 'head_right']]]) {
    for (const view of views) {
      const r = D.region('clip', { variant: 'haru', name: 'bite', t, view, steps: 50, hold: true, look: null, cosmetics: ON });
      if (!r || r.error) problems.push(`bite ${t} ${view}: ${JSON.stringify(r)}`);
      await shot(`rat_ch4_bite_${name}_${view}`);
    }
  }
  D.region('hero', { variant: 'haru', state: 'run', view: 'three_quarter', cosmetics: ON, steps: 90, hold: true });
  await shot('rat_ch4_run');
  D.region('hero', { variant: 'haru', state: 'run', view: 'head_right', cosmetics: ON, steps: 90, hold: true });
  await shot('rat_ch4_run_head');
  return problems.length ? { ok: false, reason: problems.join('; '), log } : { ok: true, log };
} catch (e) {
  return { ok: false, reason: String(e && e.message ? e.message : e), log };
}
