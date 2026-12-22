// The KAAN, Hürjet and Hürkuş cockpits: right files, usable display corners, and every page draws in any flight state.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

globalThis.Cesium ??= {};
const { cockpitFor } = await import('../js/models3d.js');
const { ladKaan, caution } = await import('../js/kaan-display.js');
const pages = await import('../js/displays3d.js');

const TYPES = ['kaan', 'hurjet', 'hurkus'];
/** A 2D context that accepts everything and keeps the numbers it was given. */
function fakeContext() {
  const bad = [], gradient = { addColorStop() {} };
  const g = new Proxy({}, {
    get: (t, k) => (k in t ? t[k] : (...a) => { if (a.some(v => typeof v === 'number' && !Number.isFinite(v))) bad.push([k, a]); return /Gradient/.test(String(k)) ? gradient : k === 'measureText' ? { width: 10 } : undefined; }),
    set: (t, k, v) => { t[k] = v; return true; },
  });
  return { g, bad };
}
const flight = over => ({ s: { speed: 120, throttle: 0.6, h: 600, vs: 0, agl: 500 }, inp: { pitch: 0, roll: 0, yaw: 0 }, nav: null, traffic: null, gear: 0, spd: 432, alt: 600, vs: 0, agl: 500, ground: false, acc: 0, hdg: 60, pitch: 2, roll: -10, ...over });

test('each type gets its own cockpit file with display corners that form a rectangle', () => {
  for (const id of TYPES) {
    const c = cockpitFor({ baseId: id, base: { spec: {} } });
    assert.equal(c.url, `models/cockpits/${id}.glb`);
    assert.ok(fs.statSync(new URL(`../${c.url}`, import.meta.url)).size > 1e5);
    assert.ok(c.displays.length >= 3 && c.displays.some(d => d.k === 'hud'));
    for (const d of c.displays) {
      const a = d.tr.map((v, i) => v - d.tl[i]), b = d.bl.map((v, i) => v - d.tl[i]);
      assert.ok(Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) < 1e-4, `${id} ${d.k} is skewed`);
      assert.ok(d.tl[0] > d.tr[0] && d.tl[1] > d.bl[1], `${id} ${d.k} is mirrored or upside down`);
    }
  }
});

test('pages draw without bad numbers on the ground, inverted, with traffic and with a ring ahead', () => {
  const states = [flight(), flight({ ground: true, spd: 0, s: { speed: 0, throttle: 0, h: 0, vs: 0, agl: 0 }, gear: 1, agl: 0 }), flight({ roll: 180, pitch: -89, vs: -80 }),
    flight({ traffic: [{ de: 500, dn: 900, dist: 1030, dAlt: 40, vs: 0 }], nav: { dist: 1800, rel: 0.4 } })];
  for (const d of states) for (const draw of [ladKaan, pages.ladHurjet, pages.tallFlight, pages.tallNav, pages.tallEngine, pages.upFront]) {
    const { g, bad } = fakeContext();
    draw(g, 1024, 440, d, { n1: [0.6, 0.6], engine: 'jet', vmax: 2000, vstall: 230, wind: null });
    assert.deepEqual(bad, [], draw.name);
  }
});

test('KAAN caution field: stall first, silent on the ground', () => {
  assert.equal(caution(flight({ spd: 200 }), 230)[0], 'STALL');
  assert.equal(caution(flight({ agl: 100, vs: -20 }), 230)[0], 'PULL UP');
  assert.equal(caution(flight({ gear: 0.5 }), 230)[0], 'GEAR MOVING');
  assert.equal(caution(flight(), 230), null);
  assert.equal(caution(flight({ ground: true, spd: 0 }), 230), null);
});
