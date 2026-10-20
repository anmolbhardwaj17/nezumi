import type * as THREE from 'three';

/** The part of three's per material render state this needs (`renderer.properties.get(material)`). */
export interface ProgramState {
  currentProgram?: unknown;
  needsLights?: boolean;
}

/**
 * P3-038: runs `fn` (a compile or draw of live objects in another scene, the precompile's staging scene) and then sends
 * every unlit material it moved to another program back to its own on the next live draw.
 *
 * three keys every program on the scene's light counts, unlit ones too (a ShaderMaterial without `lights`, a
 * MeshBasicMaterial), but only re-picks a program when the lights change for a material that uses them. So compiling the
 * player's dust puffs in the connector's staging scene left them on a program made for the connector's lights that the
 * driver had not linked yet, and the next den frame drew with it: its first use waited on the link (70 to 130 ms under
 * load, the loading_m01_m02 trip start flake). Bumping the material's version makes the next live draw look its program
 * up again for the live scene, which finds the one it already had (nothing compiles). Lit materials re-pick on their own.
 */
export function keepUnlitPrograms<T>(materials: Iterable<THREE.Material>, stateOf: (m: THREE.Material) => ProgramState, fn: () => T): T {
  const before = new Map<THREE.Material, unknown>();
  for (const m of materials) if (!before.has(m)) before.set(m, stateOf(m).currentProgram);
  try {
    return fn();
  } finally {
    for (const [m, prog] of before) {
      const s = stateOf(m);
      // A material with no program yet keeps the one it got (there is no live one to go back to).
      if (prog !== undefined && s.currentProgram !== prog && s.needsLights !== true) m.needsUpdate = true;
    }
  }
}
