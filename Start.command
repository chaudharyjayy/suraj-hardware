#!/bin/bash
set -e
cd "$(dirname "$0")"
umask 077
if ! command -v node >/dev/null || ! node -e 'if(!require("node:crypto").argon2) process.exit(1)' ; then
  echo "Use Node.js 24.8 or newer to start this private preview."
  exit 1
fi
exec node --env-file-if-exists=.env start.mjs
