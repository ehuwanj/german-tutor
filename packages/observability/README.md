# Observability

`@ai-tutor/observability` contains privacy-preserving telemetry helpers shared by runtime components. It uses an allowlist serializer: supported scalar fields are retained and every unknown field is dropped.

It must never expose transcripts, audio, credentials, JWTs, SDP, signed URLs, or direct personal identifiers. Add a field only after reviewing its compliance and operational purpose; do not switch from allowlisting to best-effort redaction.

Current helpers sanitize structured telemetry and compute aggregate tutor-to-learner speaking ratios. This package does not choose a logging/metrics vendor and should remain usable by adapters at the application boundary.

Run `npm run test --workspace=@ai-tutor/observability` after changing the allowlist or metrics behavior.
