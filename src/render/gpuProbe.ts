/**
 * P7-197: a quick GPU probe at boot, so a weak GPU starts on the Low preset (a saved preset always wins; settings.ts).
 * One throwaway WebGL2 context: the unmasked renderer string and the largest texture size, then the context is dropped.
 */
export interface GpuInfo {
  /** Unmasked renderer (WEBGL_debug_renderer_info), else the masked one; '' when unknown. */
  renderer: string;
  maxTextureSize: number;
  webgl2: boolean;
}

/** Software renderers and old integrated or mobile parts that cannot hold Medium at 30 fps. */
const WEAK = [
  /swiftshader|llvmpipe|softpipe|software|basic render|microsoft basic/i,
  /intel\(r\)? (?:hd|uhd) graphics/i,
  /mali-[gt]?\d{1,2}(?!\d)/i,
  /adreno[^\d]{0,12}[1-5]\d\d(?!\d)/i,
  /powervr|videocore|vivante/i,
];

/** True when the probe says the GPU is weak. An unknown renderer (masked by the browser) is not weak. */
export function weakGpu(info: GpuInfo | null): boolean {
  if (!info) return false;
  if (!info.webgl2) return true;
  if (info.maxTextureSize > 0 && info.maxTextureSize < 8192) return true;
  return WEAK.some((re) => re.test(info.renderer));
}

/** Reads the GPU once; null when no canvas or WebGL is available (tests, very old browsers). Never throws. */
export function probeGpu(): GpuInfo | null {
  try {
    if (typeof document === 'undefined') return null;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 1;
    const gl = canvas.getContext('webgl2', {
      powerPreference: 'high-performance',
      failIfMajorPerformanceCaveat: false,
    });
    if (!gl) return { renderer: '', maxTextureSize: 0, webgl2: false };
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '';
    const maxTextureSize = Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { renderer, maxTextureSize, webgl2: true };
  } catch {
    return null;
  }
}
