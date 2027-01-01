#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ -z "${DATA_DIR:-}" && -f "$ROOT_DIR/.env" ]]; then
  DATA_DIR="$(sed -n 's/^[[:space:]]*DATA_DIR[[:space:]]*=[[:space:]]*//p' "$ROOT_DIR/.env" | head -n 1 | tr -d "\"'")"
fi
if [[ -n "${DATA_DIR:-}" && "$DATA_DIR" != /* ]]; then
  DATA_DIR="$ROOT_DIR/$DATA_DIR"
fi
CERT="${1:-${DATA_DIR:-$ROOT_DIR/data}/certs/ca.pem}"

if [[ ! -f "$CERT" ]]; then
  echo "CA certificate not found: $CERT" >&2
  echo "Run: npm run cert" >&2
  exit 1
fi

if [[ "$(uname -s)" != "Darwin" ]]; then
  echo "Automatic trust is macOS-only. Import $CERT into your browser/OS trust store." >&2
  exit 1
fi

echo "Trusting $CERT in the login keychain."
echo "Approve the macOS authentication prompt if one appears."
security add-trusted-cert -r trustRoot -k "$HOME/Library/Keychains/login.keychain-db" "$CERT"
echo "Trusted. Restart Chrome and reopen the https:// HouseDrop URL."
