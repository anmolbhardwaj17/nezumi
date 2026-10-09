import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FIXED_SEED, gameRandom, gameRandomSeed, seedGameRandom } from './random';
import { DustPuffs } from '../actors/player/dust';

const draw = (n: number): number[] => Array.from({ length: n }, () => gameRandom());

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.ts$/.test(e.name) && !/\.test\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}

describe('gameRandom (P2-093 seeded randomness)', () => {
  it('starts on the fixed seed and repeats exactly after a reseed', () => {
    seedGameRandom(FIXED_SEED);
    const a = draw(50);
    seedGameRandom(FIXED_SEED);
    expect(draw(50)).toEqual(a);
    expect(gameRandomSeed()).toBe(FIXED_SEED);
    expect(a.every((x) => x >= 0 && x < 1)).toBe(true);
    seedGameRandom(7);
    expect(draw(50)).not.toEqual(a);
  });

  it('makes dust puff lifetimes repeatable from the seed', () => {
    const lives = (): number[] => {
      seedGameRandom(123);
      const d = new DustPuffs();
      for (let i = 0; i < 6; i++) d.spawn(0, 0, 0, 1, [0, 0, 0]);
      return d.lifetimes();
    };
    const a = lives();
    expect(new Set(a).size).toBeGreaterThan(1);
    expect(lives()).toEqual(a);
  });

  it('game code never calls Math.random (gameplay, AI, blinks and idles use seeded streams)', () => {
    const src = path.resolve(__dirname, '..');
    const hits = walk(src).filter((f) => /Math\.random\s*\(/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.relative(src, f));
    expect(hits).toEqual([]);
  });
});
