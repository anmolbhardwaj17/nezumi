import { describe, it, expect } from 'vitest';
import { lintCatchStills, lintScripts, stripComments } from './catchlint.mjs';

const HEAD = "const D = window.__nezumi.debug;\nconst S = window.__sim;\n";
const HELPER = "const fadeNow = () => { const el = document.getElementById('fade-overlay'); return el ? Number(getComputedStyle(el).opacity) || 0 : 0; };\nconst clearShot = async (name, take = S.shot) => { await S.until('clear', () => fadeNow() <= 0.01, 5, { paused: true }); return take(name); };\n";

describe('catch still lint (P2B-116)', () => {
  it('every verify script that stages a catch guards the stills after it', () => {
    const res = lintScripts();
    const staged = res.filter((r) => r.staged);
    expect(staged.length).toBeGreaterThanOrEqual(6);
    const bad = res.filter((r) => r.problems.length).map((r) => `${r.file}: ${r.problems.map((p) => `line ${p.line} ${p.text}`).join('; ')}`);
    expect(bad).toEqual([]);
  });

  it('bites on a planted script: a staged aiAlert, then a raw still', () => {
    const planted = `${HEAD}D.region('aiAlert', { id: 'cook' });\nawait S.until('x', () => true, 1);\nawait S.shot('planted_after_catch');\n`;
    const r = lintCatchStills(planted);
    expect(r.staged).toBe(true);
    expect(r.problems).toHaveLength(1);
    expect(r.problems[0].line).toBe(5);
    // A mission fail, then window.__shot, a shot alias and the optional call: all raw stills.
    const planted2 = `${HEAD}const shot = S.shot;\nD.mission('fail', { reason: 'test' });\nawait window.__shot('a');\nawait shot('b');\nawait window.__shot?.('c');\n`;
    expect(lintCatchStills(planted2).problems.map((p) => p.line)).toEqual([5, 6, 7]);
    // P4-088: a played gate sweep the script waits on is a catch too (the SWEPT AWAY card fades in on the wall clock).
    const swept = `${HEAD}await S.until('swept', () => D.events().some((e) => e.data && e.data.type === 'm18_swept'), 9);\nawait S.shot('gate');\n`;
    expect(lintCatchStills(swept).problems.map((p) => p.line)).toEqual([4]);
    expect(lintCatchStills(`${HEAD}D.ui('retryHold', { phase: 'hold' });\n${swept.slice(HEAD.length)}`).problems).toEqual([]);
  });

  it('passes the two guards and stills before the catch; ignores comments', () => {
    const held = `${HEAD}D.ui('retryHold', { phase: 'hold' });\nD.region('aiAlert', { id: 'cook' });\nawait S.shot('x');\n`;
    expect(lintCatchStills(held)).toMatchObject({ guard: 'retryHold', problems: [] });
    // A midfade hold is not the hold phase: the still is in the fade on purpose, so it does not count as a guard.
    expect(lintCatchStills(held.replace("'hold'", "'midfade'")).problems).toHaveLength(1);
    const helper = `${HEAD}${HELPER}D.region('aiAlert', { id: 'cook' });\nawait clearShot('x');\nawait clearShot('y', window.__shot);\n`;
    expect(lintCatchStills(helper)).toMatchObject({ guard: 'clearShot', problems: [] });
    // clearShot without reading the overlay is no guard.
    const fake = `${HEAD}const clearShot = (n) => S.shot(n);\nD.region('aiAlert', { id: 'cook' });\nawait clearShot('x');\n`;
    expect(lintCatchStills(fake).problems.length).toBeGreaterThan(0);
    const before = `${HEAD}await S.shot('first');\nD.region('aiAlert', { id: 'cook' });\n`;
    expect(lintCatchStills(before).problems).toEqual([]);
    const commented = `${HEAD}// D.region('aiAlert', { id: 'cook' });\n/* D.mission('fail') */\nawait S.shot('x');\n`;
    expect(lintCatchStills(commented).staged).toBe(false);
    expect(stripComments("const u = 'http://x'; // c\n")).toBe("const u = 'http://x';     \n");
  });
});
