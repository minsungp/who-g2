#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
exec /opt/homebrew/bin/python3 -I -B field/recall.py
