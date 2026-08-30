#!/usr/bin/env bash

set -euo pipefail

ENV_FILE="${CLOUD_TEST_ENV_FILE:-.env.cloud}"

if [[ ! -f "$ENV_FILE" ]]; then
  printf 'Environment file not found: %s\n' "$ENV_FILE" >&2
  exit 2
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

export RUN_CLOUD_REST_INTEGRATION=true
export CLOUD_TEST_ENV_FILE="$ENV_FILE"

npm run test:integration:cloud --workspace=@ai-tutor/api
