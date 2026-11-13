import { describe, expect, it } from 'vitest';
import { AUTO_RELOAD_GAP_MS, RESUME_KEY, RESUME_MAX_AGE_MS, resumeTarget, takeAutoReload, takeResume, writeResume } from './recovery';

class Mem {
  m = new Map<string, string>();
  getItem(k: string): string | null {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    this.m.set(k, v);
  }
  removeItem(k: string): void {
    this.m.delete(k);
  }
}

describe('P4-070 load recovery', () => {
  it('a resume note is read once and only while fresh', () => {
    const s = new Mem();
    writeResume(s, { target: { kind: 'mission', id: 'M11' }, at: 1000, why: 'retry', stage: 'region', kind: 'stall' });
    expect(takeResume(s, 2000)).toMatchObject({ target: { kind: 'mission', id: 'M11' }, why: 'retry', stage: 'region' });
    expect(takeResume(s, 2000)).toBeNull();
    writeResume(s, { target: { kind: 'den' }, at: 1000, why: 'auto', stage: 'region', kind: 'error' });
    expect(takeResume(s, 1000 + RESUME_MAX_AGE_MS + 1)).toBeNull();
    expect(s.getItem(RESUME_KEY)).toBeNull();
    s.setItem(RESUME_KEY, '{garbage');
    expect(takeResume(s, 0)).toBeNull();
    s.setItem(RESUME_KEY, JSON.stringify({ at: 5, target: { kind: 'mission' } }));
    expect(takeResume(s, 10)).toBeNull();
    expect(takeResume(null, 0)).toBeNull();
    // P7-227: a reload after a WebGL context that did not come back keeps its reason.
    writeResume(s, { target: { kind: 'mission', id: 'M01', checkpoint: 2 }, at: 1000, why: 'gfx', stage: 'play', kind: 'gfx' });
    expect(takeResume(s, 2000)).toMatchObject({ target: { kind: 'mission', id: 'M01', checkpoint: 2 }, why: 'gfx', kind: 'gfx' });
  });

  it('reloads by itself at most once a minute (a broken deploy shows the panel instead)', () => {
    const s = new Mem();
    expect(takeAutoReload(s, 10_000)).toBe(true);
    expect(takeAutoReload(s, 10_000 + AUTO_RELOAD_GAP_MS - 1)).toBe(false);
    expect(takeAutoReload(s, 10_000 + AUTO_RELOAD_GAP_MS + 1)).toBe(true);
    expect(takeAutoReload(null, 0)).toBe(false);
  });

  it('goes back to the flow that was running, the running mission at its checkpoint, else Continue', () => {
    const cp = { mission: 'M28', checkpoint: 2 };
    expect(resumeTarget({ flow: { kind: 'mission', id: 'M30' }, mission: 'M28', resume: cp })).toEqual({ kind: 'mission', id: 'M30' });
    expect(resumeTarget({ flow: { kind: 'mission', id: 'M28' }, mission: null, resume: cp })).toEqual({ kind: 'mission', id: 'M28', checkpoint: 2 });
    expect(resumeTarget({ flow: { kind: 'den' }, mission: 'M28', resume: cp })).toEqual({ kind: 'den' });
    expect(resumeTarget({ flow: null, mission: 'M28', resume: cp })).toEqual({ kind: 'mission', id: 'M28', checkpoint: 2 });
    expect(resumeTarget({ flow: null, mission: null, resume: null })).toEqual({ kind: 'continue' });
  });
});
