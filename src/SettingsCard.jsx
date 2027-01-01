import { useEffect, useState } from 'react';
import { IconAlert, IconClock, IconCheck } from './icons.jsx';
import { formatBytes } from './util.js';

const PRESETS = [
  { label: 'Never', minutes: 0 },
  { label: '5 min', minutes: 5 },
  { label: '1 hour', minutes: 60 },
  { label: '24 hours', minutes: 1440 },
  { label: '7 days', minutes: 10080 },
];

function toNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function fromBytes(bytes, unit) {
  const value = (Number(bytes) || 0) / unit;
  return String(Number(value.toFixed(6)));
}

export function SettingsCard({ settings, storage, saving, error, onSave }) {
  const [autoMinutes, setAutoMinutes] = useState(String(settings?.autoDeleteMinutes ?? 0));
  const [maxFileMB, setMaxFileMB] = useState(fromBytes(settings?.maxFileBytes, 1024 * 1024));
  const [maxStorageMB, setMaxStorageMB] = useState(fromBytes(settings?.maxStorageBytes, 1024 * 1024));
  const [maxTextKB, setMaxTextKB] = useState(fromBytes(settings?.maxTextBytes, 1024));
  const [collectOnly, setCollectOnly] = useState(Boolean(settings?.collectOnly));
  const [localError, setLocalError] = useState('');
  const [savedNote, setSavedNote] = useState('');

  useEffect(() => {
    setAutoMinutes(String(settings?.autoDeleteMinutes ?? 0));
    setMaxFileMB(fromBytes(settings?.maxFileBytes, 1024 * 1024));
    setMaxStorageMB(fromBytes(settings?.maxStorageBytes, 1024 * 1024));
    setMaxTextKB(fromBytes(settings?.maxTextBytes, 1024));
    setCollectOnly(Boolean(settings?.collectOnly));
  }, [settings]);

  const activePreset = PRESETS.some((preset) => preset.minutes === toNumber(autoMinutes, -1));

  async function submit(event) {
    event.preventDefault();
    setLocalError('');
    setSavedNote('');
    const auto = Math.round(toNumber(autoMinutes, -1));
    const fileMB = toNumber(maxFileMB, -1);
    const storageMB = toNumber(maxStorageMB, -1);
    const textKB = toNumber(maxTextKB, -1);
    if (!Number.isInteger(auto) || auto < 0) {
      setLocalError('Auto-delete must be a whole number of minutes, or Never.');
      return;
    }
    if (!Number.isFinite(fileMB) || fileMB <= 0 || !Number.isFinite(storageMB) || storageMB <= 0 || !Number.isFinite(textKB) || textKB <= 0) {
      setLocalError('File, storage and text limits must be positive numbers.');
      return;
    }
    const ok = await onSave?.({
      autoDeleteMinutes: auto,
      maxFileMB: fileMB,
      maxStorageMB: storageMB,
      maxTextKB: textKB,
      collectOnly,
    });
    if (ok) setSavedNote('Saved for the whole room.');
    else setLocalError('');
  }

  return (
    <section className="settings-card sticker-card" aria-label="Host settings">
      <div className="settings-heading">
        <span className="sticker-label">HOST SETTINGS</span>
        <IconClock width="22" height="22" />
      </div>
      <h2>Keep the drop yours.</h2>
       <p className="settings-copy">Changes apply to new files and text. Existing items keep their own timer and bytes.</p>
       <form className="settings-form" onSubmit={submit}>
         <label className="dropbox-toggle" htmlFor="collect-only">
           <input
             id="collect-only"
             type="checkbox"
             checked={collectOnly}
             onChange={(event) => setCollectOnly(event.target.checked)}
           />
           <span className="dropbox-toggle-copy">
             <strong>Drop Box mode</strong>
             <small>Guests can upload files only. The board, previews, downloads and shared text stay hidden from them.</small>
           </span>
         </label>
         <fieldset className="preset-field">
          <legend>Auto-delete new items</legend>
          <div className="preset-row">
            {PRESETS.map((preset) => (
              <button
                key={preset.minutes}
                type="button"
                className={`preset-button${toNumber(autoMinutes, -1) === preset.minutes ? ' is-active' : ''}`}
                aria-pressed={toNumber(autoMinutes, -1) === preset.minutes}
                onClick={() => setAutoMinutes(String(preset.minutes))}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <label htmlFor="auto-delete-minutes" className="settings-label">
            Custom minutes {activePreset ? '' : '(active)'}
          </label>
          <input
            id="auto-delete-minutes"
            className="settings-input"
            type="number"
            min="0"
            max="525600"
            step="1"
            inputMode="numeric"
            value={autoMinutes}
            onChange={(event) => setAutoMinutes(event.target.value)}
          />
        </fieldset>
        <div className="settings-grid">
          <label className="settings-label" htmlFor="max-file-mb">
            Max file (MB)
            <input
              id="max-file-mb"
              className="settings-input"
              type="number"
              min="0.000001"
              step="any"
              inputMode="decimal"
              value={maxFileMB}
              onChange={(event) => setMaxFileMB(event.target.value)}
            />
          </label>
          <label className="settings-label" htmlFor="max-storage-mb">
            Board storage (MB)
            <input
              id="max-storage-mb"
              className="settings-input"
              type="number"
              min="0.000001"
              step="any"
              inputMode="decimal"
              value={maxStorageMB}
              onChange={(event) => setMaxStorageMB(event.target.value)}
            />
          </label>
          <label className="settings-label" htmlFor="max-text-kb">
            Max text (KB)
            <input
              id="max-text-kb"
              className="settings-input"
              type="number"
              min="0.000001"
              step="any"
              inputMode="decimal"
              value={maxTextKB}
              onChange={(event) => setMaxTextKB(event.target.value)}
            />
          </label>
        </div>
        <p className="settings-usage">
          In use now: <strong>{formatBytes(storage?.usedBytes || 0)}</strong> of <strong>{formatBytes(storage?.limitBytes || 0)}</strong>
        </p>
        {localError || error ? (
          <p className="form-error" role="alert">
            <IconAlert width="18" height="18" />
            {localError || error}
          </p>
        ) : null}
        {savedNote ? (
          <p className="settings-saved" role="status">
            <IconCheck width="16" height="16" /> {savedNote}
          </p>
        ) : null}
        <button type="submit" className="btn btn-primary settings-save" disabled={saving}>
          {saving ? 'Saving...' : 'Save settings'}
        </button>
      </form>
    </section>
  );
}
