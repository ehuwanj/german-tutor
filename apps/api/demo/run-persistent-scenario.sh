#!/usr/bin/env bash

set -euo pipefail

ENV_FILE="${DEMO_ENV_FILE:-.env.cloud}"
if [[ ! -f "$ENV_FILE" ]]; then
  printf 'Environment file not found: %s\n' "$ENV_FILE" >&2
  exit 2
fi

set -a
# shellcheck disable=SC1090
source "$ENV_FILE"
set +a

API_BASE_URL="${API_BASE_URL%/}"
SUPABASE_URL="${SUPABASE_URL%/}"
DEMO_EMAIL="${DEMO_EMAIL:-demo.scenario@emate.ai}"
RUN_ID="${RUN_ID:-$(date -u +%Y%m%d%H%M%S)}"
SCENARIO_KEY="housing.viewing_apartment"

for name in API_BASE_URL SUPABASE_URL SUPABASE_ANON_KEY SUPABASE_SERVICE_ROLE_KEY DEMO_PASSWORD; do
  if [[ -z "${!name:-}" ]]; then
    printf '%s is required in %s.\n' "$name" "$ENV_FILE" >&2
    exit 2
  fi
done
if [[ "$CONFIRM_CLOUD_WRITE" != true ]]; then
  printf '%s\n' 'Set CONFIRM_CLOUD_WRITE=true: this demo intentionally keeps its cloud data.' >&2
  exit 2
fi
if [[ "$DEMO_PASSWORD" == *'<'* || ${#DEMO_PASSWORD} -lt 12 ]]; then
  printf '%s\n' 'Set DEMO_PASSWORD to a strong demo-only password of at least 12 characters.' >&2
  exit 2
fi
if ! command -v curl >/dev/null 2>&1 || ! command -v node >/dev/null 2>&1; then
  printf '%s\n' 'curl and Node.js are required.' >&2
  exit 2
fi

json_get() {
  node -e '
    const fs = require("node:fs");
    const value = process.argv[1].split(".").reduce((current, key) => current?.[key], JSON.parse(fs.readFileSync(0, "utf8")));
    if (value !== undefined && value !== null) process.stdout.write(String(value));
  ' "$1"
}

json_credentials() {
  node -e 'process.stdout.write(JSON.stringify({email: process.argv[1], password: process.argv[2]}))' "$DEMO_EMAIL" "$DEMO_PASSWORD"
}

json_utterance() {
  node -e '
    process.stdout.write(JSON.stringify({
      role: "learner", modality: "speech", transcript: process.argv[1],
      speechMs: 2800, asrConfidence: 0.97, isFinal: true,
      occurredAt: new Date().toISOString(), sourceTrust: "client_relayed"
    }));
  ' "$1"
}

http_json() {
  local method="$1" url="$2" token="${3:-}" key="${4:-}" body="${5-}"
  local response status payload
  local -a args=(-sS -X "$method" -H 'Accept: application/json')
  [[ -n "$token" ]] && args+=(-H "Authorization: Bearer $token")
  [[ -n "$key" ]] && args+=(-H "Idempotency-Key: $key")
  if (($# >= 5)); then
    args+=(-H 'Content-Type: application/json' --data-binary @-)
    response=$(printf '%s' "$body" | curl "${args[@]}" -w $'\n%{http_code}' "$url")
  else
    [[ "$method" == POST ]] && args+=(-H 'Content-Length: 0')
    response=$(curl "${args[@]}" -w $'\n%{http_code}' "$url")
  fi
  status="${response##*$'\n'}"
  payload="${response%$'\n'*}"
  if [[ ! "$status" =~ ^2[0-9][0-9]$ ]]; then
    printf 'HTTP %s: %s %s\n%s\n' "$status" "$method" "$url" "$payload" >&2
    return 1
  fi
  printf '%s' "$payload"
}

api_get() { http_json GET "$API_BASE_URL$2" "$1"; }
api_post() { http_json POST "$API_BASE_URL$2" "$1" "$3" "${4-}"; }
new_key() { printf 'common-demo-%s-%s-%s' "$RUN_ID" "$1" "$(node -e 'process.stdout.write(require("node:crypto").randomUUID())')"; }
command() { api_post "$TOKEN" "/v1/scenario-sessions/$SESSION_ID/commands/$1" "$(new_key "$1")" '{}'; }

printf '%s\n' 'Checking cloud API...'
http_json GET "$API_BASE_URL/health/live" >/dev/null
http_json GET "$API_BASE_URL/health/ready" >/dev/null

credentials=$(json_credentials)
admin_body=$(node -e 'process.stdout.write(JSON.stringify({email: process.argv[1], password: process.argv[2], email_confirm: true}))' "$DEMO_EMAIL" "$DEMO_PASSWORD")
admin_args=(-sS -H "apikey: $SUPABASE_SERVICE_ROLE_KEY" -H 'Content-Type: application/json')
if [[ "$SUPABASE_SERVICE_ROLE_KEY" != sb_secret_* ]]; then
  admin_args+=(-H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY")
fi
admin_response=$(printf '%s' "$admin_body" | curl "${admin_args[@]}" -X POST --data-binary @- -w $'\n%{http_code}' "$SUPABASE_URL/auth/v1/admin/users")
admin_status="${admin_response##*$'\n'}"
if [[ ! "$admin_status" =~ ^2[0-9][0-9]$ && "$admin_status" != 422 ]]; then
  printf 'Unable to create or reuse demo user (HTTP %s).\n%s\n' "$admin_status" "${admin_response%$'\n'*}" >&2
  exit 1
fi

auth=$(printf '%s' "$credentials" | curl -sS --fail-with-body -X POST \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Authorization: Bearer $SUPABASE_ANON_KEY" \
  -H 'Content-Type: application/json' --data-binary @- \
  "$SUPABASE_URL/auth/v1/token?grant_type=password")
TOKEN=$(printf '%s' "$auth" | json_get access_token)
USER_ID=$(printf '%s' "$auth" | json_get user.id)

printf 'Running persistent demo learner %s through %s...\n' "$DEMO_EMAIL" "$SCENARIO_KEY"
onboarding='{"learnerLanguage":"zh-CN","selfReportedCefr":"B1","goalKeys":["housing"],"correctionMode":"balanced","preferredSessionMinutes":8,"timezone":"Europe/Berlin","windowKind":"none"}'
api_post "$TOKEN" /v1/onboarding "$(new_key onboarding)" "$onboarding" >/dev/null
api_post "$TOKEN" /v1/baseline-sessions "$(new_key baseline)" '{"speechSeconds":120}' >/dev/null
api_get "$TOKEN" '/v1/scenarios/recommendations?limit=20' >/dev/null

session=$(api_post "$TOKEN" /v1/scenario-sessions "$(new_key create-session)" "{\"scenarioKey\":\"$SCENARIO_KEY\",\"difficultyMode\":\"standard\"}")
SESSION_ID=$(printf '%s' "$session" | json_get id)
command brief >/dev/null
command start_roleplay >/dev/null

turns=(
  'Guten Tag, ich bin wegen der Wohnungsbesichtigung hier.'
  'Die Wohnung gefällt mir, weil sie hell und ruhig ist.'
  'Wie hoch ist die Warmmiete und was ist in den Nebenkosten enthalten?'
  'Sind die Heizkosten schon enthalten oder kommen sie noch dazu?'
  'Ab wann wäre die Wohnung verfügbar?'
  'Ich interessiere diese Wohnung und würde sie gern mieten.'
  'Welche Unterlagen brauchen Sie von mir?'
  'Wie wäre der nächste Schritt im Bewerbungsverfahren?'
)
for turn in "${turns[@]}"; do
  api_post "$TOKEN" "/v1/scenario-sessions/$SESSION_ID/utterances" "$(new_key utterance)" "$(json_utterance "$turn")" >/dev/null
done
api_post "$TOKEN" "/v1/scenario-sessions/$SESSION_ID/usage" "$(new_key usage)" '{"learnerAudioSeconds":22.4,"tutorAudioSeconds":17.6,"turnCount":8}' >/dev/null
command complete_roleplay >/dev/null
command begin_analysis >/dev/null
command publish_feedback >/dev/null

feedback=''
for _ in $(seq 1 60); do
  if feedback=$(api_get "$TOKEN" "/v1/scenario-sessions/$SESSION_ID/feedback" 2>/dev/null); then break; fi
  sleep 2
done
if [[ -z "$feedback" ]]; then
  printf '%s\n' 'Timed out waiting for real-LLM feedback.' >&2
  exit 1
fi
FEEDBACK_COUNT=$(printf '%s' "$feedback" | json_get items.length)
if ((FEEDBACK_COUNT < 1 || FEEDBACK_COUNT > 3)); then
  printf 'Expected 1-3 feedback items, received %s.\n' "$FEEDBACK_COUNT" >&2
  exit 1
fi
FEEDBACK_ID=$(printf '%s' "$feedback" | json_get items.0.id)
api_post "$TOKEN" "/v1/feedback/$FEEDBACK_ID/rating" "$(new_key rating)" '{"rating":"helpful"}' >/dev/null
command begin_retry >/dev/null
retry=$(json_utterance 'Ich interessiere mich für die Wohnung. Wie hoch ist die Warmmiete?')
api_post "$TOKEN" "/v1/scenario-sessions/$SESSION_ID/retry-attempts" "$(new_key retry)" "{\"utterance\":$retry}" >/dev/null
command complete >/dev/null

due=$(api_get "$TOKEN" /v1/review-items/due)
progress=$(api_get "$TOKEN" /v1/progress/summary)
mission=$(api_get "$TOKEN" /v1/daily-missions/today)

printf '\n%s\n' 'Persistent common-scenario demo completed successfully.'
printf 'Demo email: %s\n' "$DEMO_EMAIL"
printf 'User ID: %s\n' "$USER_ID"
printf 'Scenario: %s\n' "$SCENARIO_KEY"
printf 'Session ID: %s\n' "$SESSION_ID"
printf 'Feedback items: %s\n' "$FEEDBACK_COUNT"
printf 'Due review items: %s\n' "$(printf '%s' "$due" | json_get items.length)"
printf 'Completed sessions: %s\n' "$(printf '%s' "$progress" | json_get completedSessions)"
printf 'Mission ID: %s\n' "$(printf '%s' "$mission" | json_get id)"
printf '%s\n' 'The user and all generated learning data were intentionally kept for manual inspection.'
