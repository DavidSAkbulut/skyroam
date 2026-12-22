// Growing vertex buffers and a tiny .glb writer (z up, metres), used in the building worker.
// Every vertex: position, normal, TEXCOORD_0 (metres on a wall, image uv on a roof), TEXCOORD_1 (seed, kind).
export const KIND = { WALL: 0, ROOF: 1, GLASS: 2, STONE: 3, LEAD: 4, STEEL: 5 };

export class Mesh {
  constructor() { this.cap = 4096; this.n = 0; this.data = new Float32Array(this.cap * 10); this.idx = []; }

  vertex(p, n, u, v, seed, kind) {
    if (this.n === this.cap) { this.cap *= 2; const d = new Float32Array(this.cap * 10); d.set(this.data); this.data = d; }
    this.data.set([p[0], p[1], p[2], n[0], n[1], n[2], u, v, seed, kind], this.n * 10);
    return this.n++;
  }

  quad(a, b, c, d) { this.idx.push(a, b, c, a, c, d); }

  /** Vertical cylinder or cone. r1 at z0, r2 at z1. */
  tube(x, y, z0, z1, r1, r2, sides, seed, kind) {
    const first = this.n, slope = (r1 - r2) / Math.max(0.01, z1 - z0), len = Math.hypot(1, slope);
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a), nrm = [c / len, s / len, slope / len];
      this.vertex([x + c * r1, y + s * r1, z0], nrm, a * r1, z0, seed, kind);
      this.vertex([x + c * r2, y + s * r2, z1], nrm, a * r1, z1, seed, kind);
    }
    for (let i = 0; i < sides; i++) { const k = first + i * 2; this.quad(k, k + 2, k + 3, k + 1); }
  }

  /** Half sphere (a dome), squashed by `flat`. */
  dome(x, y, z, r, seed, kind, flat = 0.85) {
    const first = this.n, S = 16, T = 6;
    for (let j = 0; j <= T; j++) for (let i = 0; i <= S; i++) {
      const a = (i / S) * Math.PI * 2, b = (j / T) * Math.PI / 2, c = Math.cos(b);
      const n = [Math.cos(a) * c, Math.sin(a) * c, Math.sin(b)];
      this.vertex([x + n[0] * r, y + n[1] * r, z + n[2] * r * flat], n, a * r, b * r, seed, kind);
    }
    for (let j = 0; j < T; j++) for (let i = 0; i < S; i++) { const k = first + j * (S + 1) + i; this.quad(k, k + 1, k + S + 2, k + S + 1); }
  }

  /** Box between two points: a beam with a width and a height. */
  beam(p, q, w, h, seed, kind) {
    const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], len = Math.hypot(...d) || 1, f = d.map(v => v / len);
    let s = [f[1], -f[0], 0]; const sl = Math.hypot(...s);
    s = sl < 1e-3 ? [1, 0, 0] : s.map(v => v / sl);
    const u = [s[1] * f[2] - s[2] * f[1], s[2] * f[0] - s[0] * f[2], s[0] * f[1] - s[1] * f[0]];
    const at = (o, a, b) => o.map((v, i) => v + s[i] * a * w / 2 + u[i] * b * h / 2);
    for (const [n, a1, b1, a2, b2] of [[s, 1, -1, 1, 1], [s.map(v => -v), -1, 1, -1, -1], [u, 1, 1, -1, 1], [u.map(v => -v), -1, -1, 1, -1]]) {
      const i = this.vertex(at(p, a1, b1), n, 0, 0, seed, kind); this.vertex(at(q, a1, b1), n, len, 0, seed, kind);
      this.vertex(at(q, a2, b2), n, len, h, seed, kind); this.vertex(at(p, a2, b2), n, 0, h, seed, kind);
      this.quad(i, i + 1, i + 2, i + 3);
    }
  }

  /** → Uint8Array with a .glb, optionally with a JPEG as the base colour texture. */
  toGlb(jpeg) {
    const verts = this.data.slice(0, this.n * 10), index = new Uint32Array(this.idx);
    const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < verts.length; i += 10) for (let k = 0; k < 3; k++) { min[k] = Math.min(min[k], verts[i + k]); max[k] = Math.max(max[k], verts[i + k]); }
    const vb = verts.byteLength, ib = index.byteLength, jb = jpeg ? jpeg.byteLength : 0;
    const acc = (byteOffset, type) => ({ bufferView: 0, byteOffset, componentType: 5126, count: this.n, type });
    const json = {
      asset: { version: '2.0' }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0 }],
      meshes: [{ primitives: [{ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2, TEXCOORD_1: 3 }, indices: 4, material: 0 }] }],
      materials: [{ pbrMetallicRoughness: { metallicFactor: 0, roughnessFactor: 1, ...(jpeg ? { baseColorTexture: { index: 0 } } : {}) } }],
      accessors: [{ ...acc(0, 'VEC3'), min, max }, acc(12, 'VEC3'), acc(24, 'VEC2'), acc(32, 'VEC2'), { bufferView: 1, componentType: 5125, count: index.length, type: 'SCALAR' }],
      bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: vb, byteStride: 40, target: 34962 }, { buffer: 0, byteOffset: vb, byteLength: ib, target: 34963 }],
      buffers: [{ byteLength: vb + ib + jb }],
    };
    if (jpeg) {
      json.bufferViews.push({ buffer: 0, byteOffset: vb + ib, byteLength: jb });
      Object.assign(json, { images: [{ bufferView: 2, mimeType: 'image/jpeg' }], samplers: [{ magFilter: 9729, minFilter: 9987, wrapS: 33071, wrapT: 33071 }], textures: [{ source: 0, sampler: 0 }] });
    }
    const head = new TextEncoder().encode(JSON.stringify(json)), hl = Math.ceil(head.length / 4) * 4, bl = Math.ceil((vb + ib + jb) / 4) * 4;
    const out = new Uint8Array(28 + hl + bl), dv = new DataView(out.buffer);
    out.fill(32, 20, 20 + hl);
    [[0, 0x46546c67], [4, 2], [8, out.length], [12, hl], [16, 0x4e4f534a], [20 + hl, bl], [24 + hl, 0x004e4942]].forEach(([o, v]) => dv.setUint32(o, v, true));
    out.set(head, 20);
    let o = 28 + hl;
    for (const part of [verts, index, jpeg]) if (part) { out.set(new Uint8Array(part.buffer, part.byteOffset, part.byteLength), o); o += part.byteLength; }
    return out;
  }
}
