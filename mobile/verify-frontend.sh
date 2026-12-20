#!/usr/bin/env bash
set -euo pipefail

npm ci
npm run format:check
npm run lint
npm test -- --reporter=default --reporter=json --outputFile=frontend-tests.json
npm run build
npm run build:mobile
if grep -rEq 'sync\.(available|pick|list|confirm)|Синхронізація' dist/assets; then exit 1; fi
grep -rEq 'sync\.available' dist-mobile/assets
