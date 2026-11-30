#!/usr/bin/env bash
# Static build of rabatmat.pl (Cloudflare Free plan, 2026-11). Runs in GitHub Actions (.github/workflows/static.yml),
# or locally on Kenny's machine with the same steps.
#
#   scripts/static/build.sh [full|quick] [--no-deploy]
#     full   export D1 -> run due imports locally -> push changed rows to D1 -> render -> freeze -> deploy
#     quick  export D1 -> render -> freeze -> deploy   (CSS/JS/template fixes: no feed fetch, no D1 writes)
#
# Env: CLOUDFLARE_API_TOKEN (or CLOUDFLARE_EMAIL + CLOUDFLARE_API_KEY), CLOUDFLARE_ACCOUNT_ID, network secrets for
# imports (see run-imports.ts), KSK_WORK (work dir, default .static-work), KSK_PORT (default: a free port).
# D1 cost per full run: ~90 k rows read (one export) + the changed rows written (~1–3 k, capped by d1-diff --max-rows).
set -euo pipefail
MODE=${1:-full}
DEPLOY=1
[[ " $* " == *" --no-deploy "* ]] && DEPLOY=0
cd "$(dirname "$0")/../.."
ROOT=$PWD
WORK=$(realpath -m "${KSK_WORK:-.static-work}")
# a free port by default: other projects run dev servers on this machine and a fixed port silently renders THEIR site
PORT=${KSK_PORT:-$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1])')}
OUT=$ROOT/dist-static
DB_NAME=rabatmat-pl-production
WR="pnpm exec wrangler"
t0=$(date +%s)
step() { echo "::group::$1 (+$(( $(date +%s) - t0 )) s)" 2>/dev/null; echo "== $1"; }
endstep() { echo "::endgroup::"; }

mkdir -p "$WORK"
rm -rf "$WORK/state"

step "build (env render)"
CLOUDFLARE_ENV=render pnpm exec astro build > "$WORK/build.log" 2>&1 || { tail -40 "$WORK/build.log"; exit 1; }
endstep

step "export production D1"
$WR d1 export "$DB_NAME" --remote --output "$WORK/prod.sql" > /dev/null
ls -la "$WORK/prod.sql"
endstep

step "load into local D1"
$WR d1 execute DB --local --persist-to "$WORK/state" -c dist/server/wrangler.json --command "SELECT 1" > /dev/null
SQLITE=$(ls "$WORK"/state/v3/d1/miniflare-D1DatabaseObject/*.sqlite | grep -v metadata | head -1)
python3 scripts/static/d1-load.py --file "$SQLITE" --dump "$WORK/prod.sql" --snapshot "$WORK/before.sqlite"
endstep

if [[ $MODE == full ]]; then
  step "imports (local copy)"
  pnpm exec tsx scripts/static/run-imports.ts --db "$SQLITE" || echo "::warning::every import source failed — rendering the exported data"
  endstep
  step "push changed rows to D1"
  set +e
  python3 scripts/static/d1-diff.py --before "$WORK/before.sqlite" --after "$SQLITE" --out "$WORK/diff.sql"
  rc=$?
  set -e
  if [[ $rc == 0 ]]; then
    if [[ $(wc -l < "$WORK/diff.sql") -gt 2 ]]; then
      $WR d1 execute "$DB_NAME" --remote --file "$WORK/diff.sql" -y > "$WORK/push.log" 2>&1 || { tail -20 "$WORK/push.log"; exit 1; }
      tail -3 "$WORK/push.log"
    fi
  else
    echo "::warning::D1 diff not pushed (rc $rc); the site is rendered from the local import anyway"
  fi
  endstep
fi

step "render + freeze"
$WR dev -c dist/server/wrangler.json --local --persist-to "$WORK/state" --port "$PORT" --ip 127.0.0.1 --show-interactive-dev-session=false > "$WORK/dev.log" 2>&1 &
DEV=$!
trap 'kill $DEV 2>/dev/null || true' EXIT
for i in $(seq 1 90); do
  curl -sf -o /dev/null "http://127.0.0.1:$PORT/robots.txt" && break
  sleep 1
  [[ $i == 90 ]] && { tail -30 "$WORK/dev.log"; exit 1; }
done
python3 -u scripts/static/freeze.py --base "http://127.0.0.1:$PORT" --client dist/client --db "$SQLITE" --out "$OUT" \
  --media-cache "$WORK/media-cache" --workers "${KSK_FREEZE_WORKERS:-6}"
kill $DEV 2>/dev/null || true
trap - EXIT
endstep

step "seo audit (technical SEO regression gate)"
python3 scripts/static/seo-audit.py --out "$OUT"
endstep

if [[ $DEPLOY == 1 ]]; then
  step "deploy assets-only Worker rabatmat-pl"
  $WR deploy -c wrangler.static.jsonc 2>&1 | grep -v -i -E 'token|key' | tail -8
  endstep
  step "smoke test"
  python3 scripts/static/smoke.py https://rabatmat.pl
  endstep
fi
echo "done in $(( $(date +%s) - t0 )) s"
