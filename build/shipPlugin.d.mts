import type { Plugin } from 'vite';

/** P7-197: the download size report (every build) and, with `ship`, hashed asset files, sw.js and _headers. */
export function shipPlugin(opts?: { ship?: boolean }): Plugin;
