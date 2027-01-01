import crypto from 'node:crypto';

const DEFAULT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export function safeCompare(a, b) {
  const left = crypto.createHash('sha256').update(String(a)).digest();
  const right = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(left, right);
}

export function generatePin() {
  return crypto.randomInt(0, 1_000_000).toString().padStart(6, '0');
}

export function sanitizeDeviceName(input) {
  const raw = typeof input === 'string' ? input : '';
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f<>:"|?*\\/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned ? cleaned.slice(0, 40) : 'Guest device';
}

export function createSession(secret, ttlMs = DEFAULT_TTL_MS, now = Date.now(), options = {}) {
  const device = sanitizeDeviceName(options.device);
  const deviceId = typeof options.deviceId === 'string' && options.deviceId
    ? options.deviceId.slice(0, 64)
    : crypto.randomUUID();
  const payload = { exp: now + ttlMs, iat: now, jti: crypto.randomUUID(), did: deviceId, dev: device };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

export function verifySession(secret, token, now = Date.now()) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encoded, signature] = parts;
  if (!encoded || !signature) return null;
  const expected = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  const actualBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (actualBuffer.length !== expectedBuffer.length) return null;
  if (!crypto.timingSafeEqual(actualBuffer, expectedBuffer)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
    if (typeof payload.exp !== 'number' || payload.exp <= now) return null;
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(header = '') {
  const out = {};
  for (const part of String(header).split(';')) {
    const index = part.indexOf('=');
    if (index <= 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    out[key] = decodeURIComponent(value);
  }
  return out;
}

export function cookieHeader(name, value, { maxAge, secure = false } = {}) {
  const parts = [`${name}=${encodeURIComponent(value)}`, 'HttpOnly', 'SameSite=Lax', 'Path=/'];
  if (typeof maxAge === 'number') parts.push(`Max-Age=${Math.max(0, Math.floor(maxAge))}`);
  if (secure) parts.push('Secure');
  return parts.join('; ');
}

function normalizedAddress(req) {
  return String(req.socket?.remoteAddress || '').toLowerCase();
}

export function isLoopback(req) {
  const address = normalizedAddress(req);
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1';
}

function localHostname(hostHeader = '') {
  const host = String(hostHeader).toLowerCase();
  if (host.startsWith('[')) {
    const end = host.indexOf(']');
    return end > 0 ? host.slice(1, end) : '';
  }
  return host.split(':')[0];
}

export function isHostRequest(req) {
  if (!isLoopback(req)) return false;
  const hostname = localHostname(req.headers.host || '');
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

export function sanitizeFilename(input) {
  let name = typeof input === 'string' ? input : '';
  name = name.replace(/\\/g, '/').split('/').pop() || '';
  name = name.replace(/[\u0000-\u001f\u007f<>:"|?*]/g, '_').replace(/\s+/g, ' ').trim();
  if (!name || /^\.+$/.test(name)) name = 'file';
  const extMatch = name.match(/(\.[A-Za-z0-9]{1,10})$/);
  const ext = extMatch ? extMatch[1] : '';
  const max = 180;
  if (name.length > max) name = name.slice(0, max - ext.length) + ext;
  return name;
}

export function sanitizeTextName(input) {
  const name = typeof input === 'string' ? input : '';
  const cleaned = name
    .replace(/[\u0000-\u001f\u007f<>:"|?*\\/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned ? cleaned.slice(0, 80) : 'Shared text';
}

export function sanitizeMime(input) {
  const raw = typeof input === 'string' ? input.split(';')[0].trim().toLowerCase() : '';
  if (/^[a-z0-9][a-z0-9.+-]*\/[a-z0-9][a-z0-9.+-]*$/.test(raw)) return raw;
  return 'application/octet-stream';
}

const IMAGE_PREVIEWS = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.avif': 'image/avif',
};

const TEXT_PREVIEWS = new Set([
  '.txt', '.md', '.markdown', '.json', '.csv', '.tsv', '.log', '.yml', '.yaml',
  '.xml', '.ini', '.conf', '.js', '.mjs', '.ts', '.tsx', '.jsx', '.css', '.html',
  '.htm', '.sh', '.env', '.toml',
]);

export function previewInfo(name) {
  const lower = String(name || '').toLowerCase();
  const dot = lower.lastIndexOf('.');
  const ext = dot >= 0 ? lower.slice(dot) : '';
  if (IMAGE_PREVIEWS[ext]) return { kind: 'image', contentType: IMAGE_PREVIEWS[ext] };
  if (TEXT_PREVIEWS.has(ext)) return { kind: 'text', contentType: 'text/plain; charset=utf-8' };
  return null;
}

export function contentDisposition(filename, type = 'attachment') {
  const safe = sanitizeFilename(filename);
  const ascii = safe.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const encoded = encodeURIComponent(safe).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);
  return `${type}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
