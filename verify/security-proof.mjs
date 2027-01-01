import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHouseDropServer } from '../server/app.js';

const PIN = '246810';
const SECRET = 'security-proof-session-secret-0123456789abcdef0123456789';
const GUEST_HOST = 'house-wifi.test';

function guestRequest(port, method, pathname, { headers = {}, body = null } = {}) {
  const payload = body === null ? null : Buffer.isBuffer(body) ? body : Buffer.from(String(body));
  const requestHeaders = { Host: `${GUEST_HOST}:${port}`, ...headers };
  if (payload) requestHeaders['Content-Length'] = String(payload.length);
  return new Promise((resolve, reject) => {
    const request = http.request({ host: '127.0.0.1', port, method, path: pathname, headers: requestHeaders }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => {
        const buffer = Buffer.concat(chunks);
        let json = null;
        try { json = JSON.parse(buffer.toString('utf8')); } catch { /* non-JSON response */ }
        resolve({ status: response.statusCode, headers: response.headers, buffer, json });
      });
    });
    request.on('error', reject);
    if (payload) request.write(payload);
    request.end();
  });
}

function openSse(url) {
  return new Promise((resolve, reject) => {
    const request = http.get(url, { headers: { Accept: 'text/event-stream' } }, (response) => {
      if (response.statusCode !== 200) {
        reject(new Error(`SSE status ${response.statusCode}`));
        response.resume();
        return;
      }
      let buffer = '';
      const events = [];
      const waiters = [];
      let closed = false;
      const dispatch = (block) => {
        const payload = block
          .split('\n')
          .filter((line) => line.startsWith('data:'))
          .map((line) => line.slice(5).trim())
          .join('\n');
        if (!payload) return;
        let parsed;
        try { parsed = JSON.parse(payload); } catch { return; }
        events.push(parsed);
        for (let index = waiters.length - 1; index >= 0; index -= 1) {
          const found = events.find(waiters[index].predicate);
          if (found) {
            const [waiter] = waiters.splice(index, 1);
            clearTimeout(waiter.timer);
            waiter.resolve(found);
          }
        }
      };
      response.setEncoding('utf8');
      response.on('data', (chunk) => {
        buffer += chunk;
        let boundary;
        while ((boundary = buffer.indexOf('\n\n')) >= 0) {
          dispatch(buffer.slice(0, boundary));
          buffer = buffer.slice(boundary + 2);
        }
      });
      const waitFor = (predicate, timeoutMs = 3000) => new Promise((resolveWait, rejectWait) => {
        const existing = events.find(predicate);
        if (existing) return resolveWait(existing);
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
        request.destroy();
      };
      resolve({ waitFor, close });
    });
    request.on('error', (error) => { if (error.code !== 'ECONNRESET') reject(error); });
  });
}

async function uploadAsGuest(port, cookie, name, body, type = 'application/octet-stream') {
  return guestRequest(port, 'POST', '/api/files', {
    headers: {
      'X-HouseDrop': '1',
      Cookie: cookie,
      'X-File-Name': encodeURIComponent(name),
      'X-File-Type': type,
      'Content-Type': 'application/octet-stream',
    },
    body,
  });
}

const results = [];
async function step(name, fn) {
  try {
    const detail = await fn();
    results.push({ name, ok: true, detail: detail || 'ok' });
    console.log(`PASS ${name}${detail ? ` - ${detail}` : ''}`);
  } catch (error) {
    results.push({ name, ok: false, detail: error.message });
    console.log(`FAIL ${name} - ${error.message}`);
  }
}

const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'housedrop-security-'));
const hd = await createHouseDropServer({
  dataDir,
  distDir: path.join(dataDir, 'dist'),
  port: 0,
  host: '0.0.0.0',
  pin: PIN,
  sessionSecret: SECRET,
  maxFileBytes: 64,
  maxStorageBytes: 4096,
  loginLimit: 100,
});

let base = '';
let port = 0;
let cookie = '';
let streamA = null;
let streamB = null;

try {
  const started = await hd.start();
  port = started.port;
  base = `http://127.0.0.1:${port}`;
  const placeholder = '00000000-0000-4000-8000-000000000000';

  await step('unauthorized guest list returns 401', async () => {
    const response = await guestRequest(port, 'GET', '/api/files');
    assert.equal(response.status, 401);
    assert.equal(response.json?.error, 'AUTH_REQUIRED');
    return '401 AUTH_REQUIRED';
  });

  await step('unauthorized guest delete returns 401', async () => {
    const response = await guestRequest(port, 'DELETE', `/api/files/${placeholder}`, {
      headers: { 'X-HouseDrop': '1' },
    });
    assert.equal(response.status, 401);
    assert.equal(response.json?.error, 'AUTH_REQUIRED');
    return '401 AUTH_REQUIRED';
  });

  await step('clean host control is healthy and sees the invite', async () => {
    const health = await fetch(`${base}/api/health`);
    assert.equal(health.status, 200);
    const room = await fetch(`${base}/api/room`).then((response) => response.json());
    assert.equal(room.authenticated, true);
    assert.equal(room.host, true);
    assert.equal(room.pin, PIN);
    return 'health 200, host room true';
  });

  await step('guest joins with the PIN', async () => {
    const login = await guestRequest(port, 'POST', '/api/session', {
      headers: { 'Content-Type': 'application/json', 'X-HouseDrop': '1' },
      body: JSON.stringify({ pin: PIN }),
    });
    assert.equal(login.status, 200);
    const setCookie = Array.isArray(login.headers['set-cookie']) ? login.headers['set-cookie'][0] : login.headers['set-cookie'];
    assert.match(setCookie || '', /^hd_session=/);
    assert.match(setCookie || '', /HttpOnly/);
    assert.match(setCookie || '', /SameSite=Lax/);
    cookie = setCookie.split(';')[0];
    const files = await guestRequest(port, 'GET', '/api/files', { headers: { Cookie: cookie } });
    assert.equal(files.status, 200);
    return 'login 200 with HttpOnly SameSite=Lax cookie';
  });

  await step('cross-origin mutation returns 403', async () => {
    const response = await guestRequest(port, 'DELETE', `/api/files/${placeholder}`, {
      headers: { 'X-HouseDrop': '1', Origin: 'http://evil.example', Cookie: cookie },
    });
    assert.equal(response.status, 403);
    assert.equal(response.json?.error, 'BAD_ORIGIN');
    return '403 BAD_ORIGIN';
  });

  await step('mutation without HouseDrop header returns 403', async () => {
    const response = await guestRequest(port, 'DELETE', `/api/files/${placeholder}`, {
      headers: { Origin: `http://${GUEST_HOST}:${port}`, Cookie: cookie },
    });
    assert.equal(response.status, 403);
    assert.equal(response.json?.error, 'CSRF_HEADER');
    return '403 CSRF_HEADER';
  });

  await step('path traversal download returns 404', async () => {
    const response = await guestRequest(port, 'GET', `/api/files/${encodeURIComponent('../settings.json')}/download`, {
      headers: { Cookie: cookie },
    });
    assert.equal(response.status, 404);
    assert.equal(response.json?.error, 'NOT_FOUND');
    return '404 NOT_FOUND';
  });

  await step('oversize upload returns 413 and reserves zero bytes', async () => {
    const response = await uploadAsGuest(port, cookie, 'too-big.bin', Buffer.alloc(65, 7));
    assert.equal(response.status, 413);
    assert.equal(response.json?.error, 'FILE_TOO_LARGE');
    assert.equal(hd.store.reservedBytes, 0);
    assert.equal(hd.usedBytes, 0);
    return '413 FILE_TOO_LARGE, 0 reserved';
  });

  await step('clean guest upload, download and repeated delete', async () => {
    const body = Buffer.from('clean control bytes\n');
    const upload = await uploadAsGuest(port, cookie, 'clean.txt', body, 'text/plain');
    assert.equal(upload.status, 201);
    const file = upload.json?.file;
    assert.ok(file?.id, 'upload must return a file id');
    const download = await guestRequest(port, 'GET', `/api/files/${file.id}/download`, { headers: { Cookie: cookie } });
    assert.equal(download.status, 200);
    assert.match(String(download.headers['content-disposition'] || ''), /^attachment;/);
    assert.deepEqual(download.buffer, body);
    const firstDelete = await guestRequest(port, 'DELETE', `/api/files/${file.id}`, {
      headers: { 'X-HouseDrop': '1', Cookie: cookie },
    });
    assert.equal(firstDelete.status, 200);
    const secondDelete = await guestRequest(port, 'DELETE', `/api/files/${file.id}`, {
      headers: { 'X-HouseDrop': '1', Cookie: cookie },
    });
    assert.equal(secondDelete.status, 404);
    return 'upload 201, download 200 exact bytes, delete 200 then 404';
  });

  await step('guest settings mutation returns 403 HOST_ONLY', async () => {
    const response = await guestRequest(port, 'POST', '/api/host/settings', {
      headers: {
        'X-HouseDrop': '1',
        'Content-Type': 'application/json',
        Origin: `http://${GUEST_HOST}:${port}`,
        Cookie: cookie,
      },
      body: JSON.stringify({ autoDeleteMinutes: 0 }),
    });
    assert.equal(response.status, 403);
    assert.equal(response.json?.error, 'HOST_ONLY');
    return '403 HOST_ONLY';
  });

  await step('range download is byte-exact and invalid ranges return 416', async () => {
    const body = Buffer.from('0123456789');
    const upload = await uploadAsGuest(port, cookie, 'range-proof.bin', body);
    assert.equal(upload.status, 201);
    const fileId = upload.json.file.id;
    const partial = await guestRequest(port, 'GET', `/api/files/${fileId}/download`, {
      headers: { Cookie: cookie, Range: 'bytes=2-5' },
    });
    assert.equal(partial.status, 206);
    assert.equal(partial.headers['content-range'], 'bytes 2-5/10');
    assert.deepEqual(partial.buffer, body.subarray(2, 6));
    const invalid = await guestRequest(port, 'GET', `/api/files/${fileId}/download`, {
      headers: { Cookie: cookie, Range: 'bytes=50-60' },
    });
    assert.equal(invalid.status, 416);
    assert.equal(invalid.headers['content-range'], 'bytes */10');
    assert.equal(invalid.json?.error, 'RANGE_NOT_SATISFIABLE');
    const deleted = await guestRequest(port, 'DELETE', `/api/files/${fileId}`, {
      headers: { 'X-HouseDrop': '1', Cookie: cookie },
    });
    assert.equal(deleted.status, 200);
    return '206 exact bytes, 416 unsatisfiable range';
  });

  await step('two SSE clients receive upload and delete events', async () => {
    streamA = await openSse(`${base}/api/events`);
    streamB = await openSse(`${base}/api/events`);
    await Promise.all([
      streamA.waitFor((event) => event.type === 'hello'),
      streamB.waitFor((event) => event.type === 'hello'),
    ]);
    const uploaded = await fetch(`${base}/api/files`, {
      method: 'POST',
      headers: {
        'X-HouseDrop': '1',
        'X-File-Name': encodeURIComponent('live.txt'),
        'X-File-Type': 'text/plain',
        'Content-Type': 'application/octet-stream',
      },
      body: Buffer.from('live'),
    });
    assert.equal(uploaded.status, 201);
    const created = await uploaded.json();
    const [eventA, eventB] = await Promise.all([
      streamA.waitFor((event) => event.type === 'file-added' && event.file.id === created.file.id),
      streamB.waitFor((event) => event.type === 'file-added' && event.file.id === created.file.id),
    ]);
    assert.equal(eventA.file.name, 'live.txt');
    assert.equal(eventB.file.name, 'live.txt');
    const deleted = await fetch(`${base}/api/files/${created.file.id}`, {
      method: 'DELETE',
      headers: { 'X-HouseDrop': '1' },
    });
    assert.equal(deleted.status, 200);
    const [removedA, removedB] = await Promise.all([
      streamA.waitFor((event) => event.type === 'file-removed' && event.id === created.file.id),
      streamB.waitFor((event) => event.type === 'file-removed' && event.id === created.file.id),
    ]);
    assert.equal(removedA.id, created.file.id);
    assert.equal(removedB.id, created.file.id);
    return 'both clients got file-added and file-removed';
  });
} finally {
  streamA?.close();
  streamB?.close();
  await hd.close();
  await fs.rm(dataDir, { recursive: true, force: true });
}

const failed = results.filter((result) => !result.ok);
console.log(`${results.length - failed.length} of ${results.length} security and live checks passed.`);
process.exitCode = failed.length ? 1 : 0;
