import process from 'node:process';
import { createHouseDropServer } from './app.js';
import { VERSION } from './config.js';

try {
  if (typeof process.loadEnvFile === 'function') {
    process.loadEnvFile('.env');
  }
} catch (error) {
  if (error.code !== 'ENOENT') {
    console.error(`Could not read .env: ${error.message}`);
  }
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${value >= 10 || unit === 0 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

const houseDrop = await createHouseDropServer();
let started;
try {
  started = await houseDrop.start();
} catch (error) {
  console.error(`HouseDrop could not start on port ${houseDrop.config.port}: ${error.message}`);
  process.exit(1);
}

const localUrl = `http://127.0.0.1:${started.port}`;
const pin = houseDrop.store.pinValue;
console.log('');
console.log(`HouseDrop ${VERSION} is on the house Wi-Fi.`);
console.log(`  Local:   ${localUrl}`);
for (const url of started.lanUrls) console.log(`  Wi-Fi:   ${url}`);
console.log(`  PIN:     ${pin}`);
console.log(`  Invite:  ${started.lanUrls[0] ? `${started.lanUrls[0]}/#pin=${encodeURIComponent(pin)}` : `${localUrl}/#pin=${encodeURIComponent(pin)}`}`);
const settings = houseDrop.store.settingsSnapshot();
console.log(`  Data:    ${houseDrop.config.dataDir}`);
console.log(`  Limits:  ${formatBytes(settings.maxFileBytes)} per file, ${formatBytes(settings.maxStorageBytes)} total, ${formatBytes(settings.maxTextBytes)} per text`);
console.log(`  Expiry:  ${settings.autoDeleteMinutes > 0 ? `${settings.autoDeleteMinutes} min auto-delete` : 'never (host can change)'}`);
console.log('');
console.log('Open the local URL on this machine for the invite QR and board.');
console.log('Press Ctrl+C to stop.');
console.log('');

async function shutdown() {
  await houseDrop.close();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
