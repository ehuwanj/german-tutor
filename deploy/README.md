# Deployment

This directory contains infrastructure-facing artifacts for packaging and running the API on Google Cloud Run. It is configuration, not application business logic.

## Contents

| Path | Purpose |
| --- | --- |
| `cloudrun.staging.yaml` | Declarative staging service template: container, resources, probes, scaling, environment, secrets, and service account. |
| `cloudbuild.api.yaml` | Cloud Build definition that builds and pushes the API image from `apps/api/Dockerfile`. |
| `certs/prod-ca-2021.crt` | Trusted Supabase/Postgres CA copied into the API image for verified TLS. |

The container recipe itself is [`apps/api/Dockerfile`](../apps/api/Dockerfile), because it packages that application. Container images are stored in Artifact Registry; Cloud Run creates immutable revisions from those images. This is a serverless-container deployment, not a GKE/Kubernetes cluster deployment.

## Release workflow

```text
validate/test/evaluate
  -> build API container
  -> push immutable image tag to Artifact Registry
  -> deploy Cloud Run revision with zero traffic
  -> verify live and ready probes
  -> run authenticated smoke tests
  -> shift traffic to the new revision
  -> monitor; route traffic back to the previous revision if needed
```

Replace `PROJECT_ID` and `IMAGE_TAG` in `cloudrun.staging.yaml` in the release pipeline, never in source. Do not use a floating production tag such as `latest`.

The staging template sets `EXPOSE_OPENAPI=true`, exposing `/openapi.json` for contract and smoke-test verification. Applying the YAML or updating this variable on the deployed service creates a new Cloud Run revision; no separate process restart is required.

## Security and regional rules

Secrets are injected from Secret Manager. The API, task invoker, scheduler invoker, and deletion worker use separate identities; task identities may invoke internal endpoints, while only the deletion identity may purge retention-bound data. Database and provider credentials must not be included in the image or YAML.

Use the configured EU region—currently Frankfurt (`europe-west3`; `europe-west4` is the documented alternative)—for Cloud Run, Tasks, Scheduler, logs, and dependent GCP services. The Supabase database is separately deployed in Frankfurt and is reached over certificate-verified TLS.
