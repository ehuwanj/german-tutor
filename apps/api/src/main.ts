import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import {
  CommandIdempotencyService,
  createDatabase,
} from "@ai-tutor/data-supabase";
import { DatabaseLifecycleStore } from "./database-store.js";

const config = loadConfig();
const database = config.DATABASE_URL
  ? createDatabase({ connectionString: config.DATABASE_URL })
  : undefined;
const app = buildApp({
  config,
  ...(database
    ? {
        store: new DatabaseLifecycleStore(database),
        readiness: async () => {
          await database
            .selectFrom("learner_profiles")
            .select("user_id")
            .limit(1)
            .execute();
          return true;
        },
        commandExecutor: {
          execute: (input, work) =>
            new CommandIdempotencyService(database).execute(input, async () =>
              work(),
            ),
        },
      }
    : {}),
});
let shuttingDown = false;

async function shutdown(signal: NodeJS.Signals): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  app.log.info({ signal }, "shutting down");
  await app.close();
  await database?.destroy();
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => {
    void shutdown(signal).catch((error: unknown) => {
      app.log.error({ error }, "graceful shutdown failed");
      process.exitCode = 1;
    });
  });
}

try {
  await app.listen({ host: config.HOST, port: config.PORT });
} catch (error: unknown) {
  app.log.error({ error }, "API startup failed");
  process.exitCode = 1;
}
