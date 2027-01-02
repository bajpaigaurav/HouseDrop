import express from 'express';
import http from 'node:http';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import QRCode from 'qrcode';
import { readConfig, VERSION } from './config.js';
import { RoomStore, UUID_RE } from './store.js';
import { RoomError, usedBytes } from './room-state.js';
import {
  contentDisposition,
  cookieHeader,
  createSession,
  isHostRequest,
  parseCookies,
  previewInfo,
  safeCompare,
  sanitizeDeviceName,
  sanitizeFilename,
  sanitizeMime,
  sanitizeTextName,
  verifySession,
} from './auth.js';

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "media-src 'self' blob:",
  "connect-src 'self'",
  "font-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join('; ');

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.code = code;
  }
}

function sendError(res, status, code, message) {
  if (res.headersSent || res.writableEnded) return;
  res.status(status).json({ error: code, message });
}

function publicFile(file) {
  const preview = previewInfo(file.name);
  return {
    id: file.id,
    name: file.name,
    size: file.size,
    mime: file.mime || 'application/octet-stream',
    uploadedAt: file.uploadedAt,
    uploader: file.uploader || 'Unknown device',
    expiresAt: file.expiresAt || null,
    preview: preview ? preview.kind : null,
    downloadUrl: `/api/files/${file.id}/download`,
    previewUrl: preview ? `/api/files/${file.id}/preview` : null,
  };
}

function formatTextLimit(bytes) {
  if (bytes >= 1024) {
    const kb = bytes / 1024;
    return `${Number.isInteger(kb) ? kb : kb.toFixed(1)} KB`;
  }
  return `${bytes} bytes`;
}

function publicText(note) {
  return {
    id: note.id,
    name: note.name,
    text: note.text,
    bytes: note.bytes,
    createdAt: note.createdAt,
    author: note.author || 'Unknown device',
    expiresAt: note.expiresAt || null,
  };
}

function parseByteRange(header, size) {
  if (typeof header !== 'string') return null;
  const value = header.trim();
  if (!value || value.includes(',')) return null;
  const match = /^bytes=(\d*)-(\d*)$/i.exec(value);
  if (!match) return null;
  const [, rawStart, rawEnd] = match;
  if (rawStart === '' && rawEnd === '') return null;
  let start;
  let end;
  if (rawStart === '') {
    const suffix = Number(rawEnd);
    if (!Number.isSafeInteger(suffix) || suffix <= 0 || size <= 0) return null;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(rawStart);
    if (!Number.isSafeInteger(start) || start < 0 || start >= size) return null;
    if (rawEnd === '') {
      end = size - 1;
    } else {
      end = Number(rawEnd);
      if (!Number.isSafeInteger(end) || end < start) return null;
      end = Math.min(end, size - 1);
    }
  }
  if (start > end) return null;
  return { start, end };
}

async function streamStoredFile(req, res, filePath, stat, file, { contentType, disposition }) {
  const total = stat.size;
  const rangeHeader = req.headers.range;
  let start = 0;
  let end = total - 1;
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', contentType);
  res.setHeader('Content-Disposition', contentDisposition(file.name, disposition));
  res.setHeader('Cache-Control', 'no-store');
  if (rangeHeader !== undefined) {
    const parsed = parseByteRange(rangeHeader, total);
    if (!parsed) {
      res.setHeader('Content-Range', `bytes */${total}`);
      sendError(res, 416, 'RANGE_NOT_SATISFIABLE', 'That byte range is not available.');
      return;
    }
    start = parsed.start;
    end = parsed.end;
    res.status(206);
    res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
  } else {
    res.status(200);
  }
  const length = total === 0 ? 0 : end - start + 1;
  res.setHeader('Content-Length', String(length));
  if (req.method === 'HEAD' || length === 0) {
    res.end();
    return;
  }
  const stream = fs.createReadStream(filePath, { start, end, highWaterMark: 256 * 1024 });
  try {
    await pipeline(stream, res);
  } catch (error) {
    if (!res.headersSent) {
      sendError(res, 500, 'DOWNLOAD_FAILED', 'Could not read that file.');
    } else if (!res.destroyed && !res.writableEnded) {
      res.destroy(error);
    }
  }
}

function isPrivateIPv4(address) {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return false;
  const [a, b] = parts;
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
}

function isTailscaleIPv4(address) {
  const parts = address.split('.').map(Number);
  if (parts.length !== 4) return false;
  return parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127;
}

function isVirtualInterface(name) {
  const lower = String(name || '').toLowerCase();
  return ['docker', 'br-', 'veth', 'utun', 'tun', 'wg', 'tailscale', 'zt', 'vmnet', 'vboxnet', 'virbr']
    .some((prefix) => lower.startsWith(prefix));
}

function addressRank(name, address, prefixLen) {
  if (isTailscaleIPv4(address)) return 4;
  if (isPrivateIPv4(address)) {
    return isVirtualInterface(name) || prefixLen === 32 ? 3 : 0;
  }
  return 2;
}

function ipv4ToNumber(address) {
  return address.split('.').reduce((total, part) => total * 256 + Number(part), 0);
}

function rankLanCandidates(candidates) {
  const best = new Map();
  for (const { name, address, prefixLen } of candidates) {
    const rank = addressRank(name, address, prefixLen);
    const current = best.get(address);
    if (current === undefined || rank < current) best.set(address, rank);
  }
  return [...best.keys()]
    .sort((a, b) => {
      const rankA = best.get(a);
      const rankB = best.get(b);
      return rankA !== rankB ? rankA - rankB : ipv4ToNumber(a) - ipv4ToNumber(b);
    });
}

export { rankLanCandidates, isPrivateIPv4, isTailscaleIPv4, isVirtualInterface };

function getLanAddresses() {
  const candidates = [];
  for (const [name, entries] of Object.entries(os.networkInterfaces())) {
    for (const info of entries || []) {
      if (info.family !== 'IPv4' || info.internal) continue;
      if (info.address.startsWith('169.254.')) continue;
      candidates.push({ name, address: info.address, prefixLen: info.cidr ? Number(info.cidr.split('/')[1]) : 24 });
    }
  }
  return rankLanCandidates(candidates);
}

function getLanUrls(port) {
  return getLanAddresses().map((address) => `http://${address}:${port}`);
}

function requestAddress(req) {
  return req.socket?.remoteAddress || req.ip || 'unknown';
}

export async function createHouseDropServer(overrides = {}) {
  const config = readConfig(overrides);
  const store = new RoomStore({
    dataDir: config.dataDir,
    maxStorageBytes: config.maxStorageBytes,
    maxFileBytes: config.maxFileBytes,
    maxTextBytes: config.maxTextBytes,
    maxTexts: config.maxTexts,
    autoDeleteMinutes: config.autoDeleteMinutes,
    autoDeleteMs: config.autoDeleteMs,
    pin: config.pin,
    sessionSecret: config.sessionSecret,
    undoWindowMs: config.undoWindowMs,
  });
  await store.init();

  const app = express();
  app.disable('x-powered-by');

  let server = null;
  const extraServers = [];
  let actualPort = config.port;
  const sseClients = new Set();
  const loginAttempts = new Map();
  const uploadAttempts = new Map();
  const textAttempts = new Map();
  let expiryTimer = null;
  const startedAt = Date.now();

  const getPort = () => server?.address()?.port ?? actualPort;

  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
    res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    next();
  });

  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  const jsonParsers = new Map();
  app.use((req, res, next) => {
    const limit = Math.max(64 * 1024, store.maxTextBytes * 6 + 4096);
    let parser = jsonParsers.get(limit);
    if (!parser) {
      if (jsonParsers.size >= 8) jsonParsers.clear();
      parser = express.json({ limit });
      jsonParsers.set(limit, parser);
    }
    parser(req, res, next);
  });

  function authFromRequest(req) {
    if (isHostRequest(req)) {
      return { role: 'host', via: 'loopback', label: 'Host', deviceId: 'host' };
    }
    const cookie = parseCookies(req.headers.cookie || '').hd_session;
    const payload = verifySession(store.secret, cookie);
    if (payload) {
      return {
        role: 'guest',
        via: 'session',
        payload,
        label: sanitizeDeviceName(payload.dev),
        deviceId: typeof payload.did === 'string' && payload.did ? payload.did.slice(0, 64) : String(payload.jti || 'guest'),
      };
    }
    return null;
  }

  function requireAuth(req, res, next) {
    req.auth = authFromRequest(req);
    if (!req.auth) {
      return sendError(res, 401, 'AUTH_REQUIRED', 'Join the house drop first.');
    }
    next();
  }

  function requireMutation(req, res, next) {
    if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
    if (req.headers['x-housedrop'] !== '1') {
      return sendError(res, 403, 'CSRF_HEADER', 'Missing HouseDrop request header.');
    }
    if (req.headers['sec-fetch-site'] === 'cross-site') {
      return sendError(res, 403, 'BAD_ORIGIN', 'Cross-origin requests are blocked.');
    }
    const origin = req.headers.origin;
    if (origin) {
      let originHost = '';
      try {
        originHost = new URL(String(origin)).host;
      } catch {
        return sendError(res, 403, 'BAD_ORIGIN', 'Cross-origin requests are blocked.');
      }
      if (originHost !== req.headers.host) {
        return sendError(res, 403, 'BAD_ORIGIN', 'Cross-origin requests are blocked.');
      }
    }
    next();
  }

  app.use('/api', requireMutation);

  function getPresence() {
    const devices = new Map();
    for (const client of sseClients) {
      const device = client.hdDevice;
      if (!device) continue;
      if (!devices.has(device.id)) {
        devices.set(device.id, { id: device.id, label: device.label, role: device.role });
      }
    }
    return [...devices.values()].sort((a, b) => {
      if (a.role === b.role) return a.label.localeCompare(b.label);
      return a.role === 'host' ? -1 : 1;
    });
  }

  function roleLimits() {
    const settings = store.settingsSnapshot();
    return {
      maxFileBytes: settings.maxFileBytes,
      maxStorageBytes: settings.maxStorageBytes,
      maxTextBytes: settings.maxTextBytes,
      maxTexts: settings.maxTexts,
    };
  }

  function broadcast(payload) {
    const line = `data: ${JSON.stringify(payload)}\n\n`;
    for (const client of [...sseClients]) {
      if (client.writableEnded || client.destroyed) {
        sseClients.delete(client);
        continue;
      }
      try {
        client.write(line);
      } catch {
        sseClients.delete(client);
      }
    }
  }

  async function sweepExpired(now = Date.now()) {
    const removed = await store.purgeExpired(now);
    if (!removed.files.length && !removed.texts.length) return removed;
    const storage = store.storage();
    for (const file of removed.files) {
      broadcast({ type: 'file-removed', id: file.id, name: file.name, storage, expired: true });
    }
    for (const note of removed.texts) {
      broadcast({ type: 'text-removed', id: note.id, name: note.name, expired: true });
    }
    return removed;
  }

  function checkLoginLimit(ip) {
    const now = Date.now();
    const current = loginAttempts.get(ip);
    if (!current || now > current.resetAt) {
      loginAttempts.set(ip, { count: 0, resetAt: now + config.loginWindowMs });
      return true;
    }
    return current.count < config.loginLimit;
  }

  function checkUploadLimit(ip) {
    const now = Date.now();
    const current = uploadAttempts.get(ip);
    if (!current || now > current.resetAt) {
      uploadAttempts.set(ip, { count: 1, resetAt: now + config.uploadWindowMs });
      return { allowed: true, retryAfter: 0 };
    }
    current.count += 1;
    if (uploadAttempts.size > 2000) {
      for (const [key, value] of uploadAttempts) {
        if (now > value.resetAt) uploadAttempts.delete(key);
      }
    }
    return {
      allowed: current.count <= config.uploadLimit,
      retryAfter: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  }

  function checkTextLimit(ip) {
    const now = Date.now();
    const current = textAttempts.get(ip);
    if (!current || now > current.resetAt) {
      textAttempts.set(ip, { count: 1, resetAt: now + config.uploadWindowMs });
      return { allowed: true, retryAfter: 0 };
    }
    current.count += 1;
    if (textAttempts.size > 2000) {
      for (const [key, value] of textAttempts) {
        if (now > value.resetAt) textAttempts.delete(key);
      }
    }
    return {
      allowed: current.count <= config.uploadLimit,
      retryAfter: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  }

  function recordFailedLogin(ip) {
    const now = Date.now();
    const current = loginAttempts.get(ip);
    if (!current || now > current.resetAt) {
      loginAttempts.set(ip, { count: 1, resetAt: now + config.loginWindowMs });
    } else {
      current.count += 1;
    }
    if (loginAttempts.size > 2000) {
      for (const [key, value] of loginAttempts) {
        if (now > value.resetAt) loginAttempts.delete(key);
      }
    }
  }

  app.get('/api/health', (req, res) => {
    res.json({
      ok: true,
      name: 'HouseDrop',
      version: VERSION,
      uptimeSeconds: Math.floor((Date.now() - startedAt) / 1000),
    });
  });

  app.post('/api/session', (req, res, next) => {
    try {
      const ip = requestAddress(req);
      if (!checkLoginLimit(ip)) {
        res.setHeader('Retry-After', '60');
        return sendError(res, 429, 'TOO_MANY_TRIES', 'Too many tries. Wait a minute and try again.');
      }
      const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';
      if (!pin || !safeCompare(pin, store.pinValue)) {
        recordFailedLogin(ip);
        return sendError(res, 401, 'BAD_PIN', 'That PIN is not right. Check the host screen and try again.');
      }
      loginAttempts.delete(ip);
      const deviceLabel = sanitizeDeviceName(req.body?.device);
      const token = createSession(store.secret, config.sessionTtlMs, Date.now(), { device: deviceLabel });
      const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
      res.setHeader('Set-Cookie', cookieHeader('hd_session', token, {
        maxAge: Math.floor(config.sessionTtlMs / 1000),
        secure: Boolean(req.socket.encrypted || forwardedProto === 'https'),
      }));
      res.json({ ok: true, deviceLabel });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/session/logout', (req, res) => {
    const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
    res.setHeader('Set-Cookie', cookieHeader('hd_session', '', {
      maxAge: 0,
      secure: Boolean(req.socket.encrypted || forwardedProto === 'https'),
    }));
    res.json({ ok: true });
  });

  app.post('/api/host/rotate-pin', requireAuth, async (req, res, next) => {
    try {
      if (req.auth.role !== 'host') {
        return sendError(res, 403, 'HOST_ONLY', 'Only the host screen can change the PIN.');
      }
      const pin = await store.rotatePin();
      for (const client of [...sseClients]) {
        try {
          client.end();
        } catch {
          // The connection is already closed.
        }
        sseClients.delete(client);
      }
      const port = getPort();
      const lanUrls = getLanUrls(port);
      const base = lanUrls[0] || `http://127.0.0.1:${port}`;
      const joinUrl = `${base}/#pin=${encodeURIComponent(pin)}`;
      const qrDataUrl = await QRCode.toDataURL(joinUrl, {
        margin: 1,
        width: 280,
        errorCorrectionLevel: 'M',
      });
      res.json({ ok: true, pin, joinUrl, qrDataUrl, lanUrls });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/host/settings', requireAuth, (req, res) => {
    if (req.auth.role !== 'host') {
      return sendError(res, 403, 'HOST_ONLY', 'Only the host screen can change settings.');
    }
    res.json({ settings: store.settingsSnapshot(), storage: store.storage() });
  });

  app.post('/api/host/settings', requireAuth, async (req, res, next) => {
    try {
      if (req.auth.role !== 'host') {
        return sendError(res, 403, 'HOST_ONLY', 'Only the host screen can change settings.');
      }
      const settings = await store.updateSettings(req.body && typeof req.body === 'object' ? req.body : {});
      broadcast({ type: 'settings-changed', settings, storage: store.storage(), limits: roleLimits() });
      res.json({ ok: true, settings, storage: store.storage(), limits: roleLimits() });
    } catch (error) {
      if (error instanceof RoomError) {
        const status = error.code === 'STORAGE_IN_USE' ? 409 : 400;
        return sendError(res, status, error.code, error.message);
      }
      next(error);
    }
  });

  app.get('/api/room', async (req, res, next) => {
    try {
      const auth = authFromRequest(req);
      const isHost = auth?.role === 'host';
      const storage = store.storage();
      if (!auth) {
        return res.json({
          authenticated: false,
          host: false,
          needsPin: true,
          limits: roleLimits(),
          settings: store.settingsSnapshot(),
        });
      }
      const payload = {
        authenticated: true,
        host: isHost,
        needsPin: false,
        role: auth.role,
        deviceLabel: auth.label,
        devices: getPresence(),
        storage,
        online: sseClients.size,
        limits: roleLimits(),
        settings: store.settingsSnapshot(),
      };
      if (isHost) {
        const port = getPort();
        const lanUrls = getLanUrls(port);
        const base = lanUrls[0] || `http://127.0.0.1:${port}`;
        const pin = store.pinValue;
        const joinUrl = `${base}/#pin=${encodeURIComponent(pin)}`;
        const qrDataUrl = await QRCode.toDataURL(joinUrl, {
          margin: 1,
          width: 280,
          errorCorrectionLevel: 'M',
        });
        payload.pin = pin;
        payload.joinUrl = joinUrl;
        payload.lanUrls = lanUrls;
        payload.qrDataUrl = qrDataUrl;
      }
      res.json(payload);
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/texts', requireAuth, (req, res) => {
    res.json({
      texts: store.listTexts().map(publicText),
      limits: { maxTextBytes: store.maxTextBytes, maxTexts: store.maxTexts },
    });
  });

  app.post('/api/texts', requireAuth, async (req, res, next) => {
    try {
      const shareGate = checkTextLimit(requestAddress(req));
      if (!shareGate.allowed) {
        res.setHeader('Retry-After', String(shareGate.retryAfter));
        return sendError(res, 429, 'TOO_MANY_SHARES', 'Too many shares from this device. Wait a minute and try again.');
      }
      const rawText = req.body?.text;
      if (typeof rawText !== 'string' || !rawText.trim()) {
        return sendError(res, 400, 'TEXT_REQUIRED', 'Write or paste some text to share.');
      }
      const bytes = Buffer.byteLength(rawText, 'utf8');
      if (bytes > store.maxTextBytes) {
        return sendError(res, 413, 'TEXT_TOO_LONG', `That text is over the ${formatTextLimit(store.maxTextBytes)} limit.`);
      }
      const name = sanitizeTextName(req.body?.name);
      const note = await store.addText({
        id: crypto.randomUUID(),
        name,
        text: rawText,
        createdAt: new Date().toISOString(),
        author: req.auth.label || 'Guest device',
        expiresAt: store.expiresAt(),
      });
      const payload = publicText(note);
      broadcast({ type: 'text-added', text: payload });
      res.status(201).json({ text: payload, limits: { maxTextBytes: store.maxTextBytes, maxTexts: store.maxTexts } });
    } catch (error) {
      if (error instanceof RoomError) {
        const status = error.code === 'TEXT_TOO_LONG' ? 413 : error.code === 'TEXT_LIMIT' ? 409 : 400;
        return sendError(res, status, error.code, error.message);
      }
      next(error);
    }
  });

  app.delete('/api/texts/:id', requireAuth, async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const note = store.getText(id);
      if (!note) return sendError(res, 404, 'NOT_FOUND', 'That text is already gone.');
      await store.removeText(id);
      broadcast({ type: 'text-removed', id, name: note.name });
      res.json({ ok: true });
    } catch (error) {
      if (error instanceof RoomError) {
        return sendError(res, error.code === 'NOT_FOUND' ? 404 : 400, error.code, error.message);
      }
      next(error);
    }
  });

  app.get('/api/files', requireAuth, (req, res) => {
    res.json({ files: store.list().map(publicFile), storage: store.storage() });
  });

  app.post('/api/files', requireAuth, async (req, res, next) => {
    const uploadGate = checkUploadLimit(requestAddress(req));
    if (!uploadGate.allowed) {
      res.setHeader('Retry-After', String(uploadGate.retryAfter));
      return sendError(res, 429, 'TOO_MANY_UPLOADS', 'Too many uploads from this device. Wait a minute and try again.');
    }
    const id = crypto.randomUUID();
    const tmpPath = store.tmpPath(id);
    const finalPath = store.filePath(id);
    let reserved = 0;
    let bytes = 0;
    let renamed = false;

    try {
      const contentType = String(req.headers['content-type'] || '').toLowerCase();
      if (contentType && !contentType.startsWith('application/octet-stream')) {
        return sendError(res, 415, 'BAD_CONTENT_TYPE', 'Upload with the file bytes as the request body.');
      }
      const rawName = req.headers['x-file-name'];
      if (typeof rawName !== 'string' || rawName.length === 0 || rawName.length > 2048) {
        return sendError(res, 400, 'BAD_FILENAME', 'A file name is required.');
      }
      let decodedName = '';
      try {
        decodedName = decodeURIComponent(rawName);
      } catch {
        return sendError(res, 400, 'BAD_FILENAME', 'That file name could not be read.');
      }
      const name = sanitizeFilename(decodedName);
      const mime = sanitizeMime(req.headers['x-file-type']);
      const maxFileBytes = store.storage().maxFileBytes;
      const declaredLength = Number(req.headers['content-length']);
      if (Number.isFinite(declaredLength) && declaredLength > maxFileBytes) {
        return sendError(res, 413, 'FILE_TOO_LARGE', 'That file is bigger than the per-file limit.');
      }
      if (Number.isFinite(declaredLength) && declaredLength > store.availableBytes()) {
        return sendError(res, 413, 'STORAGE_FULL', 'The house drop does not have enough room for that file.');
      }

      const writeStream = fs.createWriteStream(tmpPath, { flags: 'wx', mode: 0o600 });
      const limiter = new Transform({
        transform(chunk, _encoding, callback) {
          try {
            if (bytes + chunk.length > maxFileBytes) {
              throw new HttpError(413, 'FILE_TOO_LARGE', 'That file is bigger than the per-file limit.');
            }
            store.reserve(chunk.length);
            reserved += chunk.length;
            bytes += chunk.length;
            callback(null, chunk);
          } catch (error) {
            callback(error);
          }
        },
      });

      try {
        await pipeline(req, limiter, writeStream);
      } catch (error) {
        if (reserved > 0) {
          try {
            store.cancel(reserved);
          } catch {
            // The quota error already explains the failed upload.
          }
          reserved = 0;
        }
        await fsp.rm(tmpPath, { force: true }).catch(() => {});
        if (error instanceof HttpError) return sendError(res, error.status, error.code, error.message);
        if (error instanceof RoomError) {
          const status = error.code === 'STORAGE_FULL' ? 413 : 400;
          return sendError(res, status, error.code, error.message);
        }
        if (error.code === 'ECONNRESET' || error.code === 'ERR_STREAM_PREMATURE_CLOSE') {
          return sendError(res, 400, 'UPLOAD_INTERRUPTED', 'The upload was interrupted. Try again.');
        }
        return next(error);
      }

      await fsp.rename(tmpPath, finalPath);
      renamed = true;
      const file = {
        id,
        name,
        size: bytes,
        mime,
        uploadedAt: new Date().toISOString(),
        uploader: req.auth.label || 'Guest device',
        expiresAt: store.expiresAt(),
      };
      await store.commit(file);
      reserved = 0;
      const payload = publicFile(file);
      broadcast({ type: 'file-added', file: payload, storage: store.storage() });
      return res.status(201).json({ file: payload, storage: store.storage() });
    } catch (error) {
      if (reserved > 0) {
        try {
          store.cancel(reserved);
        } catch {
          // Ignore cleanup errors; the upload failed.
        }
        reserved = 0;
      }
      await fsp.rm(tmpPath, { force: true }).catch(() => {});
      if (renamed) await fsp.rm(finalPath, { force: true }).catch(() => {});
      if (res.headersSent || res.writableEnded) return;
      if (error instanceof HttpError) return sendError(res, error.status, error.code, error.message);
      if (error instanceof RoomError) {
        const status = error.code === 'STORAGE_FULL' ? 413 : error.code === 'NOT_FOUND' ? 404 : 400;
        return sendError(res, status, error.code, error.message);
      }
      return next(error);
    }
  });

  app.delete('/api/files/:id', requireAuth, async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const file = store.getFile(id);
      if (!file) return sendError(res, 404, 'NOT_FOUND', 'That file is already gone.');
      await store.remove(id);
      const storage = store.storage();
      broadcast({ type: 'file-removed', id, name: file.name, storage });
      res.json({ ok: true, storage, undoWindowMs: config.undoWindowMs });
    } catch (error) {
      next(error);
    }
  });

  app.post('/api/files/:id/restore', requireAuth, async (req, res, next) => {
    try {
      const id = String(req.params.id);
      const file = await store.restore(id);
      const payload = publicFile(file);
      const storage = store.storage();
      broadcast({ type: 'file-added', file: payload, storage });
      res.json({ file: payload, storage });
    } catch (error) {
      if (error instanceof RoomError) {
        const status = error.code === 'STORAGE_FULL' ? 413 : 404;
        return sendError(res, status, error.code, error.message);
      }
      next(error);
    }
  });

  app.get('/api/files/:id/download', requireAuth, async (req, res, next) => {
    try {
      const file = store.getFile(String(req.params.id));
      if (!file) return sendError(res, 404, 'NOT_FOUND', 'That file is not on the board.');
      const filePath = store.filePath(file.id);
      let stat;
      try {
        stat = await fsp.stat(filePath);
      } catch {
        return sendError(res, 404, 'NOT_FOUND', 'That file is missing from the board.');
      }
      await streamStoredFile(req, res, filePath, stat, file, {
        contentType: 'application/octet-stream',
        disposition: 'attachment',
      });
    } catch (error) {
      next(error);
    }
  });

  app.get('/api/files/:id/preview', requireAuth, async (req, res, next) => {
    try {
      const file = store.getFile(String(req.params.id));
      if (!file) return sendError(res, 404, 'NOT_FOUND', 'That file is not on the board.');
      const info = previewInfo(file.name);
      if (!info) return sendError(res, 415, 'PREVIEW_UNSUPPORTED', 'No preview for this file type.');
      const filePath = store.filePath(file.id);
      if (info.kind === 'image') {
        let stat;
        try {
          stat = await fsp.stat(filePath);
        } catch {
          return sendError(res, 404, 'NOT_FOUND', 'That file is missing from the board.');
        }
        await streamStoredFile(req, res, filePath, stat, file, {
          contentType: info.contentType,
          disposition: 'inline',
        });
        return;
      }
      const handle = await fsp.open(filePath, 'r');
      try {
        const length = Math.min(file.size, config.previewTextBytes);
        const buffer = Buffer.alloc(length);
        const { bytesRead } = await handle.read(buffer, 0, length, 0);
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Content-Disposition', contentDisposition(file.name, 'inline'));
        res.setHeader('Cache-Control', 'no-store');
        if (file.size > bytesRead) res.setHeader('X-Preview-Truncated', '1');
        res.send(buffer.subarray(0, bytesRead).toString('utf8'));
      } finally {
        await handle.close();
      }
    } catch (error) {
      if (error.code === 'ENOENT') return sendError(res, 404, 'NOT_FOUND', 'That file is missing from the board.');
      next(error);
    }
  });

  app.get('/api/events', requireAuth, (req, res) => {
    if (sseClients.size >= config.maxSseClients) {
      return sendError(res, 503, 'TOO_MANY_LIVE_SCREENS', 'Too many live screens are connected. Close one and try again.');
    }
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();
    res.hdDevice = { id: req.auth.deviceId, label: req.auth.label || 'Guest device', role: req.auth.role };
    sseClients.add(res);
    res.write(`data: ${JSON.stringify({
      type: 'hello',
      online: sseClients.size,
      devices: getPresence(),
      settings: store.settingsSnapshot(),
      limits: roleLimits(),
      storage: store.storage(),
    })}\n\n`);
    broadcast({ type: 'presence', online: sseClients.size, devices: getPresence() });
    const heartbeat = setInterval(() => {
      try {
        res.write(': ping\n\n');
      } catch {
        // The close handler cleans up.
      }
    }, 20000);
    const cleanup = () => {
      clearInterval(heartbeat);
      if (!sseClients.has(res)) return;
      sseClients.delete(res);
      broadcast({ type: 'presence', online: sseClients.size, devices: getPresence() });
    };
    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
  });

  app.use('/api', (req, res) => {
    sendError(res, 404, 'NOT_FOUND', 'API route not found.');
  });

  let hasDist = false;
  try {
    await fsp.access(path.join(config.distDir, 'index.html'));
    hasDist = true;
  } catch {
    hasDist = false;
  }

  if (hasDist) {
    app.use(express.static(config.distDir, {
      index: false,
      setHeaders: (res, filePath) => {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    }));
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(config.distDir, 'index.html'));
    });
  } else {
    app.use((req, res, next) => {
      if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
      res.status(503).type('text/plain').send('HouseDrop is not built yet. Run: npm run build');
    });
  }

  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error);
    if (error?.type === 'entity.too.large') {
      return sendError(res, 413, 'TOO_LARGE', 'That request is too large.');
    }
    if (error instanceof SyntaxError && error.status === 400) {
      return sendError(res, 400, 'BAD_REQUEST', 'That request was not valid JSON.');
    }
    if (error instanceof HttpError) {
      return sendError(res, error.status, error.code, error.message);
    }
    if (error instanceof RoomError) {
      const status = error.code === 'STORAGE_FULL' ? 413 : error.code === 'NOT_FOUND' ? 404 : 400;
      return sendError(res, status, error.code, error.message);
    }
    console.error('[housedrop] unhandled error:', error?.message || error);
    return sendError(res, 500, 'INTERNAL', 'Something went wrong on the server.');
  });

  function makeServer() {
    const next = http.createServer(app);
    next.requestTimeout = config.requestTimeoutMs;
    next.headersTimeout = Math.min(65 * 1000, config.requestTimeoutMs);
    return next;
  }

  function listenOn(target, port, host) {
    return new Promise((resolve, reject) => {
      const onError = (error) => reject(error);
      target.once('error', onError);
      target.listen(port, host, () => {
        target.off('error', onError);
        resolve();
      });
    });
  }

  server = makeServer();

  async function start() {
    if (server.listening) {
      return { port: getPort(), host: config.host, lanUrls: getLanUrls(getPort()) };
    }
    await sweepExpired();
    if (!expiryTimer) {
      expiryTimer = setInterval(() => {
        sweepExpired().catch((error) => console.error('[housedrop] expiry sweep failed:', error?.message || error));
      }, 15000);
      expiryTimer.unref?.();
    }
    if (config.host === '0.0.0.0' || config.host === 'auto') {
      await listenOn(server, config.port, '127.0.0.1');
      actualPort = getPort();
      try {
        for (const address of getLanAddresses()) {
          const extra = makeServer();
          await listenOn(extra, actualPort, address);
          extraServers.push(extra);
        }
      } catch (error) {
        for (const extra of extraServers.splice(0)) {
          await new Promise((resolve) => extra.close(() => resolve()));
        }
        await new Promise((resolve) => server.close(() => resolve()));
        throw error;
      }
    } else {
      await listenOn(server, config.port, config.host);
      actualPort = getPort();
    }
    return { port: actualPort, host: config.host, lanUrls: getLanUrls(actualPort) };
  }

  async function close() {
    clearInterval(expiryTimer);
    expiryTimer = null;
    store.close();
    for (const client of sseClients) {
      try {
        client.end();
      } catch {
        // Already closed.
      }
    }
    sseClients.clear();
    const listeners = [server, ...extraServers.splice(0)].filter((item) => item.listening);
    if (!listeners.length) return;
    await Promise.all(listeners.map((item) => new Promise((resolve) => {
      item.close(() => resolve());
      item.closeAllConnections?.();
    })));
  }

  return {
    app,
    server,
    store,
    config,
    start,
    close,
    sweepExpired,
    get port() {
      return actualPort;
    },
    get reservedBytes() {
      return store.reservedBytes;
    },
    get usedBytes() {
      return usedBytes(store.room);
    },
  };
}
