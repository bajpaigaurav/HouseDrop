import path from 'node:path';

export const VERSION = '0.1.0';

function positiveInt(value, name) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number <= 0) {
    throw new Error(`${name} must be a positive whole number.`);
  }
  return number;
}

function nonNegativeInt(value, name) {
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 0) {
    throw new Error(`${name} must be a whole number of 0 or more.`);
  }
  return number;
}

export function readConfig(overrides = {}) {
  const env = process.env;
  const maxFileMB = overrides.maxFileMB ?? env.MAX_FILE_MB ?? 1024;
  const maxStorageMB = overrides.maxStorageMB ?? env.MAX_STORAGE_MB ?? 10240;
  const maxFileBytes = overrides.maxFileBytes ?? positiveInt(Number(maxFileMB) * 1024 * 1024, 'MAX_FILE_MB');
  const maxStorageBytes = overrides.maxStorageBytes ?? positiveInt(Number(maxStorageMB) * 1024 * 1024, 'MAX_STORAGE_MB');
  const port = overrides.port ?? Number(env.PORT ?? 3000);
  if (!Number.isSafeInteger(port) || port < 0 || port > 65535) {
    throw new Error('PORT must be a whole number from 0 to 65535.');
  }
  const host = overrides.host ?? env.HOST ?? '0.0.0.0';
  const dataDir = path.resolve(overrides.dataDir ?? env.DATA_DIR ?? 'data');
  const distDir = path.resolve(overrides.distDir ?? env.DIST_DIR ?? 'dist');
  const pin = overrides.pin ?? env.HOUSEDROP_PIN ?? null;
  if (pin !== null && (typeof pin !== 'string' || !/^\d{4,12}$/.test(pin))) {
    throw new Error('HOUSEDROP_PIN must be 4 to 12 digits.');
  }
  const sessionSecret = overrides.sessionSecret ?? env.SESSION_SECRET ?? null;
  if (sessionSecret !== null && (typeof sessionSecret !== 'string' || sessionSecret.length < 32)) {
    throw new Error('SESSION_SECRET must be at least 32 characters.');
  }
  const sessionTtlHours = overrides.sessionTtlHours ?? positiveInt(env.SESSION_TTL_HOURS ?? 24, 'SESSION_TTL_HOURS');
  const sessionTtlMs = overrides.sessionTtlMs ?? sessionTtlHours * 60 * 60 * 1000;
  const maxSseClients = overrides.maxSseClients ?? positiveInt(env.MAX_SSE_CLIENTS ?? 64, 'MAX_SSE_CLIENTS');
  const uploadLimit = overrides.uploadLimit ?? positiveInt(env.UPLOAD_LIMIT ?? 30, 'UPLOAD_LIMIT');
  const uploadWindowMs = overrides.uploadWindowMs ?? 60 * 1000;
  const undoWindowMs = overrides.undoWindowMs ?? 8000;
  const maxTextBytes = overrides.maxTextBytes ?? positiveInt(env.MAX_TEXT_BYTES ?? 8192, 'MAX_TEXT_BYTES');
  const maxTexts = overrides.maxTexts ?? positiveInt(env.MAX_TEXTS ?? 100, 'MAX_TEXTS');
  const autoDeleteMinutes = overrides.autoDeleteMinutes ?? nonNegativeInt(env.AUTO_DELETE_MINUTES ?? 0, 'AUTO_DELETE_MINUTES');
  if (autoDeleteMinutes > 525600) throw new Error('AUTO_DELETE_MINUTES must be 525600 or less.');
  const autoDeleteMs = overrides.autoDeleteMs ?? null;
  const previewTextBytes = overrides.previewTextBytes ?? 128 * 1024;
  const requestTimeoutMs = overrides.requestTimeoutMs ?? 30 * 60 * 1000;
  return {
    port,
    host,
    dataDir,
    distDir,
    maxFileBytes,
    maxStorageBytes,
    pin,
    sessionSecret,
    sessionTtlMs,
    maxSseClients,
    uploadLimit,
    uploadWindowMs,
    undoWindowMs,
    maxTextBytes,
    maxTexts,
    autoDeleteMinutes,
    autoDeleteMs,
    previewTextBytes,
    requestTimeoutMs,
    loginLimit: overrides.loginLimit ?? 10,
    loginWindowMs: overrides.loginWindowMs ?? 5 * 60 * 1000,
  };
}
