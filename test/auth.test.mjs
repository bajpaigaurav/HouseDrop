import test from 'node:test';
import assert from 'node:assert/strict';
import {
  contentDisposition,
  createSession,
  generatePin,
  previewInfo,
  sanitizeDeviceName,
  sanitizeFilename,
  sanitizeMime,
  sanitizeTextName,
  verifySession,
} from '../server/auth.js';

test('session tokens accept the signed payload and reject tampering and expiry', () => {
  const secret = 'a'.repeat(64);
  const now = 1_800_000_000_000;
  const token = createSession(secret, 60_000, now);
  const payload = verifySession(secret, token, now + 1000);
  assert.ok(payload);
  assert.equal(payload.exp, now + 60_000);
  assert.equal(verifySession(secret, token, now + 60_001), null);
  assert.equal(verifySession(secret, `${token}x`, now + 1000), null);
  assert.equal(verifySession(secret, token.replace(/.$/, 'x'), now + 1000), null);
  assert.equal(verifySession(secret, 'not-a-token', now + 1000), null);
  assert.equal(verifySession('b'.repeat(64), token, now + 1000), null);
});

test('device labels are sanitized and session tokens carry device identity', () => {
  assert.equal(sanitizeDeviceName('Gaurav <phone>\n'), 'Gaurav phone');
  assert.equal(sanitizeDeviceName(''), 'Guest device');
  assert.equal(sanitizeDeviceName('   '), 'Guest device');
  assert.equal(sanitizeDeviceName('x'.repeat(200)).length, 40);
  const secret = 'a'.repeat(64);
  const token = createSession(secret, 60_000, 1_800_000_000_000, { device: 'Kitchen tablet' });
  const payload = verifySession(secret, token, 1_800_000_001_000);
  assert.equal(payload.dev, 'Kitchen tablet');
  assert.match(payload.did, /^[0-9a-f-]{36}$/);
});

test('PINs are six digits', () => {
  for (let index = 0; index < 50; index += 1) {
    assert.match(generatePin(), /^\d{6}$/);
  }
});

test('filenames are stripped of paths, control characters and unsafe header characters', () => {
  assert.equal(sanitizeFilename('../../etc/passwd'), 'passwd');
  assert.equal(sanitizeFilename('..\\..\\secret.txt'), 'secret.txt');
  assert.equal(sanitizeFilename('bad\nname\u0000.txt'), 'bad_name_.txt');
  assert.equal(sanitizeFilename('a<b>c:"d|e?f*.txt'), 'a_b_c__d_e_f_.txt');
  assert.equal(sanitizeFilename(''), 'file');
  assert.equal(sanitizeFilename('...'), 'file');
  assert.equal(sanitizeFilename('café photo.jpg'), 'café photo.jpg');
  assert.equal(sanitizeFilename(`${'a'.repeat(200)}.txt`).length, 180);
});

test('text labels are stripped of control and path-like characters', () => {
  assert.equal(sanitizeTextName('Front door key'), 'Front door key');
  assert.equal(sanitizeTextName('bad\nname\u0000'), 'bad name');
  assert.equal(sanitizeTextName('../secret/key'), '.. secret key');
  assert.equal(sanitizeTextName(''), 'Shared text');
  assert.equal(sanitizeTextName(undefined), 'Shared text');
  assert.equal(sanitizeTextName('a'.repeat(200)).length, 80);
});

test('mime and preview classification stay conservative', () => {
  assert.equal(sanitizeMime('image/PNG; charset=x'), 'image/png');
  assert.equal(sanitizeMime('text/html\n'), 'text/html');
  assert.equal(sanitizeMime('not a mime'), 'application/octet-stream');
  assert.equal(sanitizeMime(undefined), 'application/octet-stream');
  assert.deepEqual(previewInfo('photo.png'), { kind: 'image', contentType: 'image/png' });
  assert.deepEqual(previewInfo('notes.md'), { kind: 'text', contentType: 'text/plain; charset=utf-8' });
  assert.equal(previewInfo('vector.svg'), null);
  assert.equal(previewInfo('archive.zip'), null);
  assert.deepEqual(previewInfo('payload.html'), { kind: 'text', contentType: 'text/plain; charset=utf-8' });
});

test('content disposition sends a safe fallback and a UTF-8 filename', () => {
  const header = contentDisposition('café notes.txt');
  assert.match(header, /^attachment; filename="caf_ notes\.txt"/);
  assert.match(header, /filename\*=UTF-8''caf%C3%A9%20notes\.txt/);
  const inline = contentDisposition('photo.png', 'inline');
  assert.match(inline, /^inline; /);
});
