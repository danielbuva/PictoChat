#!/usr/bin/env bash
set -euo pipefail

# Keep the snapshot in Convex so the runner never downloads sensitive data.
checkpoint_log=$(mktemp)
trap 'rm -f "$checkpoint_log"' EXIT
npx --no-install convex export --include-file-storage "$@" 2>&1 | tee "$checkpoint_log"
if [[ $(<"$checkpoint_log") != *"Snapshot export completed at"* ]]; then
  echo "Convex did not confirm a completed snapshot. Deployment stopped."
  exit 1
fi
