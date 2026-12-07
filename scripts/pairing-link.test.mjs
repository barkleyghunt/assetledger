import test from 'node:test';
import assert from 'node:assert/strict';
import { checkPairing, parsePairingLink } from '../mobile/src/lib/pairing.ts';
import { pairingLink } from '../lib/device-pairing.ts';

const code = 'A'.repeat(43);

test('the phone reads the link the website makes', () => {
  assert.deepEqual(parsePairingLink(pairingLink('https://assetledger.example.com', code)), { server: 'https://assetledger.example.com', code });
});

test('only https servers and well-formed codes are accepted', () => {
  assert.equal(checkPairing('http://assetledger.example.com', code), null);
  assert.equal(checkPairing('https://evil.example.com/path', code), null);
  assert.equal(checkPairing('https://assetledger.example.com', 'short'), null);
  assert.equal(checkPairing('https://assetledger.example.com', code + '!'), null);
  assert.equal(checkPairing(undefined, code), null);
});

test('other QR codes are ignored', () => {
  assert.equal(parsePairingLink('https://example.com'), null);
  assert.equal(parsePairingLink('assetledger://other?server=https://a.example.com&code=' + code), null);
  assert.equal(parsePairingLink('not a url'), null);
});
