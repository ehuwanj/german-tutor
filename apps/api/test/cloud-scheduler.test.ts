import { expect, it, vi } from "vitest";
import { GoogleCloudSchedulerProvisioner } from "../src/cloud-scheduler.js";
import { SCHEDULED_SWEEPS } from "../src/job-runtime.js";

it("provisions every required sweep in the EU region with OIDC", async () => {
  const fetchImpl = vi.fn<typeof fetch>().mockResolvedValue(new Response("{}"));
  await new GoogleCloudSchedulerProvisioner(
    {
      projectId: "project",
      location: "europe-west3",
      handlerBaseUrl: "https://api.example",
      serviceAccountEmail: "scheduler@example.iam.gserviceaccount.com",
      audience: "https://api.example",
    },
    { getAccessToken: async () => "token" },
    fetchImpl,
  ).provision();
  expect(fetchImpl).toHaveBeenCalledTimes(SCHEDULED_SWEEPS.length);
  for (const [, init] of fetchImpl.mock.calls) {
    const body = JSON.parse(String(init?.body)) as {
      timeZone: string;
      httpTarget: { oidcToken: unknown };
    };
    expect(body.timeZone).toBe("Etc/UTC");
    expect(body.httpTarget.oidcToken).toBeTruthy();
  }
});
