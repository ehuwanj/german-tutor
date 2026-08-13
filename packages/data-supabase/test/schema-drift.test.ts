import { describe, expect, it } from "vitest";
import { sql } from "kysely";
import { createDatabase, DATABASE_COLUMNS } from "../src/index.js";

/**
 * The `Database` interface is hand-maintained, and thirteen of its tables carry a
 * `[key: string]: unknown` index signature so partially-declared rows still
 * typecheck. That escape hatch means a column typo compiles cleanly —
 * `.set({ mastry_typo: 0.5 })` is accepted — and a migration that renames a column
 * produces no type error anywhere.
 *
 * These tests are the compensating control: they compare the declared column names
 * against `information_schema` in a real database, in both directions.
 */

const databaseUrl = process.env.STEP5_DATABASE_URL;
const dbDescribe = databaseUrl ? describe : describe.skip;

dbDescribe("schema drift between Database types and Postgres", () => {
  const db = createDatabase({
    connectionString: databaseUrl!,
    maxConnections: 2,
  });

  async function actualColumns(table: string) {
    const rows = await sql<{
      column_name: string;
      is_nullable: string;
      column_default: string | null;
      is_generated: string;
    }>`
      select column_name, is_nullable, column_default, is_generated
      from information_schema.columns
      where table_schema = 'public' and table_name = ${table}
    `.execute(db);
    return rows.rows;
  }

  it("declares only columns that exist in the database", async () => {
    const problems: string[] = [];
    for (const [table, declared] of Object.entries(DATABASE_COLUMNS)) {
      const actual = new Set(
        (await actualColumns(table)).map((r) => r.column_name),
      );
      if (actual.size === 0) {
        problems.push(`${table}: table missing from public schema`);
        continue;
      }
      for (const column of declared) {
        if (!actual.has(column))
          problems.push(`${table}.${column}: not in database`);
      }
    }
    expect(problems).toEqual([]);
  });

  it("declares every column a writer must supply", async () => {
    // A NOT NULL column with no default and no generation must appear in the
    // types, otherwise an insert built from those types fails only at runtime.
    const problems: string[] = [];
    for (const [table, declared] of Object.entries(DATABASE_COLUMNS)) {
      const declaredSet = new Set(declared);
      for (const column of await actualColumns(table)) {
        const required =
          column.is_nullable === "NO" &&
          column.column_default === null &&
          column.is_generated === "NEVER";
        if (required && !declaredSet.has(column.column_name)) {
          problems.push(
            `${table}.${column.column_name}: required but undeclared`,
          );
        }
      }
    }
    expect(problems).toEqual([]);
  });

  it("covers every table the repositories write to", async () => {
    for (const table of Object.keys(DATABASE_COLUMNS)) {
      const rows = await actualColumns(table);
      expect(rows.length, `${table} should exist`).toBeGreaterThan(0);
    }
  });
});
