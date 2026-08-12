import type { Database, OwnedRow } from "./database.js";
import type { Kysely, Selectable, Transaction } from "kysely";
export interface OwnershipContext {
  userId: string;
}
export class OwnershipError extends Error {
  constructor() {
    super("Resource not found for owner");
    this.name = "OwnershipError";
  }
}
type Db = Kysely<Database> | Transaction<Database>;
type OwnedTable = {
  [K in keyof Database]: Database[K] extends OwnedRow ? K : never;
}[keyof Database];
export class OwnedRepository<T extends OwnedTable> {
  constructor(
    private readonly db: Db,
    private readonly table: T,
  ) {}
  findById(
    owner: OwnershipContext,
    id: string,
  ): Promise<Selectable<Database[T]> | undefined> {
    // Kysely cannot distribute a dynamic table union through its expression
    // builder, but OwnedTable proves both columns exist on every member.
    return (
      this.db
        .selectFrom(this.table)
        .selectAll()
        // @ts-expect-error dynamic owned-table union
        .where("user_id", "=", owner.userId)
        .where("id", "=", id)
        .executeTakeFirst() as Promise<Selectable<Database[T]> | undefined>
    );
  }
  async requireById(
    owner: OwnershipContext,
    id: string,
  ): Promise<Selectable<Database[T]>> {
    const row = await this.findById(owner, id);
    if (!row) throw new OwnershipError();
    return row;
  }
  list(
    owner: OwnershipContext,
    limit = 100,
  ): Promise<Selectable<Database[T]>[]> {
    return (
      this.db
        .selectFrom(this.table)
        .selectAll()
        // @ts-expect-error dynamic owned-table union; see findById
        .where("user_id", "=", owner.userId)
        .limit(Math.min(Math.max(limit, 1), 100))
        .execute() as Promise<Selectable<Database[T]>[]>
    );
  }
}
export class ScenarioRepository {
  constructor(private readonly db: Db) {}
  findActiveByKey(key: string, version: number) {
    return this.db
      .selectFrom("scenario_definitions")
      .selectAll()
      .where("scenario_key", "=", key)
      .where("version", "=", version)
      .where("is_active", "=", true)
      .executeTakeFirst();
  }
}
export function createRepositories(db: Db) {
  return {
    profiles: {
      find: (owner: OwnershipContext) =>
        db
          .selectFrom("learner_profiles")
          .selectAll()
          .where("user_id", "=", owner.userId)
          .executeTakeFirst(),
    },
    scenarios: new ScenarioRepository(db),
    sessions: new OwnedRepository(db, "scenario_sessions"),
    messages: new OwnedRepository(db, "messages"),
    evidence: new OwnedRepository(db, "learning_evidence"),
    errorOccurrences: new OwnedRepository(db, "error_occurrences"),
    errorPatterns: new OwnedRepository(db, "error_patterns"),
    feedback: new OwnedRepository(db, "feedback_items"),
    review: new OwnedRepository(db, "review_items"),
    missions: new OwnedRepository(db, "daily_missions"),
    usage: new OwnedRepository(db, "usage_ledger"),
    skills: {
      findState: (owner: OwnershipContext, skillId: string) =>
        db
          .selectFrom("skill_states")
          .selectAll()
          .where("user_id", "=", owner.userId)
          .where("skill_id", "=", skillId)
          .executeTakeFirst(),
    },
    vocabulary: {
      findState: (owner: OwnershipContext, itemId: string) =>
        db
          .selectFrom("vocabulary_states")
          .selectAll()
          .where("user_id", "=", owner.userId)
          .where("vocabulary_item_id", "=", itemId)
          .executeTakeFirst(),
    },
    audit: {
      list: (owner: OwnershipContext, limit = 100) =>
        db
          .selectFrom("learner_state_mutations")
          .selectAll()
          .where("user_id", "=", owner.userId)
          .orderBy("id", "desc")
          .limit(Math.min(Math.max(limit, 1), 100))
          .execute(),
    },
  };
}
