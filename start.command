#!/bin/sh
cd "$(dirname "$0")" || exit 1
command -v node >/dev/null || { echo "Node.js is missing. Install Node 22 LTS or newer from https://nodejs.org and run this file again."; exit 1; }
exec node scripts/start-local.mjs
