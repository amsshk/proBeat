#!/bin/sh
set -eu
umask 077
mkdir -p "$BEATDESIGN_DATA_DIR/template" "$BEATDESIGN_DATA_DIR/users"
cp /opt/flow/template.db "$BEATDESIGN_DATA_DIR/template/local.db"
exec node /srv/flow/.output/server/index.mjs
