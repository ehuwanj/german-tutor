# Step 11 operations runbooks

These runbooks use metadata only. Never paste tokens, transcripts, audio object keys, signed URLs, SDP, email addresses, or provider payloads into tickets or logs.

## Analysis backlog

- Symptom: `analysis_pending`/`analysis_failed` sessions remain older than five minutes.
- Diagnose: inspect Cloud Tasks queue depth and metadata-only `job_executions` status/error codes; identify retry storms by task name.
- Act: fix a retryable dependency and resume the queue. Move repeatedly invalid work to quarantine; never fabricate feedback.
- Escalate: page the learning pipeline owner when the oldest item exceeds 30 minutes or poison count rises.

## Audio deletion failure

- Symptom: `audio_assets.lifecycle_state = deletion_failed` after three attempts.
- Diagnose: check storage availability, bucket policy, derivative inventory, and the non-sensitive failure code.
- Act: restore permission/service, rerun the stable asset task, and verify the primary object and every derivative are absent.
- Escalate: treat any object beyond its retention deadline as a privacy incident.

Derivative inventory: primary learner capture, tutor render if retained, normalized/transcoded derivative, analysis cache. Adding a processor requires updating this list and its deletion adapter before release.

## Notification duplicate or missing send

- Symptom: a learner reports two sends or no send.
- Diagnose: inspect `notification_sends` by pseudonymous user reference/local date, profile timezone/window/quiet hours/consent, valid device count, and cadence tier.
- Act: do not manually send a second engagement notification. Correct preferences or invalidate dead tokens. The partial unique index is the final duplicate guard.
- Escalate: duplicate rows or cross-local-date delivery are release-blocking correctness incidents.

## Realtime provider outage

- Symptom: elevated call initialization or media failures.
- Diagnose: provider status and `voice_error` stage/code counts only.
- Act: switch the feature flag to push-to-talk and keep the provider adapter boundary intact.
- Escalate: provider owner after the error-budget threshold.

## Cost discrepancy or spend ceiling

- Symptom: provider aggregates diverge from the usage ledger or the ceiling trips.
- Diagnose: reconciliation rows, session issuance rate, and provider aggregate totals; never inspect audio.
- Act: block new realtime issuance at the entitlement boundary and keep text/history access available.
- Escalate: finance/security for unexplained issuance spikes.

## Database pool exhaustion

- Symptom: connection acquisition timeout or saturation.
- Diagnose: Cloud Run concurrency/max instances multiplied by pool size versus Supabase pooler limit.
- Act: reduce max instances/concurrency or pool size; do not add an unbounded retry loop.
- Escalate: database owner if saturation remains after traffic reduction.

## Data-subject request

- Symptom: access, deletion, reset, restriction, or objection request.
- Diagnose: verify identity through the existing authenticated account; do not request new identity documents by default.
- Act: immediately stop notifications/realtime for deletion, run the relevant idempotent workflow, verify category counts, and record processor confirmations without content.
- Escalate: privacy owner; target seven days, legal maximum thirty days.

## Personal-data breach

- Symptom: suspected unauthorized access, disclosure, or retention breach.
- Diagnose: preserve metadata-only evidence and access audit; do not spread leaked content through incident tools.
- Act: contain credentials/services, notify the named privacy owner immediately, and start the 72-hour assessment clock.
- Escalate: controller/DPO and counsel. Regulatory/data-subject notification decisions require legal review.

## Bad prompt or model rollout

- Symptom: quality gate regression, privacy quarantine spike, or false corrections.
- Diagnose: prompt/model/schema versions in AI execution audit and golden-set comparison.
- Act: revert to the previous pinned prompt/model pair; floating aliases are forbidden.
- Escalate: pedagogical and provider owners before reenabling.

## Poison task and operational status

- Symptom: the same stable task reaches three failed attempts.
- Diagnose: `job_executions` for task name/idempotency key and safe error code.
- Act: mark poisoned, stop automatic retry, correct the cause, then explicitly replay with the same logical key.
- Escalate: task owner; deletion poison tasks also follow the privacy path above.
