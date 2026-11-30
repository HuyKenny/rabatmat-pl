#!/usr/bin/env bash
# Copies the import network secrets from ~/ai/credentials into the GitHub secrets of HuyKenny/rabatmat-pl
# (used by .github/workflows/static.yml). Values go through stdin, nothing is printed. Re-run after a key rotation.
# The scoped Cloudflare token (CLOUDFLARE_API_TOKEN) is created by scripts/static/cf-token.py.
set -euo pipefail
C=/home/kenny/ai/credentials
REPO=HuyKenny/rabatmat-pl
val() { grep -h "^$1=" "${@:2}" 2>/dev/null | head -1 | cut -d= -f2- | sed -E "s/^[\"']//; s/[\"']$//"; }
put() { [[ -n "$2" ]] || { echo "skip $1 (no value)"; return; }; printf %s "$2" | gh secret set "$1" -R "$REPO"; echo "set $1"; }
KM=$C/.kuponmat-credentials.env
SK=$C/.rabatmat-pl-credentials.env
for n in EHUB_PUBLISHER_ID EHUB_API_KEY CJ_API_KEY DOGNET_EMAIL DOGNET_PASSWORD ESPOLUPRACE_NETWORK_ID ESPOLUPRACE_API_KEY; do
  put "$n" "$(val "$n" "$KM")"
done
put CJ_WEBSITE_ID "$(val CJ_WEBSITE_ID_PL "$SK")"            # rabatmat.pl's own CJ website (PID — to be supplied)
put DOGNET_CHANNEL_CODE "$(val DOGNET_CHANNEL_CODE_PL "$SK")"
put AFFIAL_AID "$(val AFFIAL_AID "$C/.affial-credentials.env")"
put AFFILIATEPORT_API_KEY_FULL "$(val AFFILIATEPORT_API_KEY_FULL "$C/.affiliateport-credentials.env")"
for n in AWIN_API_TOKEN AWIN_PUBLISHER_ID; do
  put "$n" "$(val "$n" "$C/.awin-credentials.env")"
done
put CLOUDFLARE_ACCOUNT_ID "$(val CF_ACCOUNT_ID "$SK")"
