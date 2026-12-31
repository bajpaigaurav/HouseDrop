import {
  cookieHeader,
  createSession,
  generatePin,
  safeCompare,
  verifySession,
} from '../server/auth.js';

const results = [];
function check(name, fn) {
  try {
    fn();
    results.push({ name, ok: true });
  } catch (error) {
    results.push({ name, ok: false, message: error instanceof Error ? error.message : String(error) });
  }
}
function equal(actual, expected, message) {
  if (!Object.is(actual, expected)) throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
}
function truthy(value, message) {
  if (!value) throw new Error(message);
}

const secret = 'session-check-secret-0123456789abcdef0123456789abcdef';
const now = 1_800_000_000_000;
const ttl = 60_000;
const token = createSession(secret, ttl, now);

check('session-token-valid', () => {
  const payload = verifySession(secret, token, now + 1000);
  truthy(payload, 'a freshly signed token must verify');
  equal(payload.exp, now + ttl, 'exp must be the issued time plus the TTL');
  truthy(typeof payload.jti === 'string' && payload.jti.length > 0, 'a token must carry a non-empty jti');
  equal(token.split('.').length, 2, 'a token must have a payload and a signature');
});

check('session-token-expires-at-exp', () => {
  truthy(verifySession(secret, token, now + ttl - 1), 'a token must verify one millisecond before expiry');
  equal(verifySession(secret, token, now + ttl), null, 'a token at exactly exp must be refused');
  equal(verifySession(secret, token, now + ttl + 1), null, 'an expired token must be refused');
});

check('tampered-token-rejected', () => {
  const last = token.at(-1) === 'a' ? 'b' : 'a';
  equal(verifySession(secret, `${token.slice(0, -1)}${last}`, now + 1000), null, 'a modified signature must be refused');
  const encoded = token.split('.')[0];
  const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8'));
  payload.exp = now + 999_999_999;
  const forgedEncoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const forged = `${forgedEncoded}.${token.split('.')[1]}`;
  equal(verifySession(secret, forged, now + 1000), null, 'a modified payload must be refused');
});

check('wrong-secret-rejected', () => {
  equal(verifySession('another-secret-0123456789abcdef0123456789abcdef', token, now + 1000), null, 'a token signed with another secret must be refused');
});

check('malformed-token-rejected', () => {
  for (const bad of ['', 'no-dot', 'a.b.c', '.', 'abc.', '.abc', null, undefined, 42]) {
    equal(verifySession(secret, bad, now + 1000), null, `malformed token ${JSON.stringify(bad)} must be refused`);
  }
});

check('pin-compare-constant-shape', () => {
  equal(safeCompare('615910', '615910'), true, 'the correct PIN must compare equal');
  equal(safeCompare('615910', '615911'), false, 'a wrong PIN must compare unequal');
  equal(safeCompare('PIN', 'PIN'), true, 'equal strings compare equal');
  equal(safeCompare('PIN', 'pin'), false, 'comparison is case sensitive');
});

check('generated-pin-is-six-digits', () => {
  for (let index = 0; index < 100; index += 1) {
    const pin = generatePin();
    truthy(/^\d{6}$/.test(pin), `generated PIN ${pin} must be six digits`);
  }
});

check('session-cookie-flags', () => {
  const header = cookieHeader('hd_session', token, { maxAge: 3600 });
  truthy(header.startsWith('hd_session='), 'cookie must set the session name');
  truthy(header.includes('HttpOnly'), 'cookie must be HttpOnly');
  truthy(header.includes('SameSite=Lax'), 'cookie must be SameSite=Lax');
  truthy(header.includes('Path=/'), 'cookie must cover the site path');
  truthy(header.includes('Max-Age=3600'), 'cookie must carry its max age');
  truthy(!header.includes('Secure'), 'LAN HTTP mode must not force Secure');
  truthy(cookieHeader('hd_session', token, { maxAge: 3600, secure: true }).includes('Secure'), 'HTTPS mode must add Secure');
});

let failed = 0;
console.log('Session token validity: sampled (fixed clock, chosen secrets and malformed cases)');
for (const result of results) {
  if (result.ok) console.log(`PASS ${result.name}`);
  else {
    failed += 1;
    console.log(`FAIL ${result.name}: ${result.message}`);
  }
}
console.log(`${results.length - failed} of ${results.length} checks passed.`);
process.exitCode = failed ? 1 : 0;
