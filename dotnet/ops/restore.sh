#!/usr/bin/env bash
# استعادة نسخة احتياطية إلى قاعدة ومجلد جديدين (لا تكتب فوق الإنتاج أبدًا)
# الاستخدام: BACKUP=/backups/<ts> TARGET_DB_URL=postgres://.../hojoom_restore TARGET_UPLOADS=/data/uploads-restore ./restore.sh
set -euo pipefail
: "${BACKUP:?}" "${TARGET_DB_URL:?}" "${TARGET_UPLOADS:?}"
(cd "$BACKUP" && sha256sum -c SHA256SUMS)
if [ "$(psql "$TARGET_DB_URL" -Atc "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema='public'")" != "0" ]; then echo "القاعدة الهدف ليست فارغة — أوقفت الاستعادة"; exit 1; fi
pg_restore --no-owner --no-privileges --exit-on-error --jobs=4 --dbname="$TARGET_DB_URL" "$BACKUP/db.dump"
mkdir -p "$TARGET_UPLOADS" && tar -xzf "$BACKUP/uploads.tgz" -C "$TARGET_UPLOADS"
psql "$TARGET_DB_URL" -Atc "SELECT 'restored_ledger=' || COALESCE(MAX(created_at),'-') FROM wallet_ledger UNION ALL SELECT 'restored_audit=' || COALESCE(MAX(at),'-') FROM audit_log"
