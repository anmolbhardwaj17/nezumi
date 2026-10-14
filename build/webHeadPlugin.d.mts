// Types for build/webHeadPlugin.mjs (plain JS so the build does not need Node types in the strict tsconfig).
import type { Plugin } from 'vite';

/** Every head file (icons, web manifest, share image) by file name. */
export function buildHeadFiles(root: string): Promise<Record<string, Uint8Array>>;

/** Injects the page head tags into index.html and writes the head files (dist at build, memory in dev). */
export function webHeadPlugin(): Plugin;

/** Where the share image comes from: keyart_og_share plus the title overlay, else the committed placeholder. */
export function shareImageSource(
  root: string,
  manifest?: unknown,
): { kind: 'art'; art: string; overlay: string } | { kind: 'placeholder'; placeholder: string };

/** The art cropped to 1200x630 with the transparent title overlay on top, as a JPEG under 1 MB. */
export function composeShareImage(artPath: string, overlayPath: string): Promise<Uint8Array>;
