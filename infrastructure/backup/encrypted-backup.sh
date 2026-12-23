#!/usr/bin/env bash
# ==============================================================================
# Nexora Cloud POS Suite — Automated Encrypted Off-Server PostgreSQL Backup
# Requirements: pg_dump, age (or gpg), sha256sum, awscli/rclone configured
# Never treat local-only VPS backups as sufficient disaster recovery.
# ==============================================================================
set -euo pipefail

: "${PGHOST:?Set PGHOST}"
: "${PGPORT:=5432}"
: "${PGUSER:?Set PGUSER}"
: "${TARGET_DB:?Set TARGET_DB}"
: "${BACKUP_ENCRYPTION_RECIPIENT:?Set BACKUP_ENCRYPTION_RECIPIENT (age public key)}"
: "${BACKUP_REMOTE_BUCKET:?Set BACKUP_REMOTE_BUCKET (e.g. s3://nexora-dr-backups)}"

STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
WORKDIR="$(mktemp -d)"
trap 'rm -rf "$WORKDIR"' EXIT

DUMP_FILE="$WORKDIR/${TARGET_DB}_${STAMP}.dump"
ENC_FILE="${DUMP_FILE}.age"
SHA_FILE="${ENC_FILE}.sha256"

echo "[Nexora Backup] Starting custom-format dump for ${TARGET_DB} at ${STAMP} UTC"
pg_dump --format=custom --no-owner --no-privileges --host="$PGHOST" --port="$PGPORT" --username="$PGUSER" "$TARGET_DB" > "$DUMP_FILE"

echo "[Nexora Backup] Encrypting dump with age recipient"
age -r "$BACKUP_ENCRYPTION_RECIPIENT" -o "$ENC_FILE" "$DUMP_FILE"
rm -f "$DUMP_FILE"

sha256sum "$ENC_FILE" > "$SHA_FILE"
SIZE_BYTES="$(stat -c%s "$ENC_FILE")"

echo "[Nexora Backup] Uploading encrypted artifact (${SIZE_BYTES} bytes) to off-server storage"
aws s3 cp "$ENC_FILE" "${BACKUP_REMOTE_BUCKET}/${TARGET_DB}/${TARGET_DB}_${STAMP}.dump.age" --only-show-errors
aws s3 cp "$SHA_FILE" "${BACKUP_REMOTE_BUCKET}/${TARGET_DB}/${TARGET_DB}_${STAMP}.dump.age.sha256" --only-show-errors

echo "[Nexora Backup] Completed & uploaded successfully: ${TARGET_DB}_${STAMP}.dump.age"
