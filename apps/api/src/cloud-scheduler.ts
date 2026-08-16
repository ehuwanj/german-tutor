import type { AccessTokenProvider } from "./cloud-tasks.js";
import { SCHEDULED_SWEEPS, type ScheduledSweep } from "./job-runtime.js";

const SCHEDULES: Readonly<Record<ScheduledSweep, string>> = {
  "analysis-recovery": "*/5 * * * *",
  "daily-missions": "*/15 * * * *",
  notifications: "*/15 * * * *",
  "audio-deletion": "*/15 * * * *",
  "transcript-retention": "17 2 * * *",
  "snapshots-decay": "32 2 * * *",
  "quarantine-purge": "47 2 * * *",
  "cost-reconciliation": "7 3 * * *",
};

export interface CloudSchedulerConfig {
  projectId: string;
  location: string;
  handlerBaseUrl: string;
  serviceAccountEmail: string;
  audience: string;
}

/** Idempotently creates/updates the bounded sweeps required by Step 11. */
export class GoogleCloudSchedulerProvisioner {
  constructor(
    private readonly config: CloudSchedulerConfig,
    private readonly tokens: AccessTokenProvider,
    private readonly fetchImpl: typeof fetch = globalThis.fetch,
  ) {}

  async provision(): Promise<void> {
    const token = await this.tokens.getAccessToken();
    for (const sweep of SCHEDULED_SWEEPS) {
      const name = `projects/${this.config.projectId}/locations/${this.config.location}/jobs/${sweep}`;
      const response = await this.fetchImpl(
        `https://cloudscheduler.googleapis.com/v1/${name}?updateMask=schedule,timeZone,httpTarget`,
        {
          method: "PATCH",
          headers: {
            authorization: `Bearer ${token}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            name,
            schedule: SCHEDULES[sweep],
            timeZone: "Etc/UTC",
            httpTarget: {
              uri: `${this.config.handlerBaseUrl.replace(/\/$/u, "")}/internal/sweeps/${sweep}`,
              httpMethod: "POST",
              oidcToken: {
                serviceAccountEmail: this.config.serviceAccountEmail,
                audience: this.config.audience,
              },
            },
          }),
        },
      );
      if (!response.ok)
        throw new Error(
          `cloud_scheduler_provision_failed:${sweep}:${response.status}`,
        );
    }
  }
}
