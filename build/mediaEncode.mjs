// P7-198: compressed copies of the delivered media, made at build time from the files in public/assets (which never change).
//   - textures (manifest images of kind `texture`): KTX2 next to the webp. The colour map is Basis ETC1S (sRGB), the normal
//     map (roughness in its alpha) Basis UASTC with Zstandard (linear). Both carry their full mip chain and are flipped at
//     encode time, because a compressed texture cannot be flipped on upload (the webp path flips its ImageBitmap).
//   - audio (every manifest audio file): Opus in WebM and AAC in .m4a (Safari's fallback) next to the source file.
// Encoders are npm devDependencies only: `basisu` (Basis Universal binaries, ISC) and `ffmpeg-static` (an ffmpeg binary;
// GPL, used as a build tool and never shipped, see decisions.md 2026-11-24). Results are cached by source content and
// settings in node_modules/.cache/nezumi-media (shared by the verify and sweep worktrees through their node_modules link),
// so only new or changed files are encoded. Outputs are hard linked into the build. A missing encoder skips its part with
// one log line: the game then keeps the webp and mp3 files (the variants are optional everywhere).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** Bump when an encoder setting changes: every cached file is then made again. */
export const MEDIA_VERSION = 'p7-198.1';

export const KTX2_ARGS = {
  colour: ['-ktx2', '-mipmap', '-y_flip', '-q', '255'],
  normal: ['-ktx2', '-uastc', '-uastc_level', '2', '-uastc_rdo_l', '3', '-ktx2_zstandard_level', '19', '-linear', '-mipmap', '-y_flip'],
};

/** ffmpeg output settings by audio type: speech is mono and needs far fewer bits than music. */
export function audioArgs(type, fmt) {
  const voice = type === 'voice';
  if (fmt === 'webm') return ['-c:a', 'libopus', '-b:a', voice ? '48k' : '96k', ...(voice ? ['-ac', '1'] : []), '-f', 'webm'];
  return ['-c:a', 'aac', '-b:a', voice ? '64k' : '128k', ...(voice ? ['-ac', '1'] : []), '-movflags', '+faststart', '-f', 'mp4'];
}

const run = (bin, args) =>
  new Promise((resolve, reject) => {
    execFile(bin, args, { maxBuffer: 16 << 20 }, (err, stdout, stderr) => (err ? reject(new Error(`${path.basename(bin)}: ${String(stderr || err.message).slice(-400)}`)) : resolve(stdout)));
  });

/** The basisu binary for this machine, or null. The npm tarball drops the execute bit, so it is set here. */
export function basisuPath() {
  try {
    const dir = path.dirname(require.resolve('basisu/package.json'));
    const plat = process.platform === 'win32' ? 'win' : process.platform;
    const exe = plat === 'win' ? 'basisu.exe' : 'basisu';
    for (const arch of [process.arch, `${process.arch}_sse`]) {
      const p = path.join(dir, 'bin', plat, arch, exe);
      if (!fs.existsSync(p)) continue;
      try {
        fs.accessSync(p, fs.constants.X_OK);
      } catch {
        fs.chmodSync(p, 0o755);
      }
      return p;
    }
  } catch {
    /* not installed */
  }
  return null;
}

export function ffmpegPath() {
  try {
    const p = require('ffmpeg-static');
    return typeof p === 'string' && fs.existsSync(p) ? p : null;
  } catch {
    return null;
  }
}

/** Runs `jobs` (functions returning promises) with at most `limit` at once. */
async function pool(jobs, limit) {
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const i = next++;
      await jobs[i]();
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, jobs.length)) }, worker));
}

const sha = (...parts) => {
  const h = crypto.createHash('sha256');
  for (const p of parts) h.update(p);
  return h.digest('hex').slice(0, 32);
};

/** Hard links (or copies) a cached file to `to`. */
function place(from, to) {
  fs.mkdirSync(path.dirname(to), { recursive: true });
  try {
    fs.rmSync(to, { force: true });
    fs.linkSync(from, to);
  } catch {
    fs.copyFileSync(from, to);
  }
}

/** Writes `bytes` to the cache atomically (two builds may share the cache). */
function cacheWrite(file, bytes) {
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
  fs.writeFileSync(tmp, bytes);
  fs.renameSync(tmp, file);
}

const swapExt = (rel, ext) => rel.replace(/\.[A-Za-z0-9]+$/, ext);

/**
 * Encodes (or takes from the cache) every variant the manifest's files need and links them into `outDir`. Returns the
 * variants table (`assets/variants.json` shape) and counts for the build log.
 * @param {{ root: string, outDir: string, manifest: any, log?: (s: string) => void, textures?: boolean, audio?: boolean }} o
 */
export async function encodeMedia({ root, outDir, manifest, log = () => undefined, textures = true, audio = true }) {
  const cache = path.join(root, 'node_modules', '.cache', 'nezumi-media');
  fs.mkdirSync(cache, { recursive: true });
  const pub = path.join(root, 'public');
  const variants = { version: 1, images: {}, audio: {} };
  const stats = { ktx2: 0, ktx2Encoded: 0, audio: 0, audioEncoded: 0, failed: [] };
  const cpus = os.availableParallelism?.() ?? os.cpus().length;
  const t0 = Date.now();

  const basisu = textures ? basisuPath() : null;
  if (textures && !basisu) log('media: no basisu binary for this machine, textures stay webp only');
  if (basisu) {
    let sharp = null;
    try {
      sharp = (await import('sharp')).default;
    } catch {
      log('media: sharp is missing, textures stay webp only');
    }
    const jobs = [];
    for (const [id, e] of Object.entries(manifest.images ?? {})) {
      if (!sharp || e.kind !== 'texture' || typeof e.path !== 'string') continue;
      const v = { from: e.ingestedAt ?? e.path };
      const one = async (rel, kind) => {
        const src = path.join(pub, rel);
        if (!fs.existsSync(src)) return null;
        const bytes = fs.readFileSync(src);
        const key = sha(MEDIA_VERSION, kind, KTX2_ARGS[kind].join(' '), bytes);
        const hit = path.join(cache, `${key}.ktx2`);
        if (!fs.existsSync(hit)) {
          const tmpPng = path.join(cache, `${key}.${process.pid}.png`);
          const tmpOut = path.join(cache, `${key}.${process.pid}.out.ktx2`);
          try {
            await sharp(bytes).png({ compressionLevel: 1 }).toFile(tmpPng);
            await run(basisu, [...KTX2_ARGS[kind], '-file', tmpPng, '-output_file', tmpOut]);
            fs.renameSync(tmpOut, hit);
            stats.ktx2Encoded++;
          } finally {
            fs.rmSync(tmpPng, { force: true });
            fs.rmSync(tmpOut, { force: true });
          }
        }
        const out = swapExt(rel, '.ktx2');
        place(hit, path.join(outDir, out));
        stats.ktx2++;
        return out;
      };
      jobs.push(async () => {
        try {
          const colour = await one(e.path, 'colour');
          if (!colour) return;
          v.ktx2 = colour;
          if (typeof e.normal === 'string' && e.normal) {
            const n = await one(e.normal, 'normal');
            if (n) v.normalKtx2 = n;
            else return; // a listed normal with no KTX2 twin: keep the whole texture on webp so the pair stays matched
          }
          // An 8 x 8 RGBA thumbnail for the code that averages a map's colour (bake and reflection cards read pixels; a
          // compressed texture has none on the CPU).
          const tkey = sha(MEDIA_VERSION, 'thumb', fs.readFileSync(path.join(pub, e.path)));
          const tfile = path.join(cache, `${tkey}.thumb`);
          if (!fs.existsSync(tfile)) {
            const raw = await sharp(path.join(pub, e.path)).resize(8, 8, { fit: 'fill', kernel: 'cubic' }).ensureAlpha().raw().toBuffer();
            cacheWrite(tfile, raw);
          }
          v.thumb = fs.readFileSync(tfile).toString('base64');
          variants.images[id] = v;
        } catch (err) {
          stats.failed.push(`${id}: ${err instanceof Error ? err.message : String(err)}`);
        }
      });
    }
    // basisu runs several threads itself.
    await pool(jobs, Math.max(2, Math.round(cpus / 3)));
  }

  const ffmpeg = audio ? ffmpegPath() : null;
  if (audio && !ffmpeg) log('media: no ffmpeg binary (ffmpeg-static), audio stays in its delivered format');
  if (ffmpeg) {
    const jobs = [];
    for (const [id, e] of Object.entries(manifest.audio ?? {})) {
      if (typeof e.path !== 'string' || /^(https?:)?\//.test(e.path)) continue;
      const src = path.join(pub, e.path);
      if (!fs.existsSync(src)) continue;
      jobs.push(async () => {
        try {
          const bytes = fs.readFileSync(src);
          const v = { from: e.ingestedAt ?? e.path };
          for (const fmt of ['webm', 'm4a']) {
            if (path.extname(e.path).toLowerCase() === `.${fmt}`) {
              v[fmt] = e.path; // delivered in this format already
              continue;
            }
            const args = audioArgs(e.type, fmt);
            const key = sha(MEDIA_VERSION, fmt, args.join(' '), bytes);
            const hit = path.join(cache, `${key}.${fmt}`);
            if (!fs.existsSync(hit)) {
              const tmp = path.join(cache, `${key}.${process.pid}.tmp.${fmt}`);
              try {
                await run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-map_metadata', '-1', '-vn', ...args, tmp]);
                fs.renameSync(tmp, hit);
                stats.audioEncoded++;
              } finally {
                fs.rmSync(tmp, { force: true });
              }
            }
            const out = swapExt(e.path, `.${fmt}`);
            place(hit, path.join(outDir, out));
            v[fmt] = out;
            stats.audio++;
          }
          variants.audio[id] = v;
        } catch (err) {
          stats.failed.push(`${id}: ${err instanceof Error ? err.message : String(err)}`);
        }
      });
    }
    await pool(jobs, Math.max(2, cpus - 2));
  }
  stats.seconds = Math.round((Date.now() - t0) / 100) / 10;
  return { variants, stats };
}
