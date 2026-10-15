/**
 * P2B-111: every shader program three holds for one material (its `properties` entry), not only the current one.
 *
 * A transparent double sided material draws in two passes (back faces, then front) with a program each (`flipSided` is in
 * the program key): `renderer.compile` makes both, but `currentProgram` is only the front one. The back one was left out
 * of the precompile's wait and first use, so its first use (three reads the link status and uniforms, sync calls) came in
 * the background geometry pass: the den's drip rings took 2 to 15 ms there, 186 ms in a slice under a busy GPU.
 */

export interface ProgramLike {
  isReady(): boolean;
}

/** The programs in a material's three `properties` entry: all of `programs` (keyed by program key), else `currentProgram`. */
export function materialPrograms<P extends ProgramLike>(props: { currentProgram?: P | null; programs?: Map<string, P> | null } | undefined): P[] {
  if (!props) return [];
  const out = new Set<P>();
  if (props.programs) for (const p of props.programs.values()) if (p) out.add(p);
  if (props.currentProgram) out.add(props.currentProgram);
  return [...out];
}
