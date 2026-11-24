/** P7-198: the build's compressed twins of the delivered media (KTX2 textures, Opus WebM and AAC m4a audio). */
export const MEDIA_VERSION: string;
export const KTX2_ARGS: { colour: string[]; normal: string[] };
export function audioArgs(type: string | undefined, fmt: 'webm' | 'm4a'): string[];
export function basisuPath(): string | null;
export function ffmpegPath(): string | null;
export interface MediaVariants {
  version: number;
  images: Record<string, { from: string; ktx2: string; normalKtx2?: string; thumb: string }>;
  audio: Record<string, { from: string; webm: string; m4a: string }>;
}
export function encodeMedia(o: {
  root: string;
  outDir: string;
  manifest: { images?: Record<string, Record<string, unknown>>; audio?: Record<string, Record<string, unknown>> };
  log?: (s: string) => void;
  textures?: boolean;
  audio?: boolean;
}): Promise<{ variants: MediaVariants; stats: { ktx2: number; ktx2Encoded: number; audio: number; audioEncoded: number; failed: string[]; seconds: number } }>;
