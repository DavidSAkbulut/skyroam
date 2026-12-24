import test from 'node:test';
import assert from 'node:assert/strict';
import { SUPPORT_URL, supportLink } from '../js/support.js';

test('only https PayPal pages become a support link', () => {
  assert.equal(supportLink('https://paypal.me/someone'), 'https://paypal.me/someone');
  assert.equal(supportLink('https://www.paypal.com/paypalme/someone'), 'https://www.paypal.com/paypalme/someone');
  for (const bad of ['', 'paypal.me/someone', 'http://paypal.me/someone', 'https://paypal.me/', 'https://paypal.me.example.com/x', 'https://paypal.me@example.com/x', 'javascript:alert(1)']) assert.equal(supportLink(bad), '', bad);
});

test('the address in the game is empty or valid', () => {
  assert.ok(SUPPORT_URL === '' || supportLink(SUPPORT_URL));
});
