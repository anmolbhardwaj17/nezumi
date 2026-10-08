export interface BoneMatch {
  map: { spine: string[]; hips?: string; neck?: string; head?: string } & Record<string, string | string[] | undefined>;
  missing: string[];
}
export function tokens(name: string): string[];
export function classify(name: string): { side: 'L' | 'R' | null; key: string; words: string[] };
export function partOf(name: string): { part: string; side: 'L' | 'R' | null; rank: number } | null;
export function matchHumanoid(names: readonly string[]): BoneMatch;
export function describeMissing(key: string): string;
export const REQUIRED_SIDED: string[];
