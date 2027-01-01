#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
if [[ -z "${DATA_DIR:-}" && -f "$ROOT_DIR/.env" ]]; then
  DATA_DIR="$(sed -n 's/^[[:space:]]*DATA_DIR[[:space:]]*=[[:space:]]*//p' "$ROOT_DIR/.env" | head -n 1 | tr -d "\"'")"
fi
if [[ -n "${DATA_DIR:-}" && "$DATA_DIR" != /* ]]; then
  DATA_DIR="$ROOT_DIR/$DATA_DIR"
fi
CERT_DIR="${1:-${DATA_DIR:-$ROOT_DIR/data}/certs}"
mkdir -p "$CERT_DIR"
chmod 700 "$CERT_DIR"

if ! command -v openssl >/dev/null 2>&1; then
  echo "openssl is required to generate local certificates." >&2
  exit 1
fi

collect_ipv4() {
  local output="$1"
  if [[ -n "$output" ]]; then
    printf '%s\n' "$output"
  fi
}

{
  collect_ipv4 "${LAN_IP:-}"
  if command -v ipconfig >/dev/null 2>&1; then
    for iface in en0 en1 en2 en3 en4; do
      ipconfig getifaddr "$iface" 2>/dev/null || true
    done
  fi
  if command -v ip >/dev/null 2>&1; then
    ip -4 -o addr show scope global 2>/dev/null | awk '{print $4}' | cut -d/ -f1 || true
  fi
  if command -v ifconfig >/dev/null 2>&1; then
    ifconfig 2>/dev/null | awk '/inet / {print $2}' | sed 's/^addr://' || true
  fi
} | awk -F. 'NF==4 && $0 !~ /^127\./ && $0 !~ /^0\./ && $0 !~ /^169\.254\./ && !seen[$0]++' | sort -u > "$CERT_DIR/ips.txt"

SAN="DNS:localhost,IP:127.0.0.1,IP:::1"
while IFS= read -r ip; do
  [[ -n "$ip" ]] || continue
  SAN="$SAN,IP:$ip"
done < "$CERT_DIR/ips.txt"

echo "Certificate SANs: $SAN"

if [[ ! -f "$CERT_DIR/ca.key" || ! -f "$CERT_DIR/ca.pem" ]]; then
  echo "Creating local root CA..."
  openssl req -x509 -newkey rsa:2048 -nodes \
    -keyout "$CERT_DIR/ca.key" \
    -out "$CERT_DIR/ca.pem" \
    -days 3650 -sha256 \
    -subj "/CN=HouseDrop Local CA" \
    -addext "basicConstraints=critical,CA:TRUE" \
    -addext "keyUsage=critical,keyCertSign,cRLSign"
else
  echo "Reusing existing local root CA."
fi

echo "Creating server certificate..."
openssl req -newkey rsa:2048 -nodes \
  -keyout "$CERT_DIR/server.key" \
  -out "$CERT_DIR/server.csr" \
  -subj "/CN=HouseDrop Local"

EXT_FILE="$(mktemp)"
trap 'rm -f "$EXT_FILE"' EXIT
cat > "$EXT_FILE" <<EOF
basicConstraints=CA:FALSE
keyUsage=digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=$SAN
authorityKeyIdentifier=keyid,issuer
subjectKeyIdentifier=hash
EOF

openssl x509 -req \
  -in "$CERT_DIR/server.csr" \
  -CA "$CERT_DIR/ca.pem" \
  -CAkey "$CERT_DIR/ca.key" \
  -CAcreateserial \
  -out "$CERT_DIR/server.crt" \
  -days 397 -sha256 \
  -extfile "$EXT_FILE"

rm -f "$CERT_DIR/server.csr"
chmod 600 "$CERT_DIR/ca.key" "$CERT_DIR/server.key"
chmod 644 "$CERT_DIR/ca.pem" "$CERT_DIR/server.crt"

echo
echo "Generated:"
echo "  CA:     $CERT_DIR/ca.pem"
echo "  Cert:   $CERT_DIR/server.crt"
echo "  Key:    $CERT_DIR/server.key"
echo
echo "Trust the CA on this Mac (Chrome will then accept the HTTPS origin):"
echo "  security add-trusted-cert -r trustRoot -k \"$HOME/Library/Keychains/login.keychain-db\" \"$CERT_DIR/ca.pem\""
echo "Other devices must trust ca.pem once, or use Chrome's 'Keep' for HTTP downloads."
