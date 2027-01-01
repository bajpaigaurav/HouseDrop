import { useEffect, useRef } from 'react';
import { getFocusable, trapTabFocus } from '../focus.js';
import { IconClose, IconKeyboard } from '../icons.jsx';

const BOARD_SHORTCUTS = [
  { keys: ['/', 'Ctrl', 'K'], label: 'Search the board' },
  { keys: ['U'], label: 'Upload files' },
  { keys: ['N'], label: 'Write a text note' },
  { keys: ['S'], label: 'Select items' },
  { keys: ['?'], label: 'Open this shortcut list' },
  { keys: ['Esc'], label: 'Close a dialog or clear search focus' },
];

const DROP_BOX_SHORTCUTS = [
  { keys: ['U'], label: 'Upload files' },
  { keys: ['?'], label: 'Open this shortcut list' },
  { keys: ['Esc'], label: 'Close a dialog' },
];

export function ShortcutsDialog({ open, onClose, guestCollect = false }) {
  const dialogRef = useRef(null);
  const previousFocusRef = useRef(null);
  const shortcuts = guestCollect ? DROP_BOX_SHORTCUTS : BOARD_SHORTCUTS;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      previousFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
      const items = getFocusable(dialog);
      (items[0] || dialog).focus();
    } else if (!open) {
      if (dialog.open) dialog.close();
      const previous = previousFocusRef.current;
      previousFocusRef.current = null;
      if (previous?.isConnected) previous.focus();
    }
  }, [open]);

  return (
    <dialog
      ref={dialogRef}
      className="modal shortcuts-modal"
      aria-labelledby="shortcuts-title"
      tabIndex={-1}
      onClose={onClose}
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === dialogRef.current) onClose(); }}
      onKeyDown={(event) => trapTabFocus(event, dialogRef.current)}
    >
      {open ? (
        <div className="modal-card sticker-card shortcuts-card">
          <div className="shortcuts-head">
            <span className="shortcuts-icon" aria-hidden="true"><IconKeyboard width="24" height="24" /></span>
            <div>
              <p className="eyebrow">{guestCollect ? 'DROP BOX SHORTCUTS' : 'BOARD SHORTCUTS'}</p>
              <h2 id="shortcuts-title">{guestCollect ? 'Upload from the keyboard.' : 'Move faster with the keys.'}</h2>
            </div>
            <button type="button" className="icon-button" onClick={onClose} aria-label="Close keyboard shortcuts" title="Close">
              <IconClose width="22" height="22" />
            </button>
          </div>
          <p className="shortcuts-copy">{guestCollect ? 'Drop Box mode keeps the board hidden while you upload.' : 'Shortcuts work when you are not typing in a field.'}</p>
          <ul className="shortcuts-list">
            {shortcuts.map((shortcut) => (
              <li key={shortcut.label}>
                <span>{shortcut.label}</span>
                <span className="shortcut-keys">
                  {shortcut.keys.map((key) => <kbd key={key}>{key === 'Ctrl' ? 'Cmd/Ctrl' : key}</kbd>)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </dialog>
  );
}
