#!/usr/bin/env bash

set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)"
cd "$ROOT"
# The suite reads only the repository's .env.cloud and validates it itself.
npm run test:integration:cloud --workspace=@ai-tutor/api
