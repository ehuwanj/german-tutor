import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import {
  CommandIdempotencyService,
  createDatabase,
} from "@ai-tutor/data-supabase";
import { DatabaseLifecycleStore } from "./database-store.js";
import { OpenAiRealtimeVoiceProvider } from "@ai-tutor/providers-openai";
import { resolve } from "node:path";
import { createRealtimePromptRenderer } from "./realtime-prompt.js";

try {
  process.loadEnvFile(resolve(process.cwd(), ".env"));
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}

const config = loadConfig();
const realtimeInstructions = createRealtimePromptRenderer(
  resolve(process.cwd(), "content"),
);
const database = config.DATABASE_URL
  ? createDatabase({ connectionString: config.DATABASE_URL })
  : undefined;
const app = buildApp({
  config,
  realtimeInstructions,
  ...(config.OPENAI_API_KEY
    ? {
        realtimeProvider: new OpenAiRealtimeVoiceProvider({
          apiKey: config.OPENAI_API_KEY,
          model: config.OPENAI_REALTIME_MODEL ?? "gpt-realtime-2.1",
          voice: config.OPENAI_REALTIME_VOICE ?? "marin",
          maxOutputTokens: config.OPENAI_REALTIME_MAX_OUTPUT_TOKENS ?? 300,
          baseUrl:
            config.OPENAI_REALTIME_BASE_URL ?? "https://eu.api.openai.com",
        }),
      }
    : {}),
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
