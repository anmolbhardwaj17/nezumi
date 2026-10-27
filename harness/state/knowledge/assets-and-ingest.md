# Notes: Assets and ingest

- After `assets.mjs add` run `npm run assets:sync` and commit `src/assets/ids.generated.ts` (else `placeholders.test.ts` fails). shoot/verify serve `public/` before `dist/`; no code in public/. Key art and backdrops ingest lanczos3 2560 wide, WebP q94; `ingest.mjs --reprocess --id <id>`. Art bench: `region('artBench', {id, view, look})`.
- A new texture or decal needs a `materials.json` row, a portrait a `PORTRAIT_VARIANT` entry, a backdrop a `BACKDROP_LOOK` entry (plan.ts); `assets.mjs add` prints a `WIRING:` list: do it in the same commit. Prompts: decals fully inside the frame with empty margin; icons need a concrete object.
- Roughness: texture normal maps carry roughness in alpha; after changing `roughness*` in materials.json run `ingest.mjs --roughness --id <id>` (roughnessField.test.ts). Never re-encode normal colour (`webpalpha.mjs`). Wettable surfaces keep `mat.roughness` dry; wetness lives in `roughWet` uniforms. A/B `region('roughness')`, `roughcheck.mjs`.
- Share image and page head: the title is the committed `src/web/og_share_overlay.png` (re-render `sharecard.mjs --overlay`); head tags live in `src/web/pageHead.ts` via `build/webHeadPlugin.mjs`, never in index.html. Harness .mjs can import dependency free .ts (Node 22). /favicon.ico answers 204.
- Name a moved texture count with `region('gpuTextures')`; see verify notes.
