import { useEffect, useRef, useState } from 'react';
import { getFocusable, trapTabFocus } from '../focus.js';
import { IconAlert, IconClose, IconDownload, IconHash, IconPin, IconTrash } from '../icons.jsx';
import { formatBytes, timeAgo } from '../util.js';

export function PreviewDialog({ file, onClose, onDelete, onPin, onCopyChecksum }) {
  const dialogRef = useRef(null);
  const previousFocusRef = useRef(null);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [truncated, setTruncated] = useState(false);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (file && !dialog.open) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
      const items = getFocusable(dialog);
      (items[0] || dialog).focus();
    } else if (!file) {
      if (dialog.open) dialog.close();
      const previous = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previous?.isConnected) previous.focus();
    }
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
      tabIndex={-1}
      onClose={onClose}
      onClick={(event) => { if (event.target === dialogRef.current) onClose(); }}
      onKeyDown={(event) => trapTabFocus(event, dialogRef.current)}
    >
      {file ? (
        <div className="modal-card preview-card sticker-card">
          <div className="preview-head">
            <div>
              <p className="eyebrow">PREVIEW</p>
              <h2 id="preview-title">{file.name}</h2>
              <p className="preview-meta">
                <span>{formatBytes(file.size)}</span>
                {file.downloads > 0 ? (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="preview-receipt">
                      Downloaded {file.downloads}×{file.lastDownloadedAt ? ` · ${timeAgo(file.lastDownloadedAt)}` : ''}
                    </span>
                  </>
                ) : null}
              </p>
            </div>
            <button type="button" className="icon-button" onClick={onClose} aria-label="Close preview" title="Close">
              <IconClose width="22" height="22" />
            </button>
          </div>
          <div className="preview-stage">
            {file.preview === 'image' ? (
              <img className="preview-image" src={file.previewUrl} alt={file.name} />
            ) : null}
            {file.preview === 'video' ? (
              <video className="preview-media preview-video" controls playsInline preload="metadata" src={file.previewUrl} aria-label={`Video preview of ${file.name}`}>
                Your browser cannot play this video.
              </video>
            ) : null}
            {file.preview === 'audio' ? (
              <div className="preview-audio-wrap">
                <p className="preview-audio-label">Listen before you download.</p>
                <audio className="preview-media preview-audio" controls preload="none" src={file.previewUrl} aria-label={`Audio preview of ${file.name}`}>
                  Your browser cannot play this audio.
                </audio>
              </div>
            ) : null}
            {file.preview === 'pdf' ? (
              <iframe className="preview-pdf" src={file.previewUrl} title={`PDF preview of ${file.name}`} />
            ) : null}
            {file.preview === 'text' ? (
              loading ? <p className="preview-loading">Opening the text...</p> : error ? <p className="form-error"><IconAlert width="18" height="18" />{error}</p> : <pre className="preview-text">{text}{truncated ? '\n\n[first part shown]' : ''}</pre>
            ) : null}
          </div>
          <div className="preview-transfer">
            <span className="preview-hash-label"><IconHash width="16" height="16" /> SHA-256</span>
            {file.sha256 ? <code title={file.sha256}>{file.sha256.slice(0, 16)}…</code> : <span className="preview-hash-missing">Not computed yet</span>}
            <button type="button" className="btn btn-small preview-hash-copy" onClick={() => onCopyChecksum?.(file)} disabled={!onCopyChecksum}>
              Copy SHA-256
            </button>
          </div>
          <div className="modal-actions">
            <a className="btn btn-primary" href={file.downloadUrl}>
              <IconDownload width="19" height="19" />
              Download
            </a>
            <button type="button" className={`btn${file.pinned ? ' is-pinned' : ''}`} onClick={() => onPin?.(file, !file.pinned)} aria-pressed={Boolean(file.pinned)}>
              <IconPin width="18" height="18" />
              {file.pinned ? 'Unpin' : 'Pin'}
            </button>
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
