import { useCallback, useEffect, useRef, useState } from 'react';
import {
  IconAlert,
  IconArchive,
  IconAudio,
  IconCheck,
  IconClose,
  IconCopy,
  IconDownload,
  IconEye,
  IconFile,
  IconImage,
  IconLock,
  IconMoon,
  IconPdf,
  IconSparkle,
  IconSun,
  IconTrash,
  IconUpload,
  IconVideo,
  IconWifi,
  LogoMark,
} from './icons.jsx';

const MAX_PIN = 12;

function uid() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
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

function timeAgo(iso) {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return 'just now';
  const seconds = Math.max(0, Math.floor((Date.now() - then) / 1000));
  if (seconds < 45) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} hr ago`;
  return new Date(then).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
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

function ThemeToggle({ theme, onChange }) {
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button
      type="button"
      className="icon-button theme-toggle"
      onClick={() => onChange(next)}
      aria-label={`Switch to ${next} theme`}
      title={`Switch to ${next} theme`}
    >
      {theme === 'dark' ? <IconSun width="20" height="20" /> : <IconMoon width="20" height="20" />}
    </button>
  );
}

function Header({ room, theme, onTheme }) {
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
          <span className="pill pill-live">
            <span className="live-dot" aria-hidden="true" />
            {room.online > 1 ? `${room.online} open` : 'you are here'}
          </span>
        ) : null}
        <span className="pill pill-quiet">
          <IconWifi width="16" height="16" />
          Wi-Fi only
        </span>
        <ThemeToggle theme={theme} onChange={onTheme} />
      </div>
    </header>
  );
}

function JoinGate({ pin, setPin, error, busy, onSubmit }) {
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
        <form className="join-form" onSubmit={onSubmit}>
          <label htmlFor="room-pin">House PIN</label>
          <div className="pin-row">
            <input
              id="room-pin"
              className="pin-input"
              value={pin}
              onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, MAX_PIN))}
              inputMode="numeric"
              autoComplete="one-time-code"
              placeholder="6 digits"
              maxLength={MAX_PIN}
              autoFocus
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'pin-error' : undefined}
            />
            <button type="submit" className="btn btn-primary" disabled={busy || !pin}>
              {busy ? 'Checking...' : 'Join'}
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
      </div>
    </section>
  );
}

function InviteCard({ room, onCopy, copied }) {
  if (!room?.host) return null;
  const hasLan = Array.isArray(room.lanUrls) && room.lanUrls.length > 0;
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
      <div className="join-link-row">
        <span className="join-link">{room.joinUrl}</span>
        <button type="button" className="btn btn-small" onClick={onCopy}>
          {copied ? <IconCheck width="18" height="18" /> : <IconCopy width="18" height="18" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      {!hasLan ? (
        <p className="invite-note">No Wi-Fi address found. Join this machine with localhost, or open the server on a network address.</p>
      ) : null}
      <p className="invite-note">Anyone with this PIN can delete files. Share it with the house, not with guests on the network.</p>
    </aside>
  );
}

function StorageMeter({ storage, compact = false }) {
  if (!storage) return null;
  const percent = storage.limitBytes > 0 ? Math.min(100, Math.round((storage.usedBytes / storage.limitBytes) * 100)) : 0;
  return (
    <div className={`storage-meter ${compact ? 'storage-compact' : ''}`} aria-label={`Storage used: ${formatBytes(storage.usedBytes)} of ${formatBytes(storage.limitBytes)}`}>
      <div className="storage-copy">
        <span>Storage</span>
        <strong>{formatBytes(storage.usedBytes)} <span>of {formatBytes(storage.limitBytes)}</span></strong>
      </div>
      <div className="storage-track" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow={percent}>
        <span style={{ width: `${percent}%` }} />
      </div>
    </div>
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

function UploadQueue({ uploads, onDismiss }) {
  if (!uploads.length) return null;
  return (
    <section className="upload-queue" aria-label="Uploads" aria-live="polite">
      {uploads.map((upload) => (
        <div key={upload.id} className={`upload-row upload-${upload.state}`}>
          <div className="upload-top">
            <span className="upload-name">{upload.name}</span>
            <span className="upload-size">{upload.state === 'error' ? 'failed' : `${upload.progress}%`}</span>
            {upload.state === 'error' ? (
              <button type="button" className="icon-button tiny" onClick={() => onDismiss(upload.id)} aria-label={`Dismiss upload error for ${upload.name}`}>
                <IconClose width="16" height="16" />
              </button>
            ) : null}
          </div>
          {upload.state === 'error' ? (
            <p className="upload-error"><IconAlert width="16" height="16" />{upload.error}</p>
          ) : (
            <div className="upload-track"><span style={{ width: `${upload.progress}%` }} /></div>
          )}
        </div>
      ))}
    </section>
  );
}

function FileCard({ file, onPreview, onDelete }) {
  const kind = fileKind(file);
  const tilt = ((parseInt(file.id.slice(-2), 16) % 5) - 2) * 0.75;
  const hasPreview = Boolean(file.previewUrl);
  const previewContent = file.preview === 'image' ? (
    <img className="file-thumb" src={file.previewUrl} alt="" loading="lazy" />
  ) : (
    <div className={`file-glyph kind-${kind}`}>
      {fileGlyph(kind)}
      <span>{fileExt(file)}</span>
    </div>
  );
  return (
    <article className="file-card sticker-card" style={{ '--tilt': `${tilt}deg` }}>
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
          <span>{formatBytes(file.size)}</span>
          <span aria-hidden="true">·</span>
          <span>{timeAgo(file.uploadedAt)}</span>
        </p>
        <div className="file-actions">
          {hasPreview ? (
            <button type="button" className="icon-button" onClick={() => onPreview(file)} aria-label={`Preview ${file.name}`} title="Preview">
              <IconEye width="19" height="19" />
            </button>
          ) : null}
          <a className="icon-button" href={file.downloadUrl} download aria-label={`Download ${file.name}`} title="Download">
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
        <h2>The board is empty.</h2>
        <p>Drop the first file above. It appears here and on every other screen the second it lands.</p>
      </div>
    </div>
  );
}

function ConfirmDialog({ file, onCancel, onConfirm }) {
  const dialogRef = useRef(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (file && !dialog.open) dialog.showModal();
    if (!file && dialog.open) dialog.close();
  }, [file]);
  return (
    <dialog
      ref={dialogRef}
      className="modal"
      aria-labelledby="confirm-title"
      onClose={onCancel}
      onClick={(event) => { if (event.target === dialogRef.current) onCancel(); }}
    >
      {file ? (
        <div className="modal-card sticker-card">
          <div className="modal-icon danger-tint" aria-hidden="true"><IconTrash width="34" height="34" /></div>
          <p className="eyebrow">REMOVE FROM THE BOARD</p>
          <h2 id="confirm-title">Delete this file?</h2>
          <p className="modal-file-name">{file.name}</p>
          <p className="modal-copy">This removes the file for everyone on the house Wi-Fi. It cannot be undone.</p>
          <div className="modal-actions">
            <button type="button" className="btn" onClick={onCancel}>Keep it</button>
            <button type="button" className="btn btn-danger" onClick={() => onConfirm(file)}>Delete file</button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

function PreviewDialog({ file, onClose, onDelete }) {
  const dialogRef = useRef(null);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [truncated, setTruncated] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (file && !dialog.open) dialog.showModal();
    if (!file && dialog.open) dialog.close();
  }, [file]);

  useEffect(() => {
    if (!file || file.preview !== 'text') {
      setText('');
      setLoading(false);
      setError('');
      setTruncated(false);
      return undefined;
    }
    const controller = new AbortController();
    setLoading(true);
    setError('');
    setText('');
    fetch(file.previewUrl, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('That preview could not be loaded.');
        setTruncated(response.headers.get('x-preview-truncated') === '1');
        return response.text();
      })
      .then((value) => setText(value))
      .catch((requestError) => {
        if (requestError.name !== 'AbortError') setError(requestError.message || 'That preview could not be loaded.');
      })
      .finally(() => setLoading(false));
    return () => controller.abort();
  }, [file]);

  return (
    <dialog
      ref={dialogRef}
      className="modal preview-modal"
      aria-labelledby="preview-title"
      onClose={onClose}
      onClick={(event) => { if (event.target === dialogRef.current) onClose(); }}
    >
      {file ? (
        <div className="modal-card preview-card sticker-card">
          <div className="preview-head">
            <div>
              <p className="eyebrow">PREVIEW</p>
              <h2 id="preview-title">{file.name}</h2>
            </div>
            <button type="button" className="icon-button" onClick={onClose} aria-label="Close preview" title="Close">
              <IconClose width="22" height="22" />
            </button>
          </div>
          <div className="preview-stage">
            {file.preview === 'image' ? (
              <img className="preview-image" src={file.previewUrl} alt={file.name} />
            ) : null}
            {file.preview === 'text' ? (
              loading ? <p className="preview-loading">Opening the text...</p> : error ? <p className="form-error"><IconAlert width="18" height="18" />{error}</p> : <pre className="preview-text">{text}{truncated ? '\n\n[first part shown]' : ''}</pre>
            ) : null}
          </div>
          <div className="modal-actions">
            <a className="btn btn-primary" href={file.downloadUrl} download>
              <IconDownload width="19" height="19" />
              Download
            </a>
            <button type="button" className="btn btn-danger" onClick={() => onDelete(file)}>
              <IconTrash width="18" height="18" />
              Delete
            </button>
            <button type="button" className="btn" onClick={onClose}>Close</button>
          </div>
        </div>
      ) : null}
    </dialog>
  );
}

function ToastStack({ toasts }) {
  return (
    <div className="toast-stack" aria-live="polite" aria-atomic="false">
      {toasts.map((toast) => (
        <div key={toast.id} className={`toast toast-${toast.tone}`}>
          {toast.tone === 'error' ? <IconAlert width="18" height="18" /> : <IconCheck width="18" height="18" />}
          <span>{toast.message}</span>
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
  const [fatal, setFatal] = useState('');
  const [pin, setPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [joining, setJoining] = useState(false);
  const [uploads, setUploads] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [confirmFile, setConfirmFile] = useState(null);
  const [previewFile, setPreviewFile] = useState(null);
  const [isDragging, setIsDragging] = useState(false);
  const [copied, setCopied] = useState(false);
  const localUploadIds = useRef(new Set());
  const localDeleteIds = useRef(new Set());
  const toastTimers = useRef(new Map());

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem('hd-theme', theme); } catch { /* local state still works */ }
  }, [theme]);

  const addToast = useCallback((message, tone = 'ok') => {
    const id = uid();
    setToasts((current) => [...current, { id, message, tone }]);
    const timer = window.setTimeout(() => {
      setToasts((current) => current.filter((toast) => toast.id !== id));
      toastTimers.current.delete(id);
    }, 4200);
    toastTimers.current.set(id, timer);
  }, []);

  useEffect(() => () => {
    for (const timer of toastTimers.current.values()) window.clearTimeout(timer);
    toastTimers.current.clear();
  }, []);

  const enterRoom = useCallback(async (roomData) => {
    setRoom(roomData);
    setStatus('loading');
    const fileResponse = await fetch('/api/files', { credentials: 'same-origin' });
    if (!fileResponse.ok) throw new Error('Could not open the board.');
    const filePayload = await fileResponse.json();
    setFiles(Array.isArray(filePayload.files) ? filePayload.files : []);
    setRoom((current) => current ? { ...current, storage: filePayload.storage || current.storage } : current);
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
            body: JSON.stringify({ pin: hashPin }),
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
    const source = new EventSource('/api/events');
    const onMessage = (event) => {
      let payload;
      try { payload = JSON.parse(event.data); } catch { return; }
      if (payload.type === 'hello' || payload.type === 'presence') {
        setRoom((current) => current ? { ...current, online: payload.online ?? current.online, storage: payload.storage || current.storage } : current);
      }
      if (payload.type === 'file-added' && payload.file) {
        setFiles((current) => [payload.file, ...current.filter((file) => file.id !== payload.file.id)]);
        setRoom((current) => current ? { ...current, storage: payload.storage || current.storage } : current);
        if (!localUploadIds.current.has(payload.file.id)) {
          addToast(`New on the board: ${payload.file.name}`);
        }
      }
      if (payload.type === 'file-removed' && payload.id) {
        setFiles((current) => {
          const removed = current.find((file) => file.id === payload.id);
          if (removed && !localDeleteIds.current.has(payload.id)) addToast(`Removed: ${removed.name}`, 'info');
          return current.filter((file) => file.id !== payload.id);
        });
        setRoom((current) => current ? { ...current, storage: payload.storage || current.storage } : current);
      }
    };
    source.onmessage = onMessage;
    source.onerror = () => {
      // EventSource retries on its own. Keep the board usable.
    };
    return () => source.close();
  }, [status, addToast]);

  async function handleJoin(event) {
    event.preventDefault();
    const cleanPin = pin.trim();
    if (!/^\d{4,12}$/.test(cleanPin)) {
      setPinError('The PIN is the 6 digits on the host screen.');
      return;
    }
    setJoining(true);
    setPinError('');
    try {
      const response = await fetch('/api/session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json', 'X-HouseDrop': '1' },
        body: JSON.stringify({ pin: cleanPin }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || 'That PIN is not right. Check the host screen and try again.');
      clearPinHash();
      setPin('');
      const roomResponse = await fetch('/api/room', { credentials: 'same-origin' });
      const roomData = await roomResponse.json();
      if (!roomResponse.ok || !roomData.authenticated) throw new Error('The session did not stick. Try the PIN again.');
      await enterRoom(roomData);
    } catch (error) {
      setPinError(error.message || 'That PIN is not right. Check the host screen and try again.');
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
          localUploadIds.current.add(result.file.id);
          window.setTimeout(() => localUploadIds.current.delete(result.file.id), 6000);
          setFiles((current) => [result.file, ...current.filter((item) => item.id !== result.file.id)]);
          setRoom((current) => current ? { ...current, storage: result.storage || current.storage } : current);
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
      addToast(`Deleted ${file.name}`);
    } catch (error) {
      addToast(error.message || 'Could not delete that file.', 'error');
    } finally {
      window.setTimeout(() => localDeleteIds.current.delete(file.id), 6000);
    }
  }

  async function copyInvite() {
    if (!room?.joinUrl) return;
    try {
      await navigator.clipboard.writeText(room.joinUrl);
      setCopied(true);
      addToast('Invite link copied');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      addToast('Copy is blocked here. Select the link and copy it instead.', 'error');
    }
  }

  const dismissUpload = (id) => setUploads((current) => current.filter((upload) => upload.id !== id));

  return (
    <div className="app-shell">
      <div className="sun-wash" aria-hidden="true" />
      <Header room={room} theme={theme} onTheme={setTheme} />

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
        <JoinGate pin={pin} setPin={setPin} error={pinError} busy={joining} onSubmit={handleJoin} />
      ) : null}

      {status === 'ready' ? (
        <main className="site-main">
          <div className={`board-layout ${room?.host ? 'with-invite' : ''}`}>
            <div className="board-main">
              <DropZone onFiles={handleFiles} isDragging={isDragging} setIsDragging={setIsDragging} maxFileBytes={room?.limits?.maxFileBytes || 0} />
              <UploadQueue uploads={uploads} onDismiss={dismissUpload} />
              <div className="board-head">
                <div>
                  <p className="eyebrow">{room?.host ? 'THE HOUSE BOARD' : 'SHARED ON THE HOUSE WI-FI'}</p>
                  <h2>On the board <span className="count-chip">{files.length}</span></h2>
                </div>
                <StorageMeter storage={room?.storage} compact />
              </div>
              {files.length ? (
                <div className="file-grid">
                  {files.map((file) => (
                    <FileCard key={file.id} file={file} onPreview={setPreviewFile} onDelete={setConfirmFile} />
                  ))}
                </div>
              ) : (
                <EmptyBoard />
              )}
            </div>
            {room?.host ? <InviteCard room={room} onCopy={copyInvite} copied={copied} /> : null}
          </div>
          <footer className="site-footer">
            <span><IconLock width="16" height="16" /> House Wi-Fi only. No cloud, no account, no upload to the internet.</span>
            <span>Anyone in the room can add, download, or remove files.</span>
          </footer>
        </main>
      ) : null}

      <ConfirmDialog
        file={confirmFile}
        onCancel={() => setConfirmFile(null)}
        onConfirm={handleDelete}
      />
      <PreviewDialog
        file={previewFile}
        onClose={() => setPreviewFile(null)}
        onDelete={(file) => { setPreviewFile(null); setConfirmFile(file); }}
      />
      <ToastStack toasts={toasts} />
    </div>
  );
}
