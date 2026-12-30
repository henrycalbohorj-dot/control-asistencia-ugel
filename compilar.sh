#!/usr/bin/env bash
# Compila el servidor y las pantallas. Necesita Node.js 22 o superior
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
(cd backend && npm ci --no-audit --no-fund && npm run build)
(cd frontend && npm ci --no-audit --no-fund && npm run build)
rm -rf backend/public && cp -r frontend/out backend/public
echo "Listo."
