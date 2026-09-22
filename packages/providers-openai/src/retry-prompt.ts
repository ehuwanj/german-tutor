import type { NormalizedUtteranceContract } from "@ai-tutor/contracts";

export interface RetryPromptInput {
  utterance: NormalizedUtteranceContract;
  retryTask?: { prompt: string; expectedElementsDe: readonly string[] };
}

export function renderRetryAssessmentInstructions(
  template: string,
  input: RetryPromptInput,
): string {
  return template
    .replaceAll("{{retryUtteranceBlock}}", JSON.stringify(input.utterance))
    .replaceAll(
      "{{expectedElementsBlock}}",
      JSON.stringify(input.retryTask?.expectedElementsDe ?? []),
    )
    .replaceAll(
      "{{retryTaskBlock}}",
      JSON.stringify(input.retryTask?.prompt ?? ""),
    );
}
