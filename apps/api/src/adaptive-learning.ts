import { randomUUID } from "node:crypto";
import { sql, type Kysely } from "kysely";
import {
  applyReviewResult,
  learningRulesV1,
  masteryBand,
  rankScenarios,
  selectDailyMission,
  selectDailyReviewQueue,
  seedSkillState,
  shouldDisplayBand,
  whyThisTemplateKeys,
  type CefrLevel,
  type HintLevel,
  type PriorityLevel,
  type ScenarioCandidate,
} from "@ai-tutor/domain";
import type { Database } from "@ai-tutor/data-supabase";

/**
 * Recommendation ranking (docs/20 Step 10 task 3).
 *
 * Kept as pure functions over explicit state so "the second session differs from
 * the first" is testable without a database. Both endpoints previously returned
 * hardcoded constants, which made Step 10's central claim untrue and left the
 * Step 2 ranking rules unused.
 */

export interface ScenarioRow {
  scenarioKey: string;
  scenarioVersion: number;
  title: string;
  domain: string;
  estimatedMinutes: number;
  cefrMin: CefrLevel;
  cefrMax: CefrLevel;
  feedbackFocusSkillKeys: string[];
  minMeaningfulSpokenTurns?: number;
}

export interface LearnerRankingState {
  activeGoalDomain: string;
  adjacentGoalDomains: string[];
  estimatedCefr: CefrLevel;
  preferredSessionMinutes: number;
  activePatternPriorityBySkillKey: Record<string, PriorityLevel>;
  dueTargetSkillKeys: string[];
  unassistedSuccessesLast7Days: number;
  attemptCountByScenarioKey: Record<string, number>;
  sessionsSinceLastAttemptByScenarioKey: Record<string, number>;
}

export interface RecommendationItem {
  scenarioKey: string;
  scenarioVersion: number;
  title: string;
  domain: string;
  estimatedMinutes: number;
  cefrMin: CefrLevel;
  cefrMax: CefrLevel;
  whyThisTemplateKeys: string[];
}

function toCandidate(
  scenario: ScenarioRow,
  state: LearnerRankingState,
): ScenarioCandidate {
  const since =
    state.sessionsSinceLastAttemptByScenarioKey[scenario.scenarioKey];
  return {
    scenarioKey: scenario.scenarioKey,
    domain: scenario.domain,
    cefrMin: scenario.cefrMin,
    cefrMax: scenario.cefrMax,
    estimatedMinutes: scenario.estimatedMinutes,
    feedbackFocusSkillKeys: scenario.feedbackFocusSkillKeys,
    weavableDueTargetCount: scenario.feedbackFocusSkillKeys.filter((key) =>
      state.dueTargetSkillKeys.includes(key),
    ).length,
    dueTargetSampleSize: state.dueTargetSkillKeys.length,
    activeGoalDomain: state.activeGoalDomain,
    adjacentGoalDomains: state.adjacentGoalDomains,
    activePatternPriorityBySkillKey: state.activePatternPriorityBySkillKey,
    unassistedSuccessesLast7Days: state.unassistedSuccessesLast7Days,
    attemptCount: state.attemptCountByScenarioKey[scenario.scenarioKey] ?? 0,
    ...(since === undefined ? {} : { sessionsSinceLastAttempt: since }),
    estimatedCefr: state.estimatedCefr,
    preferredSessionMinutes: state.preferredSessionMinutes,
  };
}

export function buildRecommendations(
  scenarios: readonly ScenarioRow[],
  state: LearnerRankingState,
): RecommendationItem[] {
  const byKey = new Map(scenarios.map((row) => [row.scenarioKey, row]));
  return rankScenarios(scenarios.map((row) => toCandidate(row, state))).flatMap(
    (scored): RecommendationItem[] => {
      const row = byKey.get(scored.scenarioKey);
      if (row === undefined) return [];
      return [
        {
          scenarioKey: row.scenarioKey,
          scenarioVersion: row.scenarioVersion,
          title: row.title,
          domain: row.domain,
          estimatedMinutes: row.estimatedMinutes,
          cefrMin: row.cefrMin,
          cefrMax: row.cefrMax,
          // Fixed template keys only — the copy is localized client-side, never
          // generated (docs/13 §8.1).
          whyThisTemplateKeys: [...whyThisTemplateKeys(scored.contributions)],
        },
      ];
    },
  );
}

export interface MissionSignals {
  hoursSinceIncompleteSession?: number;
  daysSinceLastSession?: number;
  dueReviewItemCount: number;
  hasFailedRetryFromLastSession: boolean;
  consecutiveDismissals: number;
  hasCompletedFullSuccessScenario: boolean;
}

export function selectMissionForLearner(
  scenarios: readonly ScenarioRow[],
  state: LearnerRankingState,
  signals: MissionSignals,
) {
  const ranked = buildRecommendations(scenarios, state);
  const top = ranked[0];
  const mission = selectDailyMission({
    ...(signals.hoursSinceIncompleteSession === undefined
      ? {}
      : { hoursSinceIncompleteSession: signals.hoursSinceIncompleteSession }),
    ...(signals.daysSinceLastSession === undefined
      ? {}
      : { daysSinceLastSession: signals.daysSinceLastSession }),
    dueReviewItemCount: signals.dueReviewItemCount,
    hasFailedRetryFromLastSession: signals.hasFailedRetryFromLastSession,
    consecutiveDismissals: signals.consecutiveDismissals,
    preferredSessionMinutes: state.preferredSessionMinutes,
    hasCompletedFullSuccessScenario: signals.hasCompletedFullSuccessScenario,
  });

  const targetRow =
    top === undefined
      ? undefined
      : scenarios.find((s) => s.scenarioKey === top.scenarioKey);

  return {
    ...mission,
    ...(top === undefined ? {} : { targetKey: top.scenarioKey }),
    // Supplied so the mobile finish gate reads the Scenario's own minimum rather
    // than a duplicated literal.
    minMeaningfulSpokenTurns: targetRow?.minMeaningfulSpokenTurns ?? 5,
    whyThisTemplateKeys: top?.whyThisTemplateKeys ?? [],
  };
}

export class AdaptiveLearningService {
  constructor(private readonly db: Kysely<Database>) {}

  async baseline(userId: string, speechSeconds: number) {
    const sufficient =
      speechSeconds >= learningRulesV1.baseline.sufficientSpeechSeconds;
    const profile = await sql<{
      self_reported_cefr: string;
    }>`select self_reported_cefr from learner_profiles where user_id=${userId}::uuid`.execute(
      this.db,
    );
    const estimatedCefr = profile.rows[0]?.self_reported_cefr ?? "unknown";
    const confidence = sufficient
      ? learningRulesV1.baseline.sufficientConfidence
      : learningRulesV1.baseline.insufficientConfidence;
    await this.db.transaction().execute(async (trx) => {
      await sql`insert into assessments (id,user_id,assessment_type,estimated_cefr,band_confidence,dimension_bands,speech_seconds,evidence_sufficient,provisional,prompt_version,model_id) values (${randomUUID()}::uuid,${userId}::uuid,'baseline',${estimatedCefr}::cefr_level,${confidence},${JSON.stringify(defaultDimensions())}::jsonb,${Math.floor(speechSeconds)},${sufficient},true,'p1.0','deterministic-provisional')`.execute(
        trx,
      );
      const skills = await sql<{
        id: string;
        cefr_min: string | null;
        cefr_max: string | null;
      }>`select id,cefr_min,cefr_max from skill_definitions`.execute(trx);
      const order = learningRulesV1.recommendation.cefrBandOrder;
      const learnerIndex = order.indexOf(estimatedCefr as CefrLevel);
      for (const skill of skills.rows) {
        const minIndex = order.indexOf(skill.cefr_min as CefrLevel);
        const maxIndex = order.indexOf(skill.cefr_max as CefrLevel);
        const relation =
          learnerIndex >= 0 && maxIndex >= 0 && learnerIndex > maxIndex
            ? "aboveBand"
            : learnerIndex >= 0 && minIndex >= 0 && learnerIndex < minIndex
              ? "belowBand"
              : "insideBand";
        const seed = seedSkillState(relation);
        await sql`insert into skill_states (user_id,skill_id,mastery,estimate_confidence,evidence_count,trend,learning_rules_version) values (${userId}::uuid,${skill.id}::uuid,${seed.mastery},${seed.estimateConfidence},0,'unknown',${learningRulesV1.version}) on conflict (user_id,skill_id) do nothing`.execute(
          trx,
        );
      }
    });
    return {
      schemaVersion: 1 as const,
      estimatedCefr,
      bandConfidence: confidence,
      dimensionBands: defaultDimensions(),
      observedErrorCandidates: [],
      producedExpressions: [],
      speechSeconds,
      evidenceSufficient: sufficient,
      confidence,
    };
  }

  async dueReviews(userId: string, now = new Date().toISOString()) {
    const rows = await sql<{
      id: string;
      review_type: string;
      due_at: Date | string;
      payload: Record<string, unknown>;
      interval_index: number;
      priority: string | null;
      hint_level: number | null;
      utility: number | null;
      goal_match: boolean;
    }>`select r.id,r.review_type,r.due_at,r.payload,r.interval_index,
        p.priority,
        coalesce(vs.current_hint_dependency_level,0) as hint_level,
        coalesce(d.cross_scenario_utility,0) as utility,
        exists(select 1 from learning_goals g join scenario_definitions sd on sd.domain=g.domain
          where g.user_id=r.user_id and g.status='active'
            and (r.skill_id=any(sd.target_skill_ids) or r.skill_id=any(sd.feedback_focus_skill_ids))) as goal_match
      from review_items r
      left join error_patterns p on r.source_type='error_pattern' and p.id=r.source_id
      left join vocabulary_states vs on vs.user_id=r.user_id and vs.vocabulary_item_id=r.vocabulary_item_id
      left join skill_definitions d on d.id=r.skill_id
      where r.user_id=${userId}::uuid and r.status in ('due','scheduled') and r.due_at <= ${now}::timestamptz`.execute(
      this.db,
    );
    const byId = new Map(rows.rows.map((row) => [row.id, row]));
    const selected = selectDailyReviewQueue(
      rows.rows.map((row) => ({
        reviewItemId: row.id,
        daysOverdue: Math.max(
          0,
          (Date.parse(now) - new Date(row.due_at).getTime()) / 86_400_000,
        ),
        intervalDays:
          learningRulesV1.review.intervalDays[row.interval_index] ?? 0,
        weaknessPriority: (row.priority ?? "medium") as PriorityLevel,
        matchesActiveGoalDomain: row.goal_match,
        currentHintDependencyLevel: Math.min(
          3,
          Math.max(0, Number(row.hint_level ?? 0)),
        ) as HintLevel,
        crossScenarioUtility: Number(row.utility ?? 0),
      })),
    );
    return {
      items: selected.flatMap(({ reviewItemId }) => {
        const row = byId.get(reviewItemId);
        return row
          ? [
              {
                id: row.id,
                reviewType: row.review_type,
                dueAt: new Date(row.due_at).toISOString(),
                payload: row.payload,
              },
            ]
          : [];
      }),
      nextCursor: null,
      hasMore: rows.rows.length > selected.length,
    };
  }

  async recordReview(
    userId: string,
    reviewItemId: string,
    input: {
      outcome: "unassisted_success" | "hinted_success" | "failure";
      hintLevelUsed: number;
    },
    now: string,
  ) {
    await this.db.transaction().execute(async (trx) => {
      const row = await trx
        .selectFrom("review_items")
        .selectAll()
        .where("id", "=", reviewItemId)
        .where("user_id", "=", userId)
        .forUpdate()
        .executeTakeFirst();
      if (!row) throw new Error("not_found");
      const next = applyReviewResult(
        {
          reviewItemId,
          intervalIndex: Number(row.interval_index),
          status: row.status as never,
          consecutiveUnassistedSuccesses: Number(
            row.consecutive_unassisted_successes ?? 0,
          ),
        },
        {
          outcome: input.outcome,
          hintLevelUsed: input.hintLevelUsed as 0 | 1 | 2 | 3,
        },
        now,
      );
      await trx
        .updateTable("review_items")
        .set({
          interval_index: next.intervalIndex,
          status: next.status,
          due_at: next.dueAt,
          consecutive_unassisted_successes: next.consecutiveUnassistedSuccesses,
          attempt_count: Number(row.attempt_count ?? 0) + 1,
          last_result: JSON.stringify({ ...input, occurredAt: now }),
        })
        .where("id", "=", reviewItemId)
        .where("user_id", "=", userId)
        .execute();
    });
  }

  /** Loads the ranking inputs from persisted learner state (docs/13 §8). */
  private async rankingState(userId: string): Promise<LearnerRankingState> {
    const profile = await sql<{
      estimated_cefr: string;
      preferred_session_minutes: number;
    }>`select estimated_cefr, preferred_session_minutes from learner_profiles where user_id=${userId}::uuid`.execute(
      this.db,
    );
    const goal = await sql<{ domain: string | null }>`
      select domain from learning_goals where user_id=${userId}::uuid and status='active'
      order by priority desc, created_at limit 1
    `.execute(this.db);
    const patterns = await sql<{ key: string; priority: string }>`
      select d.key, p.priority from error_patterns p
      join skill_definitions d on d.id = p.skill_id
      where p.user_id=${userId}::uuid and p.status='active' and p.suppressed=false
    `.execute(this.db);
    const dueTargets = await sql<{ key: string }>`
      select distinct d.key from review_items r
      join skill_definitions d on d.id = r.skill_id
      where r.user_id=${userId}::uuid and r.status in ('due','scheduled') and r.due_at <= now()
      limit ${learningRulesV1.recommendation.dueTargetSampleSize}
    `.execute(this.db);
    const successes = await sql<{ total: string }>`
      select count(*)::text as total from learning_evidence
      where user_id=${userId}::uuid and kind='spoken_unassisted_success'
        and disputed=false and created_at >= now() - interval '7 days'
    `.execute(this.db);
    const attempts = await sql<{
      scenario_key: string;
      total: string;
      rank: string;
    }>`
      select d.scenario_key,
             count(*)::text as total,
             coalesce(min(rn.position)::text, '') as rank
      from scenario_sessions s
      join scenario_definitions d on d.id = s.scenario_definition_id
      left join (
        select id, row_number() over (order by created_at desc) as position
        from scenario_sessions where user_id=${userId}::uuid
      ) rn on rn.id = s.id
      where s.user_id=${userId}::uuid
      group by d.scenario_key
    `.execute(this.db);

    const attemptCountByScenarioKey: Record<string, number> = {};
    const sessionsSinceLastAttemptByScenarioKey: Record<string, number> = {};
    for (const row of attempts.rows) {
      attemptCountByScenarioKey[row.scenario_key] = Number(row.total);
      if (row.rank !== "") {
        sessionsSinceLastAttemptByScenarioKey[row.scenario_key] = Number(
          row.rank,
        );
      }
    }

    return {
      activeGoalDomain: goal.rows[0]?.domain ?? "",
      adjacentGoalDomains: [],
      estimatedCefr: (profile.rows[0]?.estimated_cefr ??
        "unknown") as CefrLevel,
      preferredSessionMinutes: Number(
        profile.rows[0]?.preferred_session_minutes ?? 8,
      ),
      activePatternPriorityBySkillKey: Object.fromEntries(
        patterns.rows.map((row) => [row.key, row.priority as PriorityLevel]),
      ),
      dueTargetSkillKeys: dueTargets.rows.map((row) => row.key),
      unassistedSuccessesLast7Days: Number(successes.rows[0]?.total ?? 0),
      attemptCountByScenarioKey,
      sessionsSinceLastAttemptByScenarioKey,
    };
  }

  private async activeScenarios(userId: string): Promise<ScenarioRow[]> {
    const rows = await sql<{
      scenario_key: string;
      version: number;
      title: string;
      domain: string;
      estimated_minutes: number;
      cefr_min: string;
      cefr_max: string;
      min_meaningful_spoken_turns: number;
      focus_keys: string[] | null;
    }>`
      select d.scenario_key, d.version,
             coalesce(d.localized_titles ->> p.learner_language,
                      d.localized_titles ->> 'de-DE', d.title_de) as title,
             d.domain, d.estimated_minutes,
             d.cefr_min, d.cefr_max, d.min_meaningful_spoken_turns,
             array(select k.key from skill_definitions k
                   where k.id = any(d.feedback_focus_skill_ids)) as focus_keys
      from scenario_definitions d
      join learner_profiles p on p.user_id = ${userId}::uuid
      where d.is_active = true
    `.execute(this.db);
    return rows.rows.map((row) => ({
      scenarioKey: row.scenario_key,
      scenarioVersion: Number(row.version),
      title: row.title,
      domain: row.domain,
      estimatedMinutes: Number(row.estimated_minutes),
      cefrMin: row.cefr_min as CefrLevel,
      cefrMax: row.cefr_max as CefrLevel,
      feedbackFocusSkillKeys: row.focus_keys ?? [],
      minMeaningfulSpokenTurns: Number(row.min_meaningful_spoken_turns),
    }));
  }

  async recommendations(userId: string) {
    const [scenarios, state] = await Promise.all([
      this.activeScenarios(userId),
      this.rankingState(userId),
    ]);
    return {
      items: buildRecommendations(scenarios, state),
      nextCursor: null,
      hasMore: false,
    };
  }

  async dailyMission(userId: string, now: string) {
    const [scenarios, state] = await Promise.all([
      this.activeScenarios(userId),
      this.rankingState(userId),
    ]);

    const signals = await sql<{
      days_since: number | null;
      incomplete_hours: number | null;
      due_count: string;
      dismissals: string;
      full_success: boolean;
      failed_retry: boolean;
      familiar_keys: string[];
    }>`
      select
        (select extract(epoch from (${now}::timestamptz-max(s.created_at)))/86400
           from scenario_sessions s where s.user_id=${userId}::uuid) as days_since,
        (select extract(epoch from (${now}::timestamptz-max(s.updated_at)))/3600
           from scenario_sessions s where s.user_id=${userId}::uuid and s.state not in ('completed','abandoned','failed_technical')) as incomplete_hours,
        (select count(*)::text from review_items r
           where r.user_id=${userId}::uuid and r.status in ('due','scheduled') and r.due_at <= ${now}::timestamptz) as due_count,
        coalesce((select p.consecutive_notification_ignores::text from learner_profiles p
           where p.user_id=${userId}::uuid), '0') as dismissals,
        exists(select 1 from scenario_sessions s where s.user_id=${userId}::uuid and s.task_success='full') as full_success,
        exists(select 1 from review_items r where r.user_id=${userId}::uuid
          and r.source_type='retry_target' and r.status in ('due','scheduled')) as failed_retry,
        coalesce((select array_agg(distinct d.scenario_key) from scenario_sessions s
          join scenario_definitions d on d.id=s.scenario_definition_id
          where s.user_id=${userId}::uuid and s.task_success='full'),'{}') as familiar_keys
    `.execute(this.db);

    const row = signals.rows[0];
    const inactiveDays =
      row?.days_since == null ? undefined : Math.floor(Number(row.days_since));
    const eligibleScenarios =
      inactiveDays !== undefined &&
      inactiveDays >= learningRulesV1.mission.longInactivityDays &&
      (row?.familiar_keys.length ?? 0) > 0
        ? scenarios.filter((scenario) =>
            row?.familiar_keys.includes(scenario.scenarioKey),
          )
        : scenarios;
    const mission = selectMissionForLearner(eligibleScenarios, state, {
      ...(row?.incomplete_hours == null
        ? {}
        : { hoursSinceIncompleteSession: Number(row.incomplete_hours) }),
      ...(row?.days_since == null
        ? {}
        : { daysSinceLastSession: Math.floor(Number(row.days_since)) }),
      dueReviewItemCount: Number(row?.due_count ?? 0),
      hasFailedRetryFromLastSession: row?.failed_retry === true,
      consecutiveDismissals: Number(row?.dismissals ?? 0),
      hasCompletedFullSuccessScenario: row?.full_success === true,
    });

    return {
      id: randomUUID(),
      localDate: now.slice(0, 10),
      type: mission.type,
      selectionRule: mission.selectionRule,
      estimatedMinutes: mission.estimatedMinutes,
      minMeaningfulSpokenTurns: mission.minMeaningfulSpokenTurns,
      status: "planned" as const,
      reasonTemplateKeys: mission.whyThisTemplateKeys,
      reasonParams: { goal: state.activeGoalDomain },
      ...(mission.targetKey === undefined
        ? {}
        : { targetKey: mission.targetKey }),
    };
  }

  async progress(userId: string, now: string) {
    const end = now.slice(0, 10);
    const start = new Date(
      Date.parse(`${end}T00:00:00.000Z`) -
        (learningRulesV1.progress.summaryPeriodDays - 1) * 86_400_000,
    )
      .toISOString()
      .slice(0, 10);
    const [summary, skills, focus, expressions, domains] = await Promise.all([
      sql<{
        seconds: number;
        sessions: string;
        days: string;
      }>`select coalesce(sum(learner_speaking_seconds),0)::float as seconds,count(*) filter(where state='completed')::text as sessions,count(distinct completed_at::date) filter(where state='completed')::text as days from scenario_sessions where user_id=${userId}::uuid and created_at >= ${start}::date`.execute(
        this.db,
      ),
      sql<{
        key: string;
        name: string;
        mastery: number;
        estimate_confidence: number;
        evidence_count: number;
        trend: string;
      }>`select d.key,coalesce(d.localized_names ->> p.learner_language,
                               d.localized_names ->> 'de-DE',d.name_de) as name,
                s.mastery,s.estimate_confidence,s.evidence_count,s.trend
          from skill_states s
          join skill_definitions d on d.id=s.skill_id
          join learner_profiles p on p.user_id=s.user_id
          where s.user_id=${userId}::uuid`.execute(this.db),
      sql<{ key: string; name: string; priority: string }>`
        select d.key,coalesce(d.localized_names ->> lp.learner_language,
                              d.localized_names ->> 'de-DE',d.name_de) as name,
               p.priority from error_patterns p
        join skill_definitions d on d.id=p.skill_id
        join learner_profiles lp on lp.user_id=p.user_id
        where p.user_id=${userId}::uuid and p.status='active' and p.suppressed=false
        order by case p.priority when 'high' then 3 when 'medium' then 2 else 1 end desc,
                 p.last_occurred_at desc
        limit ${learningRulesV1.feedback.maxItems}
      `.execute(this.db),
      sql<{ total: string }>`
        select count(*)::text as total from vocabulary_states
        where user_id=${userId}::uuid and stage in ('produced','reliable')
          and last_produced_at >= ${start}::date and last_produced_at < (${end}::date + interval '1 day')
      `.execute(this.db),
      sql<{
        domain: string;
        mastery: number;
        estimate_confidence: number;
        evidence_count: number;
      }>`
        select sd.domain,avg(ss.mastery)::float as mastery,
               avg(ss.estimate_confidence)::float as estimate_confidence,
               min(ss.evidence_count)::int as evidence_count
        from scenario_definitions sd
        cross join lateral unnest(sd.target_skill_ids || sd.feedback_focus_skill_ids) as target(skill_id)
        join skill_states ss on ss.skill_id=target.skill_id and ss.user_id=${userId}::uuid
        where sd.is_active=true
        group by sd.domain
      `.execute(this.db),
    ]);
    const visible = skills.rows.filter((row) =>
      shouldDisplayBand({
        mastery: row.mastery,
        estimateConfidence: row.estimate_confidence,
        evidenceCount: row.evidence_count,
      }),
    );
    return {
      periodStart: start,
      periodEnd: end,
      meaningfulSpeakingSeconds: summary.rows[0]?.seconds ?? 0,
      speakingDays: Number(summary.rows[0]?.days ?? 0),
      completedSessions: Number(summary.rows[0]?.sessions ?? 0),
      improvingSkills: visible
        .filter((row) => row.trend === "improving")
        .map((row) => ({
          skillKey: row.key,
          name: row.name,
          band: masteryBand(row.mastery),
        })),
      focusAreas: focus.rows.map((row) => ({
        skillKey: row.key,
        name: row.name,
        priority: row.priority as PriorityLevel,
      })),
      newlyProducedExpressions: Number(expressions.rows[0]?.total ?? 0),
      domainCompetence: domains.rows
        .filter((row) =>
          shouldDisplayBand({
            mastery: row.mastery,
            estimateConfidence: row.estimate_confidence,
            evidenceCount: row.evidence_count,
          }),
        )
        .map((row) => ({
          domain: row.domain,
          band: masteryBand(row.mastery),
        })),
    };
  }
}

function defaultDimensions() {
  return {
    fluency: "developing" as const,
    grammar: "developing" as const,
    activeVocabulary: "developing" as const,
    comprehensibility: "developing" as const,
    pragmatics: "developing" as const,
  };
}
