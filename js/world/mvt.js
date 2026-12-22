// Minimal Mapbox Vector Tile reader: just the layers, tags and rings the buildings need.
const text = new TextDecoder();

class Reader {
  constructor(buf, pos = 0, end = buf.length) { this.buf = buf; this.pos = pos; this.end = end; }
  varint() {
    let v = 0, m = 1, b;
    do { b = this.buf[this.pos++]; v += (b & 0x7f) * m; m *= 128; } while (b & 0x80);
    return v;
  }
  bytes() { const n = this.varint(), at = this.pos; this.pos += n; return new Reader(this.buf, at, at + n); }
  string() { const r = this.bytes(); return text.decode(this.buf.subarray(r.pos, r.end)); }
  skip(wire) {
    if (wire === 0) this.varint();
    else if (wire === 1) this.pos += 8;
    else if (wire === 2) { const n = this.varint(); this.pos += n; }
    else if (wire === 5) this.pos += 4;
    else throw new Error(`bad wire type ${wire}`);
  }
  each(fn) { while (this.pos < this.end) { const k = this.varint(); if (fn(k >> 3, this) !== true) this.skip(k & 7); } }
}

function readValue(r) {
  let v = null;
  const view = new DataView(r.buf.buffer, r.buf.byteOffset);
  r.each((f, q) => {
    if (f === 1) v = q.string();
    else if (f === 2) { v = view.getFloat32(q.pos, true); q.pos += 4; }
    else if (f === 3) { v = view.getFloat64(q.pos, true); q.pos += 8; }
    else if (f === 4 || f === 5) v = q.varint();
    else if (f === 6) { const n = q.varint(); v = n % 2 ? -(n + 1) / 2 : n / 2; }
    else if (f === 7) v = q.varint() !== 0;
    else return false;
    return true;
  });
  return v;
}

function readGeometry(r) {
  const rings = [];
  let ring = null, x = 0, y = 0;
  const zz = n => (n % 2 ? -(n + 1) / 2 : n / 2);
  while (r.pos < r.end) {
    const c = r.varint(), op = c & 7, n = c >> 3;
    if (op === 7) continue;
    for (let i = 0; i < n; i++) {
      x += zz(r.varint()); y += zz(r.varint());
      if (op === 1) { ring = []; rings.push(ring); }
      ring.push([x, y]);
    }
  }
  return rings;
}

/** Bytes → { layerName: { extent, features: [{ type, tags, rings }] } } for the wanted layers only. */
export function readTile(bytes, wanted) {
  const out = {};
  new Reader(bytes).each((field, r) => {
    if (field !== 3) return false;
    const layer = r.bytes(), keys = [], values = [], raw = [];
    let name = '', extent = 4096;
    layer.each((f, q) => {
      if (f === 1) name = q.string();
      else if (f === 2) raw.push(q.bytes());
      else if (f === 3) keys.push(q.string());
      else if (f === 4) values.push(readValue(q.bytes()));
      else if (f === 5) extent = q.varint();
      else return false;
      return true;
    });
    if (!wanted.includes(name)) return true;
    out[name] = {
      extent,
      features: raw.map(fr => {
        const ft = { type: 0, tags: {}, rings: [] };
        fr.each((f, q) => {
          if (f === 2) { const t = q.bytes(); while (t.pos < t.end) { const k = t.varint(); ft.tags[keys[k]] = values[t.varint()]; } }
          else if (f === 3) ft.type = q.varint();
          else if (f === 4) ft.rings = readGeometry(q.bytes());
          else return false;
          return true;
        });
        return ft;
      }),
    };
    return true;
  });
  return out;
}
