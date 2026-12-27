#!/usr/bin/env bash
# Signs in to Google for deploys, asking only for Apps Script projects and deployments
# (clasp's default login also asks for Google Cloud, Drive and logs).
set -euo pipefail
cd "$(dirname "$0")"
[ -x node_modules/.bin/clasp ] || npm ci --ignore-scripts --no-audit --no-fund --silent
out="$HOME/family-pool-login.json"
umask 077
node_modules/.bin/clasp -A "$out" -P "$PWD/login/project.json" login --no-localhost --use-project-scopes
printf '\nCopy everything between the lines into the GitHub secret CLASPRC_JSON.\nDo not paste it anywhere else, chat included.\n----------\n'
cat "$out"
printf '\n----------\n'
rm -f "$out"
echo 'The copy on this computer has been deleted.'
