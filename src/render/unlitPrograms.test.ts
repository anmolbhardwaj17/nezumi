import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { keepUnlitPrograms, type ProgramState } from './unlitPrograms';

/** A stand in for three's render properties: one state per material. */
function props(): { stateOf: (m: THREE.Material) => ProgramState; map: Map<THREE.Material, ProgramState> } {
  const map = new Map<THREE.Material, ProgramState>();
  return {
    map,
    stateOf: (m) => {
      let s = map.get(m);
      if (!s) map.set(m, (s = {}));
      return s;
    },
  };
}

describe('keepUnlitPrograms (P3-038)', () => {
  it('sends an unlit material moved to another program back to a re-pick', () => {
    const { stateOf } = props();
    const dust = new THREE.ShaderMaterial();
    Object.assign(stateOf(dust), { currentProgram: 'den', needsLights: false });
    const v0 = dust.version;
    const out = keepUnlitPrograms([dust], stateOf, () => {
      stateOf(dust).currentProgram = 'connector';
      return 7;
    });
    expect(out).toBe(7);
    expect(dust.version).toBe(v0 + 1);
  });

  it('leaves lit materials (three re-picks them on the light change) and unmoved ones alone', () => {
    const { stateOf } = props();
    const fur = new THREE.MeshStandardMaterial();
    const ring = new THREE.MeshBasicMaterial();
    Object.assign(stateOf(fur), { currentProgram: 'den', needsLights: true });
    Object.assign(stateOf(ring), { currentProgram: 'den', needsLights: false });
    const [vf, vr] = [fur.version, ring.version];
    keepUnlitPrograms([fur, ring], stateOf, () => {
      stateOf(fur).currentProgram = 'connector';
    });
    expect(fur.version).toBe(vf);
    expect(ring.version).toBe(vr);
  });

  it('keeps the first program of a material that had none, and resets even when the work throws', () => {
    const { stateOf } = props();
    const fresh = new THREE.ShaderMaterial();
    const dust = new THREE.ShaderMaterial();
    Object.assign(stateOf(dust), { currentProgram: 'den', needsLights: false });
    const [vfresh, vd] = [fresh.version, dust.version];
    expect(() =>
      keepUnlitPrograms([fresh, dust, dust], stateOf, () => {
        stateOf(fresh).currentProgram = 'connector';
        stateOf(dust).currentProgram = 'connector';
        throw new Error('lost context');
      }),
    ).toThrow('lost context');
    expect(fresh.version).toBe(vfresh);
    expect(dust.version).toBe(vd + 1);
  });
});
