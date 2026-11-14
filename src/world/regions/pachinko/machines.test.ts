import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { triangleCount } from '../../prefabs/parts';
import { atlasUV, BOARD_SCREEN, boardOf, MACHINE_ATLAS, machineAtlasPixels, makeMachineAtlas, PK_ATLAS_H, PK_ATLAS_W, PLAYFIELD_ART_SLOT, reelUV, type AtlasRect } from './machineAtlas';
import { crownBulbs, glassStreaks, MACHINE_LOD, machineParts, MachineSet, MK, toHall, trayBalls, windowOutline, type MachinePlace } from './machineKit';
import { MACHINE } from './layout';

const rects = (): AtlasRect[] => [...MACHINE_ATLAS.boards, ...MACHINE_ATLAS.digits, ...MACHINE_ATLAS.cards, ...MACHINE_ATLAS.badges, MACHINE_ATLAS.reel];

describe('pachinko machine atlas (P7-236)', () => {
  it('every slot fits the 1024 x 512 canvas and no two overlap', () => {
    const all = rects();
    for (const r of all) {
      expect(r.x).toBeGreaterThanOrEqual(0);
      expect(r.y).toBeGreaterThanOrEqual(0);
      expect(r.x + r.w).toBeLessThanOrEqual(PK_ATLAS_W);
      expect(r.y + r.h).toBeLessThanOrEqual(PK_ATLAS_H);
    }
    for (let i = 0; i < all.length; i++)
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i] as AtlasRect;
        const b = all[j] as AtlasRect;
        expect(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y).toBe(true);
      }
  });

  it('a board keeps the window shape (0.36 x 0.45 m), so the delivered playfield art is not stretched much', () => {
    for (const b of MACHINE_ATLAS.boards) expect(b.w / b.h).toBeCloseTo((2 * MK.win.hw) / (MK.win.top - MK.win.y0), 1);
    expect(PLAYFIELD_ART_SLOT).toBeLessThan(MACHINE_ATLAS.boards.length);
  });

  it('the reel window keeps the screen aspect and stays in the reel band', () => {
    const sw = 2 * MK.win.hw * BOARD_SCREEN.w;
    const sh = (MK.win.top - MK.win.y0) * BOARD_SCREEN.h;
    for (let n = 0; n < 64; n++) {
      const [u0, v0, u1, v1] = reelUV(n, sw / sh);
      expect(u0).toBeGreaterThanOrEqual(0);
      expect(u0).toBeLessThan(1);
      expect(((u1 - u0) * PK_ATLAS_W) / ((v1 - v0) * PK_ATLAS_H)).toBeCloseTo(sw / sh, 1);
      expect(v1).toBeLessThan(1 - MACHINE_ATLAS.reel.y / PK_ATLAS_H + 1e-6);
      expect(v0).toBeGreaterThan(0);
    }
  });

  it('UVs sit inside their rect with v up', () => {
    const [u0, v0, u1, v1] = atlasUV(MACHINE_ATLAS.boards[1] as AtlasRect);
    expect(u0).toBeGreaterThan(0.25);
    expect(u1).toBeLessThan(0.5);
    expect(v1).toBeLessThan(1);
    expect(v0).toBeCloseTo(1 - 320 / 512, 2);
  });

  it('neighbours in a row never show the same board', () => {
    for (let row = 0; row < 4; row++) for (let i = 1; i < MACHINE.n; i++) expect(boardOf(row, i)).not.toBe(boardOf(row, i - 1));
  });

  it('the Node fallback is a 1/8 size texture with every slot filled', () => {
    const px = machineAtlasPixels();
    expect(px.w).toBe(PK_ATLAS_W / 8);
    expect(px.h).toBe(PK_ATLAS_H / 8);
    let opaque = 0;
    for (let i = 3; i < px.data.length; i += 4) if (px.data[i] === 255) opaque++;
    expect(opaque).toBe(px.w * px.h);
    const tex = makeMachineAtlas();
    expect(tex.wrapS).toBe(THREE.RepeatWrapping);
    tex.dispose();
  });
});

describe('pachinko machine kit (P7-236)', () => {
  it('one machine stays under 1,500 triangles with its lamps, balls and quads; the far level is much lighter', () => {
    const near = triangleCount(machineParts('near').build().values());
    const far = triangleCount(machineParts('far').build().values());
    // Lamps (2 strips, 5 bulbs, the stop button, the data lamp), at most 8 tray balls, the quads and the glass streaks.
    const extras = 2 * 12 + 5 * 20 + 32 + 60 + 8 * 20 + 8 + glassStreaks(1).getAttribute('position').count / 3;
    expect(near + extras).toBeLessThanOrEqual(1_500);
    expect(far).toBeLessThan(near / 3);
  });

  it('the body, the card unit and the trays stay inside the machine slot and off the ledge', () => {
    for (const level of ['near', 'far'] as const) {
      const box = new THREE.Box3();
      for (const g of machineParts(level).build().values()) {
        g.computeBoundingBox();
        if (g.boundingBox) box.union(g.boundingBox);
      }
      expect(box.min.x).toBeGreaterThan(-MACHINE.w / 2);
      expect(box.max.x).toBeLessThan(MACHINE.w / 2);
      expect(box.min.y).toBeGreaterThanOrEqual(MACHINE.ledge.top);
      // Under the island top (the data lamps sit on it behind the face), not into the row (z 0 is the face).
      expect(box.max.y).toBeLessThan(1.6);
      expect(box.min.z).toBeGreaterThanOrEqual(-1e-6);
      // Inside the ledge's reach (0.16 m), so a stool or the ledge's lip never cuts a tray.
      expect(box.max.z).toBeLessThan(MACHINE.ledge.out);
    }
  });

  it('the window outline is an arch over straight sides; the crown bulbs sit on the crown', () => {
    const w = windowOutline(16);
    expect(Math.max(...w.map((p) => p[1]))).toBeCloseTo(MK.win.top, 3);
    expect(Math.min(...w.map((p) => p[1]))).toBeCloseTo(MK.win.y0, 3);
    for (const b of crownBulbs()) {
      expect(b[1]).toBeGreaterThan(MK.y1);
      expect(b[1]).toBeLessThan(MK.y1 + MK.crown.rise);
    }
    for (const b of trayBalls(8, 1)) {
      expect(b[1]).toBeGreaterThan(MK.upperTray.y - MK.upperTray.r);
      expect(Math.abs(b[0] - MK.upperTray.x)).toBeLessThan(MK.upperTray.hl);
    }
  });

  it('a south row machine faces -z and mirrors x (its handle on the viewer right either way)', () => {
    const h: [number, number, number] = [MK.handle.x, MK.handle.y, MK.lowDepth];
    expect(toHall(h, 5, 3.3, -1)).toEqual([5 - MK.handle.x, MK.handle.y, 3.3 - MK.lowDepth]);
    expect(toHall(h, 5, 4.7, 1)).toEqual([5 + MK.handle.x, MK.handle.y, 4.7 + MK.lowDepth]);
  });

  it('the levels follow the camera: near machines draw every part, far ones the light level, with hysteresis', () => {
    const places: MachinePlace[] = Array.from({ length: 16 }, (_, i) => ({ x: i * 0.54, faceZ: 0, out: 1, color: 0xc9a24a, balls: i % 2 ? 6 : 0 }));
    const mat = new THREE.MeshBasicMaterial();
    const set = new MachineSet(places, () => mat, mat);
    expect(set.nearCount).toBe(16);
    expect(set.meshes.balls.count).toBe(8 * 6);
    const cam = new THREE.PerspectiveCamera();
    cam.position.set(0, 1, 1);
    set.update(cam);
    const near = set.nearCount;
    expect(near).toBeGreaterThan(0);
    expect(near).toBeLessThan(16);
    for (const m of set.meshes.near) expect(m.count).toBe(near);
    for (const m of set.meshes.far) expect(m.count).toBe(16 - near);
    // A machine just past the near distance but inside the far one keeps its level.
    const changes = set.changes;
    cam.position.x += 0.1;
    set.update(cam);
    expect(set.changes).toBe(changes);
    cam.position.set(100, 1, 1);
    set.update(cam);
    expect(set.nearCount).toBe(0);
    expect(set.meshes.balls.count).toBe(0);
    expect(MACHINE_LOD.far).toBeGreaterThan(MACHINE_LOD.near);
    set.dispose();
    mat.dispose();
  });
});
