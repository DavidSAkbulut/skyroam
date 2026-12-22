// Runs cockpits_tr.py in Blender and writes the corners of the live displays into js/models3d.js.
// Raise CACHE in sw.js afterwards: installed copies would show the old model under the new displays.
//   node tools/models/cockpits_tr.mjs "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" [kaan|hurjet|hurkus ...]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const [blender = 'blender', ...only] = process.argv.slice(2), root = new URL('../../', import.meta.url), file = new URL('js/models3d.js', root);
const log = execFileSync(blender, ['-b', '--factory-startup', '-P', 'tools/models/cockpits_tr.py', '--', 'models/cockpits', ...only], { cwd: root, encoding: 'utf8', maxBuffer: 1 << 26 });
const found = [...log.matchAll(/^DISPLAYS (\w+) (\d+) triangles (.*)$/gm)];
if (found.length !== (only.length || 3)) throw new Error(`Blender did not finish:\n${log.slice(-2000)}`);
const list = v => `[${v.join(', ')}]`;
let src = fs.readFileSync(file, 'utf8');
const eol = src.includes('\r\n') ? '\r\n' : '\n';
for (const [, name, , json] of found) {
  const head = `  'models/cockpits/${name}.glb': [${eol}`, a = src.indexOf(head), b = src.indexOf(`${eol}  ],`, a);
  if (a < 0 || b < 0) throw new Error(`no entry for ${name} in js/models3d.js`);
  const rows = JSON.parse(json).map(d => `    { k: '${d.k}', tl: ${list(d.tl)}, tr: ${list(d.tr)}, bl: ${list(d.bl)}${d.edge ? `, edge: ${list(d.edge)}` : ''} },`);
  src = src.slice(0, a) + head + rows.join(eol) + src.slice(b);
}
fs.writeFileSync(file, src);
process.stdout.write(found.map(f => `${f[1]}: ${f[2]} triangles`).join('\n') + '\n');
