import { createHash } from "node:crypto";
import {
  ProviderError,
  type AnalysisInput,
  type PedagogyAnalysisProvider,
} from "@ai-tutor/application";
import {
  RetryAssessmentSchema,
  SessionAnalysisSchema,
  type NormalizedUtteranceContract,
  type RetryAssessment,
  type SessionAnalysis,
} from "@ai-tutor/contracts";
import { z } from "zod";
import { renderRetryAssessmentInstructions } from "./retry-prompt.js";

export interface OpenAiAnalysisConfig {
  apiKey: string;
  model: string;
  retryModel?: string;
  sessionAnalysisInstructions: string;
  retryAssessmentInstructions: string;
  baseUrl?: string;
  fetchImpl?: typeof fetch;
}

const CONTEXT_CAPS = Object.freeze({ skills: 5, expressions: 6 });

export class OpenAiPedagogyAnalysisProvider implements PedagogyAnalysisProvider {
  private readonly fetchImpl: typeof fetch;
  private readonly responsesUrl: string;
  constructor(private readonly config: OpenAiAnalysisConfig) {
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch;
    this.responsesUrl = `${(config.baseUrl ?? "https://api.openai.com").replace(/\/$/u, "")}/v1/responses`;
  }

  async analyzeSessionRaw(input: AnalysisInput): Promise<unknown> {
    if (!input.context)
      throw new ProviderError(
        "invalid_request",
        "Structured analysis context is required.",
        false,
      );
    const context = input.context;
    return this.structuredCall(
      this.config.model,
      [this.config.sessionAnalysisInstructions, input.repairInstruction]
        .filter((value): value is string => Boolean(value))
        .join("\n\n"),
      "session_analysis",
      strictProviderSchema(z.toJSONSchema(SessionAnalysisSchema)),
      {
        scenario: context.scenarioBlock,
        pendingSemanticCheckKeys: [...context.pendingSemanticCheckKeys],
        allowedSkillKeys: context.allowedSkillKeys.slice(
          0,
          CONTEXT_CAPS.skills,
        ),
        allowedExpressionKeys: context.allowedExpressionKeys.slice(
          0,
          CONTEXT_CAPS.expressions,
        ),
        targets: context.targetSummary,
        transcript: input.transcript.map((turn, index) => ({
          index,
          role: turn.role,
          modality: turn.modality,
          speechMs: turn.speechMs,
          asrConfidence: turn.asrConfidence,
          transcript: turn.transcript,
        })),
      },
      input.scenarioSessionId,
      2_500,
    );
  }

  async analyzeSession(input: AnalysisInput): Promise<SessionAnalysis> {
    return SessionAnalysisSchema.parse(await this.analyzeSessionRaw(input));
  }

  async assessRetry(input: {
    scenarioSessionId: string;
    utterance: NormalizedUtteranceContract;
    retryTask?: { prompt: string; expectedElementsDe: readonly string[] };
  }): Promise<RetryAssessment> {
    const raw = await this.structuredCall(
      this.config.retryModel ?? this.config.model,
      renderRetryAssessmentInstructions(
        this.config.retryAssessmentInstructions,
        input,
      ),
      "retry_assessment",
      strictProviderSchema(z.toJSONSchema(RetryAssessmentSchema)),
      { utterance: input.utterance, retryTask: input.retryTask },
      input.scenarioSessionId,
      400,
    );
    return RetryAssessmentSchema.parse(raw);
  }

  private async structuredCall(
    model: string,
    instructions: string,
    schemaName: string,
    schema: Record<string, unknown>,
    input: unknown,
    safetySource: string,
    maxOutputTokens: number,
  ): Promise<unknown> {
    let response: Response;
    try {
      response = await this.fetchImpl(this.responsesUrl, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.config.apiKey}`,
          "content-type": "application/json",
          "openai-safety-identifier": createHash("sha256")
            .update(safetySource)
            .digest("hex"),
        },
        body: JSON.stringify({
          model,
          instructions,
          input: JSON.stringify(input),
          max_output_tokens: maxOutputTokens,
          text: {
            format: {
              type: "json_schema",
              name: schemaName,
              strict: true,
              schema,
            },
          },
        }),
      });
    } catch {
      throw new ProviderError(
        "unavailable",
        "Structured analysis transport failed.",
        true,
      );
    }
    if (!response.ok) {
      const detail = await safeProviderDetail(response, this.config.apiKey);
      throw providerError(response.status, detail);
    }
    const envelope = (await response.json()) as {
      output?: { content?: { type?: string; text?: string }[] }[];
    };
    const text = envelope.output
      ?.flatMap((item) => item.content ?? [])
      .find((part) => part.type === "output_text")?.text;
    if (text === undefined) return envelope;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
}

function providerError(status: number, detail?: string): ProviderError {
  if (status === 429)
    return new ProviderError(
      "rate_limited",
      `Structured analysis rate limit reached${detail ? `: ${detail}` : "."}`,
      true,
    );
  if (status >= 500)
    return new ProviderError(
      "unavailable",
      "Structured analysis provider unavailable.",
      true,
    );
  return new ProviderError(
    "invalid_request",
    `Structured analysis rejected with status ${status}${detail ? `: ${detail}` : "."}`,
    false,
  );
}

async function safeProviderDetail(
  response: Response,
  apiKey: string,
): Promise<string | undefined> {
  try {
    const body = (await response.json()) as { error?: { message?: unknown } };
    const message = body.error?.message;
    if (typeof message !== "string") return undefined;
    return message.replaceAll(apiKey, "[redacted]").slice(0, 500);
  } catch {
    return undefined;
  }
}

/** OpenAI strict schemas require every object property in `required`; optional
 * application fields are represented as required-but-nullable at this boundary. */
function strictProviderSchema(value: unknown): Record<string, unknown> {
  if (Array.isArray(value))
    return { anyOf: value.map((item) => strictProviderSchema(item)) };
  if (!value || typeof value !== "object")
    return value as Record<string, unknown>;
  const schema = { ...(value as Record<string, unknown>) };
  if (
    schema.type === "object" &&
    schema.properties &&
    typeof schema.properties === "object"
  ) {
    const properties = schema.properties as Record<string, unknown>;
    const originallyRequired = new Set(
      Array.isArray(schema.required)
        ? schema.required.filter(
            (key): key is string => typeof key === "string",
          )
        : [],
    );
    schema.properties = Object.fromEntries(
      Object.entries(properties).map(([key, child]) => {
        const normalized = strictProviderSchema(child);
        return [
          key,
          originallyRequired.has(key)
            ? normalized
            : { anyOf: [normalized, { type: "null" }] },
        ];
      }),
    );
    schema.required = Object.keys(properties);
    schema.additionalProperties = false;
  }
  if (schema.items) schema.items = strictProviderSchema(schema.items);
  for (const keyword of ["anyOf", "oneOf", "allOf"] as const)
    if (Array.isArray(schema[keyword]))
      schema[keyword] = schema[keyword].map((item) =>
        strictProviderSchema(item),
      );
  return schema;
}
