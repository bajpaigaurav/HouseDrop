import { IconAlert, IconClose } from '../icons.jsx';

export function UploadQueue({ uploads, onDismiss }) {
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
