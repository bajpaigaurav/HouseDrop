import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHouseDropServer, isPrivateIPv4, isTailscaleIPv4, rankLanCandidates } from '../server/app.js';

const PIN = '246810';
const SECRET = 'test-session-secret-0123456789abcdef0123456789abcdef';

function lanIPv4() {
  for (const list of Object.values(os.networkInterfaces())) {
    for (const info of list || []) {
      if (info.family === 'IPv4' && !info.internal && !info.address.startsWith('169.254.')) {
        return info.address;
      }
    }
  }
  return null;
}

async function withServer(options, fn) {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'housedrop-test-'));
  const hd = await createHouseDropServer({
    dataDir,
    distDir: path.join(dataDir, 'dist'),
    port: 0,
    host: '0.0.0.0',
    pin: PIN,
    sessionSecret: SECRET,
    ...options,
  });
  try {
    const started = await hd.start();
    const base = `http://127.0.0.1:${started.port}`;
    await fn({ hd, base, dataDir, started });
  } finally {
    await hd.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  }
}

function mutationHeaders(extra = {}) {
  return { 'X-HouseDrop': '1', ...extra };
}

async function upload(base, name, body, options = {}) {
  const response = await fetch(`${base}/api/files`, {
    method: 'POST',
    headers: mutationHeaders({
      'X-File-Name': encodeURIComponent(name),
      'X-File-Type': options.type || 'application/octet-stream',
      'Content-Type': 'application/octet-stream',
      ...(options.cookie ? { Cookie: options.cookie } : {}),
    }),
    body: Buffer.isBuffer(body) ? body : Buffer.from(body),
  });
  const data = await response.json().catch(() => null);
  return { response, data };
}

async function shareText(base, { name, text, cookie } = {}) {
  const response = await fetch(`${base}/api/texts`, {
    method: 'POST',
    headers: mutationHeaders({
      'Content-Type': 'application/json',
      ...(cookie ? { Cookie: cookie } : {}),
    }),
    body: JSON.stringify({ name, text }),
  });
  const data = await response.json().catch(() => null);
  return { response, data };
}

function getCookie(response) {
  const setCookie = response.headers.getSetCookie?.()[0] || response.headers.get('set-cookie') || '';
  return setCookie.split(';')[0];
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function openSse(url, extraHeaders = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { headers: { Accept: 'text/event-stream', ...extraHeaders } }, (res) => {
      if (res.statusCode !== 200) {
        reject(new Error(`SSE status ${res.statusCode}`));
        res.resume();
        return;
      }
      let buffer = '';
      const events = [];
      const waiters = [];
      let closed = false;
      const settle = (waiter, value) => {
        clearTimeout(waiter.timer);
        waiter.resolve(value);
      };
      const dispatch = (block) => {
        const data = block
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trim())
          .join('\n');
        if (!data) return;
        let parsed;
        try {
          parsed = JSON.parse(data);
        } catch {
          return;
        }
        events.push(parsed);
        for (let index = waiters.length - 1; index >= 0; index -= 1) {
          const found = events.find(waiters[index].predicate);
          if (found) {
            const [waiter] = waiters.splice(index, 1);
            settle(waiter, found);
          }
        }
      };
      res.setEncoding('utf8');
      res.on('data', (chunk) => {
        buffer += chunk;
        let boundary;
        while ((boundary = buffer.indexOf('\n\n')) >= 0) {
          dispatch(buffer.slice(0, boundary));
          buffer = buffer.slice(boundary + 2);
        }
      });
      const waitFor = (predicate, timeoutMs = 3000) => new Promise((resolveWait, rejectWait) => {
        const existing = events.find(predicate);
        if (existing) {
          resolveWait(existing);
          return;
        }
        const waiter = { predicate, resolve: resolveWait, timer: null };
        waiter.timer = setTimeout(() => {
          const index = waiters.indexOf(waiter);
          if (index >= 0) waiters.splice(index, 1);
          rejectWait(new Error('SSE event timed out'));
        }, timeoutMs);
        waiters.push(waiter);
      });
      const close = () => {
        if (closed) return;
        closed = true;
        for (const waiter of waiters.splice(0)) clearTimeout(waiter.timer);
        req.destroy();
      };
      resolve({ waitFor, close, events });
    });
    req.on('error', (error) => {
      if (error.code === 'ECONNRESET') return;
      reject(error);
    });
  });
}

test('health headers and host invite are present; the host gets the PIN and QR', async () => {
  await withServer({}, async ({ base }) => {
    const health = await fetch(`${base}/api/health`);
    assert.equal(health.status, 200);
    const healthBody = await health.json();
    assert.equal(healthBody.ok, true);
    assert.equal(healthBody.name, 'HouseDrop');
    assert.equal(health.headers.get('x-powered-by'), null);
    assert.match(health.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(health.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(health.headers.get('x-frame-options'), 'DENY');
    assert.equal(health.headers.get('referrer-policy'), 'no-referrer');

    const room = await (await fetch(`${base}/api/room`)).json();
    assert.equal(room.authenticated, true);
    assert.equal(room.host, true);
    assert.equal(room.pin, PIN);
    assert.match(room.qrDataUrl, /^data:image\/png;base64,/);
    assert.match(room.joinUrl, new RegExp(`#pin=${PIN}$`));
    assert.ok(Array.isArray(room.lanUrls));
    assert.deepEqual(room.limits, {
      maxFileBytes: 1024 * 1024 * 1024,
      maxStorageBytes: 10 * 1024 * 1024 * 1024,
      maxTextBytes: 8192,
      maxTexts: 100,
    });
  });
});

test('a guest on the LAN must join with the PIN and receives a scoped session', async (t) => {
  const lan = lanIPv4();
  if (!lan) return t.skip('no LAN IPv4 address on this machine');
  await withServer({}, async ({ started }) => {
    const lanBase = `http://${lan}:${started.port}`;
    const room = await (await fetch(`${lanBase}/api/room`)).json();
    assert.equal(room.authenticated, false);
    assert.equal(room.needsPin, true);
    assert.equal(room.pin, undefined);
    assert.equal(room.qrDataUrl, undefined);
    assert.equal((await fetch(`${lanBase}/api/files`)).status, 401);
    assert.equal((await fetch(`${lanBase}/api/texts`)).status, 401);
    assert.equal((await fetch(`${lanBase}/api/events`)).status, 401);
    assert.equal((await fetch(`${lanBase}/`)).status, 503);
    const unauthDelete = await fetch(`${lanBase}/api/files/00000000-0000-4000-8000-000000000000`, {
      method: 'DELETE',
      headers: mutationHeaders(),
    });
    assert.equal(unauthDelete.status, 401);

    const bad = await fetch(`${lanBase}/api/session`, {
      method: 'POST',
      headers: mutationHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ pin: '000000' }),
    });
    assert.equal(bad.status, 401);
    assert.equal((await bad.json()).error, 'BAD_PIN');

    const login = await fetch(`${lanBase}/api/session`, {
      method: 'POST',
      headers: mutationHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ pin: PIN }),
    });
    assert.equal(login.status, 200);
    const setCookie = login.headers.getSetCookie?.()[0] || login.headers.get('set-cookie');
    assert.match(setCookie, /^hd_session=/);
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    assert.match(setCookie, /Max-Age=86400/);
    const cookie = getCookie(login);

    const forwarded = await fetch(`${lanBase}/api/session`, {
      method: 'POST',
      headers: mutationHeaders({ 'Content-Type': 'application/json', 'X-Forwarded-Proto': 'https' }),
      body: JSON.stringify({ pin: PIN }),
    });
    const forwardedCookie = forwarded.headers.getSetCookie?.()[0] || forwarded.headers.get('set-cookie');
    assert.match(forwardedCookie, /; Secure/);

    const logout = await fetch(`${lanBase}/api/session/logout`, { method: 'POST', headers: mutationHeaders() });
    assert.equal(logout.status, 200);
    const clearedCookie = logout.headers.getSetCookie?.()[0] || logout.headers.get('set-cookie');
    assert.match(clearedCookie, /^hd_session=;/);
    assert.match(clearedCookie, /Max-Age=0/);

    const authedRoom = await (await fetch(`${lanBase}/api/room`, { headers: { Cookie: cookie } })).json();
    assert.equal(authedRoom.authenticated, true);
    assert.equal(authedRoom.host, false);
    assert.equal(authedRoom.pin, undefined);
    assert.equal(authedRoom.qrDataUrl, undefined);

    const filesResponse = await fetch(`${lanBase}/api/files`, { headers: { Cookie: cookie } });
    assert.equal(filesResponse.status, 200);
    assert.deepEqual((await filesResponse.json()).files, []);
    const textsResponse = await fetch(`${lanBase}/api/texts`, { headers: { Cookie: cookie } });
    assert.equal(textsResponse.status, 200);
    assert.deepEqual((await textsResponse.json()).texts, []);

    const forged = await fetch(`${lanBase}/api/files`, { headers: { Cookie: 'hd_session=forged.value' } });
    assert.equal(forged.status, 401);
  });
});

test('host shares text live, lists it, enforces limits, and deletes it', async () => {
  await withServer({ maxTextBytes: 64, maxTexts: 2 }, async ({ base }) => {
    const stream = await openSse(`${base}/api/events`);
    try {
      await stream.waitFor((event) => event.type === 'hello');

      const noHeader = await fetch(`${base}/api/texts`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: 'missing header' }),
      });
      assert.equal(noHeader.status, 403);
      assert.equal((await noHeader.json()).error, 'CSRF_HEADER');

      const first = await shareText(base, { name: 'Front door key', text: 'key-abc-123' });
      assert.equal(first.response.status, 201);
      assert.equal(first.data.text.name, 'Front door key');
      assert.equal(first.data.text.text, 'key-abc-123');
      assert.equal(first.data.text.bytes, 11);
      assert.match(first.data.text.id, /^[0-9a-f-]{36}$/);
      const added = await stream.waitFor((event) => event.type === 'text-added' && event.text.id === first.data.text.id);
      assert.equal(added.text.text, 'key-abc-123');

      const list = await (await fetch(`${base}/api/texts`)).json();
      assert.equal(list.texts.length, 1);
      assert.equal(list.texts[0].name, 'Front door key');

      const second = await shareText(base, { name: 'bad\nkey', text: 'second' });
      assert.equal(second.response.status, 201);
      assert.equal(second.data.text.name, 'bad key');

      const blank = await shareText(base, { name: 'x', text: '   ' });
      assert.equal(blank.response.status, 400);
      assert.equal(blank.data.error, 'TEXT_REQUIRED');

      const long = await shareText(base, { name: 'x', text: 'a'.repeat(65) });
      assert.equal(long.response.status, 413);
      assert.equal(long.data.error, 'TEXT_TOO_LONG');
      assert.match(long.data.message, /64 bytes/);

      const third = await shareText(base, { name: 'x', text: 'third' });
      assert.equal(third.response.status, 409);
      assert.equal(third.data.error, 'TEXT_LIMIT');

      const deleted = await fetch(`${base}/api/texts/${first.data.text.id}`, {
        method: 'DELETE',
        headers: mutationHeaders(),
      });
      assert.equal(deleted.status, 200);
      const removed = await stream.waitFor((event) => event.type === 'text-removed' && event.id === first.data.text.id);
      assert.equal(removed.id, first.data.text.id);

      const missing = await fetch(`${base}/api/texts/${first.data.text.id}`, {
        method: 'DELETE',
        headers: mutationHeaders(),
      });
      assert.equal(missing.status, 404);
      const after = await (await fetch(`${base}/api/texts`)).json();
      assert.equal(after.texts.length, 1);
      assert.equal(after.limits.maxTextBytes, 64);
      assert.equal(after.limits.maxTexts, 2);
    } finally {
      stream.close();
    }
  });
});

test('shared text accepts worst-case JSON escaping at a raised byte limit', async () => {
  await withServer({ maxTextBytes: 12000 }, async ({ base }) => {
    const text = '\u0001'.repeat(12000);
    const shared = await shareText(base, { name: 'control text', text });
    assert.equal(shared.response.status, 201);
    assert.equal(shared.data.text.bytes, 12000);
    const listed = await (await fetch(`${base}/api/texts`)).json();
    assert.equal(listed.texts[0].text.length, 12000);
  });
});

test('host settings raising the text limit updates the JSON parser limit', async () => {
  await withServer({}, async ({ base }) => {
    const save = await fetch(`${base}/api/host/settings`, {
      method: 'POST',
      headers: mutationHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ maxTextBytes: 12000 }),
    });
    assert.equal(save.status, 200);
    const text = '\u0001'.repeat(12000);
    const shared = await shareText(base, { name: 'runtime text', text });
    assert.equal(shared.response.status, 201);
    assert.equal(shared.data.text.bytes, 12000);
    const listed = await (await fetch(`${base}/api/texts`)).json();
    assert.equal(listed.texts[0].text.length, 12000);
  });
});

test('concurrent settings writes are serialized without temp-file collisions', async () => {
  await withServer({}, async ({ hd }) => {
    await Promise.all([1, 2, 3, 4].map((minutes) => hd.store.updateSettings({ autoDeleteMinutes: minutes })));
    assert.ok([1, 2, 3, 4].includes(hd.store.settingsSnapshot().autoDeleteMinutes));
    const leftovers = (await fs.readdir(hd.store.dataDir)).filter((name) => name.endsWith('.tmp'));
    assert.deepEqual(leftovers, []);
    const persisted = JSON.parse(await fs.readFile(hd.store.settingsPath, 'utf8'));
    assert.ok([1, 2, 3, 4].includes(persisted.autoDeleteMinutes));
  });
});

test('host uploads, downloads byte-for-byte, and deletes a file', async () => {
  await withServer({ maxFileBytes: 1024 * 1024 }, async ({ hd, base, dataDir }) => {
    const body = Buffer.from([0, 1, 2, 255, ...Buffer.from('hello house')]);
    const { response, data } = await upload(base, '../notes/hello.bin', body, { type: 'application/x-custom' });
    assert.equal(response.status, 201);
    assert.equal(data.file.name, 'hello.bin');
    assert.equal(data.file.size, body.length);
    assert.equal(data.file.mime, 'application/x-custom');
    assert.equal(data.storage.usedBytes, body.length);
    const fileId = data.file.id;

    const download = await fetch(`${base}${data.file.downloadUrl}`);
    assert.equal(download.status, 200);
    assert.equal(download.headers.get('content-type'), 'application/octet-stream');
    assert.match(download.headers.get('content-disposition'), /^attachment; filename="hello\.bin"/);
    assert.equal(download.headers.get('x-content-type-options'), 'nosniff');
    const downloaded = Buffer.from(await download.arrayBuffer());
    assert.deepEqual(downloaded, body);
    assert.equal(sha256(downloaded), sha256(body));
    assert.equal((await fs.readFile(path.join(dataDir, 'files', fileId))).equals(body), true);
    assert.equal(hd.usedBytes, body.length);

    const deleted = await fetch(`${base}/api/files/${fileId}`, { method: 'DELETE', headers: mutationHeaders() });
    assert.equal(deleted.status, 200);
    assert.equal((await deleted.json()).storage.usedBytes, 0);
    assert.equal(hd.usedBytes, 0);
    assert.equal((await fetch(`${base}${data.file.downloadUrl}`)).status, 404);
    assert.equal((await fetch(`${base}/api/files/${fileId}`, { method: 'DELETE', headers: mutationHeaders() })).status, 404);
    await assert.rejects(fs.access(path.join(dataDir, 'files', fileId)));
    assert.deepEqual(await fs.readdir(path.join(dataDir, 'tmp')), []);
  });
});

test('deleting a file can be undone within the undo window', async () => {
  await withServer({ undoWindowMs: 5000 }, async ({ base }) => {
    const { response, data } = await upload(base, 'undo.txt', 'undo me');
    assert.equal(response.status, 201);
    const deleted = await fetch(`${base}/api/files/${data.file.id}`, { method: 'DELETE', headers: mutationHeaders() });
    assert.equal(deleted.status, 200);
    const deletedData = await deleted.json();
    assert.equal(deletedData.undoWindowMs, 5000);
    assert.equal((await (await fetch(`${base}/api/files`)).json()).files.length, 0);
    const restored = await fetch(`${base}/api/files/${data.file.id}/restore`, { method: 'POST', headers: mutationHeaders() });
    assert.equal(restored.status, 200);
    const restoredData = await restored.json();
    assert.equal(restoredData.file.name, 'undo.txt');
    assert.equal(await (await fetch(`${base}${restoredData.file.downloadUrl}`)).text(), 'undo me');
    const again = await fetch(`${base}/api/files/${data.file.id}/restore`, { method: 'POST', headers: mutationHeaders() });
    assert.equal(again.status, 404);
  });
});

test('host PIN rotation signs out guests and the host-only guard holds', async () => {
  await withServer({}, async ({ base, started }) => {
    const lanBase = `http://${lanIPv4() || '127.0.0.1'}:${started.port}`;
    const room = await (await fetch(`${base}/api/room`)).json();
    const oldPin = room.pin;
    const login = await fetch(`${lanBase}/api/session`, {
      method: 'POST',
      headers: mutationHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ pin: oldPin }),
    });
    assert.equal(login.status, 200);
    const guestCookie = getCookie(login);
    const guestRotate = await fetch(`${lanBase}/api/host/rotate-pin`, {
      method: 'POST',
      headers: mutationHeaders({ Cookie: guestCookie }),
    });
    assert.equal(guestRotate.status, 403);
    assert.equal((await guestRotate.json()).error, 'HOST_ONLY');

    const rotated = await fetch(`${base}/api/host/rotate-pin`, { method: 'POST', headers: mutationHeaders() });
    assert.equal(rotated.status, 200);
    const rotatedData = await rotated.json();
    assert.match(rotatedData.pin, /^\d{6}$/);
    assert.notEqual(rotatedData.pin, oldPin);
    assert.match(rotatedData.qrDataUrl, /^data:image\/png;base64,/);
    assert.equal((await fetch(`${lanBase}/api/files`, { headers: { Cookie: guestCookie } })).status, 401);
    const oldLogin = await fetch(`${lanBase}/api/session`, {
      method: 'POST',
      headers: mutationHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ pin: oldPin }),
    });
    assert.equal(oldLogin.status, 401);
    const newLogin = await fetch(`${lanBase}/api/session`, {
      method: 'POST',
      headers: mutationHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ pin: rotatedData.pin }),
    });
    assert.equal(newLogin.status, 200);
  });
});

test('session TTL is configurable in hours', async () => {
  await withServer({ sessionTtlHours: 8 }, async ({ started }) => {
    const lanBase = `http://${lanIPv4() || '127.0.0.1'}:${started.port}`;
    const room = await (await fetch(`http://127.0.0.1:${started.port}/api/room`)).json();
    const login = await fetch(`${lanBase}/api/session`, {
      method: 'POST',
      headers: mutationHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ pin: room.pin }),
    });
    assert.equal(login.status, 200);
    const setCookie = login.headers.getSetCookie?.()[0] || login.headers.get('set-cookie');
    assert.match(setCookie, /Max-Age=28800/);
  });
});

test('mutations require the HouseDrop header and same-origin, and path tricks are refused', async () => {
  await withServer({}, async ({ base }) => {
    const id = '00000000-0000-4000-8000-000000000000';
    const missing = await fetch(`${base}/api/files/${id}`, { method: 'DELETE' });
    assert.equal(missing.status, 403);
    assert.equal((await missing.json()).error, 'CSRF_HEADER');

    const crossDelete = await fetch(`${base}/api/files/${id}`, {
      method: 'DELETE',
      headers: mutationHeaders({ Origin: 'http://evil.example' }),
    });
    assert.equal(crossDelete.status, 403);
    assert.equal((await crossDelete.json()).error, 'BAD_ORIGIN');

    const crossPost = await fetch(`${base}/api/session`, {
      method: 'POST',
      headers: mutationHeaders({ 'Content-Type': 'application/json', Origin: 'http://evil.example' }),
      body: JSON.stringify({ pin: PIN }),
    });
    assert.equal(crossPost.status, 403);

    const traversal = await fetch(`${base}/api/files/${encodeURIComponent('../settings.json')}/download`);
    assert.equal(traversal.status, 404);
    const traversalDelete = await fetch(`${base}/api/files/${encodeURIComponent('../settings.json')}`, {
      method: 'DELETE',
      headers: mutationHeaders(),
    });
    assert.equal(traversalDelete.status, 404);
    const unknown = await fetch(`${base}/api/nope`);
    assert.equal(unknown.status, 404);
  });
});

test('uploads stop at per-file and room limits without leaving reservations behind', async () => {
  await withServer({ maxFileBytes: 16, maxStorageBytes: 20 }, async ({ hd, base, dataDir }) => {
    const tooBig = await upload(base, 'big.bin', Buffer.alloc(17, 1));
    assert.equal(tooBig.response.status, 413);
    assert.equal(tooBig.data.error, 'FILE_TOO_LARGE');
    assert.equal(hd.store.reservedBytes, 0);
    assert.equal(hd.usedBytes, 0);

    const first = await upload(base, 'first.bin', Buffer.alloc(15, 2));
    assert.equal(first.response.status, 201);
    assert.equal(first.data.storage.usedBytes, 15);

    const overRoom = await upload(base, 'second.bin', Buffer.alloc(10, 3));
    assert.equal(overRoom.response.status, 413);
    assert.equal(overRoom.data.error, 'STORAGE_FULL');
    assert.equal(hd.store.reservedBytes, 0);
    assert.equal(hd.usedBytes, 15);

    const files = await (await fetch(`${base}/api/files`)).json();
    assert.equal(files.files.length, 1);
    assert.equal(files.files[0].name, 'first.bin');
    assert.deepEqual(await fs.readdir(path.join(dataDir, 'tmp')), []);
  });
});

test('a chunked upload that crosses the limit is refused and leaves no bytes reserved', async () => {
  await withServer({ maxFileBytes: 16, maxStorageBytes: 100 }, async ({ hd, base, dataDir }) => {
    const encoder = new TextEncoder();
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(encoder.encode('a'.repeat(10)));
        controller.enqueue(encoder.encode('b'.repeat(10)));
        controller.close();
      },
    });
    const response = await fetch(`${base}/api/files`, {
      method: 'POST',
      duplex: 'half',
      headers: mutationHeaders({
        'X-File-Name': encodeURIComponent('chunked.txt'),
        'X-File-Type': 'text/plain',
        'Content-Type': 'application/octet-stream',
      }),
      body,
    });
    assert.equal(response.status, 413);
    assert.equal((await response.json()).error, 'FILE_TOO_LARGE');
    assert.equal(hd.store.reservedBytes, 0);
    assert.equal(hd.usedBytes, 0);
    assert.deepEqual(await fs.readdir(path.join(dataDir, 'tmp')), []);
    assert.deepEqual(await fs.readdir(path.join(dataDir, 'files')), []);
  });
});

test('previews are opt-in by type and never render HTML or SVG as active content', async () => {
  await withServer({}, async ({ base, dataDir }) => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nGQAAAAASUVORK5CYII=',
      'base64',
    );
    const image = await upload(base, 'pixel.png', png, { type: 'image/png' });
    assert.equal(image.response.status, 201);
    assert.equal(image.data.file.preview, 'image');
    const imagePreview = await fetch(`${base}${image.data.file.previewUrl}`);
    assert.equal(imagePreview.status, 200);
    assert.equal(imagePreview.headers.get('content-type'), 'image/png');
    assert.match(imagePreview.headers.get('content-disposition'), /^inline;/);
    assert.deepEqual(Buffer.from(await imagePreview.arrayBuffer()), png);

    const html = await upload(base, 'page.html', '<script>alert(1)</script>', { type: 'text/html' });
    assert.equal(html.response.status, 201);
    assert.equal(html.data.file.preview, 'text');
    const htmlPreview = await fetch(`${base}${html.data.file.previewUrl}`);
    assert.equal(htmlPreview.status, 200);
    assert.equal(htmlPreview.headers.get('content-type'), 'text/plain; charset=utf-8');
    assert.equal(await htmlPreview.text(), '<script>alert(1)</script>');
    const htmlDownload = await fetch(`${base}${html.data.file.downloadUrl}`);
    assert.equal(htmlDownload.headers.get('content-type'), 'application/octet-stream');
    assert.match(htmlDownload.headers.get('content-disposition'), /^attachment;/);

    const svg = await upload(base, 'vector.svg', '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', { type: 'image/svg+xml' });
    assert.equal(svg.response.status, 201);
    assert.equal(svg.data.file.preview, null);
    assert.equal(svg.data.file.previewUrl, null);
    assert.equal((await fetch(`${base}/api/files/${svg.data.file.id}/preview`)).status, 415);
    assert.equal((await fetch(`${base}/api/files/${svg.data.file.id}/download`)).headers.get('content-type'), 'application/octet-stream');

    const many = await upload(base, 'many.txt', 'x'.repeat(200), { type: 'text/plain' });
    const manyPreview = await fetch(`${base}${many.data.file.previewUrl}`);
    assert.equal(manyPreview.headers.get('x-preview-truncated'), null);

    const longText = await upload(base, 'long.txt', 'y'.repeat(200000), { type: 'text/plain' });
    const longPreview = await fetch(`${base}${longText.data.file.previewUrl}`);
    assert.equal(longPreview.headers.get('x-preview-truncated'), '1');
    assert.equal((await longPreview.text()).length, 128 * 1024);

    const before = await fs.readdir(path.join(dataDir, 'files'));
    assert.equal(before.length, 5);
  });
});

test('repeated bad PINs trigger a temporary lockout', async () => {
  await withServer({ loginLimit: 2, loginWindowMs: 60_000 }, async ({ base }) => {
    const post = (pin) => fetch(`${base}/api/session`, {
      method: 'POST',
      headers: mutationHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ pin }),
    });
    assert.equal((await post('000000')).status, 401);
    assert.equal((await post('000000')).status, 401);
    const locked = await post(PIN);
    assert.equal(locked.status, 429);
    assert.equal(locked.headers.get('retry-after'), '60');
    assert.equal((await locked.json()).error, 'TOO_MANY_TRIES');
  });
});

test('PNG, TXT, binary and zero-byte files and the PIN survive a restart', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'housedrop-persist-'));
  const options = {
    dataDir,
    distDir: path.join(dataDir, 'dist'),
    port: 0,
    host: '0.0.0.0',
    sessionSecret: SECRET,
  };
  let hd = null;
  try {
    hd = await createHouseDropServer(options);
    let started = await hd.start();
    let base = `http://127.0.0.1:${started.port}`;
    const pin = hd.store.pinValue;
    assert.match(pin, /^\d{6}$/);
    const originalPng = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nGQAAAAASUVORK5CYII=',
      'base64',
    );
    const originalBin = crypto.randomBytes(257);
    const { response, data } = await upload(base, 'keep.txt', 'keep me');
    assert.equal(response.status, 201);
    const zero = await upload(base, 'empty.bin', Buffer.alloc(0));
    assert.equal(zero.response.status, 201);
    assert.equal(zero.data.file.size, 0);
    const png = await upload(base, 'pixel.png', originalPng, { type: 'image/png' });
    assert.equal(png.response.status, 201);
    const bin = await upload(base, 'random.bin', originalBin, { type: 'application/octet-stream' });
    assert.equal(bin.response.status, 201);
    const shared = await shareText(base, { name: 'Wi-Fi key', text: 'wifi-secret-9' });
    assert.equal(shared.response.status, 201);
    await hd.close();

    hd = await createHouseDropServer(options);
    started = await hd.start();
    base = `http://127.0.0.1:${started.port}`;
    const list = await (await fetch(`${base}/api/files`)).json();
    assert.equal(list.files.length, 4);
    const byName = new Map(list.files.map((file) => [file.name, file]));
    assert.equal(byName.get('keep.txt').id, data.file.id);
    assert.equal(await (await fetch(`${base}${byName.get('keep.txt').downloadUrl}`)).text(), 'keep me');
    assert.equal(byName.get('empty.bin').size, 0);
    const emptyBytes = await (await fetch(`${base}${byName.get('empty.bin').downloadUrl}`)).arrayBuffer();
    assert.equal(emptyBytes.byteLength, 0);
    const pngBytes = Buffer.from(await (await fetch(`${base}${byName.get('pixel.png').downloadUrl}`)).arrayBuffer());
    assert.equal(sha256(pngBytes), sha256(originalPng));
    const binBytes = Buffer.from(await (await fetch(`${base}${byName.get('random.bin').downloadUrl}`)).arrayBuffer());
    assert.equal(sha256(binBytes), sha256(originalBin));
    const room = await (await fetch(`${base}/api/room`)).json();
    assert.equal(room.pin, pin);
    const texts = await (await fetch(`${base}/api/texts`)).json();
    assert.equal(texts.texts.length, 1);
    assert.equal(texts.texts[0].name, 'Wi-Fi key');
    assert.equal(texts.texts[0].text, 'wifi-secret-9');
    await hd.close();

    hd = await createHouseDropServer({ ...options, maxTextBytes: 5 });
    started = await hd.start();
    base = `http://127.0.0.1:${started.port}`;
    const retained = await (await fetch(`${base}/api/texts`)).json();
    assert.equal(retained.texts.length, 1);
    assert.equal(retained.texts[0].text, 'wifi-secret-9');
    assert.equal(retained.limits.maxTextBytes, 5);
    const refused = await shareText(base, { name: 'over', text: '123456' });
    assert.equal(refused.response.status, 413);
    assert.equal(refused.data.error, 'TEXT_TOO_LONG');
    assert.match(refused.data.message, /5 bytes/);
  } finally {
    if (hd) await hd.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('upload attempts are rate-limited per client IP', async () => {
  await withServer({ uploadLimit: 2 }, async ({ base }) => {
    const first = await upload(base, 'one.txt', '1');
    const second = await upload(base, 'two.txt', '2');
    assert.equal(first.response.status, 201);
    assert.equal(second.response.status, 201);
    const third = await upload(base, 'three.txt', '3');
    assert.equal(third.response.status, 429);
    assert.equal(third.data.error, 'TOO_MANY_UPLOADS');
    assert.match(third.response.headers.get('retry-after') || '', /^\d+$/);
  });
});

test('SSE refuses extra live screens past the configured cap', async () => {
  await withServer({ maxSseClients: 1 }, async ({ base }) => {
    const stream = await openSse(`${base}/api/events`);
    try {
      await stream.waitFor((event) => event.type === 'hello');
      const blocked = await fetch(`${base}/api/events`);
      assert.equal(blocked.status, 503);
      assert.equal((await blocked.json()).error, 'TOO_MANY_LIVE_SCREENS');
    } finally {
      stream.close();
    }
  });
});

test('a lowered storage cap is enforced after restart without losing existing files', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'housedrop-cap-'));
  const options = {
    dataDir,
    distDir: path.join(dataDir, 'dist'),
    port: 0,
    host: '0.0.0.0',
    sessionSecret: SECRET,
    maxFileBytes: 8,
    maxStorageBytes: 8,
  };
  let hd = null;
  try {
    hd = await createHouseDropServer(options);
    let started = await hd.start();
    let base = `http://127.0.0.1:${started.port}`;
    const first = await upload(base, 'keep.txt', 'keep');
    assert.equal(first.response.status, 201);
    await hd.close();

    hd = await createHouseDropServer({ ...options, maxStorageBytes: 2 });
    started = await hd.start();
    base = `http://127.0.0.1:${started.port}`;
    assert.equal(hd.store.storage().limitBytes, 2);
    assert.equal(hd.store.storage().usedBytes, 4);
    const listed = await (await fetch(`${base}/api/files`)).json();
    assert.equal(listed.files.length, 1);
    assert.equal(await (await fetch(`${base}${listed.files[0].downloadUrl}`)).text(), 'keep');
    const blocked = await upload(base, 'more.txt', 'x');
    assert.equal(blocked.response.status, 413);
    assert.equal(blocked.data.error, 'STORAGE_FULL');
    const nonStorageSetting = await fetch(`${base}/api/host/settings`, {
      method: 'POST',
      headers: mutationHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ autoDeleteMinutes: 1 }),
    });
    assert.equal(nonStorageSetting.status, 200);
    assert.equal((await nonStorageSetting.json()).settings.maxStorageBytes, 2);
  } finally {
    if (hd) await hd.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('SSE announces uploads and deletions to two clients in the room', async () => {
  await withServer({}, async ({ base }) => {
    const streamA = await openSse(`${base}/api/events`);
    const streamB = await openSse(`${base}/api/events`);
    try {
      const [helloA, helloB] = await Promise.all([
        streamA.waitFor((event) => event.type === 'hello'),
        streamB.waitFor((event) => event.type === 'hello'),
      ]);
      assert.ok(helloA.online >= 1);
      assert.ok(helloB.online >= 1);
      await Promise.all([
        streamA.waitFor((event) => event.type === 'presence' && event.online === 2),
        streamB.waitFor((event) => event.type === 'presence' && event.online === 2),
      ]);
      const { response, data } = await upload(base, 'live.txt', 'live');
      assert.equal(response.status, 201);
      const [added, addedB] = await Promise.all([
        streamA.waitFor((event) => event.type === 'file-added' && event.file.id === data.file.id),
        streamB.waitFor((event) => event.type === 'file-added' && event.file.id === data.file.id),
      ]);
      assert.equal(added.file.name, 'live.txt');
      assert.equal(addedB.file.name, 'live.txt');
      assert.equal(added.storage.usedBytes, 4);
      const deleted = await fetch(`${base}/api/files/${data.file.id}`, { method: 'DELETE', headers: mutationHeaders() });
      assert.equal(deleted.status, 200);
      const [removed, removedB] = await Promise.all([
        streamA.waitFor((event) => event.type === 'file-removed' && event.id === data.file.id),
        streamB.waitFor((event) => event.type === 'file-removed' && event.id === data.file.id),
      ]);
      assert.equal(removed.storage.usedBytes, 0);
      assert.equal(removedB.storage.usedBytes, 0);
    } finally {
      streamA.close();
      streamB.close();
    }
  });
});

test('file downloads stream exact bytes and support byte ranges', async () => {
  await withServer({ maxFileBytes: 1024 }, async ({ base }) => {
    const body = Buffer.from(Array.from({ length: 256 }, (_, index) => index));
    const uploaded = await upload(base, 'range.bin', body);
    assert.equal(uploaded.response.status, 201);
    const fileId = uploaded.data.file.id;
    const full = await fetch(`${base}/api/files/${fileId}/download`);
    assert.equal(full.status, 200);
    assert.equal(full.headers.get('accept-ranges'), 'bytes');
    assert.equal(full.headers.get('cross-origin-opener-policy'), 'same-origin');
    assert.equal(full.headers.get('x-permitted-cross-domain-policies'), 'none');
    assert.equal(full.headers.get('x-content-type-options'), 'nosniff');
    assert.match(full.headers.get('content-disposition'), /^attachment;/);
    assert.equal(Buffer.from(await full.arrayBuffer()).equals(body), true);

    const partial = await fetch(`${base}/api/files/${fileId}/download`, { headers: { Range: 'bytes=10-19' } });
    assert.equal(partial.status, 206);
    assert.equal(partial.headers.get('accept-ranges'), 'bytes');
    assert.equal(partial.headers.get('content-range'), 'bytes 10-19/256');
    assert.equal(partial.headers.get('content-length'), '10');
    assert.equal(Buffer.from(await partial.arrayBuffer()).equals(body.subarray(10, 20)), true);

    const suffix = await fetch(`${base}/api/files/${fileId}/download`, { headers: { Range: 'bytes=-5' } });
    assert.equal(suffix.status, 206);
    assert.equal(suffix.headers.get('content-range'), 'bytes 251-255/256');
    assert.equal(Buffer.from(await suffix.arrayBuffer()).equals(body.subarray(251)), true);

    const openEnd = await fetch(`${base}/api/files/${fileId}/download`, { headers: { Range: 'bytes=250-' } });
    assert.equal(openEnd.status, 206);
    assert.equal(openEnd.headers.get('content-range'), 'bytes 250-255/256');
    assert.equal(Buffer.from(await openEnd.arrayBuffer()).equals(body.subarray(250)), true);

    const head = await fetch(`${base}/api/files/${fileId}/download`, { method: 'HEAD', headers: { Range: 'bytes=0-9' } });
    assert.equal(head.status, 206);
    assert.equal(head.headers.get('content-length'), '10');
    assert.equal((await head.arrayBuffer()).byteLength, 0);

    for (const badRange of ['bytes=300-400', 'bytes=10-2', 'bytes=0-1,4-5', 'items=0-1']) {
      const bad = await fetch(`${base}/api/files/${fileId}/download`, { headers: { Range: badRange } });
      assert.equal(bad.status, 416);
      assert.equal(bad.headers.get('content-range'), 'bytes */256');
      assert.equal((await bad.json()).error, 'RANGE_NOT_SATISFIABLE');
    }
  });
});

test('device labels are sanitized and used for presence, uploads, and text', async (t) => {
  const lan = lanIPv4();
  if (!lan) return t.skip('no LAN IPv4 address on this machine');
  await withServer({}, async ({ base, started }) => {
    const lanBase = `http://${lan}:${started.port}`;
    const hostRoom = await (await fetch(`${base}/api/room`)).json();
    assert.equal(hostRoom.deviceLabel, 'Host');
    assert.equal(hostRoom.role, 'host');
    const login = await fetch(`${lanBase}/api/session`, {
      method: 'POST',
      headers: mutationHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ pin: PIN, device: 'Gaurav <phone>\n' }),
    });
    assert.equal(login.status, 200);
    assert.equal((await login.json()).deviceLabel, 'Gaurav phone');
    const cookie = getCookie(login);
    const guestRoom = await (await fetch(`${lanBase}/api/room`, { headers: { Cookie: cookie } })).json();
    assert.equal(guestRoom.deviceLabel, 'Gaurav phone');
    assert.equal(guestRoom.role, 'guest');

    const defaultLogin = await fetch(`${lanBase}/api/session`, {
      method: 'POST',
      headers: mutationHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ pin: PIN, device: '' }),
    });
    assert.equal((await defaultLogin.json()).deviceLabel, 'Guest device');

    const hostStream = await openSse(`${base}/api/events`);
    const guestStream = await openSse(`${lanBase}/api/events`, { Cookie: cookie });
    try {
      await Promise.all([
        hostStream.waitFor((event) => event.type === 'hello'),
        guestStream.waitFor((event) => event.type === 'hello'),
      ]);
      const presence = await hostStream.waitFor(
        (event) => event.type === 'presence' && event.devices.some((device) => device.label === 'Gaurav phone'),
      );
      assert.ok(presence.devices.some((device) => device.label === 'Host' && device.role === 'host'));
      assert.ok(presence.devices.some((device) => device.label === 'Gaurav phone' && device.role === 'guest'));

      const uploaded = await upload(lanBase, 'phone.txt', 'phone bytes', { cookie });
      assert.equal(uploaded.response.status, 201);
      assert.equal(uploaded.data.file.uploader, 'Gaurav phone');
      const shared = await shareText(lanBase, { name: 'Phone key', text: 'phone-secret', cookie });
      assert.equal(shared.response.status, 201);
      assert.equal(shared.data.text.author, 'Gaurav phone');
    } finally {
      hostStream.close();
      guestStream.close();
    }
  });
});

test('host settings persist, configure limits and expiry, and reject guest changes', async (t) => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'housedrop-settings-'));
  const options = {
    dataDir,
    distDir: path.join(dataDir, 'dist'),
    port: 0,
    host: '0.0.0.0',
    pin: PIN,
    sessionSecret: SECRET,
    maxFileBytes: 64 * 1024 * 1024,
    maxStorageBytes: 64 * 1024 * 1024,
    maxTextBytes: 8192,
    maxTexts: 100,
  };
  let hd = null;
  try {
    hd = await createHouseDropServer(options);
    let started = await hd.start();
    let base = `http://127.0.0.1:${started.port}`;
    const save = await fetch(`${base}/api/host/settings`, {
      method: 'POST',
      headers: mutationHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ autoDeleteMinutes: 60, maxFileBytes: 12, maxStorageBytes: 20, maxTextBytes: 10 }),
    });
    assert.equal(save.status, 200);
    const saved = await save.json();
    assert.equal(saved.settings.autoDeleteMinutes, 60);
    assert.equal(saved.settings.maxFileBytes, 12);
    assert.equal(saved.settings.maxStorageBytes, 20);
    assert.equal(saved.settings.maxTextBytes, 10);
    assert.equal(saved.storage.limitBytes, 20);

    const lan = lanIPv4();
    if (lan) {
      const lanBase = `http://${lan}:${started.port}`;
      const login = await fetch(`${lanBase}/api/session`, {
        method: 'POST',
        headers: mutationHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ pin: PIN, device: 'Guest phone' }),
      });
      const cookie = getCookie(login);
      const forbidden = await fetch(`${lanBase}/api/host/settings`, {
        method: 'POST',
        headers: mutationHeaders({ 'Content-Type': 'application/json', Cookie: cookie }),
        body: JSON.stringify({ autoDeleteMinutes: 0 }),
      });
      assert.equal(forbidden.status, 403);
      assert.equal((await forbidden.json()).error, 'HOST_ONLY');
    }

    const uploaded = await upload(base, 'ok.txt', 'four');
    assert.equal(uploaded.response.status, 201);
    assert.ok(uploaded.data.file.expiresAt);
    assert.equal(uploaded.data.file.uploader, 'Host');
    const tooBig = await upload(base, 'big.txt', '1234567890123');
    assert.equal(tooBig.response.status, 413);
    assert.equal(tooBig.data.error, 'FILE_TOO_LARGE');
    const shared = await shareText(base, { name: 'Note', text: '0123456789' });
    assert.equal(shared.response.status, 201);
    assert.ok(shared.data.text.expiresAt);
    const tooLong = await shareText(base, { name: 'Long', text: '01234567890' });
    assert.equal(tooLong.response.status, 413);
    assert.equal(tooLong.data.error, 'TEXT_TOO_LONG');

    const below = await fetch(`${base}/api/host/settings`, {
      method: 'POST',
      headers: mutationHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ maxStorageBytes: 2 }),
    });
    assert.equal(below.status, 409);
    assert.equal((await below.json()).error, 'STORAGE_IN_USE');
    for (const invalid of [{ maxFileBytes: 0 }, { autoDeleteMinutes: -1 }, { maxTextBytes: 'abc' }]) {
      const bad = await fetch(`${base}/api/host/settings`, {
        method: 'POST',
        headers: mutationHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(invalid),
      });
      assert.equal(bad.status, 400);
      assert.equal((await bad.json()).error, 'SETTINGS_INVALID');
    }

    const lowerFileLimit = await fetch(`${base}/api/host/settings`, {
      method: 'POST',
      headers: mutationHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ maxFileBytes: 2 }),
    });
    assert.equal(lowerFileLimit.status, 200);
    const listed = await (await fetch(`${base}/api/files`)).json();
    assert.equal(listed.files.length, 1);
    assert.equal(listed.files[0].name, 'ok.txt');

    await hd.close();
    hd = await createHouseDropServer(options);
    started = await hd.start();
    base = `http://127.0.0.1:${started.port}`;
    const after = await (await fetch(`${base}/api/host/settings`)).json();
    assert.equal(after.settings.autoDeleteMinutes, 60);
    assert.equal(after.settings.maxFileBytes, 2);
    assert.equal(after.settings.maxStorageBytes, 20);
    assert.equal(after.settings.maxTextBytes, 10);
    const retainedFiles = await (await fetch(`${base}/api/files`)).json();
    assert.equal(retainedFiles.files.length, 1);
    assert.equal(retainedFiles.files[0].uploader, 'Host');
    assert.ok(retainedFiles.files[0].expiresAt);
    const retainedTexts = await (await fetch(`${base}/api/texts`)).json();
    assert.equal(retainedTexts.texts.length, 1);
    assert.equal(retainedTexts.texts[0].author, 'Host');
    assert.ok(retainedTexts.texts[0].expiresAt);
  } finally {
    if (hd) await hd.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('expired files and text are removed from disk, lists, and SSE', async () => {
  await withServer({ autoDeleteMs: 40 }, async ({ hd, base, dataDir }) => {
    const stream = await openSse(`${base}/api/events`);
    try {
      await stream.waitFor((event) => event.type === 'hello');
      const uploaded = await upload(base, 'expire.txt', 'gone');
      assert.equal(uploaded.response.status, 201);
      assert.ok(uploaded.data.file.expiresAt);
      const shared = await shareText(base, { name: 'Expiring key', text: 'bye' });
      assert.equal(shared.response.status, 201);
      assert.ok(shared.data.text.expiresAt);
      const fileId = uploaded.data.file.id;
      const textId = shared.data.text.id;
      await new Promise((resolve) => setTimeout(resolve, 80));
      const removed = await hd.sweepExpired();
      assert.equal(removed.files.length, 1);
      assert.equal(removed.files[0].id, fileId);
      assert.equal(removed.texts.length, 1);
      assert.equal(removed.texts[0].id, textId);
      const fileEvent = await stream.waitFor((event) => event.type === 'file-removed' && event.id === fileId);
      const textEvent = await stream.waitFor((event) => event.type === 'text-removed' && event.id === textId);
      assert.equal(fileEvent.expired, true);
      assert.equal(fileEvent.name, 'expire.txt');
      assert.equal(textEvent.expired, true);
      assert.equal(textEvent.name, 'Expiring key');
      assert.equal((await (await fetch(`${base}/api/files`)).json()).files.length, 0);
      assert.equal((await (await fetch(`${base}/api/texts`)).json()).texts.length, 0);
      await assert.rejects(fs.access(path.join(dataDir, 'files', fileId)));
    } finally {
      stream.close();
    }
  });
});

test('startup sweep removes items that expired while the server was off', async () => {
  const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'housedrop-startup-expiry-'));
  const options = {
    dataDir,
    distDir: path.join(dataDir, 'dist'),
    port: 0,
    host: '127.0.0.1',
    pin: PIN,
    sessionSecret: SECRET,
    maxFileBytes: 1024,
    maxStorageBytes: 4096,
    autoDeleteMs: 30,
  };
  let hd = null;
  try {
    hd = await createHouseDropServer(options);
    let started = await hd.start();
    let base = `http://127.0.0.1:${started.port}`;
    const uploaded = await upload(base, 'restart-expire.txt', 'gone soon');
    assert.equal(uploaded.response.status, 201);
    const shared = await shareText(base, { name: 'Restart key', text: 'soon gone' });
    assert.equal(shared.response.status, 201);
    const fileId = uploaded.data.file.id;
    const textId = shared.data.text.id;
    await hd.close();
    hd = null;
    await new Promise((resolve) => setTimeout(resolve, 60));

    hd = await createHouseDropServer(options);
    started = await hd.start();
    base = `http://127.0.0.1:${started.port}`;
    assert.equal((await (await fetch(`${base}/api/files`)).json()).files.length, 0);
    assert.equal((await (await fetch(`${base}/api/texts`)).json()).texts.length, 0);
    await assert.rejects(fs.access(path.join(dataDir, 'files', fileId)));
    assert.equal(hd.store.getText(textId), null);
  } finally {
    if (hd) await hd.close();
    await fs.rm(dataDir, { recursive: true, force: true });
  }
});

test('text shares are rate limited per client address', async () => {
  await withServer({ uploadLimit: 2, uploadWindowMs: 60000 }, async ({ base }) => {
    assert.equal((await shareText(base, { name: 'one', text: 'one' })).response.status, 201);
    assert.equal((await shareText(base, { name: 'two', text: 'two' })).response.status, 201);
    const third = await shareText(base, { name: 'three', text: 'three' });
    assert.equal(third.response.status, 429);
    assert.equal(third.data.error, 'TOO_MANY_SHARES');
    assert.match(third.response.headers.get('retry-after') || '', /^\d+$/);
  });
});

test('LAN addresses prefer normal private Wi-Fi over Tailscale and virtual bridges', () => {
  const wifiAndTailscale = rankLanCandidates([
    { name: 'tailscale0', address: '100.64.0.10', prefixLen: 32 },
    { name: 'en0', address: '192.168.1.20', prefixLen: 24 },
  ]);
  assert.deepEqual(wifiAndTailscale, ['192.168.1.20', '100.64.0.10']);

  const wifiAndDocker = rankLanCandidates([
    { name: 'docker0', address: '172.17.0.1', prefixLen: 16 },
    { name: 'en0', address: '192.168.1.20', prefixLen: 24 },
  ]);
  assert.deepEqual(wifiAndDocker, ['192.168.1.20', '172.17.0.1']);

  const tailscaleOnly = rankLanCandidates([{ name: 'tailscale0', address: '100.64.0.10', prefixLen: 32 }]);
  assert.deepEqual(tailscaleOnly, ['100.64.0.10']);

  const numeric = rankLanCandidates([
    { name: 'en0', address: '192.168.1.9', prefixLen: 24 },
    { name: 'en1', address: '192.168.1.10', prefixLen: 24 },
  ]);
  assert.deepEqual(numeric, ['192.168.1.9', '192.168.1.10']);
});

test('Tailscale address range is exactly 100.64.0.0/10', () => {
  assert.equal(isTailscaleIPv4('100.64.0.0'), true);
  assert.equal(isTailscaleIPv4('100.127.255.255'), true);
  assert.equal(isTailscaleIPv4('100.63.255.255'), false);
  assert.equal(isTailscaleIPv4('100.128.0.0'), false);
  // 172.17.x is private, not Tailscale.
  assert.equal(isPrivateIPv4('172.17.0.1'), true);
  assert.equal(isPrivateIPv4('172.32.0.1'), false);
});
