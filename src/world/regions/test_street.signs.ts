import type { SignSpec } from '../signage/draw';

/** Sign placements for test_street. Wall face is at z = -3.4, shutter face at z = -3.34. Every text is from words.json. */
export interface PlacedSign {
  id: string;
  spec: SignSpec;
  pos: [number, number, number];
  /** Optional point light that spills the glow onto the wall (colour = spec.color). */
  spill?: { intensity: number; distance: number; offset: [number, number, number] };
}

export const TEST_STREET_SIGNS: readonly PlacedSign[] = [
  {
    id: 'neon_izakaya',
    spec: { style: 'neon', lines: ['居酒屋'], orientation: 'h', width: 1.1, height: 0.5, color: '#ff3d8b', seed: 11 },
    pos: [-0.7, 2.15, -3.385],
    spill: { intensity: 2.2, distance: 5, offset: [0, -0.1, 0.5] },
  },
  {
    id: 'neon_ramen',
    spec: { style: 'neon', lines: ['ラーメン'], orientation: 'v', width: 0.46, height: 1.7, color: '#ff5a3d', seed: 12 },
    pos: [1.05, 3.05, -3.385],
    spill: { intensity: 1.8, distance: 4.5, offset: [0, 0, 0.5] },
  },
  {
    id: 'neon_pachinko',
    spec: { style: 'neon', lines: ['パチンコ'], orientation: 'v', width: 0.5, height: 1.9, color: '#2ee6d6', seed: 13 },
    pos: [-5.1, 2.7, -3.385],
    spill: { intensity: 2.0, distance: 5, offset: [0, 0, 0.5] },
  },
  {
    id: 'box_yakitori',
    spec: { style: 'box', lines: ['焼き鳥'], orientation: 'h', width: 1.2, height: 0.45, color: '#c8281f', ground: '#efe6cc', seed: 14 },
    pos: [3.7, 3.0, -3.38],
  },
  {
    id: 'box_koban',
    spec: { style: 'box', lines: ['交番'], orientation: 'h', width: 0.7, height: 0.3, color: '#1d4f8c', ground: '#e6eff5', ink: '#173f73', seed: 15 },
    pos: [5.2, 2.3, -3.38],
  },
  {
    id: 'wood_junbichu',
    spec: { style: 'wood', lines: ['準備中'], orientation: 'h', width: 0.34, height: 0.15, color: '#efe6cf', seed: 16 },
    pos: [-3.1, 1.3, -3.322],
  },
  {
    id: 'plate_tachiiri',
    spec: { style: 'plate', lines: ['立入禁止'], orientation: 'h', width: 0.62, height: 0.2, color: '#e3b916', hazard: true, seed: 17 },
    pos: [-0.6, 0.62, -3.382],
  },
  {
    id: 'poster_sale',
    spec: { style: 'poster', lines: ['酒', '特売'], orientation: 'h', width: 0.5, height: 0.72, color: '#b8281f', seed: 18 },
    pos: [4.7, 1.25, -3.384],
  },
  {
    id: 'sticker_vending',
    spec: { style: 'sticker', lines: ['冷', '温'], orientation: 'h', width: 0.06, height: 0.12, color: '#2a62c8', lineColors: ['#2a62c8', '#c8281f'], seed: 19 },
    pos: [1.215, 1.26, -2.63],
  },
];
