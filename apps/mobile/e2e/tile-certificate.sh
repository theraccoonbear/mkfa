#!/usr/bin/env bash
# Make a certificate for the stand-in of the tile server, valid for two days,
# and the authority that a test device has to trust: ca.pem.
#
# Usage: tile-certificate.sh DIRECTORY
set -euo pipefail
[ "$#" -eq 1 ] || { echo "usage: tile-certificate.sh DIRECTORY" >&2; exit 2; }
mkdir -p "$1"
cd "$1"
cat >ca.cnf <<'EOF'
[req]
distinguished_name = name
x509_extensions = ca
prompt = no
[name]
CN = mkfa test authority
[ca]
basicConstraints = critical, CA:TRUE
keyUsage = critical, keyCertSign
subjectKeyIdentifier = hash
EOF
cat >server.cnf <<'EOF'
subjectAltName = DNS:tiles.openfreemap.org, DNS:services.arcgis.com, DNS:services3.arcgis.com, DNS:s3.amazonaws.com, DNS:backend.mkfa.test, DNS:accounts.google.com, DNS:www.facebook.com, DNS:github.com
extendedKeyUsage = serverAuth
EOF
openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 2 -config ca.cnf -keyout ca.key -out ca.pem 2>/dev/null
openssl req -new -newkey rsa:2048 -nodes -subj /CN=tiles.openfreemap.org -keyout server.key -out server.csr 2>/dev/null
openssl x509 -req -in server.csr -CA ca.pem -CAkey ca.key -set_serial 1 -sha256 -days 2 \
    -extfile server.cnf -out server.pem 2>/dev/null
