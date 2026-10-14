// Types for build/webHeadPlugin.mjs (plain JS so the build does not need Node types in the strict tsconfig).
import type { Plugin } from 'vite';

/** Every head file (icons, web manifest, share image) by file name. */
export function buildHeadFiles(root: string): Promise<Record<string, Uint8Array>>;

/** Injects the page head tags into index.html and writes the head files (dist at build, memory in dev). */
export function webHeadPlugin(): Plugin;
