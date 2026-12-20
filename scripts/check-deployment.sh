#!/bin/sh
set -eu
base=${1:?Usage: sh scripts/check-deployment.sh https://your-deployment.vercel.app}
base=${base%/}

fetch() {
    curl --fail --silent --show-error --max-time 20 "$base/$1"
}

fetch '' | grep -q '<title>PulseQuire'
fetch 'demo' | grep -q 'Explore a lab report'
fetch 'api/v1/health' | python3 -c 'import json, sys; sys.exit(json.load(sys.stdin).get("ok") is not True)'
if [ "${REQUIRE_EMAIL:-0}" = 1 ]; then
    fetch 'privacy' | grep -q 'Google and email delivery' || {
        echo 'The public Gmail privacy notice is missing.' >&2
        exit 1
    }
    fetch 'api/v1/auth/options' | python3 -c '
import json, sys
if json.load(sys.stdin).get("email_available") is not True:
    sys.exit("Email is disabled. Check Gmail settings and MEDIBRIDGE_WEB_ORIGIN.")
print("Email configuration detected. Confirm delivery with a test inbox.")'
fi
for sample in 01-standard.pdf 04-scanned-cbc.pdf 05-lipid-table.pdf; do
    fetch "samples/$sample" | python3 -c 'import sys; sys.exit(not sys.stdin.buffer.read().startswith(b"%PDF-"))'
done
status=$(curl --silent --show-error --max-time 20 --output /dev/null --write-out '%{http_code}' "$base/api/v1/home")
if [ "$status" != 401 ]; then
    printf 'Expected HTTP 401 from the signed-out dashboard, got %s\n' "$status" >&2
    exit 1
fi
printf 'PulseQuire homepage, interactive demo, API, sample PDFs and session check passed.\n'
