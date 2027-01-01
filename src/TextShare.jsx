import { useState } from 'react';
import { IconAlert, IconCheck, IconClock, IconCopy, IconKey, IconPin, IconTrash } from './icons.jsx';
import { EXPIRY_OPTIONS, expiryMinutes } from './expiry.js';
import { formatBytes, timeAgo, timeUntil } from './util.js';

export function TextComposer({ onShare, maxTextBytes = 8192, sharing }) {
  const [label, setLabel] = useState('');
  const [text, setText] = useState('');
  const [expiry, setExpiry] = useState('');
  const [error, setError] = useState('');
  const bytes = new TextEncoder().encode(text).length;
  const over = Boolean(maxTextBytes && bytes > maxTextBytes);
  const limitError = over ? `That is ${formatBytes(bytes)}; the limit is ${formatBytes(maxTextBytes)}.` : '';

  async function submit(event) {
    event.preventDefault();
    if (!text.trim()) {
      setError('Paste a key or some text first.');
      return;
    }
    if (over) {
      setError(`That is ${formatBytes(bytes)}; the limit is ${formatBytes(maxTextBytes)}.`);
      return;
    }
    setError('');
    const minutes = expiryMinutes(expiry);
    const payload = { name: label, text };
    if (minutes !== null) payload.expiresInMinutes = minutes;
    const ok = await onShare?.(payload);
    if (ok) {
      setLabel('');
      setText('');
      setExpiry('');
    }
  }

  return (
    <form className="text-composer sticker-card" onSubmit={submit}>
      <div className="text-composer-head">
        <div className="text-composer-icon" aria-hidden="true"><IconKey width="30" height="30" /></div>
        <div>
          <p className="eyebrow">TEXT OR KEY</p>
          <h2>Share text or a key.</h2>
          <p>No file needed. Paste it here and every screen can copy it.</p>
        </div>
      </div>
      <div className="text-composer-fields">
        <label className="visually-hidden" htmlFor="text-label">Label for this text</label>
        <input
          id="text-label"
          className="text-label-input"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="Label (optional), like Wi-Fi password or front door key"
          maxLength={80}
        />
        <label className="visually-hidden" htmlFor="text-body">Text to share</label>
        <textarea
          id="text-body"
          className={`text-area${over ? ' is-over' : ''}`}
          value={text}
          onChange={(event) => setText(event.target.value)}
          placeholder="Paste a key, password, address, or any text..."
          rows={3}
          aria-invalid={over || Boolean(error)}
        />
        <div className="text-composer-foot">
          <span className={`text-count${over ? ' is-over' : ''}`}>{formatBytes(bytes)} / {formatBytes(maxTextBytes)}</span>
          <label className="expiry-pick" htmlFor="text-expiry">
            <span>Delete</span>
            <select id="text-expiry" value={expiry} onChange={(event) => setExpiry(event.target.value)}>
              {EXPIRY_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>{option.label}</option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn btn-primary" disabled={Boolean(sharing) || !text.trim() || over}>
            {sharing ? 'Sharing...' : 'Share text'}
          </button>
        </div>
        {limitError || error ? (
          <p className="form-error" role="alert">
            <IconAlert width="18" height="18" />
            {limitError || error}
          </p>
        ) : null}
      </div>
    </form>
  );
}

export function TextCard({ note, onDelete, onCopy, onPin, isNew, selectable = false, selected = false, onToggleSelect }) {
  const [copied, setCopied] = useState(false);
  const tilt = ((parseInt(note.id.slice(-2), 16) % 5) - 2) * 1.25;

  async function copy() {
    const ok = await onCopy?.(note);
    if (!ok) return;
    setCopied(true);
    window.setTimeout(() => setCopied(false), 2000);
  }

  return (
    <article className={`file-card text-card sticker-card${isNew ? ' is-new' : ''}${note.pinned ? ' is-pinned' : ''}${selectable ? ' is-selectable' : ''}${selected ? ' is-selected' : ''}`} style={{ '--tilt': `${tilt}deg` }}>
      {selectable ? (
        <button
          type="button"
          className="card-select"
          role="checkbox"
          aria-checked={selected}
          aria-label={`Select text ${note.name}`}
          onClick={() => onToggleSelect?.(note.id)}
        >
          <span aria-hidden="true">{selected ? <IconCheck width="16" height="16" /> : null}</span>
        </button>
      ) : null}
      <div className="file-body text-card-body">
        <div className="text-card-top">
          <span className="text-badge"><IconKey width="14" height="14" /> TEXT</span>
          <span className="text-size">{formatBytes(note.bytes)}</span>
        </div>
        <h3 className="file-name text-name" title={note.name}>{note.name}</h3>
        <pre className="text-value" tabIndex={0} aria-label={`Shared text ${note.name}`}>{note.text}</pre>
        <p className="file-meta">
          <span>{note.author || 'Unknown device'}</span>
          <span aria-hidden="true">·</span>
          <span>{timeAgo(note.createdAt)}</span>
          {note.expiresAt ? (
            <>
              <span aria-hidden="true">·</span>
              <span className="expiry-label"><IconClock width="13" height="13" /> Deletes {timeUntil(note.expiresAt)}</span>
            </>
          ) : null}
        </p>
        <div className="file-actions">
          <button
            type="button"
            className={`icon-button pin-button${note.pinned ? ' is-active' : ''}`}
            onClick={() => onPin?.(note, !note.pinned)}
            aria-label={note.pinned ? `Unpin text ${note.name}` : `Pin text ${note.name}`}
            aria-pressed={Boolean(note.pinned)}
            title={note.pinned ? 'Unpin' : 'Pin'}
          >
            <IconPin width="18" height="18" />
          </button>
          <button type="button" className="btn btn-small text-copy" onClick={copy}>
            {copied ? <IconCheck width="18" height="18" /> : <IconCopy width="18" height="18" />}
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button type="button" className="icon-button danger" onClick={() => onDelete(note)} aria-label={`Delete text ${note.name}`} title="Delete">
            <IconTrash width="19" height="19" />
          </button>
        </div>
      </div>
    </article>
  );
}
