import { z } from "zod";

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
    SUPABASE_JWKS_URL: z.string().url().optional(),
    SUPABASE_JWT_ISSUER: z.string().url().optional(),
    EXPOSE_OPENAPI: z.coerce.boolean().default(false),
    DATABASE_URL: z.string().url().optional(),
    OPENAI_API_KEY: z.string().min(20).optional(),
    OPENAI_REALTIME_MODEL: z.string().optional(),
    OPENAI_REALTIME_VOICE: z.string().optional(),
    OPENAI_REALTIME_BASE_URL: z.string().url().optional(),
    OPENAI_REALTIME_INSTRUCTIONS: z.string().min(20).optional(),
    OPENAI_REALTIME_MAX_OUTPUT_TOKENS: z.coerce
      .number()
      .int()
      .min(1)
      .max(4096)
      .optional(),
    OPENAI_ANALYSIS_MODEL: z.string().optional(),
    OPENAI_RETRY_MODEL: z.string().optional(),
    OPENAI_ANALYSIS_BASE_URL: z.string().url().optional(),
  })
  .superRefine((value, context) => {
    if (value.NODE_ENV === "production" && !value.DATABASE_URL) {
      context.addIssue({
        code: "custom",
        path: ["DATABASE_URL"],
        message: "DATABASE_URL is required in production",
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
  return result.data;
}
