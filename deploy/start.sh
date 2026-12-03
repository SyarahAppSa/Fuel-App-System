#!/usr/bin/env bash
# يشغّل الخادم الحالي داخليًا ثم خدمة .NET على المنفذ العام. توقف أيٍّ منهما يوقف الحاوية (فتعيد المنصة تشغيلها).
set -euo pipefail
export FUELAPP_DB="${FUELAPP_DB:-/data/fuelapp.db}" FUELAPP_UPLOADS="${FUELAPP_UPLOADS:-/data/uploads}"
mkdir -p "$(dirname "$FUELAPP_DB")" "$FUELAPP_UPLOADS"
PORT=3001 HOST=127.0.0.1 node --no-warnings server/index.js &
node_pid=$!
for i in $(seq 1 60); do node -e "fetch('http://127.0.0.1:3001/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))" && break || sleep 1; done
export ASPNETCORE_URLS="http://0.0.0.0:${PORT:-8080}" Legacy__BaseUrl="${Legacy__BaseUrl:-http://127.0.0.1:3001}"
export Hojoom__SecretKeyFile="${Hojoom__SecretKeyFile:-$(dirname "$FUELAPP_DB")/.fuelapp-secret.key}"
# أثناء النقل: نفس ملف القاعدة المشترك (SQLite) — بعد اكتمال النقل يُغيَّر إلى Postgres
export Database__Provider="${Database__Provider:-Sqlite}" ConnectionStrings__Hojoom="${ConnectionStrings__Hojoom:-Data Source=$FUELAPP_DB;Default Timeout=30}"
ASPNETCORE_CONTENTROOT=/app/net/api dotnet net/api/Hojoom.Api.dll &
net_pid=$!
wait -n "$node_pid" "$net_pid"; code=$?
kill "$node_pid" "$net_pid" 2>/dev/null || true
exit "$code"
