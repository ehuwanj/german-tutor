# Staging deployment

Replace `PROJECT_ID` and `IMAGE_TAG` in `cloudrun.staging.yaml` in the release pipeline, never in source. Secrets are injected from Secret Manager. The API, task invoker, scheduler invoker, and deletion worker use separate service accounts; only the API reads application secrets, only the task identities invoke internal endpoints, and only the deletion worker can purge retention-bound data.

Deploy a new revision with zero traffic, verify live/ready probes plus smoke and evaluation gates, then shift traffic. Roll back by routing traffic to the prior revision. Use Frankfurt (`europe-west3`, alternatively `europe-west4`) for Cloud Run, Tasks, Scheduler, logging, and dependent data services.
