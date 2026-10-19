// WebP alpha splice (P2B-008): puts a one byte per texel field into the alpha channel of a lossy WebP WITHOUT re-encoding
// its colour. The colour stays the file's own 'VP8 ' bitstream, byte for byte, so the decoded RGB is exactly what it was;
// the field goes into an 'ALPH' chunk (VP8L lossless, green channel, the alpha of WebP's extended format). Used by ingest.mjs
// to pack the roughness into the free alpha of every normal map. Running it again on a packed file gives the same bytes.

const fourcc = (buf, at) => buf.toString('latin1', at, at + 4);

/** The chunks of a RIFF WebP file: [{id, data}] (data without the 8 byte header and pad). */
export function webpChunks(buf) {
  if (buf.length < 12 || fourcc(buf, 0) !== 'RIFF' || fourcc(buf, 8) !== 'WEBP') throw new Error('not a RIFF WebP file');
  const out = [];
  let at = 12;
  while (at + 8 <= buf.length) {
    const id = fourcc(buf, at);
    const size = buf.readUInt32LE(at + 4);
    out.push({ id, data: buf.subarray(at + 8, at + 8 + size) });
    at += 8 + size + (size & 1);
  }
  return out;
}

/** Width and height from a 'VP8 ' (lossy) keyframe payload. */
export function vp8Size(data) {
  if (data.length < 10 || data[3] !== 0x9d || data[4] !== 0x01 || data[5] !== 0x2a) throw new Error('VP8 chunk without a keyframe start code');
  return { w: data.readUInt16LE(6) & 0x3fff, h: data.readUInt16LE(8) & 0x3fff };
}

function chunk(id, data) {
  const head = Buffer.alloc(8);
  head.write(id, 0, 'latin1');
  head.writeUInt32LE(data.length, 4);
  return data.length & 1 ? Buffer.concat([head, data, Buffer.alloc(1)]) : Buffer.concat([head, data]);
}

/** True when the file carries an alpha chunk. */
export function hasAlphaChunk(buf) {
  return webpChunks(buf).some((c) => c.id === 'ALPH');
}

/**
 * Returns `webp` (a lossy WebP, plain or extended) with `alpha` (w x h bytes) as its alpha channel. The 'VP8 ' chunk is
 * kept as it is; any old 'ALPH' and 'VP8X' are replaced. `sharp` encodes the field losslessly.
 */
export async function packAlpha(webp, alpha, sharp) {
  const chunks = webpChunks(webp);
  const vp8 = chunks.find((c) => c.id === 'VP8 ');
  if (!vp8) throw new Error('only lossy (VP8) WebP files can take a packed alpha');
  const { w, h } = vp8Size(vp8.data);
  if (alpha.length !== w * h) throw new Error(`alpha is ${alpha.length} bytes, the image is ${w}x${h}`);
  const ll = await sharp(Buffer.from(alpha.buffer, alpha.byteOffset, alpha.length), { raw: { width: w, height: h, channels: 1 } })
    .webp({ lossless: true, effort: 6 })
    .toBuffer();
  const vp8l = webpChunks(ll).find((c) => c.id === 'VP8L');
  if (!vp8l || vp8l.data[0] !== 0x2f) throw new Error('lossless encode gave no VP8L chunk');
  // The VP8L header is the signature byte and 32 bits of size and flags; ALPH holds the image stream after it.
  const alph = Buffer.concat([Buffer.from([0x01]), vp8l.data.subarray(5)]); // compression 1 (lossless), no filter, no preprocessing
  const x = Buffer.alloc(10);
  x[0] = 0x10; // alpha flag
  x.writeUIntLE(w - 1, 4, 3);
  x.writeUIntLE(h - 1, 7, 3);
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), chunk('VP8X', x), chunk('ALPH', alph), chunk('VP8 ', Buffer.from(vp8.data))]);
  const head = Buffer.alloc(8);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(body.length, 4);
  return Buffer.concat([head, body]);
}
