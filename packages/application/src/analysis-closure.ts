import type {
  AnalysisInput,
  AnalysisQuarantinePort,
  PedagogyAnalysisProvider,
  ValidatedAnalysisCommitPort,
} from "./ports.js";
import {
  validateSessionAnalysis,
  type AnalysisValidationContext,
} from "./analysis-pipeline.js";

/** Owns the async analysis boundary: provider output cannot bypass validation. */
export class AnalysisClosureService {
  constructor(
    private readonly provider: PedagogyAnalysisProvider,
    private readonly quarantine: AnalysisQuarantinePort,
    private readonly commits: ValidatedAnalysisCommitPort,
  ) {}

  async execute(
    input: AnalysisInput,
    validation: AnalysisValidationContext,
  ): Promise<{ applied: boolean; status: "committed" | "quarantined" }> {
    let raw = await this.provider.analyzeSessionRaw(input);
    let result = validateSessionAnalysis(raw, validation);
    // docs/14 §6: only parse/schema failures get one repair retry with identical input.
    if (
      !result.accepted &&
      result.quarantined.every((entry) => entry.stage === "parse")
    ) {
      raw = await this.provider.analyzeSessionRaw({
        ...input,
        repairInstruction:
          "The previous response was invalid. Return only JSON matching the required schema.",
      });
      result = validateSessionAnalysis(raw, validation);
    }
    if (!result.accepted) {
      await Promise.all(
        result.quarantined.map((entry) =>
          this.quarantine.save({
            scenarioSessionId: input.scenarioSessionId,
            analysisVersion: input.analysisVersion,
            ...entry,
          }),
        ),
      );
      return { applied: false, status: "quarantined" };
    }
    // Non-fatal dropped/suppressed items are retained for evaluation, but only the
    // sanitized analysis is passed into the Step 5 transactional adapter.
    await Promise.all(
      result.quarantined.map((entry) =>
        this.quarantine.save({
          scenarioSessionId: input.scenarioSessionId,
          analysisVersion: input.analysisVersion,
          ...entry,
        }),
      ),
    );
    const committed = await this.commits.commit({
      scenarioSessionId: input.scenarioSessionId,
      analysisVersion: input.analysisVersion,
      analysis: result.analysis,
    });
    return { applied: committed.applied, status: "committed" };
  }
}
