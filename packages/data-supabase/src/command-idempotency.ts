import type { JsonValue, Database } from "./database.js";
import { sql, type Kysely, type Transaction } from "kysely";

export class IdempotencyConflictError extends Error {
  constructor() {
    super("Idempotency key was reused with a different request");
    this.name = "IdempotencyConflictError";
  }
}
export interface StoredCommandResult {
  status: number;
  body: JsonValue;
  replayed: boolean;
}

export class CommandIdempotencyService {
  constructor(private readonly db: Kysely<Database>) {}
  execute(
    input: {
      userId: string;
      key: string;
      endpoint: string;
      fingerprint: string;
    },
    work: (
      trx: Transaction<Database>,
    ) => Promise<{ status: number; body: JsonValue }>,
  ): Promise<StoredCommandResult> {
    return this.db.transaction().execute(async (trx) => {
      await sql`select pg_advisory_xact_lock(hashtextextended(${input.key}, 0))`.execute(
        trx,
      );
      const row = await trx
        .selectFrom("command_idempotency")
        .selectAll()
        .where("idempotency_key", "=", input.key)
        .executeTakeFirst();
      if (row) {
        if (
          row.user_id !== input.userId ||
          row.endpoint !== input.endpoint ||
          row.request_fingerprint !== input.fingerprint
        )
          throw new IdempotencyConflictError();
        if (
          row.state !== "completed" ||
          row.response_status === null ||
          row.response_body === null
        )
          throw new Error("Previous identical command did not complete");
        return {
          status: row.response_status as number,
          body: row.response_body as JsonValue,
          replayed: true,
        };
      }
      await trx
        .insertInto("command_idempotency")
        .values({
          idempotency_key: input.key,
          user_id: input.userId,
          endpoint: input.endpoint,
          request_fingerprint: input.fingerprint,
          response_status: null,
          response_body: null,
          state: "in_progress",
          completed_at: null,
        })
        .execute();
      const result = await work(trx);
      await trx
        .updateTable("command_idempotency")
        .set({
          state: "completed",
          response_status: result.status,
          response_body: result.body,
          completed_at: new Date(),
        })
        .where("idempotency_key", "=", input.key)
        .where("user_id", "=", input.userId)
        .execute();
      return { ...result, replayed: false };
    });
  }
}
