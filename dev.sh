#!/bin/sh
# Start the backend on this machine.
#   ./dev.sh        prices from the file named in .env (SET100_EOD_CSV); made-up prices when it names none
#   ./dev.sh mock   made-up prices, whatever .env says. Use this before recording or sharing a screen.
cd "$(dirname "$0")" || exit 1
if [ "$1" = "mock" ]; then
  export SET100_EOD_CSV=
fi
SSL_CERT_FILE="$(.venv/bin/python -m certifi)"
export SSL_CERT_FILE
exec .venv/bin/uvicorn app.main:app --app-dir server --port "${PORT:-8000}"
