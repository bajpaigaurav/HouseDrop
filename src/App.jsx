import { useCallback, useEffect, useRef, useState } from 'react';
import {
  IconAlert,
  IconArchive,
  IconAudio,
  IconCheck,
  IconClock,
  IconDownload,
  IconEye,
  IconFile,
  IconHash,
  IconImage,
  IconLock,
  IconPdf,
  IconPin,
  IconSearch,
  IconTrash,
  IconUpload,
  IconVideo,
  IconWifi,
  LogoMark,
} from './icons.jsx';
import { features } from './features.js';
import { copyText } from './clipboard.js';
import { applyBoardView, fileExt, fileKind } from './board-view.js';
import { normalizeExpiryChoice } from './expiry.js';
import { getFocusable, trapTabFocus } from './focus.js';
import { TextCard, TextComposer } from './TextShare.jsx';
import { SettingsCard } from './SettingsCard.jsx';
import { formatBytes, timeAgo, timeUntil } from './util.js';

const MAX_PIN = 12;

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function fileGlyph(kind) {
  switch (kind) {
    case 'image': return <IconImage width="34" height="34" />;
    case 'pdf': return <IconPdf width="34" height="34" />;
    case 'archive': return <IconArchive width="34" height="34" />;
    case 'video': return <IconVideo width="34" height="34" />;
    case 'audio': return <IconAudio width="34" height="34" />;
    case 'text': return <IconFile width="34" height="34" />;
    default: return <IconFile width="34" height="34" />;
  }
}

function readPinFromHash() {
  const match = window.location.hash.match(/^#pin=(\d{4,12})$/);
  return match ? match[1] : '';
}

function clearPinHash() {
  if (window.location.hash) {
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
  }
}

function roomPresenceCount(room) {
  const devices = Array.isArray(room?.devices) ? room.devices : [];
  return devices.length || room?.online || 1;
}

function Header({ room, themeToggle, connection, onLeave }) {
  const presence = room?.authenticated ? roomPresenceCount(room) : 0;
  return (
    <header className="site-header">
      <div className="brand-lockup">
        <LogoMark size={36} className="brand-logo" />
        <div className="brand-copy">
          <div className="brand-word">HouseDrop</div>
          <div className="brand-tag">Share files and notes on your Wi-Fi</div>
        </div>
      </div>
      <div className="header-tools">
        {room?.authenticated ? (
          <span className={`pill ${connection === 'live' ? 'pill-live' : 'pill-reconnecting'}`} role="status">
            <span className={`live-dot${connection === 'live' ? '' : ' is-reconnecting'}`} aria-hidden="true" />
            {connection === 'live'
              ? (presence > 1 ? `${presence} in room` : 'You are here')
              : connection === 'reconnecting'
                ? 'Reconnecting…'
                : 'Connecting…'}
          </span>
        ) : null}
        {room?.authenticated && !room.host ? (
          <button type="button" className="btn btn-small btn-quiet leave-button" onClick={onLeave}>Leave room</button>
        ) : null}
        <span className="pill pill-quiet">
          <IconWifi width="16" height="16" />
          Wi-Fi only
        </span>
        {themeToggle}
      </div>
    </header>
  );
}

function JoinGate({ pin, setPin, device, setDevice, error, busy, onSubmit }) {
  return (
    <section className="center-stage">
      <div className="gate-card">
        <div className="gate-brand" aria-hidden="true">
          <LogoMark size={40} />
          <span>HouseDrop</span>
        </div>
        <h1>Join this room</h1>
        <p className="lede">Ask the host for the room PIN, or scan the QR code on their screen. No account, no cloud — just this Wi-Fi.</p>
        {busy ? (
          <div className="join-loading" role="status" aria-live="polite">
            <span className="join-spinner" aria-hidden="true" />
            <p>Joining the room…</p>
            <span className="fine-print">Checking the PIN and opening the board.</span>
          </div>
        ) : (
          <>
            <form className="join-form" onSubmit={onSubmit}>
              <label htmlFor="device-label">Name this device <span className="optional-note">optional</span></label>
              <input
                id="device-label"
                className="device-input"
                value={device}
                onChange={(event) => setDevice(event.target.value.slice(0, 40))}
                autoComplete="name"
                placeholder="Gaurav's phone"
                maxLength={40}
              />
              <label htmlFor="room-pin">House PIN</label>
              <div className="pin-row">
                <input
                  id="room-pin"
                  className="pin-input"
                  value={pin}
                  onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, MAX_PIN))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="PIN"
                  maxLength={MAX_PIN}
                  autoFocus
                  aria-invalid={Boolean(error)}
                  aria-describedby={error ? 'pin-error' : undefined}
                />
                <button type="submit" className="btn btn-primary" disabled={busy || !pin}>
                  Join
                </button>
              </div>
              {error ? (
                <p id="pin-error" className="form-error" role="alert">
                  <IconAlert width="18" height="18" />
                  {error}
                </p>
              ) : null}
            </form>
            <p className="fine-print">
              <IconLock width="16" height="16" />
              This room is only on your Wi-Fi network. Anyone with the PIN can add, download, or remove files.
            </p>
          </>
        )}
        {window.location.protocol === 'http:' ? (
          <p className="fine-print connection-note">
            <IconAlert width="16" height="16" />
            HouseDrop is serving plain HTTP on this Wi-Fi. Sessions travel unencrypted. Use HTTPS or a local TLS proxy on untrusted networks.
          </p>
        ) : null}
      </div>
    </section>
  );
}

function InviteCard({ room, copyButton, onRotate, rotating }) {
  if (!room?.host) return null;
  const hasLan = Array.isArray(room.lanUrls) && room.lanUrls.length > 0;
  const devices = Array.isArray(room.devices) ? room.devices : [];
  const presence = roomPresenceCount(room);
  return (
    <aside className="invite-card panel" aria-label="Invite people on this Wi-Fi">
      <div className="invite-heading">
        <p className="invite-title">Invite people</p>
        <IconWifi width="20" height="20" />
      </div>
      <p className="invite-copy">Phones on the same Wi-Fi can join in seconds. No app to install.</p>
      <div className="qr-frame">
        <img src={room.qrDataUrl} alt="QR code to join HouseDrop" width="220" height="220" />
      </div>
      <div className="pin-display" aria-label={`House PIN ${room.pin}`}>
        {String(room.pin).split('').map((digit, index) => (
          <span key={`${digit}-${index}`}>{digit}</span>
        ))}
      </div>
      <button type="button" className="btn invite-rotate" onClick={onRotate} disabled={rotating}>
        {rotating ? 'Changing PIN...' : 'Change PIN'}
      </button>
      <div className="join-link-row">
        <span className="join-link">{room.joinUrl}</span>
        {copyButton}
      </div>
      <div className="device-panel" aria-label="Devices in the room">
        <div className="device-head">
          <span className="meta-label">In the room</span>
          <span>{presence} {presence === 1 ? 'device' : 'devices'}</span>
        </div>
        {devices.length ? (
          <div className="device-chips">
            {devices.map((item) => (
              <span key={item.id} className={`device-chip${item.role === 'host' ? ' is-host' : ''}`}>
                <IconWifi width="14" height="14" />
                {item.label}
                {item.role === 'host' ? <span className="device-role">host</span> : null}
              </span>
            ))}
          </div>
        ) : (
          <p className="device-empty">No other screens yet. Open the invite link on a phone to join.</p>
        )}
      </div>
      {!hasLan ? (
        <p className="invite-note">No Wi-Fi address found. Join this machine with localhost, or open the server on a network address.</p>
      ) : null}
      <p className="invite-note">Anyone with this PIN can delete files. Share it with the house, not with guests on the network.</p>
      {window.location.protocol === 'http:' ? (
        <p className="invite-note connection-note">HouseDrop is serving plain HTTP on this Wi-Fi. Sessions travel unencrypted. Use HTTPS or a local TLS proxy on untrusted networks.</p>
      ) : null}
    </aside>
  );
}

function DropZone({ onFiles, isDragging, setIsDragging, maxFileBytes, inputRef }) {
  const openPicker = () => inputRef?.current?.click();
  return (
    <div
      className={`drop-zone${isDragging ? ' is-dragging' : ''}`}
      role="button"
      tabIndex={0}
      aria-label="Upload files. Drop files here or press Enter to choose files."
      onClick={openPicker}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          openPicker();
        }
      }}
      onDragOver={(event) => {
        event.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setIsDragging(false);
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setIsDragging(false);
        if (event.dataTransfer?.files?.length) onFiles(event.dataTransfer.files);
      }}
    >
      <input
        ref={inputRef}
        className="file-input-hidden"
        type="file"
        multiple
        onChange={(event) => {
          if (event.target.files?.length) onFiles(event.target.files);
          event.target.value = '';
        }}
        tabIndex={-1}
        aria-hidden="true"
      />
      <div className="drop-icon" aria-hidden="true">
        <IconUpload width="22" height="22" />
      </div>
      <div className="drop-copy">
        <h2>{isDragging ? 'Drop to upload' : 'Add files'}</h2>
        <p>Drop files here, choose files, drag from anywhere, or paste. Up to {formatBytes(maxFileBytes)} each.</p>
      </div>
      <span className="btn browse-pill">Choose files</span>
    </div>
  );
}

function FileCard({ file, onPreview, onDelete, onPin, onCopyChecksum, previewsEnabled, isNew, selectable = false, selected = false, onToggleSelect }) {
  const kind = fileKind(file);
  const hasPreview = previewsEnabled && Boolean(file.previewUrl);
  const previewContent = previewsEnabled && file.preview === 'image' ? (
    <img className="file-thumb" src={file.previewUrl} alt="" loading="lazy" />
  ) : (
    <div className={`file-glyph kind-${kind}`}>
      {fileGlyph(kind)}
      <span>{fileExt(file)}</span>
    </div>
  );
  return (
    <article className={`file-card${isNew ? ' is-new' : ''}${file.pinned ? ' is-pinned' : ''}${selectable ? ' is-selectable' : ''}${selected ? ' is-selected' : ''}`}>
      {selectable ? (
        <button
          type="button"
          className="card-select"
          role="checkbox"
          aria-checked={selected}
          aria-label={`Select file ${file.name}`}
          onClick={() => onToggleSelect?.(file.id)}
        >
          <span aria-hidden="true">{selected ? <IconCheck width="16" height="16" /> : null}</span>
        </button>
      ) : null}
      {hasPreview ? (
        selectable ? (
          <div className="file-peek">{previewContent}</div>
        ) : (
          <button type="button" className="file-peek" onClick={() => onPreview(file)} aria-label={`Preview ${file.name}`}>
            {previewContent}
          </button>
        )
      ) : (
        <div className="file-peek">{previewContent}</div>
      )}
      <div className="file-body">
        <div className="file-title-row">
          <h3 className="file-name" title={file.name}>{file.name}</h3>
          {isNew ? <span className="arrival-stamp">New</span> : null}
        </div>
        <p className="file-meta">
          <span>{file.uploader || 'Unknown device'}</span>
          <span aria-hidden="true">·</span>
          <span>{formatBytes(file.size)}</span>
          <span aria-hidden="true">·</span>
          <span>{timeAgo(file.uploadedAt)}</span>
          {file.expiresAt ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="expiry-label"><IconClock width="13" height="13" /> Deletes {timeUntil(file.expiresAt)}</span>
            </>
          ) : null}
          {file.downloads > 0 ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="receipt-label"><IconCheck width="13" height="13" /> Downloaded {file.downloads}×</span>
            </>
          ) : null}
        </p>
        <div className="file-actions">
          <button
            type="button"
            className={`icon-button pin-button${file.pinned ? ' is-active' : ''}`}
            onClick={() => onPin?.(file, !file.pinned)}
            aria-label={file.pinned ? `Unpin ${file.name}` : `Pin ${file.name}`}
            aria-pressed={Boolean(file.pinned)}
            title={file.pinned ? 'Unpin' : 'Pin'}
          >
            <IconPin width="18" height="18" />
          </button>
          {hasPreview ? (
            <button type="button" className="icon-button" onClick={() => onPreview(file)} aria-label={`Preview ${file.name}`} title="Preview">
               <IconEye width="19" height="19" />
             </button>
           ) : null}
          <button
            type="button"
            className="icon-button"
            onClick={() => onCopyChecksum?.(file)}
            aria-label={`Copy SHA-256 for ${file.name}`}
            title="Copy SHA-256"
            disabled={!onCopyChecksum}
          >
            <IconHash width="18" height="18" />
          </button>
          <a className="icon-button" href={file.downloadUrl} aria-label={`Download ${file.name}`} title="Download">
            <IconDownload width="19" height="19" />
          </a>
          <button type="button" className="icon-button danger" onClick={() => onDelete(file)} aria-label={`Delete ${file.name}`} title="Delete">
            <IconTrash width="19" height="19" />
          </button>
        </div>
      </div>
    </article>
  );
}

function EmptyBoard() {
  return (
    <div className="empty-board">
      <div className="empty-icon" aria-hidden="true"><LogoMark size={40} /></div>
      <div className="empty-copy">
        <h2>The board is empty</h2>
        <p>Drop a file or share a key above. It appears here and on every other screen the second it lands.</p>
      </div>
    </div>
  );
}

function EmptySearch({ onClear }) {
  return (
    <div className="empty-board empty-search">
      <div className="empty-icon" aria-hidden="true"><IconSearch width="28" height="28" /></div>
      <div className="empty-copy">
        <h2>Nothing matches that search</h2>
        <p>Try another word, or clear the filters to see the whole board.</p>
        <button type="button" className="btn btn-small" onClick={onClear}>Clear search and filters</button>
      </div>
    </div>
  );
}

function ConfirmDialog({ item, items = [], kind = 'file', onCancel, onConfirm }) {
  const dialogRef = useRef(null);
  const previousFocusRef = useRef(null);
  const bulk = items.length > 0;
  const active = bulk || Boolean(item);
  const fileCount = items.filter((entry) => entry.type === 'file').length;
  const noteCount = items.filter((entry) => entry.type !== 'file').length;
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (active && !dialog.open) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
      const focusable = getFocusable(dialog);
      (focusable[0] || dialog).focus();
    } else if (!active) {
      if (dialog.open) dialog.close();
      const previous = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previous?.isConnected) previous.focus();
    }
  }, [active]);
  return (
    <dialog
      ref={dialogRef}
      className="modal"
      aria-labelledby="confirm-title"
      tabIndex={-1}
      onClose={onCancel}
      onClick={(event) => { if (event.target === dialogRef.current) onCancel(); }}
      onKeyDown={(event) => trapTabFocus(event, dialogRef.current)}
    >
      {active ? (
        <div className="modal-card">
          <div className="modal-icon" aria-hidden="true"><IconTrash width="22" height="22" /></div>
          <h2 id="confirm-title">{bulk ? `Delete ${items.length} selected items?` : kind === 'text' ? 'Delete this text?' : 'Delete this file?'}</h2>
          <p className="modal-file-name">
            {bulk
              ? `${fileCount} ${fileCount === 1 ? 'file' : 'files'} and ${noteCount} ${noteCount === 1 ? 'text note' : 'text notes'}`
              : item.name}
          </p>
          <p className="modal-copy">
            {bulk
              ? `This removes every selected item for everyone on the house Wi-Fi. Bulk delete cannot be undone${items.some((entry) => entry.type === 'note') ? '; text notes are removed immediately' : ''}.`
              : kind === 'text'
                ? 'This removes the text for everyone on the house Wi-Fi.'
                : 'This removes the file for everyone on the house Wi-Fi. You can undo it for a few seconds.'}
          </p>
          <div className="modal-actions">
            <button type="button" className="btn" onClick={onCancel}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={() => onConfirm(bulk ? items : item)}>
              {bulk ? `Delete ${items.length} items` : kind === 'text' ? 'Delete text' : 'Delete file'}
            </button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

function ToastStack({ toasts, onDismiss }) {
  return (
    <div className="toast-stack" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.tone}`}>
          {toast.tone === 'error' ? <IconAlert width="18" height="18" /> : <IconCheck width="18" height="18" />}
          <span>{toast.message}</span>
          {toast.action ? (
            <button
              type="button"
              className="toast-action"
              onClick={() => {
                toast.action.onClick();
                onDismiss(toast.id);
              }}
            >
              {toast.action.label}
            </button>
          ) : null}
        </div>
      ))}
    </div>
  );
}

export default function App() {
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('hd-theme') === 'dark' ? 'dark' : 'light'; } catch { return 'light'; }
  });
  const [status, setStatus] = useState('loading');
  const [room, setRoom] = useState(null);
  const [files, setFiles] = useState([]);
  const [texts, setTexts] = useState([]);
  const [fatal, setFatal] = useState('');
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [device, setDevice] = useState(() => {
    try { return localStorage.getItem('hd-device') || ''; } catch { return ''; }
  });
  const [joining, setJoining] = useState(false);
  const [connection, setConnection] = useState('connecting');
  const [rotatingPin, setRotatingPin] = useState(false);
  const [sharingText, setSharingText] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [settingsError, setSettingsError] = useState('');
  const [uploads, setUploads] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [confirmFile, setConfirmFile] = useState(null);
  const [confirmText, setConfirmText] = useState(null);
  const [previewFile, setPreviewFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [freshIds, setFreshIds] = useState(() => new Set());
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [sort, setSort] = useState('newest');
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [uploadExpiry, setUploadExpiry] = useState('');
  const [composerMode, setComposerMode] = useState('files');
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [bulkConfirm, setBulkConfirm] = useState(false);
  const searchInputRef = useRef(null);
  const fileInputRef = useRef(null);
  const uploadAborters = useRef(new Map());
  const canceledUploads = useRef(new Set());
  const handleFilesRef = useRef(null);
  const localDeleteIds = useRef(new Set());
  const toastTimers = useRef(new Map());
  const freshTimers = useRef(new Map());
  const isCollectMode = Boolean(room?.settings?.collectOnly);
  const guestCollect = isCollectMode && !room?.host;

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('hd-theme', theme); } catch { /* local state still works */ }
  }, [theme]);

  const addToast = useCallback((message, tone = 'ok', options = {}) => {
    const id = uid();
    const { duration = 4200, action = null } = options;
    setToasts((current) => [...current, { id, message, tone, action }]);
    const timer = window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
      toastTimers.current.delete(id);
    }, duration);
    toastTimers.current.set(id, timer);
  }, []);

  const dismissToast = useCallback((id) => {
    const timer = toastTimers.current.get(id);
    if (timer) {
      window.clearTimeout(timer);
      toastTimers.current.delete(id);
    }
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const markFresh = useCallback((id) => {
    setFreshIds((current) => new Set(current).add(id));
    const existing = freshTimers.current.get(id);
    if (existing) window.clearTimeout(existing);
    const timer = window.setTimeout(() => {
      setFreshIds((current) => {
        const next = new Set(current);
        next.delete(id);
        return next;
      });
      freshTimers.current.delete(id);
    }, 2600);
    freshTimers.current.set(id, timer);
  }, []);

  useEffect(() => () => {
    for (const timer of toastTimers.current.values()) window.clearTimeout(timer);
    toastTimers.current.clear();
    for (const timer of freshTimers.current.values()) window.clearTimeout(timer);
    freshTimers.current.clear();
  }, []);

  const enterRoom = useCallback(async (roomData) => {
    setRoom(roomData);
    setStatus('loading');
    const [fileResponse, textResponse] = await Promise.all([
      fetch('/api/files', { credentials: 'same-origin' }),
      fetch('/api/texts', { credentials: 'same-origin' }),
    ]);
    if (!fileResponse.ok || !textResponse.ok) throw new Error('Could not open the board.');
    const filePayload = await fileResponse.json();
    const textPayload = await textResponse.json();
    setFiles(Array.isArray(filePayload.files) ? filePayload.files : []);
    setTexts(Array.isArray(textPayload.texts) ? textPayload.texts : []);
    setRoom((current) => current ? {
      ...current,
      storage: filePayload.storage || current.storage,
      limits: { ...current.limits, ...(textPayload.limits || {}) },
    } : current);
    setStatus('ready');
  }, []);

  const boot = useCallback(async () => {
    setStatus('loading');
    setFatal('');
    try {
      let response = await fetch('/api/room', { credentials: 'same-origin' });
      let data = await response.json();
      if (!response.ok) throw new Error(data.message || 'Could not reach HouseDrop.');
      if (!data.authenticated) {
        const hashPin = readPinFromHash();
        if (hashPin) {
          setPin(hashPin);
          setJoining(true);
          const login = await fetch('/api/session', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json', 'X-HouseDrop': '1' },
            body: JSON.stringify({ pin: hashPin, device: device.trim() }),
          });
          const loginData = await login.json().catch(() => ({}));
          setJoining(false);
          if (!login.ok) {
            setPinError(loginData.message || 'That PIN is not right. Ask the host again.');
            setStatus('gate');
            return;
          }
          clearPinHash();
          setPin('');
          response = await fetch('/api/room', { credentials: 'same-origin' });
          data = await response.json();
          if (!response.ok || !data.authenticated) throw new Error('The session did not stick. Try the PIN again.');
        } else {
          setStatus('gate');
          return;
        }
      }
      await enterRoom(data);
    } catch (error) {
      setFatal(error.message || 'Something went wrong while opening HouseDrop.');
      setStatus('error');
    }
  }, [enterRoom]);

  useEffect(() => {
    boot();
  }, [boot]);

  useEffect(() => {
    if (status !== 'ready') return undefined;
    let cancelled = false;
    setConnection('connecting');
    const source = new EventSource('/api/events');
    source.onopen = () => setConnection('live');
    const refreshBoard = () => {
      Promise.all([
        fetch('/api/files', { credentials: 'same-origin' }),
        fetch('/api/texts', { credentials: 'same-origin' }),
      ])
        .then(async ([fileResponse, textResponse]) => {
          if (!fileResponse.ok || !textResponse.ok) return null;
          return Promise.all([fileResponse.json(), textResponse.json()]);
        })
        .then(([fileData, textData]) => {
          if (cancelled || !fileData || !textData) return;
          if (Array.isArray(fileData.files)) setFiles(fileData.files);
          if (Array.isArray(textData.texts)) setTexts(textData.texts);
          setRoom((current) => current ? {
            ...current,
            storage: fileData.storage || current.storage,
            limits: { ...current.limits, ...(textData.limits || {}) },
          } : current);
        })
        .catch(() => {
          // Keep the last known board if the reconcile fails.
        });
    };
    const onMessage = (event) => {
      let payload;
      try { payload = JSON.parse(event.data); } catch { return; }
      if (payload.type === 'hello') {
        setConnection('live');
        refreshBoard();
        setRoom((current) => current ? {
          ...current,
          online: payload.online ?? current.online,
          storage: payload.storage || current.storage,
          devices: Array.isArray(payload.devices) ? payload.devices : current.devices,
          settings: payload.settings || current.settings,
          limits: payload.limits ? { ...current.limits, ...payload.limits } : current.limits,
        } : current);
      } else if (payload.type === 'presence') {
        setRoom((current) => current ? {
          ...current,
          online: payload.online ?? current.online,
          devices: Array.isArray(payload.devices) ? payload.devices : current.devices,
          storage: payload.storage || current.storage,
        } : current);
      } else if (payload.type === 'settings-changed') {
        setRoom((current) => current ? {
          ...current,
          settings: payload.settings || current.settings,
          storage: payload.storage || current.storage,
          limits: payload.limits ? { ...current.limits, ...payload.limits } : current.limits,
        } : current);
        refreshBoard();
      }
      if (payload.type === 'file-updated' && payload.file) {
        setFiles((current) => current.map((file) => file.id === payload.file.id ? { ...file, ...payload.file } : file));
        setPreviewFile((current) => current?.id === payload.file.id ? { ...current, ...payload.file } : current);
      }
      if (payload.type === 'text-updated' && payload.text) {
        setTexts((current) => current.map((note) => note.id === payload.text.id ? { ...note, ...payload.text } : note));
      }
      if (payload.type === 'file-added' && payload.file) {
        setFiles((current) => [payload.file, ...current.filter((file) => file.id !== payload.file.id)]);
        setRoom((current) => current ? { ...current, storage: payload.storage || current.storage } : current);
        markFresh(payload.file.id);
      }
      if (payload.type === 'file-removed' && payload.id) {
        if (payload.name && !localDeleteIds.current.has(payload.id)) {
          addToast(payload.expired ? `Expired: ${payload.name}` : `Removed: ${payload.name}`, 'info');
        } else if (!localDeleteIds.current.has(payload.id)) {
          setFiles((current) => {
            const removed = current.find((file) => file.id === payload.id);
            if (removed) addToast(payload.expired ? `Expired: ${removed.name}` : `Removed: ${removed.name}`, 'info');
            return current;
          });
        }
        setFiles((current) => current.filter((file) => file.id !== payload.id));
        setRoom((current) => current ? { ...current, storage: payload.storage || current.storage } : current);
      }
      if (payload.type === 'text-added' && payload.text) {
        setTexts((current) => [payload.text, ...current.filter((note) => note.id !== payload.text.id)]);
        markFresh(payload.text.id);
      }
      if (payload.type === 'text-removed' && payload.id) {
        if (payload.name && !localDeleteIds.current.has(payload.id)) {
          addToast(payload.expired ? `Expired: ${payload.name}` : `Removed: ${payload.name}`, 'info');
        }
        setTexts((current) => current.filter((note) => note.id !== payload.id));
      }
    };
    source.onmessage = onMessage;
    source.onerror = () => {
      setConnection('reconnecting');
    };
    return () => {
      cancelled = true;
      source.close();
    };
  }, [status, addToast, markFresh]);

  async function handleJoin(event) {
    event.preventDefault();
    const cleanPin = pin.trim();
    if (!/^\d{4,12}$/.test(cleanPin)) {
      setPinError('Enter the PIN from the host screen (4 to 12 digits).');
      return;
    }
    setJoining(true);
    setPinError('');
    try {
      const response = await fetch('/api/session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-HouseDrop': '1' },
        body: JSON.stringify({ pin: cleanPin, device: device.trim() }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'That PIN is not right. Check the host screen and try again.');
      clearPinHash();
      try { localStorage.setItem('hd-device', device.trim()); } catch { /* session still works */ }
      setPin('');
      const roomResponse = await fetch('/api/room', { credentials: 'same-origin' });
      const roomData = await roomResponse.json();
      if (!roomResponse.ok || !roomData.authenticated) throw new Error('The session did not stick. Try the PIN again.');
      await enterRoom(roomData);
    } catch (error) {
      setPinError(error.message || 'That PIN is not right. Check the host screen and try again.');
      setStatus('gate');
    } finally {
      setJoining(false);
    }
  }

  async function uploadOne(file, uploadId, options = {}) {
    return new Promise((resolve, reject) => {
      const request = new XMLHttpRequest();
      let settled = false;
      const cleanup = () => uploadAborters.current.delete(uploadId);
      const fail = (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      };
      const succeed = (data) => {
        if (settled) return;
        settled = true;
        cleanup();
        resolve(data);
      };
      uploadAborters.current.set(uploadId, () => {
        try { request.abort(); } catch { fail(new Error('Upload canceled.')); }
      });
      request.open('POST', '/api/files');
      request.setRequestHeader('X-HouseDrop', '1');
      request.setRequestHeader('X-File-Name', encodeURIComponent(file.name || 'file'));
      request.setRequestHeader('X-File-Type', file.type || 'application/octet-stream');
      request.setRequestHeader('Content-Type', 'application/octet-stream');
      if (Number.isFinite(options.expiresInMinutes)) {
        request.setRequestHeader('X-Expires-Minutes', String(options.expiresInMinutes));
      }
      request.upload.onprogress = (event) => {
        if (!event.lengthComputable) return;
        const progress = Math.min(99, Math.round((event.loaded / event.total) * 100));
        setUploads((current) => current.map((upload) => upload.id === uploadId ? { ...upload, progress } : upload));
      };
      request.onerror = () => fail(new Error('The network dropped. Check you are still on the house Wi-Fi.'));
      request.onabort = () => {
        const error = new Error('Upload canceled.');
        error.name = 'AbortError';
        fail(error);
      };
      request.onload = () => {
        let data = {};
        try { data = JSON.parse(request.responseText); } catch { /* use the fallback below */ }
        if (request.status >= 200 && request.status < 300) {
          succeed(data);
        } else {
          fail(new Error(data.message || 'The upload did not land. Try again.'));
        }
      };
      try {
        request.send(file);
      } catch (error) {
        fail(error);
      }
    });
  }

  async function handleFiles(fileList) {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;
    const maxFileBytes = room?.limits?.maxFileBytes || 0;
    const accepted = incoming.filter((file) => {
      if (maxFileBytes && file.size > maxFileBytes) {
        addToast(`${file.name} is bigger than the ${formatBytes(maxFileBytes)} limit.`, 'error');
        return false;
      }
      return true;
    });
    if (!accepted.length) return;
    const guestCollectNow = Boolean(room?.settings?.collectOnly && !room?.host);
    const expiry = normalizeExpiryChoice(uploadExpiry);
    const queued = accepted.map((file) => ({ file, uploadId: uid() }));
    setUploads((current) => [
      ...current,
      ...queued.map(({ file, uploadId }) => ({ id: uploadId, name: file.name, size: file.size, progress: 0, state: 'waiting' })),
    ]);
    for (const { file, uploadId } of queued) {
      if (canceledUploads.current.has(uploadId)) {
        canceledUploads.current.delete(uploadId);
        continue;
      }
      setUploads((current) => current.map((upload) => upload.id === uploadId ? { ...upload, state: 'uploading' } : upload));
      try {
        const result = await uploadOne(file, uploadId, expiry === '' ? {} : { expiresInMinutes: Number(expiry) });
        if (result.file) {
          if (!guestCollectNow) {
            setFiles((current) => [result.file, ...current.filter((item) => item.id !== result.file.id)]);
            markFresh(result.file.id);
          }
          setRoom((current) => current ? { ...current, storage: result.storage || current.storage } : current);
          addToast(guestCollectNow ? `${result.file.name} sent to the Drop Box` : `Added ${result.file.name}`);
        } else if (result.storage) {
          setRoom((current) => current ? { ...current, storage: result.storage } : current);
        }
        setUploads((current) => current.map((upload) => upload.id === uploadId ? { ...upload, progress: 100, state: 'done' } : upload));
        window.setTimeout(() => setUploads((current) => current.filter((upload) => upload.id !== uploadId)), 2200);
      } catch (error) {
        if (error?.name === 'AbortError') {
          canceledUploads.current.delete(uploadId);
          setUploads((current) => current.filter((upload) => upload.id !== uploadId));
          continue;
        }
        setUploads((current) => current.map((upload) => upload.id === uploadId ? { ...upload, state: 'error', error: error.message || 'Upload failed.' } : upload));
        addToast(error.message || 'The upload did not land.', 'error');
      } finally {
        uploadAborters.current.delete(uploadId);
      }
    }
  }
  handleFilesRef.current = handleFiles;

  function handleCancelUpload(uploadId) {
    canceledUploads.current.add(uploadId);
    const abort = uploadAborters.current.get(uploadId);
    if (abort) abort();
    uploadAborters.current.delete(uploadId);
    setUploads((current) => current.filter((upload) => upload.id !== uploadId));
  }

  useEffect(() => {
    if (!selectMode) {
      setSelectedIds((current) => current.size ? new Set() : current);
      return;
    }
    const valid = new Set([...files.map((file) => file.id), ...texts.map((note) => note.id)]);
    setSelectedIds((current) => {
      const next = new Set([...current].filter((id) => valid.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [files, texts, selectMode]);

  useEffect(() => {
    setSelectedIds((current) => current.size ? new Set() : current);
  }, [query, filter]);

  useEffect(() => {
    if (guestCollect) {
      setFiles([]);
      setTexts([]);
      setSelectedIds(new Set());
      setSelectMode(false);
      setPreviewFile(null);
      setBulkConfirm(false);
      setFilter('all');
      setQuery('');
    }
  }, [guestCollect]);

  useEffect(() => {
    if (status !== 'ready') return undefined;
    let dragDepth = 0;
    const hasFiles = (event) => Array.from(event.dataTransfer?.types || []).includes('Files');
    const onPaste = (event) => {
      const clipboard = event.clipboardData;
      if (!clipboard) return;
      const fromItems = Array.from(clipboard.items || [])
        .filter((item) => item.kind === 'file')
        .map((item) => item.getAsFile())
        .filter(Boolean);
      const fromFiles = Array.from(clipboard.files || []);
      const incoming = fromItems.length ? fromItems : fromFiles;
      if (!incoming.length) return;
      event.preventDefault();
      handleFilesRef.current?.(incoming);
    };
    const onDragEnter = (event) => {
      if (!hasFiles(event)) return;
      dragDepth += 1;
      setIsDragging(true);
    };
    const onDragOver = (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
      setIsDragging(true);
    };
    const onDragLeave = (event) => {
      if (!hasFiles(event)) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) setIsDragging(false);
    };
    const onDrop = (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      dragDepth = 0;
      setIsDragging(false);
      if (event.dataTransfer?.files?.length) handleFilesRef.current?.(event.dataTransfer.files);
    };
    window.addEventListener('paste', onPaste);
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('paste', onPaste);
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [status]);

  useEffect(() => {
    if (status !== 'ready') return undefined;
    const onKeyDown = (event) => {
      const target = event.target;
      const editable = target instanceof HTMLElement && (target.matches('input, textarea, select, [contenteditable="true"]') || target.isContentEditable);
      const meta = event.metaKey || event.ctrlKey;
      if (!guestCollect && meta && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select?.();
        return;
      }
      if (event.altKey || meta) return;
      if (event.key === 'Escape') {
        if (document.querySelector('dialog[open]')) return;
        if (document.activeElement === searchInputRef.current) {
          if (query) setQuery('');
          else searchInputRef.current?.blur();
          event.preventDefault();
        }
        return;
      }
      if (editable || document.querySelector('dialog[open]')) return;
      if (!guestCollect && event.key === '/') {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select?.();
        return;
      }
      if (event.key === '?') {
        event.preventDefault();
        setShortcutsOpen(true);
        return;
      }
      const lower = event.key.toLowerCase();
      if (lower === 'u') {
        event.preventDefault();
        setComposerMode('files');
        window.setTimeout(() => fileInputRef.current?.click(), 0);
        return;
      }
      if (!guestCollect && lower === 'n') {
        event.preventDefault();
        setComposerMode('text');
        window.setTimeout(() => {
          const input = document.getElementById('text-body');
          input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          input?.focus();
        }, 0);
        return;
      }
      if (!guestCollect && lower === 's') {
        event.preventDefault();
        setSelectMode((current) => !current);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [status, guestCollect, query]);

  async function handleDelete(file) {
    setConfirmFile(null);
    setPreviewFile((current) => (current?.id === file.id ? null : current));
    localDeleteIds.current.add(file.id);
    let cleanupMs = 9000;
    try {
      const response = await fetch(`/api/files/${encodeURIComponent(file.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'X-HouseDrop': '1' },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 404) {
          setFiles((current) => current.filter((item) => item.id !== file.id));
          return;
        }
        throw new Error(data.message || 'Could not delete that file.');
      }
      setFiles((current) => current.filter((item) => item.id !== file.id));
      setRoom((current) => current ? { ...current, storage: data.storage || current.storage } : current);
      const undoWindowMs = Number(data.undoWindowMs) || 0;
      if (undoWindowMs > 0) {
        cleanupMs = undoWindowMs + 1000;
        addToast(`Deleted ${file.name}`, 'ok', {
          duration: undoWindowMs + 400,
          action: { label: 'Undo', onClick: () => handleUndo(file) },
        });
      } else {
        addToast(`Deleted ${file.name}`);
      }
    } catch (error) {
      addToast(error.message || 'Could not delete that file.', 'error');
    } finally {
      window.setTimeout(() => localDeleteIds.current.delete(file.id), cleanupMs);
    }
  }

  async function handleUndo(file) {
    try {
      const response = await fetch(`/api/files/${encodeURIComponent(file.id)}/restore`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-HouseDrop': '1' },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Could not restore that file.');
      const restored = data.file || file;
      setFiles((current) => [restored, ...current.filter((item) => item.id !== restored.id)]);
      setRoom((current) => current ? { ...current, storage: data.storage || current.storage } : current);
      markFresh(restored.id);
      addToast(`Restored ${restored.name}`);
    } catch (error) {
      addToast(error.message || 'Could not restore that file.', 'error');
    }
  }

  async function handleShareText({ name, text, expiresInMinutes }) {
    if (sharingText) return false;
    setSharingText(true);
    try {
      const payload = { name, text };
      if (expiresInMinutes !== null && expiresInMinutes !== undefined) payload.expiresInMinutes = expiresInMinutes;
      const response = await fetch('/api/texts', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-HouseDrop': '1' },
        body: JSON.stringify(payload),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Could not share that text.');
      const note = data.text;
      setTexts((current) => [note, ...current.filter((item) => item.id !== note.id)]);
      if (data.limits) {
        setRoom((current) => current ? { ...current, limits: { ...current.limits, ...data.limits } } : current);
      }
      markFresh(note.id);
      addToast(note.name === 'Shared text' ? 'Shared a note' : `Shared ${note.name}`);
      return true;
    } catch (error) {
      addToast(error.message || 'Could not share that text.', 'error');
      return false;
    } finally {
      setSharingText(false);
    }
  }

  async function handleCopyText(note) {
    const ok = await copyText(note.text);
    if (ok) addToast(`Copied ${note.name}`);
    else addToast('Copy is blocked here. Select the text and copy it.', 'error');
    return ok;
  }

  async function handlePinFile(file, pinned) {
    try {
      const response = await fetch(`/api/files/${encodeURIComponent(file.id)}/pin`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-HouseDrop': '1' },
        body: JSON.stringify({ pinned }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Could not update that pin.');
      const updated = data.file;
      if (updated) {
        setFiles((current) => current.map((item) => item.id === updated.id ? { ...item, ...updated } : item));
        setPreviewFile((current) => current?.id === updated.id ? { ...current, ...updated } : current);
      }
      addToast(pinned ? `Pinned ${file.name}` : `Unpinned ${file.name}`);
    } catch (error) {
      addToast(error.message || 'Could not update that pin.', 'error');
    }
  }

  async function handlePinText(note, pinned) {
    try {
      const response = await fetch(`/api/texts/${encodeURIComponent(note.id)}/pin`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-HouseDrop': '1' },
        body: JSON.stringify({ pinned }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Could not update that pin.');
      const updated = data.text;
      if (updated) {
        setTexts((current) => current.map((item) => item.id === updated.id ? { ...item, ...updated } : item));
      }
      addToast(pinned ? `Pinned ${note.name}` : `Unpinned ${note.name}`);
    } catch (error) {
      addToast(error.message || 'Could not update that pin.', 'error');
    }
  }

  async function handleCopyChecksum(file) {
    try {
      let hash = file.sha256;
      if (!hash) {
        const response = await fetch(`/api/files/${encodeURIComponent(file.id)}/checksum`, {
          credentials: 'same-origin',
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.message || 'Could not compute that checksum.');
        hash = data.sha256 || '';
        if (!hash) throw new Error('No checksum came back for that file.');
        setFiles((current) => current.map((item) => item.id === file.id ? { ...item, sha256: hash } : item));
        setPreviewFile((current) => current?.id === file.id ? { ...current, sha256: hash } : current);
      }
      const ok = await copyText(hash);
      if (ok) addToast(`Copied SHA-256 for ${file.name}`);
      else addToast('Copy is blocked here. Select the digest and copy it.', 'error');
    } catch (error) {
      addToast(error.message || 'Could not copy that checksum.', 'error');
    }
  }

  async function handleBulkDelete(entries) {
    setBulkConfirm(false);
    const fileEntries = entries.filter((entry) => entry.type === 'file');
    const noteEntries = entries.filter((entry) => entry.type === 'note');
    if (!fileEntries.length && !noteEntries.length) return;
    const ids = new Set(entries.map((entry) => entry.item.id));
    for (const entry of entries) localDeleteIds.current.add(entry.item.id);
    const requests = [
      ...fileEntries.map((entry) => fetch(`/api/files/${encodeURIComponent(entry.item.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'X-HouseDrop': '1' },
      }).then(async (response) => ({ entry, response, data: await response.json().catch(() => ({})) }))),
      ...noteEntries.map((entry) => fetch(`/api/texts/${encodeURIComponent(entry.item.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'X-HouseDrop': '1' },
      }).then(async (response) => ({ entry, response, data: await response.json().catch(() => ({})) }))),
    ];
    let results;
    try {
      results = await Promise.all(requests);
    } catch {
      for (const id of ids) localDeleteIds.current.delete(id);
      addToast('Could not reach the room to delete those items.', 'error');
      return;
    }
    let failed = 0;
    for (const { entry, response } of results) {
      if (!response.ok && response.status !== 404) {
        failed += 1;
        continue;
      }
      if (entry.type === 'file') setFiles((current) => current.filter((item) => item.id !== entry.item.id));
      else setTexts((current) => current.filter((item) => item.id !== entry.item.id));
    }
    setSelectedIds(new Set());
    try {
      const storageResponse = await fetch('/api/files', { credentials: 'same-origin' });
      const storageData = await storageResponse.json().catch(() => ({}));
      if (storageResponse.ok && storageData.storage) {
        setRoom((current) => current ? { ...current, storage: storageData.storage } : current);
      }
    } catch {
      // The SSE reconcile will bring the storage total back.
    }
    if (failed) addToast(`Deleted ${entries.length - failed} items; ${failed} could not be removed.`, 'error');
    else addToast(`Deleted ${entries.length} ${entries.length === 1 ? 'item' : 'items'}`);
    window.setTimeout(() => {
      for (const id of ids) localDeleteIds.current.delete(id);
    }, 6000);
  }

  async function handleDeleteText(note) {
    setConfirmText(null);
    localDeleteIds.current.add(note.id);
    try {
      const response = await fetch(`/api/texts/${encodeURIComponent(note.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'X-HouseDrop': '1' },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        if (response.status === 404) {
          setTexts((current) => current.filter((item) => item.id !== note.id));
          return;
        }
        throw new Error(data.message || 'Could not delete that text.');
      }
      setTexts((current) => current.filter((item) => item.id !== note.id));
      addToast(`Deleted ${note.name}`);
    } catch (error) {
      addToast(error.message || 'Could not delete that text.', 'error');
    } finally {
      window.setTimeout(() => localDeleteIds.current.delete(note.id), 6000);
    }
  }

  async function handleRotatePin() {
    if (rotatingPin) return;
    setRotatingPin(true);
    try {
      const response = await fetch('/api/host/rotate-pin', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-HouseDrop': '1' },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Could not change the PIN.');
      setRoom((current) => current ? {
        ...current,
        pin: data.pin,
        joinUrl: data.joinUrl,
        qrDataUrl: data.qrDataUrl,
        lanUrls: data.lanUrls || current.lanUrls,
      } : current);
      addToast('PIN changed. Old guest sessions are signed out.');
    } catch (error) {
      addToast(error.message || 'Could not change the PIN.', 'error');
    } finally {
      setRotatingPin(false);
    }
  }

  async function handleSaveSettings(next) {
    if (savingSettings) return false;
    setSavingSettings(true);
    setSettingsError('');
    try {
      const response = await fetch('/api/host/settings', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-HouseDrop': '1' },
        body: JSON.stringify({
          autoDeleteMinutes: next.autoDeleteMinutes,
          maxFileBytes: Math.round(next.maxFileMB * 1024 * 1024),
          maxStorageBytes: Math.round(next.maxStorageMB * 1024 * 1024),
          maxTextBytes: Math.round(next.maxTextKB * 1024),
          collectOnly: Boolean(next.collectOnly),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'Could not save settings.');
      setRoom((current) => current ? {
        ...current,
        settings: data.settings || current.settings,
        storage: data.storage || current.storage,
        limits: data.limits ? { ...current.limits, ...data.limits } : current.limits,
      } : current);
      addToast('Settings saved for the room');
      return true;
    } catch (error) {
      setSettingsError(error.message || 'Could not save settings.');
      return false;
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleLeave() {
    try {
      await fetch('/api/session/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-HouseDrop': '1' },
      });
    } catch {
      // Leaving locally still works if the network blips.
    }
    for (const timer of toastTimers.current.values()) window.clearTimeout(timer);
    toastTimers.current.clear();
    localDeleteIds.current.clear();
    for (const abort of uploadAborters.current.values()) abort();
    uploadAborters.current.clear();
    canceledUploads.current.clear();
    setRoom(null);
    setFiles([]);
    setTexts([]);
    setUploads([]);
    setQuery('');
    setFilter('all');
    setSort('newest');
    setSelectMode(false);
    setSelectedIds(new Set());
    setUploadExpiry('');
    setShortcutsOpen(false);
    setBulkConfirm(false);
    setConfirmFile(null);
    setConfirmText(null);
    setSettingsError('');
    setToasts([]);
    setPin('');
    setPinError('');
    setConnection('connecting');
    setStatus('gate');
  }

  const dismissUpload = (id) => setUploads((current) => current.filter((upload) => upload.id !== id));

  const PreviewDialog = features.preview?.enabled ? features.preview.Dialog : null;
  const ThemeToggle = features.theme?.enabled ? features.theme.Toggle : null;
  const UploadQueue = features.uploadQueue?.enabled ? features.uploadQueue.Queue : null;
  const StorageMeter = features.storageMeter?.enabled ? features.storageMeter.Meter : null;
  const CopyInviteButton = features.copyInvite?.enabled ? features.copyInvite.Button : null;
  const BoardTools = features.boardTools?.enabled ? features.boardTools.Tools : null;
  const BulkBar = features.boardTools?.enabled ? features.boardTools.BulkBar : null;
  const UploadOptions = features.boardTools?.enabled ? features.boardTools.UploadOptions : null;
  const DropBoxBanner = features.boardTools?.enabled ? features.boardTools.DropBoxBanner : null;
  const ShortcutsDialog = features.shortcuts?.enabled ? features.shortcuts.Dialog : null;
  const previewsEnabled = Boolean(PreviewDialog);
  const storage = room?.storage;
  const storageFull = Boolean(storage && storage.limitBytes > 0 && storage.usedBytes >= storage.limitBytes);
  const storageNearFull = Boolean(storage && storage.limitBytes > 0 && !storageFull && storage.usedBytes / storage.limitBytes >= 0.9);
  const boardView = applyBoardView({ files, texts, query, filter, sort });
  const selectedFiles = files.filter((file) => selectedIds.has(file.id));
  const selectedTexts = texts.filter((note) => selectedIds.has(note.id));
  const selectedEntries = [
    ...selectedFiles.map((item) => ({ key: `file:${item.id}`, type: 'file', item })),
    ...selectedTexts.map((item) => ({ key: `note:${item.id}`, type: 'note', item })),
  ];
  const selectedCount = selectedEntries.length;
  const selectedFileCount = selectedFiles.length;
  const allSelected = boardView.entries.length > 0 && boardView.entries.every((entry) => selectedIds.has(entry.item.id));
  const bundleHref = selectedFileCount > 0
    ? `/api/files/bundle?ids=${encodeURIComponent(selectedFiles.map((file) => file.id).join(','))}`
    : '#';
  const bulkItems = bulkConfirm ? selectedEntries : [];
  const clearFilters = () => { setQuery(''); setFilter('all'); };
  const toggleSelected = (id) => {
    setSelectedIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleSelectMode = () => setSelectMode((current) => !current);
  const selectAllVisible = () => {
    if (allSelected) {
      setSelectedIds(new Set());
      return;
    }
    setSelectedIds(new Set(boardView.entries.map((entry) => entry.item.id)));
  };
  const exitSelection = () => {
    setSelectedIds(new Set());
    setSelectMode(false);
  };

  return (
    <div className="app-shell">
      <Header room={room} themeToggle={ThemeToggle ? <ThemeToggle theme={theme} onChange={setTheme} /> : null} connection={connection} onLeave={handleLeave} />

      {status === 'loading' ? (
        <section className="center-stage">
          <div className="splash-card" role="status">
            <div className="splash-logo"><LogoMark size={48} /></div>
            <p>Opening the room…</p>
          </div>
        </section>
      ) : null}

      {status === 'error' ? (
        <section className="center-stage">
          <div className="gate-card">
            <h1>The board is unavailable</h1>
            <p className="lede">{fatal}</p>
            <button type="button" className="btn btn-primary" onClick={boot}>Try again</button>
          </div>
        </section>
      ) : null}

      {status === 'gate' ? (
        <JoinGate pin={pin} setPin={setPin} device={device} setDevice={setDevice} error={pinError} busy={joining} onSubmit={handleJoin} />
      ) : null}

      {status === 'ready' ? (
        <main className="site-main">
          <div className={`board-layout ${room?.host ? 'with-invite' : ''}`}>
            {room?.host ? (
              <InviteCard
                room={room}
                copyButton={CopyInviteButton ? <CopyInviteButton joinUrl={room.joinUrl} onToast={addToast} /> : null}
                onRotate={handleRotatePin}
                rotating={rotatingPin}
              />
            ) : null}
            <div className="board-main">
              <div className="board-head">
                <div className="board-heading">
                  <h1 className="board-title">
                    {guestCollect ? 'Drop Box' : 'Room board'}
                    {!guestCollect ? <span className="count-chip">{boardView.totalCount}</span> : null}
                  </h1>
                  <p className="room-sub">
                    {guestCollect
                      ? 'Upload files for the host. The board and shared text stay hidden.'
                      : 'Files and notes shared on this Wi-Fi appear here for everyone.'}
                  </p>
                </div>
                <div className="board-meta">
                  <div className="manifest-strip" role="status" aria-live="polite">
                    <span className={`manifest-live${connection === 'live' ? '' : ' is-reconnecting'}`}>
                      <span className="live-dot" aria-hidden="true" />
                      {connection === 'live' ? 'Live' : connection === 'reconnecting' ? 'Reconnecting' : 'Connecting'}
                    </span>
                    <span className="manifest-sep" aria-hidden="true">/</span>
                    <span>{room?.host ? 'Host' : 'Guest'}</span>
                    <span className="manifest-sep" aria-hidden="true">/</span>
                    <span>{roomPresenceCount(room)} in room</span>
                    <span className="manifest-sep" aria-hidden="true">/</span>
                    <span>{isCollectMode ? 'Drop Box on' : 'Board open'}</span>
                  </div>
                  {!guestCollect && StorageMeter ? <StorageMeter storage={room?.storage} compact /> : null}
                </div>
              </div>
              {isCollectMode && DropBoxBanner ? <DropBoxBanner host={Boolean(room?.host)} /> : null}
              <div className="composer-panel panel">
                {!guestCollect ? (
                  <div
                    className="composer-tabs"
                    role="tablist"
                    aria-label="What to share"
                    onKeyDown={(event) => {
                      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
                      event.preventDefault();
                      const next = composerMode === 'files' ? 'text' : 'files';
                      setComposerMode(next);
                      window.setTimeout(() => document.getElementById(`composer-tab-${next}`)?.focus(), 0);
                    }}
                  >
                    <button
                      type="button"
                      id="composer-tab-files"
                      role="tab"
                      aria-selected={composerMode === 'files'}
                      aria-controls="composer-files"
                      tabIndex={composerMode === 'files' ? 0 : -1}
                      className={`composer-tab${composerMode === 'files' ? ' is-active' : ''}`}
                      onClick={() => setComposerMode('files')}
                    >
                      Files
                    </button>
                    <button
                      type="button"
                      id="composer-tab-text"
                      role="tab"
                      aria-selected={composerMode === 'text'}
                      aria-controls="composer-text"
                      tabIndex={composerMode === 'text' ? 0 : -1}
                      className={`composer-tab${composerMode === 'text' ? ' is-active' : ''}`}
                      onClick={() => setComposerMode('text')}
                    >
                      Text or key
                    </button>
                  </div>
                ) : null}
                <div
                  id="composer-files"
                  className="composer-body"
                  role={guestCollect ? undefined : 'tabpanel'}
                  aria-labelledby={guestCollect ? undefined : 'composer-tab-files'}
                  hidden={!guestCollect && composerMode !== 'files'}
                >
                  <DropZone onFiles={handleFiles} isDragging={isDragging} setIsDragging={setIsDragging} maxFileBytes={room?.limits?.maxFileBytes || 0} inputRef={fileInputRef} />
                  {UploadOptions ? (
                    <UploadOptions
                      value={uploadExpiry}
                      onChange={(value) => setUploadExpiry(normalizeExpiryChoice(value))}
                      showTextHint={!guestCollect}
                    />
                  ) : null}
                </div>
                {!guestCollect ? (
                  <div
                    id="composer-text"
                    className="composer-body"
                    role="tabpanel"
                    aria-labelledby="composer-tab-text"
                    hidden={composerMode !== 'text'}
                  >
                    <TextComposer onShare={handleShareText} maxTextBytes={room?.limits?.maxTextBytes || 8192} sharing={sharingText} />
                  </div>
                ) : null}
              </div>
              {storageFull ? (
                <div className="full-banner" role="status">
                  <IconAlert width="20" height="20" />
                  <div>
                    <strong>The board is full.</strong>
                    <span>Delete a file to make room for new uploads.</span>
                  </div>
                </div>
              ) : storageNearFull ? (
                <div className="full-banner is-near" role="status">
                  <IconAlert width="20" height="20" />
                  <div>
                    <strong>The board is almost full.</strong>
                    <span>Delete a file to make room for new uploads.</span>
                  </div>
                </div>
              ) : null}
              {UploadQueue ? <UploadQueue uploads={uploads} onDismiss={dismissUpload} onCancel={handleCancelUpload} /> : null}
              {!guestCollect ? (
                <>
                  {BoardTools ? (
                    <BoardTools
                      query={query}
                      setQuery={setQuery}
                      filter={filter}
                      setFilter={setFilter}
                      sort={sort}
                      setSort={setSort}
                      matchedCount={boardView.matchedCount}
                      totalCount={boardView.totalCount}
                      isFiltered={boardView.isFiltered}
                      selectMode={selectMode}
                      onToggleSelectMode={toggleSelectMode}
                      onOpenShortcuts={() => setShortcutsOpen(true)}
                      searchInputRef={searchInputRef}
                    />
                  ) : null}
                  {BulkBar && selectMode ? (
                    <BulkBar
                      selectedCount={selectedCount}
                      selectedFileCount={selectedFileCount}
                      allSelected={allSelected}
                      onSelectAll={selectAllVisible}
                      onClear={exitSelection}
                      onDelete={() => { if (selectedCount > 0) setBulkConfirm(true); }}
                      bundleHref={bundleHref}
                    />
                  ) : null}
                  {boardView.matchedCount > 0 ? (
                    <div className="file-grid board-stream">
                      {boardView.entries.map((entry) => (
                        entry.type === 'note' ? (
                          <TextCard
                            key={entry.key}
                            note={entry.item}
                            onDelete={setConfirmText}
                            onCopy={handleCopyText}
                            onPin={handlePinText}
                            isNew={freshIds.has(entry.item.id)}
                            selectable={selectMode}
                            selected={selectedIds.has(entry.item.id)}
                            onToggleSelect={toggleSelected}
                          />
                        ) : (
                          <FileCard
                            key={entry.key}
                            file={entry.item}
                            onPreview={setPreviewFile}
                            onDelete={setConfirmFile}
                            onPin={handlePinFile}
                            onCopyChecksum={handleCopyChecksum}
                            previewsEnabled={previewsEnabled}
                            isNew={freshIds.has(entry.item.id)}
                            selectable={selectMode}
                            selected={selectedIds.has(entry.item.id)}
                            onToggleSelect={toggleSelected}
                          />
                        )
                      ))}
                    </div>
                  ) : boardView.totalCount > 0 ? (
                    <EmptySearch onClear={clearFilters} />
                  ) : (
                    <EmptyBoard />
                  )}
                </>
              ) : null}
            </div>
            {room?.host ? (
              <div className="side-stack">
                <SettingsCard
                  settings={room.settings}
                  storage={room.storage}
                  saving={savingSettings}
                  error={settingsError}
                  onSave={handleSaveSettings}
                />
              </div>
            ) : null}
          </div>
          <footer className="site-footer">
            {guestCollect ? (
              <span><IconLock width="16" height="16" /> Drop Box mode: uploads go to the host only. The board and shared text are hidden.</span>
            ) : (
              <>
                <span><IconLock width="16" height="16" /> House Wi-Fi only. No cloud, no account, no upload to the internet.</span>
                <span>{isCollectMode ? 'Drop Box is on: guests can upload only. Your board stays visible to you.' : 'Anyone in the room can add, copy, or remove files and text.'}</span>
              </>
            )}
          </footer>
        </main>
      ) : null}

      <ConfirmDialog
        item={confirmFile || confirmText}
        items={bulkItems}
        kind={confirmText ? 'text' : 'file'}
        onCancel={() => { setConfirmFile(null); setConfirmText(null); setBulkConfirm(false); }}
        onConfirm={(target) => {
          if (bulkConfirm) {
            handleBulkDelete(target);
          } else if (confirmText) {
            handleDeleteText(target);
          } else {
            handleDelete(target);
          }
        }}
      />
      {PreviewDialog ? (
        <PreviewDialog
          file={previewFile}
          onClose={() => setPreviewFile(null)}
          onDelete={(file) => { setPreviewFile(null); setConfirmFile(file); }}
          onPin={handlePinFile}
          onCopyChecksum={handleCopyChecksum}
        />
      ) : null}
      {ShortcutsDialog ? (
        <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} guestCollect={guestCollect} />
      ) : null}
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
