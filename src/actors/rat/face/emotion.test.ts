import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { FACE_PRESETS, faceForEmotion, hasEmotionFace } from '.';

/** Every `emotion` word in the dialogue files. */
function emotions(): Set<string> {
  const dir = path.resolve(__dirname, '../../../data/dialogue');
  const out = new Set<string>();
  const walk = (o: unknown): void => {
    if (Array.isArray(o)) o.forEach(walk);
    else if (o && typeof o === 'object') {
      const r = o as Record<string, unknown>;
      if (typeof r['emotion'] === 'string') out.add(r['emotion']);
      Object.values(r).forEach(walk);
    }
  };
  for (const f of fs.readdirSync(dir)) if (f.endsWith('.json')) walk(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
  return out;
}

describe('P6-003 emotion to face', () => {
  it('every emotion used in src/data/dialogue maps to a preset', () => {
    const words = [...emotions()];
    expect(words.length).toBeGreaterThan(50);
    expect(words.filter((w) => !hasEmotionFace(w))).toEqual([]);
    for (const w of words) expect(FACE_PRESETS).toContain(faceForEmotion(w));
  });

  it('none or an unknown word reads neutral', () => {
    expect(faceForEmotion(undefined)).toBe('neutral');
    expect(faceForEmotion('zzz')).toBe('neutral');
    expect(faceForEmotion('scared')).toBe('scared');
  });
});
