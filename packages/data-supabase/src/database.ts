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
    applied_at: Timestamp;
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
    title_zh: string;
    explanation_zh: string | null;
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
    scenario_session_id: string;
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
