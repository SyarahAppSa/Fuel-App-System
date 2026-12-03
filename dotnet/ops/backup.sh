#!/usr/bin/env bash
# نسخة احتياطية كاملة لمنصة هجوم: قاعدة PostgreSQL + المرفقات، مع بصمات للتحقق
# الاستخدام: DATABASE_URL=postgres://... UPLOADS_DIR=/data/uploads BACKUP_DIR=/backups ./backup.sh
set -euo pipefail
: "${DATABASE_URL:?}" "${UPLOADS_DIR:?}" "${BACKUP_DIR:?}"
ts=$(date -u +%Y%m%dT%H%M%SZ); out="$BACKUP_DIR/$ts"; mkdir -p "$out"
pg_dump --format=custom --no-owner --no-privileges --file="$out/db.dump" "$DATABASE_URL"
tar -czf "$out/uploads.tgz" -C "$UPLOADS_DIR" .
psql "$DATABASE_URL" -Atc "SELECT 'last_ledger=' || COALESCE(MAX(created_at),'-') FROM wallet_ledger UNION ALL SELECT 'last_audit=' || COALESCE(MAX(at),'-') FROM audit_log" > "$out/last-point.txt"
(cd "$out" && sha256sum db.dump uploads.tgz > SHA256SUMS)
echo "$out"
