import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { sortBy } from "remeda";
import { describe, expect, it } from "vitest";

// geo-autopilot's migration may be renumbered after an upstream merge, so an
// install that already applied it must be able to apply it again unchanged.
const dir = "drizzle/sqlite";
const files = sortBy(
  readdirSync(dir).filter((name) => name.endsWith(".sql")),
  (name) => name,
);
const forkMigration = files.find((name) => name.endsWith("_geo_autopilot.sql"));

function statements(name: string) {
  return readFileSync(`${dir}/${name}`, "utf8")
    .split("--> statement-breakpoint")
    .map((sql) => sql.trim())
    .filter(Boolean);
}

function tableNames(db: DatabaseSync) {
  return db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name",
    )
    .all()
    .map((row) => String(row.name));
}

describe("geo-autopilot migration", () => {
  it("applies twice without error or change", () => {
    expect(forkMigration).toBeDefined();
    const db = new DatabaseSync(":memory:");
    for (const name of files) {
      for (const sql of statements(name)) db.exec(sql);
    }
    const before = tableNames(db);
    expect(before).toContain("content_items");

    for (const sql of statements(forkMigration!)) db.exec(sql);

    expect(tableNames(db)).toEqual(before);
  });
});
