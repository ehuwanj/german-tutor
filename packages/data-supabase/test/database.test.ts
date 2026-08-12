import { describe, expect, it } from "vitest";
import { createDatabase } from "../src/database.js";

describe("bounded pool", () => {
  it.each([0, 21, 1.5])("rejects unsafe pool size %s", (maxConnections) => {
    expect(() =>
      createDatabase({ connectionString: "postgres://unused", maxConnections }),
    ).toThrow("maxConnections must be between 1 and 20");
  });
});
