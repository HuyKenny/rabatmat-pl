#!/usr/bin/env bash
# Fresh local state for e2e: build, migrations, seed (fixtures only, no network). Usage: bash scripts/e2e-setup.sh
set -euo pipefail
cd "$(dirname "$0")/.."
export PATH=/home/kenny/.nvm/versions/node/v22.23.1/bin:$PATH
export KSK_STATE_DIR=tmp/e2e-state
rm -rf tmp/e2e-state
npx astro build >/dev/null
CI=1 npx wrangler d1 migrations apply DB --local --persist-to tmp/e2e-state </dev/null >/dev/null
npx tsx scripts/seed-dev.ts
