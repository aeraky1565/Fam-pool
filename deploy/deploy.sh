#!/usr/bin/env bash
# Usage: SCRIPT_ID=... CLASPRC_JSON=... deploy/deploy.sh app|gate
# Uploads one folder to its Apps Script project, then updates its web app in place
# so the link never changes. Creates the web app the first time.
# Logs of a public repository are public: never print clasp's output, IDs or links.
set -euo pipefail

dir=${1:?folder}
root=$(cd "$(dirname "$0")/.." && pwd)
clasp=${CLASP:-$root/deploy/node_modules/.bin/clasp}
[ -n "${CLASPRC_JSON:-}" ] || { echo "::error::The CLASPRC_JSON secret is missing."; exit 1; }
[ -n "${SCRIPT_ID:-}" ] || { echo "::error::The script ID secret for '$dir' is missing."; exit 1; }

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
umask 077
printf '%s' "$CLASPRC_JSON" > "$tmp/.clasprc.json"
jq -e . "$tmp/.clasprc.json" > /dev/null 2>&1 || { echo "::error::CLASPRC_JSON is not complete JSON. Copy the whole file, including the outer braces."; exit 1; }
cp -r "$root/$dir" "$tmp/src"
jq -n --arg id "$SCRIPT_ID" '{scriptId: $id, rootDir: "src"}' > "$tmp/.clasp.json"
cd "$tmp"

run() { # run <what> <clasp args...>: output goes to $tmp/out; on failure, say why with IDs removed
  local what=$1; shift
  if ! "$clasp" -A "$tmp/.clasprc.json" -P "$tmp/.clasp.json" "$@" > "$tmp/out" 2> "$tmp/err"; then
    echo "::error::Could not $what for '$dir'. $(cat "$tmp/err" "$tmp/out" | tr '\n' ' ' | sed -E 's/[A-Za-z0-9_-]{25,}/[hidden]/g' | cut -c1-400)"
    exit 1
  fi
}

run "upload the files" push --force
run "list deployments" --json list-deployments
mapfile -t ids < <(jq -r '.[] | select(.versionNumber != null) | .deploymentId' "$tmp/out")
note="GitHub ${GITHUB_SHA:-local}"
case ${#ids[@]} in
  0) run "create the web app" create-deployment --description "${note:0:14}"; echo "$dir: created the web app." ;;
  1) run "update the web app" update-deployment "${ids[0]}" --description "${note:0:14}"; echo "$dir: updated the web app. Its link is unchanged." ;;
  *) echo "::error::'$dir' has ${#ids[@]} deployments, so it is unclear which one the family uses. In Apps Script, open Deploy > Manage deployments and archive the extras."; exit 1 ;;
esac
