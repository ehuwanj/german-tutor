import { createRemoteJWKSet, jwtVerify } from "jose";
import type { FastifyInstance } from "fastify";

export type InternalTaskHandler = (
  payload: unknown,
  context: { idempotencyKey: string; attempt: number },
) => Promise<void>;

export interface TaskTokenVerifier {
  verify(authorization: string | undefined): Promise<void>;
}

export class GoogleOidcTaskVerifier implements TaskTokenVerifier {
  private readonly jwks = createRemoteJWKSet(
    new URL("https://www.googleapis.com/oauth2/v3/certs"),
  );
  constructor(
    private readonly audience: string,
    private readonly serviceAccountEmail: string,
  ) {}
  async verify(authorization: string | undefined): Promise<void> {
    if (!authorization?.startsWith("Bearer ")) throw new Error("unauthorized");
    const { payload } = await jwtVerify(authorization.slice(7), this.jwks, {
      audience: this.audience,
      issuer: ["https://accounts.google.com", "accounts.google.com"],
    });
    if (
      payload.email !== this.serviceAccountEmail ||
      payload.email_verified !== true
    )
      throw new Error("unauthorized");
  }
}

export function registerInternalTaskRoutes(
  app: FastifyInstance,
  verifier: TaskTokenVerifier,
  handlers: Readonly<Record<string, InternalTaskHandler>>,
): void {
  app.post<{ Params: { taskName: string } }>(
    "/internal/tasks/:taskName",
    async (request, reply) => {
      try {
        await verifier.verify(request.headers.authorization);
      } catch {
        return reply.code(401).send({ code: "unauthorized" });
      }
      const handler = handlers[request.params.taskName];
      if (!handler) return reply.code(404).send({ code: "unknown_task" });
      const idempotencyKey = request.headers["x-task-idempotency-key"];
      if (typeof idempotencyKey !== "string" || idempotencyKey.length < 1)
        return reply.code(400).send({ code: "missing_idempotency_key" });
      const attempt = Math.max(
        1,
        Number(request.headers["x-cloudtasks-taskretrycount"] ?? 0) + 1,
      );
      await handler(request.body, { idempotencyKey, attempt });
      return reply.code(204).send();
    },
  );
}

export class AllowFakeTaskVerifier implements TaskTokenVerifier {
  async verify(): Promise<void> {}
}
