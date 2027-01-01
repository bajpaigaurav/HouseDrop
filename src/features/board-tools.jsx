import { BOARD_FILTERS, BOARD_SORTS } from '../board-view.js';
import { EXPIRY_OPTIONS } from '../expiry.js';
import { IconArchive, IconClose, IconDownload, IconKeyboard, IconSearch, IconTrash } from '../icons.jsx';

export function BoardTools({
  query,
  setQuery,
  filter,
  setFilter,
  sort,
  setSort,
  matchedCount,
  totalCount,
  isFiltered,
  selectMode,
  onToggleSelectMode,
  onOpenShortcuts,
  searchInputRef,
}) {
  return (
    <section className="board-tools sticker-card" aria-label="Search, filter and sort the board">
      <div className="board-search">
        <span className="board-search-icon" aria-hidden="true"><IconSearch width="19" height="19" /></span>
        <label className="visually-hidden" htmlFor="board-search">Search files, notes and uploaders</label>
        <input
          ref={searchInputRef}
          id="board-search"
          className="board-search-input"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search files, notes, uploaders..."
          autoComplete="off"
          spellCheck="false"
        />
        {query ? (
          <button type="button" className="board-search-clear" onClick={() => setQuery('')} aria-label="Clear search">
            <IconClose width="18" height="18" />
          </button>
        ) : (
          <kbd className="board-search-key" aria-hidden="true">/</kbd>
        )}
      </div>
      <div className="board-tools-row">
        <div className="filter-chips" role="group" aria-label="Filter board items">
          {BOARD_FILTERS.map((item) => (
            <button
              key={item.id}
              type="button"
              className={`filter-chip${filter === item.id ? ' is-active' : ''}`}
              aria-pressed={filter === item.id}
              onClick={() => setFilter(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>
        <div className="board-tool-select">
          <label className="visually-hidden" htmlFor="board-sort">Sort board</label>
          <select id="board-sort" value={sort} onChange={(event) => setSort(event.target.value)}>
            {BOARD_SORTS.map((item) => (
              <option key={item.id} value={item.id}>{item.label}</option>
            ))}
          </select>
        </div>
        <div className="board-tool-actions">
          <button
            type="button"
            className={`tool-button${selectMode ? ' is-active' : ''}`}
            aria-pressed={selectMode}
            onClick={onToggleSelectMode}
          >
            {selectMode ? 'Done' : 'Select'}
          </button>
          <button type="button" className="tool-button" onClick={onOpenShortcuts} aria-label="Open keyboard shortcuts" title="Keyboard shortcuts (?)">
            <IconKeyboard width="18" height="18" />
            <span>Keys</span>
          </button>
        </div>
      </div>
      <p className="board-results" role="status" aria-live="polite">
        {isFiltered ? `Showing ${matchedCount} of ${totalCount} items` : `${totalCount} ${totalCount === 1 ? 'item' : 'items'} on the board`}
      </p>
    </section>
  );
}

export function BulkBar({
  selectedCount,
  selectedFileCount,
  allSelected,
  onSelectAll,
  onClear,
  onDelete,
  bundleHref,
}) {
  return (
    <section className="bulk-bar sticker-card" aria-label="Selected items">
      <div className="bulk-summary">
        <strong>{selectedCount} selected</strong>
        <button type="button" className="bulk-link" onClick={onSelectAll}>
          {allSelected ? 'Clear all' : 'Select all'}
        </button>
        <button type="button" className="bulk-link" onClick={onClear}>Done</button>
      </div>
      <div className="bulk-actions">
        {selectedFileCount > 0 ? (
          <a className="btn btn-small" href={bundleHref} aria-label={`Download ${selectedFileCount} selected ${selectedFileCount === 1 ? 'file' : 'files'} as a ZIP`}>
            <IconDownload width="18" height="18" />
            Download ZIP{selectedFileCount > 1 ? ` (${selectedFileCount})` : ''}
          </a>
        ) : (
          <button type="button" className="btn btn-small" disabled>
            <IconDownload width="18" height="18" />
            Download ZIP
          </button>
        )}
        <button type="button" className="btn btn-small btn-danger" onClick={onDelete} disabled={selectedCount === 0}>
          <IconTrash width="18" height="18" />
          Delete
        </button>
      </div>
    </section>
  );
}

export function UploadOptions({ value, onChange, showTextHint = true }) {
  return (
    <div className="upload-options">
      <label htmlFor="upload-expiry" className="upload-options-label">Delete files</label>
      <select id="upload-expiry" className="upload-options-select" value={value} onChange={(event) => onChange(event.target.value)}>
        {EXPIRY_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>{option.label}</option>
        ))}
      </select>
      {showTextHint ? <span className="upload-options-hint">Text notes have their own choice below.</span> : null}
    </div>
  );
}

export function DropBoxBanner({ host }) {
  return (
    <section className="collect-banner sticker-card" role="status" aria-label="Drop Box mode">
      <span className="collect-banner-icon" aria-hidden="true"><IconArchive width="24" height="24" /></span>
      <div>
        <strong>Drop Box is on.</strong>
        <span>
          {host
            ? 'Guests can upload files only. They cannot see, preview, download, pin, or delete anything on the board.'
            : 'Upload files for the host. The board and shared text are hidden until Drop Box turns off.'}
        </span>
      </div>
    </section>
  );
}
