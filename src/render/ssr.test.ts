import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { applyWetness, makeWettable } from './materials';
import { usePackedRoughness } from './roughness';
import { SSR_MARK, SSR_PROGRAM_KEY, hasSsrMarker, mirrorShare, reflectWet, ssrMarkerAlpha, ssrWetUniform, useSsrMarker } from './ssrMarker';
import { SSR_PARAMS, ssrTargetBytes, ssrTargetSize } from './ssr';
import { QUALITY_PRESETS } from './quality';
import { WEATHER_PRESETS, resolveLook } from './look';
import { setPuddleWet, createPuddleSet, WET_FILM_DARKEN } from './puddle';

/** P2B-009: the High SSR's mask, budget and weather rule (the trace itself is checked in shots). */

type Shader = Parameters<THREE.Material['onBeforeCompile']>[0];
function compile(m: THREE.Material): Shader {
  const sh = { uniforms: {}, vertexShader: THREE.ShaderLib.physical.vertexShader, fragmentShader: THREE.ShaderLib.physical.fragmentShader } as unknown as Shader;
  m.onBeforeCompile(sh, {} as THREE.WebGLRenderer);
  return sh;
}

describe('weather drives the reflections', () => {
  it('a dry or clear look reflects nothing, rain fully, day rain about half', () => {
    expect(reflectWet(0)).toBe(0);
    expect(reflectWet(WEATHER_PRESETS.clear.wetness)).toBe(0);
    expect(reflectWet(resolveLook({ time: 'day', weather: 'clear', era: 'present' }).wetness)).toBe(0);
    expect(reflectWet(resolveLook({ time: 'night', weather: 'rain', era: 'present' }).wetness)).toBe(1);
    expect(reflectWet(resolveLook({ time: 'night', weather: 'heavy_rain', era: 'present' }).wetness)).toBe(1);
    const dayRain = reflectWet(resolveLook({ time: 'day', weather: 'rain', era: 'present' }).wetness);
    expect(dayRain).toBeGreaterThan(0.3);
    expect(dayRain).toBeLessThan(0.8);
    // The flashback's wetness is capped at 0.3: never reflects.
    expect(reflectWet(resolveLook({ time: 'night', weather: 'storm', era: 'past' }).wetness)).toBe(0);
  });
});

describe('SSR mask', () => {
  it('the mirror share falls with roughness: mirror patches reflect, dull patches do not', () => {
    expect(mirrorShare(0.15)).toBe(1);
    expect(mirrorShare(0.255)).toBeGreaterThan(0.9); // the arcade tile's mirror patches
    expect(mirrorShare(0.44)).toBeGreaterThan(0.3); // wet asphalt's mirror patches still reflect
    expect(mirrorShare(0.585)).toBeLessThan(0.1); // the arcade tile's dull patches
    expect(mirrorShare(0.9)).toBe(0);
    for (let r = 0; r < 1; r += 0.05) expect(mirrorShare(r + 0.05)).toBeLessThanOrEqual(mirrorShare(r));
  });

  it('writes alpha 1 when the SSR is off (exactly what three writes for an opaque surface)', () => {
    expect(ssrMarkerAlpha(0, 0.1)).toBe(1);
    expect(ssrMarkerAlpha(1, 0.9)).toBe(1);
    expect(ssrMarkerAlpha(1, 0.1)).toBeCloseTo(1 - SSR_MARK, 6);
  });

  it('patches opaque wettable materials once, with its own cache key and the shared strength uniform', () => {
    const m = makeWettable(new THREE.MeshStandardMaterial({ roughness: 0.75 }), { wetRoughness: 0.42 });
    m.normalMap = new THREE.Texture();
    usePackedRoughness(m, 0.75);
    const before = m.customProgramCacheKey();
    applyWetness(m, 1);
    expect(hasSsrMarker(m)).toBe(true);
    expect(m.customProgramCacheKey()).not.toBe(before);
    expect(m.customProgramCacheKey().endsWith(`|${SSR_PROGRAM_KEY}`)).toBe(true);
    expect(useSsrMarker(m)).toBe(false); // idempotent
    const sh = compile(m);
    expect(sh.fragmentShader).toContain('uniform float ssrWet;');
    expect(sh.fragmentShader).toMatch(/#ifdef OPAQUE\s+gl_FragColor\.a = 1\.0 - 0\.7500 \* ssrWet/);
    // It comes after the packed roughness (it reads the per pixel roughness with its wet patches).
    expect(sh.fragmentShader.indexOf('gl_FragColor.a = 1.0 - ')).toBeGreaterThan(sh.fragmentShader.indexOf('roughPatch( vRoughWorld )'));
    expect((sh.uniforms as Record<string, unknown>)['ssrWet']).toBe(ssrWetUniform);
  });

  it('leaves transparent and dry materials alone', () => {
    const film = makeWettable(new THREE.MeshStandardMaterial({ transparent: true }));
    applyWetness(film, 1);
    expect(hasSsrMarker(film)).toBe(false);
    const prop = new THREE.MeshStandardMaterial({ metalness: 0.8 });
    applyWetness(prop, 1);
    expect(hasSsrMarker(prop)).toBe(false);
  });
});

describe('SSR budget', () => {
  it('stays within the brief: at most 24 steps, half resolution, under the 16 MB High memory cap at DPR 2', () => {
    expect(SSR_PARAMS.steps).toBeLessThanOrEqual(24);
    expect(ssrTargetSize(2560, 1440)).toEqual({ w: 1280, h: 720 });
    expect(ssrTargetBytes(2560, 1440) / 1e6).toBeLessThan(16);
    expect(ssrTargetBytes(2560, 1440, false) / 1e6).toBeLessThan(16);
  });

  it('only High traces (the cards draw under it); Medium draws cards only; Low has neither', () => {
    expect(QUALITY_PRESETS.high.reflections).toBe('ssr');
    expect(QUALITY_PRESETS.high.ao).not.toBe('off'); // the trace reads the AO's half depth
    expect(QUALITY_PRESETS.medium.reflections).toBe('cards');
    expect(QUALITY_PRESETS.low.reflections).toBe('none');
  });
});

describe('weather driven puddles', () => {
  it('a puddle set fades with the weather and hides when dry', () => {
    const root = new THREE.Group();
    const set = createPuddleSet(QUALITY_PRESETS.medium, [{ x: 1, z: 2, rx: 0.3, rz: 0.2, seed: 1 }], { opacity: 0.6 });
    root.add(set);
    expect(set.userData['puddleSpots']).toEqual([{ x: 1, z: 2, rx: 0.3, rz: 0.2 }]);
    expect(setPuddleWet(root, 0)).toBe(1);
    expect(set.visible).toBe(false);
    setPuddleWet(root, 0.5);
    expect(set.visible).toBe(true);
    // P4-049: the film's cover is its opacity times WET_FILM_DARKEN (the floor shows through, darkened).
    expect((set.material as THREE.Material).opacity).toBeCloseTo(0.3 * WET_FILM_DARKEN, 6);
    setPuddleWet(root, 1);
    expect((set.material as THREE.Material).opacity).toBeCloseTo(0.6 * WET_FILM_DARKEN, 6);
  });
});
