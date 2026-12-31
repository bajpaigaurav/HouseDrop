export class RoomError extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'RoomError';
    this.code = code;
  }
}

function isSize(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

export function createRoom(limitBytes) {
  if (!isSize(limitBytes)) {
    throw new RoomError('INVALID_LIMIT', 'Storage limit must be a non-negative integer.');
  }
  return { limitBytes, files: [], reservedBytes: 0 };
}

export function usedBytes(room) {
  return room.files.reduce((sum, file) => sum + file.size, 0);
}

export function reserveUpload(room, bytes) {
  if (!isSize(bytes)) {
    throw new RoomError('INVALID_BYTES', 'Upload bytes must be a non-negative integer.');
  }
  if (usedBytes(room) + room.reservedBytes + bytes > room.limitBytes) {
    throw new RoomError('STORAGE_FULL', 'The house drop is full.');
  }
  return { ...room, reservedBytes: room.reservedBytes + bytes };
}

export function cancelUpload(room, bytes) {
  if (!isSize(bytes)) {
    throw new RoomError('INVALID_BYTES', 'Upload bytes must be a non-negative integer.');
  }
  if (bytes > room.reservedBytes) {
    throw new RoomError('INVALID_CANCEL', 'Cannot release more bytes than are reserved.');
  }
  return { ...room, reservedBytes: room.reservedBytes - bytes };
}

export function commitUpload(room, file) {
  if (!file || typeof file !== 'object' || typeof file.id !== 'string' || !file.id) {
    throw new RoomError('INVALID_FILE', 'A file needs a non-empty id.');
  }
  if (!isSize(file.size)) {
    throw new RoomError('INVALID_FILE', 'A file size must be a non-negative integer.');
  }
  if (room.files.some((item) => item.id === file.id)) {
    throw new RoomError('DUPLICATE_FILE', 'That file id is already on the board.');
  }
  if (file.size > room.reservedBytes) {
    throw new RoomError('NO_RESERVATION', 'A file can only be committed from a matching reservation.');
  }
  return {
    ...room,
    files: [...room.files, file],
    reservedBytes: room.reservedBytes - file.size,
  };
}

export function deleteFile(room, id) {
  if (typeof id !== 'string' || !room.files.some((file) => file.id === id)) {
    throw new RoomError('NOT_FOUND', 'That file is not on the board.');
  }
  return { ...room, files: room.files.filter((file) => file.id !== id) };
}
