export const BOARD_FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'files', label: 'Files' },
  { id: 'notes', label: 'Notes' },
  { id: 'pinned', label: 'Pinned' },
];

export const BOARD_SORTS = [
  { id: 'newest', label: 'Newest first' },
  { id: 'oldest', label: 'Oldest first' },
  { id: 'name', label: 'Name A-Z' },
  { id: 'largest', label: 'Largest first' },
];

const FILTER_IDS = new Set(BOARD_FILTERS.map((item) => item.id));
const SORT_IDS = new Set(BOARD_SORTS.map((item) => item.id));

export function fileKind(file) {
  const name = String(file?.name || '').toLowerCase();
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot + 1) : '';
  const mime = String(file?.mime || '').toLowerCase();
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'heic', 'bmp'].includes(ext)) return 'image';
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz'].includes(ext)) return 'archive';
  if (mime.startsWith('video/') || ['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v'].includes(ext)) return 'video';
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'flac', 'm4a', 'ogg', 'aac'].includes(ext)) return 'audio';
  if (['txt', 'md', 'markdown', 'json', 'csv', 'tsv', 'log', 'yml', 'yaml', 'xml', 'ini', 'conf', 'js', 'mjs', 'ts', 'tsx', 'jsx', 'css', 'html', 'htm', 'sh', 'env', 'py', 'go', 'rs', 'java', 'c', 'cpp', 'h', 'toml'].includes(ext)) return 'text';
  return 'other';
}

export function fileExt(file) {
  const name = String(file?.name || '');
  const dot = name.lastIndexOf('.');
  if (dot < 1 || dot === name.length - 1) return 'FILE';
  const ext = name.slice(dot + 1).replace(/[^a-z0-9]/gi, '').slice(0, 4).toUpperCase();
  return ext || 'FILE';
}

export function normalizeBoardQuery(value) {
  return String(value ?? '').trim().toLowerCase();
}

export function normalizeBoardFilter(value) {
  return FILTER_IDS.has(value) ? value : 'all';
}

export function normalizeBoardSort(value) {
  return SORT_IDS.has(value) ? value : 'newest';
}

function fileHaystack(file) {
  return [
    file?.name,
    file?.uploader,
    file?.mime,
    file?.sha256,
    fileKind(file),
    file?.preview,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function noteHaystack(note) {
  return [note?.name, note?.text, note?.author, 'note', 'text']
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function stampOf(entry) {
  if (entry.type === 'file') return String(entry.item?.uploadedAt || '');
  return String(entry.item?.createdAt || '');
}

function sizeOf(entry) {
  if (entry.type === 'file') return Number(entry.item?.size) || 0;
  return Number(entry.item?.bytes) || 0;
}

function nameOf(entry) {
  return String(entry.item?.name || '');
}

function compareEntries(a, b, sort) {
  const pinnedA = Boolean(a.item?.pinned);
  const pinnedB = Boolean(b.item?.pinned);
  if (pinnedA !== pinnedB) return pinnedA ? -1 : 1;

  let result = 0;
  if (sort === 'oldest') {
    result = stampOf(a).localeCompare(stampOf(b));
  } else if (sort === 'name') {
    result = nameOf(a).localeCompare(nameOf(b), undefined, { sensitivity: 'base', numeric: true });
  } else if (sort === 'largest') {
    result = sizeOf(b) - sizeOf(a);
  } else {
    result = stampOf(b).localeCompare(stampOf(a));
  }
  if (result !== 0) return result;
  return String(a.item?.id || '').localeCompare(String(b.item?.id || ''));
}

function matchesQuery(haystack, query) {
  if (!query) return true;
  return query.split(/\s+/).filter(Boolean).every((term) => haystack.includes(term));
}

export function applyBoardView({ files = [], texts = [], query = '', filter = 'all', sort = 'newest' } = {}) {
  const normalizedQuery = normalizeBoardQuery(query);
  const normalizedFilter = normalizeBoardFilter(filter);
  const normalizedSort = normalizeBoardSort(sort);
  const allFiles = Array.isArray(files) ? files : [];
  const allNotes = Array.isArray(texts) ? texts : [];

  let candidateFiles = allFiles;
  let candidateNotes = allNotes;
  if (normalizedFilter === 'files') candidateNotes = [];
  if (normalizedFilter === 'notes') candidateFiles = [];
  if (normalizedFilter === 'pinned') {
    candidateFiles = candidateFiles.filter((file) => Boolean(file?.pinned));
    candidateNotes = candidateNotes.filter((note) => Boolean(note?.pinned));
  }

  const matchedFiles = candidateFiles.filter((file) => matchesQuery(fileHaystack(file), normalizedQuery));
  const matchedNotes = candidateNotes.filter((note) => matchesQuery(noteHaystack(note), normalizedQuery));

  const entries = [
    ...matchedFiles.map((item) => ({ key: `file:${item.id}`, type: 'file', item })),
    ...matchedNotes.map((item) => ({ key: `note:${item.id}`, type: 'note', item })),
  ].sort((a, b) => compareEntries(a, b, normalizedSort));

  return {
    entries,
    query: normalizedQuery,
    filter: normalizedFilter,
    sort: normalizedSort,
    matchedFiles: matchedFiles.length,
    matchedNotes: matchedNotes.length,
    matchedCount: entries.length,
    totalFiles: allFiles.length,
    totalNotes: allNotes.length,
    totalCount: allFiles.length + allNotes.length,
    isFiltered: Boolean(normalizedQuery) || normalizedFilter !== 'all',
  };
}
