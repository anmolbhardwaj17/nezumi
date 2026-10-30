import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { LIGHTING_PRESETS } from './look';
import { CARRIED_DECAY, LightingRig, READABILITY_DECAY, SKIP_UNLIT, patchSpotLightLoop, RIM_WALL_CLEAR, fillWallScale, patchPointLightLoop, rimReach, rimWallScale, tunnelScale } from './lightingRig';

describe('LightingRig shadow box follow', () => {
  const make = () => {
    const rig = new LightingRig(new THREE.Scene(), 2048);
    rig.setShadowBounds({ center: new THREE.Vector3(0, 0, 0), halfSize: 5 });
    rig.apply(LIGHTING_PRESETS.night);
    return rig;
  };

  it('moves the light and its target together, keeping the light direction', () => {
    const rig = make();
    const before = rig.key.position.clone().sub(rig.key.target.position);
    rig.setShadowCenter(new THREE.Vector3(3.2, 0, -7.7));
    const after = rig.key.position.clone().sub(rig.key.target.position);
    expect(after.distanceTo(before)).toBeLessThan(1e-6);
    expect(rig.key.target.position.distanceTo(new THREE.Vector3(3.2, 0, -7.7))).toBeLessThan(2 * 5 / 2048 * 2); // within a texel or two
  });

  it('snaps the box to whole shadow texels in light space so a slow walk does not shimmer', () => {
    const rig = make();
    const texel = 10 / 2048;
    const dir = rig.key.target.position.clone().sub(rig.key.position).normalize();
    const inv = new THREE.Matrix4().lookAt(new THREE.Vector3(), dir, new THREE.Vector3(0, 1, 0)).invert();
    const seen = new Set<string>();
    for (let i = 0; i < 40; i++) {
      rig.setShadowCenter(new THREE.Vector3(1 + i * texel * 0.1, 0, 2));
      const l = rig.key.target.position.clone().applyMatrix4(inv);
      expect(Math.abs(l.x / texel - Math.round(l.x / texel))).toBeLessThan(1e-3);
      expect(Math.abs(l.y / texel - Math.round(l.y / texel))).toBeLessThan(1e-3);
      seen.add(`${Math.round(l.x / texel)},${Math.round(l.y / texel)}`);
    }
    expect(seen.size).toBeLessThanOrEqual(6);
  });
});

describe('readability lights near walls and in tunnels (P2-047)', () => {
  it('rim fades out as a wall comes close beyond it', () => {
    expect(rimWallScale(Infinity)).toBe(1);
    expect(rimWallScale(RIM_WALL_CLEAR)).toBe(1);
    expect(rimWallScale(0.1)).toBe(0);
    expect(rimWallScale(-0.2)).toBe(0);
    expect(rimWallScale(0.3)).toBeGreaterThan(0);
    expect(rimWallScale(0.3)).toBeLessThan(rimWallScale(0.45));
  });

  it('fill dims (never off) when a wall is close beyond the rat', () => {
    expect(fillWallScale(Infinity)).toBe(1);
    expect(fillWallScale(0.2)).toBeCloseTo(0.75);
    expect(fillWallScale(0.6)).toBeGreaterThan(0.75);
    expect(fillWallScale(0.6)).toBeLessThan(1);
  });

  it('a lowered light is dimmed, but not so far that pipes go black', () => {
    expect(tunnelScale(0.45, 0.45)).toBe(1);
    expect(tunnelScale(0.07, 0.45)).toBeLessThan(0.5);
    expect(tunnelScale(0.07, 0.45)).toBeGreaterThan(0.35);
    expect(tunnelScale(0.2, 0.45)).toBeGreaterThan(tunnelScale(0.07, 0.45));
  });

  it('setFocus dims the rim against a wall and restores it in the open', () => {
    const rig = new LightingRig(new THREE.Scene(), 512);
    rig.apply(LIGHTING_PRESETS.night);
    const feet = new THREE.Vector3(0, 0, 0);
    const toCam = new THREE.Vector3(0, 0, -1);
    rig.clearance = () => 0.3; // wall 0.3 m in front of the rat
    rig.setFocus(feet, toCam);
    expect(rig.rim.intensity).toBeLessThan(LIGHTING_PRESETS.night.rimIntensity * 0.2);
    rig.clearance = () => 0.8; // wall 0.8 m away: the rim slides in, keeps its distance from the wall, stays on
    rig.setFocus(feet, toCam);
    expect(Math.hypot(rig.rim.position.x, rig.rim.position.z)).toBeCloseTo(rimReach(0.8, Math.hypot(0.45, 0.2)));
    expect(0.8 - Math.hypot(rig.rim.position.x, rig.rim.position.z)).toBeGreaterThanOrEqual(RIM_WALL_CLEAR - 1e-6);
    expect(rig.rim.intensity).toBeGreaterThan(0);
    expect(rig.rim.intensity).toBeLessThan(LIGHTING_PRESETS.night.rimIntensity);
    rig.clearance = () => null;
    rig.setFocus(feet, toCam);
    expect(rig.rim.intensity).toBeCloseTo(LIGHTING_PRESETS.night.rimIntensity);
    expect(rig.fill.intensity).toBeCloseTo(LIGHTING_PRESETS.night.fillIntensity);
    rig.setReadability(0, 0);
    rig.setFocus(feet, toCam);
    expect(rig.fill.intensity + rig.rim.intensity).toBe(0);
  });

  it('patches the point light loop of the three chunk once, and only there', () => {
    const chunk = THREE.ShaderChunk.lights_fragment_begin;
    expect(chunk).toContain('nzSpec');
    expect(chunk.split('nzSpec').length - 1).toBe(2);
    expect(patchPointLightLoop(chunk)).toBe(chunk);
    expect(patchPointLightLoop('nothing')).toBe('nothing');
    expect(new LightingRig(new THREE.Scene(), 512).fill.decay).toBe(READABILITY_DECAY);
  });

  it('patches the spot light loop once for carried lights (P2-020), with a marker no readability light uses', () => {
    const chunk = THREE.ShaderChunk.lights_fragment_begin;
    expect(chunk.split('nzSpotSpec').length - 1).toBe(2);
    expect(chunk).toContain('spotLight.decay - 1.004');
    expect(patchSpotLightLoop(chunk)).toBe(chunk);
    expect(patchSpotLightLoop('nothing')).toBe('nothing');
    expect(Math.abs(CARRIED_DECAY - READABILITY_DECAY)).toBeGreaterThan(0.1);
  });

  it('P5-049 runs the BRDF of a point or spot light only where it reaches the fragment (and nowhere else in the chunk)', () => {
    const chunk = THREE.ShaderChunk.lights_fragment_begin;
    expect(chunk.split(SKIP_UNLIT).length - 1).toBe(2);
    expect(chunk).toContain(`${SKIP_UNLIT}{ vec3 nzSpec`);
    expect(chunk).toContain(`${SKIP_UNLIT}{ vec3 nzSpotSpec`);
    // The directional and hemisphere loops (sun, key) are untouched.
    const dir = chunk.slice(chunk.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'));
    expect(dir).not.toContain(SKIP_UNLIT);
    // three sets `visible` from the colour the light gives the fragment: a zero colour adds nothing to the BRDF.
    expect(THREE.ShaderChunk.lights_pars_begin).toContain('light.visible = ( light.color != vec3( 0.0 ) );');
  });
});
