import { PreviewDialog } from './features/preview.jsx';
import { ThemeToggle } from './features/theme.jsx';
import { UploadQueue } from './features/upload-queue.jsx';
import { StorageMeter } from './features/storage-meter.jsx';
import { CopyInviteButton } from './features/invite-copy.jsx';
import { BoardTools, BulkBar, UploadOptions, DropBoxBanner } from './features/board-tools.jsx';
import { ShortcutsDialog } from './features/shortcuts.jsx';

export const features = {
  preview: {
    enabled: true,
    Dialog: PreviewDialog,
    cutHint: 'delete src/features/preview.jsx and the preview import and entry in src/features.js',
  },
  theme: {
    enabled: true,
    Toggle: ThemeToggle,
    cutHint: 'delete src/features/theme.jsx and the theme import and entry in src/features.js',
  },
  uploadQueue: {
    enabled: true,
    Queue: UploadQueue,
    cutHint: 'delete src/features/upload-queue.jsx and the uploadQueue import and entry in src/features.js',
  },
  storageMeter: {
    enabled: true,
    Meter: StorageMeter,
    cutHint: 'delete src/features/storage-meter.jsx and the storageMeter import and entry in src/features.js',
  },
  copyInvite: {
    enabled: true,
    Button: CopyInviteButton,
    cutHint: 'delete src/features/invite-copy.jsx and the copyInvite import and entry in src/features.js',
  },
  boardTools: {
    enabled: true,
    Tools: BoardTools,
    BulkBar,
    UploadOptions,
    DropBoxBanner,
    cutHint: 'delete src/features/board-tools.jsx and the boardTools import and entry in src/features.js',
  },
  shortcuts: {
    enabled: true,
    Dialog: ShortcutsDialog,
    cutHint: 'delete src/features/shortcuts.jsx and the shortcuts import and entry in src/features.js',
  },
};
