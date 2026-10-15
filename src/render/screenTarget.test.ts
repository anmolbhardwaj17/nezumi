import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { screenAlikeTarget } from './screenTarget';

describe('screen alike compile target (P2B-110)', () => {
  it('is marked so three keys programs as for the screen, with an 8 bit colour buffer like the canvas', () => {
    const t = screenAlikeTarget();
    expect((t as unknown as { isXRRenderTarget?: boolean }).isXRRenderTarget).toBe(true);
    expect(t.texture.colorSpace).toBe(THREE.SRGBColorSpace);
    expect(t.texture.type).toBe(THREE.UnsignedByteType);
    expect(t.texture.internalFormat).toBe('RGBA8');
    expect(t.width).toBe(1);
    t.dispose();
  });
  it('relies on three giving an XR marked target the renderer tone mapping and its texture colour space', () => {
    // If a three upgrade drops this rule, Low compiles the wrong programs ahead again (a 170 to 200 ms hand over frame).
    const src = readFileSync(join(process.cwd(), 'node_modules', 'three', 'build', 'three.module.js'), 'utf8');
    expect(src).toMatch(/currentRenderTarget === null \|\| currentRenderTarget\.isXRRenderTarget === true \)\s*\{\s*toneMapping = renderer\.toneMapping/);
    expect(src).toMatch(/currentRenderTarget\.isXRRenderTarget === true \? currentRenderTarget\.texture\.colorSpace/);
  });
});
