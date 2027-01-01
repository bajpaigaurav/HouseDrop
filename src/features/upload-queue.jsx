import { IconAlert, IconClose } from '../icons.jsx';

export function UploadQueue({ uploads, onDismiss, onCancel }) {
  if (!uploads.length) return null;
  return (
    <section className="upload-queue" aria-label="Uploads" aria-live="polite">
      {uploads.map((upload) => {
        const canCancel = upload.state === 'uploading' || upload.state === 'waiting';
        const statusLabel = upload.state === 'error'
          ? 'failed'
          : upload.state === 'waiting'
            ? 'waiting'
            : `${upload.progress}%`;
        return (
          <div key={upload.id} className={`upload-row upload-${upload.state}`}>
            <div className="upload-top">
              <span className="upload-name">{upload.name}</span>
              <span className="upload-size">{statusLabel}</span>
              {upload.state === 'error' ? (
                <button type="button" className="icon-button tiny" onClick={() => onDismiss(upload.id)} aria-label={`Dismiss upload error for ${upload.name}`}>
                  <IconClose width="16" height="16" />
                </button>
              ) : canCancel ? (
                <button type="button" className="upload-cancel" onClick={() => onCancel(upload.id)} aria-label={`Cancel upload of ${upload.name}`}>
                  Cancel
                </button>
              ) : null}
            </div>
            {upload.state === 'error' ? (
              <p className="upload-error"><IconAlert width="16" height="16" />{upload.error}</p>
            ) : (
              <div className="upload-track"><span style={{ width: `${upload.progress}%` }} /></div>
            )}
          </div>
        );
      })}
    </section>
  );
}
