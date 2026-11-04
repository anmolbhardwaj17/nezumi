// P5-113: long verify script steps mark their progress, so a lockstep run that is only slower on a loaded machine runs on
// past its budget instead of hitting a hard wall timeout. Steps with a budget of AUTO_PROGRESS_MIN_MS or more get the sim
// helpers' automatic marks (harness/verify/scripts/lib/sim.js autoMark); a script that does not use the helpers must call
// S.progress itself.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { AUTO_PROGRESS_MIN_MS } from './browser.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const LIB = fs.readFileSync(path.join(ROOT, 'harness', 'verify', 'scripts', 'lib', 'sim.js'), 'utf8').replace(/^(\/\/.*\n)+/, '');

/** Every script step whose budget (`timeout`, default 180 s as in browser.mjs) is AUTO_PROGRESS_MIN_MS or more. */
export function longScriptSteps() {
  const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'harness', 'verify', 'scenarios.json'), 'utf8')).scenarios;
  const out = [];
  for (const sc of list) for (const st of sc.steps || []) {
    if (st && typeof st === 'object' && st.script && (st.timeout || 180000) >= AUTO_PROGRESS_MIN_MS) out.push({ scenario: sc.name, script: st.script, budget: st.timeout || 180000 });
  }
  return out;
}

/** The sim helpers on a fake page: each render frame steps `dt` of sim. */
function fakeSim(auto, dt = 1 / 15) {
  const c = { t: 0, scale: 4, paused: false };
  const window = {
    __scriptAutoProgress: auto,
    __scriptProgress: null,
    __nezumi: { debug: { clock: () => ({ ...c }), frames: async (n = 1) => { c.t += n * dt; }, state: () => ({ player: null }), region: () => ({}) } },
  };
  const S = new Function('window', `return ${LIB}`)(window);
  return { S, window };
}

describe('long script steps mark progress (P5-113)', () => {
  it('every script step with a budget of 150 s or more uses the sim helpers or marks by itself', () => {
    const steps = longScriptSteps();
    expect(steps.length).toBeGreaterThan(100);
    const bad = [];
    for (const s of new Set(steps.map((x) => x.script))) {
      const src = fs.readFileSync(path.join(ROOT, s), 'utf8');
      if (!/window\.__sim\b/.test(src) && !/\.progress\(/.test(src)) bad.push(s);
    }
    expect(bad).toEqual([]);
  });

  it('auto marks on every resolved wait and every second of sim in a long wait', async () => {
    const { S, window } = fakeSim(true);
    await S.waitSim(3.5);
    const m = window.__scriptProgress;
    expect(m && m.auto).toBe(true);
    expect(m.n).toBeGreaterThanOrEqual(4);
    expect(m.label).toMatch(/^auto /);
    await S.until('a thing', () => true, 1);
    expect(window.__scriptProgress.label).toBe('auto a thing');
  });

  it('marks nothing when the step is short (flag off)', async () => {
    const { S, window } = fakeSim(false);
    await S.waitSim(3);
    expect(window.__scriptProgress).toBe(null);
  });

  it("a script's own S.progress marks replace the automatic ones", async () => {
    const { S, window } = fakeSim(true);
    await S.waitSim(1.5);
    S.progress('run 1');
    const n = window.__scriptProgress.n;
    await S.waitSim(3);
    expect(window.__scriptProgress).toMatchObject({ n, label: 'run 1' });
  });

  it('a sim that does not move gets no marks while it waits', async () => {
    const { S, window } = fakeSim(true, 0);
    await expect(S.until('never', () => false, 1, { wallMs: 50 })).rejects.toThrow(/timeout waiting for never/);
    expect(window.__scriptProgress).toBe(null);
  });
});
