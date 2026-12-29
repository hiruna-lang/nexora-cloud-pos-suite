#!/usr/bin/env bash
# Exercise file handling only, without credentials, a database or network access.
set -euo pipefail
export OUT="$(mktemp -d)"
trap 'rm -rf "$OUT"' EXIT
export PGHOST=localhost PGUSER=test TARGET_DB=test_db BACKUP_ENCRYPTION_RECIPIENT=test BACKUP_REMOTE_BUCKET=s3://test
pg_dump() { printf 'fixture'; }
age() { printf 'test ciphertext' > "$4"; }
aws() { cp "$3" "$OUT/"; }
export -f pg_dump age aws
script="$(dirname "$0")/encrypted-backup.sh"
bash "$script"
(cd "$OUT" && sha256sum -c ./*.sha256)
if TARGET_DB=../escape bash "$script"; then exit 1; fi
if BACKUP_REMOTE_BUCKET=local bash "$script"; then exit 1; fi
