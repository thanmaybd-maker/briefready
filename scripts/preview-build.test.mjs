import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyPreview } from './preview-build.mjs';

const endpoint = 'https://briefready-gateway.thanmaybd-maker.workers.dev/api/refine';
const hash = 'abc123abc123';
const html = '<meta http-equiv="Content-Security-Policy" content="connect-src \'self\' ' + new URL(endpoint).origin + ' blob:; object-src \'none\'"><script type="module" src="./assets/index-app.js"></script>';
const entry = 'const gateway="' + endpoint + '"; import("./DeviceCheckPanel-stamp.js")';
const files = new Map([['index.html', html], ['assets/index-app.js', entry], ['assets/DeviceCheckPanel-stamp.js', '"' + hash + '"']]);
const verify = (path, value) => verifyPreview((name) => name === path ? value : files.get(name), hash);

test('finals accepts a matching release with both gateway settings', () => assert.doesNotThrow(() => verify()));
test('an unconfigured or lookalike CSP blocks upload', () => {
  for (const value of ['', new URL(endpoint).origin + '.invalid']) {
    assert.throws(() => verify('index.html', html.replace(new URL(endpoint).origin, value)), /connect-src/);
  }
});
test('the actual entry must use the gateway, even when the CSP is valid', () => {
  for (const value of ['', endpoint + '-wrong']) {
    assert.throws(() => verify('assets/index-app.js', entry.replace(endpoint, value)), /gateway/);
  }
});
test('dirty, missing and stale build stamps all block upload', () => {
  for (const value of [hash + '-dirty', 'unknown', '111111111111']) {
    assert.throws(() => verify('assets/DeviceCheckPanel-stamp.js', '"' + value + '"'), /stamp/);
  }
});
