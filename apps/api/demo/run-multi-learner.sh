#!/usr/bin/env bash

set -euo pipefail

API_BASE_URL="${API_BASE_URL:-http://127.0.0.1:8080}"
SUPABASE_URL="${SUPABASE_URL:-http://127.0.0.1:54331}"
SUPABASE_ANON_KEY="${SUPABASE_ANON_KEY:-}"
SUPABASE_SERVICE_ROLE_KEY="${SUPABASE_SERVICE_ROLE_KEY:-}"
RUN_ID="${RUN_ID:-$(date -u +%Y%m%d%H%M%S)}"
DEMO_PASSWORD="${DEMO_PASSWORD:-}"
INCLUDE_REALTIME=false
CONFIRM_CLOUD_WRITE="${CONFIRM_CLOUD_WRITE:-false}"
CHECK_OPENAPI=true
SDP_OFFER="${SDP_OFFER:-$'v=0\r\no=- 0 0 IN IP4 127.0.0.1\r\ns=German Tutor REST demo\r\nt=0 0\r\n'}"

usage() {
  cat <<'USAGE'
Usage: ./apps/api/demo/run-multi-learner.sh [options]

Options:
  --api-base-url URL       API URL (default: http://127.0.0.1:8080)
  --supabase-url URL       Supabase URL (default: http://127.0.0.1:54331)
  --anon-key KEY           Supabase anon key (prefer SUPABASE_ANON_KEY)
  --service-role-key KEY   Optional admin key for confirmed cloud demo users
  --run-id ID              Identifier embedded in synthetic email addresses
  --demo-password VALUE    Password for synthetic demo accounts
  --confirm-cloud-write    Confirm creation of persistent cloud demo data
  --skip-openapi           Do not require GET /openapi.json to be exposed
  --include-realtime       Exercise the realtime-call endpoint
  --sdp-offer VALUE        WebRTC SDP offer used with --include-realtime
  --help                   Show this help

Environment variables with the corresponding uppercase names are also accepted.
USAGE
}

while (($# > 0)); do
  case "$1" in
    --api-base-url) API_BASE_URL="$2"; shift 2 ;;
    --supabase-url) SUPABASE_URL="$2"; shift 2 ;;
    --anon-key) SUPABASE_ANON_KEY="$2"; shift 2 ;;
    --service-role-key) SUPABASE_SERVICE_ROLE_KEY="$2"; shift 2 ;;
    --run-id) RUN_ID="$2"; shift 2 ;;
    --demo-password) DEMO_PASSWORD="$2"; shift 2 ;;
    --confirm-cloud-write) CONFIRM_CLOUD_WRITE=true; shift ;;
    --skip-openapi) CHECK_OPENAPI=false; shift ;;
    --include-realtime) INCLUDE_REALTIME=true; shift ;;
    --sdp-offer) SDP_OFFER="$2"; shift 2 ;;
    --help) usage; exit 0 ;;
    *) printf 'Unknown option: %s\n' "$1" >&2; usage >&2; exit 2 ;;
  esac
done

API_BASE_URL="${API_BASE_URL%/}"
SUPABASE_URL="${SUPABASE_URL%/}"

if [[ -z "$SUPABASE_ANON_KEY" ]]; then
  printf '%s\n' 'Set SUPABASE_ANON_KEY or pass --anon-key. Do not commit the key.' >&2
  exit 2
fi
if [[ ! "$RUN_ID" =~ ^[A-Za-z0-9._-]+$ ]]; then
  printf '%s\n' 'RUN_ID may contain only letters, digits, dot, underscore, and hyphen.' >&2
  exit 2
fi
if [[ ! "$API_BASE_URL" =~ ^https?://(127\.0\.0\.1|localhost)(:[0-9]+)?$ || ! "$SUPABASE_URL" =~ ^https?://(127\.0\.0\.1|localhost)(:[0-9]+)?$ ]]; then
  if [[ "$CONFIRM_CLOUD_WRITE" != true ]]; then
    printf '%s\n' 'Cloud endpoints detected. Pass --confirm-cloud-write or set CONFIRM_CLOUD_WRITE=true to create persistent synthetic users and learner data.' >&2
    exit 2
  fi
fi
if ! command -v curl >/dev/null 2>&1; then
  printf '%s\n' 'curl is required.' >&2
  exit 2
fi
if ! command -v node >/dev/null 2>&1; then
  printf '%s\n' 'Node.js is required for safe JSON construction and extraction.' >&2
  exit 2
fi
if [[ -z "$DEMO_PASSWORD" ]]; then
  DEMO_PASSWORD=$(node -e 'process.stdout.write(`Demo-${require("node:crypto").randomBytes(24).toString("base64url")}!`)')
fi

json_get() {
  local path="$1"
  node -e '
    const fs = require("node:fs");
    const value = process.argv[1].split(".").reduce((current, key) => current?.[key], JSON.parse(fs.readFileSync(0, "utf8")));
    if (value !== undefined && value !== null) process.stdout.write(String(value));
  ' "$path"
}

json_canonical() {
  node -e '
    const fs = require("node:fs");
    const sort = (value) => {
      if (Array.isArray(value)) return value.map(sort);
      if (value && typeof value === "object") {
        return Object.fromEntries(Object.keys(value).sort().map((key) => [key, sort(value[key])]));
      }
      return value;
    };
    process.stdout.write(JSON.stringify(sort(JSON.parse(fs.readFileSync(0, "utf8")))));
  '
}

json_credentials() {
  node -e 'process.stdout.write(JSON.stringify({email: process.argv[1], password: process.argv[2]}))' "$1" "$2"
}

json_onboarding() {
  node -e '
    process.stdout.write(JSON.stringify({
      learnerLanguage: "zh-CN",
      selfReportedCefr: process.argv[1],
      goalKeys: process.argv[2].split(","),
      correctionMode: process.argv[3],
      preferredSessionMinutes: Number(process.argv[4]),
      timezone: process.argv[5],
      windowKind: process.argv[6]
    }));
  ' "$1" "$2" "$3" "$4" "$5" "$6"
}

json_utterance() {
  node -e '
    process.stdout.write(JSON.stringify({
      role: "learner",
      modality: process.argv[1],
      transcript: process.argv[2],
      speechMs: Number(process.argv[3]),
      asrConfidence: 0.96,
      isFinal: true,
      occurredAt: new Date().toISOString(),
      sourceTrust: "client_relayed"
    }));
  ' "$1" "$2" "$3"
}

http_json() {
  local method="$1"
  local url="$2"
  local token="${3:-}"
  local idempotency_key="${4:-}"
  local body="${5-}"
  local response status response_body
  local -a arguments=(-sS -X "$method" -H 'Accept: application/json')

  [[ -n "$token" ]] && arguments+=(-H "Authorization: Bearer $token")
  [[ -n "$idempotency_key" ]] && arguments+=(-H "Idempotency-Key: $idempotency_key")
  if (($# >= 5)); then
    arguments+=(-H 'Content-Type: application/json' --data-binary @-)
  elif [[ "$method" == POST ]]; then
    arguments+=(-H 'Content-Length: 0')
  fi
  if (($# >= 5)); then
    response=$(printf '%s' "$body" | curl "${arguments[@]}" -w $'\n%{http_code}' "$url")
  else
    response=$(curl "${arguments[@]}" -w $'\n%{http_code}' "$url")
  fi
  status="${response##*$'\n'}"
  response_body="${response%$'\n'*}"
  if [[ ! "$status" =~ ^2[0-9][0-9]$ ]]; then
    printf 'HTTP %s: %s %s\n%s\n' "$status" "$method" "$url" "$response_body" >&2
    return 1
  fi
  printf '%s' "$response_body"
}

api_get() {
  http_json GET "$API_BASE_URL$2" "$1"
}

api_post() {
  local token="$1" path="$2" key="$3"
  if (($# >= 4)); then
    http_json POST "$API_BASE_URL$path" "$token" "$key" "$4"
  else
    http_json POST "$API_BASE_URL$path" "$token" "$key"
  fi
}

new_key() {
  local user_name="$1" action="$2"
  local uuid
  uuid=$(node -e 'process.stdout.write(require("node:crypto").randomUUID())')
  printf '%s-%s-%s-%s' "$RUN_ID" "$user_name" "$action" "$uuid"
}

new_demo_user() {
  local name="$1" email="demo.$1.$RUN_ID@emate.ai"
  local credentials session token user_id
  credentials=$(json_credentials "$email" "$DEMO_PASSWORD")

  if [[ -n "$SUPABASE_SERVICE_ROLE_KEY" ]]; then
    local admin_body
    local -a admin_headers
    admin_body=$(node -e 'process.stdout.write(JSON.stringify({email: process.argv[1], password: process.argv[2], email_confirm: true}))' "$email" "$DEMO_PASSWORD")
    admin_headers=(-H "apikey: $SUPABASE_SERVICE_ROLE_KEY")
    # New sb_secret_* keys authenticate at the API gateway through `apikey`.
    # Legacy service_role JWTs also serve as the bearer credential.
    if [[ "$SUPABASE_SERVICE_ROLE_KEY" != sb_secret_* ]]; then
      admin_headers+=(-H "Authorization: Bearer $SUPABASE_SERVICE_ROLE_KEY")
    fi
    curl -sS -o /dev/null -X POST \
      "${admin_headers[@]}" \
      -H 'Content-Type: application/json' \
      --data "$admin_body" \
      "$SUPABASE_URL/auth/v1/admin/users"
  else
    curl -sS -o /dev/null -X POST \
      -H "apikey: $SUPABASE_ANON_KEY" \
      -H "Authorization: Bearer $SUPABASE_ANON_KEY" \
      -H 'Content-Type: application/json' \
      --data "$credentials" \
      "$SUPABASE_URL/auth/v1/signup"
  fi

  session=$(curl -sS --fail-with-body -X POST \
    -H "apikey: $SUPABASE_ANON_KEY" \
    -H "Authorization: Bearer $SUPABASE_ANON_KEY" \
    -H 'Content-Type: application/json' \
    --data "$credentials" \
    "$SUPABASE_URL/auth/v1/token?grant_type=password")
  token=$(printf '%s' "$session" | json_get access_token)
  user_id=$(printf '%s' "$session" | json_get user.id)
  [[ -n "$token" && -n "$user_id" ]] || { printf 'Supabase Auth did not return a session for %s.\n' "$email" >&2; return 1; }
  printf '%s|%s|%s' "$token" "$user_id" "$email"
}

complete_onboarding() {
  local name="$1" token="$2" cefr="$3" goals="$4" correction="$5" minutes="$6" timezone="$7" window="$8" speech_seconds="$9"
  local verify_replay="${10:-false}" key body first replay
  key=$(new_key "$name" onboarding)
  body=$(json_onboarding "$cefr" "$goals" "$correction" "$minutes" "$timezone" "$window")
  first=$(api_post "$token" /v1/onboarding "$key" "$body")
  if [[ "$verify_replay" == true ]]; then
    replay=$(api_post "$token" /v1/onboarding "$key" "$body")
    [[ "$(printf '%s' "$first" | json_canonical)" == "$(printf '%s' "$replay" | json_canonical)" ]] || {
      printf 'Idempotent onboarding replay changed its response.\n' >&2
      return 1
    }
  fi
  api_post "$token" /v1/baseline-sessions "$(new_key "$name" baseline)" "{\"speechSeconds\":$speech_seconds}" >/dev/null
}

session_command() {
  local name="$1" token="$2" session_id="$3" command="$4"
  api_post "$token" "/v1/scenario-sessions/$session_id/commands/$command" "$(new_key "$name" "$command")"
}

submit_utterance() {
  local name="$1" token="$2" session_id="$3" transcript="$4" speech_ms="$5" modality="${6:-speech}"
  local body
  body=$(json_utterance "$modality" "$transcript" "$speech_ms")
  api_post "$token" "/v1/scenario-sessions/$session_id/utterances" "$(new_key "$name" utterance)" "$body"
}

wait_for_feedback() {
  local token="$1" session_id="$2" feedback attempt
  for attempt in $(seq 1 15); do
    if feedback=$(api_get "$token" "/v1/scenario-sessions/$session_id/feedback" 2>/dev/null); then
      printf '%s' "$feedback"
      return 0
    fi
    sleep 2
  done
  api_get "$token" "/v1/scenario-sessions/$session_id/feedback"
}

printf '%s\n' 'Checking API discovery endpoints...'
http_json GET "$API_BASE_URL/health/live" >/dev/null
http_json GET "$API_BASE_URL/health/ready" >/dev/null
if [[ "$CHECK_OPENAPI" == true ]]; then
  http_json GET "$API_BASE_URL/openapi.json" >/dev/null
fi

printf 'Creating three isolated demo learners (run %s)...\n' "$RUN_ID"
IFS='|' read -r ALINA_TOKEN ALINA_USER_ID ALINA_EMAIL <<<"$(new_demo_user alina)"
IFS='|' read -r BO_TOKEN BO_USER_ID BO_EMAIL <<<"$(new_demo_user bo)"
IFS='|' read -r CHEN_TOKEN CHEN_USER_ID CHEN_EMAIL <<<"$(new_demo_user chen)"

printf '%s\n' "Running Alina's complete B1 housing journey..."
complete_onboarding alina "$ALINA_TOKEN" B1 housing balanced 8 Europe/Berlin evening 95 true
MISSION=$(api_get "$ALINA_TOKEN" /v1/daily-missions/today)
RECOMMENDATIONS=$(api_get "$ALINA_TOKEN" '/v1/scenarios/recommendations?limit=10')
SCENARIO_KEY=$(printf '%s' "$RECOMMENDATIONS" | json_get items.0.scenarioKey)
SCENARIO_KEY="${SCENARIO_KEY:-housing.viewing_apartment}"
SESSION=$(api_post "$ALINA_TOKEN" /v1/scenario-sessions "$(new_key alina create-session)" "{\"scenarioKey\":\"$SCENARIO_KEY\",\"difficultyMode\":\"standard\"}")
SESSION_ID=$(printf '%s' "$SESSION" | json_get id)
api_get "$ALINA_TOKEN" "/v1/scenario-sessions/$SESSION_ID" >/dev/null
session_command alina "$ALINA_TOKEN" "$SESSION_ID" brief >/dev/null

if [[ "$INCLUDE_REALTIME" == true ]]; then
  REALTIME_BODY=$(node -e 'process.stdout.write(JSON.stringify({sdpOffer: process.argv[1]}))' "$SDP_OFFER")
  api_post "$ALINA_TOKEN" "/v1/scenario-sessions/$SESSION_ID/realtime-call" "$(new_key alina realtime)" "$REALTIME_BODY" >/dev/null
else
  printf '%s\n' 'Realtime skipped. Use --include-realtime with the fake provider, or also pass a valid --sdp-offer.'
fi

session_command alina "$ALINA_TOKEN" "$SESSION_ID" start_roleplay >/dev/null
TURNS=(
  'Guten Tag, ich bin wegen der Wohnungsbesichtigung hier.'
  'Die Lage gefällt mir und die Zimmer sind sehr hell.'
  'Ich suche eine ruhige Wohnung in diesem Stadtteil.'
  'Wie hoch ist die Warmmiete genau?'
  'Sind die Heizkosten schon in der Miete enthalten?'
  'Ich interessiere diese Wohnung und möchte mehr wissen.'
  'Welche Unterlagen brauchen Sie von mir?'
  'Ab wann kann ich in die Wohnung wohnen?'
  'Wie wäre der nächste Schritt, wenn ich die Wohnung mieten möchte?'
)
for turn in "${TURNS[@]}"; do
  submit_utterance alina "$ALINA_TOKEN" "$SESSION_ID" "$turn" 2400 >/dev/null
done
api_post "$ALINA_TOKEN" "/v1/scenario-sessions/$SESSION_ID/usage" "$(new_key alina usage)" '{"learnerAudioSeconds":21.6,"tutorAudioSeconds":18,"turnCount":9}' >/dev/null
session_command alina "$ALINA_TOKEN" "$SESSION_ID" complete_roleplay >/dev/null
session_command alina "$ALINA_TOKEN" "$SESSION_ID" begin_analysis >/dev/null
session_command alina "$ALINA_TOKEN" "$SESSION_ID" publish_feedback >/dev/null
FEEDBACK=$(wait_for_feedback "$ALINA_TOKEN" "$SESSION_ID")
FEEDBACK_COUNT=$(printf '%s' "$FEEDBACK" | json_get items.length)
if ((FEEDBACK_COUNT > 0)); then
  FEEDBACK_ID=$(printf '%s' "$FEEDBACK" | json_get items.0.id)
  api_post "$ALINA_TOKEN" "/v1/feedback/$FEEDBACK_ID/rating" "$(new_key alina feedback-helpful)" '{"rating":"helpful"}' >/dev/null
fi
if ((FEEDBACK_COUNT > 1)); then
  FEEDBACK_ID=$(printf '%s' "$FEEDBACK" | json_get items.1.id)
  api_post "$ALINA_TOKEN" "/v1/feedback/$FEEDBACK_ID/rating" "$(new_key alina feedback-dispute)" '{"rating":"not_an_error"}' >/dev/null
fi

session_command alina "$ALINA_TOKEN" "$SESSION_ID" begin_retry >/dev/null
RETRY_UTTERANCE=$(json_utterance speech 'Ich interessiere mich für die Wohnung. Wie hoch ist die Kaution?' 3200)
api_post "$ALINA_TOKEN" "/v1/scenario-sessions/$SESSION_ID/retry-attempts" "$(new_key alina retry)" "{\"utterance\":$RETRY_UTTERANCE}" >/dev/null
session_command alina "$ALINA_TOKEN" "$SESSION_ID" complete >/dev/null

DUE=$(api_get "$ALINA_TOKEN" /v1/review-items/due)
DUE_COUNT=$(printf '%s' "$DUE" | json_get items.length)
if ((DUE_COUNT > 0)); then
  REVIEW_ID=$(printf '%s' "$DUE" | json_get items.0.id)
  api_post "$ALINA_TOKEN" "/v1/review-items/$REVIEW_ID/attempts" "$(new_key alina review)" '{"outcome":"unassisted_success","hintLevelUsed":0,"modality":"speech"}' >/dev/null
else
  printf '%s\n' 'WARNING: no due review item was generated; inspect AI quarantine/output before retrying.' >&2
fi
PROGRESS=$(api_get "$ALINA_TOKEN" /v1/progress/summary)
ENTITLEMENTS=$(api_get "$ALINA_TOKEN" /v1/entitlements)

printf '%s\n' "Running Bo's incomplete-session journey..."
complete_onboarding bo "$BO_TOKEN" A2 work light 5 Asia/Shanghai morning 25 false
BO_RECOMMENDATIONS=$(api_get "$BO_TOKEN" /v1/scenarios/recommendations)
BO_SCENARIO_KEY=$(printf '%s' "$BO_RECOMMENDATIONS" | json_get items.0.scenarioKey)
BO_SCENARIO_KEY="${BO_SCENARIO_KEY:-workplace.colleague_small_talk}"
BO_SESSION=$(api_post "$BO_TOKEN" /v1/scenario-sessions "$(new_key bo create-session)" "{\"scenarioKey\":\"$BO_SCENARIO_KEY\",\"difficultyMode\":\"easy\"}")
BO_SESSION_ID=$(printf '%s' "$BO_SESSION" | json_get id)
session_command bo "$BO_TOKEN" "$BO_SESSION_ID" brief >/dev/null
session_command bo "$BO_TOKEN" "$BO_SESSION_ID" start_roleplay >/dev/null
submit_utterance bo "$BO_TOKEN" "$BO_SESSION_ID" 'Ich brauche ein Beispiel.' 0 text >/dev/null
submit_utterance bo "$BO_TOKEN" "$BO_SESSION_ID" 'Am Wochenende habe ich meine Freunde besucht.' 2200 >/dev/null
session_command bo "$BO_TOKEN" "$BO_SESSION_ID" abandon >/dev/null

printf '%s\n' "Running Chen's technical-failure journey..."
complete_onboarding chen "$CHEN_TOKEN" B2 work,confidence intensive 10 Europe/Berlin none 70 false
CHEN_RECOMMENDATIONS=$(api_get "$CHEN_TOKEN" /v1/scenarios/recommendations)
CHEN_SCENARIO_KEY=$(printf '%s' "$CHEN_RECOMMENDATIONS" | json_get items.0.scenarioKey)
CHEN_SCENARIO_KEY="${CHEN_SCENARIO_KEY:-housing.viewing_apartment}"
CHEN_SESSION=$(api_post "$CHEN_TOKEN" /v1/scenario-sessions "$(new_key chen create-session)" "{\"scenarioKey\":\"$CHEN_SCENARIO_KEY\",\"difficultyMode\":\"hard\"}")
CHEN_SESSION_ID=$(printf '%s' "$CHEN_SESSION" | json_get id)
session_command chen "$CHEN_TOKEN" "$CHEN_SESSION_ID" brief >/dev/null
session_command chen "$CHEN_TOKEN" "$CHEN_SESSION_ID" start_roleplay >/dev/null
session_command chen "$CHEN_TOKEN" "$CHEN_SESSION_ID" fail_technical >/dev/null

MISSION_ID=$(printf '%s' "$MISSION" | json_get id)
COMPLETED_SESSIONS=$(printf '%s' "$PROGRESS" | json_get completedSessions)
ENTITLEMENT_TIER=$(printf '%s' "$ENTITLEMENTS" | json_get tier)
printf '\n%s\n' 'Demo data persisted successfully.'
printf 'Run ID: %s\n' "$RUN_ID"
printf 'Demo users: %s, %s, %s\n' "$ALINA_EMAIL" "$BO_EMAIL" "$CHEN_EMAIL"
printf 'User IDs: %s, %s, %s\n' "$ALINA_USER_ID" "$BO_USER_ID" "$CHEN_USER_ID"
printf 'Session IDs: %s, %s, %s\n' "$SESSION_ID" "$BO_SESSION_ID" "$CHEN_SESSION_ID"
printf 'Mission ID: %s\n' "$MISSION_ID"
printf 'Feedback items: %s\n' "$FEEDBACK_COUNT"
printf 'Due review items before attempt: %s\n' "$DUE_COUNT"
printf 'Completed sessions: %s\n' "$COMPLETED_SESSIONS"
printf 'Entitlement tier: %s\n' "$ENTITLEMENT_TIER"
printf 'Realtime exercised: %s\n' "$INCLUDE_REALTIME"
