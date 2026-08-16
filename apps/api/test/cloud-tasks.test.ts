import { describe, expect, it, vi } from "vitest";
import { GoogleCloudTasksPort, stableCloudTaskId } from "../src/cloud-tasks.js";

const config = {
  projectId: "german-tutor",
  location: "europe-west3",
  queue: "learning-jobs",
  handlerBaseUrl: "https://api.example.test/",
  serviceAccountEmail: "tasks@example.iam.gserviceaccount.com",
  audience: "https://api.example.test",
};

describe("GoogleCloudTasksPort", () => {
  it("creates an authenticated task with a stable name and schedule", async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("{}", { status: 200 }));
    const port = new GoogleCloudTasksPort(
      config,
      { getAccessToken: async () => "access-token" },
      fetchImpl,
    );
    const task = {
      name: "audio-deletion",
      payload: { audioAssetId: "asset-1" },
      idempotencyKey: "asset-1:policy-v1",
      runAfter: "2026-08-17T00:00:00Z",
    };
    await port.enqueue(task);

    const [url, init] = fetchImpl.mock.calls[0] ?? [];
    expect(String(url)).toContain("europe-west3/queues/learning-jobs/tasks");
    expect(init?.headers).toMatchObject({
      authorization: "Bearer access-token",
    });
    const body = JSON.parse(String(init?.body)) as {
      task: {
        name: string;
        scheduleTime: string;
        httpRequest: {
          url: string;
          headers: Record<string, string>;
          body: string;
          oidcToken: Record<string, string>;
        };
      };
    };
    expect(body.task.name).toContain(
      stableCloudTaskId(task.name, task.idempotencyKey),
    );
    expect(body.task.scheduleTime).toBe("2026-08-17T00:00:00.000Z");
    expect(body.task.httpRequest.url).toBe(
      "https://api.example.test/internal/tasks/audio-deletion",
    );
    expect(body.task.httpRequest.headers["X-Task-Idempotency-Key"]).toBe(
      task.idempotencyKey,
    );
    expect(
      JSON.parse(Buffer.from(body.task.httpRequest.body, "base64").toString()),
    ).toEqual(task.payload);
    expect(body.task.httpRequest.oidcToken).toEqual({
      serviceAccountEmail: config.serviceAccountEmail,
      audience: config.audience,
    });
  });

  it("treats a duplicate-name conflict as success", async () => {
    const port = new GoogleCloudTasksPort(
      config,
      { getAccessToken: async () => "access-token" },
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(new Response(null, { status: 409 })),
    );
    await expect(
      port.enqueue({
        name: "session-analysis",
        payload: {},
        idempotencyKey: "same",
      }),
    ).resolves.toBeUndefined();
  });

  it("rejects invalid schedules before sending", async () => {
    const fetchImpl = vi.fn<typeof fetch>();
    const port = new GoogleCloudTasksPort(
      config,
      { getAccessToken: async () => "access-token" },
      fetchImpl,
    );
    await expect(
      port.enqueue({
        name: "session-analysis",
        payload: {},
        idempotencyKey: "x",
        runAfter: "not-a-time",
      }),
    ).rejects.toThrow("invalid_run_after");
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});
