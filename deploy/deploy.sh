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

# Accept a pasted editor link or stray spaces and quotes; describe other mistakes without showing the value.
clean() {
  local id; id=$(printf '%s' "$1" | tr -d "[:space:]\"'")
  [[ $id =~ /projects/([A-Za-z0-9_-]+) ]] && id=${BASH_REMATCH[1]}
  printf '%s' "$id"
}
SCRIPT_ID=$(clean "$SCRIPT_ID")
if [ "$SCRIPT_ID" = "$(clean "${OTHER_ID:-}")" ]; then
  echo "::error::APP_SCRIPT_ID and GATE_SCRIPT_ID are the same project, so one would overwrite the other. Nothing was uploaded."
  exit 1
fi
hint="Copy it from script.google.com: open the project, then Project Settings > IDs > Script ID."
case $SCRIPT_ID in
  AKfyc*) echo "::error::The ID saved for '$dir' is a deployment ID, not a Script ID. $hint"; exit 1 ;;
  *[!A-Za-z0-9_-]*) echo "::error::The ID saved for '$dir' contains characters a Script ID never has. $hint"; exit 1 ;;
esac
[ ${#SCRIPT_ID} -ge 40 ] || { echo "::error::The ID saved for '$dir' is only ${#SCRIPT_ID} characters; a Script ID is about 57. $hint"; exit 1; }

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

run "open the Apps Script project. The saved ID has ${#SCRIPT_ID} characters and may be wrong, or belong to another Google account. $hint Failed" --json list-deployments
run "upload the files" push --force
run "list deployments" --json list-deployments
mapfile -t ids < <(jq -r '.[] | select(.versionNumber != null) | .deploymentId' "$tmp/out")
note="GitHub ${GITHUB_SHA:-local}"
case ${#ids[@]} in
  0) run "create the web app" create-deployment --description "${note:0:14}"; echo "::notice::$dir: created the web app." ;;
  1) run "update the web app" update-deployment "${ids[0]}" --description "${note:0:14}"; echo "::notice::$dir: updated the web app. Its link is unchanged." ;;
  *) echo "::error::'$dir' has ${#ids[@]} deployments, so it is unclear which one the family uses. In Apps Script, open Deploy > Manage deployments and archive the extras."; exit 1 ;;
esac
