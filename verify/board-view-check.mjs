// Exhaustive property checks for the pure board-view and expiry-choice functions.
// No DOM, no network: every combination of a small board, query, filter and sort is checked.
import { BOARD_FILTERS, BOARD_SORTS, applyBoardView, fileKind, normalizeBoardFilter, normalizeBoardQuery, normalizeBoardSort } from '../src/board-view.js';
import { EXPIRY_OPTIONS, expiryMinutes, normalizeExpiryChoice } from '../src/expiry.js';

const failures = new Map();
const counts = new Map();
const check = (id, condition, message) => {
  counts.set(id, (counts.get(id) ?? 0) + 1);
  if (!condition && !failures.has(id)) failures.set(id, message);
};

const files = [
  { id: 'f1', name: 'Alpha.PDF', mime: 'application/pdf', uploader: 'Maya', size: 12, uploadedAt: '2027-01-01T10:00:00Z', pinned: true, sha256: 'aa11cc', preview: 'pdf' },
  { id: 'f2', name: 'notes.txt', mime: 'text/plain', uploader: 'Maya', size: 40, uploadedAt: '2027-01-01T10:05:00Z', pinned: false, sha256: 'bb22dd', preview: 'text' },
  { id: 'f3', name: 'clip.mp4', mime: 'video/mp4', uploader: 'Leo', size: 100, uploadedAt: '2027-01-01T10:02:00Z', pinned: true, sha256: '', preview: 'video' },
  { id: 'f4', name: 'archive.zip', mime: 'application/zip', uploader: 'Leo', size: 7, uploadedAt: '2027-01-01T09:59:00Z', pinned: false, sha256: 'cc33ee', preview: '' },
];
const notes = [
  { id: 'n1', name: 'Wi-Fi', text: 'look for the wifi key', author: 'Maya', createdAt: '2027-01-01T10:03:00Z', bytes: 20, pinned: true },
  { id: 'n2', name: 'Shopping', text: 'milk and bread', author: 'Leo', createdAt: '2027-01-01T10:06:00Z', bytes: 14, pinned: false },
  { id: 'n3', name: 'Pinned note', text: 'alpha', createdAt: '2027-01-01T10:01:00Z', bytes: 5, pinned: true },
];

const queries = ['', 'alpha', 'MAYA', '  wifi  ', 'note', 'pdf', 'zip video', 'aa11', 'missing', 'Leo'];
const filterIds = [...BOARD_FILTERS.map((item) => item.id), 'bogus', '', null];
const sortIds = [...BOARD_SORTS.map((item) => item.id), 'bogus', '', null];

const fileHaystack = (file) => [file.name, file.uploader, file.mime, file.sha256, fileKind(file), file.preview].filter(Boolean).join(' ').toLowerCase();
const noteHaystack = (note) => [note.name, note.text, note.author, 'note', 'text'].filter(Boolean).join(' ').toLowerCase();
const matches = (haystack, query) => !query || query.split(/\s+/).filter(Boolean).every((term) => haystack.includes(term));
const stamp = (entry) => (entry.type === 'file' ? entry.item.uploadedAt : entry.item.createdAt);
const size = (entry) => (entry.type === 'file' ? entry.item.size : entry.item.bytes);
const byId = (a, b) => a.key.localeCompare(b.key);

const assertNormalizers = () => {
  for (const value of [null, undefined, 'bogus', 'pdf', '', '  Wi-Fi  ']) {
    const query = normalizeBoardQuery(value);
    check('board-view-invariants', query === String(value ?? '').trim().toLowerCase(), `normalizeBoardQuery(${JSON.stringify(value)}) returned ${JSON.stringify(query)}`);
  }
  for (const value of filterIds) {
    const actual = normalizeBoardFilter(value);
    check('board-view-invariants', BOARD_FILTERS.some((item) => item.id === actual), `normalizeBoardFilter(${JSON.stringify(value)}) returned unknown ${actual}`);
    if (!BOARD_FILTERS.some((item) => item.id === value)) check('board-view-invariants', actual === 'all', `unknown filter ${JSON.stringify(value)} must fall back to all`);
  }
  for (const value of sortIds) {
    const actual = normalizeBoardSort(value);
    check('board-view-invariants', BOARD_SORTS.some((item) => item.id === actual), `normalizeBoardSort(${JSON.stringify(value)}) returned unknown ${actual}`);
    if (!BOARD_SORTS.some((item) => item.id === value)) check('board-view-invariants', actual === 'newest', `unknown sort ${JSON.stringify(value)} must fall back to newest`);
  }
};

const assertExpiry = () => {
  const allowed = new Set(EXPIRY_OPTIONS.map((option) => option.value));
  for (const value of ['', '5', '60', '1440', '0', '1', 'never', null, undefined, ' 5 ']) {
    const normalized = normalizeExpiryChoice(value);
    check('expiry-choice', allowed.has(normalized), `normalizeExpiryChoice(${JSON.stringify(value)}) returned unknown ${JSON.stringify(normalized)}`);
    if (!allowed.has(String(value ?? ''))) check('expiry-choice', normalized === '', `invalid expiry ${JSON.stringify(value)} must normalize to room default`);
    const minutes = expiryMinutes(value);
    if (normalized === '') check('expiry-choice', minutes === null, `room default must map to null, got ${minutes}`);
    else check('expiry-choice', minutes === Number(normalized) && Number.isFinite(minutes), `expiry choice ${normalized} must map to finite ${normalized}`);
  }
  check('expiry-choice', expiryMinutes('0') === 0, 'zero means never, not room default');
  check('expiry-choice', expiryMinutes('') === null, 'empty expiresInMinutes means the room default');
  check('expiry-choice', EXPIRY_OPTIONS.map((option) => option.value).join(',') === ',5,60,1440,0', 'expiry option list changed');
};

const snapshot = JSON.stringify({ files, notes });
for (const query of queries) {
  for (const filter of filterIds) {
    for (const sort of sortIds) {
      const before = snapshot;
      const view = applyBoardView({ files, texts: notes, query, filter, sort });
      const normalizedQuery = normalizeBoardQuery(query);
      const normalizedFilter = normalizeBoardFilter(filter);
      const normalizedSort = normalizeBoardSort(sort);

      check('board-view-invariants', JSON.stringify({ files, notes }) === before, 'applyBoardView mutated its inputs');
      check('board-view-invariants', view.query === normalizedQuery && view.filter === normalizedFilter && view.sort === normalizedSort, 'view must return normalized query, filter and sort');
      check('board-view-invariants', view.totalFiles === files.length && view.totalNotes === notes.length && view.totalCount === files.length + notes.length, 'view totals must equal the source board');
      check('board-view-invariants', view.matchedFiles + view.matchedNotes === view.matchedCount && view.matchedCount === view.entries.length, 'matched counts must match entries');
      check('board-view-invariants', new Set(view.entries.map((entry) => entry.key)).size === view.entries.length, 'entry keys must be unique');
      for (const entry of view.entries) {
        const source = entry.type === 'file' ? files : notes;
        check('board-view-invariants', source.some((item) => item.id === entry.item.id), `unknown ${entry.type} id ${entry.item?.id} in output`);
        check('board-view-invariants', entry.key === `${entry.type}:${entry.item.id}`, `entry key must name its type and id, got ${entry.key}`);
      }

      const expectedFiles = files.filter((file) => (normalizedFilter === 'files' || normalizedFilter === 'all' || (normalizedFilter === 'pinned' && file.pinned)) && matches(fileHaystack(file), normalizedQuery));
      const expectedNotes = notes.filter((note) => (normalizedFilter === 'notes' || normalizedFilter === 'all' || (normalizedFilter === 'pinned' && note.pinned)) && matches(noteHaystack(note), normalizedQuery));
      check('board-view-search', view.matchedFiles === expectedFiles.length && view.matchedNotes === expectedNotes.length, `counts for ${JSON.stringify({ query, filter })} were ${view.matchedFiles}/${view.matchedNotes}, expected ${expectedFiles.length}/${expectedNotes.length}`);
      check('board-view-search', expectedFiles.every((file) => view.entries.some((entry) => entry.type === 'file' && entry.item.id === file.id)), `missing matching file for ${JSON.stringify({ query, filter })}`);
      check('board-view-search', expectedNotes.every((note) => view.entries.some((entry) => entry.type === 'note' && entry.item.id === note.id)), `missing matching note for ${JSON.stringify({ query, filter })}`);
      for (const entry of view.entries) {
        if (normalizedFilter === 'files') check('board-view-search', entry.type === 'file', 'files filter returned a note');
        if (normalizedFilter === 'notes') check('board-view-search', entry.type === 'note', 'notes filter returned a file');
        if (normalizedFilter === 'pinned') check('board-view-search', Boolean(entry.item.pinned), 'pinned filter returned an unpinned entry');
        const haystack = entry.type === 'file' ? fileHaystack(entry.item) : noteHaystack(entry.item);
        check('board-view-search', matches(haystack, normalizedQuery), `${entry.key} does not match ${JSON.stringify(normalizedQuery)}`);
      }
      check('board-view-search', view.isFiltered === (Boolean(normalizedQuery) || normalizedFilter !== 'all'), 'isFiltered must reflect query or non-all filter');
      if (!normalizedQuery && normalizedFilter === 'all') check('board-view-invariants', view.matchedCount === view.totalCount, 'empty query and all filter must include everything');

      for (let i = 1; i < view.entries.length; i += 1) {
        const a = view.entries[i - 1];
        const b = view.entries[i];
        const pinnedA = Boolean(a.item.pinned);
        const pinnedB = Boolean(b.item.pinned);
        check('board-view-sort', !(pinnedA === false && pinnedB === true), `pinned entry ${b.key} sorted after unpinned ${a.key}`);
        if (pinnedA === pinnedB) {
          const left = stamp(a);
          const right = stamp(b);
          if (normalizedSort === 'newest') check('board-view-sort', left >= right, `newest sort placed ${a.key} (${left}) before ${b.key} (${right})`);
          if (normalizedSort === 'oldest') check('board-view-sort', left <= right, `oldest sort placed ${a.key} (${left}) before ${b.key} (${right})`);
          if (normalizedSort === 'largest') check('board-view-sort', size(a) >= size(b), `largest sort placed ${a.key} (${size(a)}) before ${b.key} (${size(b)})`);
          if (normalizedSort === 'name') {
            const compare = a.item.name.localeCompare(b.item.name, undefined, { sensitivity: 'base', numeric: true });
            check('board-view-sort', compare <= 0, `name sort placed ${a.key} (${a.item.name}) before ${b.key} (${b.item.name})`);
          }
        }
      }
      const expectedPinnedCount = view.entries.filter((entry) => entry.item.pinned).length;
      const firstUnpinned = view.entries.findIndex((entry) => !entry.item.pinned);
      if (expectedPinnedCount > 0 && firstUnpinned !== -1) check('board-view-sort', view.entries.slice(0, expectedPinnedCount).every((entry) => entry.item.pinned), 'all pinned entries must be grouped before unpinned ones');
      // deterministic tie-break: same inputs produce the same order every time
      const again = applyBoardView({ files, texts: notes, query, filter, sort });
      check('board-view-sort', again.entries.map((entry) => entry.key).join('|') === view.entries.map((entry) => entry.key).join('|'), 'sort order must be deterministic');
    }
  }
}

// deterministic tie-break when stamps, names and sizes collide
const ties = applyBoardView({
  files: [
    { id: 'b', name: 'same.txt', uploadedAt: '2027-01-01T10:00:00Z', size: 1, pinned: false },
    { id: 'a', name: 'same.txt', uploadedAt: '2027-01-01T10:00:00Z', size: 1, pinned: false },
  ],
  texts: [],
  sort: 'newest',
});
check('board-view-sort', ties.entries.map((entry) => entry.item.id).join(',') === 'a,b', 'equal sort keys must tie-break by id');

assertNormalizers();
assertExpiry();

let failed = 0;
for (const id of ['board-view-invariants', 'board-view-search', 'board-view-sort', 'expiry-choice']) {
  const error = failures.get(id);
  if (error) {
    failed += 1;
    console.log(`FAIL ${id}: ${error}`);
  } else {
    console.log(`PASS ${id}: ${counts.get(id)} checks over ${queries.length}*${filterIds.length}*${sortIds.length} board views plus normalizers`);
  }
}
process.exitCode = failed ? 1 : 0;
