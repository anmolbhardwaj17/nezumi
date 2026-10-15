// P2B-011 audio_probe, part 1: the game made no AudioContext before the page's first user gesture (audioBus.ts
// warmOnGesture, P7-098), with the harness's autoplay flag on too. Playwright's page.evaluate counts as a gesture, so a
// script cannot see the page before one: the bus records whether the page had a gesture when the game booted (a player's
// page: no) and whether its context was made after one. The probe answers either way. Page-side: an async function body.
const D = window.__nezumi.debug;
if (typeof D.audio !== 'function') return { ok: false, reason: 'debug.audio is missing' };
const s = D.audio('state');
if (!s || !s.context) return { ok: false, reason: `audio('state') has no context field: ${JSON.stringify(s)}` };
const c = s.context;
if (c.gestureAtBoot !== false) return { ok: false, reason: `the page had a user gesture at boot (gestureAtBoot ${c.gestureAtBoot}): the deferral cannot be shown` };
if (c.created && c.afterGesture !== true) return { ok: false, reason: `an AudioContext was made before the first user gesture (afterGesture ${c.afterGesture})` };
if (!c.created && c.state !== 'suspended') return { ok: false, reason: `with no context the probe must say suspended, said ${c.state}` };
const m = D.audio('meter');
if (!m || typeof m.rmsDb !== 'number' || typeof m.peakDb !== 'number') return { ok: false, reason: `meter: ${JSON.stringify(m)}` };
return { ok: true, log: [`gesture at boot ${c.gestureAtBoot}; context created ${c.created} (${c.state}), after a gesture ${c.afterGesture}; meter ${m.rmsDb} dBFS`] };
