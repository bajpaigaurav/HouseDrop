import { useState } from 'react';
import { IconCheck, IconCopy } from '../icons.jsx';

export function CopyInviteButton({ joinUrl, onToast }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    if (!joinUrl) return;
    try {
      await navigator.clipboard.writeText(joinUrl);
      setCopied(true);
      onToast?.('Invite link copied');
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      onToast?.('Copy is blocked here. Select the link and copy it instead.', 'error');
    }
  }
  return (
    <button type="button" className="btn btn-small" onClick={copy}>
      {copied ? <IconCheck width="18" height="18" /> : <IconCopy width="18" height="18" />}
      {copied ? 'Copied' : 'Copy'}
    </button>
  );
}
