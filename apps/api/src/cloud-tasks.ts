import { createHash } from "node:crypto";
import type { TaskPort } from "@ai-tutor/application";

export interface AccessTokenProvider {
  getAccessToken(): Promise<string>;
}

export interface CloudTasksConfig {
  projectId: string;
  location: string;
  queue: string;
  handlerBaseUrl: string;
  serviceAccountEmail: string;
  audience: string;
}

type Fetch = typeof globalThis.fetch;

/** Google Cloud Tasks adapter with stable names and authenticated delivery. */
export class GoogleCloudTasksPort implements TaskPort {
  constructor(
    private readonly config: CloudTasksConfig,
    private readonly tokens: AccessTokenProvider,
    private readonly fetchImpl: Fetch = globalThis.fetch,
  ) {}

  async enqueue(task: {
    name: string;
    payload: unknown;
    idempotencyKey: string;
    runAfter?: string;
  }): Promise<void> {
    const queuePath = `projects/${this.config.projectId}/locations/${this.config.location}/queues/${this.config.queue}`;
    const taskId = stableCloudTaskId(task.name, task.idempotencyKey);
    const token = await this.tokens.getAccessToken();
    const response = await this.fetchImpl(
      `https://cloudtasks.googleapis.com/v2/${queuePath}/tasks`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${token}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          task: {
            name: `${queuePath}/tasks/${taskId}`,
            httpRequest: {
              httpMethod: "POST",
              url: `${this.config.handlerBaseUrl.replace(/\/$/u, "")}/internal/tasks/${encodeURIComponent(task.name)}`,
              headers: {
                "Content-Type": "application/json",
                "X-Task-Idempotency-Key": task.idempotencyKey,
              },
              body: Buffer.from(JSON.stringify(task.payload)).toString(
                "base64",
              ),
              oidcToken: {
                serviceAccountEmail: this.config.serviceAccountEmail,
                audience: this.config.audience,
              },
            },
            ...(task.runAfter === undefined
              ? {}
              : { scheduleTime: normalizeTimestamp(task.runAfter) }),
          },
        }),
      },
    );
    if (response.ok || response.status === 409) return;
    throw new Error(`cloud_tasks_enqueue_failed:${response.status}`);
  }
}

/** Uses the Cloud Run/GCE metadata server; the credential is never logged. */
export class GoogleMetadataAccessTokenProvider implements AccessTokenProvider {
  constructor(private readonly fetchImpl: Fetch = globalThis.fetch) {}

  async getAccessToken(): Promise<string> {
    const response = await this.fetchImpl(
      "http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token",
      { headers: { "Metadata-Flavor": "Google" } },
    );
    if (!response.ok)
      throw new Error(`metadata_access_token_failed:${response.status}`);
    const value = (await response.json()) as { access_token?: unknown };
    if (typeof value.access_token !== "string" || value.access_token.length < 1)
      throw new Error("metadata_access_token_invalid");
    return value.access_token;
  }
}

export function stableCloudTaskId(
  taskName: string,
  idempotencyKey: string,
): string {
  const prefix = taskName
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/gu, "-")
    .replace(/^-+|-+$/gu, "")
    .slice(0, 48);
  const digest = createHash("sha256")
    .update(`${taskName}\0${idempotencyKey}`)
    .digest("hex");
  return `${prefix || "task"}-${digest}`;
}

function normalizeTimestamp(value: string): string {
  const timestamp = new Date(value);
  if (!Number.isFinite(timestamp.getTime()))
    throw new Error("invalid_run_after");
  return timestamp.toISOString();
}
