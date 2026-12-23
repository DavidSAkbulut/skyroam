// node paint.mjs in.glb out.glb "NAME_REGEX:metallic,roughness,brightness;..." : makes paint behave like paint ("-" keeps a value)
// (roughness 0 turns the sunlit side into one flat patch, pure white glows at night)
import { NodeIO } from '@gltf-transform/core'; import { ALL_EXTENSIONS } from '@gltf-transform/extensions'; import draco3d from 'draco3dgltf';
const [, , inp, out, rules] = process.argv;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'draco3d.decoder': await draco3d.createDecoderModule(), 'draco3d.encoder': await draco3d.createEncoderModule() });
const d = await io.read(inp);
for (const rule of rules.split(';')) {
  const [name, v] = rule.split(':'), [met, rou, dim] = v.split(','), hit = d.getRoot().listMaterials().filter(m => new RegExp(name).test(m.getName()));
  if (!hit.length) throw new Error(`no material matches ${name}`);
  for (const m of hit) {
    if (met !== '-') m.setMetallicFactor(+met);
    if (rou !== '-') m.setRoughnessFactor(+rou);
    if (dim !== '-') m.setBaseColorFactor(m.getBaseColorFactor().map((c, i) => (i < 3 ? c * dim : c)));
  }
  console.log(name, hit.length);
}
await io.write(out, d);
