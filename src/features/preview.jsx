import { useEffect, useRef, useState } from 'react';
import { getFocusable, trapTabFocus } from '../focus.js';
import { IconAlert, IconClose, IconDownload, IconTrash } from '../icons.jsx';

export function PreviewDialog({ file, onClose, onDelete }) {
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
