#!/bin/sh
# Create the self-signed certificate that signs Dogear builds.
# Usage: scripts/create-signing-cert.sh [DIRECTORY]
# DIRECTORY defaults to $DOGEAR_SIGNING_DIR, then ~/.config/dogear-signing.
# It writes certificate.p12 and password there. It never touches a keychain.
set -eu

dir=${1:-${DOGEAR_SIGNING_DIR:-$HOME/.config/dogear-signing}}

if [ -e "$dir/certificate.p12" ]; then
	echo "create-signing-cert.sh: $dir/certificate.p12 already exists." >&2
	echo "A new certificate changes the designated requirement, so macOS treats new builds as a different app." >&2
	exit 1
fi

umask 077
mkdir -p "$dir"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

cat >"$tmp/cert.cnf" <<'EOF'
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = Dogear Self-Signed
[ext]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
EOF

# macOS's own LibreSSL writes a .p12 that `security import` reads. OpenSSL 3 and later do not by default.
openssl=/usr/bin/openssl
password=$($openssl rand -hex 24)
$openssl req -x509 -newkey rsa:2048 -nodes -days 7300 -config "$tmp/cert.cnf" \
	-keyout "$tmp/key.pem" -out "$tmp/cert.pem" 2>/dev/null
$openssl pkcs12 -export -name "Dogear Self-Signed" -inkey "$tmp/key.pem" -in "$tmp/cert.pem" \
	-out "$tmp/certificate.p12" -passout "pass:$password"
# certificate.p12 goes in last: a run that stops earlier leaves no certificate, so the next run starts over.
printf '%s\n' "$password" >"$dir/password"
mv "$tmp/certificate.p12" "$dir/certificate.p12"

echo "Wrote $dir/certificate.p12 and $dir/password."
echo "SHA-1: $($openssl x509 -in "$tmp/cert.pem" -noout -fingerprint -sha1 | cut -d= -f2 | tr -d :)"
echo "Back up both files in a password manager. See docs/release.md."
