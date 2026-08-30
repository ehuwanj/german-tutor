import {
  Kysely,
  PostgresDialect,
  type ColumnType,
  type Generated,
} from "kysely";
import pg from "pg";

type Timestamp = ColumnType<Date, Date | string, Date | string>;
export type JsonValue =
  null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
type Json = ColumnType<JsonValue, JsonValue, JsonValue>;
export interface OwnedRow {
  id: Generated<string>;
  user_id: string;
}
export interface Database {
  learner_profiles: { user_id: string; [key: string]: unknown };
  scenario_definitions: {
    id: Generated<string>;
    scenario_key: string;
    version: number;
    is_active: boolean;
    [key: string]: unknown;
  };
  scenario_sessions: OwnedRow & {
    scenario_definition_id: string;
    scenario_version: number;
    state: string;
    difficulty_mode: string;
    task_success: string;
    learning_rules_version: number;
    [key: string]: unknown;
  };
  conversations: OwnedRow & {
    scenario_session_id: string | null;
    kind: string;
    [key: string]: unknown;
  };
  messages: OwnedRow & {
    conversation_id: string;
    role: string;
    modality: string;
    sequence_no: number;
    [key: string]: unknown;
  };
  session_analyses: OwnedRow & {
    scenario_session_id: string;
    analysis_version: string;
    prompt_key: string;
    prompt_version: string;
    model_id: string;
    output_schema_version: number;
    learning_rules_version: number;
    task_success: string;
    comprehensibility: string | null;
    audio_quality_observed: string | null;
    overall_confidence: number | null;
    strength: Json | null;
    retry_task: Json | null;
    satisfied_semantic_checks: Json;
    applied_at: Timestamp;
  };
  ai_output_quarantine: OwnedRow & {
    scenario_session_id: string | null;
    ai_execution_id: string | null;
    item_kind: string;
    reason: string;
    payload: Json;
    purge_after: Timestamp;
    created_at: Timestamp;
  };
  error_occurrences: OwnedRow & {
    scenario_session_id: string;
    session_analysis_id: string | null;
    source_message_id: string | null;
    skill_id: string | null;
    category: string;
    normalized_key: string;
    original_text: string;
    corrected_text: string;
    confidence: number;
    blocked_communication: boolean;
    localization_confidence: number | null;
    disputed: boolean;
    learning_rules_version: number;
    created_at: Timestamp;
  };
  error_patterns: OwnedRow & {
    normalized_key: string;
    category: string;
    skill_id: string | null;
    status: string;
    occurrence_count: number;
    distinct_session_count: number;
    disputed_count: number;
    recent_success_count: number;
    mean_confidence: number | null;
    priority: string;
    example_corrected_text: string | null;
    first_occurred_at: Timestamp;
    last_occurred_at: Timestamp;
    last_success_at: Timestamp | null;
    suppressed: boolean;
    learning_rules_version: number;
    [key: string]: unknown;
  };
  learning_evidence: OwnedRow & {
    scenario_session_id: string;
    session_analysis_id: string | null;
    source_message_id: string | null;
    error_occurrence_id: string | null;
    skill_id: string | null;
    vocabulary_item_id: string | null;
    kind: string;
    hint_level: number | null;
    raw_weight: number;
    effective_weight: number;
    modality: string;
    confidence: number;
    disputed: boolean;
    learning_rules_version: number;
    prompt_version: string | null;
    model_id: string | null;
    metadata: Json;
    created_at: Timestamp;
  };
  skill_states: {
    user_id: string;
    skill_id: string;
    mastery: number;
    estimate_confidence: number;
    evidence_count: number;
    trend: string;
    last_practiced_at: Timestamp | null;
    last_unassisted_spoken_success_at: Timestamp | null;
    next_review_at: Timestamp | null;
    learning_rules_version: number;
    [key: string]: unknown;
  };
  vocabulary_states: {
    user_id: string;
    vocabulary_item_id: string;
    stage: string;
    seen_count: number;
    recall_success_count: number;
    spoken_success_count: number;
    spoken_failure_count: number;
    consecutive_spoken_failures: number;
    current_hint_dependency_level: number | null;
    last_seen_at: Timestamp | null;
    last_produced_at: Timestamp | null;
    next_review_at: Timestamp | null;
    learning_rules_version: number;
    [key: string]: unknown;
  };
  feedback_items: OwnedRow & {
    scenario_session_id: string;
    session_analysis_id: string | null;
    error_occurrence_id: string | null;
    rank: number;
    category: string;
    language_tag: string;
    title: string;
    explanation: string | null;
    original_text: string | null;
    corrected_text: string | null;
    natural_alternative: string | null;
    communication_impact: string;
    confidence: number | null;
    user_rating: string | null;
    rated_at: Timestamp | null;
    [key: string]: unknown;
  };
  review_items: OwnedRow & {
    source_type: string;
    source_id: string | null;
    review_type: string;
    skill_id: string | null;
    vocabulary_item_id: string | null;
    payload: Json;
    interval_index: number;
    due_at: Timestamp;
    status: string;
    origin_scenario_session_id: string | null;
    learning_rules_version: number;
    [key: string]: unknown;
  };
  daily_missions: OwnedRow & { local_date: string; [key: string]: unknown };
  usage_ledger: OwnedRow & {
    scenario_session_id: string | null;
    // NOT NULL with no default: an insert built from these types fails at runtime
    // unless the writer supplies them, so they must be declared.
    source: string;
    window_start: Timestamp;
    window_end: Timestamp;
    [key: string]: unknown;
  };
  learner_state_mutations: {
    id: Generated<string>;
    user_id: string;
    entity_table: string;
    entity_key: string;
    operation: string;
    before_state: Json | null;
    after_state: Json | null;
    cause: string;
    scenario_session_id: string | null;
    session_analysis_id: string | null;
    learning_rules_version: number;
    prompt_version: string | null;
    model_id: string | null;
    created_at: Timestamp;
  };
  command_idempotency: {
    idempotency_key: string;
    user_id: string;
    endpoint: string;
    request_fingerprint: string;
    response_status: number | null;
    response_body: Json | null;
    state: string;
    completed_at: Timestamp | null;
    [key: string]: unknown;
  };
}
/**
 * Column names declared in the `Database` interface above, per table.
 *
 * The interface's `[key: string]: unknown` index signatures let a partially
 * declared row typecheck, which also means a column typo or a renamed column
 * produces no type error. This list is the input to the schema-drift test, which
 * compares it against `information_schema` in a real database and fails in both
 * directions — declared-but-absent, and required-but-undeclared.
 *
 * Keep it in sync when editing `Database`. A generated-types step would remove the
 * need for both this list and the index signatures; until then, drift is caught by
 * test rather than by the compiler.
 */
export const DATABASE_COLUMNS: Readonly<Record<string, readonly string[]>> =
  Object.freeze({
    learner_profiles: ["user_id"],
    scenario_definitions: [
      "id",
      "scenario_key",
      "version",
      "is_active",
      "content_hash",
      "title_de",
      "localized_titles",
      "domain",
      "cefr_min",
      "cefr_max",
      "estimated_minutes",
      "learner_role",
      "tutor_role",
      "setting",
      "objectives",
      "success_criteria",
      "min_meaningful_spoken_turns",
      "max_duration_seconds",
      "opening_de",
      "schema_version",
    ],
    scenario_sessions: [
      "id",
      "user_id",
      "scenario_definition_id",
      "scenario_version",
      "state",
      "difficulty_mode",
      "task_success",
      "learning_rules_version",
    ],
    conversations: ["id", "user_id", "scenario_session_id", "kind"],
    messages: [
      "id",
      "user_id",
      "conversation_id",
      "role",
      "modality",
      "sequence_no",
    ],
    session_analyses: [
      "id",
      "user_id",
      "scenario_session_id",
      "analysis_version",
      "prompt_key",
      "prompt_version",
      "model_id",
      "output_schema_version",
      "learning_rules_version",
      "task_success",
      "comprehensibility",
      "audio_quality_observed",
      "overall_confidence",
      "strength",
      "retry_task",
      "satisfied_semantic_checks",
      "applied_at",
    ],
    error_occurrences: [
      "id",
      "user_id",
      "scenario_session_id",
      "session_analysis_id",
      "source_message_id",
      "skill_id",
      "category",
      "normalized_key",
      "original_text",
      "corrected_text",
      "confidence",
      "blocked_communication",
      "localization_confidence",
      "disputed",
      "learning_rules_version",
      "created_at",
    ],
    error_patterns: [
      "id",
      "user_id",
      "normalized_key",
      "category",
      "skill_id",
      "status",
      "occurrence_count",
      "distinct_session_count",
      "disputed_count",
      "recent_success_count",
      "mean_confidence",
      "priority",
      "example_corrected_text",
      "first_occurred_at",
      "last_occurred_at",
      "last_success_at",
      "suppressed",
      "learning_rules_version",
    ],
    learning_evidence: [
      "id",
      "user_id",
      "scenario_session_id",
      "session_analysis_id",
      "source_message_id",
      "error_occurrence_id",
      "skill_id",
      "vocabulary_item_id",
      "kind",
      "hint_level",
      "raw_weight",
      "effective_weight",
      "modality",
      "confidence",
      "disputed",
      "learning_rules_version",
      "prompt_version",
      "model_id",
      "metadata",
      "created_at",
    ],
    skill_states: [
      "user_id",
      "skill_id",
      "mastery",
      "estimate_confidence",
      "evidence_count",
      "trend",
      "last_practiced_at",
      "last_unassisted_spoken_success_at",
      "next_review_at",
      "learning_rules_version",
    ],
    vocabulary_states: [
      "user_id",
      "vocabulary_item_id",
      "stage",
      "seen_count",
      "recall_success_count",
      "spoken_success_count",
      "spoken_failure_count",
      "consecutive_spoken_failures",
      "current_hint_dependency_level",
      "last_seen_at",
      "last_produced_at",
      "next_review_at",
      "learning_rules_version",
    ],
    feedback_items: [
      "id",
      "user_id",
      "scenario_session_id",
      "session_analysis_id",
      "error_occurrence_id",
      "rank",
      "category",
      "language_tag",
      "title",
      "explanation",
      "original_text",
      "corrected_text",
      "natural_alternative",
      "communication_impact",
      "confidence",
      "user_rating",
      "rated_at",
    ],
    review_items: [
      "id",
      "user_id",
      "source_type",
      "source_id",
      "review_type",
      "skill_id",
      "vocabulary_item_id",
      "payload",
      "interval_index",
      "due_at",
      "status",
      "origin_scenario_session_id",
      "learning_rules_version",
    ],
    daily_missions: [
      "id",
      "user_id",
      "local_date",
      "mission_type",
      "target_kind",
      "reason_template_keys",
      "reason_params",
      "selection_rule",
      "estimated_minutes",
      "status",
    ],
    usage_ledger: [
      "id",
      "user_id",
      "scenario_session_id",
      "source",
      "window_start",
      "window_end",
    ],
    learner_state_mutations: [
      "id",
      "user_id",
      "entity_table",
      "entity_key",
      "operation",
      "before_state",
      "after_state",
      "cause",
      "scenario_session_id",
      "session_analysis_id",
      "learning_rules_version",
      "prompt_version",
      "model_id",
      "created_at",
    ],
    command_idempotency: [
      "idempotency_key",
      "user_id",
      "endpoint",
      "request_fingerprint",
      "response_status",
      "response_body",
      "state",
      "completed_at",
    ],
    ai_output_quarantine: [
      "id",
      "user_id",
      "scenario_session_id",
      "ai_execution_id",
      "item_kind",
      "reason",
      "payload",
      "created_at",
      "purge_after",
    ],
  });

export interface DatabaseConfig {
  connectionString: string;
  maxConnections?: number;
  idleTimeoutMs?: number;
  connectionTimeoutMs?: number;
}
export function createDatabase(config: DatabaseConfig): Kysely<Database> {
  const max = config.maxConnections ?? 5;
  if (!Number.isInteger(max) || max < 1 || max > 20)
    throw new Error("maxConnections must be between 1 and 20");
  const pool = new pg.Pool({
    connectionString: config.connectionString,
    max,
    idleTimeoutMillis: config.idleTimeoutMs ?? 10_000,
    connectionTimeoutMillis: config.connectionTimeoutMs ?? 5_000,
    allowExitOnIdle: true,
  });
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}
