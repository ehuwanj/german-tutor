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

export interface CompatibleAnalysisConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  retryModel?: string;
  sessionAnalysisInstructions: string;
  retryAssessmentInstructions: string;
  /** Use json_object for broadly compatible APIs (including DeepSeek/Qwen). */
  responseFormat?: "json_object" | "json_schema";
  fetchImpl?: typeof fetch;
}

const CONTEXT_CAPS = Object.freeze({ skills: 5, expressions: 6 });

/** Adapter for providers exposing the OpenAI-compatible Chat Completions API. */
export class CompatiblePedagogyAnalysisProvider implements PedagogyAnalysisProvider {
  private readonly fetchImpl: typeof fetch;
  private readonly completionsUrl: string;

  constructor(private readonly config: CompatibleAnalysisConfig) {
    this.fetchImpl = config.fetchImpl ?? globalThis.fetch;
    this.completionsUrl = `${config.baseUrl.replace(/\/$/u, "")}/chat/completions`;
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
      z.toJSONSchema(SessionAnalysisSchema) as Record<string, unknown>,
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
      z.toJSONSchema(RetryAssessmentSchema) as Record<string, unknown>,
      { utterance: input.utterance, retryTask: input.retryTask },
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
    maxTokens: number,
  ): Promise<unknown> {
    const responseFormat =
      this.config.responseFormat === "json_schema"
        ? {
            type: "json_schema",
            json_schema: { name: schemaName, strict: true, schema },
          }
        : { type: "json_object" };
    let response: Response;
    try {
      response = await this.fetchImpl(this.completionsUrl, {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.config.apiKey}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "system",
              content: `${instructions}\n\nReturn JSON matching this schema exactly:\n${JSON.stringify(schema)}`,
            },
            { role: "user", content: JSON.stringify(input) },
          ],
          max_tokens: maxTokens,
          response_format: responseFormat,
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
      throw compatibleProviderError(response.status, detail);
    }
    const envelope = (await response.json()) as {
      choices?: { message?: { content?: string | null } }[];
    };
    const text = envelope.choices?.[0]?.message?.content;
    if (text == null) return envelope;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
}

function compatibleProviderError(
  status: number,
  detail?: string,
): ProviderError {
  if (status === 429)
    return new ProviderError(
      "rate_limited",
      `Analysis rate limit reached${detail ? `: ${detail}` : "."}`,
      true,
    );
  if (status >= 500)
    return new ProviderError(
      "unavailable",
      "Analysis provider unavailable.",
      true,
    );
  return new ProviderError(
    "invalid_request",
    `Analysis provider rejected the request with status ${status}${detail ? `: ${detail}` : "."}`,
    false,
  );
}

async function safeProviderDetail(
  response: Response,
  apiKey: string,
): Promise<string | undefined> {
  try {
    const body = (await response.json()) as {
      error?: { message?: unknown };
      message?: unknown;
    };
    const message = body.error?.message ?? body.message;
    if (typeof message !== "string") return undefined;
    return message.replaceAll(apiKey, "[redacted]").slice(0, 500);
  } catch {
    return undefined;
  }
}
