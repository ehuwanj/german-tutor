import { readScenarioVocabulary } from "./scenario-vocabulary.js";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import {
  CommandIdempotencyService,
  createDatabase,
} from "@ai-tutor/data-supabase";
import { DatabaseLifecycleStore } from "./database-store.js";
import {
  OpenAiPedagogyAnalysisProvider,
  OpenAiRealtimeVoiceProvider,
  CompatiblePedagogyAnalysisProvider,
} from "@ai-tutor/providers-openai";
import {
  FakePedagogyAnalysisProvider,
  type TaskPort,
} from "@ai-tutor/application";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createRealtimePromptRenderer } from "./realtime-prompt.js";
import { AnalysisWorkflow } from "./analysis-workflow.js";
import { AdaptiveLearningService } from "./adaptive-learning.js";
import {
  GoogleCloudTasksPort,
  GoogleMetadataAccessTokenProvider,
} from "./cloud-tasks.js";
import {
  GoogleOidcTaskVerifier,
  registerInternalTaskRoutes,
} from "./internal-tasks.js";
import type { TaskPayload } from "./analysis-workflow.js";

const repositoryRoot = resolve(import.meta.dirname, "..", "..", "..");
const contentRoot = resolve(repositoryRoot, "content");

try {
  process.loadEnvFile(resolve(repositoryRoot, ".env.cloud"));
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
}

const config = loadConfig();
const realtimeInstructions = createRealtimePromptRenderer(contentRoot);
const database = config.DATABASE_URL
  ? createDatabase({
      connectionString: config.DATABASE_URL,
      maxConnections: config.DATABASE_POOL_MAX ?? 4,
    })
  : undefined;
const analysisProviderKind =
  config.AI_ANALYSIS_PROVIDER ?? (config.OPENAI_API_KEY ? "openai" : "fake");
const analysisModel =
  config.AI_ANALYSIS_MODEL ??
  config.OPENAI_ANALYSIS_MODEL ??
  "gpt-5.2-2025-12-11";
const analysisProvider =
  analysisProviderKind === "openai-compatible"
    ? new CompatiblePedagogyAnalysisProvider({
        apiKey: config.AI_ANALYSIS_API_KEY!,
        model: analysisModel,
        retryModel: config.AI_RETRY_MODEL ?? analysisModel,
        baseUrl: config.AI_ANALYSIS_BASE_URL!,
        responseFormat: config.AI_ANALYSIS_RESPONSE_FORMAT ?? "json_object",
        sessionAnalysisInstructions: promptBody("session-analysis.p1.0.md"),
        retryAssessmentInstructions: promptBody("retry-assessment.p1.1.md"),
      })
    : analysisProviderKind === "openai" && config.OPENAI_API_KEY
      ? new OpenAiPedagogyAnalysisProvider({
          apiKey: config.OPENAI_API_KEY,
          model: analysisModel,
          retryModel: config.OPENAI_RETRY_MODEL ?? analysisModel,
          baseUrl:
            config.OPENAI_ANALYSIS_BASE_URL ?? "https://eu.api.openai.com",
          sessionAnalysisInstructions: promptBody("session-analysis.p1.0.md"),
          retryAssessmentInstructions: promptBody("retry-assessment.p1.1.md"),
        })
      : new FakePedagogyAnalysisProvider();
const cloudTasksEnabled =
  config.GOOGLE_CLOUD_PROJECT !== undefined &&
  config.GOOGLE_CLOUD_LOCATION !== undefined &&
  config.GOOGLE_CLOUD_TASKS_QUEUE !== undefined &&
  config.INTERNAL_HANDLER_BASE_URL !== undefined &&
  config.TASK_SERVICE_ACCOUNT_EMAIL !== undefined &&
  config.TASK_OIDC_AUDIENCE !== undefined;
const taskPort: TaskPort | undefined = cloudTasksEnabled
  ? new GoogleCloudTasksPort(
      {
        projectId: config.GOOGLE_CLOUD_PROJECT!,
        location: config.GOOGLE_CLOUD_LOCATION!,
        queue: config.GOOGLE_CLOUD_TASKS_QUEUE!,
        handlerBaseUrl: config.INTERNAL_HANDLER_BASE_URL!,
        serviceAccountEmail: config.TASK_SERVICE_ACCOUNT_EMAIL!,
        audience: config.TASK_OIDC_AUDIENCE!,
      },
      new GoogleMetadataAccessTokenProvider(),
    )
  : undefined;
const analysisWorkflow = database
  ? new AnalysisWorkflow(
      database,
      analysisProvider,
      analysisProviderKind === "fake" ? "fake-analysis-v1" : analysisModel,
      taskPort,
    )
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
          maxOutputTokens: config.OPENAI_REALTIME_MAX_OUTPUT_TOKENS,
          // Regional endpoints require an OpenAI project with matching geography
          // restrictions. Use one only when deployment config explicitly opts in.
          ...(config.OPENAI_REALTIME_BASE_URL
            ? { baseUrl: config.OPENAI_REALTIME_BASE_URL }
            : {}),
        }),
      }
    : {}),
  ...(database
    ? {
        store: new DatabaseLifecycleStore(database),
        scenarioVocabulary: (key) => readScenarioVocabulary(database, key),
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
        pedagogicalClosure: analysisWorkflow!,
        adaptiveLearning: new AdaptiveLearningService(database),
      }
    : {}),
});
if (
  cloudTasksEnabled &&
  analysisWorkflow &&
  config.TASK_OIDC_AUDIENCE &&
  config.TASK_SERVICE_ACCOUNT_EMAIL
) {
  registerInternalTaskRoutes(
    app,
    new GoogleOidcTaskVerifier(
      config.TASK_OIDC_AUDIENCE,
      config.TASK_SERVICE_ACCOUNT_EMAIL,
    ),
    {
      "session-analysis": async (payload) =>
        analysisWorkflow.handleAnalysisTask(payload as TaskPayload),
    },
  );
}

function promptBody(name: string): string {
  const source = readFileSync(resolve(contentRoot, "prompts", name), "utf8");
  const closing = source.indexOf("\n---", 4);
  return closing < 0 ? source : source.slice(closing + 4).trim();
}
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
