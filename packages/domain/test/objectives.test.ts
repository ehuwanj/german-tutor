import { describe, expect, it } from "vitest";
import {
  applyAnalysisSatisfiedChecks,
  evaluateTurnAgainstChecks,
  objectivesMet,
  type CheckState,
  type EvaluatedTurn,
} from "../src/rules/objectives.js";
import type { ObjectiveCheck } from "../src/types.js";

const learnerTurn = (
  transcript: string,
  overrides: Partial<EvaluatedTurn> = {},
): EvaluatedTurn => ({
  role: "learner",
  transcript,
  messageId: "m1",
  evidenceEligible: true,
  ...overrides,
});

const check = (overrides: Partial<ObjectiveCheck> = {}): ObjectiveCheck => ({
  checkKey: "asked_warmmiete",
  type: "learner_produced",
  matcher: { kind: "lexical_any", patterns: ["warmmiete", "nebenkosten"] },
  ...overrides,
});

const pending = (
  source: ObjectiveCheck,
  objectiveKey = "rent",
): CheckState => ({
  objectiveKey,
  checkKey: source.checkKey,
  type: source.type,
  matcher: source.matcher,
  required: true,
  satisfied: false,
});

describe("evaluateTurnAgainstChecks — lexical matchers", () => {
  it("satisfies lexical_any when one pattern appears", () => {
    const [state] = evaluateTurnAgainstChecks(
      [pending(check())],
      learnerTurn("Wie hoch ist die Warmmiete?"),
    );
    expect(state?.satisfied).toBe(true);
    expect(state?.satisfiedBy).toBe("deterministic");
    expect(state?.sourceMessageId).toBe("m1");
  });

  it("matches case-insensitively and across diacritics", () => {
    const [state] = evaluateTurnAgainstChecks(
      [
        pending(
          check({
            checkKey: "asked_availability",
            matcher: { kind: "lexical_any", patterns: ["verfügbar"] },
          }),
        ),
      ],
      learnerTurn("Ab wann ist die Wohnung VERFUGBAR?"),
    );
    expect(state?.satisfied).toBe(true);
  });

  it("requires every pattern for lexical_all", () => {
    const all = pending(
      check({
        matcher: { kind: "lexical_all", patterns: ["miete", "nebenkosten"] },
      }),
    );
    expect(
      evaluateTurnAgainstChecks(
        [all],
        learnerTurn("Wie hoch ist die Miete?"),
      )[0]?.satisfied,
    ).toBe(false);
    expect(
      evaluateTurnAgainstChecks(
        [all],
        learnerTurn("Wie hoch ist die Miete und was sind die Nebenkosten?"),
      )[0]?.satisfied,
    ).toBe(true);
  });

  it("applies lexical_regex patterns", () => {
    const regex = pending(
      check({
        matcher: { kind: "lexical_regex", patterns: ["\\d{2,4}\\s*(euro|€)"] },
      }),
    );
    expect(
      evaluateTurnAgainstChecks([regex], learnerTurn("Das kostet 850 Euro"))[0]
        ?.satisfied,
    ).toBe(true);
    expect(
      evaluateTurnAgainstChecks([regex], learnerTurn("Das ist teuer"))[0]
        ?.satisfied,
    ).toBe(false);
  });

  it("leaves semantic checks pending during roleplay", () => {
    const semantic = pending(
      check({
        checkKey: "expressed_interest",
        matcher: { kind: "semantic", description: "Learner states interest" },
      }),
    );
    const [state] = evaluateTurnAgainstChecks(
      [semantic],
      learnerTurn("Ich interessiere mich!"),
    );
    expect(state?.satisfied).toBe(false);
  });
});

describe("evaluateTurnAgainstChecks — role and eligibility gates", () => {
  it("does not let a tutor turn satisfy a learner_produced check", () => {
    const [state] = evaluateTurnAgainstChecks(
      [pending(check())],
      learnerTurn("Die Warmmiete beträgt 850 Euro", { role: "tutor" }),
    );
    expect(state?.satisfied).toBe(false);
  });

  it("does not let a learner turn satisfy a tutor_provided check", () => {
    const [state] = evaluateTurnAgainstChecks(
      [pending(check({ checkKey: "received_cost", type: "tutor_provided" }))],
      learnerTurn("Die Warmmiete beträgt 850 Euro"),
    );
    expect(state?.satisfied).toBe(false);
  });

  it("accepts either role for an either check", () => {
    const [state] = evaluateTurnAgainstChecks(
      [pending(check({ checkKey: "mentioned", type: "either" }))],
      learnerTurn("Warmmiete", { role: "tutor" }),
    );
    expect(state?.satisfied).toBe(true);
  });

  it("does not let an evidence-ineligible learner turn satisfy a check", () => {
    const [state] = evaluateTurnAgainstChecks(
      [pending(check())],
      learnerTurn("Warmmiete", { evidenceEligible: false }),
    );
    expect(state?.satisfied).toBe(false);
  });

  it("never un-satisfies an already satisfied check", () => {
    const satisfied: CheckState = {
      ...pending(check()),
      satisfied: true,
      satisfiedBy: "deterministic",
      sourceMessageId: "earlier",
    };
    const [state] = evaluateTurnAgainstChecks(
      [satisfied],
      learnerTurn("nichts relevantes"),
    );
    expect(state?.satisfied).toBe(true);
    expect(state?.sourceMessageId).toBe("earlier");
  });
});

describe("pathological authored patterns", () => {
  it("treats an invalid regex as unmatched instead of throwing", () => {
    const broken = pending(
      check({ matcher: { kind: "lexical_regex", patterns: ["([a-z"] } }),
    );
    expect(() =>
      evaluateTurnAgainstChecks([broken], learnerTurn("abc")),
    ).not.toThrow();
    expect(
      evaluateTurnAgainstChecks([broken], learnerTurn("abc"))[0]?.satisfied,
    ).toBe(false);
  });

  it("does not hang on a catastrophically backtracking pattern", () => {
    const evil = pending(
      check({ matcher: { kind: "lexical_regex", patterns: ["^(a+)+$"] } }),
    );
    const start = Date.now();
    evaluateTurnAgainstChecks([evil], learnerTurn(`${"a".repeat(40)}b`));
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it("treats an empty pattern list as unmatched", () => {
    const empty = pending(
      check({ matcher: { kind: "lexical_any", patterns: [] } }),
    );
    expect(
      evaluateTurnAgainstChecks([empty], learnerTurn("irgendwas"))[0]
        ?.satisfied,
    ).toBe(false);
  });
});

describe("applyAnalysisSatisfiedChecks", () => {
  it("satisfies a pending semantic check", () => {
    const [state] = applyAnalysisSatisfiedChecks(
      [
        pending(
          check({
            checkKey: "expressed_interest",
            matcher: { kind: "semantic", description: "states interest" },
          }),
        ),
      ],
      ["expressed_interest"],
    );
    expect(state?.satisfied).toBe(true);
    expect(state?.satisfiedBy).toBe("analysis");
  });

  it("ignores check keys the scenario never declared", () => {
    const states = applyAnalysisSatisfiedChecks(
      [pending(check())],
      ["invented_key"],
    );
    expect(states).toHaveLength(1);
    expect(states[0]?.satisfied).toBe(false);
  });

  it("cannot un-satisfy a deterministically satisfied check", () => {
    const satisfied: CheckState = {
      ...pending(check()),
      satisfied: true,
      satisfiedBy: "deterministic",
    };
    const [state] = applyAnalysisSatisfiedChecks([satisfied], []);
    expect(state?.satisfied).toBe(true);
    expect(state?.satisfiedBy).toBe("deterministic");
  });

  it("does not let analysis satisfy a lexical check", () => {
    const [state] = applyAnalysisSatisfiedChecks(
      [pending(check())],
      ["asked_warmmiete"],
    );
    expect(state?.satisfied).toBe(false);
  });
});

describe("objectivesMet", () => {
  const satisfiedCheck = (
    objectiveKey: string,
    checkKey: string,
  ): CheckState => ({
    objectiveKey,
    checkKey,
    type: "learner_produced",
    matcher: { kind: "lexical_any", patterns: ["x"] },
    required: true,
    satisfied: true,
    satisfiedBy: "deterministic",
  });

  it("is met when every required objective has all checks satisfied", () => {
    expect(
      objectivesMet(
        [satisfiedCheck("rent", "a"), satisfiedCheck("availability", "b")],
        ["rent", "availability"],
      ),
    ).toBe(true);
  });

  it("is not met when one required check is pending", () => {
    expect(
      objectivesMet(
        [
          satisfiedCheck("rent", "a"),
          { ...satisfiedCheck("rent", "b"), satisfied: false },
        ],
        ["rent"],
      ),
    ).toBe(false);
  });

  it("ignores objectives outside the required list", () => {
    expect(
      objectivesMet(
        [
          satisfiedCheck("rent", "a"),
          { ...satisfiedCheck("optional", "b"), satisfied: false },
        ],
        ["rent"],
      ),
    ).toBe(true);
  });

  it("is not met when a required objective has no checks at all", () => {
    expect(
      objectivesMet([satisfiedCheck("rent", "a")], ["rent", "missing"]),
    ).toBe(false);
  });
});
