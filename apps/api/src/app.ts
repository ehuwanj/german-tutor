import Fastify, { LogController, type FastifyInstance } from "fastify";
import type { ApiConfig } from "./config.js";

export interface BuildAppOptions {
  config: ApiConfig;
  readiness?: () => boolean | Promise<boolean>;
}

export function buildApp({
  config,
  readiness = () => true,
}: BuildAppOptions): FastifyInstance {
  const app = Fastify({
    logger: config.NODE_ENV === "test" ? false : { level: config.LOG_LEVEL },
    logController: new LogController({ disableRequestLogging: true }),
    requestIdHeader: "x-request-id",
  });

  app.get("/health/live", async () => ({ status: "ok" as const }));
  app.get("/health/ready", async (_request, reply) => {
    if (!(await readiness())) {
      return reply.code(503).send({ status: "not_ready" });
    }
    return { status: "ready" as const };
  });

  return app;
}
