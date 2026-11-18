#!/bin/sh
set -e
# Volume Railway dipasang sebagai root. Siapkan folder data lalu jalankan aplikasi sebagai user "node" (bukan root).
if [ "$(id -u)" = "0" ]; then
  mkdir -p "${DATA_DIR:-/data}/uploads"
  chown -R node:node "${DATA_DIR:-/data}"
  export HOME=/home/node
  exec setpriv --reuid=node --regid=node --init-groups "$@"
fi
exec "$@"
