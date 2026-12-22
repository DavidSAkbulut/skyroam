// Reads the pixels of a plain 8-bit RGB(A) PNG without a canvas: browsers with fingerprinting protection
// change canvas pixels a little, and one changed bit in an elevation tile is a 256 m spike.
const paeth = (a, b, c) => { const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c); return pa <= pb && pa <= pc ? a : pb <= pc ? b : c; };

/** PNG bytes → { width, height, channels, data } or null when this reader can't handle the file. */
export async function readPng(buffer) {
  const dv = new DataView(buffer), bytes = new Uint8Array(buffer);
  if (typeof DecompressionStream === 'undefined' || dv.byteLength < 33 || dv.getUint32(0) !== 0x89504e47) return null;
  const width = dv.getUint32(16), height = dv.getUint32(20), channels = { 2: 3, 6: 4 }[bytes[25]];
  if (bytes[24] !== 8 || !channels || bytes[28] !== 0) return null;   // 16-bit, palette or interlaced
  const parts = [];
  for (let at = 8; at + 8 <= dv.byteLength;) {
    const size = dv.getUint32(at);
    if (dv.getUint32(at + 4) === 0x49444154) parts.push(bytes.subarray(at + 8, at + 8 + size));   // IDAT
    at += size + 12;
  }
  const raw = new Uint8Array(await new Response(new Blob(parts).stream().pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  const row = width * channels, data = new Uint8Array(row * height);
  if (raw.length < (row + 1) * height) throw new Error('PNG is cut short');
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (row + 1)], from = y * (row + 1) + 1, to = y * row;
    for (let i = 0; i < row; i++) data[to + i] = raw[from + i];
    if (filter === 1) for (let i = channels; i < row; i++) data[to + i] += data[to + i - channels];
    else if (filter === 2 && y) for (let i = 0; i < row; i++) data[to + i] += data[to + i - row];
    else if (filter > 2) for (let i = 0; i < row; i++) {
      const left = i >= channels ? data[to + i - channels] : 0, up = y ? data[to + i - row] : 0;
      data[to + i] += filter === 3 ? (left + up) >> 1 : paeth(left, up, i >= channels && y ? data[to + i - row - channels] : 0);
    }
  }
  return { width, height, channels, data };
}
