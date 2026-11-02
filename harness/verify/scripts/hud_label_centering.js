// P4-085 (Anmol 2026-10-28, the FISH CAKE label): every boxed HUD label shows what it holds in the middle of its box. Page-side
// script (lockstep), stealth lab at night. A DOM probe measures the visible content inside each label box: the INK of each
// text (canvas glyph bounds at the text's own font, letter-spacing and case, put on the line's real baseline), and the box
// of each icon, button glyph, light gem diamond (its turned box) and pips. It fails when the left and right gaps, or the top
// and bottom gaps, differ by more than 2 px. The labels: the carry chip (FISH CAKE), every status chip shown, the interact
// prompt (E HIDE, then E LEAVE), the HIDING chip, the light gem panel (HIDDEN), the step badge and the checkpoint save mark
// (P4-083, bottom right, also checked off the rat, the prompt, the tracker and the subtitle box), and (P5-023) the Ginko chip.
// Shots: hud_labels_carry (FISH CAKE, the badge, the save mark, the gem) and hud_labels_hidden (E LEAVE, HIDING, HIDDEN).
const D = window.__nezumi.debug;
const S = window.__sim;
const log = [];
const note = (s) => log.push(s);
const fail = (reason) => ({ ok: false, reason, log });
const ui = () => D.ui('state');
const player = () => D.state().player;
const TOL = 2;

const canvas = document.createElement('canvas');
const ctx = canvas.getContext('2d');
const cased = (t, tt) => (tt === 'uppercase' ? t.toUpperCase() : tt === 'lowercase' ? t.toLowerCase() : t);
const shown = (e) => {
  if (e.hidden || e.closest('[hidden]')) return false;
  const cs = getComputedStyle(e);
  return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity) > 0.05;
};

/** The ink box of one text node: where its letters are drawn (not the line box, not the trailing letter-spacing). */
function textInk(node) {
  const parent = node.parentElement;
  const cs = getComputedStyle(parent);
  const text = cased(node.textContent || '', cs.textTransform);
  if (!text.trim()) return null;
  const range = document.createRange();
  range.selectNodeContents(node);
  const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0);
  if (rects.length !== 1) throw new Error(`the text "${text}" is on ${rects.length} lines`);
  const r = rects[0];
  ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
  ctx.letterSpacing = cs.letterSpacing === 'normal' ? '0px' : cs.letterSpacing;
  const m = ctx.measureText(text);
  // The baseline: a zero size inline block put right after the text sits with its bottom edge on it.
  const mk = document.createElement('span');
  mk.style.cssText = 'display:inline-block;width:0;height:0;margin:0;padding:0;border:0;vertical-align:baseline';
  node.after(mk);
  const base = mk.getBoundingClientRect().bottom;
  mk.remove();
  return { what: `text "${text}"`, x0: r.left - m.actualBoundingBoxLeft, x1: r.left + m.actualBoundingBoxRight, y0: base - m.actualBoundingBoxAscent, y1: base + m.actualBoundingBoxDescent };
}

/** Everything visible inside a label: text ink, icons, glyphs, the gem's diamond and pips. Skips parts placed apart. */
function parts(e, out) {
  for (const c of Array.from(e.childNodes)) {
    if (c.nodeType === 3) {
      const b = textInk(c);
      if (b) out.push(b);
      continue;
    }
    if (c.nodeType !== 1 || !shown(c)) continue;
    const cs = getComputedStyle(c);
    // The slow gnaw meter sits over the prompt pill, apart from it.
    if (cs.position === 'absolute') continue;
    if (c.matches('img, svg, .glyph, .hud-gem-shape, .hud-gem-pips, .hud-save-icon')) {
      const r = c.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) out.push({ what: c.tagName.toLowerCase() + (c.className && typeof c.className === 'string' ? `.${c.className.split(' ')[0]}` : ''), x0: r.left, x1: r.right, y0: r.top, y1: r.bottom });
      continue;
    }
    parts(c, out);
  }
  return out;
}

const r1 = (v) => Math.round(v * 10) / 10;
/** The gaps between a label's inner edge (inside its border) and what it shows. */
function probe(name, e) {
  const b = e.getBoundingClientRect();
  const cs = getComputedStyle(e);
  const inner = { x0: b.left + parseFloat(cs.borderLeftWidth), x1: b.right - parseFloat(cs.borderRightWidth), y0: b.top + parseFloat(cs.borderTopWidth), y1: b.bottom - parseFloat(cs.borderBottomWidth) };
  const ps = parts(e, []);
  if (!ps.length) throw new Error(`${name}: nothing visible inside`);
  const u = { x0: Math.min(...ps.map((p) => p.x0)), x1: Math.max(...ps.map((p) => p.x1)), y0: Math.min(...ps.map((p) => p.y0)), y1: Math.max(...ps.map((p) => p.y1)) };
  const g = { left: r1(u.x0 - inner.x0), right: r1(inner.x1 - u.x1), top: r1(u.y0 - inner.y0), bottom: r1(inner.y1 - u.y1) };
  const ok = Math.abs(g.left - g.right) <= TOL && Math.abs(g.top - g.bottom) <= TOL;
  return { name, text: (e.textContent || '').trim(), box: [b.left, b.top, b.width, b.height].map(r1), gaps: g, parts: ps.map((p) => p.what), ok };
}

/** Every boxed HUD label drawn now. */
function probeAll() {
  const out = [];
  const add = (name, e) => {
    if (e && shown(e)) out.push(probe(name, e));
  };
  for (const c of Array.from(document.querySelectorAll('.hud-status .hud-chip'))) {
    if (c.classList.contains('fade') && !c.classList.contains('show')) continue;
    add(`chip ${c.className.replace('hud-chip ', '')}`, c);
  }
  add('hiding chip', document.querySelector('.hud-hidden'));
  add('prompt', document.querySelector('.hud-prompt'));
  add('light gem', document.querySelector('.hud-gem'));
  add('step badge', document.querySelector('.hud-step-n'));
  add('save mark', document.querySelector('.hud-save'));
  return out;
}

const boxOf = (sel) => {
  const e = document.querySelector(sel);
  if (!e || !shown(e)) return null;
  const r = e.getBoundingClientRect();
  return { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom };
};
const touch = (a, b) => !!a && !!b && a.x0 < b.x1 && a.x1 > b.x0 && a.y0 < b.y1 && a.y1 > b.y0;

function check(phase, want) {
  const res = probeAll();
  for (const r of res) note(`${phase} ${r.name} "${r.text}" box ${JSON.stringify(r.box)} gaps L ${r.gaps.left} R ${r.gaps.right} T ${r.gaps.top} B ${r.gaps.bottom} parts ${r.parts.join(', ')}${r.ok ? '' : '  OFF CENTRE'}`);
  const names = res.map((r) => r.name);
  for (const w of want) if (!names.some((n) => n.includes(w))) throw new Error(`${phase}: the ${w} label is not drawn (${names.join(', ')})`);
  const bad = res.filter((r) => !r.ok);
  if (bad.length) throw new Error(`${phase}: off centre: ${bad.map((r) => `${r.name} "${r.text}" L ${r.gaps.left} R ${r.gaps.right} T ${r.gaps.top} B ${r.gaps.bottom}`).join('; ')}`);
  return res;
}

try {
  await S.until('player on the ground', () => player() && player().grounded, 10);
  // A. Carrying the fish cake, on step 2 of 4, a checkpoint just saved, in the dark (the gem reads Hidden).
  D.ui('light', { v: 0 });
  const carry = D.region('playerCarry', { id: 'item_fish_cake' });
  if (!carry || carry.carrying !== 'item_fish_cake') return fail(`no fish cake in the mouth: ${JSON.stringify(carry)}`);
  D.ui('demoObjective', { title: 'Label check', text: 'Carry the fish cake to the drain', step: 2, total: 4 });
  D.ui('toastHold', { on: true });
  D.ui('checkpointDemo', { n: 2, total: 3 });
  await S.until('the carry chip, the badge and the save mark drawn', () => {
    const h = ui().hud;
    return /fish cake/i.test(String(h.carry)) && h.tracker && h.tracker.step === 2 && h.save && h.save.opacity >= 1;
  }, 3);
  await S.waitSim(0.3);
  const h = ui().hud;
  note(`A: carry ${JSON.stringify(h.carry)} light ${h.lightLabel} save ${JSON.stringify(h.save)} rat ${JSON.stringify(h.ratBox)} overlap ${JSON.stringify(h.ratOverlap)}`);
  if (h.save.text !== 'Checkpoint' || h.save.sub !== '2 of 3') return fail(`the save mark reads ${JSON.stringify(h.save)}`);
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const sb = h.save.box;
  // Bottom right on the HUD margin (18 px), the same as the light gem's bottom left.
  const gem = boxOf('.hud-gem');
  note(`A: viewport ${vw}x${vh}, save mark right gap ${vw - sb[2]} bottom gap ${vh - sb[3]}, gem left gap ${gem && Math.round(gem.x0)} bottom gap ${gem && Math.round(vh - gem.y1)}`);
  if (Math.abs(vw - sb[2] - 18) > 1 || Math.abs(vh - sb[3] - 18) > 1) return fail(`the save mark is not on the bottom right margin: ${JSON.stringify(sb)} in ${vw}x${vh}`);
  const save = { x0: sb[0], y0: sb[1], x1: sb[2], y1: sb[3] };
  for (const [what, r] of [['tracker', boxOf('.hud-tracker')], ['prompt', boxOf('.hud-prompt')], ['subtitles', boxOf('.subtitle-box')], ['rat', h.ratBox ? { x0: h.ratBox[0], y0: h.ratBox[1], x1: h.ratBox[2], y1: h.ratBox[3] } : null]]) {
    if (touch(save, r)) return fail(`the save mark overlaps the ${what}`);
  }
  if ((h.ratOverlap || []).length) return fail(`HUD on the rat: ${h.ratOverlap.join(', ')}`);
  check('A', ['hud-carry-chip', 'light gem', 'step badge', 'save mark']);
  await S.shot('hud_labels_carry');
  D.ui('toastHold', { on: false });
  D.region('playerCarry', { on: false, id: 'item_fish_cake' });

  // B. In the cloth tent: E LEAVE, the HIDING chip and the gem's HIDDEN.
  const front = D.region('anchorPos', { name: 'cloth_front' });
  const tent = D.region('anchorPos', { name: 'hide_cloth' });
  D.region('cameraPlace', { feet: front, yaw: Math.atan2(tent[0] - front[0], tent[2] - front[2]), pitch: 0.3 });
  if (!(await S.until('the Hide prompt', () => player().focus === 'hide:cloth_tent' && /hide/i.test(String(ui().hud.prompt)), 4).then(() => true, () => false))) return fail(`no Hide prompt at the tent (focus ${player().focus}, prompt ${ui().hud.prompt})`);
  await S.waitSim(0.2);
  check('B hide prompt', ['prompt']);
  await S.press('interact');
  if (!(await S.until('hidden, the Leave prompt', () => player().hidden === true && ui().hud.hidden === true && /leave/i.test(String(ui().hud.prompt)), 6).then(() => true, () => false))) return fail(`not hidden with a Leave prompt (hidden ${player().hidden}, prompt ${ui().hud.prompt})`);
  await S.waitSim(0.4);
  note(`B: prompt ${ui().hud.prompt} light ${ui().hud.lightLabel} hidden ${ui().hud.hidden}`);
  check('B', ['prompt', 'hiding chip', 'light gem']);
  await S.shot('hud_labels_hidden');
  // C. P5-023: the Ginko chip (her portrait, GINKO and her pips, her state, the two command buttons), out of the tent.
  await S.press('interact');
  await S.until('out of the tent', () => player().hidden !== true, 4);
  D.region('ally', { op: 'spawn' });
  await S.until('the Ginko chip', () => ui().hud.ally && ui().hud.ally.text === 'Following', 3);
  await S.waitSim(0.3);
  check('C', ['hud-ally']);
  D.region('ally', { op: 'remove' });
  D.ui('light', { v: null });
  D.ui('demoObjective', {});
  return { ok: true, log };
} catch (e) {
  return fail(String(e && e.stack ? e.stack : e));
} finally {
  D.ui('toastHold', { on: false });
}
