import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { CUT_AHEAD, cutAheadAddMB, cutAheadFits, cutAheadPick, lowMemoryDevice, textureBytes } from './cutAhead';

const tex = (w: number, h: number, mips = true): THREE.Texture => {
  const t = new THREE.DataTexture(new Uint8Array(w * h * 4), w, h);
  t.generateMipmaps = mips;
  t.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  return t;
};
const mesh = (...maps: THREE.Texture[]): THREE.Mesh => {
  const m = new THREE.MeshStandardMaterial({ map: maps[0] ?? null, normalMap: maps[1] ?? null });
  return new THREE.Mesh(new THREE.BoxGeometry(), m);
};

describe('cutscene look ahead memory (P7-258)', () => {
  it('fits only under the preset budget with the margin; non finite numbers never fit', () => {
    const b = CUT_AHEAD.budgetMB.medium;
    expect(cutAheadFits('medium', b - CUT_AHEAD.marginMB - 10, 10)).toBe(true);
    expect(cutAheadFits('medium', b - CUT_AHEAD.marginMB - 10, 10.5)).toBe(false);
    expect(cutAheadFits('high', 300, 40)).toBe(true);
    expect(cutAheadFits('low', 253, 0)).toBe(false);
    expect(cutAheadFits('medium', Number.NaN, 0)).toBe(false);
  });

  it('picks full only when the region fits beside the one on screen, else programs (no GPU memory added); none on a small Low device', () => {
    const b = CUT_AHEAD.budgetMB.medium;
    const room = (n: number): number => b - CUT_AHEAD.marginMB - n;
    expect(cutAheadPick('medium', room(100 + CUT_AHEAD.programsMB), 100)).toBe('full');
    expect(cutAheadPick('medium', room(100 + CUT_AHEAD.programsMB) + 1, 100)).toBe('programs');
    expect(cutAheadPick('medium', 300, 100)).toBe('programs');
    expect(cutAheadPick('medium', 100, 0)).toBe('programs'); // before the build: full is never picked
    expect(cutAheadPick('high', 240, 130)).toBe('full');
    expect(cutAheadPick('low', 250, 70, { lowMemory: true })).toBe(null);
    expect(cutAheadPick('medium', 250, 70, { lowMemory: true })).toBe('programs');
    expect(lowMemoryDevice({ deviceMemory: 4 })).toBe(true);
    expect(lowMemoryDevice({ deviceMemory: 8 })).toBe(false);
    expect(lowMemoryDevice({})).toBe(false);
  });

  it('estimates texture bytes with mips, and counts only textures the current scene does not use', () => {
    expect(textureBytes(tex(1024, 1024, false))).toBe(4 * 1024 * 1024);
    expect(textureBytes(tex(1024, 1024))).toBeCloseTo((4 * 1024 * 1024 * 4) / 3);
    const shared = tex(1024, 1024, false);
    const cur = new THREE.Group().add(mesh(shared));
    const next = new THREE.Group().add(mesh(shared, tex(512, 512, false)));
    expect(cutAheadAddMB(next, cur)).toBe(1);
    expect(cutAheadAddMB(next, null)).toBe(5);
  });
});
