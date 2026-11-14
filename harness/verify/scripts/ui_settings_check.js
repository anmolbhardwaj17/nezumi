// Settings persistence, part 2 (P1-008): runs after a page reload. Reads back what ui_settings_set.js stored.
const D = window.__nezumi.debug;
const log = [];
const fail = (reason) => ({ ok: false, reason, log });
const st = D.ui('state');
log.push(`after reload: ${JSON.stringify(st.settings)} applied ${JSON.stringify(st.applied)} gnaw ${JSON.stringify((st.bindings.overrides || {}).gnaw)}`);
const s = st.settings;
if (!(s.audio.music > 0.3 && s.audio.music < 0.4)) return fail(`music volume lost: ${s.audio.music}`);
if (s.graphics.quality !== 'low') return fail(`quality lost: ${s.graphics.quality}`);
if (s.camera.invertY !== true) return fail('invert Y lost');
if (s.controls.toggleSneak !== true) return fail('toggle sneak lost');
if (s.camera.follow !== 'gentle') return fail(`camera follow lost: ${s.camera.follow}`);
if (s.access.subtitleSize !== 'large') return fail('subtitle size lost');
if (s.access.reduceMotion !== true) return fail('reduce motion lost');
// Movement feel (P2-101): the stored choice and the active preset after the reload.
const feel = window.localStorage.getItem('nezumi.test.movementFeel');
if (!feel || s.controls.movementFeel !== feel) return fail(`movement feel lost: stored ${s.controls.movementFeel}, set ${feel}`);
if (st.applied.movePreset !== feel) return fail(`movement feel not applied at boot: active ${st.applied.movePreset}, want ${feel}`);
if (Math.abs(st.applied.volumes.music - s.audio.music) > 1e-6) return fail(`volume not applied at boot: ${JSON.stringify(st.applied.volumes)}`);
if (st.applied.quality !== 'low') return fail(`quality not applied at boot: ${st.applied.quality}`);
if (st.applied.subtitleSize !== 'large') return fail('subtitle size not applied at boot');
const gnaw = JSON.stringify((st.bindings.overrides || {}).gnaw || []);
if (!gnaw.includes('key:KeyV')) return fail(`rebound key lost: ${gnaw}`);
const t = st.title;
if (!t || t.page !== 'title') return fail('title screen should be up after the reload');
// The rebound key shows in the bindings page too.
return { ok: true, log };
