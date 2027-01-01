// End-to-end property proof for the Rust/HouseDrop feature pack.
// Spawns the real binary with a temp data directory and checks real HTTP inputs.
// Usage: node verify/feature-proof.mjs
// Optional: HOUSEDROP_BIN=/path/to/housedrop to test another built binary.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BIN = process.env.HOUSEDROP_BIN || path.join(ROOT, 'rust/target/release/housedrop');
const PIN = '246813';
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const validSha = (value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

const results = new Map();
const check = (id, condition, message) => {
  const entry = results.get(id) ?? { count: 0, failure: '' };
  entry.count += 1;
  if (!condition && !entry.failure) entry.failure = message;
  results.set(id, entry);
};

function expectJson(response, status, code) {
  if (response.status !== status) throw new Error(`expected HTTP ${status}, got ${response.status}: ${response.text.slice(0, 240)}`);
  if (code && response.data?.error !== code) throw new Error(`expected error ${code}, got ${response.data?.error || response.text.slice(0, 160)}`);
  return response.data;
}

function parseZip(bytes) {
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i -= 1) {
    if (bytes.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zip has no end-of-central-directory record');
  const count = bytes.readUInt16LE(eocd + 10);
  let offset = bytes.readUInt32LE(eocd + 16);
  const entries = [];
  for (let index = 0; index < count; index += 1) {
    if (bytes.readUInt32LE(offset) !== 0x02014b50) throw new Error('bad central directory header');
    const method = bytes.readUInt16LE(offset + 10);
    const compressedSize = bytes.readUInt32LE(offset + 20);
    const uncompressedSize = bytes.readUInt32LE(offset + 24);
    const nameLength = bytes.readUInt16LE(offset + 28);
    const extraLength = bytes.readUInt16LE(offset + 30);
    const commentLength = bytes.readUInt16LE(offset + 32);
    const localOffset = bytes.readUInt32LE(offset + 42);
    const name = bytes.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
    const localNameLength = bytes.readUInt16LE(localOffset + 26);
    const localExtraLength = bytes.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = bytes.subarray(dataStart, dataStart + compressedSize);
    let content;
    if (method === 0) content = Buffer.from(compressed);
    else if (method === 8) content = zlib.inflateRawSync(compressed);
    else throw new Error(`unsupported zip method ${method}`);
    if (content.length !== uncompressedSize) throw new Error(`zip size mismatch for ${name}`);
    entries.push({ name, content });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

function lanAddress() {
  const candidates = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const entry of list || []) {
      if (entry.family === 'IPv4' && !entry.internal) candidates.push(entry.address);
    }
  }
  return candidates.find((address) => address.startsWith('192.168.'))
    || candidates.find((address) => address.startsWith('10.'))
    || candidates.find((address) => address.startsWith('172.'))
    || candidates[0]
    || null;
}

function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function main() {
  if (!fs.existsSync(BIN)) throw new Error(`built server not found at ${BIN}; run npm run build:rust`);
  const port = await freePort();
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'housedrop-proof-'));
  const legacyId = '11111111-1111-4111-8111-111111111111';
  const legacyBody = 'legacy file from before the feature\n';
  const filesDir = path.join(dataDir, 'files');
  fs.mkdirSync(filesDir, { recursive: true });
  fs.writeFileSync(path.join(filesDir, legacyId), legacyBody);
  fs.writeFileSync(path.join(dataDir, 'state.json'), JSON.stringify({
    files: [{ id: legacyId, name: 'legacy.txt', size: Buffer.byteLength(legacyBody), mime: 'text/plain', uploadedAt: '2026-12-31T00:00:00.000Z', uploader: 'Legacy' }],
    texts: [],
  }));

  const env = {
    ...process.env,
    HOST: '0.0.0.0',
    PORT: String(port),
    DATA_DIR: dataDir,
    DIST_DIR: path.join(ROOT, 'dist'),
    HOUSEDROP_PIN: PIN,
    MAX_FILE_MB: '1',
    MAX_STORAGE_MB: '1',
    AUTO_DELETE_MINUTES: '30',
    UPLOAD_LIMIT: '100',
    MAX_TEXTS: '20',
    MAX_TEXT_BYTES: '1024',
  };
  const hostBase = `http://127.0.0.1:${port}`;
  const lan = lanAddress();
  const guestBase = lan ? `http://${lan}:${port}` : null;

  let child = null;
  let serverLog = '';
  const start = async () => {
    serverLog = '';
    child = spawn(BIN, [], { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.on('data', (chunk) => { serverLog += chunk.toString(); });
    child.stderr.on('data', (chunk) => { serverLog += chunk.toString(); });
    for (let attempt = 0; attempt < 100; attempt += 1) {
      if (child.exitCode !== null) throw new Error(`server exited early:\n${serverLog.slice(-1200)}`);
      try {
        const response = await fetch(`${hostBase}/api/health`);
        if (response.ok) return;
      } catch { /* not listening yet */ }
      await sleep(100);
    }
    throw new Error(`server did not become healthy:\n${serverLog.slice(-1200)}`);
  };
  const stop = async () => {
    if (!child || child.exitCode !== null) { child = null; return; }
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill('SIGTERM');
    await Promise.race([exited, sleep(4000)]);
    if (child && child.exitCode === null) child.kill('SIGKILL');
    child = null;
  };

  const req = async (base, method, route, { headers = {}, body, redirect = 'manual' } = {}) => {
    const response = await fetch(`${base}${route}`, { method, headers, body, redirect });
    const text = await response.text();
    let data = null;
    try { data = JSON.parse(text); } catch { /* binary or HTML */ }
    return { status: response.status, headers: response.headers, text, data };
  };
  const raw = async (base, method, route, headers = {}) => {
    const response = await fetch(`${base}${route}`, { method, headers, redirect: 'manual' });
    const bytes = Buffer.from(await response.arrayBuffer());
    return { status: response.status, headers: response.headers, bytes };
  };
  const hostUpload = async (name, bytes, { mime = 'application/octet-stream', expires } = {}) => {
    const headers = { 'X-HouseDrop': '1', 'X-File-Name': encodeURIComponent(name), 'X-File-Type': mime };
    if (expires !== undefined) headers['X-Expires-Minutes'] = String(expires);
    return req(hostBase, 'POST', '/api/files', { headers, body: Buffer.from(bytes) });
  };
  const guestUpload = async (name, bytes, cookie, { mime = 'application/octet-stream' } = {}) => req(guestBase, 'POST', '/api/files', {
    headers: { 'X-HouseDrop': '1', 'X-File-Name': encodeURIComponent(name), 'X-File-Type': mime, Cookie: cookie },
    body: Buffer.from(bytes),
  });
  const hostFiles = async () => expectJson(await req(hostBase, 'GET', '/api/files'), 200);
  const fileNamed = async (name) => (await hostFiles()).files.find((file) => file.name === name);
  const stateFile = () => JSON.parse(fs.readFileSync(path.join(dataDir, 'state.json'), 'utf8'));
  const settingsFile = () => JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8'));
  const readStream = async (response, waitMs = 500) => {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = '';
    const stopAt = Date.now() + waitMs;
    try {
      while (Date.now() < stopAt) {
        const next = await Promise.race([reader.read(), sleep(Math.max(1, stopAt - Date.now())).then(() => ({ timeout: true }))]);
        if (next.timeout || next.done) break;
        text += decoder.decode(next.value, { stream: true });
      }
    } finally {
      await reader.cancel().catch(() => {});
    }
    return text;
  };
  const expectStorage = async (label) => {
    const payload = await hostFiles();
    const ids = payload.files.map((file) => file.id);
    const sum = payload.files.reduce((total, file) => total + file.size, 0);
    check('room-state-invariant', new Set(ids).size === ids.length, `${label}: duplicate file ids`);
    check('room-state-invariant', payload.files.every((file) => Number.isInteger(file.size) && file.size >= 0), `${label}: file size is not a whole non-negative number`);
    check('room-state-invariant', sum === payload.storage.usedBytes, `${label}: usedBytes ${payload.storage.usedBytes} != sum of file sizes ${sum}`);
    check('room-state-invariant', payload.storage.fileCount === payload.files.length, `${label}: fileCount ${payload.storage.fileCount} != ${payload.files.length}`);
    check('room-state-invariant', payload.storage.usedBytes <= payload.storage.limitBytes, `${label}: usedBytes ${payload.storage.usedBytes} over limit ${payload.storage.limitBytes}`);
    return payload;
  };

  try {
    await start();

    // --- room invariant and seeded legacy file ---
    const seeded = await expectStorage('startup');
    check('room-state-invariant', seeded.storage.limitBytes === 1024 * 1024, 'config MAX_STORAGE_MB=1 did not reach storage');
    const legacy = seeded.files.find((file) => file.name === 'legacy.txt');
    check('file-transition-postconditions', Boolean(legacy), 'seeded legacy file did not load');
    check('file-transition-postconditions', legacy && legacy.pinned === false && legacy.downloads === 0 && legacy.lastDownloadedAt === null, 'legacy defaults must be pinned=false, downloads=0, lastDownloadedAt=null');
    if (legacy) {
      const checksum = expectJson(await req(hostBase, 'GET', `/api/files/${legacy.id}/checksum`), 200);
      check('file-transition-postconditions', checksum.sha256 === sha256(legacyBody), 'legacy checksum was not the SHA-256 of the file bytes');
      const stored = stateFile().files.find((file) => file.id === legacy.id);
      check('file-transition-postconditions', stored?.sha256 === sha256(legacyBody), 'lazy checksum was not persisted to state.json');
    }

    // --- upload checksum, expiry and pin ---
    const helloBody = 'hello world\n';
    const hello = expectJson(await hostUpload('hello.txt', helloBody, { mime: 'text/plain', expires: 5 }), 201);
    check('file-transition-postconditions', hello.file.sha256 === sha256(helloBody), 'streamed upload SHA-256 is wrong');
    check('file-transition-postconditions', validSha(hello.file.sha256), 'upload must expose a 64-hex SHA-256');
    const helloExpiry = Date.parse(hello.file.expiresAt || '');
    check('file-transition-postconditions', helloExpiry > Date.now() + 4 * 60_000 && helloExpiry < Date.now() + 6 * 60_000, 'X-Expires-Minutes: 5 did not set a ~5 minute expiry');
    check('file-transition-postconditions', expectJson(await req(hostBase, 'GET', `/api/files/${hello.file.id}/checksum`), 200).sha256 === sha256(helloBody), 'cached checksum differs from the upload digest');

    const defaultFile = expectJson(await hostUpload('default.txt', 'room default\n', { mime: 'text/plain' }), 201);
    const defaultExpiry = Date.parse(defaultFile.file.expiresAt || '');
    check('file-transition-postconditions', defaultExpiry > Date.now() + 25 * 60_000 && defaultExpiry < Date.now() + 35 * 60_000, 'absent X-Expires-Minutes did not use AUTO_DELETE_MINUTES=30');
    const neverFile = expectJson(await hostUpload('never.txt', 'never expires\n', { mime: 'text/plain', expires: 0 }), 201);
    check('file-transition-postconditions', neverFile.file.expiresAt === null, 'X-Expires-Minutes: 0 must mean never');
    const dayFile = expectJson(await hostUpload('day.txt', 'one day\n', { mime: 'text/plain', expires: 1440 }), 201);
    const dayExpiry = Date.parse(dayFile.file.expiresAt || '');
    check('file-transition-postconditions', dayExpiry > Date.now() + 23 * 3600_000 && dayExpiry < Date.now() + 25 * 3600_000, 'X-Expires-Minutes: 1440 did not set a ~24 hour expiry');
    for (const bad of ['abc', '-1', '1.5', '525601']) {
      expectJson(await hostUpload('bad-expiry.txt', 'x', { expires: bad }), 400, 'EXPIRY_INVALID');
    }
    check('room-state-invariant', !(await hostFiles()).files.some((file) => file.name === 'bad-expiry.txt'), 'rejected upload left a file behind');

    const beforePin = await fileNamed('never.txt');
    const pinInvalid = expectJson(await req(hostBase, 'POST', `/api/files/${beforePin.id}/pin`, { headers: { 'X-HouseDrop': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ pinned: 'yes' }) }), 400, 'PIN_INVALID');
    check('file-transition-postconditions', pinInvalid.error === 'PIN_INVALID', 'pin must reject non-boolean pinned');
    const pinned = expectJson(await req(hostBase, 'POST', `/api/files/${beforePin.id}/pin`, { headers: { 'X-HouseDrop': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ pinned: true }) }), 200);
    check('file-transition-postconditions', pinned.file.pinned === true, 'pin true was not persisted');
    for (const field of ['name', 'size', 'mime', 'uploadedAt', 'uploader', 'expiresAt', 'sha256', 'downloads', 'lastDownloadedAt']) {
      check('file-transition-postconditions', JSON.stringify(pinned.file[field]) === JSON.stringify(beforePin[field]), `pin changed unrelated field ${field}`);
    }
    const unpinned = expectJson(await req(hostBase, 'POST', `/api/files/${beforePin.id}/pin`, { headers: { 'X-HouseDrop': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ pinned: false }) }), 200);
    check('file-transition-postconditions', unpinned.file.pinned === false, 'unpin false was not persisted');
    expectJson(await req(hostBase, 'POST', `/api/files/${beforePin.id}/pin`, { headers: { 'X-HouseDrop': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ pinned: true }) }), 200);

    // --- download receipts: only GET increments, by exactly one; HEAD and preview do not ---
    const receiptId = hello.file.id;
    const head = await raw(hostBase, 'HEAD', `/api/files/${receiptId}/download`);
    check('file-transition-postconditions', head.status === 200, 'HEAD download must succeed');
    let receipt = await fileNamed('hello.txt');
    check('file-transition-postconditions', receipt.downloads === 0 && receipt.lastDownloadedAt === null, 'HEAD download must not increment receipts');
    await raw(hostBase, 'GET', `/api/files/${receiptId}/preview`);
    receipt = await fileNamed('hello.txt');
    check('file-transition-postconditions', receipt.downloads === 0, 'preview must not increment receipts');
    const full = await raw(hostBase, 'GET', `/api/files/${receiptId}/download`);
    check('file-transition-postconditions', full.status === 200 && full.bytes.toString() === helloBody, 'GET download returned different bytes');
    receipt = await fileNamed('hello.txt');
    check('file-transition-postconditions', receipt.downloads === 1 && validSha(receipt.sha256), 'first GET must increment downloads to 1');
    check('file-transition-postconditions', typeof receipt.lastDownloadedAt === 'string' && !Number.isNaN(Date.parse(receipt.lastDownloadedAt)), 'first GET must set lastDownloadedAt');
    const ranged = await raw(hostBase, 'GET', `/api/files/${receiptId}/download`, { Range: 'bytes=0-4' });
    check('file-transition-postconditions', ranged.status === 206 && ranged.bytes.toString() === 'hello', 'Range GET download returned wrong bytes or status');
    receipt = await fileNamed('hello.txt');
    check('file-transition-postconditions', receipt.downloads === 2, `second GET must increment downloads to 2, got ${receipt.downloads}`);
    await raw(hostBase, 'HEAD', `/api/files/${receiptId}/download`);
    receipt = await fileNamed('hello.txt');
    check('file-transition-postconditions', receipt.downloads === 2, 'HEAD after GETs must not change receipt count');
    const persistedReceipt = stateFile().files.find((file) => file.id === receiptId);
    check('file-transition-postconditions', persistedReceipt?.downloads === 2, 'download count was not persisted to state.json');

    // --- media previews and security headers ---
    const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF\n');
    const pdf = expectJson(await hostUpload('doc.pdf', pdfBytes, { mime: 'application/pdf' }), 201);
    const pdfPreview = await raw(hostBase, 'GET', `/api/files/${pdf.file.id}/preview`);
    check('file-transition-postconditions', pdfPreview.status === 200 && pdfPreview.bytes.equals(pdfBytes), 'PDF preview did not return the PDF bytes');
    check('file-transition-postconditions', pdfPreview.headers.get('content-type') === 'application/pdf', 'PDF preview content type is wrong');
    check('file-transition-postconditions', (pdfPreview.headers.get('content-disposition') || '').startsWith('inline'), 'PDF preview must be inline');
    check('file-transition-postconditions', pdfPreview.headers.get('accept-ranges') === 'bytes', 'PDF preview must advertise byte ranges');
    check('file-transition-postconditions', pdfPreview.headers.get('x-frame-options') === 'SAMEORIGIN', 'PDF preview must allow same-origin framing');
    check('file-transition-postconditions', /frame-ancestors 'self'/.test(pdfPreview.headers.get('content-security-policy') || ''), 'PDF preview CSP must limit frame ancestors to self');
    check('file-transition-postconditions', pdfPreview.headers.get('cross-origin-opener-policy') === 'same-origin', 'loopback preview should still send COOP');

    const wavBytes = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(44), Buffer.from('WAVEfmt '), Buffer.alloc(1024)]);
    const wav = expectJson(await hostUpload('tone.wav', wavBytes, { mime: 'audio/wav' }), 201);
    const wavRange = await raw(hostBase, 'GET', `/api/files/${wav.file.id}/preview`, { Range: 'bytes=0-99' });
    check('file-transition-postconditions', wavRange.status === 206 && wavRange.bytes.length === 100 && wavRange.bytes.subarray(0, 4).toString() === 'RIFF', 'audio preview range failed');
    check('file-transition-postconditions', wavRange.headers.get('content-type') === 'audio/wav', 'audio preview content type is wrong');
    check('file-transition-postconditions', wavRange.headers.get('content-range') === `bytes 0-99/${wavBytes.length}`, 'audio preview Content-Range is wrong');

    const textPreview = await raw(hostBase, 'GET', `/api/files/${legacyId}/preview`);
    check('file-transition-postconditions', textPreview.headers.get('x-frame-options') === 'DENY', 'non-PDF preview must keep X-Frame-Options DENY');

    // --- bundle zip: names sanitized and unique, errors exact ---
    const bundleA = expectJson(await hostUpload('bundle-a.txt', 'alpha\n', { mime: 'text/plain' }), 201);
    const dup1 = expectJson(await hostUpload('dup.txt', 'first dup\n', { mime: 'text/plain' }), 201);
    const dup2 = expectJson(await hostUpload('dup.txt', 'second dup\n', { mime: 'text/plain' }), 201);
    const bundleUrl = `/api/files/bundle?ids=${encodeURIComponent([bundleA.file.id, dup1.file.id, dup2.file.id].join(','))}`;
    const bundleResponse = await raw(hostBase, 'GET', bundleUrl);
    check('file-transition-postconditions', bundleResponse.status === 200 && bundleResponse.headers.get('content-type') === 'application/zip', 'bundle response is not a zip');
    if (bundleResponse.status === 200) {
      const entries = parseZip(bundleResponse.bytes);
      check('file-transition-postconditions', JSON.stringify(entries.map((entry) => entry.name)) === JSON.stringify(['bundle-a.txt', 'dup.txt', 'dup (2).txt']), `zip names were ${entries.map((entry) => entry.name).join(', ')}`);
      check('file-transition-postconditions', entries[0]?.content.toString() === 'alpha\n' && entries[1]?.content.toString() === 'first dup\n' && entries[2]?.content.toString() === 'second dup\n', 'zip bytes do not match source files');
    }
    expectJson(await req(hostBase, 'GET', '/api/files/bundle?ids='), 400, 'EMPTY_BUNDLE');
    expectJson(await req(hostBase, 'GET', `/api/files/bundle?ids=${encodeURIComponent([dup1.file.id, dup1.file.id].join(','))}`), 400, 'DUPLICATE_SELECTION');
    expectJson(await req(hostBase, 'GET', '/api/files/bundle?ids=22222222-2222-4222-8222-222222222222'), 404, 'NOT_FOUND');
    const tooMany = Array.from({ length: 51 }, (_, index) => `33333333-3333-4333-8333-${String(index).padStart(12, '0')}`);
    expectJson(await req(hostBase, 'GET', `/api/files/bundle?ids=${encodeURIComponent(tooMany.join(','))}`), 413, 'BUNDLE_TOO_LARGE');

    // --- texts: expiry, pin, preserve fields ---
    const postText = async (payload) => req(hostBase, 'POST', '/api/texts', { headers: { 'X-HouseDrop': '1', 'Content-Type': 'application/json' }, body: JSON.stringify(payload) });
    const textDefault = expectJson(await postText({ name: 'note-default', text: 'default expiry' }), 201);
    const defaultTextExpiry = Date.parse(textDefault.text.expiresAt || '');
    check('file-transition-postconditions', defaultTextExpiry > Date.now() + 25 * 60_000 && defaultTextExpiry < Date.now() + 35 * 60_000, 'text default expiry did not use AUTO_DELETE_MINUTES=30');
    const textNever = expectJson(await postText({ name: 'note-never', text: 'never expires', expiresInMinutes: 0 }), 201);
    check('file-transition-postconditions', textNever.text.expiresAt === null, 'text expiresInMinutes: 0 must mean never');
    const textHour = expectJson(await postText({ name: 'note-hour', text: 'one hour', expiresInMinutes: 60 }), 201);
    const hourExpiry = Date.parse(textHour.text.expiresAt || '');
    check('file-transition-postconditions', hourExpiry > Date.now() + 50 * 60_000 && hourExpiry < Date.now() + 70 * 60_000, 'text expiresInMinutes: 60 did not set ~1 hour');
    for (const bad of [-1, 1.5, 525601, '60']) {
      expectJson(await postText({ name: 'bad-text', text: 'nope', expiresInMinutes: bad }), 400, 'EXPIRY_INVALID');
    }
    const textPinInvalid = await req(hostBase, 'POST', `/api/texts/${textHour.text.id}/pin`, { headers: { 'X-HouseDrop': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ pinned: 'yes' }) });
    expectJson(textPinInvalid, 400, 'PIN_INVALID');
    const textPinned = expectJson(await req(hostBase, 'POST', `/api/texts/${textHour.text.id}/pin`, { headers: { 'X-HouseDrop': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ pinned: true }) }), 200);
    check('file-transition-postconditions', textPinned.text.pinned === true, 'text pin true was not persisted');
    for (const field of ['name', 'text', 'bytes', 'createdAt', 'author', 'expiresAt']) {
      check('file-transition-postconditions', JSON.stringify(textPinned.text[field]) === JSON.stringify(textHour.text[field]), `text pin changed unrelated field ${field}`);
    }
    const textUnpinned = expectJson(await req(hostBase, 'POST', `/api/texts/${textHour.text.id}/pin`, { headers: { 'X-HouseDrop': '1', 'Content-Type': 'application/json' }, body: JSON.stringify({ pinned: false }) }), 200);
    check('file-transition-postconditions', textUnpinned.text.pinned === false, 'text unpin false was not persisted');

    await expectStorage('after uploads');

    // --- aborted upload releases its reservation ---
    const beforeAbort = await hostFiles();
    const tmpBeforeAbort = fs.readdirSync(path.join(dataDir, 'tmp')).sort();
    const reservation = 900 * 1024;
    await new Promise((resolve, reject) => {
      const socket = net.connect(port, '127.0.0.1', () => {
        socket.write([
          'POST /api/files HTTP/1.1',
          `Host: 127.0.0.1:${port}`,
          'X-HouseDrop: 1',
          'X-File-Name: aborted.bin',
          'X-File-Type: application/octet-stream',
          `Content-Length: ${reservation}`,
          'Connection: close',
          '',
          '',
        ].join('\r\n'));
        socket.write(Buffer.alloc(4096, 65));
        setTimeout(() => { socket.destroy(); resolve(); }, 200);
      });
      socket.once('error', reject);
    });
    await sleep(500);
    const afterAbort = await expectStorage('after aborted upload');
    check('file-transition-postconditions', afterAbort.files.length === beforeAbort.files.length && afterAbort.storage.usedBytes === beforeAbort.storage.usedBytes, 'aborted upload changed files or usedBytes');
    check('file-transition-postconditions', !afterAbort.files.some((file) => file.name === 'aborted.bin'), 'aborted upload committed a file');
    const tmpAfterAbort = fs.readdirSync(path.join(dataDir, 'tmp')).sort();
    check('file-transition-postconditions', JSON.stringify(tmpAfterAbort) === JSON.stringify(tmpBeforeAbort), `aborted upload left a temp file behind: ${tmpAfterAbort.join(', ')}`);
    const afterAbortUpload = await hostUpload('after-abort.bin', Buffer.alloc(150 * 1024, 66), { mime: 'application/octet-stream' });
    check('file-transition-postconditions', afterAbortUpload.status === 201, `upload after abort failed; the 900 KiB reservation likely leaked (HTTP ${afterAbortUpload.status})`);

    // --- guest login on the LAN origin; guest previews have no ignored COOP ---
    let guestCookie = null;
    if (guestBase) {
      const login = await req(guestBase, 'POST', '/api/session', { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ pin: PIN, device: 'proof guest' }) });
      expectJson(login, 200);
      const setCookie = login.headers.getSetCookie?.()?.[0] || login.headers.get('set-cookie') || '';
      guestCookie = setCookie.split(';')[0];
      check('collect-mode-precondition', guestCookie.startsWith('hd_session='), 'guest login did not return a session cookie');
      const guestList = expectJson(await req(guestBase, 'GET', '/api/files', { headers: { Cookie: guestCookie } }), 200);
      check('collect-mode-precondition', Array.isArray(guestList.files) && guestList.files.length > 0, 'guest should list files while Drop Box is off');
      const guestTexts = expectJson(await req(guestBase, 'GET', '/api/texts', { headers: { Cookie: guestCookie } }), 200);
      check('collect-mode-precondition', Array.isArray(guestTexts.texts) && guestTexts.texts.length > 0, 'guest should list texts while Drop Box is off');
      const guestPdf = await raw(guestBase, 'GET', `/api/files/${pdf.file.id}/preview`, { Cookie: guestCookie });
      check('collect-mode-precondition', guestPdf.status === 200 && guestPdf.bytes.equals(pdfBytes), 'guest preview should work while Drop Box is off');
      check('collect-mode-precondition', guestPdf.headers.get('x-frame-options') === 'SAMEORIGIN', 'guest PDF preview must allow same-origin framing');
      check('collect-mode-precondition', guestPdf.headers.get('cross-origin-opener-policy') === null, 'plain HTTP LAN preview must not send COOP, which browsers ignore with a console error');
    }

    // --- Drop Box mode: guests may upload only ---
    const hostHeaders = { 'X-HouseDrop': '1', 'Content-Type': 'application/json' };
    const invalidSettings = await req(hostBase, 'POST', '/api/host/settings', { headers: hostHeaders, body: JSON.stringify({ collectOnly: 'yes' }) });
    check('room-state-invariant', invalidSettings.status === 400 && invalidSettings.data?.error === 'SETTINGS_INVALID', 'invalid collectOnly setting was not rejected');
    check('room-state-invariant', settingsFile().collectOnly !== true, 'invalid settings changed persisted collectOnly');
    const collectOn = await req(hostBase, 'POST', '/api/host/settings', { headers: hostHeaders, body: JSON.stringify({ collectOnly: true }) });
    check('collect-mode-precondition', collectOn.status === 200 && collectOn.data?.settings?.collectOnly === true, 'host could not turn on Drop Box mode');
    check('room-state-invariant', settingsFile().collectOnly === true, 'collectOnly was not persisted to settings.json');
    const hostDuringCollect = await hostFiles();
    check('collect-mode-precondition', hostDuringCollect.files.length > 0, 'host board must stay visible in Drop Box mode');

    if (guestBase && guestCookie) {
      const guestList = expectJson(await req(guestBase, 'GET', '/api/files', { headers: { Cookie: guestCookie } }), 200);
      check('collect-mode-precondition', Array.isArray(guestList.files) && guestList.files.length === 0 && guestList.collectOnly === true, 'guest file list must be empty with collectOnly=true in Drop Box mode');
      const guestTexts = expectJson(await req(guestBase, 'GET', '/api/texts', { headers: { Cookie: guestCookie } }), 200);
      check('collect-mode-precondition', Array.isArray(guestTexts.texts) && guestTexts.texts.length === 0 && guestTexts.collectOnly === true, 'guest text list must be empty with collectOnly=true in Drop Box mode');
      const someFileId = beforeAbort.files[0].id;
      const someTextId = textHour.text.id;
      const forbidden = [
        ['GET', `/api/files/${someFileId}/download`, undefined],
        ['GET', `/api/files/${someFileId}/preview`, undefined],
        ['GET', `/api/files/${someFileId}/checksum`, undefined],
        ['POST', `/api/files/${someFileId}/pin`, { pinned: true }],
        ['DELETE', `/api/files/${someFileId}`, undefined],
        ['POST', `/api/files/${someFileId}/restore`, undefined],
        ['GET', `/api/files/bundle?ids=${someFileId}`, undefined],
        ['POST', '/api/texts', { name: 'nope', text: 'nope' }],
        ['POST', `/api/texts/${someTextId}/pin`, { pinned: true }],
        ['DELETE', `/api/texts/${someTextId}`, undefined],
      ];
      for (const [method, route, body] of forbidden) {
        const headers = { Cookie: guestCookie };
        if (method !== 'GET') { headers['X-HouseDrop'] = '1'; headers['Content-Type'] = 'application/json'; }
        const response = await req(guestBase, method, route, { headers, body: body ? JSON.stringify(body) : undefined });
        check('collect-mode-precondition', response.status === 403 && response.data?.error === 'COLLECT_ONLY', `guest ${method} ${route} should be 403 COLLECT_ONLY, got ${response.status} ${response.data?.error || response.text.slice(0, 80)}`);
      }
      const guestUploaded = await guestUpload('guest-drop.txt', 'from guest in Drop Box\n', guestCookie);
      check('collect-mode-precondition', guestUploaded.status === 201 && guestUploaded.data?.file?.name === 'guest-drop.txt', 'guest upload must still work in Drop Box mode');
      const guestListAfter = expectJson(await req(guestBase, 'GET', '/api/files', { headers: { Cookie: guestCookie } }), 200);
      check('collect-mode-precondition', guestListAfter.files.length === 0, 'guest upload appeared on the guest board while Drop Box is on');
      const hostAfterGuest = await hostFiles();
      check('collect-mode-precondition', hostAfterGuest.files.some((file) => file.name === 'guest-drop.txt'), 'host did not receive the guest upload');

      // Guest SSE must not receive board payloads while Drop Box is on.
      const abort = new AbortController();
      const ssePromise = fetch(`${guestBase}/api/events`, { headers: { Cookie: guestCookie }, signal: abort.signal });
      await sleep(300);
      const sseResponse = await ssePromise;
      check('collect-mode-precondition', sseResponse.status === 200 && (sseResponse.headers.get('content-type') || '').includes('text/event-stream'), 'guest SSE did not connect');
      const sseReader = sseResponse.body.getReader();
      const decoder = new TextDecoder();
      let sseText = '';
      // Drain the initial hello/presence frame.
      for (let i = 0; i < 4; i += 1) {
        const next = await Promise.race([sseReader.read(), sleep(150).then(() => ({ timeout: true }))]);
        if (next.timeout || next.done) break;
        sseText += decoder.decode(next.value, { stream: true });
      }
      await hostUpload('sse-secret.txt', 'not for guests\n', { mime: 'text/plain' });
      await hostUpload('sse-note.txt', 'still not for guests\n', { mime: 'text/plain' });
      for (let i = 0; i < 6; i += 1) {
        const next = await Promise.race([sseReader.read(), sleep(120).then(() => ({ timeout: true }))]);
        if (next.timeout || next.done) break;
        sseText += decoder.decode(next.value, { stream: true });
      }
      abort.abort();
      await sseReader.cancel().catch(() => {});
      check('collect-mode-precondition', !sseText.includes('sse-secret') && !sseText.includes('sse-note'), 'guest SSE leaked a board filename in Drop Box mode');
      check('collect-mode-precondition', !/"type":"(file-added|file-updated|file-removed|text-added|text-updated|text-removed)"/.test(sseText), 'guest SSE leaked a board event in Drop Box mode');

      const collectOff = await req(hostBase, 'POST', '/api/host/settings', { headers: hostHeaders, body: JSON.stringify({ collectOnly: false }) });
      check('collect-mode-precondition', collectOff.status === 200 && collectOff.data?.settings?.collectOnly === false, 'host could not turn Drop Box mode off');
      const restored = expectJson(await req(guestBase, 'GET', '/api/files', { headers: { Cookie: guestCookie } }), 200);
      check('collect-mode-precondition', restored.files.length > 0 && restored.files.some((file) => file.name === 'guest-drop.txt'), 'guest board did not return after Drop Box turned off');
    } else {
      console.log('SKIP guest checks: no non-loopback IPv4 interface found');
    }

    // --- persistence across restart: settings, pin, downloads, checksum ---
    expectJson(await req(hostBase, 'POST', '/api/host/settings', { headers: hostHeaders, body: JSON.stringify({ collectOnly: true }) }), 200);
    await stop();
    await start();
    const persisted = await expectStorage('after restart');
    const persistedFile = persisted.files.find((file) => file.name === 'never.txt');
    check('room-state-invariant', persistedFile?.pinned === true, 'file pin did not survive restart');
    const persistedHello = persisted.files.find((file) => file.name === 'hello.txt');
    check('room-state-invariant', persistedHello?.downloads === 2 && validSha(persistedHello?.sha256), 'download count or checksum did not survive restart');
    const persistedLegacy = persisted.files.find((file) => file.name === 'legacy.txt');
    check('room-state-invariant', persistedLegacy?.sha256 === sha256(legacyBody), 'legacy checksum did not survive restart');
    const persistedSettings = await req(hostBase, 'GET', '/api/host/settings');
    expectJson(persistedSettings, 200);
    check('room-state-invariant', persistedSettings.data.settings.collectOnly === true, 'collectOnly did not survive restart');
    check('room-state-invariant', settingsFile().collectOnly === true && persistedSettings.data.storage.usedBytes === persisted.storage.usedBytes, 'settings or storage changed across restart');
  } finally {
    await stop();
    fs.rmSync(dataDir, { recursive: true, force: true });
  }

  let failed = 0;
  for (const id of ['collect-mode-precondition', 'file-transition-postconditions', 'room-state-invariant']) {
    const entry = results.get(id) ?? { count: 0, failure: 'no checks ran' };
    if (entry.failure) {
      failed += 1;
      console.log(`FAIL ${id}: ${entry.failure}`);
    } else {
      console.log(`PASS ${id}: ${entry.count} HTTP checks`);
    }
  }
  if (failed) process.exitCode = 1;
}

main().catch((error) => {
  console.log(`FAIL feature-proof: ${error.message}`);
  console.log(String(error.stack || '').split('\n').slice(1, 4).join('\n'));
  process.exitCode = 1;
});
