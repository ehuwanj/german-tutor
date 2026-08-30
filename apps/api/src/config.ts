import { z } from "zod";

const optionalPromptOverride = z.preprocess(
  (value) => (value === "" ? undefined : value),
  z.string().min(20).optional(),
);

const environmentSchema = z
  .object({
    NODE_ENV: z
      .enum(["development", "test", "production"])
      .default("development"),
    HOST: z.string().min(1).default("0.0.0.0"),
    PORT: z.coerce.number().int().min(1).max(65_535).default(8080),
    LOG_LEVEL: z
      .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
      .default("info"),
    SUPABASE_URL: z.string().url().optional(),
    SUPABASE_JWKS_URL: z.string().url().optional(),
    SUPABASE_JWT_ISSUER: z.string().url().optional(),
    EXPOSE_OPENAPI: z.coerce.boolean().default(false),
    DATABASE_URL: z.string().url().optional(),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(20).optional(),
    OPENAI_API_KEY: z.string().min(20).optional(),
    OPENAI_REALTIME_MODEL: z.string().optional(),
    OPENAI_REALTIME_VOICE: z.string().optional(),
    OPENAI_REALTIME_BASE_URL: z.string().url().optional(),
    OPENAI_REALTIME_INSTRUCTIONS: optionalPromptOverride,
    OPENAI_REALTIME_MAX_OUTPUT_TOKENS: z.coerce
      .number()
      .int()
      .min(1)
      .max(4096)
      .optional(),
    OPENAI_ANALYSIS_MODEL: z.string().optional(),
    OPENAI_RETRY_MODEL: z.string().optional(),
    OPENAI_ANALYSIS_BASE_URL: z.string().url().optional(),
    GOOGLE_CLOUD_PROJECT: z.string().min(1).optional(),
    GOOGLE_CLOUD_LOCATION: z.enum(["europe-west3", "europe-west4"]).optional(),
    GOOGLE_CLOUD_TASKS_QUEUE: z.string().min(1).optional(),
    INTERNAL_HANDLER_BASE_URL: z.string().url().optional(),
    TASK_SERVICE_ACCOUNT_EMAIL: z.string().email().optional(),
    TASK_OIDC_AUDIENCE: z.string().url().optional(),
  })
  .superRefine((value, context) => {
    if (value.NODE_ENV === "production" && !value.DATABASE_URL) {
      context.addIssue({
        code: "custom",
        path: ["DATABASE_URL"],
        message: "DATABASE_URL is required in production",
      });
    }
    const taskFields = [
      value.GOOGLE_CLOUD_PROJECT,
      value.GOOGLE_CLOUD_LOCATION,
      value.GOOGLE_CLOUD_TASKS_QUEUE,
      value.INTERNAL_HANDLER_BASE_URL,
      value.TASK_SERVICE_ACCOUNT_EMAIL,
      value.TASK_OIDC_AUDIENCE,
    ];
    if (taskFields.some(Boolean) && !taskFields.every(Boolean)) {
      context.addIssue({
        code: "custom",
        path: ["GOOGLE_CLOUD_PROJECT"],
        message: "All Google Cloud Tasks settings must be configured together",
      });
    }
  });

export type ApiConfig = z.infer<typeof environmentSchema>;

export function loadConfig(
  environment: NodeJS.ProcessEnv = process.env,
): ApiConfig {
  const result = environmentSchema.safeParse(environment);
  if (!result.success) {
    throw new Error(
      `Invalid API environment: ${z.prettifyError(result.error)}`,
    );
  }
  const value = result.data;
  const supabaseBaseUrl = value.SUPABASE_URL?.replace(/\/$/u, "");
  return {
    ...value,
    ...(supabaseBaseUrl && !value.SUPABASE_JWKS_URL
      ? {
          SUPABASE_JWKS_URL: `${supabaseBaseUrl}/auth/v1/.well-known/jwks.json`,
        }
      : {}),
    ...(supabaseBaseUrl && !value.SUPABASE_JWT_ISSUER
      ? { SUPABASE_JWT_ISSUER: `${supabaseBaseUrl}/auth/v1` }
      : {}),
  };
}
