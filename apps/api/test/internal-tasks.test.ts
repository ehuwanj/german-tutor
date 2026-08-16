import Fastify from "fastify";
import { describe, expect, it, vi } from "vitest";
import {
  AllowFakeTaskVerifier,
  registerInternalTaskRoutes,
  type InternalTaskHandler,
} from "../src/internal-tasks.js";

describe("internal task delivery", () => {
  it("delivers duplicate/out-of-order attempts with stable handler context", async () => {
    const handler = vi.fn<InternalTaskHandler>().mockResolvedValue(undefined);
    const app = Fastify();
    registerInternalTaskRoutes(app, new AllowFakeTaskVerifier(), {
      cleanup: handler,
    });
    for (const retry of ["2", "0", "2"]) {
      const response = await app.inject({
        method: "POST",
        url: "/internal/tasks/cleanup",
        headers: {
          "x-task-idempotency-key": "stable-key",
          "x-cloudtasks-taskretrycount": retry,
        },
        payload: { safeId: "one" },
      });
      expect(response.statusCode).toBe(204);
    }
    expect(handler.mock.calls.map((call) => call[1])).toEqual([
      { idempotencyKey: "stable-key", attempt: 3 },
      { idempotencyKey: "stable-key", attempt: 1 },
      { idempotencyKey: "stable-key", attempt: 3 },
    ]);
  }, 15_000);

  it("rejects unauthenticated and unnamed work", async () => {
    const app = Fastify();
    registerInternalTaskRoutes(
      app,
      {
        verify: async () => {
          throw new Error("no");
        },
      },
      {},
    );
    expect(
      (await app.inject({ method: "POST", url: "/internal/tasks/x" }))
        .statusCode,
    ).toBe(401);
  });
});
