import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { planPrune, flakeRun, referencedPaths, isAlwaysKept, pruneRoot } from './prune.mjs';

const DAY = 86400000;
const NOW = Date.parse('2026-11-15T12:00:00Z');
const e = (rel, ageDays, size = 100) => ({ rel, size, mtimeMs: NOW - ageDays * DAY, birthMs: NOW - ageDays * DAY });
const names = (list) => list.map((x) => x.rel).sort();

describe('prune keep rules', () => {
  it('always keeps gate, history, latest.json and top-level files, however old', () => {
    const { keep, del } = planPrune([e('gate/P5-all.json', 90), e('history/a.json', 90), e('latest.json', 90), e('timings.json', 90), e('fixtures/glb/x.glb', 90), e('misc/old.png', 90)], { now: NOW });
    expect(names(del)).toEqual(['misc/old.png']);
    expect(keep).toHaveLength(5);
  });
  it('keeps files newer than 2 days, deletes older ones', () => {
    const { keep, del } = planPrune([e('task_x/new.png', 1.5), e('task_x/old.png', 2.5)], { now: NOW });
    expect(names(keep)).toEqual(['task_x/new.png']);
    expect(names(del)).toEqual(['task_x/old.png']);
  });
  it('keeps the newest 3 runs per flakecheck scenario even when old, and drops the rest', () => {
    const entries = [];
    for (let k = 1; k <= 5; k++) {
      entries.push(e(`flakecheck/solo_a_${k}.json`, 10 + (6 - k)), e(`flakecheck/solo_shots_a/r${k}/s.png`, 10 + (6 - k)));
      entries.push(e(`flakecheck/solo_b_${k}.json`, 20 + (6 - k)));
    }
    const { keep, del } = planPrune(entries, { now: NOW });
    expect(names(keep).filter((n) => n.includes('solo_a') || n.includes('solo_shots_a'))).toEqual(['flakecheck/solo_a_3.json', 'flakecheck/solo_a_4.json', 'flakecheck/solo_a_5.json', 'flakecheck/solo_shots_a/r3/s.png', 'flakecheck/solo_shots_a/r4/s.png', 'flakecheck/solo_shots_a/r5/s.png']);
    expect(names(keep).filter((n) => n.includes('solo_b'))).toHaveLength(3);
    expect(del).toHaveLength(6); // a: runs 1 and 2 (report + shots), b: runs 1 and 2
  });
  it('keeps files named by latest.json / history, including whole folders', () => {
    const { keep, del } = planPrune([e('shots/boot.png', 30), e('look/M01.jpg', 30), e('look/M02.jpg', 30), e('other/x.png', 30)], { now: NOW, refs: new Set(['shots/boot.png', 'look']) });
    expect(names(keep)).toContain('shots/boot.png');
    expect(names(keep)).toContain('look/M01.jpg');
    expect(names(del)).toEqual(['other/x.png']);
  });
  it('keeps the dashboard recent shots (80 by birth, 10 by write time, no art_) and the newest sweeps', () => {
    const entries = [];
    for (let i = 0; i < 100; i++) entries.push({ rel: `shots/s${i}.png`, size: 1, mtimeMs: NOW - (30 + i) * DAY, birthMs: NOW - (30 + i) * DAY });
    // an old file rewritten recently by name only shows in the live strip
    entries.push({ rel: 'shots/rewritten.png', size: 1, mtimeMs: NOW - 30 * DAY + 5, birthMs: NOW - 400 * DAY });
    entries.push(e('shots/art_x.png', 30));
    for (let i = 0; i < 8; i++) entries.push(e(`sweep/${i}.json`, 20 + i));
    const { keep, del } = planPrune(entries, { now: NOW });
    expect(names(keep).filter((n) => /^shots\/s\d+\.png$/.test(n))).toHaveLength(80);
    expect(names(del)).toContain('shots/art_x.png');
    expect(names(keep)).toContain('shots/rewritten.png');
    expect(names(keep).filter((n) => n.startsWith('sweep/'))).toHaveLength(5);
  });
  it('never deletes git-tracked files', () => {
    const { del } = planPrune([e('look/tracked.jpg', 60)], { now: NOW, tracked: new Set(['look/tracked.jpg']) });
    expect(del).toHaveLength(0);
  });
});

describe('prune helpers', () => {
  it('flakeRun groups report and shots of one run', () => {
    expect(flakeRun('flakecheck/solo_rat_face_2.json')).toEqual({ scenario: 'solo:rat_face', run: 2 });
    expect(flakeRun('flakecheck/solo_shots_rat_face/r2/a.png')).toEqual({ scenario: 'solo:rat_face', run: 2 });
    expect(flakeRun('flakecheck/mission_M01_4.json')).toEqual({ scenario: 'mission:M01', run: 4 });
    expect(flakeRun('flakecheck/mission_shots_4/a.png')).toEqual({ scenario: 'mission_shots', run: 4 });
    expect(flakeRun('flakecheck/last.json')).toBeNull();
  });
  it('referencedPaths reads report paths out of json text', () => {
    expect([...referencedPaths('{"a":"harness/reports/shots/a.png","b":"/x/harness/reports/look/"}')].sort()).toEqual(['look', 'shots/a.png']);
  });
  it('isAlwaysKept', () => {
    expect(isAlwaysKept('latest.json')).toBe(true);
    expect(isAlwaysKept('gate/P1-all.json')).toBe(true);
    expect(isAlwaysKept('shots/a.png')).toBe(false);
  });
});

describe('pruneRoot on a test folder', () => {
  it('dry run deletes nothing, a real run deletes only the old set and removes empty dirs', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prune-'));
    const rep = path.join(root, 'harness', 'reports');
    const put = (rel, ageDays) => { const f = path.join(rep, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, 'x'.repeat(1000)); const t = (Date.now() - ageDays * DAY) / 1000; fs.utimesSync(f, t, t); };
    put('gate/P1-all.json', 50); put('history/h.json', 50); put('latest.json', 50); put('task_old/a.png', 50); put('task_new/a.png', 0.5);
    for (let k = 1; k <= 5; k++) put(`flakecheck/solo_z_${k}.json`, 60 - k);
    fs.writeFileSync(path.join(rep, 'latest.json'), JSON.stringify({ shots: ['harness/reports/task_ref/r.png'] }));
    put('task_ref/r.png', 50);
    const dry = pruneRoot(root, { dry: true });
    expect(fs.existsSync(path.join(rep, 'task_old', 'a.png'))).toBe(true);
    expect(dry.deleted).toBe(3);
    const real = pruneRoot(root);
    expect(real.deleted).toBe(3);
    expect(fs.existsSync(path.join(rep, 'task_old'))).toBe(false);
    for (const keep of ['gate/P1-all.json', 'history/h.json', 'latest.json', 'task_new/a.png', 'task_ref/r.png', 'flakecheck/solo_z_3.json', 'flakecheck/solo_z_5.json']) expect(fs.existsSync(path.join(rep, keep)), keep).toBe(true);
    expect(fs.existsSync(path.join(rep, 'flakecheck', 'solo_z_1.json'))).toBe(false);
    fs.rmSync(root, { recursive: true, force: true });
  });
});
