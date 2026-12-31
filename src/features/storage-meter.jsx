import { formatBytes } from '../util.js';

export function StorageMeter({ storage, compact = false }) {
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
