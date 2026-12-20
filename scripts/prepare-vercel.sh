#!/bin/sh
# Stage the tracked application layout without local accounts, keys or dependencies.
set -eu
root=$(CDPATH='' cd -- "$(dirname -- "$0")/.." && pwd)
out=${1:?Supply a separate staging directory}
mkdir -p "$out/api"
rsync -a "$root/frontend/src" "$root/frontend/public" "$out/"
cp "$root"/frontend/package*.json "$root"/frontend/*.ts "$root"/frontend/*.mjs "$root/frontend/tsconfig.json" "$out/"
rsync -a --exclude '__pycache__' "$root/backend/app" "$out/api/"
cat > "$out/api/index.py" <<'PY'
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent))
from app.main import app
PY
cp "$root/backend/requirements.txt" "$out/requirements.txt"
printf '\npsycopg[binary]>=3.2,<4\n' >> "$out/requirements.txt"
cat > "$out/vercel.json" <<'JSON'
{
  "framework": "nextjs",
  "functions": {
    "src/app/api/reminder-delivery/route.ts": {
      "experimentalTriggers": [{"type":"queue/v2beta","topic":"medicine-reminders"}]
    }
  },
  "crons": [{"path":"/api/reminder-schedule","schedule":"0 0 * * *"}],
  "regions": ["sin1"],
  "buildCommand": "npm run build",
  "rewrites": [{"source": "/api/v1/:path*", "destination": "/api/index"}],
  "build": {"env": {"NEXT_PUBLIC_HOSTED": "1"}}
}
JSON
cp "$root/.vercelignore" "$out/.vercelignore"
