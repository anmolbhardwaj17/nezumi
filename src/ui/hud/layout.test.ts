import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { toastPlace, arcDash, awaySide, clearLeftOf, besideRat, noiseRingMeters, pipsBeside, pushClear, ratOverlaps, rectAt, borderLength, borderParam, borderPoint, clampToEdge, markerOpacity, markerRect, pillClear, rectsOverlap, decayNoise, formatClock, gemColor, gemStep, hudScaleFor, projectToScreen, slideAlongBorder, type Rect } from './layout';

const cam = (): THREE.PerspectiveCamera => {
  const c = new THREE.PerspectiveCamera(70, 16 / 9, 0.02, 100);
  c.position.set(0, 0, 0);
  c.lookAt(0, 0, 1);
  c.updateMatrixWorld();
  return c;
};

describe('projectToScreen', () => {
  it('puts a point straight ahead in the middle and flags points behind', () => {
    const c = cam();
    const p = projectToScreen(c, [0, 0, 2], 1280, 720);
    expect(p.x).toBeCloseTo(640, 0);
    expect(p.y).toBeCloseTo(360, 0);
    expect(p.onScreen).toBe(true);
    expect(projectToScreen(c, [0, 0, -2], 1280, 720).behind).toBe(true);
  });
  it('+x world is left on screen when looking down +z (three is right handed)', () => {
    const c = cam();
    expect(projectToScreen(c, [0.3, 0, 1], 1280, 720).x).toBeLessThan(640);
  });
});

describe('clampToEdge', () => {
  it('leaves an inside point alone', () => {
    const m = clampToEdge({ x: 300, y: 200, behind: false, onScreen: true }, 1280, 720, 40);
    expect(m).toMatchObject({ x: 300, y: 200, clamped: false });
  });
  it('moves a far right point to the right border, arrow pointing right', () => {
    const m = clampToEdge({ x: 3000, y: 360, behind: false, onScreen: false }, 1280, 720, 40);
    expect(m.clamped).toBe(true);
    expect(m.x).toBeCloseTo(1240);
    expect(m.angle).toBeCloseTo(0);
  });
  it('a point behind the camera points away from its mirrored position', () => {
    const m = clampToEdge({ x: 100, y: 360, behind: true, onScreen: false }, 1280, 720, 40);
    expect(m.clamped).toBe(true);
    expect(m.x).toBeGreaterThan(640);
  });
  it('straight behind still gives a finite arrow', () => {
    const m = clampToEdge({ x: 640, y: 360, behind: true, onScreen: false }, 1280, 720, 40);
    expect(Number.isFinite(m.angle)).toBe(true);
  });
});

describe('ring, noise and gem helpers', () => {
  it('arcDash shows the asked fraction and clamps', () => {
    const { dasharray, circumference } = arcDash(40, 0.25);
    expect(Number(dasharray.split(' ')[0])).toBeCloseTo(circumference * 0.25, 1);
    expect(Number(arcDash(40, 3).dasharray.split(' ')[0])).toBeCloseTo(circumference, 1);
    expect(Number(arcDash(40, -1).dasharray.split(' ')[0])).toBe(0);
  });
  it('standing noise jumps to a louder step and halves over the half life', () => {
    expect(decayNoise(0.3, 1.4, 0, 0.5)).toBeCloseTo(1.4);
    expect(decayNoise(1.4, null, 0.5, 0.5)).toBeCloseTo(0.7);
    expect(decayNoise(2, 0.3, 0, 0.5)).toBeCloseTo(2);
  });
  it('gem has four steps, navy when hidden to bone white when lit, and holds a step near an edge', () => {
    expect([0, 0.2, 0.3, 0.5, 0.69, 0.8, 1].map((l) => gemStep(l))).toEqual([0, 0, 1, 2, 2, 3, 3]);
    expect(gemColor(0)).toBe('rgb(26, 70, 120)');
    expect(gemColor(1)).toBe('rgb(250, 246, 232)');
    expect(new Set([0, 0.3, 0.5, 0.9].map((l) => gemColor(l))).size).toBe(4);
    expect(gemStep(0.26, 0)).toBe(0);
    expect(gemStep(0.29, 0)).toBe(1);
    expect(gemStep(0.24, 1)).toBe(1);
    expect(gemStep(0.2, 1)).toBe(0);
  });
  it('clock formats', () => {
    expect(formatClock(65.2)).toBe('1:06');
    expect(formatClock(-3)).toBe('0:00');
  });
});

describe('marker versus HUD panels', () => {
  const tracker = { x0: 16, y0: 16, x1: 447, y1: 127 };
  it('detects overlap and near misses with padding', () => {
    expect(rectsOverlap({ x0: 0, y0: 0, x1: 10, y1: 10 }, { x0: 5, y0: 5, x1: 20, y1: 20 })).toBe(true);
    expect(rectsOverlap({ x0: 0, y0: 0, x1: 10, y1: 10 }, { x0: 12, y0: 0, x1: 20, y1: 10 })).toBe(false);
    expect(rectsOverlap({ x0: 0, y0: 0, x1: 10, y1: 10 }, { x0: 12, y0: 0, x1: 20, y1: 10 }, 3)).toBe(true);
  });
  it('fades the marker that sits on the objective panel (the m01_beat2_ladder case) and keeps one in the open', () => {
    // The lantern icon drawn at the top left, 0.7 m from the rat, over the "Climb" line.
    expect(markerOpacity(markerRect(110, 70, false), [tracker])).toBe(0);
    expect(markerOpacity(markerRect(700, 300, false), [tracker])).toBe(1);
  });
  it('an edge marker is wider (arrow) and any panel in the list fades it', () => {
    const e = markerRect(100, 400, true);
    const n = markerRect(100, 400, false);
    expect(e.x1 - e.x0).toBeGreaterThan(n.x1 - n.x0);
    const chips = { x0: 1100, y0: 16, x1: 1264, y1: 60 };
    expect(markerOpacity(markerRect(1180, 90, false), [tracker, chips])).toBe(0);
  });
  it('no panels means fully shown', () => {
    expect(markerOpacity(markerRect(10, 10, true), [])).toBe(1);
  });
});

describe('edge marker slides along the border (P2-012, from the P2-002 verifier)', () => {
  const W = 1280;
  const H = 720;
  const M = 44;
  const tracker: Rect = { x0: 18, y0: 18, x1: 400, y1: 110 };
  const subtitles: Rect = { x0: 240, y0: 600, x1: 1040, y1: 700 };

  it('a clear marker stays where it is', () => {
    const r = slideAlongBorder({ x: 900, y: M }, [tracker, subtitles], W, H, M);
    expect(r).toEqual({ x: 900, y: M, moved: false });
  });

  it('a marker over the objective panel slides to the nearest free spot on the border instead of vanishing', () => {
    const at = { x: 200, y: M };
    expect(markerOpacity(markerRect(at.x, at.y, true), [tracker, subtitles])).toBe(0);
    const r = slideAlongBorder(at, [tracker, subtitles], W, H, M);
    expect(r).not.toBeNull();
    expect(r?.moved).toBe(true);
    // on the border, clear of both panels
    const p = r as { x: number; y: number };
    expect(p.y === M || p.y === H - M || p.x === M || p.x === W - M).toBe(true);
    expect(markerOpacity(markerRect(p.x, p.y, true), [tracker, subtitles])).toBe(1);
    // and nearest: no free spot on the way is skipped (the move is less than half the border)
    expect(Math.hypot(p.x - at.x, p.y - at.y)).toBeLessThan(700);
  });

  it('a marker at the bottom slides sideways along the subtitle box edge', () => {
    const r = slideAlongBorder({ x: 640, y: H - M }, [subtitles], W, H, M);
    expect(r?.moved).toBe(true);
    expect(markerOpacity(markerRect(r!.x, r!.y, true), [subtitles])).toBe(1);
  });

  it('returns null only when panels cover the whole border', () => {
    const wall: Rect = { x0: -10, y0: -10, x1: W + 10, y1: H + 10 };
    expect(slideAlongBorder({ x: 640, y: M }, [wall], W, H, M)).toBeNull();
  });

  it('border parameter and point are inverse', () => {
    for (const p of [{ x: 300, y: M }, { x: W - M, y: 300 }, { x: 700, y: H - M }, { x: M, y: 200 }]) {
      const s = borderParam(p.x, p.y, W, H, M);
      const q = borderPoint(s, W, H, M);
      expect(q.x).toBeCloseTo(p.x, 5);
      expect(q.y).toBeCloseTo(p.y, 5);
    }
    expect(borderLength(W, H, M)).toBe(2 * (W - 2 * M + H - 2 * M));
  });
});

describe('HUD off the rat (P2-115)', () => {
  const rat: Rect = { x0: 600, y0: 380, x1: 690, y1: 470 };
  it('ratOverlaps names every item on the rat and none beside it', () => {
    const items = [
      { name: 'stamina', rect: rectAt(640, 420, 46, 46) },
      { name: 'eye', rect: rectAt(700, 400, 70, 66) },
      { name: 'beside', rect: rectAt(720, 420, 46, 46) },
      { name: 'touching', rect: { x0: 690, y0: 400, x1: 730, y1: 440 } },
      { name: 'empty', rect: { x0: 620, y0: 400, x1: 620, y1: 440 } },
    ];
    expect(ratOverlaps(rat, items)).toEqual(['stamina', 'eye']);
    expect(ratOverlaps(null, items)).toEqual([]);
    // A pad lets small grazes pass.
    expect(ratOverlaps(rat, [{ name: 'graze', rect: { x0: 686, y0: 400, x1: 720, y1: 440 } }], 6)).toEqual([]);
  });
  it('awaySide picks the side away from the centre line and keeps it near the middle', () => {
    expect(awaySide({ x0: 300, y0: 0, x1: 380, y1: 10 }, 1280, 'right')).toBe('left');
    expect(awaySide({ x0: 900, y0: 0, x1: 980, y1: 10 }, 1280, 'left')).toBe('right');
    expect(awaySide({ x0: 610, y0: 0, x1: 690, y1: 10 }, 1280, 'left')).toBe('left');
    expect(awaySide({ x0: 610, y0: 0, x1: 690, y1: 10 }, 1280, 'right')).toBe('right');
  });
  it('besideRat puts the widget next to the rat and never on it, also at the screen edge', () => {
    const r = besideRat(rat, 46, 46, 1280, 720, 'right');
    expect(r.side).toBe('right');
    expect(r.x - 23).toBeGreaterThanOrEqual(rat.x1 + 10 - 1e-6);
    expect(ratOverlaps(rat, [{ name: 'w', rect: rectAt(r.x, r.y, 46, 46) }])).toEqual([]);
    // Rat against the right edge: the right side is clamped onto it, so the widget goes left.
    const edge: Rect = { x0: 1200, y0: 380, x1: 1275, y1: 470 };
    const e = besideRat(edge, 46, 46, 1280, 720, 'right');
    expect(e.side).toBe('left');
    expect(ratOverlaps(edge, [{ name: 'w', rect: rectAt(e.x, e.y, 46, 46) }])).toEqual([]);
    // A rat as wide as the screen: above it.
    const wide: Rect = { x0: 5, y0: 380, x1: 1275, y1: 470 };
    const a = besideRat(wide, 46, 46, 1280, 720, 'left');
    expect(a.side).toBe('above');
    expect(a.y + 23).toBeLessThanOrEqual(wide.y0);
  });
  it('P3-006 pipsBeside: under the stamina slot, edges toward the rat lined up, never on the rat; above at the bottom', () => {
    const slot = besideRat(rat, 46, 46, 1280, 720, 'right');
    const p = pipsBeside(rat, slot, 46, 60, 21, 1280, 720);
    expect(p.x - 30).toBeCloseTo(slot.x - 23);
    expect(p.y - 10.5).toBeGreaterThanOrEqual(slot.y + 23);
    expect(ratOverlaps(rat, [{ name: 'p', rect: rectAt(p.x, p.y, 60, 21) }])).toEqual([]);
    const left = besideRat(rat, 46, 46, 1280, 720, 'left');
    const q = pipsBeside(rat, left, 46, 60, 21, 1280, 720);
    expect(q.x + 30).toBeCloseTo(left.x + 23);
    // A slot at the bottom edge: the pips go above it.
    const low = pipsBeside(rat, { x: slot.x, y: 720 - 12 - 23, side: 'right' }, 46, 60, 21, 1280, 720);
    expect(low.y + 10.5).toBeLessThanOrEqual(720 - 12 - 46 - 4 + 1e-6);
  });
  it('pushClear moves a rect out along a direction until it clears the rat', () => {
    const d = pushClear(rectAt(645, 460, 70, 66), rat, { x: 0, y: 1 });
    expect(d.dx).toBe(0);
    expect(460 + d.dy - 33).toBeGreaterThanOrEqual(rat.y1);
    expect(pushClear(rectAt(100, 100, 70, 66), rat, { x: 1, y: 0 })).toEqual({ dx: 0, dy: 0 });
  });
  it('noise ring radius starts outside the rat footprint and grows to a squeak', () => {
    expect(noiseRingMeters(0)).toBeCloseTo(0.1);
    expect(noiseRingMeters(1.4)).toBeGreaterThan(noiseRingMeters(0.35));
    expect(noiseRingMeters(5)).toBeCloseTo(0.2);
    expect(noiseRingMeters(50)).toBeCloseTo(0.2);
  });
});

describe('prompt pill off the HUD panels (P4-080)', () => {
  const W = 1920;
  const H = 1080;
  // The objective card at the top left (gate_m18_cp_part1: the HOOK pill held on the top edge over its text).
  const tracker: Rect = { x0: 24, y0: 24, x1: 700, y1: 250 };
  const pill = (at: { x: number; y: number }, pw = 150, ph = 42): Rect => ({ x0: at.x - pw / 2, y0: at.y - 6 - ph, x1: at.x + pw / 2, y1: at.y - 6 });

  it('keeps a clear pill where it is', () => {
    expect(pillClear({ x: 1200, y: 600 }, 150, 42, [tracker], W, H)).toEqual({ x: 1200, y: 600 });
  });

  it('moves a pill over the tracker to the nearest clear side, never over it', () => {
    const at = pillClear({ x: 660, y: 72 }, 150, 42, [tracker], W, H);
    expect(rectsOverlap(pill(at), tracker, 6)).toBe(false);
    // Right of the card is the short way (about 120 px), not below it.
    expect(at.y).toBe(72);
    expect(at.x).toBeGreaterThan(tracker.x1);
    expect(at.x - 660).toBeLessThan(140);
  });

  it('also keeps clear of a second panel (the toast) and stays on screen', () => {
    const toast: Rect = { x0: 760, y0: 40, x1: 1160, y1: 110 };
    const at = pillClear({ x: 660, y: 72 }, 150, 42, [tracker, toast], W, H);
    expect(rectsOverlap(pill(at), tracker, 6) || rectsOverlap(pill(at), toast, 6)).toBe(false);
    expect(at.x - 75).toBeGreaterThanOrEqual(8);
  });

  it('leaves the pill when there is no clear spot', () => {
    const all: Rect = { x0: 0, y0: 0, x1: W, y1: H };
    expect(pillClear({ x: 500, y: 300 }, 150, 42, [all], W, H)).toEqual({ x: 500, y: 300 });
  });
});

describe('P7-251 HUD scale boxes', () => {
  it('hudScaleFor mirrors the css media queries', () => {
    expect(hudScaleFor(1280, 720)).toBe(1);
    expect(hudScaleFor(1920, 1080)).toBe(1.25);
    expect(hudScaleFor(2560, 1440)).toBe(1.5);
    expect(hudScaleFor(1600, 899)).toBe(1);
    // P7-335: phones and tablets; desktop sizes with a mouse stay as they were.
    expect(hudScaleFor(844, 390)).toBe(0.74);
    expect(hudScaleFor(390, 844)).toBe(0.74);
    expect(hudScaleFor(1180, 820, true)).toBe(0.86);
    expect(hudScaleFor(1366, 1024, true)).toBe(0.86);
    expect(hudScaleFor(820, 1180)).toBe(0.86);
    expect(hudScaleFor(1280, 720)).toBe(1);
    expect(hudScaleFor(1024, 768)).toBe(1);
    expect(hudScaleFor(1920, 1080, true)).toBe(1.25);
  });
  it('markerRect grows about the spot with k', () => {
    const a = markerRect(500, 400, false);
    const b = markerRect(500, 400, false, false, 1.5);
    expect(b.y0).toBeCloseTo(400 - 46 * 1.5, 6);
    expect(b.x1 - 500).toBeCloseTo((a.x1 - 500) * 1.5, 6);
    expect(b.y1 - 400).toBeCloseTo((a.y1 - 400) * 1.5, 6);
    const e = markerRect(500, 400, true, true, 1.25);
    expect(e.y0).toBeCloseTo(400 - 62 * 1.25 - 44 * 1.25, 6);
    expect(markerRect(500, 400, false)).toEqual({ x0: 466, y0: 354, x1: 534, y1: 416 });
  });
});

describe('right-anchored box clear of touch buttons (P7-347)', () => {
  const box: Rect = { x0: 560, y0: 120, x1: 770, y1: 160 };
  it('stays put with no blocker over it', () => {
    expect(clearLeftOf(box, [{ x0: 783, y0: 10, x1: 830, y1: 60 }])).toBe(0);
  });
  it('moves left of a button under it', () => {
    const dx = clearLeftOf(box, [{ x0: 750, y0: 127, x1: 800, y1: 178 }], 8);
    expect(box.x1 + dx).toBe(742);
  });
  it('catches a second button past the first', () => {
    const dx = clearLeftOf(box, [{ x0: 750, y0: 127, x1: 800, y1: 178 }, { x0: 700, y0: 100, x1: 742, y1: 150 }], 8);
    expect(box.x1 + dx).toBeLessThanOrEqual(692);
  });
  it('gives up when it would leave the screen', () => {
    expect(clearLeftOf(box, [{ x0: 300, y0: 100, x1: 800, y1: 200 }], 8, 200)).toBe(0);
  });

  it('P7-196 toastPlace: apart stays, a toast over the card moves right when it fits, else under the card', () => {
    const card = { x0: 16, y0: 16, x1: 661, y1: 252 };
    expect(toastPlace({ x0: 700, y0: 96, x1: 900, y1: 150 }, card, 1280)).toBeNull();
    expect(toastPlace({ x0: 422, y0: 96, x1: 858, y1: 183 }, card, 1280)).toEqual({ dx: 249 });
    // No room on the right of a narrow window: under the card.
    expect(toastPlace({ x0: 261, y0: 10, x1: 583, y1: 60 }, { x0: 16, y0: 16, x1: 600, y1: 227 }, 844)).toEqual({ top: 237 });
    // The status chips on the right: under the card.
    expect(toastPlace({ x0: 422, y0: 96, x1: 858, y1: 183 }, card, 1280, [{ x0: 1000, y0: 100, x1: 1264, y1: 140 }])).toEqual({ top: 262 });
  });
});

