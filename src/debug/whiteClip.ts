/**
 * P4-008: how much of a subject is clipped white in a frame, from two renders of the same frame: with the subject and
 * without it (RGBA bytes, same size). The subject's pixels are the ones that change (summed RGB difference over
 * `diff`); of those, a pixel is clipped when every channel is at or over `clip` (blown out to flat white). Also the
 * near white share (every channel at or over `near`) and the spread of the subject's luminance (detail: a flat white
 * patch has none). Pure.
 */
export interface WhiteClip {
  pixels: number;
  clipped: number;
  share: number;
  nearShare: number;
  meanLum: number;
  lumStd: number;
  /** Brightest 1% luminance of the subject (0..1). */
  p99: number;
}

export function whiteClip(withIt: ArrayLike<number>, without: ArrayLike<number>, o: { diff?: number; clip?: number; near?: number } = {}): WhiteClip {
  const diff = o.diff ?? 36;
  const clip = o.clip ?? 250;
  const near = o.near ?? 240;
  let pixels = 0;
  let clipped = 0;
  let nearN = 0;
  let sum = 0;
  let sum2 = 0;
  const hist = new Uint32Array(256);
  for (let i = 0; i + 3 < withIt.length; i += 4) {
    const r = withIt[i] as number;
    const g = withIt[i + 1] as number;
    const b = withIt[i + 2] as number;
    const d = Math.abs(r - (without[i] as number)) + Math.abs(g - (without[i + 1] as number)) + Math.abs(b - (without[i + 2] as number));
    if (d <= diff) continue;
    pixels++;
    const m = Math.min(r, g, b);
    if (m >= clip) clipped++;
    if (m >= near) nearN++;
    const l = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    sum += l;
    sum2 += l * l;
    hist[Math.min(255, Math.round(l * 255))] = (hist[Math.min(255, Math.round(l * 255))] as number) + 1;
  }
  const mean = pixels ? sum / pixels : 0;
  let acc = 0;
  let p99 = 0;
  for (let k = 255; k >= 0; k--) {
    acc += hist[k] as number;
    if (acc >= pixels * 0.01) {
      p99 = k / 255;
      break;
    }
  }
  return {
    pixels,
    clipped,
    share: pixels ? clipped / pixels : 0,
    nearShare: pixels ? nearN / pixels : 0,
    meanLum: mean,
    lumStd: pixels ? Math.sqrt(Math.max(0, sum2 / pixels - mean * mean)) : 0,
    p99,
  };
}
