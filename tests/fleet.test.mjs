import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { FLEET } from '../js/fleet.js';
import { MODEL_CREDITS } from '../js/models3d.js';

const root = new URL('../', import.meta.url);
const OWN = ['hurjet', 'hurkus', 'bayraktar-tb2', 'akinci', 'vecihi-k6', 'nud-36'].map(n => `models/${n}.glb`); // built for SkyRoam, no third-party credit
const urls = FLEET.map(a => a.model?.url).filter(Boolean);

test('aircraft ids are unique', () => {
  assert.equal(new Set(FLEET.map(a => a.id)).size, FLEET.length);
});

test('every 3D model file exists and is a .glb', () => {
  for (const u of urls) {
    assert.ok(existsSync(new URL(u, root)), u);
    assert.equal(readFileSync(new URL(u, root)).toString('latin1', 0, 4), 'glTF', u);
  }
});

test('every third-party model is credited in the game and in the README', () => {
  const readme = readFileSync(new URL('README.md', root), 'utf8');
  for (const u of urls.filter(x => !OWN.includes(x))) {
    assert.ok(MODEL_CREDITS[u], `no credit for ${u}`);
    assert.ok(readme.includes(`\`${u.replace('models/', '')}\``), `no README credit for ${u}`);
  }
});

test('the README states the right number of aircraft', () => {
  assert.match(readFileSync(new URL('README.md', root), 'utf8'), new RegExp(`Pick one of ${FLEET.length} real`));
  assert.match(readFileSync(new URL('README.md', root), 'utf8'), new RegExp(`Real 3D models\\*\\* for ${urls.length} types`));
});
