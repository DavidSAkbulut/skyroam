// node strip.mjs in.glb out.glb MATERIAL : drops every surface with this material (a hidden second skin flickers through the paint)
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import { prune } from '@gltf-transform/functions';
const [, , inp, out, name] = process.argv, io = new NodeIO().registerExtensions(ALL_EXTENSIONS), d = await io.read(inp);
let n = 0;
for (const m of d.getRoot().listMeshes()) for (const p of m.listPrimitives()) if (p.getMaterial()?.getName() === name) { p.dispose(); n++; }
if (!n) throw new Error(`no surface uses ${name}`);
await d.transform(prune()); await io.write(out, d);
