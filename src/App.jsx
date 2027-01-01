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
  IconImage,
  IconLock,
  IconPdf,
  IconSparkle,
  IconSun,
  IconTrash,
  IconUpload,
  IconVideo,
  IconWifi,
  LogoMark,
} from './icons.jsx';
import { features } from './features.js';
import { copyText } from './clipboard.js';
import { getFocusable, trapTabFocus } from './focus.js';
import { TextCard, TextComposer } from './TextShare.jsx';
import { SettingsCard } from './SettingsCard.jsx';
import { formatBytes, timeAgo, timeUntil } from './util.js';

const MAX_PIN = 12;

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

function fileKind(file) {
  const name = String(file.name || '').toLowerCase();
  const dot = name.lastIndexOf('.');
  const ext = dot >= 0 ? name.slice(dot + 1) : '';
  const mime = String(file.mime || '').toLowerCase();
  if (mime.startsWith('image/') || ['png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'svg', 'heic', 'bmp'].includes(ext)) return 'image';
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf';
  if (['zip', 'rar', '7z', 'tar', 'gz', 'tgz', 'bz2', 'xz'].includes(ext)) return 'archive';
  if (mime.startsWith('video/') || ['mp4', 'mov', 'webm', 'mkv', 'avi', 'm4v'].includes(ext)) return 'video';
  if (mime.startsWith('audio/') || ['mp3', 'wav', 'flac', 'm4a', 'ogg', 'aac'].includes(ext)) return 'audio';
  if (['txt', 'md', 'markdown', 'json', 'csv', 'tsv', 'log', 'yml', 'yaml', 'xml', 'ini', 'conf', 'js', 'mjs', 'ts', 'tsx', 'jsx', 'css', 'html', 'htm', 'sh', 'env', 'py', 'go', 'rs', 'java', 'c', 'cpp', 'h'].includes(ext)) return 'text';
  return 'other';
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

function fileExt(file) {
  const name = String(file.name || '');
  const dot = name.lastIndexOf('.');
  if (dot < 1 || dot === name.length - 1) return 'FILE';
  const ext = name.slice(dot + 1).replace(/[^a-z0-9]/gi, '').slice(0, 4).toUpperCase();
  return ext || 'FILE';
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

function Header({ room, themeToggle, connection, onLeave }) {
  return (
    <header className="site-header">
      <div className="brand-lockup">
        <LogoMark size={52} className="brand-logo" />
        <div>
          <div className="brand-word">HouseDrop</div>
          <div className="brand-tag">the house Wi-Fi drop box</div>
        </div>
      </div>
      <div className="header-tools">
        {room?.authenticated ? (
          <span className={`pill ${connection === 'live' ? 'pill-live' : 'pill-reconnecting'}`} role="status">
            <span className={`live-dot${connection === 'live' ? '' : ' is-reconnecting'}`} aria-hidden="true" />
            {connection === 'live'
              ? (room.online > 1 ? `${room.online} open` : 'you are here')
              : connection === 'reconnecting'
                ? 'reconnecting...'
                : 'connecting live...'}
          </span>
         ) : null}
        {room?.authenticated && !room.host ? (
          <button type="button" className="pill leave-button" onClick={onLeave}>Leave room</button>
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
      <div className="gate-card sticker-card">
        <div className="gate-art" aria-hidden="true">
          <div className="gate-sun">
            <IconSun width="32" height="32" />
          </div>
          <LogoMark size={128} />
        </div>
        <p className="eyebrow">YOU ARE ON THE HOUSE WI-FI</p>
        <h1>Come into the house drop.</h1>
        <p className="lede">Ask the host for the PIN, or scan the QR on their screen. No account. No cloud. Just this house.</p>
        {busy ? (
          <div className="join-loading" role="status" aria-live="polite">
            <span className="join-spinner" aria-hidden="true" />
            <p>Joining the house drop...</p>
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
  return (
    <aside className="invite-card sticker-card" aria-label="Invite people on this Wi-Fi">
      <div className="invite-heading">
        <span className="sticker-label">INVITE</span>
        <IconSparkle width="24" height="24" />
      </div>
      <h2>Scan or type the PIN.</h2>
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
          <span className="sticker-label">IN THE ROOM</span>
          <span>{devices.length || room.online || 0} {devices.length === 1 ? 'device' : 'devices'}</span>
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

function DropZone({ onFiles, isDragging, setIsDragging, maxFileBytes }) {
  const inputRef = useRef(null);
  const openPicker = () => inputRef.current?.click();
  return (
    <div
      className={`drop-zone sticker-card ${isDragging ? 'is-dragging' : ''}`}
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
      <div className="drop-sticker" aria-hidden="true">
        <IconUpload width="40" height="40" />
      </div>
      <div className="drop-copy">
        <p className="eyebrow">ADD TO THE BOARD</p>
        <h2>{isDragging ? 'Let it drop!' : 'Drop anything here.'}</h2>
        <p>Or tap to choose files from this device. Any file type, up to {formatBytes(maxFileBytes)} each.</p>
      </div>
      <span className="browse-pill">Choose files</span>
    </div>
  );
}

function FileCard({ file, onPreview, onDelete, previewsEnabled, isNew }) {
  const kind = fileKind(file);
  const tilt = ((parseInt(file.id.slice(-2), 16) % 5) - 2) * 1.25;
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
    <article className={`file-card sticker-card${isNew ? ' is-new' : ''}`} style={{ '--tilt': `${tilt}deg` }}>
      {hasPreview ? (
        <button type="button" className="file-peek" onClick={() => onPreview(file)} aria-label={`Preview ${file.name}`}>
          {previewContent}
        </button>
      ) : (
        <div className="file-peek">{previewContent}</div>
      )}
      <div className="file-body">
        <h3 className="file-name" title={file.name}>{file.name}</h3>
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
        </p>
        <div className="file-actions">
          {hasPreview ? (
            <button type="button" className="icon-button" onClick={() => onPreview(file)} aria-label={`Preview ${file.name}`} title="Preview">
              <IconEye width="19" height="19" />
            </button>
          ) : null}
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
      <div className="empty-sticker" aria-hidden="true"><LogoMark size={72} /></div>
      <div>
        <p className="eyebrow">NOTHING PINNED YET</p>
        <h2>The board is empty.</h2>
        <p>Drop a file or share a key above. It appears here and on every other screen the second it lands.</p>
      </div>
    </div>
  );
}

function ConfirmDialog({ item, kind = 'file', onCancel, onConfirm }) {
  const dialogRef = useRef(null);
  const previousFocusRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (item && !dialog.open) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
      const items = getFocusable(dialog);
      (items[0] || dialog).focus();
    } else if (!item) {
      if (dialog.open) dialog.close();
      const previous = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previous?.isConnected) previous.focus();
    }
  }, [item]);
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
      {item ? (
        <div className="modal-card sticker-card">
          <div className="modal-icon danger-tint" aria-hidden="true"><IconTrash width="34" height="34" /></div>
          <p className="eyebrow">REMOVE FROM THE BOARD</p>
          <h2 id="confirm-title">{kind === 'text' ? 'Delete this text?' : 'Delete this file?'}</h2>
          <p className="modal-file-name">{item.name}</p>
          <p className="modal-copy">
            {kind === 'text'
              ? 'This removes the text for everyone on the house Wi-Fi.'
              : 'This removes the file for everyone on the house Wi-Fi. You can undo it for a few seconds.'}
          </p>
          <div className="modal-actions">
            <button type="button" className="btn" onClick={onCancel}>Keep it</button>
            <button type="button" className="btn btn-danger" onClick={() => onConfirm(item)}>
              {kind === 'text' ? 'Delete text' : 'Delete file'}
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
  const localDeleteIds = useRef(new Set());
  const toastTimers = useRef(new Map());
  const freshTimers = useRef(new Map());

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

  async function uploadOne(file, uploadId) {
    return new Promise((resolve, reject) => {
      const request = new XMLHttpRequest();
      request.open('POST', '/api/files');
      request.setRequestHeader('X-HouseDrop', '1');
      request.setRequestHeader('X-File-Name', encodeURIComponent(file.name || 'file'));
      request.setRequestHeader('X-File-Type', file.type || 'application/octet-stream');
      request.setRequestHeader('Content-Type', 'application/octet-stream');
      request.upload.onprogress = (event) => {
        if (!event.lengthComputable) return;
        const progress = Math.min(99, Math.round((event.loaded / event.total) * 100));
        setUploads((current) => current.map((upload) => upload.id === uploadId ? { ...upload, progress } : upload));
      };
      request.onerror = () => reject(new Error('The network dropped. Check you are still on the house Wi-Fi.'));
      request.onload = () => {
        let data = {};
        try { data = JSON.parse(request.responseText); } catch { /* use the fallback below */ }
        if (request.status >= 200 && request.status < 300) {
          resolve(data);
        } else {
          reject(new Error(data.message || 'The upload did not land. Try again.'));
        }
      };
      request.send(file);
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
    for (const file of accepted) {
      const uploadId = uid();
      setUploads((current) => [...current, { id: uploadId, name: file.name, size: file.size, progress: 0, state: 'uploading' }]);
      try {
        const result = await uploadOne(file, uploadId);
        if (result.file) {
          setFiles((current) => [result.file, ...current.filter((item) => item.id !== result.file.id)]);
          setRoom((current) => current ? { ...current, storage: result.storage || current.storage } : current);
          markFresh(result.file.id);
          addToast(`Added ${result.file.name}`);
        }
        setUploads((current) => current.map((upload) => upload.id === uploadId ? { ...upload, progress: 100, state: 'done' } : upload));
        window.setTimeout(() => setUploads((current) => current.filter((upload) => upload.id !== uploadId)), 2200);
      } catch (error) {
        setUploads((current) => current.map((upload) => upload.id === uploadId ? { ...upload, state: 'error', error: error.message || 'Upload failed.' } : upload));
        addToast(error.message || 'The upload did not land.', 'error');
      }
    }
  }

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

  async function handleShareText({ name, text }) {
    if (sharingText) return false;
    setSharingText(true);
    try {
      const response = await fetch('/api/texts', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-HouseDrop': '1' },
        body: JSON.stringify({ name, text }),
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
    setRoom(null);
    setFiles([]);
    setTexts([]);
    setUploads([]);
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
  const previewsEnabled = Boolean(PreviewDialog);
  const storage = room?.storage;
  const storageFull = Boolean(storage && storage.limitBytes > 0 && storage.usedBytes >= storage.limitBytes);
  const storageNearFull = Boolean(storage && storage.limitBytes > 0 && !storageFull && storage.usedBytes / storage.limitBytes >= 0.9);

  return (
    <div className="app-shell">
      <div className="sun-wash" aria-hidden="true" />
      <Header room={room} themeToggle={ThemeToggle ? <ThemeToggle theme={theme} onChange={setTheme} /> : null} connection={connection} onLeave={handleLeave} />

      {status === 'loading' ? (
        <section className="center-stage">
          <div className="splash-card sticker-card" role="status">
            <div className="splash-logo"><LogoMark size={94} /></div>
            <p>Checking the house...</p>
          </div>
        </section>
      ) : null}

      {status === 'error' ? (
        <section className="center-stage">
          <div className="gate-card sticker-card">
            <p className="eyebrow">THE BOARD IS OUT OF REACH</p>
            <h1>We couldn't open the drop.</h1>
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
            <div className="board-main">
              <DropZone onFiles={handleFiles} isDragging={isDragging} setIsDragging={setIsDragging} maxFileBytes={room?.limits?.maxFileBytes || 0} />
              {storageFull ? (
                <div className="full-banner sticker-card" role="status">
                  <IconAlert width="22" height="22" />
                  <div>
                    <strong>The board is full.</strong>
                    <span>Delete a file to make room for new uploads.</span>
                  </div>
                </div>
              ) : storageNearFull ? (
                <div className="full-banner sticker-card is-near" role="status">
                  <IconAlert width="22" height="22" />
                  <div>
                    <strong>The board is almost full.</strong>
                    <span>Delete a file to make room for new uploads.</span>
                  </div>
                </div>
              ) : null}
              {UploadQueue ? <UploadQueue uploads={uploads} onDismiss={dismissUpload} /> : null}
              <TextComposer onShare={handleShareText} maxTextBytes={room?.limits?.maxTextBytes || 8192} sharing={sharingText} />
              <div className="board-head">
                <div>
                  <p className="eyebrow">{room?.host ? 'THE HOUSE BOARD' : 'SHARED ON THE HOUSE WI-FI'}</p>
                  <h2>On the board <span className="count-chip">{files.length + texts.length}</span></h2>
                </div>
                {StorageMeter ? <StorageMeter storage={room?.storage} compact /> : null}
              </div>
              {texts.length ? (
                <div className="file-grid text-grid">
                  {texts.map((note) => (
                    <TextCard key={note.id} note={note} onDelete={setConfirmText} onCopy={handleCopyText} isNew={freshIds.has(note.id)} />
                  ))}
                </div>
              ) : null}
              {files.length ? (
                <div className="file-grid">
                  {files.map((file) => (
                    <FileCard key={file.id} file={file} onPreview={setPreviewFile} onDelete={setConfirmFile} previewsEnabled={previewsEnabled} isNew={freshIds.has(file.id)} />
                  ))}
                </div>
              ) : null}
              {!files.length && !texts.length ? <EmptyBoard /> : null}
            </div>
            {room?.host ? (
              <div className="side-stack">
                <InviteCard
                  room={room}
                  copyButton={CopyInviteButton ? <CopyInviteButton joinUrl={room.joinUrl} onToast={addToast} /> : null}
                  onRotate={handleRotatePin}
                  rotating={rotatingPin}
                />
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
            <span><IconLock width="16" height="16" /> House Wi-Fi only. No cloud, no account, no upload to the internet.</span>
            <span>Anyone in the room can add, copy, or remove files and text.</span>
          </footer>
        </main>
      ) : null}

      <ConfirmDialog
        item={confirmFile || confirmText}
        kind={confirmText ? 'text' : 'file'}
        onCancel={() => { setConfirmFile(null); setConfirmText(null); }}
        onConfirm={(item) => {
          if (confirmText) {
            handleDeleteText(item);
          } else {
            handleDelete(item);
          }
        }}
      />
      {PreviewDialog ? (
        <PreviewDialog
          file={previewFile}
          onClose={() => setPreviewFile(null)}
          onDelete={(file) => { setPreviewFile(null); setConfirmFile(file); }}
        />
      ) : null}
      <ToastStack toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
