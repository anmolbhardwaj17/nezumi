import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';
import { areasFor, changedScenarioNames, describePick, isMappable, pickQuick, useCommitFiles } from './quickset.mjs';

// P2-167: verify --quick picks the core set plus at most maxExtras scenarios mapped to the changed files.
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', '..');
const quick = JSON.parse(fs.readFileSync(path.join(ROOT, 'harness/verify/quick.json'), 'utf8'));
const all = JSON.parse(fs.readFileSync(path.join(ROOT, 'harness/verify/scenarios.json'), 'utf8')).scenarios;
const list = all.filter((s) => !s.allOnly);
const pick = (changed, extra = {}) => pickQuick({ quick, all, list, changed, ...extra });

describe('quickset rules (synthetic config)', () => {
  const sc = (...names) => names.map((name) => ({ name, steps: [] }));
  const q = {
    core: ['a'],
    maxExtras: 3,
    areas: [
      { path: 'src/ui/', scenarios: ['ui_*'] },
      { path: 'src/ui/hud/', scenarios: ['hud_one', 'hud_two'] },
      { path: 'src/x', scenarios: ['x1', 'x2', 'x3', 'x4', 'a'] },
    ],
  };
  const L = sc('a', 'ui_one', 'ui_two', 'hud_one', 'hud_two', 'x1', 'x2', 'x3', 'x4', 's1', 's2');
  L[9].steps = [{ script: 'harness/verify/scripts/foo.js' }];
  L[10].steps = [{ script: 'harness/verify/scripts/other_foo.js' }];

  it('a file uses only its most specific area', () => {
    expect(areasFor('src/ui/hud/eyes.ts', q.areas).map((a) => a.path)).toEqual(['src/ui/hud/']);
    const r = pickQuick({ quick: q, all: L, list: L, changed: ['src/ui/hud/eyes.ts'] });
    expect(r.extras.map((e) => e.name)).toEqual(['hud_one', 'hud_two']);
  });
  it('core names are never extras and the cap holds, skipped ones are reported', () => {
    const r = pickQuick({ quick: q, all: L, list: L, changed: ['src/x.ts'] });
    expect(r.core).toEqual(['a']);
    expect(r.extras.map((e) => e.name)).toEqual(['x1', 'x2', 'x3']);
    expect(r.capped).toEqual(['x4']);
    expect(r.picked.map((s) => s.name)).toEqual(['a', 'x1', 'x2', 'x3']);
  });
  it('a changed script ranks first and matches only its own name', () => {
    const r = pickQuick({ quick: q, all: L, list: L, changed: ['src/x.ts', 'harness/verify/scripts/foo.js'] });
    expect(r.extras[0].name).toBe('s1');
    expect(r.extras.map((e) => e.name)).not.toContain('s2');
  });
  it('more specific paths outrank broad ones; test files and harness state map to nothing', () => {
    const r = pickQuick({ quick: q, all: L, list: L, changed: ['src/ui/menu.ts', 'src/ui/hud/a.ts', 'src/x.test.ts', 'harness/state/backlog.json'] });
    expect(r.extras.map((e) => e.name)).toEqual(['hud_one', 'hud_two', 'ui_one']);
    expect(r.mappedFiles).toBe(2);
    expect(isMappable('src/a.test.ts')).toBe(false);
  });
  it('a changed scenarios.json entry adds that scenario', () => {
    const head = sc('a', 'x1');
    const now = [{ name: 'a', steps: [] }, { name: 'x1', steps: [{ wait: 1 }] }, { name: 'new1', steps: [] }];
    expect(changedScenarioNames(head, now)).toEqual(['x1', 'new1']);
  });
  it('estimates the pool time and describes the pick', () => {
    const r = pickQuick({ quick: q, all: L, list: L, changed: ['src/ui/hud/a.ts'], timings: { a: 40000, hud_one: 8000, hud_two: 8000 }, jobs: 4 });
    expect(r.estSec).toBe(40);
    const lines = describePick(r, { of: L.length, changedCount: 1 });
    expect(lines[0]).toMatch(/quick set: 3 of 11 scenarios: core 1, plus 2 mapped/);
    expect(lines.some((l) => l.includes('+ src/ui/hud/a.ts (area src/ui/hud/): hud_one hud_two'))).toBe(true);
  });
});

describe('harness/verify/quick.json', () => {
  const names = new Set(all.map((s) => s.name));
  const tracked = execSync('git ls-files', { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 }).split('\n').filter(Boolean);
  it('core is 25 to 33 scenarios, all real and none allOnly', () => {
    expect(quick.core.length).toBeGreaterThanOrEqual(25);
    expect(quick.core.length).toBeLessThanOrEqual(33);
    for (const c of quick.core) {
      const s = all.find((x) => x.name === c);
      expect(s, c).toBeTruthy();
      expect(s.allOnly, c).toBeFalsy();
    }
  });
  it('every area names real scenarios and points at real files', () => {
    for (const a of quick.areas) {
      expect(tracked.some((f) => f.startsWith(a.path)) || fs.existsSync(path.join(ROOT, a.path)), `area path ${a.path}`).toBe(true);
      for (const p of a.scenarios) {
        if (p.endsWith('*')) expect(all.some((s) => s.name.startsWith(p.slice(0, -1))), `${a.path}: ${p}`).toBe(true);
        else expect(names.has(p), `${a.path}: ${p}`).toBe(true);
      }
    }
  });
  it('no catch all: the broad fallbacks name at most 10 scenarios', () => {
    for (const a of quick.areas.filter((x) => x.path.split('/').filter(Boolean).length <= 2)) expect(a.scenarios.length, a.path).toBeLessThanOrEqual(10);
  });
  // The acceptance cases: a typical one-file change runs 30 to 45 scenarios.
  for (const f of ['src/actors/player/cameraRig.ts', 'src/world/regions/den/layout.ts', 'src/ui/hud/hud.ts', 'src/render/renderSystem.ts', 'src/main.ts']) {
    it(`one-file change ${f} picks 30 to 45`, () => {
      const r = pick([f]);
      expect(r.picked.length).toBeGreaterThanOrEqual(30);
      expect(r.picked.length).toBeLessThanOrEqual(45);
    });
  }
  it('a big change still stays under 45 (cap)', () => {
    const r = pick(['src/actors/player/player.ts', 'src/actors/rat/gait.ts', 'src/world/regionRuntime.ts', 'src/ui/hud/x.ts', 'src/render/weather.ts', 'src/world/regions/shotengai/layout.ts']);
    expect(r.extras.length).toBe(quick.maxExtras);
    expect(r.picked.length).toBeLessThanOrEqual(45);
  });
  it('src/world/regions/den does not pull in every region or every den scenario', () => {
    const r = pick(['src/world/regions/den/layout.ts']);
    expect(r.extras.some((e) => e.name.startsWith('shotengai') || e.name.startsWith('back_alley'))).toBe(false);
    expect(r.extras.some((e) => e.name === 'den_cook')).toBe(false);
  });
  it('connector_kitchen_pipe runs for regionRuntime.ts and renderSystem.ts (P2-166)', () => {
    expect(pick(['src/world/regionRuntime.ts']).extras.map((e) => e.name)).toContain('connector_kitchen_pipe');
    expect(pick(['src/render/renderSystem.ts']).extras.map((e) => e.name)).toContain('connector_kitchen_pipe');
  });
  // P2B-034: the look and life systems keep their own checks in --quick, and the standard's gate scenarios stay in the full set.
  it('the P2B grade, bake, probe and audio files pick their scenarios', () => {
    const extras = (f) => pick([f]).extras.map((e) => e.name);
    for (const f of ['src/render/grade.ts', 'src/render/gradePass.ts', 'src/data/grades.json']) expect(extras(f), f).toContain('grade_blend');
    for (const f of ['src/render/bake.ts', 'src/data/bake/den.night.bin']) expect(extras(f), f).toContain('den_bake_light');
    for (const f of ['src/data/bake/back_alley.night.bin', 'src/data/probes/shotengai.night.bin']) expect(extras(f), f).toEqual(expect.arrayContaining(['shotengai_look', 'back_alley_look', 'ramen_kitchen_look']));
    for (const f of ['src/render/probes.ts', 'src/render/probeData.ts', 'src/data/probes/den.night.bin']) expect(extras(f), f).toContain('den_probes');
    for (const f of ['src/audio/probe.ts', 'src/audio/blip.ts']) expect(extras(f), f).toEqual(expect.arrayContaining(['audio_probe', 'audio_regions']));
    expect(extras('src/audio/ambience.ts')).toContain('audio_regions');
    expect(extras('src/audio/music.ts')).toContain('audio_music');
    expect(extras('src/audio/foley.ts')).toContain('audio_foley');
  });
  it('the look and life gate: look_proof and grade_all are allOnly, the audio scenarios run in every full set', () => {
    for (const n of ['look_proof', 'grade_all']) expect(all.find((s) => s.name === n)?.allOnly, n).toBe(true);
    for (const n of ['audio_probe', 'audio_regions', 'audio_music', 'audio_foley']) {
      const s = all.find((x) => x.name === n);
      expect(s, n).toBeTruthy();
      expect(s.allOnly, n).toBeFalsy();
    }
  });
  it('P4-045: look_proof stays allOnly but quickMapped: a render or look file pulls it into --quick, the core and --full never have it', () => {
    const lp = all.find((s) => s.name === 'look_proof');
    expect(lp.quickMapped).toBe(true);
    // verify.mjs quickCandidate: not allOnly, or allOnly and quickMapped.
    const cands = all.filter((s) => !s.allOnly || s.quickMapped === true);
    const lookPick = (f) => pickQuick({ quick, all, list: cands, changed: [f] }).extras.map((e) => e.name);
    for (const f of ['src/render/post.ts', 'src/render/bake.ts', 'src/render/grade.ts', 'src/render/look.ts', 'src/data/bake/den.night.bin', 'src/data/grades.json', 'src/world/regions/inari_shrine/index.ts', 'src/world/regions/den/index.ts']) expect(lookPick(f), f).toContain('look_proof');
    expect(lookPick('src/ui/hud/hud.ts')).not.toContain('look_proof');
    expect(quick.core).not.toContain('look_proof');
    expect(list.map((s) => s.name)).not.toContain('look_proof'); // --quick --full and the core pool
    // P7-230: hue_all (the base look rule's frame hue gate) is the other allOnly scenario a look file pulls into --quick.
    // P7-418: the four connector perf rows (Medium) are quickMapped too, only to their own connector's region files.
    const conns = ['conn_den_kitchen_medium_dpr2', 'conn_sento_drains_medium_dpr2', 'conn_koban_alley_medium_dpr2', 'conn_facility_harbor_medium_dpr2'];
    expect(all.filter((s) => s.allOnly && s.quickMapped).map((s) => s.name)).toEqual(['look_proof', 'grade_all', 'hue_all', ...conns]);
    expect(lookPick('src/render/baseLook.ts')).toContain('hue_all');
    expect(lookPick('src/world/regions/connectors/denKitchenLayout.ts')).toContain('conn_den_kitchen_medium_dpr2');
    expect(lookPick('src/world/regions/connectors/kobanAlley.ts')).toContain('conn_koban_alley_medium_dpr2');
    expect(lookPick('src/world/regions/connectors/kobanAlley.ts')).not.toContain('conn_den_kitchen_medium_dpr2');
    for (const f of ['src/world/connectors/trip.ts', 'src/render/post.ts', 'src/world/regions/den/index.ts']) for (const c of conns) expect(lookPick(f), f).not.toContain(c);
    for (const c of conns) expect(quick.core).not.toContain(c);
  });
  it('move_feel (the slowest quick scenario) only runs for movement files, not for a camera file', () => {
    expect(quick.core).not.toContain('move_feel');
    expect(pick(['src/actors/player/cameraRig.ts']).picked.map((s) => s.name)).not.toContain('move_feel');
    expect(pick(['src/actors/player/motion.ts']).extras[0].name).toBe('move_feel');
  });
});

describe('P5-042: a clean tree maps its last commit', () => {
  it('uses the commit only when nothing mappable changed (a verifier snapshot, or only harness state edits)', () => {
    expect(useCommitFiles([])).toBe(true);
    expect(useCommitFiles(['harness/state/journal.md', 'harness/reports/latest.json', 'src/ui/hud/hud.test.ts'])).toBe(true);
    expect(useCommitFiles(['harness/state/journal.md', 'src/missions/defs/M02.ts'])).toBe(false);
    // P5-042 attempt 2: a snapshot with stale untracked look proof outputs still maps the last commit.
    const stale = Array.from({ length: 59 }, (_, i) => `harness/look_proof/after${i}/shot_${i}.png`);
    expect(stale.some(isMappable)).toBe(false);
    expect(useCommitFiles([...stale, 'harness/look_proof/atmoscheck.json'])).toBe(true);
  });
});
