import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ADSENSE, adsReady } from '../site/ads.js';

test('ads need a full publisher id and slot', () => {
  assert.ok(adsReady({ client: 'ca-pub-1234567890123456', slot: '1234567890' }));
  for (const bad of [{ client: '', slot: '' }, { client: 'pub-1234567890123456', slot: '1234567890' }, { client: 'ca-pub-1234567890123456', slot: '' }, { client: 'ca-pub-1234567890123456&x=1', slot: '1234567890' }]) assert.equal(adsReady(bad), false);
});

test('the ad settings are empty or complete', () => {
  assert.ok((!ADSENSE.client && !ADSENSE.slot) || adsReady(ADSENSE));
});

test('the game page carries no ads', () => {
  const page = readFileSync(new URL('../play.html', import.meta.url), 'utf8') + readFileSync(new URL('../js/main.js', import.meta.url), 'utf8');
  assert.doesNotMatch(page, /adsbygoogle|googlesyndication|site\/ads\.js/);
});

test('the AdSense account is the same everywhere', () => {
  const read = f => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const id = /^google\.com, pub-(\d{16}), DIRECT, f08c47fec0942fa0\s*$/.exec(read('ads.txt'))?.[1];
  assert.ok(id);
  for (const page of ['index.html', 'privacy.html']) assert.ok(read(page).includes(`<meta name="google-adsense-account" content="ca-pub-${id}">`), page);
  assert.ok(!ADSENSE.client || ADSENSE.client === `ca-pub-${id}`);
});
