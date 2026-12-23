// Usage: see tools/models/README.md
// Replace still propeller blades with a see-through spinning disc.
// Hubs: "x,y,zBack,zFront,rMin,R;m..." (metres, normalised model frame; a leading "m" mirrors the hub to the other side).
// Triangles between zBack and zFront that reach further than rMin (and stay within R) from a hub are blades.
// Optional last argument: "zMax,y0,slope" drops loose parts hanging below the belly line y0 + (zMax - z) * slope behind zMax (an open ramp).
// usage: node prop.mjs in.glb out.glb "0,1.376,-0.36,0,0.2,0.95" 
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { prune, draco, compactPrimitive } from '@gltf-transform/functions'; import draco3d from 'draco3dgltf';
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule(), 'draco3d.encoder': await draco3d.createEncoderModule() });
const [inp, out, hubArg, rampArg] = process.argv.slice(2);
const hubs = hubArg.split(';').flatMap(h => { const m = h.startsWith('m'), b = h.replace(/^m/, '').split(',').map(Number); return m ? [b, [-b[0], ...b.slice(1)]] : [b]; }).map(b => ({ b, zs: 0, n: 0 }));
const ramp = rampArg?.split(',').map(Number);
const doc = await io.read(inp), root = doc.getRoot(), buf = root.listBuffers()[0];
let ramped = 0;
for (const node of root.listNodes()) {
  const mesh = node.getMesh(); if (!mesh) continue; const w = node.getWorldMatrix(), v = [];
  for (const p of mesh.listPrimitives()) {
    const P = p.getAttribute('POSITION'), I = p.getIndices().getArray(), keep = [];
    const at = i => { P.getElement(i, v); return [0, 1, 2].map(k => w[k] * v[0] + w[4 + k] * v[1] + w[8 + k] * v[2] + w[12 + k]); };
    for (let t = 0; t < I.length; t += 3) {
      const q = [at(I[t]), at(I[t + 1]), at(I[t + 2])], cy = (q[0][1] + q[1][1] + q[2][1]) / 3, cz = (q[0][2] + q[1][2] + q[2][2]) / 3;
      const hub = hubs.find(({ b }) => cz > b[2] && cz < b[3] && q.some(c => Math.hypot(c[0] - b[0], c[1] - b[1]) > b[4]) && q.every(c => Math.hypot(c[0] - b[0], c[1] - b[1]) < b[5] * 1.1));
      if (hub) { hub.n++; hub.zs += cz; } else if (ramp && cz < ramp[0] && cy < ramp[1] + (ramp[0] - cz) * ramp[2]) ramped++;
      else keep.push(I[t], I[t + 1], I[t + 2]);
    }
    if (keep.length === I.length) continue;
    if (keep.length) { p.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keep)).setBuffer(buf)); compactPrimitive(p); } else p.dispose();
  }
}
const rings = [[0.12, 0.10], [0.55, 0.16], [0.9, 0.2], [0.97, 0.3], [1, 0]], S = 64, pos = [], col = [], nor = [], idx = [];
for (const { b, zs, n } of hubs) {
  if (!n) throw new Error(`no blades found at hub ${b}`);
  const base = pos.length / 3, z = zs / n;
  rings.forEach(([r, al], i) => {
    for (let s = 0; s <= S; s++) {
      const t = s / S * 2 * Math.PI, c = i >= 3 ? 0.85 : 0.13;
      pos.push(b[0] + Math.cos(t) * r * b[5], b[1] + Math.sin(t) * r * b[5], z); nor.push(0, 0, 1); col.push(c, c * 0.97, c * 0.85, al);
      if (i && s < S) { const o = base + i * (S + 1) + s, q = o - S - 1; idx.push(q, o, q + 1, q + 1, o, o + 1); }
    }
  });
}
const acc = (t, A) => doc.createAccessor().setType(t).setArray(A).setBuffer(buf);
const mat = doc.createMaterial('prop_disc').setAlphaMode('BLEND').setDoubleSided(true).setRoughnessFactor(0.6).setMetallicFactor(0);
const pr = doc.createPrimitive().setMaterial(mat).setIndices(acc('SCALAR', new Uint16Array(idx))).setAttribute('POSITION', acc('VEC3', new Float32Array(pos))).setAttribute('NORMAL', acc('VEC3', new Float32Array(nor))).setAttribute('COLOR_0', acc('VEC4', new Float32Array(col)));
root.listScenes()[0].addChild(doc.createNode('prop_disc').setMesh(doc.createMesh('prop_disc').addPrimitive(pr)));
await doc.transform(prune({ keepAttributes: true }), draco({ quantizePosition: 16 }));
await io.write(out, doc);
console.log(`blades removed ${hubs.map(h => h.n)}, discs at z ${hubs.map(h => (h.zs / h.n).toFixed(2))}, ramp ${ramped}`);
