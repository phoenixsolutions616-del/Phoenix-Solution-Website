#!/bin/sh
# Copy the Google OAuth "Client secret" first, then run this. It reads the clipboard
# and stores it as a secret on the website and the backup worker, without printing it.
set -e
cd "$(dirname "$0")/.."
export XDG_CONFIG_HOME="$HOME/.config-phoenix" WRANGLER_HIDE_BANNER=true
S="$(pbpaste | tr -d '[:space:]')"
case "$S" in GOCSPX-*) ;; *) echo "The clipboard doesn't look like a Google client secret (should start GOCSPX-). Copy it and try again."; exit 1;; esac
printf %s "$S" | npx wrangler pages secret put GOOGLE_CLIENT_SECRET --project-name phoenix-solution-website >/dev/null
printf %s "$S" | npx wrangler secret put GOOGLE_CLIENT_SECRET --config backup-worker/wrangler.toml >/dev/null
printf '' | pbcopy
echo "Saved the Google client secret (website + backup worker). Clipboard cleared."
