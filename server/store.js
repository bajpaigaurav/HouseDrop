import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { generatePin } from './auth.js';
import {
  RoomError,
  cancelUpload,
  commitUpload,
  createRoom,
  deleteFile as removeFileFromRoom,
  reserveUpload,
  usedBytes,
} from './room-state.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export class RoomStore {
  constructor({ dataDir, maxStorageBytes, maxFileBytes, maxTextBytes = 8192, maxTexts = 100, autoDeleteMinutes = 0, autoDeleteMs = null, pin = null, sessionSecret = null, undoWindowMs = 8000 }) {
    this.dataDir = dataDir;
    this.filesDir = path.join(dataDir, 'files');
    this.tmpDir = path.join(dataDir, 'tmp');
    this.trashDir = path.join(dataDir, 'trash');
    this.statePath = path.join(dataDir, 'state.json');
    this.settingsPath = path.join(dataDir, 'settings.json');
    this.maxStorageBytes = maxStorageBytes;
    this.maxFileBytes = maxFileBytes;
    this.maxTextBytes = maxTextBytes;
    this.maxTexts = maxTexts;
    this.autoDeleteMinutes = autoDeleteMinutes;
    this.autoDeleteMsOverride = autoDeleteMs;
    this.overrides = {};
    this.texts = [];
    this.pinOverride = pin;
    this.secretOverride = sessionSecret;
    this.undoWindowMs = undoWindowMs;
    this.pinValue = null;
    this.secret = null;
    this.trash = new Map();
    this.room = createRoom(maxStorageBytes);
    this.persistQueue = Promise.resolve();
    this.settingsQueue = Promise.resolve();
  }

  async init() {
    await fs.mkdir(this.filesDir, { recursive: true });
    await fs.rm(this.tmpDir, { recursive: true, force: true });
    await fs.mkdir(this.tmpDir, { recursive: true });
    await fs.rm(this.trashDir, { recursive: true, force: true });
    await fs.mkdir(this.trashDir, { recursive: true });
    await this.loadSettings();
    await this.loadState();
  }

  async loadSettings() {
    let settings = null;
    try {
      settings = JSON.parse(await fs.readFile(this.settingsPath, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') {
        const backup = `${this.settingsPath}.corrupt-${Date.now()}`;
        await fs.rename(this.settingsPath, backup).catch(() => {});
      }
    }
    if (!settings || typeof settings !== 'object') settings = {};
    if (typeof settings.pin !== 'string' || !/^\d{4,12}$/.test(settings.pin)) settings.pin = generatePin();
    if (typeof settings.sessionSecret !== 'string' || settings.sessionSecret.length < 32) {
      settings.sessionSecret = crypto.randomBytes(32).toString('hex');
    }
    if (this.pinOverride) {
      if (!/^\d{4,12}$/.test(this.pinOverride)) throw new Error('HOUSEDROP_PIN must be 4 to 12 digits.');
      settings.pin = this.pinOverride;
    }
    if (this.secretOverride) {
      if (this.secretOverride.length < 32) throw new Error('SESSION_SECRET must be at least 32 characters.');
      settings.sessionSecret = this.secretOverride;
    }
    this.pinValue = settings.pin;
    this.secret = settings.sessionSecret;
    const overrides = {};
    if (Number.isSafeInteger(settings.autoDeleteMinutes) && settings.autoDeleteMinutes >= 0 && settings.autoDeleteMinutes <= 525600) {
      this.autoDeleteMinutes = settings.autoDeleteMinutes;
      overrides.autoDeleteMinutes = settings.autoDeleteMinutes;
    }
    for (const key of ['maxFileBytes', 'maxStorageBytes', 'maxTextBytes', 'maxTexts']) {
      if (Number.isSafeInteger(settings[key]) && settings[key] > 0) {
        this[key] = settings[key];
        overrides[key] = settings[key];
      }
    }
    this.overrides = overrides;
    await this.writeSettings();
  }

  async writeSettings() {
    const body = `${JSON.stringify({ pin: this.pinValue, sessionSecret: this.secret, ...this.overrides }, null, 2)}\n`;
    const write = async () => {
      const tmp = `${this.settingsPath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
      await fs.writeFile(tmp, body, { mode: 0o600 });
      await fs.rename(tmp, this.settingsPath);
      await fs.chmod(this.settingsPath, 0o600).catch(() => {});
    };
    const nextWrite = this.settingsQueue.then(write, write);
    this.settingsQueue = nextWrite.catch(() => {});
    return nextWrite;
  }

  async rotatePin() {
    const previousPin = this.pinValue;
    const previousSecret = this.secret;
    const pin = generatePin();
    const secret = crypto.randomBytes(32).toString('hex');
    this.pinValue = pin;
    this.secret = secret;
    try {
      await this.writeSettings();
    } catch (error) {
      this.pinValue = previousPin;
      this.secret = previousSecret;
      throw error;
    }
    return pin;
  }

  async updateSettings(changes = {}) {
    const next = this.settingsSnapshot();
    const overrides = { ...this.overrides };
    const keys = ['autoDeleteMinutes', 'maxFileBytes', 'maxStorageBytes', 'maxTextBytes', 'maxTexts'];
    for (const key of keys) {
      if (changes[key] === undefined) continue;
      const value = changes[key];
      if (!Number.isSafeInteger(value)) throw new RoomError('SETTINGS_INVALID', `${key} must be a whole number.`);
      if (key === 'autoDeleteMinutes') {
        if (value < 0 || value > 525600) throw new RoomError('SETTINGS_INVALID', 'Auto-delete must be between 0 and 525600 minutes.');
      } else if (value <= 0) {
        throw new RoomError('SETTINGS_INVALID', `${key} must be a positive whole number.`);
      }
      next[key] = value;
      overrides[key] = value;
    }
    if (changes.maxStorageBytes !== undefined && next.maxStorageBytes < usedBytes(this.room) + this.room.reservedBytes) {
      throw new RoomError('STORAGE_IN_USE', 'Storage limit cannot be lower than the bytes already in use or reserved.');
    }
    const previous = {
      maxFileBytes: this.maxFileBytes,
      maxStorageBytes: this.maxStorageBytes,
      maxTextBytes: this.maxTextBytes,
      maxTexts: this.maxTexts,
      autoDeleteMinutes: this.autoDeleteMinutes,
      room: this.room,
      overrides: this.overrides,
    };
    this.maxFileBytes = next.maxFileBytes;
    this.maxStorageBytes = next.maxStorageBytes;
    this.maxTextBytes = next.maxTextBytes;
    this.maxTexts = next.maxTexts;
    this.autoDeleteMinutes = next.autoDeleteMinutes;
    this.room = { ...this.room, limitBytes: next.maxStorageBytes };
    this.overrides = overrides;
    try {
      await this.writeSettings();
    } catch (error) {
      this.maxFileBytes = previous.maxFileBytes;
      this.maxStorageBytes = previous.maxStorageBytes;
      this.maxTextBytes = previous.maxTextBytes;
      this.maxTexts = previous.maxTexts;
      this.autoDeleteMinutes = previous.autoDeleteMinutes;
      this.room = previous.room;
      this.overrides = previous.overrides;
      throw error;
    }
    return this.settingsSnapshot();
  }

  settingsSnapshot() {
    return {
      autoDeleteMinutes: this.autoDeleteMinutes,
      maxFileBytes: this.maxFileBytes,
      maxStorageBytes: this.maxStorageBytes,
      maxTextBytes: this.maxTextBytes,
      maxTexts: this.maxTexts,
    };
  }

  expiresAt(now = Date.now()) {
    const span = this.autoDeleteMsOverride ?? (this.autoDeleteMinutes > 0 ? this.autoDeleteMinutes * 60000 : 0);
    return span > 0 ? new Date(now + span).toISOString() : null;
  }

  async loadState() {
    let parsed = null;
    let corrupt = false;
    try {
      parsed = JSON.parse(await fs.readFile(this.statePath, 'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT') {
        corrupt = true;
        const backup = `${this.statePath}.corrupt-${Date.now()}`;
        await fs.rename(this.statePath, backup).catch(() => {});
      }
    }
    const files = [];
    if (!corrupt && parsed && Array.isArray(parsed.files)) {
      const seen = new Set();
      for (const file of parsed.files) {
        if (!file || typeof file.id !== 'string' || !UUID_RE.test(file.id) || seen.has(file.id)) continue;
        if (typeof file.name !== 'string' || !Number.isSafeInteger(file.size) || file.size < 0) continue;
        try {
          const stat = await fs.stat(path.join(this.filesDir, file.id));
          if (!stat.isFile() || stat.size !== file.size) continue;
        } catch {
          continue;
        }
        seen.add(file.id);
        files.push({
          id: file.id,
          name: file.name,
          size: file.size,
          mime: typeof file.mime === 'string' ? file.mime : 'application/octet-stream',
          uploadedAt: typeof file.uploadedAt === 'string' ? file.uploadedAt : new Date().toISOString(),
          uploader: typeof file.uploader === 'string' && file.uploader.trim() ? file.uploader.slice(0, 40) : 'Unknown device',
          expiresAt: typeof file.expiresAt === 'string' && Number.isFinite(Date.parse(file.expiresAt)) ? file.expiresAt : null,
        });
      }
    }
    const texts = [];
    if (!corrupt && parsed && Array.isArray(parsed.texts)) {
      const seenTexts = new Set();
      for (const note of parsed.texts) {
        if (!note || typeof note.id !== 'string' || !UUID_RE.test(note.id) || seenTexts.has(note.id)) continue;
        if (typeof note.text !== 'string' || !note.text.trim()) continue;
        const bytes = Buffer.byteLength(note.text, 'utf8');
        seenTexts.add(note.id);
        texts.push({
          id: note.id,
          name: typeof note.name === 'string' && note.name.trim() ? note.name : 'Shared text',
          text: note.text,
          bytes,
          createdAt: typeof note.createdAt === 'string' ? note.createdAt : new Date().toISOString(),
          author: typeof note.author === 'string' && note.author.trim() ? note.author.slice(0, 40) : 'Unknown device',
          expiresAt: typeof note.expiresAt === 'string' && Number.isFinite(Date.parse(note.expiresAt)) ? note.expiresAt : null,
        });
      }
    }
    this.texts = texts;
    const used = files.reduce((sum, file) => sum + file.size, 0);
    const effectiveLimit = this.maxStorageBytes;
    this.room = { ...createRoom(effectiveLimit), files };
    if (used > effectiveLimit) {
      console.warn('[housedrop] Existing files exceed MAX_STORAGE_MB; new uploads are blocked until space is freed.');
    }
    await this.persist();
  }

  get limitBytes() {
    return this.room.limitBytes;
  }

  get reservedBytes() {
    return this.room.reservedBytes;
  }

  availableBytes() {
    return Math.max(0, this.room.limitBytes - usedBytes(this.room) - this.room.reservedBytes);
  }

  reserve(bytes) {
    this.room = reserveUpload(this.room, bytes);
  }

  cancel(bytes) {
    this.room = cancelUpload(this.room, bytes);
  }

  async commit(file) {
    const previous = this.room;
    this.room = commitUpload(previous, file);
    try {
      await this.persist();
    } catch (error) {
      this.room = previous;
      throw error;
    }
  }

  async remove(id) {
    const file = this.getFile(id);
    if (!file) throw new RoomError('NOT_FOUND', 'That file is not on the board.');
    const source = this.filePath(id);
    const trashed = path.join(this.trashDir, id);
    await fs.rename(source, trashed);
    const previous = this.room;
    this.room = removeFileFromRoom(previous, id);
    try {
      await this.persist();
    } catch (error) {
      this.room = previous;
      await fs.rename(trashed, source).catch(() => {});
      throw error;
    }
    this.scheduleTrash(id, file, trashed);
    return file;
  }

  scheduleTrash(id, file, trashed) {
    const existing = this.trash.get(id);
    if (existing?.timer) clearTimeout(existing.timer);
    const timer = setTimeout(() => {
      this.purgeTrash(id);
    }, this.undoWindowMs);
    timer.unref?.();
    this.trash.set(id, {
      file,
      path: trashed,
      expiresAt: Date.now() + this.undoWindowMs,
      timer,
    });
  }

  purgeTrash(id) {
    const entry = this.trash.get(id);
    if (!entry) return;
    clearTimeout(entry.timer);
    this.trash.delete(id);
    fs.rm(entry.path, { force: true }).catch(() => {});
  }

  async restore(id) {
    const entry = this.trash.get(id);
    if (!entry) throw new RoomError('NOT_FOUND', 'That file is no longer available to restore.');
    if (entry.file.expiresAt && Date.parse(entry.file.expiresAt) <= Date.now()) {
      this.purgeTrash(id);
      throw new RoomError('NOT_FOUND', 'That file has expired.');
    }
    if (Date.now() > entry.expiresAt) {
      this.purgeTrash(id);
      throw new RoomError('NOT_FOUND', 'That file is no longer available to restore.');
    }
    const previous = this.room;
    const nextRoom = commitUpload(reserveUpload(previous, entry.file.size), entry.file);
    const destination = this.filePath(id);
    try {
      await fs.rename(entry.path, destination);
      this.room = nextRoom;
      await this.persist();
    } catch (error) {
      this.room = previous;
      await fs.rename(destination, entry.path).catch(() => {});
      throw error;
    }
    clearTimeout(entry.timer);
    this.trash.delete(id);
    return entry.file;
  }

  async addText({ id, name, text, createdAt, author = 'Unknown device', expiresAt = null }) {
    if (this.texts.length >= this.maxTexts) {
      throw new RoomError('TEXT_LIMIT', `The text board is full (${this.maxTexts} notes). Delete one to share another.`);
    }
    const bytes = Buffer.byteLength(text, 'utf8');
    if (bytes > this.maxTextBytes) {
      throw new RoomError('TEXT_TOO_LONG', 'That text is over the size limit.');
    }
    const note = {
      id,
      name,
      text,
      bytes,
      createdAt,
      author: typeof author === 'string' && author.trim() ? author.slice(0, 40) : 'Unknown device',
      expiresAt: typeof expiresAt === 'string' ? expiresAt : null,
    };
    const previous = this.texts;
    this.texts = [...this.texts, note];
    try {
      await this.persist();
    } catch (error) {
      this.texts = previous;
      throw error;
    }
    return note;
  }

  async removeText(id) {
    const note = this.getText(id);
    if (!note) throw new RoomError('NOT_FOUND', 'That text is already gone.');
    const previous = this.texts;
    this.texts = this.texts.filter((item) => item.id !== id);
    try {
      await this.persist();
    } catch (error) {
      this.texts = previous;
      throw error;
    }
    return note;
  }

  getText(id) {
    if (typeof id !== 'string' || !UUID_RE.test(id)) return null;
    return this.texts.find((note) => note.id === id) || null;
  }

  listTexts() {
    return [...this.texts].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  async purgeExpired(now = Date.now()) {
    for (const [id, entry] of [...this.trash]) {
      if (entry.file?.expiresAt && Date.parse(entry.file.expiresAt) <= now) this.purgeTrash(id);
    }
    const expiredFiles = this.room.files.filter((file) => file.expiresAt && Date.parse(file.expiresAt) <= now);
    const expiredTexts = this.texts.filter((note) => note.expiresAt && Date.parse(note.expiresAt) <= now);
    if (!expiredFiles.length && !expiredTexts.length) return { files: [], texts: [] };
    const previousRoom = this.room;
    const previousTexts = this.texts;
    let nextRoom = this.room;
    for (const file of expiredFiles) nextRoom = removeFileFromRoom(nextRoom, file.id);
    this.room = nextRoom;
    this.texts = this.texts.filter((note) => !expiredTexts.some((item) => item.id === note.id));
    try {
      await this.persist();
    } catch (error) {
      this.room = previousRoom;
      this.texts = previousTexts;
      throw error;
    }
    for (const file of expiredFiles) {
      await fs.rm(this.filePath(file.id), { force: true }).catch(() => {});
    }
    return { files: expiredFiles, texts: expiredTexts };
  }

  close() {
    for (const entry of this.trash.values()) clearTimeout(entry.timer);
    this.trash.clear();
  }

  getFile(id) {
    if (typeof id !== 'string' || !UUID_RE.test(id)) return null;
    return this.room.files.find((file) => file.id === id) || null;
  }

  filePath(id) {
    if (typeof id !== 'string' || !UUID_RE.test(id)) {
      throw new RoomError('NOT_FOUND', 'That file is not on the board.');
    }
    return path.join(this.filesDir, id);
  }

  tmpPath(id) {
    if (typeof id !== 'string' || !UUID_RE.test(id)) {
      throw new RoomError('NOT_FOUND', 'That file is not on the board.');
    }
    return path.join(this.tmpDir, `${id}.part`);
  }

  list() {
    return [...this.room.files].sort((a, b) => String(b.uploadedAt).localeCompare(String(a.uploadedAt)));
  }

  storage() {
    return {
      usedBytes: usedBytes(this.room),
      limitBytes: this.room.limitBytes,
      fileCount: this.room.files.length,
      maxFileBytes: this.maxFileBytes,
    };
  }

  async persist() {
    const snapshot = `${JSON.stringify({ version: 1, files: this.room.files, texts: this.texts }, null, 2)}\n`;
    const write = async () => {
      const tmp = `${this.statePath}.${process.pid}.${Date.now()}.tmp`;
      await fs.writeFile(tmp, snapshot, { mode: 0o600 });
      await fs.rename(tmp, this.statePath);
    };
    this.persistQueue = this.persistQueue.then(write, write);
    return this.persistQueue;
  }
}

export { UUID_RE };
