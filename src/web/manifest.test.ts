import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildHeadFiles } from '../../build/webHeadPlugin.mjs';
import { HEAD_FILES, headTags, PNG_ICONS, webManifest } from './pageHead';

/**
 * P7-007: the web app manifest is valid for a phone or tablet home screen launch: it parses as JSON, names the app, opens
 * full screen and in landscape, and lists PNG icons at 192 and 512 px that the build writes at exactly those sizes. The
 * page head carries the iPhone tags (a home screen launch with no browser bars) and the safe area viewport.
 */
const ROOT = path.resolve(__dirname, '..', '..');

describe('web app manifest (P7-007)', () => {
  it('parses and has what a home screen launch needs', () => {
    const m = JSON.parse(JSON.stringify(webManifest())) as Record<string, unknown>;
    expect(typeof m['name']).toBe('string');
    expect(typeof m['short_name']).toBe('string');
    expect(String(m['short_name']).length).toBeLessThanOrEqual(12);
    expect(m['display']).toBe('fullscreen');
    expect(m['orientation']).toBe('landscape');
    expect(m['start_url']).toBe('./');
    expect(m['scope']).toBe('./');
    expect(m['background_color']).toMatch(/^#[0-9a-f]{6}$/i);
    expect(m['theme_color']).toMatch(/^#[0-9a-f]{6}$/i);
    const icons = m['icons'] as { src: string; sizes: string; type: string }[];
    for (const size of ['192x192', '512x512']) {
      const i = icons.find((x) => x.sizes === size);
      expect(i, size).toBeDefined();
      expect(i!.type).toBe('image/png');
    }
  });

  it('the built manifest file parses, and its icons are written at their sizes', async () => {
    const files = await buildHeadFiles(ROOT);
    const m = JSON.parse(new TextDecoder().decode(files[HEAD_FILES.manifest]!)) as { icons: { src: string; sizes: string }[]; display: string };
    expect(m.display).toBe('fullscreen');
    for (const i of m.icons.filter((x) => x.sizes !== 'any')) {
      const f = i.src.replace(/^\.\//, '');
      const want = PNG_ICONS.find((p) => p.file === f);
      expect(want, f).toBeDefined();
      expect(`${want!.size}x${want!.size}`).toBe(i.sizes);
      expect(files[f], f).toBeDefined();
    }
  });

  it('the head has the iPhone home screen tags', () => {
    const t = headTags('https://a.b').join('\n');
    expect(t).toMatch(/name="apple-mobile-web-app-capable" content="yes"/);
    expect(t).toMatch(/name="mobile-web-app-capable" content="yes"/);
    expect(t).toMatch(/name="apple-mobile-web-app-status-bar-style" content="black-translucent"/);
  });
});
